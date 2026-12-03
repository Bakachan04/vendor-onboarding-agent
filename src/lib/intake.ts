// Intake: invites and submissions (SPEC.md §2 step 1, §3; DECISIONS #3, #4).
import { and, desc, eq, gt, isNull, isNotNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, rowsOf } from "@/db/client";
import { DEMO_ORG_ID } from "@/db/seed";
import { auditLog, documentBlobs, documents, invites, jobs, outbox, ruleSets, runEvents, runs, submissions, vendors } from "@/db/schema";
import { enqueue } from "@/lib/comms/outbox";
import { bankChangeNotice, receipt } from "@/lib/comms/templates";
import { readParams } from "@/lib/rules/params";
import { accountHmac, encrypt, newToken, sha256Hex } from "@/lib/crypto";
import { matchFixture } from "@/lib/fixtures";
import { STAGES } from "@/lib/pipeline/stages";
import { STATUS } from "@/lib/status";
import { MAX_FILE_BYTES, MAX_TOTAL_BYTES, SLOTS, sniffMime, type Slot } from "@/lib/uploads";

const CODE_SHA = process.env.CODE_SHA ?? "dev";

export class IntakeError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

/** The rule set in force now: approved, and its effective time has passed (loosenings wait 24 h, DECISIONS #6). */
export async function currentRuleSet(orgId: string) {
  const db = await getDb();
  const [rs] = await db
    .select()
    .from(ruleSets)
    .where(and(eq(ruleSets.orgId, orgId), isNotNull(ruleSets.approvedBy), lte(ruleSets.effectiveAt, new Date())))
    .orderBy(desc(ruleSets.version))
    .limit(1);
  if (!rs) throw new Error(`No effective rule set for org ${orgId}`);
  return rs;
}

// ---------- Invites ----------

// An employee normally sponsors a new vendor. Procurement may source one with no individual sponsor (an RFQ
// winner, a shared need); the reason is still required, and the vendor is never auto-approved (DECISIONS #17).
export const inviteInput = z
  .object({
  noSponsor: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()).default(false),
  sponsorName: z.string().trim().optional(),
  sponsorReason: z.string().trim().min(5, "Say why, in a few words"),
  vendorName: z.string().trim().min(2, "Vendor name is required"),
  contactName: z.string().trim().min(2, "Contact name is required"),
  contactEmail: z.email("Enter a valid email"),
  contactPhone: z.string().trim().optional(),
  contactSource: z.enum(["quote", "email_thread", "meeting", "other"]),
  createdBy: z.string().trim().min(1),
  })
  .superRefine((v, ctx) => {
    if (!v.noSponsor && (v.sponsorName ?? "").length < 2) ctx.addIssue({ code: "custom", path: ["sponsorName"], message: "Who needs this vendor? Or tick “No individual sponsor”." });
  })
  .transform(({ noSponsor, sponsorName, ...rest }) => ({ ...rest, sponsorName: noSponsor ? null : sponsorName! }));

export async function createInvite(input: z.output<typeof inviteInput>) {
  const db = await getDb();
  const rs = await currentRuleSet(DEMO_ORG_ID);
  const days = Number((rs.content as Record<string, unknown>).invite_expiry_days ?? 14);
  const { token, hash } = newToken();
  const [row] = await db
    .insert(invites)
    .values({
      orgId: DEMO_ORG_ID,
      tokenHash: hash,
      ...input,
      contactPhone: input.contactPhone || null,
      expiresAt: new Date(Date.now() + days * 86_400_000),
    })
    .returning();
  await db.insert(auditLog).values({
    orgId: DEMO_ORG_ID,
    actor: input.createdBy,
    action: "invite_created",
    detail: { inviteId: row.id, vendorName: input.vendorName, sponsor: input.sponsorName ?? "none (sourced by procurement)", contactSource: input.contactSource },
  });
  return { invite: row, token };
}

export async function findOpenInvite(token: string) {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(invites)
    .where(and(eq(invites.tokenHash, sha256Hex(token)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())));
  return row;
}

export async function listInvites() {
  const db = await getDb();
  const rows = await db.select().from(invites).where(eq(invites.orgId, DEMO_ORG_ID)).orderBy(desc(invites.createdAt)).limit(100);
  const now = Date.now();
  return rows.map((r) => ({ ...r, expired: !r.usedAt && r.expiresAt.getTime() < now }));
}

// ---------- New-vendor submission ----------

