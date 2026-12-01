import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeftIcon, ArrowRightIcon, FileTextIcon, FlaskConicalIcon, ImageIcon, MailIcon } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { getSubmissionDetail } from "@/lib/submission-view";
import { cn } from "@/lib/utils";
import { DeleteSubmission } from "./delete-button";
import { CloseVerificationTask, ReviewPanel } from "./review-panel";

export const maxDuration = 60;
export const metadata = { title: "Submission" };

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const CHANNEL: Record<string, string> = { vendor: "Vendor", contact_on_file: "Contact on file", internal: "Internal" };
const FIELD: Record<string, string> = {
  legal_name: "Legal name",
  trade_name: "Trade name",
  entity_type: "Entity type",
  gstin: "GSTIN",
  pan: "PAN",
  state: "State",
  account_holder: "Account holder",
  account: "Account",
  ifsc: "IFSC",
  contact: "Contact",
};

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function auditLine(a: { action: string; detail: Record<string, unknown> }) {
  const d = a.detail;
  const bits = [d.note, d.fromStatus && `from ${d.fromStatus}`, d.verificationSource && `verified via ${d.verificationSource}`, d.why, d.stage, d.attempt && `attempt ${d.attempt}`, d.reason]
    .filter(Boolean)
    .map(String);
  return bits.join(" · ");
}

