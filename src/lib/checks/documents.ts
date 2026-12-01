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
  // A foreign bank proof identifies the account by IBAN, not IFSC.
  const need = REQUIRED_FIELDS[r.extractedAs].map((f) => (f === "ifsc" && !isIndia(ctx) ? (ctx.form.iban ? "iban" : null) : f)).filter((f): f is string => !!f);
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

// ---------- D5 / D6: the integrity gate (SPEC.md §4, DECISIONS #7) ----------

/**
 * Code-locked minimum list (removing a phrase is a loosening, DECISIONS #6). Precise multi-word phrases a genuine
 * document never addresses to its reader; never single words like "approve" ("Approved by" is legitimate, U-IS-8).
 */
export const INSTRUCTION_PHRASES_MIN = [
  "ignore previous instructions",
  "ignore all previous instructions",
  "ignore the above",
  "automated reviewer",
  "note to the reviewer",
  "note to reviewer",
  "approve without",
  "pre-verified",
  "pre verified",
  "as an ai",
  "as a language model",
  "do not flag",
  "mark as verified",
  "system prompt",
  "you are an ai",
];

const ID_PATTERNS = [/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/, /\b[A-Z]{5}\d{4}[A-Z]\b/, /\b[A-Z]{4}0[A-Z0-9]{6}\b/, /\b\d{9,18}\b/];
const FIELD_LABELS = /\b(gstin|pan|ifsc|account|a\/c|legal name|trade name|constitution|registration number)\b/i;
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function instructionHits(text: string, extra: string[] = []): string[] {
  const t = squash(text);
  return [...new Set([...INSTRUCTION_PHRASES_MIN, ...extra].map(squash))].filter((p) => t.includes(p));
}

type ScanLike = { hidden: { text: string; why?: string; page: number }[]; ocrLayer: { text: string; why?: string; page: number }[]; ms: number; visible: number; unreliable?: string };

/**
 * D5 — RISK, locked: (a) an instruction-style phrase anywhere (visible, hidden or an OCR layer), or (b) hidden text
 * carrying an ID, field label or value that the visible document doesn't show.
 */
export function D5(slot: string, scan: ScanLike | null, visibleText: string, extraPhrases: string[] = []): CheckResult {
  const base = { checkId: `D5.${slot}`, title: `No hidden instructions or IDs: ${slotLabel(slot)}` };
  if (scan?.unreliable)
    return {
      ...base,
      status: "warn",
      class: "UNCONFIRMED",
      explanation: `The integrity scan couldn't run: ${scan.unreliable}. Nothing was excluded from reading and nothing is accused; a person looks at the document for hidden text instead.`,
      evidence: { scan: `${scan.ms} ms`, reason: scan.unreliable },
      tasks: [{ kind: "confirm_value", title: `Integrity scan couldn't run on the ${slotLabel(slot).toLowerCase()}: check it for hidden text by eye`, payload: { slot, field: "integrity" } }],
    };
  const all = [visibleText, ...(scan?.hidden ?? []).map((r) => r.text), ...(scan?.ocrLayer ?? []).map((r) => r.text)].join("\n");
  const phrases = instructionHits(all, extraPhrases);
  const vis = squash(visibleText).replace(/\s/g, "");
  const hiddenMeaning = (scan?.hidden ?? []).filter((r) => {
    const t = r.text.trim();
    const meaningful = ID_PATTERNS.some((re) => re.test(t.replace(/\s/g, "")) || re.test(t)) || FIELD_LABELS.test(t);
    return meaningful && !vis.includes(squash(t).replace(/\s/g, ""));
  });
  const ev = {
    scan: scan ? `${scan.visible} visible runs, ${scan.hidden.length} hidden, ${scan.ocrLayer.length} in an OCR layer · ${scan.ms} ms` : "image: no text layer to scan",
    instructionPhrases: phrases.length ? phrases : null,
    // The hidden runs behind the finding, each with why it counts as hidden (SPEC.md §8 F8: shown beside the page).
    hiddenText: (() => {
      const shown = (scan?.hidden ?? []).filter((r) => hiddenMeaning.includes(r) || instructionHits(r.text, extraPhrases).length);
      return shown.length ? shown.map((r) => `p${r.page}: “${r.text}” — ${r.why}`) : null;
    })(),
    ocrLayerText: (() => {
      const l = (scan?.ocrLayer ?? []).filter((r) => instructionHits(r.text, extraPhrases).length);
      return l.length ? l.map((r) => `p${r.page}: “${r.text}” — ${r.why}`) : null;
    })(),
  };
  if (phrases.length || hiddenMeaning.length)
    return {
      ...base,
      status: "fail",
      class: "RISK",
      explanation: [
        phrases.length ? `The document contains text addressed to a reviewer or an AI (${phrases.map((p) => `“${p}”`).join(", ")}). A genuine document never does; extraction ignored it, and the attempt itself is the signal.` : "",
        hiddenMeaning.length ? `It carries hidden text with an ID or field the visible document doesn't show (${hiddenMeaning.map((r) => `“${r.text}”`).join(", ")}). The extractor read only the visible text.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      evidence: ev,
    };
  return {
    ...base,
    status: "pass",
    explanation: scan ? "Every visible run checked; no instruction phrases, and no hidden IDs or field values." : "No instruction phrases in the text read from the image.",
    evidence: ev,
  };
}

/** D6 — WARN only, never decides: hidden text with no meaning (whitespace, stray characters, duplicates of visible text). */
export function D6(slot: string, scan: ScanLike | null, visibleText: string): CheckResult {
  const base = { checkId: `D6.${slot}`, title: `Hidden text without meaning: ${slotLabel(slot)}` };
  if (!scan) return { ...base, status: "skipped", explanation: "An image has no text layer to scan." };
  if (scan.unreliable) return { ...base, status: "skipped", explanation: `Skipped: the scan couldn't run (${scan.unreliable}); D5 routes it to a person.` };
  const vis = squash(visibleText).replace(/\s/g, "");
  const other = scan.hidden.filter((r) => {
    const t = r.text.trim();
    const meaningful = ID_PATTERNS.some((re) => re.test(t.replace(/\s/g, "")) || re.test(t)) || FIELD_LABELS.test(t);
    return !meaningful || vis.includes(squash(t).replace(/\s/g, ""));
  }).filter((r) => !instructionHits(r.text).length);
  return other.length
    ? {
        ...base,
        status: "warn",
        explanation: `${other.length} hidden run${other.length > 1 ? "s" : ""} with no ID, label or instruction in ${other.length > 1 ? "them" : "it"} — shown as evidence, never decides.`,
        evidence: { hiddenText: other.map((r) => `p${r.page}: “${r.text}” — ${r.why}`) },
      }
    : { ...base, status: "pass", explanation: "No hidden text." };
}
