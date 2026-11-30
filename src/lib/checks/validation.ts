// Stage 4 — field validation V1–V11 (SPEC.md §4). Deterministic, on the typed values (the document values
// were already validated when extracted: an ID that fails its validator is a misread, not a value).
import { describeIfsc } from "@/lib/ifsc";
import { ibanValid, ifscFormatOk, taxIdValid } from "@/lib/validators/banking";
import { GST_STATE_CODES, gstinChecksumOk, gstinFormatOk, gstinState, gstinStateOk } from "@/lib/validators/gstin";
import { ENTITY_PAN_TYPE, PAN_HOLDER_TYPES, panFormatOk, panNameLetter } from "@/lib/validators/pan";
import { compareNames, emailDomain } from "@/lib/validators/text";
import { docFor, fieldOf, isIndia, type CheckContext, type CheckResult } from "./types";

const skip = (checkId: string, title: string, why: string): CheckResult => ({ checkId, status: "skipped", title, explanation: why });

const gstApplies = (ctx: CheckContext) => ctx.submissionType === "new" && isIndia(ctx) && !ctx.form.not_gst_registered && !!ctx.form.gstin;
const FROM_MASTER = "Bank change: the vendor's identity comes from the vendor master, not from this request.";

export function V1(ctx: CheckContext): CheckResult {
  const t = "GSTIN format";
  if (!gstApplies(ctx)) return skip("V1", t, "No GSTIN to check (not GST registered, or not an Indian vendor).");
  const ok = gstinFormatOk(ctx.form.gstin);
  return {
    checkId: "V1",
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: `Rule: 2-digit state code, 10-character PAN, entity number, “Z”, check character. ${ok ? "Well-formed." : `“${ctx.form.gstin}” isn't.`}`,
    evidence: { typed: ctx.form.gstin },
    ask: ok ? undefined : `The GSTIN you entered (${ctx.form.gstin}) isn't in the right format. A GSTIN has 15 characters, like 29ABCDE1234F1Z5. Please check it.`,
  };
}

export function V2(ctx: CheckContext): CheckResult {
  const t = "GSTIN checksum";
  if (!gstApplies(ctx) || !gstinFormatOk(ctx.form.gstin)) return skip("V2", t, "Skipped: no well-formed GSTIN (V1).");
  const ok = gstinChecksumOk(ctx.form.gstin);
  return {
    checkId: "V2",
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: ok
      ? "Rule: the 15th character is a checksum of the first 14. It matches. (A valid checksum proves the string is well-formed, not that the registration exists — Assumption 8.)"
      : "Rule: the 15th character is a checksum of the first 14. It doesn't match, which almost always means a typo; checks that compare this GSTIN are skipped, not failed.",
    evidence: { typed: ctx.form.gstin },
    ask: ok ? undefined : `The GSTIN you entered (${ctx.form.gstin}) fails its built-in check digit, so it's probably mistyped. Please re-check it against your GST certificate.`,
  };
}

export function V3(ctx: CheckContext): CheckResult {
  const t = "GSTIN state code";
  if (!gstApplies(ctx) || !gstinFormatOk(ctx.form.gstin)) return skip("V3", t, "Skipped: no well-formed GSTIN (V1).");
  const ok = gstinStateOk(ctx.form.gstin);
  return {
    checkId: "V3",
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: ok ? `State code ${ctx.form.gstin.slice(0, 2)} = ${gstinState(ctx.form.gstin)}.` : `State code ${ctx.form.gstin.slice(0, 2)} isn't a GST state code.`,
    evidence: { code: ctx.form.gstin.slice(0, 2), state: GST_STATE_CODES[ctx.form.gstin.slice(0, 2)] ?? null },
    ask: ok ? undefined : `The first two digits of your GSTIN (${ctx.form.gstin.slice(0, 2)}) aren't a valid state code. Please check the GSTIN.`,
  };
}

