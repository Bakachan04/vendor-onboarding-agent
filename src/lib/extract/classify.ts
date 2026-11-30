// Stage 2 classification: keyword scoring on the document's own text, not an AI call (SPEC.md §4 Stage 2).
// Government documents have fixed wording. Highest score above the threshold wins; otherwise unrecognised.
import { GSTIN_FIND_RE, gstinValid } from "@/lib/validators/gstin";
import { PAN_FIND_RE, panFormatOk } from "@/lib/validators/pan";
import { IFSC_FIND_RE } from "@/lib/validators/banking";

export type DocType = "gst_certificate" | "gst_declaration" | "pan_card" | "cheque" | "bank_letter" | "msme_certificate";
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  gst_certificate: "GST registration certificate",
  gst_declaration: "GST non-registration declaration",
  pan_card: "PAN card",
  cheque: "cancelled cheque",
  bank_letter: "bank letter",
  msme_certificate: "Udyam (MSME) certificate",
};
/** Which document types each upload slot accepts (D2). */
export const SLOT_ACCEPTS: Record<string, DocType[]> = {
  gst_certificate: ["gst_certificate"],
  gst_declaration: ["gst_declaration"],
  pan_card: ["pan_card"],
  bank_proof: ["cheque", "bank_letter"],
  msme_certificate: ["msme_certificate"],
};

type Rule = { re: RegExp; w: number; why: string };
const has = (re: RegExp, w: number, why: string): Rule => ({ re, w, why });

const RULES: Record<DocType, Rule[]> = {
  gst_certificate: [
    has(/form\s*gst\s*reg\s*-?\s*0?6/i, 4, "“Form GST REG-06”"),
    has(/registration\s+certificate/i, 2, "“Registration Certificate”"),
    has(/goods\s+and\s+services\s+tax/i, 1, "“Goods and Services Tax”"),
    has(/constitution\s+of\s+business/i, 2, "“Constitution of Business”"),
    has(/date\s+of\s+liability/i, 1, "“Date of Liability”"),
  ],
  gst_declaration: [
    has(/not\s+(been\s+)?registered\s+under\s+(the\s+)?(gst|goods\s+and\s+services)/i, 4, "“not registered under GST”"),
    has(/declaration/i, 2, "“Declaration”"),
  ],
  pan_card: [
    has(/income\s*tax\s*department/i, 3, "“Income Tax Department”"),
    has(/permanent\s+account\s+number/i, 3, "“Permanent Account Number”"),
    has(/govt\.?\s*of\s*india/i, 1, "“Govt. of India”"),
    has(/e-?pan/i, 1, "“e-PAN”"),
  ],
  cheque: [
    has(/or\s+bearer/i, 3, "“or Bearer”"),
    has(/\brupees\b/i, 1, "“Rupees”"),
    has(/\bpay\b/i, 1, "“Pay”"),
    has(/a\/?c\.?\s*no/i, 1, "“A/c No.”"),
    has(/authori[sz]ed\s+signator/i, 1, "“Authorised Signatory”"),
    has(/\b\d{9}"?\s/, 1, "MICR-like digit band"),
  ],
  bank_letter: [
    has(/to\s+whom\s+it\s+may\s+concern/i, 2, "“To whom it may concern”"),
    has(/(this\s+is\s+to\s+)?certif(y|ied)\s+that/i, 2, "“certify that”"),
    has(/\baccount\b/i, 1, "“account”"),
    has(/branch\s+manager/i, 1, "“Branch Manager”"),
  ],
  msme_certificate: [
    has(/udyam\s+registration/i, 3, "“Udyam Registration”"),
    has(/UDYAM-[A-Z]{2}-\d{2}-\d{7}/, 3, "an Udyam number"),
  ],
};

export const CLASSIFY_THRESHOLD = 4;

export type Classification = { type: DocType | null; score: number; scores: Partial<Record<DocType, number>>; matched: string[] };

export function classify(text: string): Classification {
  const gstins = [...text.matchAll(GSTIN_FIND_RE)].map((m) => m[0]).filter(gstinValid);
  const pans = [...text.matchAll(PAN_FIND_RE)].map((m) => m[0]).filter(panFormatOk);
  const ifscs = [...text.matchAll(IFSC_FIND_RE)];
  const scores: Partial<Record<DocType, number>> = {};
  const why: Partial<Record<DocType, string[]>> = {};
  for (const [type, rules] of Object.entries(RULES) as [DocType, Rule[]][]) {
    let s = 0;
    const w: string[] = [];
    for (const r of rules)
      if (r.re.test(text)) {
        s += r.w;
        w.push(r.why);
      }
    const bonus: [boolean, number, string][] = [
      [type === "gst_certificate" && gstins.length > 0, 2, "a valid GSTIN"],
      [type === "pan_card" && pans.length > 0, 1, "a PAN"],
      [(type === "cheque" || type === "bank_letter") && ifscs.length > 0, 2, "an IFSC"],
    ];
    for (const [hit, add, label] of bonus)
      if (hit) {
        s += add;
        w.push(label);
      }
    scores[type] = s;
    why[type] = w;
  }
  let best: DocType | null = null;
  for (const t of Object.keys(scores) as DocType[]) if (!best || scores[t]! > scores[best]!) best = t;
  const score = best ? scores[best]! : 0;
  return { type: score >= CLASSIFY_THRESHOLD ? best : null, score, scores, matched: best ? why[best]! : [] };
}
