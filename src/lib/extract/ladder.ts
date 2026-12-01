// The extraction ladder above rung 2 (SPEC.md Stage 3): text layer → OCR → AI (fixtures only) → person.
// Escalate only what failed: a required field that's missing or fails its validator after rungs 1–2, and —
// the account-number exception (DECISIONS #3) — a recognised account number that disagrees with the
// double-typed one. Whatever the AI can't settle is left for a person (D3 / X8 create the task).
import { classifyWithVision, extractWithVision, type AiOutcome } from "@/lib/ai/client";
import type { DocRead } from "@/lib/checks/types";
import { ifscFormatOk } from "@/lib/validators/banking";
import { gstinValid } from "@/lib/validators/gstin";
import { panFormatOk } from "@/lib/validators/pan";
import { DOC_TYPE_LABEL, SLOT_ACCEPTS, type DocType } from "./classify";
import { REQUIRED_FIELDS, extractFields } from "./fields";
import type { ReadResult } from "./read";

export type LadderNote = { needed: string[]; outcome: AiOutcome | "not_needed"; calls: number; provider?: string; filled: string[]; classifiedByAi?: boolean; detail?: string };

const VALIDATORS: Record<string, (v: string) => boolean> = {
  gstin: gstinValid,
  pan: panFormatOk,
  ifsc: ifscFormatOk,
  account_number: (v) => /^\d{9,18}$/.test(v),
  udyam_number: (v) => /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/.test(v),
};
const clean = (field: string, v: string) => (["gstin", "pan", "ifsc", "udyam_number"].includes(field) ? v.replace(/\s+/g, "").toUpperCase() : field === "account_number" ? v.replace(/[\s-]/g, "") : v.trim());

export async function escalate(args: {
  read: ReadResult | DocRead;
  bytes: Buffer;
  sha256: string;
  mime: string;
  slot: string;
  typedAccount?: string;
  signal?: AbortSignal;
}): Promise<{ read: DocRead; note: LadderNote }> {
  const read = { ...args.read, fields: { ...args.read.fields } } as DocRead & { layout?: ReadResult["layout"] };
  let calls = 0;
  let classifiedByAi = false;

  // Classification fallback (fixtures only): keyword scoring couldn't tell.
  if (!read.classification.type) {
    const c = await classifyWithVision({ sha256: args.sha256, bytes: args.bytes, mime: args.mime, signal: args.signal });
    calls += c.calls;
    if (c.outcome === "ok" && c.value && c.value.type !== "other") {
      const type = c.value.type as DocType;
      read.classification = { ...read.classification, type, matched: [`AI classifier (fixture file; ${c.provider})`] };
      if (read.layout) {
        read.extractedAs = type;
        read.fields = extractFields(type, read.layout, read.method, read.method === "text_layer" ? 1 : (read.ocr?.meanConfidence ?? 0) / 100);
      }
      classifiedByAi = true;
    } else if (c.outcome !== "ok") {
      // Not settled: D2 reports the document as unrecognised.
      return { read: strip(read), note: { needed: ["document type"], outcome: c.outcome, calls, filled: [], provider: c.provider } };
    }
  }

  const type = read.extractedAs;
  if (!type || !(SLOT_ACCEPTS[args.slot] ?? []).includes(type)) return { read: strip(read), note: { needed: [], outcome: "not_needed", calls, filled: [], classifiedByAi } };
  const needed = REQUIRED_FIELDS[type].filter((f) => !read.fields[f]?.found);
  const acct = read.fields.account_number;
  if (args.typedAccount && acct?.found && acct.method !== "text_layer" && acct.method !== "human" && acct.value !== args.typedAccount && !needed.includes("account_number"))
    needed.push("account_number");
  if (!needed.length) return { read: strip(read), note: { needed, outcome: "not_needed", calls, filled: [], classifiedByAi } };

  const r = await extractWithVision({ sha256: args.sha256, bytes: args.bytes, mime: args.mime, docLabel: DOC_TYPE_LABEL[type], fields: needed, signal: args.signal });
  calls += r.calls;
  const filled: string[] = [];
  if (r.outcome === "ok" && r.value) {
    for (const f of needed) {
      const raw = (r.value as Record<string, string | null>)[f];
      if (!raw) continue;
      const v = clean(f, raw);
      if (VALIDATORS[f] && !VALIDATORS[f](v)) continue; // the AI's value fails validation too → a person
      read.fields[f] = { value: v, found: true, confidence: 0.7, method: "ai_fallback", note: `AI fallback (${r.provider}); the earlier read was ${read.fields[f]?.found ? "different" : "missing"}` };
      filled.push(f);
    }
  }
  return { read: strip(read), note: { needed, outcome: r.outcome, calls, provider: r.provider, filled, classifiedByAi, detail: r.detail } };
}

/** The stored read never carries the raw layout (it can be large); fields and stats are what checks use. */
function strip(r: DocRead & { layout?: unknown }): DocRead {
  const { method, classification, extractedAs, fields, ocr, textLayer, ms } = r;
  return { method, classification, extractedAs, fields, ocr, textLayer, ms };
}
