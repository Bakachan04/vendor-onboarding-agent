// Rung 4 — a person (SPEC.md Stage 3, §5 point 3). Data-entry and confirm-value tasks: the person's value
// becomes method "human" (exact) on the document, and once every such task on the submission is done the
// checks re-run from Field validation in a fresh run, with the reading stages carried over (§7).
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { DEMO_ORG_ID } from "@/db/seed";
import { auditLog, checkResults, documents, jobs, runEvents, runs, submissions, tasks } from "@/db/schema";
import type { DocRead } from "@/lib/checks/types";
import { decrypt } from "@/lib/crypto";
import type { Field } from "@/lib/extract/fields";
import { STAGES, stageIndex } from "@/lib/pipeline/stages";
import { STATUS } from "@/lib/status";
import { ifscFormatOk } from "@/lib/validators/banking";
import { gstinValid } from "@/lib/validators/gstin";
import { panFormatOk } from "@/lib/validators/pan";

const CODE_SHA = process.env.CODE_SHA ?? "dev";
export const VALUE_TASKS = ["data_entry", "confirm_value"] as const;

export class TaskError extends Error {}

/** Which document field a task's value lands in. */
function target(payload: Record<string, unknown>): { slot: string; field: string } {
  const slot = String(payload.slot ?? "");
  const f = String(payload.field ?? "");
  if (f === "name") return { slot, field: slot === "bank_proof" ? "account_holder" : "name" };
  if (f === "entity_type") return { slot: "gst_certificate", field: "constitution_of_business" };
  return { slot, field: f };
}

const VALIDATE: Record<string, (v: string) => string | null> = {
  gstin: (v) => (gstinValid(v) ? null : "That isn't a valid GSTIN (format, checksum or state code). Check the document again."),
  pan: (v) => (panFormatOk(v) ? null : "That isn't a valid PAN (5 letters, 4 digits, 1 letter)."),
  ifsc: (v) => (ifscFormatOk(v) ? null : "That isn't a valid IFSC (4 letters, a zero, 6 letters or digits)."),
  account_number: (v) => (/^\d{9,18}$/.test(v) ? null : "An account number is 9–18 digits."),
};
const normalise = (field: string, v: string) =>
  ["gstin", "pan", "ifsc"].includes(field) ? v.replace(/\s+/g, "").toUpperCase() : field === "account_number" ? v.replace(/[\s-]/g, "") : v.trim();

export async function listTasks() {
  const db = await getDb();
  const rows = await db.select().from(tasks).where(eq(tasks.orgId, DEMO_ORG_ID)).orderBy(desc(tasks.createdAt)).limit(200);
  const subIds = [...new Set(rows.map((r) => r.submissionId).filter((x): x is string => !!x))];
  const subs = subIds.length ? await db.select().from(submissions).where(inArray(submissions.id, subIds)) : [];
  const docs = subIds.length ? await db.select({ id: documents.id, submissionId: documents.submissionId, slot: documents.slot, attempt: documents.attempt, filename: documents.filename, mime: documents.mime }).from(documents).where(inArray(documents.submissionId, subIds)) : [];
  return rows.map((t) => {
    const sub = subs.find((s) => s.id === t.submissionId);
    const p = (t.payload ?? {}) as Record<string, unknown>;
    const tg = target(p);
    const doc = docs.find((d) => d.submissionId === t.submissionId && d.slot === tg.slot && d.attempt === sub?.currentAttempt);
    return {
      id: t.id,
      kind: t.kind,
      status: t.status,
      title: String(p.title ?? t.kind),
      payload: p,
      createdAt: t.createdAt,
      resolvedBy: t.resolvedBy,
      resolutionReason: t.resolutionReason,
      submissionId: t.submissionId,
      vendor: (sub?.form as { legal_name?: string } | undefined)?.legal_name ?? "—",
      submissionStatus: sub?.status ?? null,
      runId: p.runId ? String(p.runId) : null,
      document: doc ? { id: doc.id, filename: doc.filename, mime: doc.mime } : null,
      field: tg.field,
    };
  });
}
export type TaskRow = Awaited<ReturnType<typeof listTasks>>[number];

/**
 * Resolve a data-entry or confirm-value task. `value` is what the person reads on the document. For the
 * account number the person types the number they see; the server compares it with the double-typed one,
 * so the full number is never shown and "looks the same" can't be clicked through (DECISIONS #3).
 */
