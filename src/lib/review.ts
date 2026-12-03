// Human in the loop (SPEC.md §5 end, §9 submission detail): a procurement user can Approve / Reject /
// Request info with a mandatory note, confirm a held rejection with one click, and close security and
// bank-verification tasks — only with an independent verification source (DECISIONS #4, U-IN-8).
// Every action is in the audit log with the person's name; vendor messages go through the outbox.
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { auditLog, runs, submissions, tasks } from "@/db/schema";
import { enqueue } from "@/lib/comms/outbox";
import { approval, PROCUREMENT_CONTACT, procurementApproved, reference, rejection } from "@/lib/comms/templates";
import { STATUS } from "@/lib/status";
import { addApprovedVendor } from "@/lib/lifecycle";
import { DEFAULT_PARAMS } from "@/lib/rules/params";
import type { TypedForm } from "@/lib/checks/types";
import { decrypt } from "@/lib/crypto";

export class ReviewError extends Error {}

export const VERIFICATION_SOURCES = ["contact_on_file", "invited_contact_via_sponsor", "company_website", "mca_registry", "other"] as const;
export type VerificationSource = (typeof VERIFICATION_SOURCES)[number];
export const VERIFICATION_LABEL: Record<VerificationSource, string> = {
  contact_on_file: "Contact on file (existing vendor)",
  invited_contact_via_sponsor: "Invited contact, reached through the sponsor",
  company_website: "Company website (URL)",
  mca_registry: "MCA registry",
  other: "Other (explain)",
};

export type ReviewAction = "approve" | "reject" | "request_info" | "confirm_rejection";

/** Which actions a submission's status allows. */
export function actionsFor(status: string): ReviewAction[] {
  if (status === STATUS.rejected) return ["confirm_rejection"];
  if ([STATUS.pendingSecurity, STATUS.pendingVendor, STATUS.pendingInternal, STATUS.awaitingSignoff].includes(status as never)) return ["approve", "reject", "request_info"];
  return [];
}

function validateVerification(source: string | undefined, detail: string | undefined) {
  if (!source || !(VERIFICATION_SOURCES as readonly string[]).includes(source))
    throw new ReviewError("Choose how you verified this — an independent source, never a phone number or email from the submission.");
  if ((source === "company_website" || source === "other") && !(detail ?? "").trim())
    throw new ReviewError(source === "company_website" ? "Add the website URL you used." : "Say what source you used.");
}

