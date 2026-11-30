// Stage 6 — vendor master & risk M1–M7 (SPEC.md §4). Uses the corrected record (Stage 5).
import { domainTokens, emailDomain, levenshtein, registrableDomain } from "@/lib/validators/text";
import { mask, type CheckContext, type CheckResult, type TypedForm } from "./types";

const skip = (checkId: string, title: string, why: string): CheckResult => ({ checkId, status: "skipped", title, explanation: why });

export function M1(ctx: CheckContext, rec: TypedForm): CheckResult {
  const t = "Not already in the vendor master";
  if (ctx.submissionType !== "new") return skip("M1", t, "Applies to new-vendor submissions.");
  const hits = ctx.master.filter((v) => (rec.gstin && v.gstin === rec.gstin) || (rec.pan && v.pan === rec.pan));
  if (!hits.length) return { checkId: "M1", status: "pass", title: t, explanation: `No vendor in the master (${ctx.master.length}) has GSTIN ${rec.gstin || "—"} or PAN ${rec.pan || "—"}.` };
  return {
    checkId: "M1",
    status: "fail",
    class: "RISK",
    title: t,
    explanation: `Possible duplicate: ${hits.map((h) => h.legalName).join(", ")} already has ${hits[0].gstin === rec.gstin ? `GSTIN ${rec.gstin}` : `PAN ${rec.pan}`}. A real change should come as an update to that vendor.`,
    evidence: { matches: hits.map((h) => ({ vendor: h.legalName, gstin: h.gstin, pan: h.pan })) },
  };
}

/** M2: any account in the submission (typed or read from a proof) already belongs to a different vendor. */
export function M2(ctx: CheckContext): CheckResult {
  const t = "Bank account isn't another vendor's";
  // A bank change may name the vendor's own current account; only a *different* vendor's account counts.
  const others = ctx.master.filter((v) => v.id !== ctx.vendor?.id);
  const hits = ctx.accountHmacs.flatMap((a) => others.filter((v) => v.accountHmac === a.hmac).map((v) => ({ source: a.source, vendor: v.legalName, last4: a.last4 })));
  const ev = { compared: ctx.accountHmacs.map((a) => `${a.source}: ${a.ifsc} ${mask("0000" + a.last4)}`), how: "HMAC-SHA256 under this company's own key; no account number is decrypted for the lookup" };
  if (!hits.length) return { checkId: "M2", status: "pass", title: t, explanation: `None of the ${ctx.accountHmacs.length} account(s) in this submission belong to a vendor in the master.`, evidence: ev };
  return {
    checkId: "M2",
    status: "fail",
    class: "RISK",
    title: t,
    explanation: `The account ending ${hits[0].last4} (${hits[0].source}) already belongs to ${hits[0].vendor}. Two vendors paid into one account is a classic diversion pattern.`,
    evidence: { ...ev, matches: hits },
  };
}

/** M3: the submitter's domain looks like — but isn't — a known vendor's domain. */
export function M3(ctx: CheckContext): CheckResult {
  const t = "Submitter domain isn't a lookalike";
  const dom = registrableDomain(ctx.form.contact_email);
  if (ctx.params.free_mail_domains.includes(emailDomain(ctx.form.contact_email)))
    return { checkId: "M3", status: "pass", title: t, explanation: `${dom} is a free-mail provider; lookalike comparison doesn't apply (M7 compares it to the invited contact).` };
  const myTokens = domainTokens(dom).join("");
  const hits: { vendor: string; domain: string; why: string }[] = [];
  for (const v of ctx.master) {
    if (!v.domain) continue;
    const theirs = registrableDomain(v.domain);
    if (theirs === dom) continue;
    const tokens = domainTokens(theirs).join("");
    const d = levenshtein(dom, theirs);
    if (d <= ctx.params.lookalike_distance) hits.push({ vendor: v.legalName, domain: theirs, why: `edit distance ${d}` });
    else if (tokens && (myTokens === tokens || myTokens.replace(/(in|com|co|india)$/, "") === tokens)) hits.push({ vendor: v.legalName, domain: theirs, why: "same name, different hyphen/TLD" });
  }
  if (!hits.length) return { checkId: "M3", status: "pass", title: t, explanation: `${dom} isn't within ${ctx.params.lookalike_distance} edits of any vendor-master domain.`, evidence: { domain: dom } };
  return {
    checkId: "M3",
    status: "fail",
    class: "RISK",
    title: t,
    explanation: `${dom} looks like ${hits.map((h) => `${h.domain} (${h.vendor}; ${h.why})`).join(", ")} but isn't it.`,
    evidence: { domain: dom, matches: hits },
  };
}