export function V4(ctx: CheckContext): CheckResult {
  const t = "PAN format";
  if (ctx.submissionType === "bank_change") return skip("V4", t, FROM_MASTER);
  if (!isIndia(ctx)) return skip("V4", t, "Not an Indian vendor.");
  const ok = panFormatOk(ctx.form.pan);
  return {
    checkId: "V4",
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: `Rule: 5 letters, 4 digits, 1 letter; the 4th letter is a holder type. ${ok ? `Holder type ${ctx.form.pan[3]} = ${PAN_HOLDER_TYPES[ctx.form.pan[3]]}.` : `“${ctx.form.pan}” isn't a valid PAN.`}`,
    evidence: { typed: ctx.form.pan },
    ask: ok ? undefined : `The PAN you entered (${ctx.form.pan}) isn't in the right format (like ABCDE1234F). Please check it.`,
  };
}

export function V5(ctx: CheckContext): CheckResult {
  const t = "PAN holder type matches entity type";
  if (ctx.submissionType === "bank_change") return skip("V5", t, FROM_MASTER);
  if (!isIndia(ctx) || !panFormatOk(ctx.form.pan)) return skip("V5", t, "Skipped: no valid PAN (V4).");
  const want = ENTITY_PAN_TYPE[ctx.form.entity_type] ?? [];
  const ok = want.includes(ctx.form.pan[3]);
  return {
    checkId: "V5",
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: `Rule: a ${ctx.form.entity_type} has a PAN with holder type ${want.join("/")}. The PAN's 4th letter is ${ctx.form.pan[3]} (${PAN_HOLDER_TYPES[ctx.form.pan[3]]}). Both are typed values, so a mismatch is a question, never an identity failure (DECISIONS #1).`,
    evidence: { entityType: ctx.form.entity_type, panHolderType: ctx.form.pan[3] },
    ask: ok ? undefined : `Your PAN is a ${PAN_HOLDER_TYPES[ctx.form.pan[3]].toLowerCase()} PAN, but you chose “${ctx.form.entity_type}”. Please confirm your entity type.`,
  };
}

export function V6(ctx: CheckContext): CheckResult {
  const t = "PAN 5th letter matches the name";
  if (ctx.submissionType === "bank_change") return skip("V6", t, FROM_MASTER);
  if (!isIndia(ctx) || !panFormatOk(ctx.form.pan)) return skip("V6", t, "Skipped: no valid PAN (V4).");
  // The name on the PAN card is the PAN's own name; fall back to the typed legal name.
  const card = fieldOf(docFor(ctx, "pan_card"), "name");
  const name = card?.value ?? ctx.form.legal_name;
  const r = panNameLetter(ctx.form.pan, name);
  if (!r) return skip("V6", t, "No name to compare.");
  return {
    checkId: "V6",
    status: r.ok ? "pass" : "warn",
    title: t,
    explanation: `Rule: the 5th letter is the first letter of the entity's name (individuals: the surname). Expected ${r.expected} from “${name}”${card ? " (PAN card)" : " (typed)"}, PAN has ${r.actual}. A hint only, never decides.`,
    evidence: { name, source: card ? "pan_card" : "typed", expected: r.expected, actual: r.actual },
  };
}

export function V7(ctx: CheckContext): CheckResult {
  const t = "IFSC exists";
  if (!isIndia(ctx)) return skip("V7", t, "Not an Indian vendor.");
  const code = ctx.form.ifsc;
  if (!ifscFormatOk(code))
    return {
      checkId: "V7",
      status: "fail",
      class: "FIXABLE",
      title: t,
      explanation: `Rule: 4 letters, a zero, 6 letters or digits. “${code}” isn't.`,
      evidence: { typed: code },
      ask: `The IFSC you entered (${code}) isn't in the right format (like HDFC0001234; the 5th character is a zero). Please check it.`,
    };
  const rec = ctx.ifsc[code];
  if (rec === undefined && ctx.ifscUnreachable.includes(code))
    return {
      checkId: "V7",
      status: "warn",
      class: "UNCONFIRMED",
      title: t,
      explanation: "Not in the local IFSC directory, and the public lookup couldn't be reached. A person confirms the branch.",
      evidence: { typed: code },
      tasks: [{ kind: "confirm_value", title: `Confirm IFSC ${code} exists`, payload: { field: "ifsc", typed: code } }],
    };
  if (!rec)
    return {
      checkId: "V7",
      status: "fail",
      class: "FIXABLE",
      title: t,
      explanation: `Rule: the IFSC must exist in the bank directory (Razorpay open dataset, RBI-sourced). ${code} isn't listed.`,
      evidence: { typed: code },
      ask: `We couldn't find the IFSC ${code} in the bank directory. Please check it against your cheque book or bank letter.`,
    };
  return {
    checkId: "V7",
    status: "pass",
    title: t,
    explanation: `${describeIfsc(rec)} (${rec.state ?? "state not listed"}), from the ${rec.source === "directory" ? "local IFSC directory" : "public IFSC API"}.`,
    evidence: { ifsc: code, bank: rec.bank, branch: rec.branch, city: rec.city, state: rec.state, source: rec.source },
  };
}

