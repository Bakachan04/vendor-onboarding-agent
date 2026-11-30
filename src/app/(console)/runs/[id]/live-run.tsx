"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  InfoIcon,
  LoaderCircleIcon,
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
  title: string;
  explanation: string;
  evidence?: Record<string, unknown>;
  stubUntil?: string;
};
type Decision = { status: string; summary: string; nextAction: string; skeleton?: boolean };

const POLL_MS = 700;

const CHECK_ICON: Record<Check["status"], { icon: LucideIcon; cls: string; label: string }> = {
  pass: { icon: CircleCheckIcon, cls: "text-st-approved", label: "Passed" },
  info: { icon: InfoIcon, cls: "text-st-internal", label: "Info" },
  warn: { icon: TriangleAlertIcon, cls: "text-st-vendor", label: "Warning" },
  fail: { icon: XCircleIcon, cls: "text-st-rejected", label: "Failed" },
  skipped: { icon: MinusCircleIcon, cls: "text-muted-foreground", label: "Skipped" },
  stub: { icon: CircleDashedIcon, cls: "text-muted-foreground", label: "Not built yet" },
};

type StageState = "waiting" | "queued" | "running" | "stalled" | "retrying" | "passed" | "flagged" | "stubbed" | "done" | "failed";

function stageState(job: Job | undefined, end: Ev | undefined): { state: StageState; note?: string } {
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

function Evidence({ evidence }: { evidence: Record<string, unknown> }) {
  const rows = Object.entries(evidence).filter(([k, v]) => k !== "title" && k !== "stubUntil" && v !== null && v !== undefined);
  if (!rows.length) return null;
  return (
    <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-md bg-muted/60 px-3 py-2 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k.replace(/([A-Z])/g, " $1").toLowerCase()}</dt>
          <dd className="truncate font-mono" title={String(v)}>
            {typeof v === "object" ? JSON.stringify(v) : String(v)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function CheckRow({ c }: { c: Check }) {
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
          <span className={cn("block truncate", c.status === "stub" && "text-muted-foreground")}>{c.title}</span>
        </span>
        {c.status === "stub" && (
          <span className="shrink-0 rounded-full border border-dashed border-muted-foreground/40 px-2 text-[11px] leading-5 text-muted-foreground">
            Stub · {c.stubUntil}
          </span>
        )}
        <span className="shrink-0 font-mono text-[11px] leading-5 text-muted-foreground/70">{c.checkId}</span>
        <ChevronRightIcon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="pb-2 pl-9 pr-2 text-xs text-muted-foreground">
          <p>{c.explanation}</p>
          {hasEvidence && <Evidence evidence={c.evidence!} />}
        </div>
      )}
    </li>
  );
}

export function LiveRun({ initial, stages }: { initial: RunView; stages: { id: string; label: string }[] }) {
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

  const decisionEv = [...events].reverse().find((e) => e.kind === "decision");
  const decision = (view.run.decision ?? decisionEv?.payload) as Decision | null;
  const doneCount = view.jobs.filter((j) => j.status === "done").length;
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
        </div>
        <p className="tabular text-sm text-muted-foreground">
          {view.submission.type === "new" ? "New vendor" : "Bank change"} · attempt {view.run.attempt} · rules v{view.run.ruleSetVersion} · code{" "}
          <span className="font-mono">{/^[0-9a-f]{40}$/.test(view.run.codeSha) ? view.run.codeSha.slice(0, 7) : view.run.codeSha}</span> · {doneCount} of {stages.length} stages · {ms(Math.max(0, total))}
          {finished ? " total" : " so far"}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ol className="relative flex flex-col rounded-xl border bg-card p-2" aria-label="Pipeline stages">
          {stages.map((s, i) => {
            const evs = byStage.get(s.id) ?? [];
            const latestAttempt = Math.max(0, ...evs.map((e) => e.jobAttempt));
            const current = evs.filter((e) => e.jobAttempt === latestAttempt);
            const superseded = evs.filter((e) => e.jobAttempt < latestAttempt && e.kind === "check").length;
            const job = view.jobs.find((j) => j.stage === s.id);
            const end = [...current].reverse().find((e) => e.kind === "stage_end");
            const start = current.find((e) => e.kind === "stage_start");
            const { state, note } = stageState(job, end);
            const ui = STATE_UI[state];
            const Icon = ui.icon;
            const checks = current.filter((e) => e.kind === "check").map((e) => e.payload as unknown as Check);
            const dur =
              (end?.payload as { ms?: number } | undefined)?.ms ??
              (state === "running" && start ? Math.max(0, now - new Date(start.ts).getTime()) : undefined);
            const last = i === stages.length - 1;
            return (
              <li key={s.id} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 px-3 py-3">
                {!last && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-10 bottom-[-0.75rem] left-[1.75rem] w-px",
                      FINISHED.includes(state) ? "bg-foreground/25" : "bg-border",
                    )}
                  />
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
                    {dur !== undefined && <span className="tabular ml-auto font-mono text-xs text-muted-foreground">{ms(dur)}</span>}
                  </div>
                  {state === "failed" && job?.lastError && <p className="mt-1 text-xs text-st-rejected">{job.lastError}</p>}
                  {checks.length > 0 && (
                    <ul className="mt-1.5 -ml-2 flex flex-col">
                      {checks.map((c) => (
                        <CheckRow key={c.checkId} c={c} />
                      ))}
                    </ul>
                  )}
                  {superseded > 0 && (
                    <p className="mt-1 text-[11px] text-muted-foreground">{superseded} check rows from an earlier attempt superseded</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
          <section
            aria-live="polite"
            className={cn("rounded-xl border bg-card p-5", decision?.skeleton && "border-dashed")}
          >
            <h2 className="text-xs font-medium text-muted-foreground">Decision</h2>
            {decision ? (
              <div className="mt-2 flex flex-col gap-3">
                <p className="text-lg font-semibold leading-snug">{decision.status}</p>
                <p className="text-sm text-muted-foreground">{decision.summary}</p>
                <div className="rounded-md bg-muted/60 p-3 text-sm">
                  <span className="font-medium">Next: </span>
                  {decision.nextAction}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                {finished ? "No decision recorded." : "The decision appears here when the Decision stage runs."}
              </p>
            )}
          </section>
          <section className="rounded-xl border bg-card p-5 text-xs text-muted-foreground">
            <h2 className="mb-2 font-medium text-foreground">How this view works</h2>
            <p>
              Each stage is its own job with a lease. This page polls every {POLL_MS} ms, and each poll also runs the next job, so
              durations are real and there are no artificial delays. A stage shows <em>running</em> only while its lease is valid.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