const ENTITY_TYPES = [
  "Private Limited",
  "Public Limited",
  "LLP",
  "Partnership",
  "Proprietorship",
  "Trust",
  "Foreign company",
] as const;

// Shape only. Whether a GSTIN, PAN or IFSC is *valid* is a check with evidence (Stage 4), not a form error.
export const newVendorForm = z
  .object({
    legal_name: z.string().trim().min(2, "Legal name is required"),
    trade_name: z.string().trim().optional().default(""),
    entity_type: z.enum(ENTITY_TYPES, { error: "Choose the entity type" }),
    country: z.string().trim().min(2).default("India"),
    address_line: z.string().trim().min(3, "Address is required"),
    city: z.string().trim().min(2, "City is required"),
    state: z.string().trim().min(2, "State is required"),
    pincode: z.string().trim().min(3, "PIN code is required"),
    pan: z.string().trim().toUpperCase().optional().default(""),
    gstin: z.string().trim().toUpperCase().optional().default(""),
    not_gst_registered: z.boolean().default(false),
    tax_id: z.string().trim().optional().default(""),
    account_holder: z.string().trim().min(2, "Account holder name is required"),
    account_number: z.string().trim().min(6, "Account number is required"),
    account_number_confirm: z.string().trim(),
    ifsc: z.string().trim().toUpperCase().optional().default(""),
    iban: z.string().trim().optional().default(""),
    swift: z.string().trim().optional().default(""),
    contact_name: z.string().trim().min(2, "Contact name is required"),
    contact_email: z.email("Enter a valid email"),
    contact_phone: z.string().trim().min(6, "Phone is required"),
    msme_registered: z.boolean().default(false),
    udyam_number: z.string().trim().optional().default(""),
    note_to_procurement: z.string().trim().max(2000).optional().default(""),
    test_data_confirmed: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    // DECISIONS #3: the account number is typed twice; a mismatch never reaches the pipeline.
    if (v.account_number.replace(/[\s-]/g, "") !== v.account_number_confirm.replace(/[\s-]/g, "")) {
      ctx.addIssue({ code: "custom", path: ["account_number_confirm"], message: "The two account numbers don't match" });
    }
    const india = v.country.toLowerCase() === "india";
    if (india && !v.pan) ctx.addIssue({ code: "custom", path: ["pan"], message: "PAN is required" });
    if (india && !v.not_gst_registered && !v.gstin)
      ctx.addIssue({ code: "custom", path: ["gstin"], message: "GSTIN is required, or tick “Not GST registered”" });
    if (india && !v.ifsc) ctx.addIssue({ code: "custom", path: ["ifsc"], message: "IFSC is required" });
    if (!india && !v.tax_id) ctx.addIssue({ code: "custom", path: ["tax_id"], message: "Tax ID is required" });
  });

export type NewVendorForm = z.infer<typeof newVendorForm>;

export interface UploadedFile {
  slot: string;
  filename: string;
  bytes: Buffer;
}

function checkFiles(form: NewVendorForm, files: UploadedFile[]) {
  const bySlot = new Map<string, UploadedFile>();
  let total = 0;
  for (const f of files) {
    if (!(f.slot in SLOTS)) throw new IntakeError(`Unknown upload slot “${f.slot}”.`);
    if (bySlot.has(f.slot)) throw new IntakeError(`Only one file per slot (${f.slot}).`, f.slot);
    if (f.bytes.length === 0) throw new IntakeError(`${f.filename} is empty.`, f.slot);
    if (f.bytes.length > MAX_FILE_BYTES)
      throw new IntakeError(`${f.filename} is larger than ${MAX_FILE_BYTES / 1_000_000} MB.`, f.slot);
    if (!sniffMime(f.bytes)) throw new IntakeError(`${f.filename} isn't a PDF, JPG or PNG file.`, f.slot);
    total += f.bytes.length;
    bySlot.set(f.slot, f);
  }
  if (total > MAX_TOTAL_BYTES) throw new IntakeError(`All files together must be under ${MAX_TOTAL_BYTES / 1_000_000} MB.`);
  const required: Slot[] = ["pan_card", "bank_proof", form.not_gst_registered ? "gst_declaration" : "gst_certificate"];
  if (form.country.toLowerCase() !== "india") required.splice(0, required.length, "bank_proof");
  for (const s of required) if (!bySlot.has(s)) throw new IntakeError(`${SLOTS[s].label} is required.`, s);
  return [...bySlot.values()];
}

