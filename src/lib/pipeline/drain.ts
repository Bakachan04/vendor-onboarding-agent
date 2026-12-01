// drain(): every request is a heartbeat (SPEC.md §12 "Execution model", DECISIONS #5).
// Claims at most one job with a lease, runs it inside its budget, records the result.
// A job whose function died is reclaimed by the first drain() after its lease expires.
import { and, eq, sql } from "drizzle-orm";
import { getDb, rowsOf, type DB } from "@/db/client";
import { auditLog, checkResults, documents, jobs, runEvents, runs, submissions, tasks } from "@/db/schema";
import { enqueue } from "@/lib/comms/outbox";
import { sendOne } from "@/lib/comms/sender";
import { addApprovedVendor, retentionSweep } from "@/lib/lifecycle";
import { STATUS } from "@/lib/status";
import { STAGES, stageIndex, type StageOutcome } from "./stages";

export const LEASE_MARGIN_MS = 15_000; // the lease always outlives the budget
const CODE_SHA = process.env.CODE_SHA ?? "dev";

type ClaimedJob = {
  id: string;
  org_id: string;
  run_id: string;
  stage: string;
  document_id: string | null;
  attempts: number;
  max_attempts: number;
  budget_ms: number;
  last_error: string | null;
};

class BudgetExceeded extends Error {
  constructor(stage: string, ms: number) {
    super(`Stage "${stage}" exceeded its ${ms / 1000}s budget and was stopped.`);
  }
}