/** M4: a bank change must come from a contact we already have on file for that vendor. */
export function M4(ctx: CheckContext): CheckResult {
  const t = "Bank-change requester is a known contact";
  if (ctx.submissionType !== "bank_change") return skip("M4", t, "Applies to bank-change requests only.");
  if (!ctx.vendor) return skip("M4", t, "No vendor on file for this request.");
  const from = ctx.form.contact_email.trim().toLowerCase();
  const known = ctx.vendor.contacts.map((c) => c.email.trim().toLowerCase());
  const ok = known.includes(from);
  return {
    checkId: "M4",
    status: ok ? "pass" : "fail",
    class: ok ? null : "RISK",
    title: t,
    explanation: ok
      ? `${from} is a known contact for ${ctx.vendor.legalName}.`
      : `${from} isn't a known contact for ${ctx.vendor.legalName} (on file: ${known.join(", ") || "none"}). Changing where we pay a vendor on an unknown sender's word is the classic diversion fraud.`,
    evidence: { requester: from, knownContacts: known },
  };
}

export function M5(ctx: CheckContext): CheckResult {
  const t = "Pressure language in the note";
  const note = ctx.form.note_to_procurement ?? "";
  if (!note.trim()) return { checkId: "M5", status: "pass", title: t, explanation: "No note." };
  const lower = note.toLowerCase();
  const hits = ctx.params.pressure_phrases.filter((p) => lower.includes(p.toLowerCase()));
  return {
    checkId: "M5",
    status: hits.length ? "warn" : "pass",
    title: t,
    explanation: hits.length ? `Matched: ${hits.map((h) => `“${h}”`).join(", ")}. Adds weight; never decides alone.` : "No pressure phrases.",
    evidence: { note, matched: hits },
  };
}

export function M6(ctx: CheckContext): CheckResult {
  const t = "MSME payment terms";
  if (!ctx.form.msme_registered) return skip("M6", t, "Not MSME registered.");
  return {
    checkId: "M6",
    status: "info",
    title: t,
    explanation: "MSME (Udyam) registered: if micro or small, payments must be made within 45 days (MSMED Act; Income Tax s.43B(h)). Flag for procurement.",
    evidence: { udyam: ctx.form.udyam_number || null },
  };
}

/** M7: the submitter vs the invited contact (DECISIONS #4). */
export function M7(ctx: CheckContext): CheckResult {
  const t = "Submitter is the invited contact";
  if (ctx.submissionType !== "new" || !ctx.invite) return skip("M7", t, "No invite on this submission.");
  const sub = ctx.form.contact_email.trim().toLowerCase();
  const inv = ctx.invite.contactEmail.trim().toLowerCase();
  const ev = { invited: inv, submitter: sub };
  if (sub === inv) return { checkId: "M7", status: "pass", title: t, explanation: `Submitted from the invited address (${inv}).`, evidence: ev };
  const invFree = ctx.params.free_mail_domains.includes(emailDomain(inv));
  if (invFree)
    return {
      checkId: "M7",
      status: "fail",
      class: "RISK",
      title: t,
      explanation: `The invite went to a free-mail address (${inv}); anyone can open another one, so only an exact match counts. Submitted from ${sub}.`,
      evidence: ev,
    };
  if (registrableDomain(sub) !== registrableDomain(inv))
    return { checkId: "M7", status: "fail", class: "RISK", title: t, explanation: `Invited ${inv}, but submitted from a different domain (${registrableDomain(sub)}).`, evidence: ev };
  return {
    checkId: "M7",
    status: "warn",
    title: t,
    explanation: `Same company domain, different mailbox (${inv} → ${sub}) — usually an invite forwarded to a colleague. Shown to the reviewer.`,
    evidence: ev,
  };
}