/**
 * One transaction: redeem the invite (single use), store the submission, files, run and first job.
 * The account number is stored encrypted, plus its per-org HMAC for M2 lookups; never in plain text.
 */
export async function createNewVendorSubmission(token: string, form: NewVendorForm, files: UploadedFile[]) {
  const checked = checkFiles(form, files);
  const fixtureId = matchFixture(form as unknown as Record<string, unknown>, checked);
  const db = await getDb();
  const rs = await currentRuleSet(DEMO_ORG_ID);

  const digits = form.account_number.replace(/[\s-]/g, "");
  const rest: Partial<NewVendorForm> = { ...form };
  delete rest.account_number; // the plain account number is never stored (DECISIONS #3)
  delete rest.account_number_confirm;
  const stored = {
    ...rest,
    bank: {
      account_number_enc: encrypt(digits),
      account_last4: digits.slice(-4),
      account_hmac: form.ifsc ? accountHmac(DEMO_ORG_ID, form.ifsc, digits) : null,
    },
  };

  return db.transaction(async (tx) => {
    const [invite] = rowsOf<{ id: string; org_id: string }>(
      await tx.execute(sql`
        UPDATE invites SET used_at = now()
        WHERE token_hash = ${sha256Hex(token)} AND used_at IS NULL AND expires_at > now()
        RETURNING id, org_id`),
    );
    if (!invite) throw new IntakeError("This invitation link has already been used or has expired.");

    const [sub] = await tx
      .insert(submissions)
      .values({
        orgId: invite.org_id,
        type: "new",
        inviteId: invite.id,
        ruleSetId: rs.id,
        isFixture: !!fixtureId, // every file hash in fixtures/manifest.json and every value as committed (DECISIONS #8)
        form: stored,
        status: STATUS.running,
      })
      .returning();
    await tx.update(invites).set({ submissionId: sub.id }).where(eq(invites.id, invite.id));

    for (const f of checked) {
      const sha = sha256Hex(f.bytes);
      await tx.insert(documentBlobs).values({ sha256: sha, bytes: f.bytes }).onConflictDoNothing();
      await tx.insert(documents).values({
        orgId: invite.org_id,
        submissionId: sub.id,
        attempt: 1,
        slot: f.slot,
        filename: f.filename.slice(0, 200),
        sha256: sha,
        mime: sniffMime(f.bytes)!,
        size: f.bytes.length,
      });
    }

    const [run] = await tx
      .insert(runs)
      .values({ orgId: invite.org_id, submissionId: sub.id, attempt: 1, ruleSetId: rs.id, codeSha: CODE_SHA, status: "running" })
      .returning();
    const first = STAGES[0];
    await tx.insert(jobs).values({ orgId: invite.org_id, runId: run.id, stage: first.id, budgetMs: first.budgetMs });
    // The standard receipt, queued before any check runs, identical for everyone (SPEC.md §6, U-IN-7).
    await enqueue(tx, {
      orgId: invite.org_id,
      submissionId: sub.id,
      key: `${sub.id}:receipt:1`,
      to: form.contact_email,
      channel: "vendor",
      ...receipt({ name: form.contact_name, submissionId: sub.id, workingDays: readParams(rs.content).receipt_working_days }),
    });
    await tx.insert(auditLog).values({
      orgId: invite.org_id,
      submissionId: sub.id,
      actor: `vendor:${form.contact_email}`,
      action: "submission_received",
      detail: { inviteId: invite.id, runId: run.id, ruleSetVersion: rs.version, files: checked.map((f) => f.slot), fixture: fixtureId },
    });
    return { submissionId: sub.id, runId: run.id };
  });
}

// ---------- Bank-detail change (existing vendor, no invite: SPEC.md §3 B) ----------

export const bankChangeForm = z
  .object({
    vendor_gstin: z.string().trim().toUpperCase().min(15, "Enter the vendor's 15-character GSTIN"),
    account_holder: z.string().trim().min(2, "Account holder name is required"),
    account_number: z.string().trim().min(6, "Account number is required"),
    account_number_confirm: z.string().trim(),
    ifsc: z.string().trim().toUpperCase().min(11, "IFSC is required"),
    contact_name: z.string().trim().min(2, "Your name is required"),
    contact_email: z.email("Enter a valid email"),
    contact_phone: z.string().trim().optional().default(""),
    note_to_procurement: z.string().trim().max(2000).optional().default(""),
    test_data_confirmed: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.account_number.replace(/[\s-]/g, "") !== v.account_number_confirm.replace(/[\s-]/g, ""))
      ctx.addIssue({ code: "custom", path: ["account_number_confirm"], message: "The two account numbers don't match" });
  });
