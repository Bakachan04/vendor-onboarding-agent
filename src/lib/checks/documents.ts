// Stage 2 — document checks D1–D4 (SPEC.md §4). D5/D6 (integrity scan) are Day 6.
import { DOC_TYPE_LABEL, SLOT_ACCEPTS } from "@/lib/extract/classify";
import { REQUIRED_FIELDS } from "@/lib/extract/fields";
import { SLOTS } from "@/lib/uploads";
import { isIndia, type CheckContext, type CheckResult, type DocView } from "./types";

const slotLabel = (slot: string) => (SLOTS as Record<string, { label: string }>)[slot]?.label ?? slot;
/** "GST registration certificate" stays as is; "Cancelled cheque or bank letter" → "cancelled cheque or bank letter". */
const inSentence = (label: string) => (/^[A-Z]{2,}/.test(label) ? label : label[0].toLowerCase() + label.slice(1));

export function requiredSlots(ctx: CheckContext): string[] {
  if (ctx.submissionType === "bank_change" || !isIndia(ctx)) return ["bank_proof"];
  return [ctx.form.not_gst_registered ? "gst_declaration" : "gst_certificate", "pan_card", "bank_proof"];
}

/** D1: each required slot has an upload. */
export function D1(ctx: CheckContext): CheckResult {
  const missing = requiredSlots(ctx).filter((s) => !ctx.docs.some((d) => d.slot === s));
  return {
    checkId: "D1",
    status: missing.length ? "fail" : "pass",
    class: missing.length ? "FIXABLE" : null,
    title: "Required documents uploaded",
    explanation: `Rule: an Indian vendor uploads a GST certificate (or a non-registration declaration), a PAN card and a cancelled cheque or bank letter. ${missing.length ? `Missing: ${missing.map(slotLabel).join(", ")}.` : "All present."}`,
    evidence: { required: requiredSlots(ctx), uploaded: ctx.docs.map((d) => d.slot) },
    ask: missing.length ? `Please upload: ${missing.map(slotLabel).join(", ")}.` : undefined,
  };
}

/** D2: the document's classified type matches its slot. */
export function D2(d: DocView): CheckResult {
  const r = d.read;
  const accepted = SLOT_ACCEPTS[d.slot] ?? [];
  const base = { checkId: `D2.${d.slot}`, title: `Right document in “${slotLabel(d.slot)}”` };
  if (!r) return { ...base, status: "skipped", explanation: "The document hasn't been read." };
  const ev = { file: d.filename, classifiedAs: r.classification.type, score: r.classification.score, matched: r.classification.matched, method: r.method };
  if (!r.classification.type)
    return {
      ...base,
      status: "fail",
      class: "FIXABLE",
      explanation: `Rule: classification is keyword scoring on the document's own text; the best score must reach the threshold. No document type did (best score ${r.classification.score}). The AI classifier is only for fixture files and arrives on Day 4.`,
      evidence: ev,
      ask: `We couldn't recognise the file uploaded as your ${inSentence(slotLabel(d.slot))}. Please upload a clear copy of that document.`,
    };
  if (!accepted.includes(r.classification.type))
    return {
      ...base,
      status: "fail",
      class: "FIXABLE",
      explanation: `Rule: the slot accepts ${accepted.map((t) => DOC_TYPE_LABEL[t]).join(" or ")}. This file reads as a ${DOC_TYPE_LABEL[r.classification.type]} (${r.classification.matched.join(", ")}).`,
      evidence: ev,
      ask: `The file uploaded as your ${inSentence(slotLabel(d.slot))} is a ${DOC_TYPE_LABEL[r.classification.type]}. Please upload your ${inSentence(slotLabel(d.slot))}.`,
    };
  return {
    ...base,
    status: "pass",
    explanation: `Reads as a ${DOC_TYPE_LABEL[r.classification.type]}: ${r.classification.matched.join(", ")}.`,
    evidence: ev,
  };
}