export default async function SubmissionPage(props: PageProps<"/submissions/[id]">) {
  await connection();
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  scheduleDrain();
  const s = await getSubmissionDetail(id);
  if (!s) notFound();
  const latest = s.runs.at(-1);
  const byAttempt = new Map<number, typeof s.documents>();
  for (const d of s.documents) byAttempt.set(d.attempt, [...(byAttempt.get(d.attempt) ?? []), d]);
  const openVerification = s.tasks.filter((t) => t.status === "open" && (t.kind === "bank_verification" || t.kind === "security_review"));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Link href="/" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon aria-hidden className="size-3.5" /> Submissions
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{s.vendor}</h1>
          <StatusBadge status={s.status} />
          {s.isFixture && (
            <span className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground">
              <FlaskConicalIcon aria-hidden className="size-3" /> Sample data
            </span>
          )}
        </div>
        <p className="tabular text-sm text-muted-foreground">
          {s.type === "new" ? "New vendor" : "Bank change"} · ref <span className="font-mono">{s.id.slice(0, 8).toUpperCase()}</span> · attempt {s.attempt} · rules v
          {s.ruleSetVersion} · received {when.format(s.createdAt)}
          {latest && (
            <>
              {" · "}
              <Link href={`/runs/${latest.id}`} className="inline-flex items-center gap-0.5 text-primary hover:underline">
                live run <ArrowRightIcon aria-hidden className="size-3" />
              </Link>
            </>
          )}
        </p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-8">
          <Section title="Attempts">
            <ol className="grid gap-3 sm:grid-cols-2">
              {s.runs.map((r, i) => (
                <li key={r.id} className={cn("flex flex-col gap-2 rounded-xl border bg-card p-4", i === s.runs.length - 1 && "ring-1 ring-primary/20")}>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">Attempt {r.attempt}</span>
                    {r.decision ? <StatusBadge status={r.decision} /> : <span className="text-xs text-muted-foreground">{r.status}</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">{r.trigger}</p>
                  {r.summary && <p className="line-clamp-3 text-sm">{r.summary}</p>}
                  <div className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
                    <span className="tabular">{when.format(r.startedAt)}</span>
                    <Link href={`/runs/${r.id}`} className="text-primary hover:underline">
                      Open run
                    </Link>
                  </div>
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Documents">
            <div className="flex flex-col gap-4">
              {[...byAttempt.entries()].map(([attempt, docs]) => (
                <div key={attempt}>
                  <p className="mb-2 text-xs text-muted-foreground">Attempt {attempt}</p>
                  <ul className="grid gap-3 sm:grid-cols-3">
                    {docs.map((d) => (
                      <li key={d.id} className="overflow-hidden rounded-lg border bg-card">
                        {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered preview of the stored document */}
                        <img src={`/api/documents/${d.id}/preview`} alt={`${d.filename}, uploaded as ${d.slot.replaceAll("_", " ")}`} loading="lazy" className="h-32 w-full border-b bg-muted object-contain" />
                        <div className="flex flex-col gap-0.5 p-2.5 text-xs">
                          <span className="flex items-center gap-1.5 truncate font-medium">
                            {d.mime.startsWith("image/") ? <ImageIcon aria-hidden className="size-3.5 shrink-0" /> : <FileTextIcon aria-hidden className="size-3.5 shrink-0" />}
                            {d.filename}
                          </span>
                          <span className="text-muted-foreground">
                            {d.slot.replaceAll("_", " ")}
                            {d.classifiedAs && d.classifiedAs !== d.slot && ` · reads as ${d.classifiedAs.replaceAll("_", " ")}`}
                            {d.method && ` · ${d.method === "text_layer" ? "Text" : d.method === "ocr" ? "OCR" : d.method}`}
                            {d.carried && " · carried over"}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Section>

          <Section
            title={`Messages · ${s.messages.length}`}
            aside={s.sendingBlocked ? <span className="text-xs text-muted-foreground">Not sending: {s.sendingBlocked}</span> : <span className="text-xs text-muted-foreground">Sending via Gmail SMTP</span>}
          >
            <ul className="flex flex-col gap-2">
              {s.messages.map((m) => (
                <li key={m.id}>
                  <details className="rounded-lg border bg-card px-4 py-3 text-sm">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1">
                      <MailIcon aria-hidden className="size-3.5 text-muted-foreground" />
                      <span className="rounded bg-muted px-1.5 text-xs">{CHANNEL[m.channel]}</span>
                      <span className="font-medium">{m.subject}</span>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {m.status === "sent" ? `Sent ${m.sentAt ? when.format(m.sentAt) : ""}${m.deliveredTo && m.deliveredTo !== m.to ? ` to ${m.deliveredTo} (demo redirect)` : ""}` : m.status === "failed" ? `Failed after ${m.attempts} attempts` : "Queued"}
                      </span>
                    </summary>
                    <p className="mt-1 text-xs text-muted-foreground">To {m.to}</p>
                    <pre className="mt-2 whitespace-pre-wrap border-t pt-2 font-sans text-xs leading-relaxed text-muted-foreground">{m.body}</pre>
                    {m.lastError && <p className="mt-1 text-xs text-st-rejected">Last error: {m.lastError}</p>}
                  </details>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Audit trail">
            <ol className="relative flex flex-col gap-3 border-l pl-5">
              {s.audit.map((a) => (
                <li key={a.seq} className="relative text-sm">
                  <span aria-hidden className="absolute top-1.5 -left-[1.6rem] size-2 rounded-full bg-border ring-4 ring-background" />
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{a.action.replaceAll("_", " ")}</span>
                    <span className="text-xs text-muted-foreground">{a.actor}</span>
                    <span className="tabular ml-auto text-xs text-muted-foreground">{when.format(a.ts)}</span>
                  </div>
                  {auditLine(a) && <p className="text-xs text-muted-foreground">{auditLine(a)}</p>}
                </li>
              ))}
            </ol>
            <p className="text-xs text-muted-foreground">Append-only. Account numbers never appear here.</p>
          </Section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
          {s.actions.length > 0 && (
            <section className="rounded-xl border bg-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Reviewer decision</h2>
              <ReviewPanel submissionId={s.id} actions={s.actions} needsSource={s.needsVerificationSource} />
            </section>
          )}
          {openVerification.map((t) => (
            <section key={t.id} className="rounded-xl border bg-card p-5">
              <h2 className="mb-1 text-sm font-semibold">{t.title}</h2>
              {t.kind === "bank_verification" ? (
                <CloseVerificationTask taskId={t.id} />
              ) : (
                <p className="text-xs text-muted-foreground">Closed by the reviewer decision above (approving needs a verification source).</p>
              )}
            </section>
          ))}
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-3 text-sm font-semibold">On record</h2>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">
              {Object.entries(s.form)
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{FIELD[k] ?? k}</dt>
                    <dd className="truncate font-mono" title={String(v)}>
                      {String(v)}
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
          <section className="rounded-xl border bg-card p-5">
            <DeleteSubmission submissionId={s.id} />
            {!s.isFixture && <p className="mt-2 text-[11px] text-muted-foreground">Not sample data: deleted automatically 24 h after it arrived.</p>}
          </section>
          {s.tasks.length > 0 && (
            <section className="rounded-xl border bg-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Tasks</h2>
              <ul className="flex flex-col gap-2 text-xs">
                {s.tasks.map((t) => (
                  <li key={t.id} className="flex flex-col">
                    <span className={cn(t.status === "resolved" && "text-muted-foreground line-through decoration-muted-foreground/40")}>{t.title}</span>
                    <span className="text-muted-foreground">
                      {t.kind.replaceAll("_", " ")} · {t.status}
                      {t.resolvedBy && ` by ${t.resolvedBy}`}
                      {t.verificationSource && ` · via ${t.verificationSource.replaceAll("_", " ")}`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
