// Runs the real pipeline on an in-memory Postgres (PGlite): intake → stage jobs (one Extraction job per
// document) → decision, with the committed F1 fixture, plus the lease/retry behaviour from SPEC.md §12.
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import ifscSeed from "../../../fixtures/ifsc-seed.json";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY = Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { checkResults, documents, ifscDirectory, jobs, runEvents, runs, submissions, tasks } = await import("@/db/schema");
const { createInvite, createNewVendorSubmission, IntakeError, newVendorForm } = await import("@/lib/intake");
const { FIXTURES, fixtureFiles } = await import("@/lib/fixtures");
const { drain } = await import("./drain");
const { STATUS } = await import("@/lib/status");

const F1 = FIXTURES.find((f) => f.id === "F1")!;
const form = newVendorForm.parse(F1.form);
const files = fixtureFiles("F1");

async function newSubmission(f = form, fl = files) {
  const { token } = await createInvite({ ...F1.invite!, createdBy: "test" });
  return { token, ...(await createNewVendorSubmission(token, f, fl)) };
}

const later = () => ({ deadline: Date.now() + 55_000 });
async function drainAll() {
  const ran: string[] = [];
  for (let r = await drain(later()); r.ran; r = await drain(later())) ran.push(r.ran);
  return ran;
}

beforeAll(async () => {
  const db = await getDb();
  await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
});

describe("pipeline", () => {
  it("F1 runs every stage as a real job and is approved", async () => {
    const { runId, submissionId } = await newSubmission();
    const ran = await drainAll();
    // 7 single-job stages + one Extraction job per document (3)
    expect(ran).toEqual(["intake", "document_check", "extraction", "extraction", "extraction", "field_validation", "cross_reference", "master_risk", "decision", "communication"]);

    const db = await getDb();
    const [run] = await db.select().from(runs).where(eq(runs.id, runId));
    expect(run.status).toBe("done");
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
    expect(sub.status).toBe(STATUS.approved);
    expect(sub.isFixture).toBe(true);
    expect(JSON.stringify(sub.form)).not.toContain(F1.form.account_number as string); // never stored in plain text

    // U-IS-1 (cost half): every F1 document is a digital PDF, read from the text layer: zero OCR.
    const docs = await db.select().from(documents).where(eq(documents.submissionId, submissionId));
    expect(docs.map((d) => (d.extraction as { method: string }).method)).toEqual(["text_layer", "text_layer", "text_layer"]);

    const results = await db.select().from(checkResults).where(eq(checkResults.runId, runId));
    const failing = results.filter((c) => c.status === "fail");
    expect(failing).toEqual([]);
    const t = await db.select().from(tasks).where(eq(tasks.submissionId, submissionId));
    expect(t.map((x) => x.kind).sort()).toEqual(["audit", "bank_verification"]);
  });

  it("no individual sponsor: the same clean F1 waits for a person's sign-off; Intake and Communication report real messages", async () => {
    const { resetDemo } = await import("@/lib/lifecycle");
    const { outbox } = await import("@/db/schema");
    const db = await getDb();
    await resetDemo(db); // F1 above joined the vendor master; start from the seeded master
    await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
    const { token } = await createInvite({ ...F1.invite!, sponsorName: null, createdBy: "test" });
    const { runId, submissionId } = await createNewVendorSubmission(token, form, files);
    await drainAll();
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
    expect(sub.status).toBe(STATUS.awaitingSignoff);
    const t = await db.select().from(tasks).where(eq(tasks.submissionId, submissionId));
    expect(t.map((x) => x.kind)).toContain("signoff");
    const msgs = await db.select().from(outbox).where(eq(outbox.submissionId, submissionId));
    expect(msgs.map((m) => m.templateId)).not.toContain("approval"); // nothing tells the vendor until a person approves
    const checks = await db.select().from(checkResults).where(eq(checkResults.runId, runId));
    expect(checks.find((c) => c.checkId === "intake.receipt")?.status).toBe("pass");
    expect(checks.find((c) => c.checkId === "comms")?.status).toBeDefined();
    expect(checks.some((c) => c.status === "stub")).toBe(false);
    await resetDemo(db);
    await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
  });

  it("editing one value of a sample makes it non-fixture data (U-PII-8)", async () => {
    const { submissionId } = await newSubmission({ ...form, note_to_procurement: "hello" });
    const db = await getDb();
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
    expect(sub.isFixture).toBe(false);
    await drainAll();
  });

  it("an invite works once", async () => {
    const { token } = await newSubmission();
    await expect(createNewVendorSubmission(token, form, files)).rejects.toBeInstanceOf(IntakeError);
    await drainAll();
  });

  it("refuses a file whose bytes aren't PDF/JPG/PNG, whatever its name", async () => {
    const { token } = await createInvite({ ...F1.invite!, createdBy: "test" });
    const bad = [...files.slice(1), { slot: "gst_certificate", filename: "gst.pdf", bytes: Buffer.from("<html></html>") }];
    await expect(createNewVendorSubmission(token, form, bad)).rejects.toThrow(/isn't a PDF/);
  });

  it("a stage whose function died is shown stalled and reclaimed after its lease expires", async () => {
    const { runId } = await newSubmission();
    const db = await getDb();
    // Simulate a platform kill mid-stage: claimed (attempt 1), lease now expired, nothing recorded.
    await db.execute(sql`UPDATE jobs SET status = 'running', attempts = 1, lease_expires_at = now() - interval '1 second' WHERE run_id = ${runId}`);
    expect(await drain(later())).toEqual({ ran: "intake", attempt: 2 });
    const ev = await db.select().from(runEvents).where(eq(runEvents.runId, runId));
    expect(ev.some((e) => e.kind === "stalled")).toBe(true);
    await drainAll();
  });

  it("after 3 dead attempts the run goes to internal review with an automation_failed task", async () => {
    const { runId, submissionId } = await newSubmission();
    const db = await getDb();
    await db.execute(sql`UPDATE jobs SET status = 'running', attempts = 3, lease_expires_at = now() - interval '1 second' WHERE run_id = ${runId}`);
    expect(await drain(later())).toEqual({});
    const [j] = await db.select().from(jobs).where(eq(jobs.runId, runId));
    expect(j.status).toBe("failed");
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
    expect(sub.status).toBe(STATUS.pendingInternal);
    const t = await db.select().from(tasks).where(eq(tasks.submissionId, submissionId));
    expect(t.map((x) => x.kind)).toEqual(["automation_failed"]);
  });

  it("claims nothing when the request has less time left than the job's budget", async () => {
    await newSubmission();
    expect(await drain({ deadline: Date.now() + 5_000 })).toEqual({});
    await drainAll();
  });
});
