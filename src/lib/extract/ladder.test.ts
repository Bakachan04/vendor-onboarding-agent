// The AI rung and its hash gate (SPEC.md §13 privacy tests U-PII-1/2/3/9, §5 U-AC-2), with an injected
// provider that counts calls — no network. Plus an architecture test: only src/lib/ai talks to a model.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import manifest from "../../../fixtures/manifest.json";
import { setSleepForTests, setVisionProviderForTests, TransientAiError, type VisionProvider } from "@/lib/ai/client";
import { X8 } from "@/lib/checks/crossref";
import type { CheckContext, DocRead } from "@/lib/checks/types";
import { DEFAULT_PARAMS } from "@/lib/rules/params";
import type { Field } from "./fields";
import { escalate } from "./ladder";

const FIXTURE_SHA = (manifest.files as Record<string, string>)["F2/cheque-photo.jpg"];
const NOT_FIXTURE_SHA = "0".repeat(64);
const typed = "30418257716";

function spy(answers: string[]): VisionProvider & { calls: number } {
  const p = {
    name: "spy",
    calls: 0,
    async generate() {
      return answers[Math.min(p.calls++, answers.length - 1)];
    },
  };
  return p;
}

const ocr = (value: string | null): Field => (value ? { value, found: true, confidence: 0.75, method: "ocr" } : { value: null, found: false, confidence: 0, method: "ocr", note: "not found" });
const chequeRead = (account: string | null, type: "cheque" | null = "cheque"): DocRead => ({
  method: "ocr",
  classification: { type, score: type ? 8 : 1, scores: {}, matched: [] },
  extractedAs: type,
  fields: type ? { account_number: ocr(account), ifsc: ocr("SBIN0001110"), account_holder: ocr("RAKESH SHARMA") } : {},
  ocr: { words: 30, meanConfidence: 75, ms: 1, pages: 1 },
  ms: 1,
});
const run = (read: DocRead, sha256: string) => escalate({ read, bytes: Buffer.from("x"), sha256, mime: "image/jpeg", slot: "bank_proof", typedAccount: typed });

afterEach(() => setVisionProviderForTests(undefined));

