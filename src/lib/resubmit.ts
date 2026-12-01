// The resubmission loop (SPEC.md §7). The vendor's one-time link shows only what was asked; resubmitting
// creates attempt n+1 under the same pinned rule set. Unchanged documents are copied with their reads
// (no re-OCR), and the run records what changed so only dependent checks re-run; the rest carry over.
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, rowsOf } from "@/db/client";
import { auditLog, documentBlobs, documents, jobs, ruleSets, runs, submissions } from "@/db/schema";
import { askedItems } from "@/lib/checks/deps";
import type { DocRead } from "@/lib/checks/types";
import { enqueue } from "@/lib/comms/outbox";
import { receipt } from "@/lib/comms/templates";
import { sha256Hex } from "@/lib/crypto";
import { STAGES } from "@/lib/pipeline/stages";
import { readParams } from "@/lib/rules/params";
import { STATUS } from "@/lib/status";
import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, SLOTS, sniffMime } from "@/lib/uploads";
import { IntakeError, type UploadedFile } from "@/lib/intake";

const CODE_SHA = process.env.CODE_SHA ?? "dev";

type Decision = { reasons?: { checkId: string; class: string; title: string }[]; asks?: { checkId: string; text: string }[] };

/** The open resubmission behind a token, with exactly what it asks for. */
export async function findResubmission(token: string) {
  const db = await getDb();
  const [sub] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.resubmitToken, sha256Hex(token)), gt(submissions.resubmitExpiresAt, new Date()), eq(submissions.status, STATUS.pendingVendor)));
  if (!sub) return null;
  const [run] = await db.select().from(runs).where(eq(runs.submissionId, sub.id)).orderBy(desc(runs.startedAt)).limit(1);
  const decision = (run?.decision ?? {}) as Decision;
  const d1 = (decision.reasons ?? []).find((r) => r.checkId === "D1");
  const missing = d1 ? Object.keys(SLOTS).filter((s) => (decision.asks ?? []).some((a) => a.checkId === "D1" && a.text.toLowerCase().includes(SLOTS[s as keyof typeof SLOTS].label.toLowerCase()))) : [];
  const asked = askedItems(decision.reasons ?? [], missing);
  const form = sub.form as Record<string, unknown>;
  return {
    submissionId: sub.id,
    vendor: String(form.legal_name ?? ""),
    attempt: sub.currentAttempt,
    asks: decision.asks ?? [],
    reasons: decision.reasons ?? [],
    fields: asked.fields.map((f) => ({ name: f, current: String(form[f] ?? "") })),
    slots: asked.slots,
  };
}
export type Resubmission = NonNullable<Awaited<ReturnType<typeof findResubmission>>>;

const FIELD_SCHEMA: Record<string, z.ZodType<string>> = {
  gstin: z.string().trim().toUpperCase().min(15, "A GSTIN has 15 characters").max(15, "A GSTIN has 15 characters"),
  pan: z.string().trim().toUpperCase().length(10, "A PAN has 10 characters"),
  ifsc: z.string().trim().toUpperCase().length(11, "An IFSC has 11 characters"),
  legal_name: z.string().trim().min(2, "Legal name is required"),
  trade_name: z.string().trim(),
  entity_type: z.string().trim().min(2, "Choose the entity type"),
  state: z.string().trim().min(2, "State is required"),
  tax_id: z.string().trim().min(2, "Tax ID is required"),
  iban: z.string().trim().min(10, "IBAN is required"),
};

/**
 * Redeem the link (single use, in the same transaction) and start attempt n+1. Only asked-for fields and slots
 * are accepted; everything else is kept from attempt n.
 */
