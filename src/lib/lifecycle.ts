// Data lifecycle: the extraction cache (SPEC.md §13), the vendor-master row an approval creates (§5 "Approval ≠
// payment release"), demo reset (§13), and retention / deletion (§12 "Privacy and compliance").
import { and, eq, inArray, lt } from "drizzle-orm";
import type { DB } from "@/db/client";
import { DEMO_ORG_ID, seed } from "@/db/seed";
import {
  auditLog,
  checkResults,
  docTypeHolds,
  documentBlobs,
  documents,
  extractionCache,
  invites,
  jobs,
  outbox,
  runEvents,
  runs,
  submissions,
  tasks,
  vendors,
} from "@/db/schema";
import type { DocRead, TypedForm } from "@/lib/checks/types";
import { accountHmac } from "@/lib/crypto";
import { isManifestHash } from "@/lib/fixtures";
import { registrableDomain } from "@/lib/validators/text";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

// ---------- extraction cache: the same file is never read twice ----------

/**
 * Bump when reading or scanning changes, so a fix never serves a read made by the old code. v2: pdf.js renders with
 * its own font data (v1 relied on system fonts, which a Linux function doesn't have).
 */
export const READER_VERSION = 2;

export async function cachedRead(db: DB, sha256: string, slot: string): Promise<DocRead | null> {
  const [row] = await db.select().from(extractionCache).where(and(eq(extractionCache.sha256, sha256), eq(extractionCache.docType, slot)));
  const result = row?.result as (DocRead & { readerVersion?: number }) | undefined;
  return result && result.readerVersion === READER_VERSION ? { ...result, cached: true } : null;
}

export async function cacheRead(db: DB, sha256: string, slot: string, read: DocRead) {
  // Only machine reads are cached: never a value a person typed, never a copy carried from an earlier attempt.
  if (read.carriedFromAttempt || Object.values(read.fields ?? {}).some((f) => f.method === "human")) return;
  const { cached: _c, ...rest } = read;
  void _c;
  const result = { ...rest, readerVersion: READER_VERSION };
  await db
    .insert(extractionCache)
    .values({ sha256, docType: slot, result, method: read.method })
    .onConflictDoUpdate({ target: [extractionCache.sha256, extractionCache.docType], set: { result, method: read.method } });
}

// ---------- the vendor-master row an approval creates ----------

/** Approved ≠ payment release: the row starts not bank-verified, with payments blocked until a call-back. */
export async function addApprovedVendor(tx: Tx | DB, args: { orgId: string; submissionId: string; record: TypedForm; storedBank: { account_number_enc: string; account_last4: string }; sponsorName?: string | null; freeMail: string[] }) {
  const existing = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.submissionId, args.submissionId));
  if (existing.length) return;
  const r = args.record;
  const domain = registrableDomain(r.contact_email);
  await tx.insert(vendors).values({
    orgId: args.orgId,
    legalName: r.legal_name,
    tradeName: r.trade_name || null,
    entityType: r.entity_type,
    gstin: r.gstin || null,
    pan: r.pan || null,
    state: r.state,
    domain: args.freeMail.includes(domain) ? null : domain,
    knownContacts: [{ name: r.contact_name, email: r.contact_email, phone: r.contact_phone, source: "approved_submission" }],
    bank: {
      ifsc: r.ifsc || null,
      iban: r.iban || null,
      account_number_enc: args.storedBank.account_number_enc,
      account_last4: args.storedBank.account_last4,
      account_hmac: r.ifsc ? accountHmac(args.orgId, r.ifsc, r.account_number) : null,
      bank_verification: "not_verified",
      payment_release: "blocked",
    },
    sponsorName: args.sponsorName ?? null,
    submissionId: args.submissionId,
  });
}

// ---------- deletion and retention ----------

/**
 * Permanently delete a submission and everything it created; the audit log keeps one stub with no personal
 * data (§10). Fixture blobs stay so samples keep working.
 */
export async function deleteSubmission(db: DB, submissionId: string, actor: string, reason: "request" | "retention") {
  await db.transaction(async (tx) => {
    const [sub] = await tx.select().from(submissions).where(eq(submissions.id, submissionId));
    if (!sub) return;
    const runIds = (await tx.select({ id: runs.id }).from(runs).where(eq(runs.submissionId, submissionId))).map((r) => r.id);
    const docs = await tx.select({ sha256: documents.sha256 }).from(documents).where(eq(documents.submissionId, submissionId));
    if (runIds.length) {
      await tx.delete(runEvents).where(inArray(runEvents.runId, runIds));
      await tx.delete(checkResults).where(inArray(checkResults.runId, runIds));
      await tx.delete(jobs).where(inArray(jobs.runId, runIds));
    }
    await tx.delete(runs).where(eq(runs.submissionId, submissionId));
    await tx.delete(documents).where(eq(documents.submissionId, submissionId));
    await tx.delete(outbox).where(eq(outbox.submissionId, submissionId));
    await tx.delete(tasks).where(eq(tasks.submissionId, submissionId));
    await tx.delete(vendors).where(eq(vendors.submissionId, submissionId));
    await tx.update(invites).set({ submissionId: null }).where(eq(invites.submissionId, submissionId));
    await tx.delete(auditLog).where(eq(auditLog.submissionId, submissionId));
    await tx.delete(submissions).where(eq(submissions.id, submissionId));
    // Blobs and cached reads no other submission uses, unless they're committed fixtures.
    for (const { sha256 } of docs) {
      if (isManifestHash(sha256)) continue;
      const still = await tx.select({ id: documents.id }).from(documents).where(eq(documents.sha256, sha256)).limit(1);
      if (still.length) continue;
      await tx.delete(documentBlobs).where(eq(documentBlobs.sha256, sha256));
      await tx.delete(extractionCache).where(eq(extractionCache.sha256, sha256));
    }
    await tx.insert(auditLog).values({ orgId: sub.orgId, submissionId: null, actor, action: "submission_deleted", detail: { stub: `submission ${submissionId.slice(0, 8)} deleted by ${actor} at ${new Date().toISOString()} (reason: ${reason})` } });
  });
}

export const RETENTION_HOURS = 24;
let lastSweep = 0;

/** Deployed demo: every non-fixture submission is deleted 24 h after creation (§12). Runs at most every 10 minutes per instance. */
export async function retentionSweep(db: DB, now = new Date()): Promise<number> {
  if (Date.now() - lastSweep < 10 * 60_000 && process.env.NODE_ENV !== "test") return 0;
  lastSweep = Date.now();
  const cutoff = new Date(now.getTime() - RETENTION_HOURS * 3_600_000);
  const due = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.isFixture, false), lt(submissions.createdAt, cutoff)))
    .limit(20);
  for (const s of due) await deleteSubmission(db, s.id, "system", "retention");
  return due.length;
}

// ---------- demo reset ----------

/** npm run demo:reset / the console button: every submission and what it created gone; the vendor master reseeded. */
export async function resetDemo(db: DB) {
  await db.transaction(async (tx) => {
    for (const t of [runEvents, checkResults, jobs, runs, documents, outbox, tasks, extractionCache, docTypeHolds, invites, submissions, documentBlobs])
      await tx.delete(t);
    await tx.delete(auditLog);
    await tx.delete(vendors).where(eq(vendors.orgId, DEMO_ORG_ID));
  });
  await seed(db); // reseeds the vendor master from data/vendor_master.csv
}
