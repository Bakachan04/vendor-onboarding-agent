// npm run fixtures:test — every committed fixture end to end through the real pipeline (real text layer,
// real OCR), asserting the expected outcome from its submission.json (SPEC.md §8, §13).
// Day 3 covers F1 and F2; later fixtures add themselves via fixtures/index.json.
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import ifscSeed from "../../../fixtures/ifsc-seed.json";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY ??= Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { checkResults, documents, ifscDirectory, runs, submissions } = await import("@/db/schema");
const { createInvite, createNewVendorSubmission, newVendorForm } = await import("@/lib/intake");
const { FIXTURES, fixtureFiles } = await import("@/lib/fixtures");
const { drain } = await import("./drain");

beforeAll(async () => {
  const db = await getDb();
  await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
});

async function runFixture(id: string) {
  const fx = FIXTURES.find((f) => f.id === id)!;
  const { token } = await createInvite({ ...fx.invite, createdBy: "fixtures:test" });
  const { runId, submissionId } = await createNewVendorSubmission(token, newVendorForm.parse(fx.form), fixtureFiles(id));
  for (let r = await drain({ deadline: Date.now() + 120_000 }); r.ran; r = await drain({ deadline: Date.now() + 120_000 }));
  const db = await getDb();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  const checks = await db.select().from(checkResults).where(eq(checkResults.runId, runId));
  const docs = await db.select().from(documents).where(eq(documents.submissionId, submissionId));
  return { fx, sub, run, checks, docs, check: (id: string) => checks.find((c) => c.checkId === id) };
}

describe("fixtures (SPEC.md §8)", () => {
  it("F1 — happy path → Approved, all digital PDFs, zero OCR", async () => {
    const r = await runFixture("F1");
    expect(r.sub.status).toBe(r.fx.expected.status);
    expect(r.sub.isFixture).toBe(true);
    expect(r.docs.every((d) => (d.extraction as { method: string }).method === "text_layer")).toBe(true);
    expect(r.checks.filter((c) => c.status === "fail")).toEqual([]);
    for (const id of ["X1", "X2", "X3", "X5", "X6", "X8"]) expect(r.check(id)?.status, id).toBe("pass");
  }, 60_000);

  it("F2 — legitimate name mismatch → Approved with note + corrected record; cheque photo read by OCR", async () => {
    const r = await runFixture("F2");
    expect(r.sub.status).toBe(r.fx.expected.status);
    const cheque = r.docs.find((d) => d.slot === "bank_proof")!;
    expect((cheque.extraction as { method: string }).method).toBe("ocr");
    expect(r.check("X8")?.status).toBe("pass"); // OCR read = double-typed number → corroborated (U-AC-1)
    expect(r.check("X5")?.status).toBe("info"); // explained mismatch
    const decision = r.run.decision as { corrections: { field: string; to: string }[] };
    expect(decision.corrections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "legal_name", to: "Rakesh Sharma" }),
        expect.objectContaining({ field: "trade_name", to: "Sharma Traders" }),
      ]),
    );
  }, 120_000);
});
