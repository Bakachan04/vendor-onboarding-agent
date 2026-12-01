// Retention (SPEC.md §12, U-PII-4) and deletion on request.
import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import ifscSeed from "../../fixtures/ifsc-seed.json";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY ??= Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { auditLog, documentBlobs, documents, ifscDirectory, outbox, submissions, tasks, vendors } = await import("@/db/schema");
const { createInvite, createNewVendorSubmission, newVendorForm } = await import("@/lib/intake");
const { FIXTURES, fixtureFiles } = await import("@/lib/fixtures");
const { drain } = await import("@/lib/pipeline/drain");
const { deleteSubmission, resetDemo, retentionSweep } = await import("./lifecycle");

const F1 = FIXTURES.find((f) => f.id === "F1")!;
async function submit(edit?: Record<string, unknown>, files = fixtureFiles("F1")) {
  const { token } = await createInvite({ ...F1.invite!, createdBy: "test" });
  const r = await createNewVendorSubmission(token, newVendorForm.parse({ ...F1.form, ...edit }), files);
  for (let d = await drain({ deadline: Date.now() + 60_000 }); d.ran; d = await drain({ deadline: Date.now() + 60_000 }));
  return r.submissionId;
}

beforeAll(async () => {
  const db = await getDb();
  await resetDemo(db);
  await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
});

describe("retention and deletion", () => {
  it("U-PII-4: after 25 h, non-fixture submissions and all their data are gone (audit stub left); fixtures stay", async () => {
    const db = await getDb();
    const fixture = await submit();
    // A real (non-fixture) upload: the same form with one edited value and a non-fixture file.
    const realFile = { slot: "bank_proof", filename: "cheque.pdf", bytes: Buffer.concat([fixtureFiles("F1").find((f) => f.slot === "bank_proof")!.bytes, Buffer.from("\n% edited\n")]) };
    const real = await submit({ note_to_procurement: "hello" }, [...fixtureFiles("F1").filter((f) => f.slot !== "bank_proof"), realFile]);
    expect((await db.select().from(submissions).where(eq(submissions.id, real)))[0].isFixture).toBe(false);

    await db.execute(sql`UPDATE submissions SET created_at = now() - interval '25 hours'`);
    expect(await retentionSweep(db)).toBe(1);

    expect(await db.select().from(submissions).where(eq(submissions.id, real))).toEqual([]);
    expect(await db.select().from(documents).where(eq(documents.submissionId, real))).toEqual([]);
    expect(await db.select().from(outbox).where(eq(outbox.submissionId, real))).toEqual([]);
    expect(await db.select().from(tasks).where(eq(tasks.submissionId, real))).toEqual([]);
    expect(await db.select().from(vendors).where(eq(vendors.submissionId, real))).toEqual([]);
    expect(await db.select().from(documentBlobs).where(eq(documentBlobs.sha256, (await import("@/lib/crypto")).sha256Hex(realFile.bytes)))).toEqual([]);
    const stubs = await db.select().from(auditLog).where(eq(auditLog.action, "submission_deleted"));
    expect(stubs).toHaveLength(1);
    expect(JSON.stringify(stubs[0].detail)).not.toMatch(/Bright Print|brightprint/i); // no personal data in the stub

    expect(await db.select().from(submissions).where(eq(submissions.id, fixture))).toHaveLength(1);
  }, 60_000);

  it("delete on request removes the submission the same way", async () => {
    const db = await getDb();
    const id = await submit();
    await deleteSubmission(db, id, "demo:reviewer", "request");
    expect(await db.select().from(submissions).where(eq(submissions.id, id))).toEqual([]);
  }, 60_000);
});
