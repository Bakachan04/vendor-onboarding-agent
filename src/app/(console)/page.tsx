import Link from "next/link";
import { connection } from "next/server";
import { InboxIcon, MailPlusIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { getDashboard } from "@/lib/dashboard";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { MethodMix } from "./dashboard/method-mix";
import { SubmissionsTable } from "./dashboard/submissions-table";
import { SampleRunner } from "./samples/sample-runner";

export const maxDuration = 60;
export const metadata = { title: "Submissions" };

function duration(ms: number | null) {
  if (ms === null) return "—";
  const s = ms / 1000;
  if (s < 90) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  const m = s / 60;
  if (m < 90) return `${m.toFixed(0)} min`;
  return `${(m / 60).toFixed(1)} h`;
}

function Kpi({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border bg-card px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="tabular text-2xl font-semibold tracking-tight">{value}</span>
      {note && <span className="text-[11px] text-muted-foreground">{note}</span>}
    </div>
  );
}

export default async function SubmissionsPage() {
  await connection();
  scheduleDrain(); // a dashboard visit is a heartbeat too (SPEC.md §12)
  const d = await getDashboard();
  const k = d.kpis;
  const a = d.accuracy;
  const bound = a.auditedUniform > 0 ? Math.round((3 / a.auditedUniform) * 1000) / 10 : null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Submissions</h1>
          <p className="mt-1 text-sm text-muted-foreground">Every vendor submission, how it was read and decided, and how far the automation can be trusted.</p>
        </div>
        <Link href="/invites" className={buttonVariants()}>
          <MailPlusIcon data-icon="inline-start" />
          Invite a vendor
        </Link>
      </div>

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Submissions" value={k.submissions} />
        <Kpi label="Auto-approved" value={k.autoApprovedPct === null ? "—" : `${k.autoApprovedPct}%`} note="of decided submissions" />
        <Kpi label="Awaiting vendor" value={k.pendingVendor} />
        <Kpi label="In review" value={k.pendingReview} note="internal + security" />
        <Kpi label="Rejected" value={k.rejected} />
        <Kpi label="Median time to decision" value={duration(k.medianDecisionMs)} />
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <h2 className="text-sm font-semibold">Reading cost</h2>
          <MethodMix mix={d.mix} />
          <dl className="grid grid-cols-2 gap-3 border-t pt-3 text-xs">
            <div>
              <dt className="text-muted-foreground">OCR jobs per onboarding</dt>
              <dd className="tabular text-lg font-semibold">{d.perOnboarding.ocrJobs.toFixed(2)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">AI calls per onboarding</dt>
              <dd className="tabular text-lg font-semibold">{d.perOnboarding.aiCalls.toFixed(2)}</dd>
            </div>
          </dl>
          <p className="text-[11px] text-muted-foreground">Integrity-scan time per document arrives with the scan (Day 6) and will be its own figure, never folded into Text.</p>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border bg-card p-5 text-sm">
          <h2 className="text-sm font-semibold">Accuracy</h2>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Auto-approval</span>
            <span>
              <span className="font-medium">{a.autoApprove === "on" ? "On" : "Shadow"}</span>
              <span className="text-muted-foreground">
                {a.autoApprove === "on" ? " — demo org, not earned via shadow mode (needs 200 signed-off decisions with no false approval)" : " — every outcome waits for a person's sign-off"}
              </span>
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Audit of auto-approvals</span>
            <span>
              {a.auditedUniform === 0
                ? `No audits resolved yet · ${a.auditsOpen} open (every one of the first 50 is audited)`
                : a.falseApprovals === 0
                  ? `0 false approvals in ${a.auditedUniform} randomly audited → under ${bound}% at 95% confidence`
                  : `${a.falseApprovals} false approval${a.falseApprovals > 1 ? "s" : ""} in ${a.auditedUniform} audited — auto-approval has switched itself off`}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">False-alarm rate per check (from how people resolved its tasks)</span>
            {a.falseAlarm.length === 0 ? (
              <span className="text-muted-foreground">No resolved flags yet.</span>
            ) : (
              <table className="w-full text-xs">
                <tbody>
                  {a.falseAlarm.slice(0, 6).map((c) => (
                    <tr key={c.checkId} className="border-t first:border-t-0">
                      <th scope="row" className="py-1 text-left font-mono font-normal">
                        {c.checkId}
                      </th>
                      <td className="tabular py-1 text-right">
                        {c.falseAlarms} of {c.total}
                      </td>
                      <td className="tabular w-12 py-1 text-right text-muted-foreground">{Math.round((c.falseAlarms / c.total) * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p className="mt-auto text-[11px] text-muted-foreground">Figures are this company&apos;s only; nothing here is pooled across companies.</p>
        </section>
      </div>

      <SampleRunner />

      {d.rows.length === 0 ? (
        <Empty className="rounded-xl border border-dashed bg-card py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>No submissions yet</EmptyTitle>
            <EmptyDescription>Onboarding is by invitation. Create an invite, open its link as the vendor, and submit — or run a sample above.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link href="/invites" className={buttonVariants({ variant: "outline" })}>
              Create an invite
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <SubmissionsTable rows={d.rows} />
      )}
    </div>
  );
}
