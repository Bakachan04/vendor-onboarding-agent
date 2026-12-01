// Field extraction per document type (SPEC.md Stage 3, DECISIONS #9):
// - IDs by pattern anywhere on the page, kept only if they pass their validator;
// - labelled fields by position (label variants; value right of the label or below it);
// - constitution of business from a closed list: exactly one match, or "not found".
import { GSTIN_FIND_RE, gstinValid, GST_STATE_CODES, stateCodeFor } from "@/lib/validators/gstin";
import { PAN_FIND_RE, panFormatOk } from "@/lib/validators/pan";
import { IFSC_FIND_RE, ibanValid } from "@/lib/validators/banking";
import type { DocType } from "./classify";
import { findLabel, labelledValue, lineAbove, linesBelow, rightOf, segments, type Layout, type Line } from "./layout";

export type Method = "text_layer" | "ocr" | "ai_fallback" | "human";
export type Strength = "exact" | "recognised";
export const strengthOf = (m: Method): Strength => (m === "text_layer" || m === "human" ? "exact" : "recognised");

export type Field = {
  value: string | null;
  found: boolean;
  confidence: number; // 0–1
  method: Method;
  page?: number;
  note?: string;
  /** Other values the pattern found (e.g. a second GSTIN); evidence for later checks. */
  others?: string[];
};
export type Fields = Record<string, Field>;

export const FIELDS_BY_TYPE: Record<DocType, string[]> = {
  gst_certificate: ["gstin", "legal_name", "trade_name", "constitution_of_business", "principal_place_address", "state", "date_of_liability"],
  gst_declaration: ["legal_name", "pan"],
  pan_card: ["pan", "name", "date"],
  cheque: ["account_holder", "account_number", "ifsc", "bank_name", "branch"],
  bank_letter: ["account_holder", "account_number", "ifsc", "bank_name", "branch", "letter_date"],
  msme_certificate: ["udyam_number", "enterprise_name", "category"],
};
/** Fields a document must yield to count as readable (D3). */
export const REQUIRED_FIELDS: Record<DocType, string[]> = {
  gst_certificate: ["gstin"],
  gst_declaration: [],
  pan_card: ["pan"],
  cheque: ["account_number", "ifsc"],
  bank_letter: ["account_number", "ifsc"],
  msme_certificate: ["udyam_number"],
};

export const CONSTITUTIONS = [
  "Proprietorship",
  "Partnership",
  "Private Limited Company",
  "Public Limited Company",
  "Limited Liability Partnership",
  "Hindu Undivided Family",
  "Trust",
  "Society/Club/AOP",
  "Foreign Company",
  "Government Department",
  "Local Authority",
  "Statutory Body",
  "Others",
] as const;

/** Closed-list match: every entry found as a whole phrase, then drop entries contained in a longer match. */
export function matchConstitution(text: string): { value: string | null; matches: string[] } {
  const t = ` ${text.toLowerCase().replace(/[^a-z/]+/g, " ")} `;
  let hits = CONSTITUTIONS.filter((c) => t.includes(` ${c.toLowerCase().replace(/[^a-z/]+/g, " ").trim()} `)) as string[];
  hits = hits.filter((h) => !hits.some((o) => o !== h && o.toLowerCase().includes(h.toLowerCase())));
  return { value: hits.length === 1 ? hits[0] : null, matches: hits };
}

type Ctx = { layout: Layout; method: Method; conf: number };

const found = (c: Ctx, value: string, page?: number, note?: string, others?: string[]): Field => ({
  value,
  found: true,
  confidence: c.conf,
  method: c.method,
  page,
  ...(note ? { note } : {}),
  ...(others?.length ? { others } : {}),
});
const missing = (c: Ctx, note: string): Field => ({ value: null, found: false, confidence: 0, method: c.method, note });

function lineOf(layout: Layout, needle: RegExp): Line | undefined {
  return layout.lines.find((l) => needle.test(l.text));
}

/** IDs by pattern anywhere; keep only values that pass the validator. Prefer the one on the label's line. */
function idByPattern(c: Ctx, re: RegExp, ok: (s: string) => boolean, labels: string[], what: string): Field {
  const text = c.layout.lines.map((l) => l.text.replace(/\s+/g, "")).join("\n");
  const all = [...new Set([...text.matchAll(re)].map((m) => m[0]))];
  const valid = all.filter(ok);
  if (!valid.length)
    return missing(c, all.length ? `found ${all.join(", ")}, but it fails its validator (likely a misread)` : `no ${what} pattern on the page`);
  const hit = findLabel(c.layout, labels);
  const onLabel = hit ? valid.find((v) => hit.line.text.replace(/\s+/g, "").includes(v)) : undefined;
  const value = onLabel ?? valid[0];
  const page = c.layout.lines.find((l) => l.text.replace(/\s+/g, "").includes(value))?.page;
  return found(c, value, page, valid.length > 1 ? `${valid.length} different valid values on the document` : undefined, valid.filter((v) => v !== value));
}