export async function resolveValueTask(args: { taskId: string; actor: string; value: string }) {
  const db = await getDb();
  const [task] = await db.select().from(tasks).where(eq(tasks.id, args.taskId));
  if (!task || task.status !== "open" || !(VALUE_TASKS as readonly string[]).includes(task.kind)) throw new TaskError("This task is already resolved or can't be resolved here.");
  const p = task.payload as Record<string, unknown>;
  const { slot, field } = target(p);
  const value = normalise(field, args.value);
  if (!value) throw new TaskError("Enter the value you see on the document.");
  const bad = VALIDATE[field]?.(value);
  if (bad) throw new TaskError(bad);

  const [sub] = await db.select().from(submissions).where(eq(submissions.id, task.submissionId!));
  const [doc] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.submissionId, sub.id), eq(documents.slot, slot), eq(documents.attempt, sub.currentAttempt)));
  if (!doc) throw new TaskError("The document for this task is missing.");
  const read = (doc.extraction ?? {}) as DocRead;
  const before = read.fields?.[field];

  // Reason code (SPEC.md §5 "Measuring accuracy"): who was wrong — our reader, the vendor, or nobody we can tell.
  let reason: string;
  const typed = field === "account_number" ? decrypt((sub.form as { bank: { account_number_enc: string } }).bank.account_number_enc) : String((sub.form as Record<string, unknown>)[field === "account_holder" ? "account_holder" : field] ?? "");
  if (task.kind === "data_entry") reason = "false_alarm_extraction";
  else if (value === typed || value.toUpperCase() === typed.toUpperCase()) reason = "false_alarm_extraction"; // the read was wrong
  else if (before?.value && value === before.value) reason = field === "account_number" ? "real_problem" : "vendor_error"; // the read was right
  else reason = "real_problem";

  const human: Field = { value, found: true, confidence: 1, method: "human", note: `entered by ${args.actor}${before?.found ? `; the ${before.method} read was ${field === "account_number" ? `••••${String(before.value).slice(-4)}` : before.value}` : ""}` };
  const next: DocRead = { ...read, fields: { ...(read.fields ?? {}), [field]: human } };

  await db.transaction(async (tx) => {
    await tx.update(documents).set({ extraction: next }).where(eq(documents.id, doc.id));
    await tx.update(tasks).set({ status: "resolved", resolvedBy: args.actor, resolvedAt: new Date(), resolutionReason: reason }).where(eq(tasks.id, task.id));
    await tx.insert(auditLog).values({
      orgId: task.orgId,
      submissionId: sub.id,
      actor: args.actor,
      action: "value_entered",
      detail: { taskId: task.id, kind: task.kind, slot, field, value: field === "account_number" ? `••••${value.slice(-4)}` : value, reason },
    });
  });

  const open = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.submissionId, sub.id), eq(tasks.status, "open"), inArray(tasks.kind, [...VALUE_TASKS])));
  if (open.length) return { rerun: null, remaining: open.length };
  return { rerun: await reEvaluate(sub.id, args.actor, "values entered or confirmed by a person"), remaining: 0 };
}

const CARRY = ["intake", "document_check", "extraction"];

/**
 * A fresh run for the same attempt: the reading stages are carried over (their results don't depend on the
 * person's value), Field validation onward re-runs against the documents as they now stand.
 */
export async function reEvaluate(submissionId: string, actor: string, why: string): Promise<string> {
  const db = await getDb();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
  const [prev] = await db.select().from(runs).where(eq(runs.submissionId, submissionId)).orderBy(desc(runs.startedAt)).limit(1);
  if (!prev) throw new TaskError("No earlier run to re-evaluate.");

  return db.transaction(async (tx) => {
    const [run] = await tx
      .insert(runs)
      .values({ orgId: sub.orgId, submissionId: sub.id, attempt: sub.currentAttempt, ruleSetId: sub.ruleSetId, codeSha: CODE_SHA, status: "running", metrics: { reEvaluationOf: prev.id, why } })
      .returning();

    const carried = await tx.select().from(checkResults).where(and(eq(checkResults.runId, prev.id), inArray(checkResults.stage, CARRY)));
    for (const c of carried) {
      const { id: _id, runId: _r, ...rest } = c;
      void _id;
      void _r;
      await tx.insert(checkResults).values({ ...rest, runId: run.id, carriedOver: true });
    }
    // Copy the carried stages' final events so the live view shows them, marked as carried over.
    const prevEvents = await tx.select().from(runEvents).where(and(eq(runEvents.runId, prev.id), inArray(runEvents.stage, CARRY))).orderBy(runEvents.seq);
    const lastAttempt = new Map<string, number>();
    for (const e of prevEvents) {
      const k = `${e.stage}:${(e.payload as { documentId?: string }).documentId ?? ""}`;
      lastAttempt.set(k, Math.max(lastAttempt.get(k) ?? 0, e.jobAttempt));
    }
    for (const e of prevEvents) {
      const k = `${e.stage}:${(e.payload as { documentId?: string }).documentId ?? ""}`;
      if (e.jobAttempt !== lastAttempt.get(k) || (e.kind !== "check" && e.kind !== "stage_end")) continue;
      await tx.insert(runEvents).values({ orgId: e.orgId, runId: run.id, stage: e.stage, jobAttempt: 1, kind: e.kind, payload: { ...(e.payload as object), carriedOver: true } });
    }
    const prevJobs = await tx.select().from(jobs).where(and(eq(jobs.runId, prev.id), inArray(jobs.stage, CARRY)));
    for (const j of prevJobs)
      await tx.insert(jobs).values({ orgId: j.orgId, runId: run.id, stage: j.stage, documentId: j.documentId, status: "done", attempts: 0, budgetMs: j.budgetMs, finishedAt: new Date() });

    const first = STAGES[stageIndex("field_validation")];
    await tx.insert(jobs).values({ orgId: sub.orgId, runId: run.id, stage: first.id, budgetMs: first.budgetMs });
    await tx.update(submissions).set({ status: STATUS.running, updatedAt: new Date() }).where(eq(submissions.id, sub.id));
    await tx.insert(auditLog).values({ orgId: sub.orgId, submissionId: sub.id, actor, action: "re_evaluated", detail: { previousRun: prev.id, runId: run.id, why } });
    return run.id;
  });
}
