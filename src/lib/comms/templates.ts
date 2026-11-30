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
