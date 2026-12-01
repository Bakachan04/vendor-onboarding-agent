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
const { bankChangeForm, createBankChangeSubmission, createInvite, createNewVendorSubmission, newVendorForm } = await import("@/lib/intake");
const { outbox, tasks } = await import("@/db/schema");
const { createResubmission, findResubmission } = await import("@/lib/resubmit");
const { FIXTURES, fixtureFiles } = await import("@/lib/fixtures");
const { drain } = await import("./drain");

beforeAll(async () => {
  const db = await getDb();
  await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
});

async function runFixture(id: string) {
  const fx = FIXTURES.find((f) => f.id === id)!;
  let ids: { runId: string; submissionId: string };
  if (fx.type === "bank_change") ids = await createBankChangeSubmission(bankChangeForm.parse(fx.form), fixtureFiles(id));
  else {
    const { token } = await createInvite({ ...fx.invite!, createdBy: "fixtures:test" });
    ids = await createNewVendorSubmission(token, newVendorForm.parse(fx.form), fixtureFiles(id));
  }
  const { runId, submissionId } = ids;
  for (let r = await drain({ deadline: Date.now() + 120_000 }); r.ran; r = await drain({ deadline: Date.now() + 120_000 }));
  const db = await getDb();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  const checks = await db.select().from(checkResults).where(eq(checkResults.runId, runId));
  const docs = await db.select().from(documents).where(eq(documents.submissionId, submissionId));
  const messages = await db.select().from(outbox).where(eq(outbox.submissionId, submissionId));
  const taskRows = await db.select().from(tasks).where(eq(tasks.submissionId, submissionId));
  return { fx, sub, run, checks, docs, messages, tasks: taskRows, check: (id: string) => checks.find((c) => c.checkId === id) };
}

async function latestRun(submissionId: string) {
  const db = await getDb();
  const all = await db.select().from(runs).where(eq(runs.submissionId, submissionId));
  const run = all.sort((a, b) => +b.startedAt - +a.startedAt)[0];
  const checks = await db.select().from(checkResults).where(eq(checkResults.runId, run.id));
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  return { run, sub, checks, check: (id: string) => checks.find((c) => c.checkId === id) };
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

  it("F3 — each document valid alone, wrong together → Rejected (X1 and X6 IDENTITY), held for a person", async () => {
    const r = await runFixture("F3");
    expect(r.sub.status).toBe(r.fx.expected.status);
    expect(r.check("X1")).toMatchObject({ status: "fail", class: "IDENTITY" });
    expect(r.check("X6")).toMatchObject({ status: "fail", class: "IDENTITY" });
    expect(r.check("X4")?.status).toBe("warn");
    // The rejection waits for one procurement click before the vendor is told (SPEC.md §5).
    expect(r.tasks.map((t) => t.kind)).toContain("signoff");
    expect(r.messages.map((m) => m.templateId)).toEqual(["receipt"]);
  }, 60_000);

  it("F5 — incomplete → one email with both asks → resubmit link → only affected checks re-run → Approved", async () => {
    const r = await runFixture("F5");
    expect(r.sub.status).toBe("Pending — awaiting vendor");
    expect(r.check("V2")).toMatchObject({ status: "fail", class: "FIXABLE" });
    expect(r.check("D2.gst_certificate")).toMatchObject({ status: "fail", class: "FIXABLE" });
    expect(r.check("X1")?.status).toBe("skipped"); // no certificate to compare
    const asks = r.messages.find((m) => m.templateId === "vendor_asks")!;
    expect(asks.body).toMatch(/1\. .*GSTIN/);
    expect(asks.body).toMatch(/2\. .*PAN card/);
    const token = asks.body.match(/\/resubmit\/([A-Za-z0-9_-]+)/)![1];

    const open = await findResubmission(token);
    expect(open?.fields.map((f) => f.name)).toEqual(["gstin"]);
    expect(open?.slots).toEqual(["gst_certificate"]);

    const fx = r.fx;
    const files = fixtureFiles("F5", "resubmit");
    const { runId, attempt } = await createResubmission(token, fx.resubmit!.form, files);
    expect(attempt).toBe(2);
    await expect(createResubmission(token, fx.resubmit!.form, files)).rejects.toThrow(/already been used/); // single use
    for (let d = await drain({ deadline: Date.now() + 120_000 }); d.ran; d = await drain({ deadline: Date.now() + 120_000 }));

    const l = await latestRun(r.sub.id);
    expect(l.run.id).toBe(runId);
    expect(l.sub.status).toBe("Approved");
    expect(l.check("X1")?.status).toBe("pass");
    // Only what depends on the GSTIN or the certificate re-ran; the PAN card, cheque and IFSC checks carried over.
    for (const id of ["V2", "X1", "X2", "D2.gst_certificate", "E.gst_certificate"]) expect(l.check(id)?.carriedOver, id).toBe(false);
    for (const id of ["V4", "V7", "X3", "X8", "E.pan_card", "E.bank_proof", "D2.pan_card"]) expect(l.check(id)?.carriedOver, id).toBe(true);
    const db = await getDb();
    const approval = (await db.select().from(outbox).where(eq(outbox.submissionId, r.sub.id))).find((m) => m.templateId === "approval");
    expect(approval?.to).toBe("accounts@greenleaf-facility.in");
  }, 120_000);

  it("F5b — a typo that passes the checksum is corrected from the certificate → Approved, and the email says so", async () => {
    const r = await runFixture("F5b");
    expect(r.sub.status).toBe(r.fx.expected.status);
    expect(r.check("X2")?.status).toBe("info");
    expect(r.check("X1")?.status).toBe("pass");
    const approval = r.messages.find((m) => m.templateId === "approval")!;
    expect(approval.body).toMatch(/You entered GSTIN 33AAQFG0998B1ZC; your documents show 33AAQFG3398B1ZC/);
  }, 60_000);

  it("F4 — bank change from a lookalike domain → security review; requester gets only the receipt", async () => {
    const r = await runFixture("F4");
    expect(r.sub.status).toBe(r.fx.expected.status);
    expect(r.sub.type).toBe("bank_change");
    for (const id of ["M3", "M4"]) expect(r.check(id), id).toMatchObject({ status: "fail", class: "RISK" });
    expect(r.check("X7")?.status).toBe("warn"); // Kolkata branch for a Karnataka vendor
    expect(r.check("X5")?.status).toBe("warn"); // "ACME PACKAGING" vs "Acme Packaging Pvt Ltd": near match
    expect(r.check("M5")?.status).toBe("warn"); // pressure language
    expect(r.check("X8")?.status).toBe("pass");
    const byTemplate = Object.fromEntries(r.messages.map((m) => [m.templateId, m]));
    expect(byTemplate.receipt.to).toBe("accounts@acmepack-in.com");
    expect(byTemplate.bank_change_notice.to).toBe("priya.menon@acmepack.in");
    expect(byTemplate.security_alert.channel).toBe("internal");
    expect(byTemplate.security_alert.body).toMatch(/^Do not use any phone number or email from this submission\./);
    expect(byTemplate.security_alert.body).toMatch(/Call Priya Menon on the number on file/);
    // Nothing beyond the receipt goes to the requester.
    expect(r.messages.filter((m) => m.to === "accounts@acmepack-in.com").map((m) => m.templateId)).toEqual(["receipt"]);
    expect(r.tasks.map((t) => t.kind)).toEqual(["security_review"]);
  }, 60_000);
});
