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
  ListChecksIcon,
  LoaderCircleIcon,
  MailIcon,
  MinusCircleIcon,
  RotateCwIcon,
  TriangleAlertIcon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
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
        "inline-flex h-[18px] items-center rounded-[4px] border px-1.5 font-mono text-[10.5px] font-medium",
        method === "text_layer" ? "border-border bg-card text-foreground/75" : method === "ocr" ? "border-st-internal/25 bg-st-internal-bg text-st-internal" : method === "ai_fallback" ? "border-st-security/25 bg-st-security-bg text-st-security" : "border-border bg-muted text-foreground",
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

const STATE_UI: Record<StageState, { label: string; icon: LucideIcon; dot: string; text: string; bar: string; spin?: boolean }> = {
  waiting: { label: "Waiting", icon: CircleIcon, dot: "text-muted-foreground/40", text: "text-muted-foreground", bar: "bg-border" },
  queued: { label: "Queued", icon: CircleDashedIcon, dot: "text-muted-foreground", text: "text-muted-foreground", bar: "bg-foreground/15" },
  running: { label: "Running", icon: LoaderCircleIcon, dot: "text-link", text: "text-link", spin: true, bar: "bg-link animate-pulse" },
  stalled: { label: "Stalled", icon: RotateCwIcon, dot: "text-st-vendor", text: "text-st-vendor", bar: "bg-st-vendor" },
  retrying: { label: "Retrying", icon: RotateCwIcon, dot: "text-st-vendor", text: "text-st-vendor", bar: "bg-st-vendor" },
  passed: { label: "Passed", icon: CircleCheckIcon, dot: "text-st-approved", text: "text-st-approved", bar: "bg-st-approved" },
  flagged: { label: "Flagged", icon: TriangleAlertIcon, dot: "text-st-vendor", text: "text-st-vendor", bar: "bg-st-vendor" },
  failed: { label: "Failed", icon: XCircleIcon, dot: "text-st-rejected", text: "text-st-rejected", bar: "bg-st-rejected" },
  stubbed: { label: "Ran", icon: CircleDashedIcon, dot: "text-muted-foreground", text: "text-muted-foreground", bar: "bg-foreground/25" },
  done: { label: "Done", icon: CircleCheckIcon, dot: "text-foreground/70", text: "text-muted-foreground", bar: "bg-foreground/60" },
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
        className={cn("flex w-full items-start gap-2.5 rounded-md px-2 py-[5px] text-left text-[13px] hover:bg-muted/70", open && "bg-muted/50")}
      >
        <Icon aria-label={ui.label} className={cn("mt-[3px] size-3.5 shrink-0", ui.cls)} strokeWidth={2.25} />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate", (c.status === "stub" || c.status === "skipped") && "text-muted-foreground")}>{c.title}</span>
        </span>
        {c.class && (c.status === "fail" || c.status === "warn") && (
          <span className={cn("shrink-0 rounded-[4px] px-1.5 text-[10px] font-semibold leading-[18px] tracking-wide", CLASS_UI[c.class])}>{c.class}</span>
        )}
        {c.checkId.startsWith("E.") && c.evidence?.cached ? (
          <span title="This exact file (same SHA-256) was read before; nothing was re-read" className="shrink-0 rounded border px-1.5 font-mono text-[10.5px] leading-5 text-muted-foreground">
            cached
          </span>
        ) : null}
        {typeof c.evidence?.method === "string" && c.checkId.startsWith("E.") && <MethodBadge method={c.evidence.method} />}
        <span className="shrink-0 font-mono text-[11px] leading-5 text-muted-foreground/60">{c.checkId}</span>
        <ChevronRightIcon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="mx-2 mb-2 grid gap-3 rounded-b-md border-l-2 border-border py-2 pr-2 pl-5 text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_auto]">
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

/** Problems first; checks that passed or didn't apply fold into one line until asked for. */
function ChecksList({ checks, docFor, className }: { checks: Check[]; docFor: (checkId: string) => string | null; className?: string }) {
  const [all, setAll] = useState(false);
  if (!checks.length) return null;
  const notable = checks.filter((c) => c.status === "fail" || c.status === "warn" || c.status === "info");
  const passed = checks.filter((c) => c.status === "pass").length;
  const skipped = checks.length - notable.length - passed;
  const shown = all ? checks : notable;
  const quiet = passed + skipped;
  return (
    <div className={cn("flex flex-col", className)}>
      {shown.length > 0 && (
        <ul className="flex flex-col">
          {shown.map((c) => (
            <CheckRow key={c.checkId} c={c} docId={docFor(c.checkId)} />
          ))}
        </ul>
      )}
      {quiet > 0 && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          aria-expanded={all}
          className="flex w-fit items-center gap-2 rounded-md px-2 py-[5px] text-[13px] text-muted-foreground hover:bg-muted/70 hover:text-foreground"
        >
          <CircleCheckIcon aria-hidden className="size-3.5 text-st-approved" strokeWidth={2.25} />
          <span>
            {passed > 0 && `${passed} passed`}
            {passed > 0 && skipped > 0 && " · "}
            {skipped > 0 && `${skipped} not applicable`}
          </span>
          <span className="text-link">{all ? "Hide" : "Show"}</span>
        </button>
      )}
    </div>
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
      <section aria-live="polite" className="rounded-lg border bg-card p-5">
        <h2 className="eyebrow">Decision</h2>
        <p className="mt-2 text-sm text-muted-foreground">{finished ? "No decision recorded." : "The decision appears here when the Decision stage runs."}</p>
      </section>
    );
  return (
    <section aria-live="polite" className={cn("flex flex-col divide-y rounded-lg border bg-card [&>*]:px-5 [&>*]:py-4", decision.skeleton && "border-dashed")}>
      <div className="flex flex-col gap-2.5">
        <h2 className="eyebrow">Decision</h2>
        <div>
          <StatusBadge status={decision.status} className="h-7 px-2.5 text-[13px]" />
        </div>
        {decision.badges && decision.badges.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {decision.badges.map((b) => (
              <span key={b} className="inline-flex items-center rounded-[4px] bg-muted px-1.5 text-[11px] leading-5 text-muted-foreground">
                {b}
              </span>
            ))}
          </div>
        )}
        <p className="text-[13px] leading-relaxed text-foreground/80">{decision.summary}</p>
      </div>

      {decision.corrections && decision.corrections.length > 0 && (
        <div>
          <h3 className="eyebrow mb-2">Record corrected from the documents</h3>
          <ul className="flex flex-col gap-1.5">
            {decision.corrections.map((c) => (
              <li key={c.field} className="rounded-md border bg-background px-3 py-2 text-xs">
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
          <h3 className="eyebrow mb-2">Why</h3>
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
          <h3 className="eyebrow mb-2">What the vendor will be asked</h3>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
            {decision.asks.map((a) => (
              <li key={a.checkId}>{a.text}</li>
            ))}
          </ul>
        </div>
      )}

      {decision.notes && decision.notes.length > 0 && (
        <div>
          <h3 className="eyebrow mb-2">Notes for the reviewer</h3>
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
          <h3 className="eyebrow mb-2">Tasks created</h3>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {decision.tasks.map((t, i) => (
              <li key={i} className="flex items-start gap-2 text-foreground/80">
                <ListChecksIcon aria-hidden className="mt-px size-3.5 shrink-0 text-muted-foreground" />
                <span>{t.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-muted/40 text-[13px]">
        <h3 className="eyebrow mb-1.5">Next step</h3>
        <p className="leading-relaxed">{decision.nextAction}</p>
      </div>

      {decision.notChecked && decision.notChecked.length > 0 && (
        <p className="text-[11px] text-muted-foreground">Not checked: {decision.notChecked.map((n) => n.title).join(", ")}.</p>
      )}

      {(decision.provenance || decision.riskScore !== undefined) && (
        <p className="tabular flex flex-wrap justify-between gap-2 !py-3 text-[11px] text-muted-foreground">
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
    <section className="rounded-lg border bg-card">
      <h2 className="flex items-center justify-between px-5 pt-4 pb-3">
        <span className="eyebrow inline-flex items-center gap-1.5">
          <MailIcon aria-hidden className="size-3.5" /> Messages
        </span>
        <span className="tabular text-xs text-muted-foreground">{messages.length}</span>
      </h2>
      <ul className="divide-y border-t">
        {messages.map((m) => (
          <li key={m.id}>
            <details className="group text-xs">
              <summary className="flex cursor-pointer list-none flex-col gap-1 px-5 py-3 hover:bg-muted/50">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span className="font-medium text-foreground/70">{CHANNEL[m.channel] ?? m.channel}</span>
                  <span className="truncate">{m.to}</span>
                  <span className={cn("ml-auto inline-flex shrink-0 items-center gap-1", m.status === "sent" ? "text-st-approved" : "text-muted-foreground")}>
                    <span aria-hidden className={cn("size-1.5 rounded-full", m.status === "sent" ? "bg-st-approved" : "bg-muted-foreground/50")} />
                    {m.status === "sent" ? "Sent" : "Queued"}
                  </span>
                </span>
                <span className="text-[13px] font-medium text-foreground">{m.subject}</span>
              </summary>
              <pre className="mx-5 mb-3 rounded-md border bg-background px-3 py-2.5 font-sans text-xs leading-relaxed whitespace-pre-wrap text-foreground/80">{m.body}</pre>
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

  const stageStates = stages.map((s) => {
    const units = unitsFor(s.id, s.perDocument, byStage.get(s.id) ?? [], view.jobs);
    const st = units.map((u) => unitState(u.job, [...u.current].reverse().find((e) => e.kind === "stage_end")));
    return { id: s.id, label: s.label, state: s.perDocument ? rollUp(units.filter((u) => u.job).map((_, i) => st[i].state)) : (st[0]?.state ?? "waiting") };
  });

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-4">
        <Link href="/" className="inline-flex w-fit items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon aria-hidden className="size-3.5" /> Submissions
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="text-[22px] leading-tight font-semibold">{view.submission.vendor}</h1>
              <StatusBadge status={view.submission.status} />
              {view.submission.isFixture && (
                <span className="inline-flex items-center gap-1 rounded-[4px] bg-muted px-1.5 text-[11px] leading-5 text-muted-foreground" title="Every file hash and typed value matches a committed fixture (fixtures/manifest.json)">
                  <FlaskConicalIcon aria-hidden className="size-3" /> Sample
                </span>
              )}
            </div>
            <p className="tabular mt-1.5 text-[13px] text-muted-foreground">
              {view.submission.type === "new" ? "New vendor" : "Bank-detail change"} · Attempt {view.run.attempt} · Rules v{view.run.ruleSetVersion} · Code{" "}
              <span className="font-mono text-xs">{/^[0-9a-f]{40}$/.test(view.run.codeSha) ? view.run.codeSha.slice(0, 7) : view.run.codeSha}</span>
            </p>
          </div>
          <Link href={`/submissions/${view.submission.id}`} className={buttonVariants({ variant: "outline" })}>
            Submission details
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex gap-1" role="img" aria-label={stageStates.map((s) => `${s.label}: ${STATE_UI[s.state].label}`).join(", ")}>
            {stageStates.map((s) => (
              <span key={s.id} title={`${s.label}: ${STATE_UI[s.state].label}`} className={cn("h-1 flex-1 rounded-full transition-colors", STATE_UI[s.state].bar)} />
            ))}
          </div>
          <p className="tabular flex justify-between text-xs text-muted-foreground">
            <span>
              {doneCount} of {stages.length} stages
            </span>
            <span className="font-mono">
              {ms(Math.max(0, total))}
              {finished ? " total" : " so far"}
            </span>
          </p>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-3">
        <ol className="flex flex-col divide-y rounded-lg border bg-card" aria-label="Pipeline stages">
          {stages.map((s) => {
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
            const failedJob = units.find((u) => u.job?.status === "failed")?.job;
            return (
              <li key={s.id} className={cn("px-4 py-3.5", state === "running" && "bg-link/[0.03]")}>
                <div className="flex h-6 items-center gap-2.5 px-1">
                  <Icon aria-hidden className={cn("size-4 shrink-0", ui.dot, ui.spin && "animate-spin")} strokeWidth={2.25} />
                  <span className={cn("text-sm font-medium", state === "waiting" && "text-muted-foreground")}>{s.label}</span>
                  <span className={cn("text-xs", ui.text)}>
                    {ui.label}
                    {note ? ` — ${note}` : ""}
                  </span>
                  {units.some((u) => u.current.some((e) => (e.payload as { carriedOver?: boolean }).carriedOver)) && (
                    <span className="rounded-[4px] bg-muted px-1.5 text-[11px] leading-5 text-muted-foreground" title="This stage's result doesn't depend on what changed, so it was carried over from the previous attempt">
                      carried over
                    </span>
                  )}
                  {s.perDocument && units.length > 0 && <span className="hidden text-xs text-muted-foreground sm:inline">· one job per document</span>}
                  {singleDur !== undefined && <span className="tabular ml-auto font-mono text-xs text-muted-foreground">{ms(singleDur)}</span>}
                </div>
                {state === "failed" && failedJob?.lastError && <p className="mt-1 pl-7 text-xs text-st-rejected">{failedJob.lastError}</p>}

                {s.perDocument ? (
                  units.length > 0 && (
                  <div className="mt-2.5 ml-6 flex flex-col divide-y overflow-hidden rounded-md border">
                    {unitStates.map(({ u, state: st, note: n }) => {
                      const d = docName(u.docId);
                      const checks = u.current.filter((e) => e.kind === "check").map((e) => e.payload as unknown as Check);
                      const dur = durOf(u, st);
                      const sui = STATE_UI[st];
                      const SIcon = sui.icon;
                      return (
                        <div key={u.docId} className="bg-background/50 px-1.5 py-1.5">
                          <div className="flex items-center gap-2 px-2 py-1 text-[13px]">
                            {d?.mime.startsWith("image/") ? <ImageIcon aria-hidden className="size-3.5 text-muted-foreground" /> : <FileTextIcon aria-hidden className="size-3.5 text-muted-foreground" />}
                            <span className="truncate font-medium">{d?.filename ?? "document"}</span>
                            <span className="hidden text-xs text-muted-foreground sm:inline">{d?.slot.replaceAll("_", " ")}</span>
                            <span className={cn("ml-auto inline-flex items-center gap-1 text-xs", sui.text)}>
                              <SIcon aria-hidden className={cn("size-3", sui.spin && "animate-spin")} />
                              {sui.label}
                              {n ? ` — ${n}` : ""}
                            </span>
                            {dur !== undefined && <span className="tabular w-14 text-right font-mono text-xs text-muted-foreground">{ms(dur)}</span>}
                          </div>
                          <ChecksList checks={checks} docFor={docFor} />
                          {u.superseded > 0 && <p className="px-2 text-[11px] text-muted-foreground">{u.superseded} check rows from an earlier attempt superseded</p>}
                        </div>
                      );
                    })}
                  </div>
                  )
                ) : (
                  (() => {
                    const u = units[0];
                    const checks = u ? u.current.filter((e) => e.kind === "check").map((e) => e.payload as unknown as Check) : [];
                    return (
                      <>
                        <ChecksList checks={checks} docFor={docFor} className="mt-1 ml-4" />
                        {u && u.superseded > 0 && <p className="mt-1 ml-6 text-[11px] text-muted-foreground">{u.superseded} check rows from an earlier attempt superseded</p>}
                      </>
                    );
                  })()
                )}
              </li>
            );
          })}
        </ol>
        <p className="px-1 text-xs leading-relaxed text-muted-foreground">
          Each stage is its own job with a lease, and Extraction runs one job per document, so a slow OCR never holds up the others. This page polls every {POLL_MS} ms and each
          poll runs the next job: durations are real, with no artificial delays. <MethodBadge method="text_layer" /> exact, from a PDF&apos;s text layer ·{" "}
          <MethodBadge method="ocr" /> local OCR: can confirm a typed value, never overrule one on its own.
        </p>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
          <DecisionCard decision={decision} finished={finished} />
          <Messages messages={view.messages} />
        </aside>
      </div>
    </div>
  );
}
