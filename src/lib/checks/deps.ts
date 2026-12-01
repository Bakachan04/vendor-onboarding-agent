// What each check reads, so a resubmission re-runs only what changed (SPEC.md §7): "the checks for changed
// fields/documents + every cross-check that depends on them + Stage 6 + decision". Inputs are typed fields
// ("gstin") and document slots ("doc:gst_certificate"). Stage 6 and the decision always re-run.

export const CHECK_INPUTS: Record<string, string[]> = {
  V1: ["gstin", "not_gst_registered"],
  V2: ["gstin", "not_gst_registered"],
  V3: ["gstin", "not_gst_registered"],
  V4: ["pan", "country"],
  V5: ["pan", "entity_type"],
  V6: ["pan", "legal_name", "doc:pan_card"],
  V7: ["ifsc"],
  V8: ["ifsc", "doc:bank_proof"],
  V9: ["contact_email", "entity_type"],
  V10: ["tax_id", "country"],
  V11: ["iban", "country"],
  X1: ["gstin", "pan", "doc:gst_certificate", "doc:pan_card"],
  X2: ["gstin", "doc:gst_certificate"],
  X3: ["pan", "doc:pan_card"],
  X4: ["gstin", "state", "doc:gst_certificate"],
  X5: ["legal_name", "trade_name", "entity_type", "account_holder", "doc:gst_certificate", "doc:pan_card", "doc:bank_proof"],
  X6: ["pan", "doc:gst_certificate", "doc:pan_card"],
  "X6.entity": ["entity_type", "doc:gst_certificate"],
  X7: ["ifsc", "state"],
  X8: ["account_number", "ifsc", "doc:bank_proof"],
};

/** What a FIXABLE check asks the vendor to change (the resubmit page shows only these). */
export const CHECK_ASKS: Record<string, { fields?: string[]; slot?: string }> = {
  V1: { fields: ["gstin"] },
  V2: { fields: ["gstin"] },
  V3: { fields: ["gstin"] },
  X4: { fields: ["state", "gstin"] },
  V4: { fields: ["pan"] },
  V5: { fields: ["entity_type"] },
  V7: { fields: ["ifsc"] },
  V10: { fields: ["tax_id"] },
  V11: { fields: ["iban"] },
  X5: { fields: ["legal_name", "trade_name"] },
};

/** Check id → the inputs it depends on; checks per document ("D2.pan_card", "E.bank_proof") depend on their slot. */
export function inputsOf(checkId: string): string[] | null {
  if (CHECK_INPUTS[checkId]) return CHECK_INPUTS[checkId];
  const m = checkId.match(/^(?:D0|D2|D3|D4|D5|D6|E|intake\.file)\.(.+)$/);
  return m ? [`doc:${m[1]}`] : null;
}

/** True when nothing a check reads changed, so its previous result still holds. */
export function unaffected(checkId: string, changed: Set<string>): boolean {
  const inputs = inputsOf(checkId);
  return !!inputs && inputs.every((i) => !changed.has(i));
}

/** The items a set of FIXABLE results asks for: fields to retype and document slots to re-upload. */
export function askedItems(reasons: { checkId: string; class: string }[], missingSlots: string[] = []) {
  const fields = new Set<string>();
  const slots = new Set<string>(missingSlots);
  for (const r of reasons) {
    if (r.class !== "FIXABLE") continue;
    const a = CHECK_ASKS[r.checkId];
    if (a?.fields) a.fields.forEach((f) => fields.add(f));
    const doc = r.checkId.match(/^D[234]\.(.+)$/);
    if (doc) slots.add(doc[1]);
  }
  return { fields: [...fields], slots: [...slots] };
}
