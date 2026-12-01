// Reviewer actions (SPEC.md §5 "Human in the loop", U-IN-8) on real fixture runs.
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import ifscSeed from "../../fixtures/ifsc-seed.json";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY ??= Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { auditLog, ifscDirectory, outbox, submissions, tasks } = await import("@/db/schema");
const { bankChangeForm, createBankChangeSubmission, createInvite, createNewVendorSubmission, newVendorForm } = await import("@/lib/intake");
const { FIXTURES, fixtureFiles } = await import("@/lib/fixtures");
const { drain } = await import("@/lib/pipeline/drain");
const { STATUS } = await import("@/lib/status");
const { closeVerificationTask, reviewSubmission, ReviewError } = await import("./review");

const drainAll = async () => {
  for (let r = await drain({ deadline: Date.now() + 60_000 }); r.ran; r = await drain({ deadline: Date.now() + 60_000 }));
};
async function run(id: string) {
  const fx = FIXTURES.find((f) => f.id === id)!;
  let r: { submissionId: string };
  if (fx.type === "bank_change") r = await createBankChangeSubmission(bankChangeForm.parse(fx.form), fixtureFiles(id));
  else {
    const { token } = await createInvite({ ...fx.invite!, createdBy: "test" });
    r = await createNewVendorSubmission(token, newVendorForm.parse(fx.form), fixtureFiles(id));
  }
  await drainAll();
  return r.submissionId;
}
const messages = async (submissionId: string) => (await (await getDb()).select().from(outbox).where(eq(outbox.submissionId, submissionId))).map((m) => m.templateId);

beforeAll(async () => {
  const db = await getDb();
  await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
});

describe("reviewer actions", () => {
  it("a rejection is held until a person confirms it with one click; then the vendor is told", async () => {
    const id = await run("F3");
    expect(await messages(id)).toEqual(["receipt"]);
    await reviewSubmission({ submissionId: id, actor: "demo:reviewer", action: "confirm_rejection", note: "" });
    expect(await messages(id)).toContain("rejection");
    const db = await getDb();
    const [signoff] = await db.select().from(tasks).where(and(eq(tasks.submissionId, id), eq(tasks.kind, "signoff")));
    expect(signoff).toMatchObject({ status: "resolved", signoffOutcome: "rejected" });
  }, 60_000);

  it("approving a security-review case needs an independent verification source and a note", async () => {
    const id = await run("F4");
    await expect(reviewSubmission({ submissionId: id, actor: "demo:reviewer", action: "approve", note: "called Priya" })).rejects.toBeInstanceOf(ReviewError);
    await expect(reviewSubmission({ submissionId: id, actor: "demo:reviewer", action: "approve", note: "", verificationSource: "contact_on_file" })).rejects.toThrow(/note/);
    // Rejecting is allowed without a source; the requester gets only the generic rejection.
    await reviewSubmission({ submissionId: id, actor: "demo:reviewer", action: "reject", note: "Priya Menon confirmed Acme made no such request." });
    const db = await getDb();
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, id));
    expect(sub.status).toBe(STATUS.rejected);
    const audit = await db.select().from(auditLog).where(and(eq(auditLog.submissionId, id), eq(auditLog.action, "reviewer_reject")));
    expect(audit[0].actor).toBe("demo:reviewer");
  }, 60_000);

  it("U-IN-8: a bank-verification task can't be closed as verified without a verification source", async () => {
    const id = await run("F1");
    const db = await getDb();
    const [t] = await db.select().from(tasks).where(and(eq(tasks.submissionId, id), eq(tasks.kind, "bank_verification")));
    await expect(closeVerificationTask({ taskId: t.id, actor: "demo:reviewer", outcome: "verified" })).rejects.toBeInstanceOf(ReviewError);
    await expect(closeVerificationTask({ taskId: t.id, actor: "demo:reviewer", outcome: "verified", source: "company_website" })).rejects.toThrow(/URL/);
    await closeVerificationTask({ taskId: t.id, actor: "demo:reviewer", outcome: "verified", source: "company_website", detail: "https://brightprint.example/contact" });
    const [after] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    expect(after).toMatchObject({ status: "resolved", verificationSource: "company_website" });
  }, 60_000);
});
