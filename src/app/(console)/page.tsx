import Link from "next/link";
import { connection } from "next/server";
import { FlaskConicalIcon, InboxIcon, PlusIcon } from "lucide-react";
import { PageHeader, SectionHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { getDashboard } from "@/lib/dashboard";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { MethodMix } from "./dashboard/method-mix";
import { SubmissionsTable } from "./dashboard/submissions-table";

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
    <div className="flex flex-col gap-1.5 px-5 py-4">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="tabular text-[26px] leading-none font-medium">{value}</span>
      <span className="h-4 text-[11px] text-muted-foreground">{note}</span>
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
    <div className="flex flex-col gap-9">
      <PageHeader
        title="Submissions"
        description="Every vendor submission, how it was read, and why it was decided the way it was."
        actions={
          <>
            <Link href="/samples" className={buttonVariants({ variant: "outline" })}>
              <FlaskConicalIcon data-icon="inline-start" />
              Run a sample
            </Link>
            <Link href="/invites" className={buttonVariants()}>
              <PlusIcon data-icon="inline-start" />
              Invite a vendor
            </Link>
          </>
        }
      />

      <section aria-label="Key figures" className="grid grid-cols-2 divide-x divide-y rounded-lg border bg-card sm:grid-cols-3 sm:divide-y-0 lg:grid-cols-6 [&>*:nth-child(n+4)]:max-lg:border-t">
        <Kpi label="Submissions" value={k.submissions} />
        <Kpi label="Auto-approved" value={k.autoApprovedPct === null ? "—" : `${k.autoApprovedPct}%`} note="of decided" />
        <Kpi label="Awaiting vendor" value={k.pendingVendor} />
        <Kpi label="In review" value={k.pendingReview} note="internal + security" />
        <Kpi label="Rejected" value={k.rejected} />
        <Kpi label="Median time to decision" value={duration(k.medianDecisionMs)} />
      </section>

      {d.rows.length === 0 ? (
        <Empty className="rounded-lg border border-dashed bg-card py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>No submissions yet</EmptyTitle>
            <EmptyDescription>Onboarding is by invitation. Create an invite and open its link as the vendor, or run a sample.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center gap-2">
            <Link href="/samples" className={buttonVariants({ variant: "outline" })}>
              Run a sample
            </Link>
            <Link href="/invites" className={buttonVariants()}>
              Invite a vendor
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <SubmissionsTable rows={d.rows} />
      )}

      <section className="flex flex-col gap-3">
        <SectionHeader title="Automation" meta="This company's figures only; nothing is pooled across companies." />
        <div className="grid rounded-lg border bg-card lg:grid-cols-2 lg:divide-x max-lg:divide-y">
          <div className="flex flex-col gap-5 p-5">
            <div>
              <h3 className="text-sm font-medium">Reading cost</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">The cheapest reliable method reads first.</p>
            </div>
            <MethodMix mix={d.mix} />
            <dl className="grid grid-cols-2 gap-4 border-t pt-4">
              <div>
                <dt className="text-xs text-muted-foreground">OCR jobs per onboarding</dt>
                <dd className="tabular mt-1 text-lg font-medium">{d.perOnboarding.ocrJobs.toFixed(2)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">AI calls per onboarding</dt>
                <dd className="tabular mt-1 text-lg font-medium">{d.perOnboarding.aiCalls.toFixed(2)}</dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col gap-5 p-5 text-sm">
            <div>
              <h3 className="text-sm font-medium">Accuracy</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">How far the rules can be trusted to decide alone.</p>
            </div>
            <dl className="flex flex-col divide-y">
              <div className="grid grid-cols-[9rem_1fr] gap-4 pb-3">
                <dt className="text-xs text-muted-foreground">Auto-approval</dt>
                <dd>
                  <span className="font-medium">{a.autoApprove === "on" ? "On" : "Shadow mode"}</span>
                  <span className="block text-xs text-muted-foreground">
                    {a.autoApprove === "on" ? "Clean submissions are approved by the rules. Vendors with no sponsor still wait for a person." : "Every outcome waits for a person's sign-off."}
                  </span>
                </dd>
              </div>
              <div className="grid grid-cols-[9rem_1fr] gap-4 py-3">
                <dt className="text-xs text-muted-foreground">Audit of auto-approvals</dt>
                <dd>
                  {a.auditedUniform === 0
                    ? `None resolved yet · ${a.auditsOpen} open`
                    : a.falseApprovals === 0
                      ? `0 false approvals in ${a.auditedUniform} audited (under ${bound}% at 95% confidence)`
                      : `${a.falseApprovals} false approval${a.falseApprovals > 1 ? "s" : ""} in ${a.auditedUniform} audited — auto-approval switched itself off`}
                  {a.auditedUniform === 0 && <span className="block text-xs text-muted-foreground">Every one of the first 50 auto-approvals is audited.</span>}
                </dd>
              </div>
              <div className="grid grid-cols-[9rem_1fr] gap-4 pt-3">
                <dt className="text-xs text-muted-foreground">False alarms by check</dt>
                <dd>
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
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </div>
  );
}