export type BankChangeForm = z.infer<typeof bankChangeForm>;

/**
 * A bank-change request. The vendor's identity comes from the vendor master, never from the request.
 * At intake, in one transaction: the submission, the standard receipt to the requester, and a notice to
 * the contact on file — often how the real vendor learns about a fraud attempt.
 */
export async function createBankChangeSubmission(form: BankChangeForm, files: UploadedFile[]) {
  const proof = files.filter((f) => f.slot === "bank_proof");
  if (proof.length !== 1 || files.length !== 1) throw new IntakeError("Upload one cancelled cheque or bank letter.", "bank_proof");
  const f = proof[0];
  if (f.bytes.length === 0 || f.bytes.length > MAX_FILE_BYTES) throw new IntakeError(`${f.filename} must be under ${MAX_FILE_BYTES / 1_000_000} MB.`, "bank_proof");
  if (!sniffMime(f.bytes)) throw new IntakeError(`${f.filename} isn't a PDF, JPG or PNG file.`, "bank_proof");
  const fixtureId = matchFixture(form as unknown as Record<string, unknown>, proof);

  const db = await getDb();
  const rs = await currentRuleSet(DEMO_ORG_ID);
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.orgId, DEMO_ORG_ID), eq(vendors.gstin, form.vendor_gstin)));
  if (!vendor) throw new IntakeError("We couldn't match that GSTIN to a vendor we work with. Check it, or contact the person you deal with in procurement.", "vendor_gstin");

  const digits = form.account_number.replace(/[\s-]/g, "");
  const contacts = (vendor.knownContacts as { name: string; email: string; phone?: string }[]) ?? [];
  const stored = {
    // Identity from the master; bank details and requester as typed.
    legal_name: vendor.legalName,
    trade_name: vendor.tradeName ?? "",
    entity_type: vendor.entityType ?? "",
    country: "India",
    address_line: "",
    city: "",
    state: vendor.state ?? "",
    pincode: "",
    pan: vendor.pan ?? "",
    gstin: vendor.gstin ?? "",
    not_gst_registered: false,
    tax_id: "",
    account_holder: form.account_holder,
    ifsc: form.ifsc,
    iban: "",
    swift: "",
    contact_name: form.contact_name,
    contact_email: form.contact_email,
    contact_phone: form.contact_phone,
    msme_registered: false,
    udyam_number: "",
    note_to_procurement: form.note_to_procurement,
    vendor_gstin: form.vendor_gstin,
    test_data_confirmed: true,
    bank: { account_number_enc: encrypt(digits), account_last4: digits.slice(-4), account_hmac: accountHmac(DEMO_ORG_ID, form.ifsc, digits) },
  };

  return db.transaction(async (tx) => {
    const [sub] = await tx
      .insert(submissions)
      .values({ orgId: DEMO_ORG_ID, type: "bank_change", vendorId: vendor.id, ruleSetId: rs.id, isFixture: !!fixtureId, form: stored, status: STATUS.running })
      .returning();
    const sha = sha256Hex(f.bytes);
    await tx.insert(documentBlobs).values({ sha256: sha, bytes: f.bytes }).onConflictDoNothing();
    await tx.insert(documents).values({ orgId: DEMO_ORG_ID, submissionId: sub.id, attempt: 1, slot: "bank_proof", filename: f.filename.slice(0, 200), sha256: sha, mime: sniffMime(f.bytes)!, size: f.bytes.length });
    const [run] = await tx
      .insert(runs)
      .values({ orgId: DEMO_ORG_ID, submissionId: sub.id, attempt: 1, ruleSetId: rs.id, codeSha: CODE_SHA, status: "running" })
      .returning();
    await tx.insert(jobs).values({ orgId: DEMO_ORG_ID, runId: run.id, stage: STAGES[0].id, budgetMs: STAGES[0].budgetMs });
    await enqueue(tx, {
      orgId: DEMO_ORG_ID,
      submissionId: sub.id,
      key: `${sub.id}:receipt:1`,
      to: form.contact_email,
      channel: "vendor",
      ...receipt({ name: form.contact_name, submissionId: sub.id, workingDays: readParams(rs.content).receipt_working_days }),
    });
    for (const c of contacts)
      await enqueue(tx, {
        orgId: DEMO_ORG_ID,
        submissionId: sub.id,
        key: `${sub.id}:bank_change_notice:${c.email}`,
        to: c.email,
        channel: "contact_on_file",
        ...bankChangeNotice({ name: c.name, vendor: vendor.legalName, receivedAt: sub.createdAt }),
      });
    await tx.insert(auditLog).values({
      orgId: DEMO_ORG_ID,
      submissionId: sub.id,
      actor: `requester:${form.contact_email}`,
      action: "bank_change_received",
      detail: { vendorId: vendor.id, runId: run.id, ruleSetVersion: rs.version, fixture: fixtureId, noticeSentTo: contacts.map((c) => c.email) },
    });
    return { submissionId: sub.id, runId: run.id };
  });
}

