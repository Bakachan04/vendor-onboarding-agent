"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  FileTextIcon,
  FlaskConicalIcon,
  ImageIcon,
  InfoIcon,
  LoaderCircleIcon,
  MailIcon,
  MinusCircleIcon,
  RotateCwIcon,
  TriangleAlertIcon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import type { RunView } from "@/lib/intake";
import { cn } from "@/lib/utils";

type Ev = RunView["events"][number];
type Job = RunView["jobs"][number];
type Check = {
  checkId: string;
  status: "pass" | "info" | "warn" | "fail" | "skipped" | "stub";
  class?: string | null;
  title: string;
  explanation: string;
  evidence?: Record<string, unknown>;
  stubUntil?: string;
  ask?: string;
};
type Decision = {
  status: string;
  summary: string;
  nextAction: string;
  skeleton?: boolean;
  badges?: string[];
  corrections?: { field: string; from: string; to: string; source: string }[];
  asks?: { checkId: string; text: string }[];
  reasons?: { checkId: string; class: string; title: string }[];
  notes?: { checkId: string; status: string; title: string }[];
  notChecked?: { checkId: string; title: string; stubUntil?: string }[];
  tasks?: { kind: string; title: string }[];
  riskScore?: number;
  provenance?: string;
};

const POLL_MS = 700;

const CHECK_ICON: Record<Check["status"], { icon: LucideIcon; cls: string; label: string }> = {
  pass: { icon: CircleCheckIcon, cls: "text-st-approved", label: "Passed" },
  info: { icon: InfoIcon, cls: "text-st-internal", label: "Info" },
  warn: { icon: TriangleAlertIcon, cls: "text-st-vendor", label: "Warning" },
  fail: { icon: XCircleIcon, cls: "text-st-rejected", label: "Failed" },
  skipped: { icon: MinusCircleIcon, cls: "text-muted-foreground", label: "Skipped" },
  stub: { icon: CircleDashedIcon, cls: "text-muted-foreground", label: "Not built yet" },
};

const CLASS_UI: Record<string, string> = {
  FIXABLE: "bg-st-vendor-bg text-st-vendor",
  RISK: "bg-st-security-bg text-st-security",
  IDENTITY: "bg-st-rejected-bg text-st-rejected",
  UNREADABLE: "bg-st-internal-bg text-st-internal",
  UNCONFIRMED: "bg-st-internal-bg text-st-internal",
};

const METHOD: Record<string, { label: string; title: string }> = {
  text_layer: { label: "Text", title: "Read from the PDF's text layer: exact, no OCR or AI" },
  ocr: { label: "OCR", title: "Read by local OCR (tesseract.js): recognised, needs corroboration to contradict anything" },
  ai_fallback: { label: "AI", title: "Read by the AI fallback (fixtures only)" },
  human: { label: "Human", title: "Entered or confirmed by a person" },
};

function MethodBadge({ method }: { method: string }) {
  const m = METHOD[method] ?? { label: method, title: method };
  return (
    <span
      title={m.title}
      className={cn(
        "inline-flex h-5 items-center rounded px-1.5 font-mono text-[10.5px] font-medium tracking-wide",
        method === "text_layer" ? "bg-st-approved-bg text-st-approved" : method === "ocr" ? "bg-st-internal-bg text-st-internal" : "bg-muted text-foreground",
      )}
    >
      {m.label}
    </span>
  );
}

type StageState = "waiting" | "queued" | "running" | "stalled" | "retrying" | "passed" | "flagged" | "stubbed" | "done" | "failed";

