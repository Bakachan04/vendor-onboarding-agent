// Runs the real pipeline on an in-memory Postgres (PGlite): intake → 8 stage jobs → decision,
// plus the lease/retry behaviour from SPEC.md §12 (stalled, reclaimed, exhausted → automation_failed).
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY = Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { checkResults, jobs, runEvents, runs, submissions, tasks } = await import("@/db/schema");
const { createInvite, createNewVendorSubmission, IntakeError } = await import("@/lib/intake");
const { drain } = await import("./drain");
const { STAGES } = await import("./stages");
const { STATUS } = await import("@/lib/status");

const pdf = Buffer.from("%PDF-1.4\n% test document\n");
const files = [
  { slot: "gst_certificate", filename: "gst.pdf", bytes: pdf },
  { slot: "pan_card", filename: "pan.pdf", bytes: Buffer.from("%PDF-1.4\n% pan\n") },
  { slot: "bank_proof", filename: "cheque.pdf", bytes: Buffer.from("%PDF-1.4\n% cheque\n") },
];
const form = {
  legal_name: "Acme Packaging Pvt Ltd",
  trade_name: "",
  entity_type: "Private Limited" as const,
  country: "India",
  address_line: "12 MG Road",
  city: "Pune",
  state: "Maharashtra",
  pincode: "411001",
  pan: "AAPFU0939F",
  gstin: "27AAPFU0939F1ZV",
  not_gst_registered: false,
  tax_id: "",
  account_holder: "Acme Packaging Pvt Ltd",
  account_number: "50200061834471",
  account_number_confirm: "50200061834471",
  ifsc: "HDFC0001234",
  iban: "",
  swift: "",
  contact_name: "Priya Menon",
  contact_email: "priya@example.com",
  contact_phone: "+91 98000 00000",
  msme_registered: false,
  udyam_number: "",
  note_to_procurement: "",
  test_data_confirmed: true as const,
};

async function newSubmission() {
  const { token } = await createInvite({
    sponsorName: "R. Iyer",
    sponsorReason: "Packaging for Q1",
    vendorName: "Acme",
    contactName: "Priya Menon",
    contactEmail: "priya@example.com",
    contactSource: "quote",
    createdBy: "demo:author",
  });
  return { token, ...(await createNewVendorSubmission(token, form, files)) };
}

const later = () => ({ deadline: Date.now() + 55_000 });

beforeAll(async () => {
  await getDb();
});

describe("pipeline skeleton", () => {
  it("runs every stage as its own job and ends with an honest no-decision", async () => {
    const { runId, submissionId } = await newSubmission();
    for (let i = 0; i < STAGES.length; i++) expect((await drain(later())).ran).toBe(STAGES[i].id);
    expect(await drain(later())).toEqual({});

    const db = await getDb();
    const [run] = await db.select().from(runs).where(eq(runs.id, runId));
    expect(run.status).toBe("done");
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
    expect(sub.status).toBe(STATUS.skeleton);
    expect(JSON.stringify(sub.form)).not.toContain("50200061834471"); // account number never stored in plain text

    const ends = await db.select().from(runEvents).where(eq(runEvents.runId, runId));
    expect(ends.filter((e) => e.kind === "stage_end")).toHaveLength(STAGES.length);
    const stubs = await db.select().from(checkResults).where(eq(checkResults.runId, runId));
    expect(stubs.some((c) => c.status === "stub")).toBe(true); // unbuilt checks say so
  });

  it("an invite works once", async () => {
    const { token } = await newSubmission();
    await expect(createNewVendorSubmission(token, form, files)).rejects.toBeInstanceOf(IntakeError);
    while ((await drain(later())).ran); // leave no queued jobs for the next test
  });

  it("refuses a file whose bytes aren't PDF/JPG/PNG, whatever its name", async () => {
    const { token } = await createInvite({
      sponsorName: "R. Iyer",
      sponsorReason: "Packaging",
      vendorName: "Acme",
      contactName: "P",
      contactEmail: "p@example.com",
      contactSource: "quote",
      createdBy: "demo:author",
    });
    const bad = [...files.slice(1), { slot: "gst_certificate", filename: "gst.pdf", bytes: Buffer.from("<html></html>") }];
    await expect(createNewVendorSubmission(token, form, bad)).rejects.toThrow(/isn't a PDF/);
  });

  it("a stage whose function died is shown stalled and reclaimed after its lease expires", async () => {
    const { runId } = await newSubmission();
    const db = await getDb();
    // Simulate a platform kill mid-stage: claimed (attempt 1), lease now expired, nothing recorded.
    await db.execute(sql`UPDATE jobs SET status = 'running', attempts = 1, lease_expires_at = now() - interval '1 second' WHERE run_id = ${runId}`);
    const res = await drain(later());
    expect(res).toEqual({ ran: "intake", attempt: 2 });
    const ev = await db.select().from(runEvents).where(eq(runEvents.runId, runId));
    expect(ev.some((e) => e.kind === "stalled")).toBe(true);
    // finish the run so later tests start clean
    while ((await drain(later())).ran);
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
    while ((await drain(later())).ran);
  });
});