/** D3: the document's required fields were found (after the ladder). */
export function D3(d: DocView, ctx: CheckContext): CheckResult {
  const r = d.read;
  const base = { checkId: `D3.${d.slot}`, title: `Readable: ${slotLabel(d.slot)}` };
  if (!r || !r.extractedAs) return { ...base, status: "skipped", explanation: "Skipped: the document wasn't recognised (D2 asks for the right one)." };
  if (r.classification.type && !(SLOT_ACCEPTS[d.slot] ?? []).includes(r.classification.type))
    return { ...base, status: "skipped", explanation: "Skipped: wrong document in this slot (D2)." };
  const need = REQUIRED_FIELDS[r.extractedAs];
  const missing = need.filter((f) => !r.fields[f]?.found);
  const ev = { method: r.method, required: need, missing, ocrConfidence: r.ocr?.meanConfidence ?? null };
  if (!missing.length) return { ...base, status: "pass", explanation: `Required fields found (${need.join(", ") || "none"}) by ${r.method === "text_layer" ? "the PDF text layer" : "OCR"}.`, evidence: ev };
  const poor = r.method === "ocr" && (r.ocr?.meanConfidence ?? 0) < ctx.params.ocr_poor_confidence;
  if (poor)
    return {
      ...base,
      status: "fail",
      class: "FIXABLE",
      explanation: `Rule: required fields must be found and valid after the extraction ladder. Missing: ${missing.join(", ")}; OCR confidence ${r.ocr?.meanConfidence} is below ${ctx.params.ocr_poor_confidence}, so the image itself is poor.`,
      evidence: ev,
      ask: `We couldn't read your ${inSentence(slotLabel(d.slot))} clearly. Please upload a sharper photo or a scan, flat and well lit.`,
    };
  return {
    ...base,
    status: "warn",
    class: "UNREADABLE",
    explanation: `Rule: when nothing can read a field, a person enters it from the document; the vendor isn't blamed. Missing: ${missing.join(", ")} (${missing.map((f) => r.fields[f]?.note).filter(Boolean).join("; ")}). The AI rung is fixtures-only and arrives on Day 4.`,
    evidence: ev,
    tasks: missing.map((f) => ({ kind: "data_entry" as const, title: `Enter ${f.replaceAll("_", " ")} from the ${inSentence(slotLabel(d.slot))}`, payload: { documentId: d.id, slot: d.slot, field: f } })),
  };
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export function parseDate(s: string): Date | null {
  let m = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()] !== undefined) return new Date(Date.UTC(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]));
  return null;
}

/** D4: a bank letter must be recent (rule-set parameter, code bound ≤ 6 months). Cheques don't expire. */
export function D4(d: DocView, ctx: CheckContext): CheckResult {
  const base = { checkId: `D4.${d.slot}`, title: "Bank letter is recent" };
  if (d.read?.extractedAs !== "bank_letter") return { ...base, status: "skipped", explanation: "Not a bank letter: a cancelled cheque has no issue date to check." };
  const months = Math.min(ctx.params.bank_letter_max_age_months, 6);
  const raw = d.read.fields.letter_date?.value ?? null;
  const date = raw ? parseDate(raw) : null;
  const ask = `Please send a bank letter dated within the last ${months} months.`;
  if (!date) return { ...base, status: "fail", class: "FIXABLE", explanation: `Rule: a bank letter must be dated within ${months} months. No date was found on it.`, evidence: { found: raw }, ask };
  const cutoff = new Date(ctx.now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const ok = date >= cutoff && date <= ctx.now;
  return {
    ...base,
    status: ok ? "pass" : "fail",
    class: ok ? null : "FIXABLE",
    explanation: `Rule: a bank letter must be dated within ${months} months (rules v${ctx.ruleSetVersion}). Dated ${date.toISOString().slice(0, 10)}.`,
    evidence: { letterDate: date.toISOString().slice(0, 10), cutoff: cutoff.toISOString().slice(0, 10) },
    ask: ok ? undefined : ask,
  };
}