function unitState(job: Job | undefined, end: Ev | undefined): { state: StageState; note?: string } {
  if (!job) return { state: "waiting" };
  if (job.status === "done") {
    const s = (end?.payload as { status?: string } | undefined)?.status;
    return { state: s === "flagged" || s === "stubbed" || s === "done" ? s : "passed" };
  }
  if (job.status === "failed") return { state: "failed", note: job.lastError ?? undefined };
  if (job.status === "running") {
    // "Running" only while the lease is valid (SPEC.md §12, point 5).
    if (job.leaseValid) return { state: "running", note: job.attempts > 1 ? `attempt ${job.attempts} of ${job.maxAttempts}` : undefined };
    return { state: "stalled", note: `retrying (attempt ${job.attempts + 1} of ${job.maxAttempts})` };
  }
  if (job.attempts > 0) return { state: "retrying", note: `attempt ${job.attempts + 1} of ${job.maxAttempts}` };
  return { state: "queued" };
}

// Several jobs (one per document) roll up to one stage state; the most urgent wins.
const PRIORITY: StageState[] = ["failed", "stalled", "running", "retrying", "queued", "flagged", "passed", "stubbed", "done", "waiting"];
const rollUp = (states: StageState[]): StageState =>
  states.length === 0 ? "waiting" : states.every((s) => FINISHED.includes(s)) ? PRIORITY.find((p) => states.includes(p))! : PRIORITY.slice(0, 5).find((p) => states.includes(p)) ?? "queued";

const STATE_UI: Record<StageState, { label: string; icon: LucideIcon; dot: string; text: string; spin?: boolean }> = {
  waiting: { label: "Waiting", icon: CircleIcon, dot: "border-border bg-card text-muted-foreground/50", text: "text-muted-foreground" },
  queued: { label: "Queued", icon: CircleDashedIcon, dot: "border-border bg-card text-muted-foreground", text: "text-muted-foreground" },
  running: { label: "Running", icon: LoaderCircleIcon, dot: "border-primary bg-card text-primary", text: "text-primary", spin: true },
  stalled: { label: "Stalled", icon: RotateCwIcon, dot: "border-st-vendor bg-st-vendor-bg text-st-vendor", text: "text-st-vendor" },
  retrying: { label: "Retrying", icon: RotateCwIcon, dot: "border-st-vendor bg-st-vendor-bg text-st-vendor", text: "text-st-vendor" },
  passed: { label: "Passed", icon: CircleCheckIcon, dot: "border-st-approved bg-st-approved text-white", text: "text-st-approved" },
  flagged: { label: "Flagged", icon: TriangleAlertIcon, dot: "border-st-vendor bg-st-vendor text-white", text: "text-st-vendor" },
  failed: { label: "Failed", icon: XCircleIcon, dot: "border-st-rejected bg-st-rejected text-white", text: "text-st-rejected" },
  stubbed: { label: "Ran — checks not built yet", icon: CircleDashedIcon, dot: "border-dashed border-muted-foreground/60 bg-card text-muted-foreground", text: "text-muted-foreground" },
  done: { label: "Done", icon: CircleCheckIcon, dot: "border-st-neutral bg-st-neutral text-white", text: "text-st-neutral" },
};
const FINISHED: StageState[] = ["passed", "flagged", "stubbed", "done"];

