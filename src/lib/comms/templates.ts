// Message templates (SPEC.md §6). No AI call: wording is fixed, reviewable once, and can never leak an
// internal risk signal by accident. The receipt is identical for every submission apart from the name and
// reference, and is queued at intake, before any check runs — so it reveals nothing about the outcome.

export const PROCUREMENT_CONTACT = process.env.PROCUREMENT_EMAIL ?? "procurement@demo-co.example";
const SIGN = "Procurement team, Demo Co.";

export const reference = (submissionId: string) => submissionId.slice(0, 8).toUpperCase();

export function receipt(p: { name: string; submissionId: string; workingDays: number }) {
  return {
    templateId: "receipt",
    subject: `We've received your submission (ref ${reference(p.submissionId)})`,
    body: `Hello ${p.name},\n\nThank you. We've received your submission, reference ${reference(p.submissionId)}. We check every submission the same way and will be in touch within ${p.workingDays} working days.\n\n${SIGN}`,
  };
}

/** To the contact on file, at intake, for every bank-change request (SPEC.md §3 B). */
export function bankChangeNotice(p: { name: string; vendor: string; receivedAt: Date }) {
  const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(p.receivedAt);
  return {
    templateId: "bank_change_notice",
    subject: `A request to change ${p.vendor}'s bank details was received`,
    body: `Hello ${p.name},\n\nA request to change the bank details we hold for ${p.vendor} was received on ${when}. If you didn't make it, please contact ${PROCUREMENT_CONTACT} straight away — don't reply to any other message about this change.\n\nYour current bank details haven't been changed.\n\n${SIGN}`,
  };
}

/** Internal only: what was flagged and how to verify it, using an independent contact source (DECISIONS #4). */
export function securityAlert(p: {
  vendor: string;
  submissionId: string;
  type: "new" | "bank_change";
  signals: string[];
  callWho: string;
  requester: string;
}) {
  return {
    templateId: "security_alert",
    subject: `Security review: ${p.vendor} (${p.type === "bank_change" ? "bank-detail change" : "new vendor"}, ref ${reference(p.submissionId)})`,
    body: [
      "Do not use any phone number or email from this submission.",
      "",
      `Signals:`,
      ...p.signals.map((s) => `- ${s}`),
      "",
      `Verify: ${p.callWho}`,
      `Do not reply to ${p.requester} or use any number from this request.`,
      p.type === "bank_change" ? "Current bank details are unchanged." : "Nothing has been sent to the requester beyond the standard receipt.",
    ].join("\n"),
  };
}

/** The link base for emails written in the background (no request to read a host from). */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

/** Pending — awaiting vendor: one email listing every item, in plain language, with the one-time resubmit link. */
export function vendorAsks(p: { name: string; vendor: string; submissionId: string; asks: string[]; link: string; expiresDays: number }) {
  return {
    templateId: "vendor_asks",
    subject: `We need ${p.asks.length === 1 ? "one thing" : `${p.asks.length} things`} to finish setting up ${p.vendor} (ref ${reference(p.submissionId)})`,
    body: [
      `Hello ${p.name},`,
      "",
      `Thanks for your submission. Before we can set up ${p.vendor} as a supplier, we need the following:`,
      "",
      ...p.asks.map((a, i) => `${i + 1}. ${a}`),
      "",
      `Send these through this link — it shows only what's needed, and it works once, for ${p.expiresDays} days:`,
      p.link,
      "",
      "Everything else you sent has been kept; you won't need to send it again.",
      "",
      SIGN,
    ].join("\n"),
  };
}

/** Approved: to the vendor, with any correction we made from their own documents (F5b). */
export function approval(p: { name: string; vendor: string; submissionId: string; corrections: { field: string; from: string; to: string }[] }) {
  const label: Record<string, string> = { gstin: "GSTIN", pan: "PAN", legal_name: "legal name", trade_name: "trade name", entity_type: "entity type" };
  const vendorFacing = p.corrections.filter((c) => label[c.field]);
  return {
    templateId: "approval",
    subject: `${p.vendor} is set up as a supplier (ref ${reference(p.submissionId)})`,
    body: [
      `Hello ${p.name},`,
      "",
      `${p.vendor} is now set up as a supplier with Demo Co. Your supplier reference is ${reference(p.submissionId)}.`,
      ...(vendorFacing.length
        ? ["", "We used your documents where they differed from the form:", ...vendorFacing.map((c) => `- You entered ${label[c.field]} ${c.from}; your documents show ${c.to}, so we've used that.`)]
        : []),
      "",
      "Before the first payment we'll confirm your bank details with you by phone, using the contact details we already have.",
      "",
      SIGN,
    ].join("\n"),
  };
}

/** Internal: an approval, with the notes a reviewer should see and the bank-verification reminder (§6). */
export function procurementApproved(p: { vendor: string; submissionId: string; notes: string[]; autoApproved: boolean }) {
  return {
    templateId: "procurement_approved",
    subject: `Approved: ${p.vendor} (ref ${reference(p.submissionId)})`,
    body: [
      `${p.vendor} was approved${p.autoApproved ? " automatically (demo org: auto-approval on, not earned via shadow mode)" : ""}.`,
      "",
      "Bank details not bank-verified — verify by a call-back before the first payment. Do not use any phone number or email from the submission.",
      ...(p.notes.length ? ["", "Notes:", ...p.notes.map((n) => `- ${n}`)] : []),
    ].join("\n"),
  };
}

/** Rejected: only after a person confirms it. The reason category only — internal detail stays internal (§6). */
export function rejection(p: { name: string; vendor: string; submissionId: string }) {
  return {
    templateId: "rejection",
    subject: `Your supplier application for ${p.vendor} (ref ${reference(p.submissionId)})`,
    body: [
      `Hello ${p.name},`,
      "",
      `Thank you for applying to become a supplier to Demo Co. We're not able to set up ${p.vendor} on the basis of the documents provided: they don't consistently identify one business.`,
      "",
      "A valid application needs a GST registration certificate, PAN card and bank proof that all belong to the business applying. If you believe this is a mistake, please contact the person who invited you.",
      "",
      SIGN,
    ].join("\n"),
  };
}
