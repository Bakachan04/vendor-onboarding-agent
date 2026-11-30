// The nine-step process (SPEC.md §2). Audit isn't a job: every stage writes to the audit log as it goes.
// Day 2 skeleton: each stage really runs as its own leased job and reports what it really did.
// Checks that aren't built yet report status "stub" with the day they land, and the UI badges them,
// so nothing pretends to have been checked (CLAUDE.md: no mocked stages, no fake progress).
import { and, eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import { documentBlobs, documents, submissions } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";

export type CheckStatus = "pass" | "info" | "warn" | "fail" | "skipped" | "stub";
export type CheckClass = "FIXABLE" | "RISK" | "IDENTITY" | "UNREADABLE" | "UNCONFIRMED" | null;

export interface StageCheck {
  checkId: string;
  ruleId?: string;
  status: CheckStatus;
  class?: CheckClass;
  title: string;
  explanation: string; // the rule in plain English, or what happened
  evidence?: Record<string, unknown>;
  stubUntil?: string; // e.g. "Day 3"
}

export interface StageContext {
  db: DB;
  runId: string;
  submissionId: string;
  orgId: string;
  attempt: number;
  signal: AbortSignal;
}

export interface StageOutcome {
  checks: StageCheck[];
  decision?: { status: string; summary: string; nextAction: string; skeleton?: boolean };
}

export interface StageDef {
  id: string;
  label: string;
  budgetMs: number; // SPEC.md §12: OCR 45 s per document, every other stage ≤ 15 s
  run: (ctx: StageContext) => Promise<StageOutcome>;
}

const stub = (checkId: string, title: string, explanation: string, stubUntil: string): StageCheck => ({
  checkId,
  status: "stub",
  title,
  explanation,
  stubUntil,
});

async function loadDocs(ctx: StageContext) {
  return ctx.db
    .select()
    .from(documents)
    .where(and(eq(documents.submissionId, ctx.submissionId), eq(documents.attempt, ctx.attempt)));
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
          explanation: `${sub.type === "new" ? "New vendor" : "Bank change"} submission, attempt ${ctx.attempt}, pinned to its rule set at intake.`,
          evidence: { submissionId: sub.id, ruleSetId: sub.ruleSetId, inviteRedeemed: !!sub.inviteId },
        },
      ];
      for (const d of docs) {
        const [blob] = await ctx.db.select().from(documentBlobs).where(eq(documentBlobs.sha256, d.sha256));
        const ok = !!blob && sha256Hex(blob.bytes) === d.sha256;
        checks.push({
          checkId: `intake.file.${d.slot}`,
          status: ok ? "pass" : "fail",
          title: `File stored: ${d.filename}`,
          explanation: ok
            ? "Stored bytes re-hashed and match the SHA-256 recorded at upload."
            : "Stored bytes are missing or don't match the hash recorded at upload.",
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
      const checks: StageCheck[] = docs.map((d) => ({
        checkId: `D0.${d.slot}`,
        status: "pass" as const,
        title: `Allowed file type: ${d.slot.replaceAll("_", " ")}`,
        explanation: "Type decided from the file's own bytes (magic number), not its name or extension.",
        evidence: { detectedType: d.mime, bytes: d.size, filename: d.filename },
      }));
      checks.push(stub("D1-D4", "Classification and slot match", "Keyword-scored classification; right document in the right slot; readable.", "Day 3"));
      checks.push(stub("D5-D6", "Integrity scan", "Which text runs are visible; hidden text with meaning.", "Day 6"));
      return { checks };
    },
  },
  {
    id: "extraction",
    label: "Extraction",
    budgetMs: 15_000,
    async run() {
      return { checks: [stub("ladder", "Extraction ladder", "Text layer → OCR → AI (fixtures only) → person.", "Day 3–4")] };
    },
  },
  {
    id: "field_validation",
    label: "Field validation",
    budgetMs: 15_000,
    async run() {
      return { checks: [stub("V1-V11", "Field validators", "GSTIN checksum, PAN format, IFSC lookup, email domain…", "Day 3")] };
    },
  },
  {
    id: "cross_reference",
    label: "Cross-reference",
    budgetMs: 15_000,
    async run() {
      return { checks: [stub("X1-X8", "Cross-reference", "Form ↔ documents ↔ each other.", "Day 4")] };
    },
  },
  {
    id: "master_risk",
    label: "Master & risk",
    budgetMs: 15_000,
    async run() {
      return { checks: [stub("M1-M7", "Vendor master & risk", "Duplicates, shared bank accounts, lookalike domains, bank-change rules.", "Day 4")] };
    },
  },
  {
    id: "decision",
    label: "Decision",
    budgetMs: 15_000,
    async run() {
      return {
        checks: [],
        decision: {
          status: "No decision (skeleton)",
          summary:
            "Every stage ran as a real job, but the checks that decide aren't built yet, so the decision engine has nothing to decide on. It won't guess.",
          nextAction: "Nothing to do. This run exists to prove the pipeline, leases and live view.",
          skeleton: true,
        },
      };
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