const DATE_RE = /\b\d{2}[\/.-]\d{2}[\/.-]\d{4}\b/;

function labelled(c: Ctx, labels: string[], clean: (s: string) => string = (s) => s, pattern?: RegExp): Field {
  const v = labelledValue(c.layout, labels, pattern);
  if (!v) return missing(c, `label not found (${labels[0]})`);
  const value = clean(v.value).trim();
  return value ? found(c, value, v.page, `label “${v.label}”`) : missing(c, `label “${v.label}” found but no value next to it`);
}

const upperName = (s: string) => s.replace(/\s+/g, " ").replace(/^[-:]\s*/, "").trim();

function gstFields(c: Ctx): Fields {
  const gstin = idByPattern(c, GSTIN_FIND_RE, gstinValid, ["Registration Number", "GSTIN"], "GSTIN");
  const legal = labelled(c, ["Legal Name of Business", "Legal Name"], upperName);
  const tradeRaw = labelled(c, ["Trade Name, if any", "Trade Name"], upperName);
  const trade = tradeRaw.found && /^[-–]$|^n\/?a$|^not applicable$/i.test(tradeRaw.value ?? "") ? { ...tradeRaw, value: "" } : tradeRaw;

  let constitution: Field;
  const ch = findLabel(c.layout, ["Constitution of Business"]);
  if (!ch) constitution = missing(c, "label not found (Constitution of Business)");
  else {
    const near = [rightOf(ch), ...linesBelow(c.layout, ch, { max: 1 }).map((l) => l.text)].join(" ");
    const m = matchConstitution(rightOf(ch) || near);
    constitution = m.value
      ? found(c, m.value, ch.line.page, "closed-list match")
      : missing(c, m.matches.length ? `ambiguous: ${m.matches.join(" / ")}` : "no closed-list value next to the label");
  }

  let address: Field;
  const ah = findLabel(c.layout, ["Address of Principal Place of Business", "Address of Principal Place of", "Principal Place of Business"]);
  if (!ah) address = missing(c, "label not found (Address of Principal Place of Business)");
  else {
    const first = rightOf(ah);
    const valueX = ah.line.runs.find((r) => r.x >= ah.x1 - 0.5)?.x ?? ah.x1;
    const more = linesBelow(c.layout, ah, { max: 3, minX: valueX - ah.line.h })
      .filter((l) => !/^\s*\d+\.\s/.test(l.text))
      .map((l) => l.runs.filter((r) => r.x >= valueX - ah.line.h).map((r) => r.text).join(" "))
      .filter((t) => t.trim() && !/^business$/i.test(t.trim()));
    const value = [first, ...more].join(" ").replace(/\s+/g, " ").trim();
    address = value ? found(c, value, ah.line.page) : missing(c, "no address next to the label");
  }

  let state: Field = missing(c, "no state name in the address");
  if (address.found) {
    const names = Object.values(GST_STATE_CODES).sort((a, b) => b.length - a.length);
    const hit = names.find((n) => new RegExp(`\\b${n.replace(/ /g, "\\s+")}\\b`, "i").test(address.value!));
    if (hit && stateCodeFor(hit)) state = found(c, hit, address.page, "from the address");
  }
  return {
    gstin,
    legal_name: legal,
    trade_name: trade,
    constitution_of_business: constitution,
    principal_place_address: address,
    state,
    date_of_liability: labelled(c, ["Date of Liability"], undefined, DATE_RE),
  };
}

function panFields(c: Ctx): Fields {
  const pan = idByPattern(c, PAN_FIND_RE, panFormatOk, ["Permanent Account Number"], "PAN");
  // Never take a PAN that only appears inside a GSTIN.
  let name: Field = missing(c, "label not found (Name)");
  const nameLine = c.layout.lines.find((l) => /^(name|नाम\s*\/\s*name)$/i.test(l.text.trim()));
  if (nameLine) {
    const hit = findLabel({ ...c.layout, lines: [nameLine] }, ["Name"]);
    const below = hit ? linesBelow(c.layout, hit)[0] : undefined;
    if (below) name = found(c, upperName(below.text), below.page, "value below the “Name” label");
  } else {
    const v = labelledValue(c.layout, ["Name"]);
    if (v?.value) name = found(c, upperName(v.value), v.page, `label “${v.label}”`);
  }
  const date = labelled(c, ["Date of Incorporation/Formation", "Date of Incorporation", "Date of Birth"], undefined, DATE_RE);
  return { pan, name, date };
}

