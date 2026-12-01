// Everything the submission detail page shows (SPEC.md §9): documents, attempts side by side, the latest
// decision, emails, tasks, and the immutable audit timeline. The account number is shown as its last 4 only.
import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { auditLog, documents, outbox, ruleSets, runs, submissions, tasks } from "@/db/schema";
import type { DocRead } from "@/lib/checks/types";
import { sendingBlockedReason } from "@/lib/comms/sender";
import { actionsFor } from "@/lib/review";

export async function getSubmissionDetail(id: string) {
  const db = await getDb();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, id));
  if (!sub) return null;
  const form = sub.form as Record<string, unknown> & { bank?: { account_last4?: string } };
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, sub.ruleSetId));
  const runRows = await db.select().from(runs).where(eq(runs.submissionId, id)).orderBy(asc(runs.startedAt));
  const docRows = await db.select().from(documents).where(eq(documents.submissionId, id)).orderBy(asc(documents.attempt), asc(documents.slot));
  const messages = await db.select().from(outbox).where(eq(outbox.submissionId, id)).orderBy(asc(outbox.createdAt));
  const taskRows = await db.select().from(tasks).where(eq(tasks.submissionId, id)).orderBy(desc(tasks.createdAt));
  const audit = await db.select().from(auditLog).where(eq(auditLog.submissionId, id)).orderBy(asc(auditLog.seq));

  return {
    id: sub.id,
    type: sub.type,
    status: sub.status,
    isFixture: sub.isFixture,
    attempt: sub.currentAttempt,
    createdAt: sub.createdAt,
    ruleSetVersion: rs?.version ?? null,
    vendor: String(form.legal_name ?? "—"),
    form: {
      legal_name: form.legal_name,
      trade_name: form.trade_name,
      entity_type: form.entity_type,
      gstin: form.gstin,
      pan: form.pan,
      state: form.state,
      account_holder: form.account_holder,
      account: form.bank?.account_last4 ? `••••${form.bank.account_last4}` : null,
      ifsc: form.ifsc,
      contact: `${form.contact_name ?? ""} · ${form.contact_email ?? ""}`,
    } as Record<string, unknown>,
    actions: actionsFor(sub.status),
    needsVerificationSource: taskRows.some((t) => t.status === "open" && t.kind === "security_review"),
    runs: runRows.map((r) => {
      const d = (r.decision ?? {}) as { status?: string; summary?: string; corrections?: unknown[] };
      const m = (r.metrics ?? {}) as { changed?: string[]; reEvaluationOf?: string; why?: string };
      return {
        id: r.id,
        attempt: r.attempt,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        codeSha: r.codeSha,
        decision: d.status ?? null,
        summary: d.summary ?? null,
        trigger: m.changed ? `Resubmission: ${m.changed.map((c) => c.replace("doc:", "new ").replaceAll("_", " ")).join(", ")}` : m.reEvaluationOf ? `Re-evaluation: ${m.why ?? "a person entered a value"}` : "Submission",
      };
    }),
    documents: docRows.map((d) => {
      const read = d.extraction as DocRead | null;
      return {
        id: d.id,
        attempt: d.attempt,
        slot: d.slot,
        filename: d.filename,
        mime: d.mime,
        size: d.size,
        classifiedAs: read?.classification?.type ?? null,
        method: read?.method ?? null,
        carried: !!read?.carriedFromAttempt,
      };
    }),
    messages: messages.map((m) => ({
      id: m.id,
      channel: m.channel,
      to: m.to,
      subject: m.subject,
      body: m.body,
      status: m.status,
      attempts: m.attempts,
      sentAt: m.sentAt,
      deliveredTo: m.deliveredTo,
      lastError: m.lastError,
      createdAt: m.createdAt,
    })),
    sendingBlocked: sendingBlockedReason(),
    tasks: taskRows.map((t) => ({
      id: t.id,
      kind: t.kind,
      status: t.status,
      title: String((t.payload as { title?: string }).title ?? t.kind),
      resolvedBy: t.resolvedBy,
      resolutionReason: t.resolutionReason,
      verificationSource: t.verificationSource,
      createdAt: t.createdAt,
    })),
    audit: audit.map((a) => ({ seq: a.seq, ts: a.ts, actor: a.actor, action: a.action, detail: a.detail as Record<string, unknown> })),
  };
}
export type SubmissionDetail = NonNullable<Awaited<ReturnType<typeof getSubmissionDetail>>>;