export async function createResubmission(token: string, values: Record<string, string>, files: UploadedFile[]) {
  const open = await findResubmission(token);
  if (!open) throw new IntakeError("This link has already been used or has expired.");
  const errors: Record<string, string> = {};
  const changes: Record<string, string> = {};
  for (const f of open.fields) {
    const r = (FIELD_SCHEMA[f.name] ?? z.string().trim()).safeParse(values[f.name] ?? "");
    if (!r.success) errors[f.name] = r.error.issues[0].message;
    else if (r.data !== f.current) changes[f.name] = r.data;
  }
  let total = 0;
  for (const f of files) {
    if (!open.slots.includes(f.slot)) throw new IntakeError(`Only the documents we asked for can be uploaded here.`, f.slot);
    if (!sniffMime(f.bytes)) errors[f.slot] = `${f.filename} isn't a PDF, JPG or PNG file.`;
    if (f.bytes.length > MAX_FILE_BYTES) errors[f.slot] = `${f.filename} is larger than 4 MB.`;
    total += f.bytes.length;
  }
  for (const s of open.slots) if (!files.some((f) => f.slot === s)) errors[s] = `Please upload the ${SLOTS[s as keyof typeof SLOTS]?.label.toLowerCase() ?? s}.`;
  if (total > MAX_TOTAL_BYTES) throw new IntakeError("All files together must be under 4.4 MB.");
  if (Object.keys(errors).length) {
    const e = new IntakeError("Some items need attention.");
    (e as IntakeError & { errors?: Record<string, string> }).errors = errors;
    throw e;
  }

  const db = await getDb();
  return db.transaction(async (tx) => {
    // Single use: clearing the token is the redemption, atomic with the new attempt.
    const [sub] = rowsOf<{ id: string; org_id: string; current_attempt: number; rule_set_id: string }>(
      await tx.execute(sql`
        UPDATE submissions SET resubmit_token = NULL, resubmit_expires_at = NULL, current_attempt = current_attempt + 1, status = ${STATUS.running}, updated_at = now()
        WHERE resubmit_token = ${sha256Hex(token)} AND resubmit_expires_at > now()
        RETURNING id, org_id, current_attempt, rule_set_id`),
    );
    if (!sub) throw new IntakeError("This link has already been used or has expired.");
    const attempt = sub.current_attempt;
    const [full] = await tx.select().from(submissions).where(eq(submissions.id, sub.id));
    await tx
      .update(submissions)
      .set({ form: { ...(full.form as object), ...changes } })
      .where(eq(submissions.id, sub.id));

    const prevDocs = await tx.select().from(documents).where(and(eq(documents.submissionId, sub.id), eq(documents.attempt, attempt - 1)));
    const replaced = new Set(files.map((f) => f.slot));
    for (const d of prevDocs) {
      if (replaced.has(d.slot)) continue;
      const read = d.extraction as DocRead | null;
      await tx.insert(documents).values({
        orgId: d.orgId,
        submissionId: sub.id,
        attempt,
        slot: d.slot,
        filename: d.filename,
        sha256: d.sha256,
        mime: d.mime,
        size: d.size,
        classifiedType: d.classifiedType,
        extraction: read ? { ...read, carriedFromAttempt: attempt - 1 } : null,
      });
    }
    for (const f of files) {
      const sha = sha256Hex(f.bytes);
      await tx.insert(documentBlobs).values({ sha256: sha, bytes: f.bytes }).onConflictDoNothing();
      await tx.insert(documents).values({ orgId: sub.org_id, submissionId: sub.id, attempt, slot: f.slot, filename: f.filename.slice(0, 200), sha256: sha, mime: sniffMime(f.bytes)!, size: f.bytes.length });
    }

    const changed = [...Object.keys(changes), ...files.map((f) => `doc:${f.slot}`)];
    const [run] = await tx
      .insert(runs)
      .values({ orgId: sub.org_id, submissionId: sub.id, attempt, ruleSetId: sub.rule_set_id, codeSha: CODE_SHA, status: "running", metrics: { changed, previousAttempt: attempt - 1 } })
      .returning();
    await tx.insert(jobs).values({ orgId: sub.org_id, runId: run.id, stage: STAGES[0].id, budgetMs: STAGES[0].budgetMs });
    const [rs] = await tx.select().from(ruleSets).where(eq(ruleSets.id, sub.rule_set_id));
    const form = full.form as { contact_email: string; contact_name: string };
    await enqueue(tx, {
      orgId: sub.org_id,
      submissionId: sub.id,
      key: `${sub.id}:receipt:${attempt}`,
      to: form.contact_email,
      channel: "vendor",
      ...receipt({ name: form.contact_name, submissionId: sub.id, workingDays: readParams(rs.content).receipt_working_days }),
    });
    await tx.insert(auditLog).values({
      orgId: sub.org_id,
      submissionId: sub.id,
      actor: `vendor:${form.contact_email}`,
      action: "resubmitted",
      detail: { attempt, runId: run.id, changedFields: Object.keys(changes), replacedDocuments: files.map((f) => f.slot) },
    });
    return { submissionId: sub.id, runId: run.id, attempt };
  });
}
