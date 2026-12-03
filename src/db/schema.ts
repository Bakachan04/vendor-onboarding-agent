// Data model — SPEC.md §10. Every table carries org_id (multi-tenant ready, §12).
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

const id = () => uuid("id").primaryKey().defaultRandom();
const orgId = () => text("org_id").notNull();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const orgs = pgTable("orgs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const vendors = pgTable("vendors", {
  id: id(),
  orgId: orgId(),
  legalName: text("legal_name").notNull(),
  tradeName: text("trade_name"),
  entityType: text("entity_type"),
  gstin: text("gstin"),
  pan: text("pan"),
  state: text("state"),
  domain: text("domain"),
  knownContacts: jsonb("known_contacts").notNull().default([]),
  // account number encrypted; account_hmac under the per-org derived key; bank_verification; payment_release
  bank: jsonb("bank"),
  sponsorName: text("sponsor_name"),
  status: text("status").notNull().default("active"),
  // The approved submission that created this row (null for the seeded master); retention deletes it with them.
  submissionId: uuid("submission_id"),
  createdAt: createdAt(),
});

export const invites = pgTable(
  "invites",
  {
    id: id(),
    orgId: orgId(),
    tokenHash: text("token_hash").notNull(),
    // Null when procurement sourced the vendor with no individual sponsor (the approval then needs a person's sign-off).
    sponsorName: text("sponsor_name"),
    sponsorReason: text("sponsor_reason").notNull(),
    createdBy: text("created_by").notNull(),
    vendorName: text("vendor_name").notNull(),
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone"),
    contactSource: text("contact_source", { enum: ["quote", "email_thread", "meeting", "other"] }).notNull(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    submissionId: uuid("submission_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invites_token_hash_uq").on(t.tokenHash)],
);

export const ruleSets = pgTable(
  "rule_sets",
  {
    id: id(),
    orgId: orgId(),
    version: integer("version").notNull(),
    parentId: uuid("parent_id"),
    content: jsonb("content").notNull(),
    reason: text("reason").notNull(),
    diff: jsonb("diff"),
    loosens: boolean("loosens").notNull().default(false),
    author: text("author").notNull(),
    createdAt: createdAt(),
    approvedBy: text("approved_by"),
    approvedAt: ts("approved_at"),
    effectiveAt: ts("effective_at"),
  },
  (t) => [
    uniqueIndex("rule_sets_org_version_uq").on(t.orgId, t.version),
    check("rule_sets_author_ne_approver", sql`${t.approvedBy} IS NULL OR ${t.approvedBy} <> ${t.author}`),
  ],
);

export const submissions = pgTable("submissions", {
  id: id(),
  orgId: orgId(),
  type: text("type", { enum: ["new", "bank_change"] }).notNull(),
  inviteId: uuid("invite_id"),
  ruleSetId: uuid("rule_set_id").notNull(),
  isFixture: boolean("is_fixture").notNull().default(false),
  vendorId: uuid("vendor_id"),
  form: jsonb("form").notNull(),
  status: text("status").notNull(),
  currentAttempt: integer("current_attempt").notNull().default(1),
  resubmitToken: text("resubmit_token"), // SHA-256 of the one-time resubmit link's token; never the token itself
  resubmitExpiresAt: ts("resubmit_expires_at"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const documents = pgTable("documents", {
  id: id(),
  orgId: orgId(),
  submissionId: uuid("submission_id").notNull(),
  attempt: integer("attempt").notNull(),
  slot: text("slot").notNull(),
  filename: text("filename").notNull(),
  sha256: text("sha256").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  classifiedType: text("classified_type"),
  extraction: jsonb("extraction"),
  createdAt: createdAt(),
});

// Demo-only file storage, deduplicated by hash (production: object storage, §12).
export const documentBlobs = pgTable("document_blobs", {
  sha256: text("sha256").primaryKey(),
  bytes: bytea("bytes").notNull(),
  createdAt: createdAt(),
});

export const runs = pgTable("runs", {
  id: id(),
  orgId: orgId(),
  submissionId: uuid("submission_id").notNull(),
  attempt: integer("attempt").notNull(),
  ruleSetId: uuid("rule_set_id").notNull(),
  codeSha: text("code_sha").notNull(),
  status: text("status", { enum: ["running", "done", "failed"] }).notNull(),
  startedAt: createdAt(),
  finishedAt: ts("finished_at"),
  decision: jsonb("decision"),
  metrics: jsonb("metrics").notNull().default({}),
});

export const runEvents = pgTable(
  "run_events",
  {
    // bigserial gives the live view a monotonic cursor (?after=seq)
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    orgId: orgId(),
    runId: uuid("run_id").notNull(),
    stage: text("stage").notNull(),
    jobAttempt: integer("job_attempt").notNull(),
    kind: text("kind", { enum: ["stage_start", "check", "stage_end", "stalled", "decision", "email"] }).notNull(),
    payload: jsonb("payload").notNull().default({}),
    ts: createdAt(),
  },
  (t) => [index("run_events_run_seq_idx").on(t.runId, t.seq)],
);

export const checkResults = pgTable(
  "check_results",
  {
    id: id(),
    orgId: orgId(),
    runId: uuid("run_id").notNull(),
    stage: text("stage").notNull(),
    checkId: text("check_id").notNull(),
    ruleId: text("rule_id"),
    ruleSetId: uuid("rule_set_id").notNull(),
    codeSha: text("code_sha").notNull(),
    status: text("status").notNull(),
    class: text("class"),
    explanation: text("explanation").notNull(),
    evidence: jsonb("evidence").notNull().default({}),
    carriedOver: boolean("carried_over").notNull().default(false),
  },
  // re-running a stage is an upsert (§12 execution model, point 4)
  (t) => [uniqueIndex("check_results_run_stage_check_uq").on(t.runId, t.stage, t.checkId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    orgId: orgId(),
    runId: uuid("run_id").notNull(),
    stage: text("stage").notNull(),
    documentId: uuid("document_id"),
    status: text("status", { enum: ["queued", "running", "done", "failed"] }).notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    budgetMs: integer("budget_ms").notNull(),
    leaseExpiresAt: ts("lease_expires_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    index("jobs_claim_idx").on(t.status, t.leaseExpiresAt),
    uniqueIndex("jobs_run_stage_doc_uq").on(t.runId, t.stage, sql`coalesce(${t.documentId}, '00000000-0000-0000-0000-000000000000'::uuid)`),
  ],
);

export const outbox = pgTable(
  "outbox",
  {
    id: id(),
    orgId: orgId(),
    submissionId: uuid("submission_id"),
    runId: uuid("run_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    messageId: text("message_id").notNull(),
    to: text("to").notNull(),
    channel: text("channel", { enum: ["vendor", "contact_on_file", "internal"] }).notNull(),
    templateId: text("template_id").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: ["pending", "sending", "sent", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    leaseExpiresAt: ts("lease_expires_at"),
    sentAt: ts("sent_at"),
    providerId: text("provider_id"),
    lastError: text("last_error"),
    // Backoff between attempts, and where it actually went (the demo redirects every message to one inbox).
    nextAttemptAt: ts("next_attempt_at"),
    deliveredTo: text("delivered_to"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("outbox_idempotency_uq").on(t.idempotencyKey)],
);

export const tasks = pgTable("tasks", {
  id: id(),
  orgId: orgId(),
  submissionId: uuid("submission_id"),
  kind: text("kind", {
    enum: [
      "data_entry",
      "confirm_value",
      "security_review",
      "bank_verification",
      "automation_failed",
      "email_failed",
      "signoff",
      "layout_review",
      "audit",
    ],
  }).notNull(),
  payload: jsonb("payload").notNull().default({}),
  assignee: text("assignee"),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  resolvedBy: text("resolved_by"),
  resolvedAt: ts("resolved_at"),
  resolutionReason: text("resolution_reason"),
  auditDraw: text("audit_draw", { enum: ["uniform", "risk_weighted"] }),
  signoffOutcome: text("signoff_outcome"),
  sourceCheckIds: text("source_check_ids").array().notNull().default(sql`'{}'::text[]`),
  verificationSource: text("verification_source"),
  verificationDetail: text("verification_detail"),
  createdAt: createdAt(),
});

export const docTypeHolds = pgTable("doc_type_holds", {
  id: id(),
  orgId: text("org_id"), // null = every org (pooled alert, DECISIONS #10)
  docType: text("doc_type").notNull(),
  source: text("source", { enum: ["person", "pooled_layout_alert"] }).notNull(),
  reason: text("reason").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  clearedBy: text("cleared_by"),
  clearedAt: ts("cleared_at"),
});

// Append-only. Deletion replaces a submission's rows with one stub (§10).
export const auditLog = pgTable(
  "audit_log",
  {
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    orgId: orgId(),
    submissionId: uuid("submission_id"),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    detail: jsonb("detail").notNull().default({}),
    ts: createdAt(),
  },
  (t) => [index("audit_log_submission_idx").on(t.submissionId)],
);

export const extractionCache = pgTable(
  "extraction_cache",
  {
    sha256: text("sha256").notNull(),
    docType: text("doc_type").notNull(),
    result: jsonb("result").notNull(),
    method: text("method").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.sha256, t.docType] })],
);

export const ifscDirectory = pgTable("ifsc_directory", {
  ifsc: text("ifsc").primaryKey(),
  bank: text("bank").notNull(),
  branch: text("branch").notNull(),
  city: text("city"),
  state: text("state"),
});

// Small key/value facts about the deployment, e.g. which IFSC dataset release is loaded.
export const appMeta = pgTable("app_meta", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