describe("hash gate (DECISIONS #8)", () => {
  it("U-PII-1: a non-fixture document whose OCR read fails never reaches the AI; a person gets it", async () => {
    const p = spy([`{"account_number":"${typed}"}`]);
    setVisionProviderForTests(p);
    const { read, note } = await run(chequeRead(null), NOT_FIXTURE_SHA);
    expect(p.calls).toBe(0);
    expect(note.outcome).toBe("refused_hash_gate");
    expect(read.fields.account_number.found).toBe(false); // D3 → data_entry task
  });

  it("U-PII-2: a fixture file whose OCR read fails may use the AI", async () => {
    const p = spy([`{"account_number":"${typed}"}`]);
    setVisionProviderForTests(p);
    const { read, note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(p.calls).toBe(1);
    expect(note.filled).toEqual(["account_number"]);
    expect(read.fields.account_number).toMatchObject({ value: typed, method: "ai_fallback" });
  });

  it("U-PII-3: the same fixture with one byte changed is refused", async () => {
    const p = spy([`{"account_number":"${typed}"}`]);
    setVisionProviderForTests(p);
    const changed = FIXTURE_SHA.slice(0, -1) + (FIXTURE_SHA.endsWith("0") ? "1" : "0");
    const { note } = await run(chequeRead(null), changed);
    expect(p.calls).toBe(0);
    expect(note.outcome).toBe("refused_hash_gate");
  });

  it("U-PII-9: an unrecognised non-fixture document isn't sent to the AI classifier", async () => {
    const p = spy([`{"type":"cheque"}`]);
    setVisionProviderForTests(p);
    const { read, note } = await run(chequeRead(null, null), NOT_FIXTURE_SHA);
    expect(p.calls).toBe(0);
    expect(read.classification.type).toBeNull();
    expect(note.outcome).toBe("refused_hash_gate");
  });

  it("with no AI configured the rung reports it and a person takes over", async () => {
    setVisionProviderForTests(null);
    const { note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(note.outcome).toBe("not_configured");
  });
});

describe("AI output is untrusted (Zod, one retry, then a person)", () => {
  it("invalid JSON twice → no value, 2 calls", async () => {
    const p = spy(["not json", "{also not"]);
    setVisionProviderForTests(p);
    const { read, note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(p.calls).toBe(2);
    expect(note.outcome).toBe("invalid_response");
    expect(read.fields.account_number.found).toBe(false);
  });

  it("an extra key (e.g. an injected 'approve' field) fails the strict schema", async () => {
    const p = spy([`{"account_number":"${typed}","decision":"approve"}`]);
    setVisionProviderForTests(p);
    const { note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(note.outcome).toBe("invalid_response");
  });

  it("first answer invalid, retry valid → filled", async () => {
    const p = spy(["oops", `{"account_number":"${typed}"}`]);
    setVisionProviderForTests(p);
    const { note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(p.calls).toBe(2);
    expect(note.filled).toEqual(["account_number"]);
  });

  it("an AI value that fails its validator isn't used", async () => {
    setVisionProviderForTests(spy([`{"account_number":"12AB"}`]));
    const { read } = await run(chequeRead(null), FIXTURE_SHA);
    expect(read.fields.account_number.found).toBe(false);
  });
});

describe("a busy provider (429 / 503) is retried with backoff, §12", () => {
  it("two 503s then an answer → filled after 3 calls, waiting 1.5 s and 4 s", async () => {
    const waits: number[] = [];
    setSleepForTests(async (ms) => void waits.push(ms));
    let n = 0;
    setVisionProviderForTests({
      name: "busy",
      async generate() {
        if (n++ < 2) throw new TransientAiError(503);
        return `{"account_number":"${typed}"}`;
      },
    });
    const { note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(note).toMatchObject({ outcome: "ok", calls: 3, filled: ["account_number"] });
    expect(waits).toEqual([1500, 4000]);
  });

  it("still busy after the backoff → a person takes it, and the evidence says why", async () => {
    setSleepForTests(async () => {});
    setVisionProviderForTests({ name: "busy", async generate() { throw new TransientAiError(429); } });
    const { note } = await run(chequeRead(null), FIXTURE_SHA);
    expect(note.outcome).toBe("error");
    expect(note.calls).toBe(3);
    expect(note.detail).toMatch(/HTTP 429/);
  });
});

describe("account-number ladder with the AI rung (U-AC-1/2)", () => {
  const ctxWith = (read: DocRead): CheckContext => ({
    submissionType: "new",
    form: { account_number: typed, ifsc: "SBIN0001110", country: "India", iban: "" } as CheckContext["form"],
    docs: [{ id: "p", slot: "bank_proof", filename: "c.jpg", sha256: FIXTURE_SHA, mime: "image/jpeg", read }],
    ifsc: {},
    ifscUnreachable: [],
    params: DEFAULT_PARAMS,
    ruleSetVersion: 2,
    invite: null,
    vendor: null,
    master: [],
    accountHmacs: [],
    isFixture: true,
    now: new Date(),
  });

  it("U-AC-1: OCR = typed → no AI call", async () => {
    const p = spy([`{"account_number":"${typed}"}`]);
    setVisionProviderForTests(p);
    const { read } = await run(chequeRead(typed), FIXTURE_SHA);
    expect(p.calls).toBe(0);
    expect(X8(ctxWith(read)).status).toBe("pass");
  });

  it("U-AC-2: OCR misread, AI = typed → X8 PASS (corroborated by the AI read), exactly 1 AI call", async () => {
    const p = spy([`{"account_number":"${typed}"}`]);
    setVisionProviderForTests(p);
    const { read } = await run(chequeRead("30418257718"), FIXTURE_SHA);
    expect(p.calls).toBe(1);
    expect(read.fields.account_number.method).toBe("ai_fallback");
    expect(X8(ctxWith(read)).status).toBe("pass");
  });

  it("U-AC-3: OCR ≠ typed and AI ≠ typed → X8 UNCONFIRMED (a person looks at the image)", async () => {
    setVisionProviderForTests(spy([`{"account_number":"30418257719"}`]));
    const { read } = await run(chequeRead("30418257718"), FIXTURE_SHA);
    expect(X8(ctxWith(read)).class).toBe("UNCONFIRMED");
  });
});

describe("architecture: one AI client", () => {
  it("no file outside src/lib/ai calls a model API", () => {
    const root = path.join(process.cwd(), "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name) && !p.includes(`${path.sep}lib${path.sep}ai${path.sep}`) && !name.endsWith(".test.ts")) {
          const src = readFileSync(p, "utf8");
          if (/generativelanguage\.googleapis\.com|api\.groq\.com|api\.openai\.com|api\.anthropic\.com/.test(src)) offenders.push(path.relative(root, p));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