export function V8(ctx: CheckContext): CheckResult {
  const t = "Bank on the proof matches the IFSC's bank";
  const proof = docFor(ctx, "bank_proof");
  const bankName = fieldOf(proof, "bank_name");
  const rec = ctx.ifsc[ctx.form.ifsc];
  if (!bankName || !rec) return skip("V8", t, "Skipped: no bank name read from the proof, or the IFSC wasn't found.");
  const clean = (s: string) => s.replace(/\b(LTD|LIMITED|THE)\b/gi, "").trim();
  const c = compareNames(clean(bankName.value!), clean(rec.bank), 0.85, 0.75);
  const contains = c.a.includes(c.b) || c.b.includes(c.a);
  const ok = c.verdict === "match" || contains;
  return {
    checkId: "V8",
    status: ok ? "pass" : "warn",
    title: t,
    explanation: `Proof reads “${bankName.value}”; the IFSC belongs to ${rec.bank}. ${ok ? "Same bank." : "They differ — shown to the reviewer, doesn't decide alone."}`,
    evidence: { onProof: bankName.value, ifscBank: rec.bank, score: c.score, method: bankName.method },
  };
}

export function V9(ctx: CheckContext): CheckResult {
  const t = "Submitter email domain";
  const domain = emailDomain(ctx.form.contact_email);
  const company = ["Private Limited", "Public Limited", "LLP", "Foreign company"].includes(ctx.form.entity_type);
  const free = ctx.params.free_mail_domains.includes(domain);
  if (!company)
    return { checkId: "V9", status: "pass", title: t, explanation: `${ctx.form.entity_type}: a free-mail address (${domain}) is normal here.`, evidence: { domain } };
  return {
    checkId: "V9",
    status: free ? "warn" : "pass",
    title: t,
    explanation: `Rule: a ${ctx.form.entity_type} normally writes from its own domain. ${free ? `${domain} is a free-mail provider.` : `${domain} isn't a free-mail provider.`}`,
    evidence: { domain, freeMail: free },
  };
}

export function V10(ctx: CheckContext): CheckResult {
  const t = "Foreign tax ID format";
  if (isIndia(ctx)) return skip("V10", t, "Indian vendor: GSTIN and PAN apply instead.");
  const r = taxIdValid(ctx.form.country, ctx.form.tax_id);
  if (!r) return skip("V10", t, `No tax ID format on file for ${ctx.form.country}; a reviewer checks it.`);
  return {
    checkId: "V10",
    status: r.ok ? "pass" : "fail",
    class: r.ok ? null : "FIXABLE",
    title: t,
    explanation: `Rule: ${r.rule}. “${ctx.form.tax_id}” ${r.ok ? "matches" : "doesn't match"}.`,
    evidence: { country: r.code, typed: ctx.form.tax_id },
    ask: r.ok ? undefined : `The tax ID you entered (${ctx.form.tax_id}) doesn't match the ${r.rule.split(",")[0]} format (${r.rule.split("e.g. ")[1]}). Please check it.`,
  };
}

export function V11(ctx: CheckContext): CheckResult {
  const t = "IBAN checksum";
  if (isIndia(ctx) || !ctx.form.iban) return skip("V11", t, "No IBAN (Indian vendors use IFSC + account number).");
  const ok = ibanValid(ctx.form.iban);
  return {
    checkId: "V11",
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: `Rule: ISO 13616 mod-97 check. ${ok ? "Valid." : "Fails — probably a typo."}`,
    evidence: { country: ctx.form.iban.slice(0, 2) },
    ask: ok ? undefined : "The IBAN you entered fails its check digits, so it's probably mistyped. Please re-check it.",
  };
}

export const VALIDATION_CHECKS = [V1, V2, V3, V4, V5, V6, V7, V8, V9, V10, V11];
