// Dashboard figures (SPEC.md §9): outcomes, time to decision, how each value was read (method mix), OCR jobs
// and AI calls per onboarding, and the accuracy panel. Everything is computed from stored runs, documents and
// tasks — nothing is estimated. Fixture runs count like any other and are labelled as such in the table.
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { DEMO_ORG_ID } from "@/db/seed";
import { auditLog, documents, ruleSets, runs, submissions, tasks } from "@/db/schema";
import type { DocRead } from "@/lib/checks/types";
import { readParams } from "@/lib/rules/params";
import { STATUS } from "@/lib/status";

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export async function getDashboard() {
  const db = await getDb();
  const subs = await db.select().from(submissions).where(eq(submissions.orgId, DEMO_ORG_ID)).orderBy(desc(submissions.createdAt));
  const runRows = await db.select().from(runs).where(eq(runs.orgId, DEMO_ORG_ID));
  const docRows = await db.select().from(documents).where(eq(documents.orgId, DEMO_ORG_ID));
  const taskRows = await db.select().from(tasks).where(eq(tasks.orgId, DEMO_ORG_ID));
  const reviewerApprovals = new Set(
    (await db.select({ submissionId: auditLog.submissionId, action: auditLog.action }).from(auditLog).where(eq(auditLog.action, "reviewer_approve"))).map((a) => a.submissionId),
  );

  const runsBySub = new Map<string, typeof runRows>();
  for (const r of runRows) runsBySub.set(r.submissionId, [...(runsBySub.get(r.submissionId) ?? []), r].sort((a, b) => +a.startedAt - +b.startedAt));

  // Outcomes
  const count = (st: string) => subs.filter((s) => s.status === st).length;
  const approved = count(STATUS.approved) + count(STATUS.awaitingSignoff);
  const autoApproved = subs.filter((s) => s.status === STATUS.approved && !reviewerApprovals.has(s.id)).length;
  const decided = subs.filter((s) => s.status !== STATUS.running && s.status !== STATUS.received).length;

  // Time to decision: from intake to the first run that reached a decision.
  const decisionMs: number[] = [];
  for (const s of subs) {
    const first = (runsBySub.get(s.id) ?? []).find((r) => r.finishedAt && r.decision);
    if (first?.finishedAt) decisionMs.push(+first.finishedAt - +s.createdAt);
  }

  // How each value was read: every found field on every document actually read (carried copies count once).
  const mix: Record<string, number> = { text_layer: 0, ocr: 0, ai_fallback: 0, human: 0 };
  let ocrJobs = 0;
  let aiCalls = 0;
  for (const d of docRows) {
    const read = d.extraction as DocRead | null;
    if (!read || read.carriedFromAttempt) continue;
    if (read.method === "ocr") ocrJobs++;
    aiCalls += read.ladder?.calls ?? 0;
    for (const f of Object.values(read.fields ?? {})) if (f.found && f.method in mix) mix[f.method]++;
  }

  // Accuracy panel
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.orgId, DEMO_ORG_ID)).orderBy(desc(ruleSets.version)).limit(1);
  const params = readParams(rs?.content);
  const audits = taskRows.filter((t) => t.kind === "audit");
  const auditedUniform = audits.filter((t) => t.status === "resolved" && (t.auditDraw ?? "uniform") === "uniform");
  const falseApprovals = auditedUniform.filter((t) => t.resolutionReason === "false_approval").length;
  const resolvedFlags = taskRows.filter((t) => t.status === "resolved" && t.sourceCheckIds.length && t.resolutionReason && t.resolutionReason !== "agree");
  const byCheck = new Map<string, { total: number; falseAlarms: number }>();
  for (const t of resolvedFlags)
    for (const c of t.sourceCheckIds) {
      const cur = byCheck.get(c) ?? { total: 0, falseAlarms: 0 };
      cur.total++;
      if (t.resolutionReason?.startsWith("false_alarm")) cur.falseAlarms++;
      byCheck.set(c, cur);
    }

  const latestRun = (id: string) => (runsBySub.get(id) ?? []).at(-1);
  return {
    kpis: {
      submissions: subs.length,
      autoApprovedPct: decided ? Math.round((autoApproved / decided) * 100) : null,
      approved,
      pendingVendor: count(STATUS.pendingVendor),
      pendingReview: count(STATUS.pendingInternal) + count(STATUS.pendingSecurity),
      rejected: count(STATUS.rejected),
      medianDecisionMs: median(decisionMs),
    },
    mix,
    perOnboarding: { ocrJobs: subs.length ? ocrJobs / subs.length : 0, aiCalls: subs.length ? aiCalls / subs.length : 0, onboardings: subs.length },
    accuracy: {
      autoApprove: params.auto_approve,
      auditsOpen: audits.filter((t) => t.status === "open").length,
      auditedUniform: auditedUniform.length,
      falseApprovals,
      falseAlarm: [...byCheck.entries()].map(([checkId, v]) => ({ checkId, ...v })).sort((a, b) => b.total - a.total),
    },
    rows: subs.map((s) => {
      const r = latestRun(s.id);
      return {
        id: s.id,
        vendor: String((s.form as { legal_name?: string }).legal_name ?? "—"),
        type: s.type,
        status: s.status,
        risk: ((r?.decision ?? {}) as { riskScore?: number }).riskScore ?? null,
        attempts: s.currentAttempt,
        isFixture: s.isFixture,
        updatedAt: s.updatedAt,
        runId: r?.id ?? null,
      };
    }),
  };
}
export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;