function ms(n: number) {
  return n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(n < 10_000 ? 2 : 1)} s`;
}

const HIDDEN_KEYS = new Set(["title", "stubUntil", "ask", "tasks", "corrections", "fields", "method", "cached", "fieldMethods"]);

/** Which document a check is about, so its evidence can show the page beside the values (SPEC.md §9). */
const CHECK_SLOT: Record<string, string> = { X1: "gst_certificate", X2: "gst_certificate", X3: "pan_card", X4: "gst_certificate", X6: "gst_certificate", "X6.entity": "gst_certificate", X8: "bank_proof", V8: "bank_proof" };
export function slotOf(checkId: string): string | null {
  return CHECK_SLOT[checkId] ?? checkId.match(/^(?:D0|D2|D3|D4|D5|D6|E|intake\.file)\.(.+)$/)?.[1] ?? null;
}

function Evidence({ evidence }: { evidence: Record<string, unknown> }) {
  const rows = Object.entries(evidence).filter(([k, v]) => !HIDDEN_KEYS.has(k) && v !== null && v !== undefined);
  const fields = evidence.fields as Record<string, string> | undefined;
  if (!rows.length && !fields) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      {fields && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-md border bg-card px-3 py-2 text-xs">
          {Object.entries(fields).map(([k, v]) => {
            const missing = v.startsWith("(not found");
            return (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k.replaceAll("_", " ")}</dt>
                <dd className={cn("flex min-w-0 items-center gap-2", missing && "text-muted-foreground")}>
                  <span className={cn("truncate", !missing && "font-mono text-foreground")} title={v}>
                    {v}
                  </span>
                  {!missing && typeof evidence.method === "string" && <MethodBadge method={evidence.method} />}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {rows.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-md bg-muted/60 px-3 py-2 text-xs">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k.replace(/([A-Z])/g, " $1").toLowerCase()}</dt>
              {Array.isArray(v) && v.every((x) => typeof x === "string") ? (
                <dd className="flex flex-col gap-0.5">
                  {(v as string[]).map((x) => (
                    <span key={x} className="font-mono whitespace-normal break-words">
                      {x}
                    </span>
                  ))}
                </dd>
              ) : (
                <dd className="truncate font-mono" title={typeof v === "object" ? JSON.stringify(v) : String(v)}>
                  {typeof v === "object" ? JSON.stringify(v) : String(v)}
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function CheckRow({ c, docId }: { c: Check; docId?: string | null }) {
  const [open, setOpen] = useState(false);
  const ui = CHECK_ICON[c.status];
  const Icon = ui.icon;
  const hasEvidence = !!c.evidence && Object.keys(c.evidence).length > 0;
  return (
    <li className="rounded-md">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60"
      >
        <Icon aria-label={ui.label} className={cn("mt-0.5 size-4 shrink-0", ui.cls)} />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate", (c.status === "stub" || c.status === "skipped") && "text-muted-foreground")}>{c.title}</span>
        </span>
        {c.class && (c.status === "fail" || c.status === "warn") && (
          <span className={cn("shrink-0 rounded px-1.5 text-[10.5px] font-semibold leading-5 tracking-wide", CLASS_UI[c.class])}>{c.class}</span>
        )}
        {c.status === "stub" && (
          <span className="shrink-0 rounded-full border border-dashed border-muted-foreground/40 px-2 text-[11px] leading-5 text-muted-foreground">Stub · {c.stubUntil}</span>
        )}
        {c.checkId.startsWith("E.") && c.evidence?.cached ? (
          <span title="This exact file (same SHA-256) was read before; nothing was re-read" className="shrink-0 rounded border px-1.5 font-mono text-[10.5px] leading-5 text-muted-foreground">
            cached
          </span>
        ) : null}
        {typeof c.evidence?.method === "string" && c.checkId.startsWith("E.") && <MethodBadge method={c.evidence.method} />}
        <span className="shrink-0 font-mono text-[11px] leading-5 text-muted-foreground/70">{c.checkId}</span>
        <ChevronRightIcon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="grid gap-3 pb-2 pl-9 pr-2 text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
          <p className="leading-relaxed">{c.explanation}</p>
          {c.ask && (
            <p className="mt-2 rounded-md border-l-2 border-st-vendor bg-st-vendor-bg/50 px-3 py-1.5 text-foreground">
              <span className="font-medium">Ask to the vendor: </span>
              {c.ask}
            </p>
          )}
          {hasEvidence && <Evidence evidence={c.evidence!} />}
          </div>
          {docId && (
            // eslint-disable-next-line @next/next/no-img-element -- server-rendered preview of the stored document
            <img src={`/api/documents/${docId}/preview`} alt="The document this check read" loading="lazy" className="max-h-40 w-full rounded-md border bg-muted object-contain sm:w-48" />
          )}
        </div>
      )}
    </li>
  );
}

type Unit = { docId: string | null; job?: Job; current: Ev[]; superseded: number };

function unitsFor(stageId: string, perDocument: boolean, evs: Ev[], jobs: Job[]): Unit[] {
  const keyOf = (e: Ev) => ((e.payload as { documentId?: string | null }).documentId ?? null) as string | null;
  const stageJobs = jobs.filter((j) => j.stage === stageId);
  const ids = perDocument ? [...new Set([...stageJobs.map((j) => j.documentId), ...evs.map(keyOf)])].filter((x): x is string => !!x) : [null];
  return ids.map((docId) => {
    const mine = evs.filter((e) => keyOf(e) === docId);
    const latest = Math.max(0, ...mine.map((e) => e.jobAttempt));
    return {
      docId,
      job: stageJobs.find((j) => (j.documentId ?? null) === docId),
      current: mine.filter((e) => e.jobAttempt === latest),
      superseded: mine.filter((e) => e.jobAttempt < latest && e.kind === "check").length,
    };
  });
}

function DecisionCard({ decision, finished }: { decision: Decision | null; finished: boolean }) {
  if (!decision)
    return (
      <section aria-live="polite" className="rounded-xl border bg-card p-5">
        <h2 className="text-xs font-medium text-muted-foreground">Decision</h2>
        <p className="mt-2 text-sm text-muted-foreground">{finished ? "No decision recorded." : "The decision appears here when the Decision stage runs."}</p>
      </section>
    );
  return (
    <section aria-live="polite" className={cn("flex flex-col gap-4 rounded-xl border bg-card p-5", decision.skeleton && "border-dashed")}>
      <div className="flex flex-col gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">Decision</h2>
        <div>
          <StatusBadge status={decision.status} className="h-7 px-3 text-sm" />
        </div>
        {decision.badges && decision.badges.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {decision.badges.map((b) => (
              <span key={b} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                {b.startsWith("Auto-approval") && <FlaskConicalIcon aria-hidden className="size-3" />}
                {b}
              </span>
            ))}
          </div>
        )}
        <p className="text-sm leading-relaxed text-muted-foreground">{decision.summary}</p>
      </div>

      {decision.corrections && decision.corrections.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-medium">Record corrected from the documents</h3>
          <ul className="flex flex-col gap-1.5">
            {decision.corrections.map((c) => (
              <li key={c.field} className="rounded-md bg-muted/60 px-3 py-2 text-xs">
                <span className="text-muted-foreground">{c.field.replaceAll("_", " ")}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground line-through decoration-muted-foreground/50">{c.from}</span>
                  <ArrowRightIcon aria-hidden className="size-3 text-muted-foreground" />
                  <span className="font-medium">{c.to}</span>
                </span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">from {c.source}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {decision.reasons && decision.reasons.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-medium">Why</h3>
          <ul className="flex flex-col gap-1 text-xs">
            {decision.reasons.map((r) => (
              <li key={r.checkId} className="flex gap-2">
                <span className={cn("h-5 shrink-0 rounded px-1.5 text-[10.5px] font-semibold leading-5", CLASS_UI[r.class])}>{r.class}</span>
                <span>
                  <span className="font-mono text-muted-foreground">{r.checkId}</span> {r.title}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {decision.asks && decision.asks.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-medium">What the vendor will be asked</h3>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
            {decision.asks.map((a) => (
              <li key={a.checkId}>{a.text}</li>
            ))}
          </ul>
        </div>
      )}

      {decision.notes && decision.notes.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-medium">Notes for the reviewer</h3>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {decision.notes.map((n) => (
              <li key={n.checkId}>
                <span className="font-mono">{n.checkId}</span> {n.title}
              </li>
            ))}
          </ul>
        </div>
      )}

      {decision.tasks && decision.tasks.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-medium">Tasks created</h3>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {decision.tasks.map((t, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 font-mono">{t.kind}</span>
                <span>{t.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-md bg-muted/60 p-3 text-sm">
        <span className="font-medium">Next: </span>
        {decision.nextAction}
      </div>

      {decision.notChecked && decision.notChecked.length > 0 && (
        <p className="rounded-md border border-dashed px-3 py-2 text-[11px] text-muted-foreground">
          Not checked yet: {decision.notChecked.map((n) => `${n.title} (${n.stubUntil})`).join(", ")}.
        </p>
      )}

      {(decision.provenance || decision.riskScore !== undefined) && (
        <p className="tabular flex flex-wrap justify-between gap-2 border-t pt-3 text-[11px] text-muted-foreground">
          <span>{decision.provenance}</span>
          {decision.riskScore !== undefined && <span title="Display only: the policy above decides, never this score">Risk score {decision.riskScore} / 100 · display only</span>}
        </p>
      )}
    </section>
  );
}

type Message = RunView["messages"][number];
const CHANNEL: Record<string, string> = { vendor: "Requester", contact_on_file: "Contact on file", internal: "Internal" };

function Messages({ messages }: { messages: Message[] }) {
  if (!messages.length) return null;
  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <MailIcon aria-hidden className="size-3.5" /> Messages · {messages.length}
      </h2>
      <p className="mb-3 text-[11px] text-muted-foreground">Written to the outbox with the state they report. Sending arrives on Day 5; nothing has been emailed yet.</p>
      <ul className="flex flex-col gap-2">
        {messages.map((m) => (
          <li key={m.id}>
            <details className="group rounded-md border bg-background/60 px-3 py-2 text-xs">
              <summary className="flex cursor-pointer list-none flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span
                    className={cn(
                      "rounded px-1.5 text-[10.5px] font-semibold leading-5",
                      m.channel === "internal" ? "bg-st-security-bg text-st-security" : m.channel === "contact_on_file" ? "bg-st-internal-bg text-st-internal" : "bg-muted text-foreground",
                    )}
                  >
                    {CHANNEL[m.channel] ?? m.channel}
                  </span>
                  <span className="truncate text-muted-foreground">{m.to}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{m.status === "sent" ? "Sent" : "Queued"}</span>
                </span>
                <span className="font-medium text-foreground">{m.subject}</span>
              </summary>
              <pre className="mt-2 whitespace-pre-wrap border-t pt-2 font-sans text-xs leading-relaxed text-muted-foreground">{m.body}</pre>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LiveRun({ initial, stages }: { initial: RunView; stages: { id: string; label: string; perDocument: boolean }[] }) {
  const [view, setView] = useState(initial);
  const [events, setEvents] = useState<Ev[]>(initial.events);
  // Server time drives elapsed times: the first render matches the server's HTML, and client clock skew can't distort durations.
  const [now, setNow] = useState(() => Date.parse(initial.now));
  const skew = useRef(0);
  const lastSeq = useRef(initial.events.at(-1)?.seq ?? 0);
  const finished = view.run.status !== "running";

  useEffect(() => {
    if (finished) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/runs/${initial.run.id}/events?after=${lastSeq.current}`, { cache: "no-store" });
        if (res.ok) {
          const next: RunView = await res.json();
          if (stop) return;
          skew.current = Date.parse(next.now) - Date.now();
          if (next.events.length) {
            lastSeq.current = next.events.at(-1)!.seq;
            setEvents((prev) => [...prev, ...next.events]);
          }
          setView(next);
        }
      } catch {
        /* network blip: the next poll retries */
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [finished, initial.run.id]);

  useEffect(() => {
    if (finished) return;
    skew.current = Date.parse(initial.now) - Date.now();
    const t = setInterval(() => setNow(Date.now() + skew.current), 100);
    return () => clearInterval(t);
  }, [finished, initial.now]);

  const byStage = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of events) m.set(e.stage, [...(m.get(e.stage) ?? []), e]);
    return m;
  }, [events]);

  const docName = (id: string | null) => view.documents.find((d) => d.id === id);
  const docFor = (checkId: string) => {
    const slot = slotOf(checkId);
    return slot ? (view.documents.find((d) => d.slot === slot)?.id ?? null) : null;
  };
  const decisionEv = [...events].reverse().find((e) => e.kind === "decision");
  const decision = (view.run.decision ?? decisionEv?.payload) as Decision | null;
  const doneCount = stages.filter((s) => {
    const js = view.jobs.filter((j) => j.stage === s.id);
    return js.length > 0 && js.every((j) => j.status === "done");
  }).length;
  const started = new Date(view.run.startedAt).getTime();
  const total = (view.run.finishedAt ? new Date(view.run.finishedAt).getTime() : now) - started;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link href="/" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon aria-hidden className="size-3.5" /> Submissions
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{view.submission.vendor}</h1>
          <StatusBadge status={view.submission.status} />
          <Link href={`/submissions/${view.submission.id}`} className="text-sm text-primary hover:underline">
            Submission, emails &amp; audit trail
          </Link>
          {view.submission.isFixture && (
            <span className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground" title="Every file hash and typed value matches a committed fixture (fixtures/manifest.json)">
              <FlaskConicalIcon aria-hidden className="size-3" /> Sample data
            </span>
          )}
        </div>
        <p className="tabular text-sm text-muted-foreground">
          {view.submission.type === "new" ? "New vendor" : "Bank change"} · attempt {view.run.attempt} · rules v{view.run.ruleSetVersion} · code{" "}
          <span className="font-mono">{/^[0-9a-f]{40}$/.test(view.run.codeSha) ? view.run.codeSha.slice(0, 7) : view.run.codeSha}</span> · {doneCount} of {stages.length} stages ·{" "}
          {ms(Math.max(0, total))}
          {finished ? " total" : " so far"}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <ol className="relative flex flex-col rounded-xl border bg-card p-2" aria-label="Pipeline stages">
          {stages.map((s, i) => {
            const units = unitsFor(s.id, s.perDocument, byStage.get(s.id) ?? [], view.jobs);
            const unitStates = units.map((u) => ({ u, ...unitState(u.job, [...u.current].reverse().find((e) => e.kind === "stage_end")) }));
            const state = s.perDocument ? rollUp(unitStates.filter((x) => x.u.job).map((x) => x.state)) : unitStates[0]?.state ?? "waiting";
            const note = s.perDocument ? undefined : unitStates[0]?.note;
            const ui = STATE_UI[state];
            const Icon = ui.icon;
            const durOf = (u: Unit, st: StageState) => {
              const end = [...u.current].reverse().find((e) => e.kind === "stage_end");
              const start = u.current.find((e) => e.kind === "stage_start");
              return (end?.payload as { ms?: number } | undefined)?.ms ?? (st === "running" && start ? Math.max(0, now - new Date(start.ts).getTime()) : undefined);
            };
            const singleDur = !s.perDocument && unitStates[0] ? durOf(unitStates[0].u, state) : undefined;
            const last = i === stages.length - 1;
            const failedJob = units.find((u) => u.job?.status === "failed")?.job;
            return (
              <li key={s.id} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 px-3 py-3">
                {!last && (
                  <span aria-hidden className={cn("absolute top-10 bottom-[-0.75rem] left-[1.75rem] w-px", FINISHED.includes(state) ? "bg-foreground/25" : "bg-border")} />
                )}
                <span className={cn("relative z-10 grid size-7 place-items-center rounded-full border-2", ui.dot)}>
                  <Icon aria-hidden className={cn("size-3.5", ui.spin && "animate-spin")} />
                </span>
                <div className="min-w-0">
                  <div className="flex h-7 items-center gap-3">
                    <span className="font-medium">{s.label}</span>
                    <span className={cn("text-xs font-medium", ui.text)}>
                      {ui.label}
                      {note ? ` — ${note}` : ""}
                    </span>
                    {units.some((u) => u.current.some((e) => (e.payload as { carriedOver?: boolean }).carriedOver)) && (
                      <span className="rounded-full border border-dashed px-2 text-[11px] leading-5 text-muted-foreground" title="This stage's result doesn't depend on the value a person entered, so it was carried over from the previous run">
                        carried over
                      </span>
                    )}
                    {s.perDocument && units.length > 0 && <span className="text-xs text-muted-foreground">· one job per document</span>}
                    {singleDur !== undefined && <span className="tabular ml-auto font-mono text-xs text-muted-foreground">{ms(singleDur)}</span>}
                  </div>
                  {state === "failed" && failedJob?.lastError && <p className="mt-1 text-xs text-st-rejected">{failedJob.lastError}</p>}

                  {s.perDocument ? (
                    <div className="mt-2 flex flex-col gap-2">
                      {unitStates.map(({ u, state: st, note: n }) => {
                        const d = docName(u.docId);
                        const checks = u.current.filter((e) => e.kind === "check").map((e) => e.payload as unknown as Check);
                        const dur = durOf(u, st);
                        const sui = STATE_UI[st];
                        const SIcon = sui.icon;
                        return (
                          <div key={u.docId} className="rounded-lg border bg-background/60 px-2 py-1.5">
                            <div className="flex items-center gap-2 px-2 py-1 text-sm">
                              {d?.mime.startsWith("image/") ? <ImageIcon aria-hidden className="size-3.5 text-muted-foreground" /> : <FileTextIcon aria-hidden className="size-3.5 text-muted-foreground" />}
                              <span className="truncate font-medium">{d?.filename ?? "document"}</span>
                              <span className="text-xs text-muted-foreground">{d?.slot.replaceAll("_", " ")}</span>
                              <span className={cn("ml-auto inline-flex items-center gap-1 text-xs", sui.text)}>
                                <SIcon aria-hidden className={cn("size-3", sui.spin && "animate-spin")} />
                                {sui.label}
                                {n ? ` — ${n}` : ""}
                              </span>
                              {dur !== undefined && <span className="tabular font-mono text-xs text-muted-foreground">{ms(dur)}</span>}
                            </div>
                            {checks.length > 0 && (
                              <ul className="flex flex-col">
                                {checks.map((c) => (
                                  <CheckRow key={c.checkId} c={c} docId={docFor(c.checkId)} />
                                ))}
                              </ul>
                            )}
                            {u.superseded > 0 && <p className="px-2 text-[11px] text-muted-foreground">{u.superseded} check rows from an earlier attempt superseded</p>}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    (() => {
                      const u = units[0];
                      const checks = u ? u.current.filter((e) => e.kind === "check").map((e) => e.payload as unknown as Check) : [];
                      return (
                        <>
                          {checks.length > 0 && (
                            <ul className="mt-1.5 -ml-2 flex flex-col">
                              {checks.map((c) => (
                                <CheckRow key={c.checkId} c={c} docId={docFor(c.checkId)} />
                              ))}
                            </ul>
                          )}
                          {u && u.superseded > 0 && <p className="mt-1 text-[11px] text-muted-foreground">{u.superseded} check rows from an earlier attempt superseded</p>}
                        </>
                      );
                    })()
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
          <DecisionCard decision={decision} finished={finished} />
          <Messages messages={view.messages} />
          <section className="rounded-xl border bg-card p-5 text-xs text-muted-foreground">
            <h2 className="mb-2 font-medium text-foreground">How this view works</h2>
            <p>
              Each stage is its own job with a lease; Extraction runs one job per document, so a slow OCR never holds up the others. This page polls every {POLL_MS} ms,
              and each poll also runs the next job, so durations are real and there are no artificial delays. A stage shows <em>running</em> only while its lease is valid.
            </p>
            <p className="mt-2">
              <MethodBadge method="text_layer" /> exact, from a PDF&apos;s text layer · <MethodBadge method="ocr" /> recognised by local OCR: it can confirm a typed value, never overrule one on its own.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