/** Run fn under our own deadline, not the platform's. The signal lets real work actually stop. */
async function withBudget<T>(stage: string, ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new BudgetExceeded(stage, ms));
    }, ms);
  });
  try {
    return await Promise.race([fn(ac.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const RETURNING = sql.raw("RETURNING id, org_id, run_id, stage, document_id, attempts, max_attempts, budget_ms, last_error");

/** Jobs whose lease expired on their last allowed attempt: nothing will retry them, so fail the run visibly. */
async function sweepExhausted(db: DB) {
  const dead = rowsOf<ClaimedJob>(
    await db.execute(sql`
      UPDATE jobs SET status = 'failed', finished_at = now(),
             last_error = coalesce(last_error, 'Lease expired on the final attempt (the function stopped mid-stage).')
      WHERE status = 'running' AND lease_expires_at < now() AND attempts >= max_attempts
      ${RETURNING}`),
  );
  for (const j of dead) await failRun(db, j, j.last_error ?? "lease expired");
}

async function claim(db: DB, remainingMs: number): Promise<ClaimedJob | undefined> {
  const [job] = rowsOf<ClaimedJob>(
    await db.execute(sql`
      UPDATE jobs SET status = 'running', attempts = attempts + 1,
             lease_expires_at = now() + ((budget_ms + ${LEASE_MARGIN_MS}) * interval '1 millisecond')
      WHERE id = (
        SELECT id FROM jobs
        WHERE (status = 'queued' OR (status = 'running' AND lease_expires_at < now()))
          AND attempts < max_attempts
          AND budget_ms <= ${remainingMs}
        ORDER BY created_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED)
      ${RETURNING}`),
  );
  return job;
}

async function failRun(db: DB, job: ClaimedJob, error: string) {
  const [run] = await db.select().from(runs).where(eq(runs.id, job.run_id));
  if (!run || run.status !== "running") return;
  const stage = STAGES[stageIndex(job.stage)]?.label ?? job.stage;
  const decision = {
    status: STATUS.pendingInternal,
    summary: `Automation failed at ${stage} after ${job.attempts} attempts: ${error}`,
    nextAction: "A person picks this up from the task queue (automation_failed task).",
  };
  await db.transaction(async (tx) => {
    await tx.update(runs).set({ status: "failed", finishedAt: new Date(), decision }).where(eq(runs.id, run.id));
    await tx
      .update(submissions)
      .set({ status: STATUS.pendingInternal, updatedAt: new Date() })
      .where(eq(submissions.id, run.submissionId));
    await tx.insert(tasks).values({
      orgId: run.orgId,
      submissionId: run.submissionId,
      kind: "automation_failed",
      payload: { runId: run.id, stage: job.stage, error, attempts: job.attempts },
    });
    await tx.insert(runEvents).values({
      orgId: run.orgId,
      runId: run.id,
      stage: "decision",
      jobAttempt: 1,
      kind: "decision",
      payload: decision,
    });
    await tx.insert(auditLog).values({
      orgId: run.orgId,
      submissionId: run.submissionId,
      actor: "system",
      action: "automation_failed",
      detail: { runId: run.id, stage: job.stage, error },
    });
  });
}

async function recordOutcome(
  db: DB,
  job: ClaimedJob,
  run: typeof runs.$inferSelect,
  outcome: StageOutcome,
  ms: number,
) {
  // Results are upserts keyed on (run, stage, check): re-running a stage is safe (§12, point 4).
  for (const c of outcome.checks) {
    const values = {
      orgId: job.org_id,
      runId: job.run_id,
      stage: job.stage,
      checkId: c.checkId,
      ruleId: c.ruleId ?? null,
      ruleSetId: run.ruleSetId,
      codeSha: CODE_SHA,
      status: c.status,
      class: c.class ?? null,
      explanation: c.explanation,
      carriedOver: !!c.carriedOver,
      // ask / tasks / corrections ride along so the decision stage can rebuild every CheckResult from the table.
      evidence: { ...(c.evidence ?? {}), title: c.title, stubUntil: c.stubUntil ?? null, ask: c.ask ?? null, tasks: c.tasks ?? null, corrections: c.corrections ?? null },
    };
    await db
      .insert(checkResults)
      .values(values)
      .onConflictDoUpdate({ target: [checkResults.runId, checkResults.stage, checkResults.checkId], set: values });
    await db.insert(runEvents).values({
      orgId: job.org_id,
      runId: job.run_id,
      stage: job.stage,
      jobAttempt: job.attempts,
      kind: "check",
      payload: { ...c, documentId: job.document_id },
    });
  }

  const stage = STAGES[stageIndex(job.stage)];
  const next = STAGES[stageIndex(job.stage) + 1];
  const flagged = outcome.checks.some((c) => c.status === "fail" || c.status === "warn");
  const stubbed = outcome.checks.some((c) => c.status === "stub");
  // A stage whose checks are all stubs ran, but checked nothing: never report that as "passed".
  const endStatus = flagged
    ? "flagged"
    : outcome.checks.length === 0
      ? "done"
      : outcome.checks.every((c) => c.status === "stub")
        ? "stubbed"
        : "passed";

  await db.transaction(async (tx) => {
    // Only the attempt that still owns the job may finish it.
    const owned = rowsOf<{ id: string }>(
      await tx.execute(sql`
        UPDATE jobs SET status = 'done', finished_at = now(), lease_expires_at = NULL
        WHERE id = ${job.id} AND status = 'running' AND attempts = ${job.attempts}
        RETURNING id`),
    );
    if (!owned.length) return;

    await tx.insert(runEvents).values({
      orgId: job.org_id,
      runId: job.run_id,
      stage: job.stage,
      jobAttempt: job.attempts,
      kind: "stage_end",
      payload: { status: endStatus, ms, stubbed, documentId: job.document_id },
    });
    await tx.insert(auditLog).values({
      orgId: job.org_id,
      submissionId: run.submissionId,
      actor: "system",
      action: "stage_completed",
      detail: { runId: run.id, stage: job.stage, attempt: job.attempts, ms, checks: outcome.checks.length },
    });

    for (const m of outcome.outbox ?? []) await enqueue(tx, { ...m, orgId: job.org_id, submissionId: run.submissionId, runId: run.id });

    for (const t of outcome.tasks ?? []) {
      await tx.insert(tasks).values({
        orgId: job.org_id,
        submissionId: run.submissionId,
        kind: t.kind,
        payload: { ...t.payload, title: t.title, runId: run.id },
        sourceCheckIds: t.sourceCheckIds,
      });
    }

    if (outcome.approvedVendor) await addApprovedVendor(tx, { orgId: job.org_id, submissionId: run.submissionId, ...outcome.approvedVendor });

    if (outcome.decision) {
      await tx.update(runs).set({ decision: outcome.decision }).where(eq(runs.id, run.id));
      await tx
        .update(submissions)
        .set({ status: outcome.decision.status, updatedAt: new Date(), ...(outcome.submissionPatch ?? {}) })
        .where(eq(submissions.id, run.submissionId));
      await tx.insert(runEvents).values({
        orgId: job.org_id,
        runId: job.run_id,
        stage: job.stage,
        jobAttempt: job.attempts,
        kind: "decision",
        payload: outcome.decision,
      });
    }

    // A per-document stage hands over only when its last document finishes. The run row lock serialises
    // siblings finishing at the same moment, so exactly one of them sees "none left" and enqueues the next stage.
    if (stage.perDocument) {
      await tx.execute(sql`SELECT id FROM runs WHERE id = ${run.id} FOR UPDATE`);
      const [left] = rowsOf<{ n: number }>(
        await tx.execute(sql`SELECT count(*)::int AS n FROM jobs WHERE run_id = ${run.id} AND stage = ${job.stage} AND status <> 'done'`),
      );
      if (left && left.n > 0) return;
    }
    if (next) {
      if (next.perDocument) {
        const docs = await tx
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.submissionId, run.submissionId), eq(documents.attempt, run.attempt)));
        for (const d of docs)
          await tx.insert(jobs).values({ orgId: job.org_id, runId: job.run_id, stage: next.id, documentId: d.id, budgetMs: next.budgetMs }).onConflictDoNothing();
      } else {
        await tx.insert(jobs).values({ orgId: job.org_id, runId: job.run_id, stage: next.id, budgetMs: next.budgetMs }).onConflictDoNothing();
      }
    } else {
      await tx
        .update(runs)
        .set({ status: "done", finishedAt: new Date() })
        .where(and(eq(runs.id, run.id), eq(runs.status, "running")));
    }
  });
}

export async function drain({ deadline }: { deadline: number }): Promise<{ ran?: string; attempt?: number; mail?: string }> {
  const db = await getDb();
  await sweepExhausted(db);
  const job = await claim(db, deadline - Date.now() - 1_000);
  if (!job) {
    // No pipeline work: send one queued message instead (the outbox rides the same heartbeat, §12 point 7).
    if (deadline - Date.now() < 15_000) return {};
    await retentionSweep(db); // deployed demo: non-fixture submissions go after 24 h (at most every 10 min per instance)
    const m = await sendOne(db);
    return m ? { mail: m.sent ? "sent" : m.failed ? "failed" : "retry" } : {};
  }

  const stage = STAGES[stageIndex(job.stage)];
  const [run] = await db.select().from(runs).where(eq(runs.id, job.run_id));

  if (job.attempts > 1 && !job.last_error) {
    // The previous attempt's lease ran out without it finishing: the function died mid-stage.
    await db.insert(runEvents).values({
      orgId: job.org_id,
      runId: job.run_id,
      stage: job.stage,
      jobAttempt: job.attempts,
      kind: "stalled",
      payload: { previousAttempt: job.attempts - 1, documentId: job.document_id },
    });
  }
  await db.insert(runEvents).values({
    orgId: job.org_id,
    runId: job.run_id,
    stage: job.stage,
    jobAttempt: job.attempts,
    kind: "stage_start",
    payload: { budgetMs: job.budget_ms, attempt: job.attempts, maxAttempts: job.max_attempts, documentId: job.document_id },
  });

  const started = performance.now();
  try {
    const outcome = await withBudget(stage.id, job.budget_ms, (signal) =>
      stage.run({ db, runId: run.id, submissionId: run.submissionId, orgId: run.orgId, attempt: run.attempt, documentId: job.document_id, signal }),
    );
    await recordOutcome(db, job, run, outcome, Math.round(performance.now() - started));
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const [res] = rowsOf<{ status: string }>(
      await db.execute(sql`
        UPDATE jobs SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
               last_error = ${error}, lease_expires_at = NULL,
               finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END
        WHERE id = ${job.id} AND status = 'running' AND attempts = ${job.attempts}
        RETURNING status`),
    );
    await db.insert(runEvents).values({
      orgId: job.org_id,
      runId: job.run_id,
      stage: job.stage,
      jobAttempt: job.attempts,
      kind: "stage_end",
      payload: { status: "failed", error, ms: Math.round(performance.now() - started), willRetry: res?.status === "queued", documentId: job.document_id },
    });
    if (res?.status === "failed") await failRun(db, job, error);
  }
  return { ran: job.stage, attempt: job.attempts };
}