export async function reviewSubmission(args: {
  submissionId: string;
  actor: string;
  action: ReviewAction;
  note: string;
  verificationSource?: string;
  verificationDetail?: string;
}) {
  const db = await getDb();
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, args.submissionId));
  if (!sub) throw new ReviewError("Submission not found.");
  if (!actionsFor(sub.status).includes(args.action)) throw new ReviewError(`“${args.action.replaceAll("_", " ")}” isn't available while the status is ${sub.status}.`);
  const note = args.note.trim();
  if (args.action !== "confirm_rejection" && note.length < 5) throw new ReviewError("Add a note (a few words on why) — it goes in the audit trail.");
  const [run] = await db.select().from(runs).where(eq(runs.submissionId, sub.id)).orderBy(desc(runs.startedAt)).limit(1);
  const openTasks = await db.select().from(tasks).where(and(eq(tasks.submissionId, sub.id), eq(tasks.status, "open")));
  // Approving a submission that's held for security closes its security review: that needs a verification source.
  const security = openTasks.filter((t) => t.kind === "security_review");
  if (args.action === "approve" && security.length) validateVerification(args.verificationSource, args.verificationDetail);

  const form = sub.form as { contact_email: string; contact_name: string; legal_name: string; trade_name?: string; entity_type?: string };
  const vendor = form.entity_type === "Proprietorship" && form.trade_name ? form.trade_name : form.legal_name;
  const key = (t: string) => `${sub.id}:${t}:review:${Date.now()}`;
  const decision = (run?.decision ?? {}) as { corrections?: { field: string; from: string; to: string }[] };

  await db.transaction(async (tx) => {
    const now = new Date();
    if (args.action === "confirm_rejection") {
      await enqueue(tx, { orgId: sub.orgId, submissionId: sub.id, runId: run?.id, key: `${sub.id}:rejection:${run?.id}`, to: form.contact_email, channel: "vendor", ...rejection({ name: form.contact_name, vendor, submissionId: sub.id }) });
      const signoff = openTasks.filter((t) => t.kind === "signoff");
      if (signoff.length)
        await tx.update(tasks).set({ status: "resolved", resolvedBy: args.actor, resolvedAt: now, resolutionReason: "agree", signoffOutcome: "rejected" }).where(inArray(tasks.id, signoff.map((t) => t.id)));
    } else {
      const status = args.action === "approve" ? STATUS.approved : args.action === "reject" ? STATUS.rejected : STATUS.pendingVendor;
      await tx.update(submissions).set({ status, updatedAt: now }).where(eq(submissions.id, sub.id));
      if (args.action === "approve") {
        if (sub.type === "new")
          await enqueue(tx, { orgId: sub.orgId, submissionId: sub.id, key: key("approval"), to: form.contact_email, channel: "vendor", ...approval({ name: form.contact_name, vendor, submissionId: sub.id, corrections: decision.corrections ?? [] }) });
        await enqueue(tx, { orgId: sub.orgId, submissionId: sub.id, key: key("procurement_approved"), to: PROCUREMENT_CONTACT, channel: "internal", ...procurementApproved({ vendor, submissionId: sub.id, notes: [`Approved by ${args.actor}: ${note}`], autoApproved: false }) });
        // The decision already opened one when it ended "awaiting sign-off"; don't open a second.
        if (!openTasks.some((t) => t.kind === "bank_verification"))
          await tx.insert(tasks).values({ orgId: sub.orgId, submissionId: sub.id, kind: "bank_verification", payload: { title: "Verify bank details before the first payment", firstLine: "Do not use any phone number or email from this submission." }, sourceCheckIds: ["X8"] });
        if (sub.type === "new") {
          const stored = sub.form as unknown as TypedForm & { bank: { account_number_enc: string; account_last4: string } };
          await addApprovedVendor(tx, {
            orgId: sub.orgId,
            submissionId: sub.id,
            record: { ...stored, account_number: decrypt(stored.bank.account_number_enc) },
            storedBank: stored.bank,
            sponsorName: null,
            freeMail: DEFAULT_PARAMS.free_mail_domains,
          });
        }
      }
      if (args.action === "reject")
        await enqueue(tx, { orgId: sub.orgId, submissionId: sub.id, key: key("rejection"), to: form.contact_email, channel: "vendor", ...rejection({ name: form.contact_name, vendor, submissionId: sub.id }) });
      if (args.action === "request_info")
        await enqueue(tx, {
          orgId: sub.orgId,
          submissionId: sub.id,
          key: key("request_info"),
          to: form.contact_email,
          channel: "vendor",
          templateId: "request_info",
          subject: `A question about your submission (ref ${reference(sub.id)})`,
          body: `Hello ${form.contact_name},\n\n${note}\n\nPlease reply to the person you work with in our procurement team.\n\nProcurement team`,
        });
      // A person's decision closes the open review tasks it answers.
      const close = openTasks.filter((t) => ["security_review", "signoff", "data_entry", "confirm_value"].includes(t.kind));
      for (const t of close)
        await tx
          .update(tasks)
          .set({
            status: "resolved",
            resolvedBy: args.actor,
            resolvedAt: now,
            // Signing off a clean run is agreement, not a false alarm (it would skew the per-check false-alarm rate).
            resolutionReason: t.kind === "signoff" && args.action === "approve" ? "agree" : args.action === "approve" ? "false_alarm_rule_too_strict" : "real_problem",
            signoffOutcome: t.kind === "signoff" ? status : null,
            verificationSource: t.kind === "security_review" ? (args.verificationSource ?? null) : null,
            verificationDetail: t.kind === "security_review" ? (args.verificationDetail ?? null) : null,
          })
          .where(eq(tasks.id, t.id));
    }
    await tx.insert(auditLog).values({
      orgId: sub.orgId,
      submissionId: sub.id,
      actor: args.actor,
      action: `reviewer_${args.action}`,
      detail: { note: note || null, fromStatus: sub.status, verificationSource: args.verificationSource ?? null, verificationDetail: args.verificationDetail ?? null },
    });
  });
}

/** Close a security-review or bank-verification task: refused without an independent verification source (U-IN-8). */
export async function closeVerificationTask(args: { taskId: string; actor: string; source?: string; detail?: string; outcome: "verified" | "not_verified" }) {
  const db = await getDb();
  const [t] = await db.select().from(tasks).where(eq(tasks.id, args.taskId));
  if (!t || t.status !== "open" || !["security_review", "bank_verification"].includes(t.kind)) throw new ReviewError("This task can't be closed here.");
  if (args.outcome === "verified") validateVerification(args.source, args.detail);
  await db.transaction(async (tx) => {
    await tx
      .update(tasks)
      .set({
        status: "resolved",
        resolvedBy: args.actor,
        resolvedAt: new Date(),
        resolutionReason: args.outcome === "verified" ? "agree" : "real_problem",
        verificationSource: args.source ?? null,
        verificationDetail: args.detail ?? null,
      })
      .where(eq(tasks.id, t.id));
    await tx.insert(auditLog).values({
      orgId: t.orgId,
      submissionId: t.submissionId,
      actor: args.actor,
      action: `${t.kind}_${args.outcome}`,
      detail: { taskId: t.id, verificationSource: args.source ?? null, verificationDetail: args.detail ?? null },
    });
  });
}
