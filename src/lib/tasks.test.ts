// Rung 4 — a person (SPEC.md §5 U-AC-5, U-AC-6): the F2 cheque photo, but the vendor typed an account number
// one digit off. OCR reads the photo correctly, so it disagrees with the typed number; the AI rung refuses
// (an edited sample isn't a fixture), so a person looks at the image and types what it shows.
import { beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import ifscSeed from "../../fixtures/ifsc-seed.json";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY ??= Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { checkResults, ifscDirectory, runs, submissions, tasks } = await import("@/db/schema");
const { createInvite, createNewVendorSubmission, newVendorForm } = await import("@/lib/intake");
const { FIXTURES, fixtureFiles } = await import("@/lib/fixtures");
const { drain } = await import("@/lib/pipeline/drain");
const { STATUS } = await import("@/lib/status");
const { resolveValueTask, TaskError } = await import("./tasks");
const { resetDemo } = await import("./lifecycle");

const F2 = FIXTURES.find((f) => f.id === "F2")!;
const drainAll = async () => {
  for (let r = await drain({ deadline: Date.now() + 120_000 }); r.ran; r = await drain({ deadline: Date.now() + 120_000 }));
};

async function submitOffByOne() {
  // Clean slate each time: an approval adds the vendor to the master, which would make the next one a duplicate (M1).
  const db0 = await getDb();
  await resetDemo(db0);
  await db0.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
  const { token } = await createInvite({ ...F2.invite!, createdBy: "test" });
  const form = newVendorForm.parse({ ...F2.form, account_number: "30418257717", account_number_confirm: "30418257717" });
  const { submissionId } = await createNewVendorSubmission(token, form, fixtureFiles("F2"));
  await drainAll();
  const db = await getDb();
  const [task] = await db.select().from(tasks).where(and(eq(tasks.submissionId, submissionId), eq(tasks.kind, "confirm_value")));
  return { submissionId, task };
}

async function latest(submissionId: string) {
  const db = await getDb();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  const [run] = await db.select().from(runs).where(eq(runs.submissionId, submissionId)).orderBy(desc(runs.startedAt)).limit(1);
  const x8 = (await db.select().from(checkResults).where(and(eq(checkResults.runId, run.id), eq(checkResults.checkId, "X8"))))[0];
  return { sub, run, x8 };
}

beforeAll(async () => {
  const db = await getDb();
  await db.insert(ifscDirectory).values(ifscSeed.rows).onConflictDoNothing();
});

describe("confirm-value task on the account number", () => {
  it("before anyone looks: X8 UNCONFIRMED, internal review, a confirm_value task, typed value untouched", async () => {
    const { submissionId, task } = await submitOffByOne();
    const { sub, x8 } = await latest(submissionId);
    expect(sub.isFixture).toBe(false);
    expect(sub.status).toBe(STATUS.pendingInternal);
    expect(x8).toMatchObject({ status: "warn", class: "UNCONFIRMED" });
    expect(task.status).toBe("open");
  }, 60_000);

  it("U-AC-5: the person types the number the vendor typed → confirmed (human) → X8 PASS → Approved", async () => {
    const { submissionId, task } = await submitOffByOne();
    const r = await resolveValueTask({ taskId: task.id, actor: "demo:reviewer", value: "3041 8257 717" });
    expect(r.rerun).toBeTruthy();
    await drainAll();
    const { sub, run, x8 } = await latest(submissionId);
    expect(run.id).toBe(r.rerun);
    expect(x8.status).toBe("pass");
    expect(sub.status).toBe(STATUS.approved);
    // Reading stages are carried over, not re-run.
    const db = await getDb();
    const carried = await db.select().from(checkResults).where(and(eq(checkResults.runId, run.id), eq(checkResults.carriedOver, true)));
    expect(carried.length).toBeGreaterThan(0);
  }, 60_000);

  it("U-AC-6: the person types a different number (what the image shows) → X8 FAIL RISK → security review", async () => {
    const { submissionId, task } = await submitOffByOne();
    await resolveValueTask({ taskId: task.id, actor: "demo:reviewer", value: "30418257716" });
    await drainAll();
    const { sub, x8 } = await latest(submissionId);
    expect(x8).toMatchObject({ status: "fail", class: "RISK" });
    expect(sub.status).toBe(STATUS.pendingSecurity);
    const db = await getDb();
    const [t] = await db.select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.resolutionReason).toBe("real_problem");
  }, 60_000);

  it("a value that fails its validator is refused, and the task stays open", async () => {
    const { task } = await submitOffByOne();
    await expect(resolveValueTask({ taskId: task.id, actor: "demo:reviewer", value: "12AB" })).rejects.toBeInstanceOf(TaskError);
    const db = await getDb();
    const [t] = await db.select().from(tasks).where(eq(tasks.id, task.id));
    expect(t.status).toBe("open");
  }, 60_000);
});