const ACCOUNT_LABELS = ["A/c No", "A/C No.", "A/c No.", "Account No", "Account Number", "SB A/c No", "Current Account No", "A/c Number"];

function bankFields(c: Ctx, type: "cheque" | "bank_letter"): Fields {
  const ifsc = idByPattern(c, IFSC_FIND_RE, () => true, ["IFSC", "IFS Code", "IFSC Code"], "IFSC");
  let account: Field = missing(c, "label not found (A/c No.)");
  const ah = findLabel(c.layout, ACCOUNT_LABELS);
  if (ah) {
    const digits = rightOf(ah).replace(/[\s-]/g, "").match(/\d{9,18}/)?.[0];
    account = digits ? found(c, digits, ah.line.page, `label “${ah.label}”`) : missing(c, `label “${ah.label}” found but no 9–18 digit number next to it`);
  }
  let holder: Field = missing(c, "account holder name not found");
  if (type === "cheque") {
    const sig = findLabel(c.layout, ["Authorised Signatories", "Authorised Signatory", "Authorized Signatory", "Authorized Signatories", "Please sign above"]);
    const above = sig ? lineAbove(c.layout, sig) : null;
    if (above) holder = found(c, upperName(above.text.replace(/^for\s+/i, "")), above.page, "printed above the signature line");
  } else {
    holder = labelled(c, ["Name of the Account Holder", "Account Holder Name", "Account Holder", "Account Name", "Name of Account Holder"], upperName);
  }
  // Bank name: a labelled value if the document has one (bank letters), else the shortest text naming a bank
  // (a cheque's printed "HDFC BANK"), never a sentence that merely mentions "the bank".
  let bank: Field = missing(c, "no text naming a bank");
  const bankLabel = labelledValue(c.layout, ["Bank Name", "Name of the Bank", "Bank and Branch", "Bank"]);
  if (bankLabel?.value && /\bbank\b/i.test(bankLabel.value)) bank = found(c, bankLabel.value.split(",")[0].trim(), bankLabel.page, `label “${bankLabel.label}”`);
  else {
    const named = c.layout.lines
      .flatMap((l) => segments(l).map((t) => ({ t: t.replace(/\s+/g, " ").trim(), page: l.page })))
      .filter((x) => /\bbank\b/i.test(x.t) && x.t.split(" ").length <= 6)
      .sort((a, b) => a.t.length - b.t.length)[0];
    if (named) bank = found(c, named.t, named.page, "shortest text naming a bank");
  }
  const branchLabel = type === "bank_letter" ? labelledValue(c.layout, ["Bank and Branch", "Branch Name", "Branch"]) : null;
  const branchLine = lineOf(c.layout, /\bbranch\b/i);
  const fields: Fields = {
    account_holder: holder,
    account_number: account,
    ifsc,
    bank_name: bank,
    branch: branchLabel?.value ? found(c, branchLabel.value, branchLabel.page) : branchLine ? found(c, branchLine.text, branchLine.page) : missing(c, "no line naming a branch"),
  };
  // Foreign proofs carry an IBAN instead of an IFSC: found by pattern, kept only if its mod-97 check passes.
  const iban = c.layout.lines
    .flatMap((l) => [...l.text.matchAll(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g)].map((m) => ({ v: m[0].replace(/\s+/g, ""), page: l.page })))
    .find((x) => ibanValid(x.v));
  if (iban) fields.iban = found(c, iban.v, iban.page, "IBAN pattern, mod-97 valid");
  if (type === "bank_letter") {
    const d = c.layout.text.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/) ?? c.layout.text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\b/);
    fields.letter_date = d ? found(c, d[0]) : missing(c, "no date found on the letter");
  }
  return fields;
}

export function extractFields(type: DocType, layout: Layout, method: Method, confidence: number): Fields {
  const c: Ctx = { layout, method, conf: confidence };
  switch (type) {
    case "gst_certificate":
      return gstFields(c);
    case "pan_card":
      return panFields(c);
    case "cheque":
    case "bank_letter":
      return bankFields(c, type);
    case "gst_declaration":
      return { legal_name: labelled(c, ["Legal Name", "Name"], upperName), pan: idByPattern(c, PAN_FIND_RE, panFormatOk, ["PAN"], "PAN") };
    case "msme_certificate": {
      const u = c.layout.text.replace(/\s+/g, "").match(/UDYAM-[A-Z]{2}-\d{2}-\d{7}/);
      return {
        udyam_number: u ? found(c, u[0]) : missing(c, "no Udyam number pattern"),
        enterprise_name: labelled(c, ["Name of Enterprise", "Enterprise Name"], upperName),
        category: labelled(c, ["Type of Enterprise", "Major Activity", "Category"], (s) => s.match(/micro|small|medium/i)?.[0]?.toLowerCase() ?? s),
      };
    }
  }
}
