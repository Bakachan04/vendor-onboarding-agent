// Shared shapes for the checks (SPEC.md §4). Every check is a pure function of a CheckContext: everything
// it needs (form, document reads, IFSC lookups, vendor master, rule parameters, clock) is loaded first, so
// checks are deterministic and unit-testable with injected extractions — no OCR or AI call inside a check.
import type { Classification, DocType } from "@/lib/extract/classify";
import type { Field, Fields, Method } from "@/lib/extract/fields";
import type { IfscLookup } from "@/lib/ifsc";
import type { IntegrityScan } from "@/lib/extract/integrity";
import type { Params } from "@/lib/rules/params";

export type CheckStatus = "pass" | "info" | "warn" | "fail" | "skipped" | "stub";
export type CheckClass = "FIXABLE" | "RISK" | "IDENTITY" | "UNREADABLE" | "UNCONFIRMED";

export type TaskSpec = {
  kind: "data_entry" | "confirm_value" | "security_review" | "bank_verification" | "signoff" | "audit";
  title: string;
  payload: Record<string, unknown>;
};

export type Correction = { field: string; from: string; to: string; source: string };

export interface CheckResult {
  checkId: string;
  ruleId?: string;
  status: CheckStatus;
  class?: CheckClass | null;
  title: string;
  /** The rule in plain English, then what happened. */
  explanation: string;
  evidence?: Record<string, unknown>;
  stubUntil?: string;
  /** Vendor-facing ask for FIXABLE results (templated, never AI-written). */
  ask?: string;
  tasks?: TaskSpec[];
  corrections?: Correction[];
  /** Resubmission: nothing this check reads changed, so the previous attempt's result is reused (§7). */
  carriedOver?: boolean;
}

export type DocRead = {
  method: Method;
  classification: Classification;
  extractedAs: DocType | null;
  fields: Fields;
  ocr?: { words: number; meanConfidence: number; ms: number; pages: number };
  textLayer?: { chars: number; rotatedRuns: number };
  ms: number;
  /** What the rungs above OCR did for this document (AI: fixtures only; then a person). */
  ladder?: { needed: string[]; outcome: string; calls: number; provider?: string; filled: string[]; classifiedByAi?: boolean; detail?: string };
  /** Set on a document copied unchanged into a resubmission: its read is reused, never re-run. */
  carriedFromAttempt?: number;
  /** Read from the extraction cache: the same file was read before (SPEC.md §13); shown with a badge. */
  cached?: boolean;
  /** The visible text that was read (digital PDFs), so D5/D6 give the same verdict when the read comes from the cache. */
  visibleText?: string;
  /** Digital PDFs: what the integrity scan found (SPEC.md §4 D5/D6). */
  integrity?: IntegrityScan;
};

export type DocView = { id: string; slot: string; filename: string; sha256: string; mime: string; read: DocRead | null };

export type TypedForm = {
  legal_name: string;
  trade_name: string;
  entity_type: string;
  country: string;
  address_line: string;
  city: string;
  state: string;
  pincode: string;
  pan: string;
  gstin: string;
  not_gst_registered: boolean;
  tax_id: string;
  account_holder: string;
  /** Decrypted in memory for the comparison only; never stored or logged in plain text. */
  account_number: string;
  ifsc: string;
  iban: string;
  swift: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  msme_registered: boolean;
  udyam_number: string;
  note_to_procurement: string;
};

export type MasterVendor = {
  id: string;
  legalName: string;
  gstin: string | null;
  pan: string | null;
  domain: string | null;
  contacts: { name: string; email: string; phone?: string }[];
  accountHmac: string | null;
  accountLast4: string | null;
};

export interface CheckContext {
  submissionType: "new" | "bank_change";
  form: TypedForm;
  docs: DocView[];
  ifsc: IfscLookup;
  ifscUnreachable: string[];
  params: Params & { fromDefaults?: string[] };
  ruleSetVersion: number;
  invite: { contactEmail: string; contactName: string; sponsorName?: string } | null;
  /** Bank-change requests: the existing vendor from the master (identity never comes from the request). */
  vendor: MasterVendor | null;
  master: MasterVendor[];
  /** HMAC(org key, IFSC + account) for the typed account and every account read from a proof. */
  accountHmacs: { source: string; ifsc: string; last4: string; hmac: string }[];
  isFixture: boolean;
  now: Date;
}

export const isIndia = (ctx: CheckContext) => ctx.form.country.trim().toLowerCase() === "india";
export const docFor = (ctx: CheckContext, slot: string) => ctx.docs.find((d) => d.slot === slot) ?? null;
export const fieldOf = (d: DocView | null, name: string): Field | null => {
  const f = d?.read?.fields?.[name];
  return f && f.found && f.value !== null ? f : null;
};

export const mask = (n: string) => (n.length <= 4 ? n : `••••${n.slice(-4)}`);