export async function getRunView(runId: string, afterSeq: number) {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return null;
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, run.submissionId));
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, run.ruleSetId));
  const events = await db
    .select()
    .from(runEvents)
    .where(and(eq(runEvents.runId, runId), gt(runEvents.seq, afterSeq)))
    .orderBy(runEvents.seq);
  const jobRows = await db.select().from(jobs).where(eq(jobs.runId, runId));
  const docRows = await db
    .select({ id: documents.id, slot: documents.slot, filename: documents.filename, mime: documents.mime })
    .from(documents)
    .where(and(eq(documents.submissionId, run.submissionId), eq(documents.attempt, run.attempt)));
  const messages = await db
    .select({ id: outbox.id, to: outbox.to, channel: outbox.channel, templateId: outbox.templateId, subject: outbox.subject, body: outbox.body, status: outbox.status, createdAt: outbox.createdAt, sentAt: outbox.sentAt })
    .from(outbox)
    .where(eq(outbox.submissionId, run.submissionId))
    .orderBy(outbox.createdAt);
  const now = Date.now();
  return {
    now: new Date(now).toISOString(),
    messages,
    run: {
      id: run.id,
      status: run.status,
      attempt: run.attempt,
      decision: run.decision,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      codeSha: run.codeSha,
      ruleSetVersion: rs?.version ?? null,
    },
    submission: {
      id: sub.id,
      vendor: (sub.form as { legal_name?: string }).legal_name ?? "—",
      type: sub.type,
      status: sub.status,
      createdAt: sub.createdAt,
      isFixture: sub.isFixture,
    },
    documents: docRows,
    jobs: jobRows.map((j) => ({
      stage: j.stage,
      documentId: j.documentId,
      status: j.status,
      attempts: j.attempts,
      maxAttempts: j.maxAttempts,
      budgetMs: j.budgetMs,
      // "running" is only true while the lease is valid; an expired lease means stalled (§12, point 5)
      leaseValid: j.status === "running" && !!j.leaseExpiresAt && j.leaseExpiresAt.getTime() > now,
      lastError: j.lastError,
    })),
    events: events.map((e) => ({ seq: e.seq, stage: e.stage, kind: e.kind, jobAttempt: e.jobAttempt, payload: e.payload, ts: e.ts })),
  };
}

export type RunView = NonNullable<Awaited<ReturnType<typeof getRunView>>>;

export async function listSubmissions() {
  const db = await getDb();
  const subs = await db.select().from(submissions).where(eq(submissions.orgId, DEMO_ORG_ID)).orderBy(desc(submissions.createdAt)).limit(200);
  // The latest run per submission: a re-evaluation (a person entered a value) is a newer run for the same attempt.
  const runRows = await db.select({ id: runs.id, submissionId: runs.submissionId, startedAt: runs.startedAt }).from(runs).where(eq(runs.orgId, DEMO_ORG_ID));
  const latest = new Map<string, { id: string; startedAt: Date }>();
  for (const r of runRows) {
    const cur = latest.get(r.submissionId);
    if (!cur || r.startedAt > cur.startedAt) latest.set(r.submissionId, r);
  }
  return subs.map((s) => ({
    id: s.id,
    vendor: (s.form as { legal_name?: string }).legal_name ?? "—",
    type: s.type,
    status: s.status,
    attempts: s.currentAttempt,
    updatedAt: s.updatedAt,
    runId: latest.get(s.id)?.id ?? null,
  }));
}
