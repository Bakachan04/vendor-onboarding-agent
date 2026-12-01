import Link from "next/link";
import { connection } from "next/server";
import { ClipboardCheckIcon, ShieldAlertIcon } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { listTasks, VALUE_TASKS, type TaskRow } from "@/lib/tasks";
import { CloseVerificationTask } from "../submissions/[id]/review-panel";
import { ValueTaskForm } from "./value-task";

export const metadata = { title: "Tasks" };

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

const KIND: Record<string, string> = {
  data_entry: "Enter a value",
  confirm_value: "Confirm a value",
  security_review: "Security review",
  bank_verification: "Verify bank details",
  signoff: "Sign-off",
  audit: "Audit",
  automation_failed: "Automation failed",
  email_failed: "Email failed",
  layout_review: "Layout review",
};

function ValueTask({ t }: { t: TaskRow }) {
  return (
    <li className="grid gap-5 rounded-xl border bg-card p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <TaskHeader t={t} />
        <p className="text-sm">{t.title}</p>
        <ValueTaskForm taskId={t.id} field={t.field} kind={t.kind} typed={t.field === "account_number" ? undefined : (t.payload.typed as string | undefined)} read={t.field === "account_number" ? undefined : (t.payload.read as string | undefined)} />
      </div>
      {t.document ? (
        <figure className="flex flex-col gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered preview of the stored document */}
          <img src={`/api/documents/${t.document.id}/preview`} alt={`${t.document.filename}, the document to read the value from`} className="max-h-96 w-full rounded-md border bg-muted object-contain" />
          <figcaption className="text-xs text-muted-foreground">{t.document.filename}</figcaption>
        </figure>
      ) : (
        <p className="text-sm text-muted-foreground">No document attached.</p>
      )}
    </li>
  );
}

function TaskHeader({ t }: { t: TaskRow }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">{KIND[t.kind] ?? t.kind}</span>
      <span className="font-medium">{t.vendor}</span>
      {t.submissionStatus && <StatusBadge status={t.submissionStatus} />}
      {t.runId && (
        <Link href={`/runs/${t.runId}`} className="text-xs text-primary hover:underline">
          View run
        </Link>
      )}
      <span className="ml-auto text-xs text-muted-foreground tabular">{when.format(t.createdAt)}</span>
    </div>
  );
}

function OtherTask({ t }: { t: TaskRow }) {
  const security = t.kind === "security_review" || t.kind === "bank_verification";
  return (
    <li className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <TaskHeader t={t} />
      {security && (
        <p className="flex items-center gap-2 text-sm font-medium text-st-security">
          <ShieldAlertIcon aria-hidden className="size-4" /> Do not use any phone number or email from this submission.
        </p>
      )}
      <p className="text-sm text-muted-foreground">{t.title}</p>
      {typeof t.payload.verify === "string" && <p className="text-sm">{t.payload.verify}</p>}
      {Array.isArray(t.payload.signals) && (
        <ul className="list-disc pl-5 text-xs text-muted-foreground">
          {(t.payload.signals as string[]).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}
      {t.kind === "bank_verification" ? (
        <CloseVerificationTask taskId={t.id} />
      ) : t.kind === "security_review" || t.kind === "signoff" ? (
        t.submissionId && (
          <Link href={`/submissions/${t.submissionId}`} className="text-sm text-primary hover:underline">
            Decide on the submission page
          </Link>
        )
      ) : null}
    </li>
  );
}

export default async function TasksPage() {
  await connection();
  const all = await listTasks();
  const open = all.filter((t) => t.status === "open");
  const value = open.filter((t) => (VALUE_TASKS as readonly string[]).includes(t.kind));
  const other = open.filter((t) => !(VALUE_TASKS as readonly string[]).includes(t.kind));
  const done = all.filter((t) => t.status === "resolved").slice(0, 10);
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          What the automation hands to a person. A value you enter is treated as exact and goes through the same validators; once a submission&apos;s value tasks are
          done, its checks re-run.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Values to enter or confirm · {value.length}</h2>
        {value.length === 0 ? (
          <Empty className="rounded-xl border border-dashed bg-card py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ClipboardCheckIcon />
              </EmptyMedia>
              <EmptyTitle>Nothing to read</EmptyTitle>
              <EmptyDescription>When a document can&apos;t be read, or a read can&apos;t be corroborated, it lands here with the document beside the input.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {value.map((t) => (
              <ValueTask key={t.id} t={t} />
            ))}
          </ul>
        )}
      </section>

      {other.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold">Reviews and follow-ups · {other.length}</h2>
          <ul className="grid gap-3 lg:grid-cols-2">
            {other.map((t) => (
              <OtherTask key={t.id} t={t} />
            ))}
          </ul>
        </section>
      )}

      {done.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-muted-foreground">Recently resolved</h2>
          <ul className="flex flex-col divide-y rounded-xl border bg-card text-sm">
            {done.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{KIND[t.kind] ?? t.kind}</span>
                <span>{t.vendor}</span>
                <span className="text-muted-foreground">{t.title}</span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">{t.resolutionReason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
