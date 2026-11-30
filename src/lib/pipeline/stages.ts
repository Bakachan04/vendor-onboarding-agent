// The process (SPEC.md §2). Each stage is a leased job; Extraction runs as one job per document (each
// document's OCR is its own job, §11/§12). Audit isn't a job: every stage writes to the audit log as it goes.
// Checks not built yet report status "stub" with the day they land, and the UI badges them
// (CLAUDE.md: no mocked stages, no fake progress).
import { and, count, eq, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { checkResults, documentBlobs, documents, submissions, tasks } from "@/db/schema";
import { loadCheckContext } from "@/lib/checks/context";
import { X1, X2, X3, X4, X5, X6, X6entity, X7, X8, effectiveRecord } from "@/lib/checks/crossref";
import { D1, D2, D3, D4 } from "@/lib/checks/documents";
import { M1, M2, M3, M4, M5, M6, M7 } from "@/lib/checks/master";
import type { CheckResult, DocRead, TaskSpec } from "@/lib/checks/types";
import { VALIDATION_CHECKS } from "@/lib/checks/validation";
import type { OutboxMessage } from "@/lib/comms/outbox";
import { securityAlert, PROCUREMENT_CONTACT } from "@/lib/comms/templates";
import { sha256Hex } from "@/lib/crypto";
import { STATUS } from "@/lib/status";
import { decide, type Decision } from "@/lib/decision/engine";
import { DOC_TYPE_LABEL } from "@/lib/extract/classify";
import { escalate } from "@/lib/extract/ladder";
import { readDocument, readTextLayer } from "@/lib/extract/read";

export type { CheckClass, CheckStatus } from "@/lib/checks/types";
export type StageCheck = CheckResult;

export interface StageContext {
  db: DB;
  runId: string;
  submissionId: string;
  orgId: string;
  attempt: number;
  documentId: string | null;
  signal: AbortSignal;
}

export interface StageOutcome {
  checks: StageCheck[];
  decision?: (Partial<Decision> & { status: string; summary: string; nextAction: string; skeleton?: boolean }) | undefined;
  tasks?: (TaskSpec & { sourceCheckIds: string[] })[];
  /** Messages written to the outbox in the same transaction as this stage's result (SPEC.md §12 point 7). */
  outbox?: OutboxMessage[];
}

export interface StageDef {
  id: string;
  label: string;
  budgetMs: number; // SPEC.md §12: OCR 45 s per document, every other stage ≤ 15 s
  perDocument?: boolean;
  run: (ctx: StageContext) => Promise<StageOutcome>;
}

const stub = (checkId: string, title: string, explanation: string, stubUntil: string): StageCheck => ({ checkId, status: "stub", title, explanation, stubUntil });

async function loadDocs(ctx: StageContext) {
  return ctx.db
    .select()
    .from(documents)
    .where(and(eq(documents.submissionId, ctx.submissionId), eq(documents.attempt, ctx.attempt)));
}

async function blobOf(db: DB, sha: string): Promise<Buffer> {
  const [b] = await db.select().from(documentBlobs).where(eq(documentBlobs.sha256, sha));
  if (!b) throw new Error(`Stored file ${sha.slice(0, 12)} is missing.`);
  return b.bytes;
}

const toRead = (r: NonNullable<Awaited<ReturnType<typeof readTextLayer>>>): DocRead => ({
  method: r.method,
  classification: r.classification,
  extractedAs: r.extractedAs,
  fields: r.fields,
  ocr: r.ocr,
  textLayer: r.textLayer,
  ms: r.ms,
});

function ladderText(read: DocRead): string {
  const l = read.ladder;
  if (!l || l.outcome === "not_needed") return " AI rung not needed.";
  const what = l.needed.join(", ");
  switch (l.outcome) {
    case "ok":
      return l.filled.length ? ` AI rung read ${l.filled.join(", ")} (fixture file; ${l.provider}).` : ` AI rung answered but nothing passed validation (${what}); a person takes it.`;
    case "refused_hash_gate":
      return ` ${what} needed the AI rung, which refused: this file isn't a committed fixture, so it never reaches an AI. A person takes it (DECISIONS #8).`;
    case "not_configured":
      return ` ${what} needed the AI rung, which isn't configured (no AI key): a person takes it.`;
    default:
      return ` ${what} needed the AI rung, which failed (${l.outcome}, ${l.calls} call${l.calls === 1 ? "" : "s"}): a person takes it.`;
  }
}

function extractionCheck(slot: string, filename: string, read: DocRead): StageCheck {
  const found = Object.entries(read.fields).filter(([, f]) => f.found);
  const missing = Object.entries(read.fields).filter(([, f]) => !f.found);
  const how =
    read.method === "text_layer"
      ? `Read from the PDF's text layer (${read.textLayer?.chars ?? 0} characters; no OCR, no AI).`
      : `Read by local OCR (tesseract.js, bundled English model): ${read.ocr?.words} words, mean confidence ${read.ocr?.meanConfidence}, ${read.ocr?.ms} ms.`;
  return {
    checkId: `E.${slot}`,
    status: missing.length ? "info" : "pass",
    title: `Extracted: ${read.extractedAs ? DOC_TYPE_LABEL[read.extractedAs] : filename}`,
    explanation: `${how} ${found.length} of ${found.length + missing.length} fields found.${ladderText(read)}${read.method === "text_layer" ? " Hidden-text filtering (integrity scan) arrives on Day 6; until then every upright text run is read." : ""}`,
    evidence: {
      method: read.method,
      aiRung: read.ladder ? `${read.ladder.outcome}${read.ladder.calls ? ` (${read.ladder.calls} call${read.ladder.calls > 1 ? "s" : ""})` : ""}` : null,
      fieldMethods: Object.fromEntries(Object.entries(read.fields).filter(([, f]) => f.found && f.method !== read.method).map(([k, f]) => [k, f.method])),
      fields: Object.fromEntries(Object.entries(read.fields).map(([k, f]) => [k, f.found ? (k === "account_number" ? `••••${f.value!.slice(-4)}` : f.value) : `(not found: ${f.note})`])),
    },
  };
}

export const STAGES: StageDef[] = [
  {
    id: "intake",
    label: "Intake",
    budgetMs: 15_000,
    async run(ctx) {
      const [sub] = await ctx.db.select().from(submissions).where(eq(submissions.id, ctx.submissionId));
      const docs = await loadDocs(ctx);
      const checks: StageCheck[] = [
        {
          checkId: "intake.stored",
          status: "pass",
          title: "Submission stored",
          explanation: `${sub.type === "new" ? "New vendor" : "Bank change"} submission, attempt ${ctx.attempt}, pinned to its rule set at intake.${sub.isFixture ? " Every file and value matches a committed fixture (fixtures/manifest.json)." : ""}`,
          evidence: { submissionId: sub.id, ruleSetId: sub.ruleSetId, inviteRedeemed: !!sub.inviteId, isFixture: sub.isFixture },
        },
      ];
      for (const d of docs) {
        const [blob] = await ctx.db.select().from(documentBlobs).where(eq(documentBlobs.sha256, d.sha256));
        const ok = !!blob && sha256Hex(blob.bytes) === d.sha256;
        checks.push({
          checkId: `intake.file.${d.slot}`,
          status: ok ? "pass" : "fail",
          title: `File stored: ${d.filename}`,
          explanation: ok ? "Stored bytes re-hashed and match the SHA-256 recorded at upload." : "Stored bytes are missing or don't match the hash recorded at upload.",
          evidence: { slot: d.slot, sha256: d.sha256, bytes: d.size, type: d.mime },
        });
      }
      checks.push(stub("intake.receipt", "Intake receipt email", "The standard receipt, identical for every submission (§6).", "Day 5"));
      return { checks };
    },
  },
  {
    id: "document_check",
    label: "Document check",
    budgetMs: 15_000,
    async run(ctx) {
      const docs = await loadDocs(ctx);
      const cctx = await loadCheckContext(ctx.db, ctx.runId);
      const checks: StageCheck[] = [D1(cctx)];
      for (const d of docs) {
        // Digital PDFs: the text layer is cheap, so classify now. Images and scans wait for OCR (Extraction).
        const read = d.mime === "application/pdf" ? await readTextLayer(await blobOf(ctx.db, d.sha256), d.slot) : null;
        checks.push({
          checkId: `D0.${d.slot}`,
          status: "pass",
          title: `Allowed file type: ${d.filename}`,
          explanation: `Type decided from the file's own bytes (magic number), not its name or extension.${read ? "" : ` ${d.mime === "application/pdf" ? "No usable text layer (a scan)" : "An image has no text layer"}: it's classified after OCR, in Extraction.`}`,
          evidence: { detectedType: d.mime, bytes: d.size },
        });
        if (!read) continue;
        const r = toRead(read);
        await ctx.db.update(documents).set({ extraction: r, classifiedType: r.classification.type }).where(eq(documents.id, d.id));
        checks.push(D2({ id: d.id, slot: d.slot, filename: d.filename, sha256: d.sha256, mime: d.mime, read: r }));
      }
      checks.push(stub("D5-D6", "Integrity scan", "Which text runs are visible; hidden text with meaning (instructions, a second GSTIN).", "Day 6"));
      return { checks };
    },
  },
  {
    id: "extraction",
    label: "Extraction",
    budgetMs: 45_000,
    perDocument: true,
    async run(ctx) {
      const [d] = await ctx.db.select().from(documents).where(eq(documents.id, ctx.documentId!));
      const cctx = await loadCheckContext(ctx.db, ctx.runId);
      const bytes = await blobOf(ctx.db, d.sha256);
      const stored = d.extraction as DocRead | null;
      const checks: StageCheck[] = [];
      // Rungs 1–2: the text layer was read in Stage 2; images and scans are OCR'd here. A digital PDF that
      // Stage 2 couldn't classify is re-read (cheap) so the AI classifier's answer can drive extraction.
      const firstRead = !stored ? await readDocument(bytes, { slot: d.slot, signal: ctx.signal }) : !stored.classification.type ? ((await readTextLayer(bytes, d.slot)) ?? stored) : stored;
      // Rung 3: AI, fixture files only, only for what failed. Rung 4 (a person) is what D3 / X8 route to.
      const { read: laddered, note } = await escalate({
        read: firstRead,
        bytes,
        sha256: d.sha256,
        mime: d.mime,
        slot: d.slot,
        typedAccount: d.slot === "bank_proof" ? cctx.form.account_number : undefined,
        signal: ctx.signal,
      });
      const read: DocRead = { ...laddered, ladder: note };
      await ctx.db.update(documents).set({ extraction: read, classifiedType: read.classification.type }).where(eq(documents.id, d.id));
      if (!stored || note.classifiedByAi) checks.push(D2({ id: d.id, slot: d.slot, filename: d.filename, sha256: d.sha256, mime: d.mime, read }));
      const view = { id: d.id, slot: d.slot, filename: d.filename, sha256: d.sha256, mime: d.mime, read };
      if (read.extractedAs) checks.push(extractionCheck(d.slot, d.filename, read));
      checks.push(D3(view, cctx));
      if (d.slot === "bank_proof") checks.push(D4(view, cctx));
      return { checks };
    },
  },
  {
    id: "field_validation",
    label: "Field validation",
    budgetMs: 15_000,
    async run(ctx) {
      const cctx = await loadCheckContext(ctx.db, ctx.runId);
      return { checks: VALIDATION_CHECKS.map((c) => c(cctx)) };
    },
  },
  {
    id: "cross_reference",
    label: "Cross-reference",
    budgetMs: 15_000,
    async run(ctx) {
      const cctx = await loadCheckContext(ctx.db, ctx.runId);
      const first = [X1(cctx), X2(cctx), X3(cctx)];
      const { record } = effectiveRecord(cctx, first);
      return { checks: [...first, X4(cctx, record.gstin), X5(cctx), X6(cctx), X6entity(cctx), X7(cctx), X8(cctx)] };
    },
  },
  {
    id: "master_risk",
    label: "Master & risk",
    budgetMs: 15_000,
    async run(ctx) {
      const cctx = await loadCheckContext(ctx.db, ctx.runId);
      const xs = await storedChecks(ctx.db, ctx.runId, "cross_reference");
      const { record } = effectiveRecord(cctx, xs);
      return { checks: [M1(cctx, record), M2(cctx), M3(cctx), M4(cctx), M5(cctx), M6(cctx), M7(cctx)] };
    },
  },
  {
    id: "decision",
    label: "Decision",
    budgetMs: 15_000,
    async run(ctx) {
      const cctx = await loadCheckContext(ctx.db, ctx.runId);
      const all = await storedChecks(ctx.db, ctx.runId);
      const { corrections } = effectiveRecord(cctx, all);
      const decision = decide({
        checks: all,
        corrections,
        autoApprove: cctx.params.auto_approve,
        isDemoOrg: cctx.orgIsDemo,
        submissionType: cctx.submissionType,
        ruleSetVersion: cctx.ruleSetVersion,
        codeSha: process.env.CODE_SHA ?? "dev",
      });
      const extra: StageOutcome["tasks"] = [];
      // Auto-approvals are audited: every one until the org has had its first 50 (SPEC.md §5, DECISIONS #10).
      if (decision.status === "Approved" && cctx.params.auto_approve === "on") {
        const [{ n }] = await ctx.db.select({ n: count() }).from(tasks).where(and(eq(tasks.orgId, ctx.orgId), eq(tasks.kind, "audit")));
        if (n < cctx.params.audit_full_first_n)
          extra.push({ kind: "audit", title: `Audit this auto-approval (${n + 1} of the first ${cctx.params.audit_full_first_n})`, payload: { draw: "first_n" }, sourceCheckIds: [] });
      }
      decision.tasks.push(...extra);

      // Security review: an internal alert naming an independent way to verify (DECISIONS #4). The requester
      // gets nothing beyond the standard receipt they already have.
      const out: OutboxMessage[] = [];
      if (decision.status === STATUS.pendingSecurity) {
        const contact = cctx.vendor?.contacts[0];
        const callWho =
          cctx.submissionType === "bank_change" && contact
            ? `Call ${contact.name} on the number on file${contact.phone ? ` (${contact.phone})` : ""} before changing anything.`
            : `Reach the invited contact${cctx.invite ? `, ${cctx.invite.contactName},` : ""} through the sponsor${cctx.invite?.sponsorName ? ` (${cctx.invite.sponsorName})` : ""}, or use a public source (company website, MCA).`;
        const security = decision.tasks.find((t) => t.kind === "security_review");
        if (security) security.payload = { ...security.payload, verify: callWho };
        decision.nextAction = `${callWho} Do not use any phone number or email from this submission.`;
        const run = await ctx.db.select({ attempt: submissions.currentAttempt }).from(submissions).where(eq(submissions.id, ctx.submissionId));
        out.push({
          key: `${ctx.submissionId}:security_alert:${run[0]?.attempt ?? ctx.attempt}`,
          to: PROCUREMENT_CONTACT,
          channel: "internal",
          ...securityAlert({
            vendor: cctx.form.legal_name,
            submissionId: ctx.submissionId,
            type: cctx.submissionType,
            signals: decision.reasons.map((r) => `${r.checkId} — ${r.title}: ${r.explanation}`),
            callWho,
            requester: cctx.form.contact_email,
          }),
        });
      }
      return { checks: [], decision, tasks: decision.tasks, outbox: out };
    },
  },
  {
    id: "communication",
    label: "Communication",
    budgetMs: 15_000,
    async run() {
      return { checks: [stub("comms", "Vendor / internal messages", "Written to the outbox with the decision; sent at-least-once.", "Day 5")] };
    },
  },
];

export const stageIndex = (id: string) => STAGES.findIndex((s) => s.id === id);

/** The latest stored result of every check in a run (optionally one stage), as CheckResults. */
export async function storedChecks(db: DB, runId: string, stage?: string): Promise<CheckResult[]> {
  const rows = await db
    .select()
    .from(checkResults)
    .where(stage ? and(eq(checkResults.runId, runId), eq(checkResults.stage, stage)) : eq(checkResults.runId, runId))
    .orderBy(sql`${checkResults.stage}, ${checkResults.checkId}`);
  // The same check id can be recorded by two stages (D2: Stage 2 for digital PDFs, Extraction after OCR or the
  // AI classifier); the later stage's result is the current one.
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of [...rows].sort((a, b) => stageIndex(a.stage) - stageIndex(b.stage))) latest.set(r.checkId, r);
  return [...latest.values()].map((r) => {
    const ev = (r.evidence ?? {}) as Record<string, unknown> & { title?: string; stubUntil?: string; ask?: string; tasks?: TaskSpec[]; corrections?: CheckResult["corrections"] };
    const { title, stubUntil, ask, tasks: t, corrections, ...evidence } = ev;
    return {
      checkId: r.checkId,
      status: r.status as CheckResult["status"],
      class: (r.class as CheckResult["class"]) ?? null,
      title: title ?? r.checkId,
      explanation: r.explanation,
      evidence,
      stubUntil: stubUntil ?? undefined,
      ask: ask ?? undefined,
      tasks: t ?? undefined,
      corrections: corrections ?? undefined,
    };
  });
}
