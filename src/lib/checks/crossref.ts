// Stage 5 — cross-reference X1–X8 (SPEC.md §4, DECISIONS #1, #2, #3).
// Typed values are claims; documents are evidence. IDENTITY only ever comes from two documents disagreeing,
// on exact or corroborated values. A recognised (OCR/AI) value that isn't corroborated can confirm or ask,
// never contradict: it raises an UNCONFIRMED confirm_value task instead.
import { strengthOf, type Field } from "@/lib/extract/fields";
import { gstinChecksumOk, gstinState, panInGstin, stateCodeFor } from "@/lib/validators/gstin";
import { PAN_HOLDER_TYPES } from "@/lib/validators/pan";
import { compareNames, normaliseName } from "@/lib/validators/text";
import { docFor, fieldOf, isIndia, mask, type CheckContext, type CheckResult, type Correction } from "./types";

const skip = (checkId: string, title: string, why: string): CheckResult => ({ checkId, status: "skipped", title, explanation: why });
const methodLabel = (f: Field) => ({ text_layer: "PDF text layer", ocr: "OCR", ai_fallback: "AI fallback", human: "a person" })[f.method];

/** Exact, or recognised and equal (after normalisation) to an independent value (DECISIONS #2). */
function isStrong(f: Field, independent: (string | null | undefined)[], eq: (a: string, b: string) => boolean = (a, b) => a === b): { strong: boolean; why: string } {
  if (strengthOf(f.method) === "exact") return { strong: true, why: `exact (${methodLabel(f)})` };
  const hit = independent.find((v) => v && eq(v, f.value!));
  return hit ? { strong: true, why: `recognised by ${methodLabel(f)}, corroborated by an independent source` } : { strong: false, why: `recognised by ${methodLabel(f)}, not corroborated` };
}

const confirmTask = (field: string, typed: string, read: string, docSlot: string, method: string) => ({
  kind: "confirm_value" as const,
  title: `Vendor typed ${typed}, the ${docSlot.replaceAll("_", " ")} reads ${read} — which is right?`,
  payload: { field, typed, read, slot: docSlot, method },
});

const BANK_CHANGE = "Bank change: no identity documents; the vendor's identity comes from the vendor master.";

export function X1(ctx: CheckContext): CheckResult {
  const t = "PAN in the certificate's GSTIN = PAN on the PAN card";
  if (ctx.submissionType === "bank_change") return skip("X1", t, BANK_CHANGE);
  const g = fieldOf(docFor(ctx, "gst_certificate"), "gstin");
  const p = fieldOf(docFor(ctx, "pan_card"), "pan");
  if (!g || !p) return skip("X1", t, "Skipped: needs a readable GST certificate and PAN card (D1/D3 ask for anything missing).");
  const embedded = panInGstin(g.value!);
  const gs = isStrong(g, [ctx.form.gstin]);
  const ps = isStrong(p, [ctx.form.pan]);
  const ev = { certificateGstin: g.value, panInGstin: embedded, panCard: p.value, certificate: gs.why, panCardRead: ps.why };
  if (embedded === p.value)
    return { checkId: "X1", status: "pass", title: t, explanation: `Both documents name the same taxpayer: ${embedded}.`, evidence: ev };
  if (gs.strong && ps.strong)
    return {
      checkId: "X1",
      status: "fail",
      class: "IDENTITY",
      title: t,
      explanation: `The GST certificate is registered under PAN ${embedded}, but the PAN card is ${p.value}. Certificate: ${gs.why}; PAN card: ${ps.why} — so this isn't a misread.`,
      evidence: ev,
    };
  return {
    checkId: "X1",
    status: "warn",
    class: "UNCONFIRMED",
    title: t,
    explanation: `The documents seem to disagree (${embedded} vs ${p.value}), but at least one value is an uncorroborated OCR/AI read, which can't fire IDENTITY. A person checks the image.`,
    evidence: ev,
    tasks: [confirmTask(gs.strong ? "pan" : "gstin", gs.strong ? ctx.form.pan : ctx.form.gstin, gs.strong ? p.value! : g.value!, gs.strong ? "pan_card" : "gst_certificate", gs.strong ? p.method : g.method)],
  };
}

function typedVsDoc(ctx: CheckContext, id: "X2" | "X3", field: "gstin" | "pan", slot: "gst_certificate" | "pan_card", docField: string, label: string): CheckResult {
  const t = `Typed ${label} = ${label} on the ${slot === "gst_certificate" ? "GST certificate" : "PAN card"}`;
  if (ctx.submissionType === "bank_change") return skip(id, t, BANK_CHANGE);
  if (!isIndia(ctx) || (field === "gstin" && ctx.form.not_gst_registered)) return skip(id, t, `No ${label} on this submission.`);
  const d = fieldOf(docFor(ctx, slot), docField);
  const typed = ctx.form[field];
  if (!d) return skip(id, t, `No usable ${label} on the document; the typed value stands on its own validators (${field === "gstin" ? "V1–V3" : "V4"}).`);
  const ev = { typed, onDocument: d.value, method: d.method };
  if (d.value === typed) return { checkId: id, status: "pass", title: t, explanation: `Same value (${typed})${strengthOf(d.method) === "recognised" ? "; the read is corroborated by the typed value" : ""}.`, evidence: ev };
  if (strengthOf(d.method) === "exact")
    return {
      checkId: id,
      status: "info",
      title: t,
      explanation: `The document is evidence, the typed value is a claim (DECISIONS #1). You entered ${typed}; the document shows ${d.value} — the record uses the document's value.`,
      evidence: ev,
      corrections: [{ field, from: typed, to: d.value!, source: `${slot} (${methodLabel(d)})` }],
    };
  return {
    checkId: id,
    status: "warn",
    class: "UNCONFIRMED",
    title: t,
    explanation: `The ${methodLabel(d)} read ${d.value}, the vendor typed ${typed}. An uncorroborated read can't overwrite a typed value; a person decides which is right.`,
    evidence: ev,
    tasks: [confirmTask(field, typed, d.value!, slot, d.method)],
  };
}

export const X2 = (ctx: CheckContext) => typedVsDoc(ctx, "X2", "gstin", "gst_certificate", "gstin", "GSTIN");
export const X3 = (ctx: CheckContext) => typedVsDoc(ctx, "X3", "pan", "pan_card", "pan", "PAN");

/** The record after document corrections (X2, X3, X5, X6.entity), used by Stage 6 and the decision. */
export function effectiveRecord(ctx: CheckContext, results: CheckResult[]) {
  const rec = { ...ctx.form } as Record<string, unknown>;
  const corrections: Correction[] = results.flatMap((r) => r.corrections ?? []);
  for (const c of corrections) rec[c.field] = c.to;
  return { record: rec as CheckContext["form"], corrections };
}

export function X4(ctx: CheckContext, effectiveGstin: string): CheckResult {
  const t = "GSTIN state = address state";
  if (ctx.submissionType === "bank_change") return skip("X4", t, BANK_CHANGE);
  if (!isIndia(ctx) || !effectiveGstin || !gstinChecksumOk(effectiveGstin)) return skip("X4", t, "Skipped: no valid GSTIN.");
  const g = effectiveGstin.slice(0, 2);
  const a = stateCodeFor(ctx.form.state);
  if (!a) return skip("X4", t, `Address state “${ctx.form.state}” isn't a recognised state name.`);
  const ok = g === a;
  return {
    checkId: "X4",
    status: ok ? "pass" : "warn",
    class: ok ? null : "FIXABLE",
    title: t,
    explanation: ok
      ? `Both ${gstinState(effectiveGstin)}.`
      : `GSTIN is registered in ${gstinState(effectiveGstin)}, the address is in ${ctx.form.state}. A company can hold one GSTIN per state, so this is a question, not a red flag.`,
    evidence: { gstinState: gstinState(effectiveGstin), addressState: ctx.form.state },
    ask: ok ? undefined : `Your GSTIN is registered in ${gstinState(effectiveGstin)}, but your address is in ${ctx.form.state}. Please confirm the state you'll invoice from, and send that state's GSTIN if it's different.`,
  };
}

export function X5(ctx: CheckContext): CheckResult {
  const t = "Names agree across the form and documents";
  const p = ctx.params;
  const cert = docFor(ctx, "gst_certificate");
  const gstLegal = fieldOf(cert, "legal_name");
  const gstTrade = fieldOf(cert, "trade_name");
  const panName = fieldOf(docFor(ctx, "pan_card"), "name");
  const proofHolder = fieldOf(docFor(ctx, "bank_proof"), "account_holder");
  const constitution = fieldOf(cert, "constitution_of_business");
  const sim = (a: string | null | undefined, b: string | null | undefined) => (a && b ? compareNames(a, b, p.name_match, p.name_near) : null);
  const nameEq = (a: string, b: string) => sim(a, b)?.verdict === "match";

  const holder = proofHolder?.value ?? ctx.form.account_holder;
  const holderStrength = proofHolder ? isStrong(proofHolder, [ctx.form.account_holder], nameEq) : { strong: false, why: "typed (no holder read from the proof)" };
  const ev: Record<string, unknown> = {
    [ctx.submissionType === "bank_change" ? "vendorMasterLegalName" : "formLegalName"]: ctx.form.legal_name,
    gstLegalName: gstLegal?.value ?? null,
    gstTradeName: gstTrade?.value ?? null,
    panCardName: panName?.value ?? null,
    bankHolder: holder,
    bankHolderSource: proofHolder ? `${proofHolder.method}; ${holderStrength.why}` : "typed",
  };

  // Explained mismatch: a proprietorship's bank account and PAN are in the proprietor's own name (SPEC.md §4).
  if (
    ctx.form.entity_type === "Proprietorship" &&
    constitution?.value === "Proprietorship" &&
    gstLegal &&
    gstTrade?.value &&
    sim(holder, gstLegal.value)?.verdict === "match" &&
    (!panName || sim(panName.value, gstLegal.value)?.verdict === "match") &&
    sim(ctx.form.legal_name, gstTrade.value)?.verdict === "match"
  ) {
    const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const corrections: Correction[] = [];
    if (normaliseName(ctx.form.legal_name) !== normaliseName(gstLegal.value!))
      corrections.push({ field: "legal_name", from: ctx.form.legal_name, to: title(gstLegal.value!), source: "GST certificate legal name (proprietor)" });
    if (normaliseName(ctx.form.trade_name || "") !== normaliseName(gstTrade.value!))
      corrections.push({ field: "trade_name", from: ctx.form.trade_name || "(blank)", to: title(gstTrade.value!), source: "GST certificate trade name" });
    return {
      checkId: "X5",
      status: "info",
      title: t,
      explanation: `Explained mismatch: the bank account is in the proprietor's name, which is normal for a proprietorship. The form's “${ctx.form.legal_name}” is the trade name; the legal name is the proprietor, ${title(gstLegal.value!)}. Record corrected.`,
      evidence: { ...ev, rule: "proprietorship: holder ≈ GST legal ≈ PAN name, form name ≈ GST trade name" },
      corrections,
    };
  }

  const comparisons: { against: string; value: string; field: Field | null; verdict: string; score: number }[] = [];
  for (const [label, f] of [
    ["GST legal name", gstLegal],
    ["PAN card name", panName],
  ] as const) {
    const s = sim(ctx.form.legal_name, f?.value);
    if (f && s) comparisons.push({ against: label, value: f.value!, field: f, verdict: s.verdict, score: s.score });
  }
  const hs = sim(ctx.form.legal_name, holder);
  if (hs) comparisons.push({ against: "bank account holder", value: holder, field: proofHolder, verdict: hs.verdict, score: hs.score });
  ev.comparisons = comparisons.map(({ against, value, verdict, score }) => ({ against, value, verdict, score }));

  const bad = comparisons.filter((c) => c.verdict === "mismatch");
  const near = comparisons.filter((c) => c.verdict === "near");
  if (!comparisons.length) return skip("X5", t, "No names to compare.");
  if (bad.length) {
    const weak = bad.filter((c) => c.field && strengthOf(c.field.method) === "recognised" && !(c.against === "bank account holder" && holderStrength.strong));
    if (weak.length === bad.length)
      return {
        checkId: "X5",
        status: "warn",
        class: "UNCONFIRMED",
        title: t,
        explanation: `The name “${ctx.form.legal_name}” differs from ${bad.map((b) => `${b.against} “${b.value}”`).join(", ")}, but those are uncorroborated OCR reads. A person checks before anyone is asked anything.`,
        evidence: ev,
        tasks: bad.map((b) => confirmTask("name", ctx.form.legal_name, b.value, b.against.includes("holder") ? "bank_proof" : "pan_card", b.field?.method ?? "typed")),
      };
    return {
      checkId: "X5",
      status: "fail",
      class: "FIXABLE",
      title: t,
      explanation: `Rule: Jaro-Winkler ≥ ${p.name_match} is a match, < ${p.name_near} a mismatch. “${ctx.form.legal_name}” doesn't match ${bad.map((b) => `${b.against} “${b.value}” (${b.score})`).join(", ")}.`,
      evidence: ev,
      ask: `The legal name you entered (“${ctx.form.legal_name}”) doesn't match the name on your ${bad.map((b) => b.against.replace("GST legal name", "GST certificate").replace("PAN card name", "PAN card").replace("bank account holder", "bank account")).join(" and ")} (“${bad[0].value}”). Please enter your legal name exactly as on your PAN, or explain the difference.`,
    };
  }
  if (near.length)
    return {
      checkId: "X5",
      status: "warn",
      title: t,
      explanation: `Close but not identical: ${near.map((n) => `${n.against} “${n.value}” (${n.score})`).join(", ")}. Shown to the reviewer.`,
      evidence: ev,
    };
  return { checkId: "X5", status: "pass", title: t, explanation: `All names match after normalisation (${comparisons.map((c) => c.against).join(", ")}).`, evidence: ev };
}

const CONSTITUTION_PAN: Record<string, string[]> = {
  Proprietorship: ["P"],
  Partnership: ["F"],
  "Limited Liability Partnership": ["F"],
  "Private Limited Company": ["C"],
  "Public Limited Company": ["C"],
  "Foreign Company": ["C"],
  Trust: ["T"],
  "Hindu Undivided Family": ["H"],
  "Society/Club/AOP": ["A", "B"],
  "Government Department": ["G"],
  "Local Authority": ["L"],
};
const CONSTITUTION_ENTITY: Record<string, string> = {
  Proprietorship: "Proprietorship",
  Partnership: "Partnership",
  "Limited Liability Partnership": "LLP",
  "Private Limited Company": "Private Limited",
  "Public Limited Company": "Public Limited",
  "Foreign Company": "Foreign company",
  Trust: "Trust",
};

export function X6(ctx: CheckContext): CheckResult {
  const t = "Certificate's constitution matches the PAN card's holder type";
  if (ctx.submissionType === "bank_change") return skip("X6", t, BANK_CHANGE);
  const c = fieldOf(docFor(ctx, "gst_certificate"), "constitution_of_business");
  const p = fieldOf(docFor(ctx, "pan_card"), "pan");
  if (!c || !p) return skip("X6", t, "Skipped: needs a single, unambiguous constitution on the certificate and a readable PAN card (DECISIONS #9).");
  const want = CONSTITUTION_PAN[c.value!];
  if (!want) return skip("X6", t, `Constitution “${c.value}” has no single PAN holder type.`);
  const holder = p.value![3];
  const ev = { constitution: c.value, panCard: p.value, holderType: `${holder} (${PAN_HOLDER_TYPES[holder]})`, constitutionMethod: c.method, panMethod: p.method };
  if (want.includes(holder)) return { checkId: "X6", status: "pass", title: t, explanation: `${c.value} ↔ PAN holder type ${holder}.`, evidence: ev };
  const cs = isStrong(c, []);
  const ps = isStrong(p, [ctx.form.pan]);
  if (cs.strong && ps.strong)
    return {
      checkId: "X6",
      status: "fail",
      class: "IDENTITY",
      title: t,
      explanation: `The certificate says ${c.value}, but the PAN card is a ${PAN_HOLDER_TYPES[holder].toLowerCase()} PAN (${holder}). Two documents contradict each other about what this entity is.`,
      evidence: ev,
    };
  return {
    checkId: "X6",
    status: "warn",
    class: "UNCONFIRMED",
    title: t,
    explanation: `Constitution ${c.value} vs PAN holder type ${holder} disagree, but a value is an uncorroborated read; a person checks.`,
    evidence: ev,
    tasks: [confirmTask("constitution_of_business", ctx.form.entity_type, c.value!, "gst_certificate", c.method)],
  };
}

/** Typed entity type vs the certificate's constitution: the document wins when exact (DECISIONS #1). */
export function X6entity(ctx: CheckContext): CheckResult {
  const t = "Typed entity type = certificate's constitution";
  if (ctx.submissionType === "bank_change") return skip("X6.entity", t, BANK_CHANGE);
  const c = fieldOf(docFor(ctx, "gst_certificate"), "constitution_of_business");
  const mapped = c ? CONSTITUTION_ENTITY[c.value!] : undefined;
  if (!c || !mapped) return skip("X6.entity", t, "No constitution on the certificate that maps to an entity type.");
  if (mapped === ctx.form.entity_type) return { checkId: "X6.entity", status: "pass", title: t, explanation: `Both ${mapped}.`, evidence: { typed: ctx.form.entity_type, certificate: c.value } };
  if (strengthOf(c.method) === "exact")
    return {
      checkId: "X6.entity",
      status: "info",
      title: t,
      explanation: `You chose ${ctx.form.entity_type}; the certificate says ${c.value}. The record uses the certificate.`,
      evidence: { typed: ctx.form.entity_type, certificate: c.value },
      corrections: [{ field: "entity_type", from: ctx.form.entity_type, to: mapped, source: "GST certificate constitution" }],
    };
  return {
    checkId: "X6.entity",
    status: "warn",
    class: "UNCONFIRMED",
    title: t,
    explanation: `Typed ${ctx.form.entity_type}, certificate read (${c.method}) ${c.value}; a person confirms.`,
    evidence: { typed: ctx.form.entity_type, certificate: c.value },
    tasks: [confirmTask("entity_type", ctx.form.entity_type, c.value!, "gst_certificate", c.method)],
  };
}

export function X7(ctx: CheckContext): CheckResult {
  const t = "Bank branch state vs vendor state";
  const rec = ctx.ifsc[ctx.form.ifsc];
  if (!isIndia(ctx) || !rec) return skip("X7", t, "No IFSC record.");
  const b = stateCodeFor(rec.state);
  const v = stateCodeFor(ctx.form.state);
  if (!b || !v) return skip("X7", t, `Can't compare states (“${rec.state ?? "none"}” / “${ctx.form.state}”).`);
  const same = b === v;
  const change = ctx.submissionType === "bank_change";
  return {
    checkId: "X7",
    status: same ? "pass" : change ? "warn" : "info",
    title: t,
    explanation: same ? `Branch and vendor are both in ${ctx.form.state}.` : `Branch in ${rec.state}, vendor in ${ctx.form.state}. ${change ? "Worth a look on a bank change." : "Common for new vendors; noted only."}`,
    evidence: { branchState: rec.state, vendorState: ctx.form.state, branch: rec.branch },
  };
}

/**
 * X8 — typed (IFSC, account number) pair vs the pair on the bank proof (DECISIONS #3, #4). The account number
 * was typed twice, so a disagreement with an exact proof isn't a typo: RISK. Neither value ever overwrites the other.
 */
export function X8(ctx: CheckContext): CheckResult {
  const t = "Typed bank account = account on the bank proof";
  const proof = docFor(ctx, "bank_proof");
  const acct = fieldOf(proof, "account_number");
  // A foreign proof's second half of the payment destination is the IBAN, not an IFSC.
  const ifsc = isIndia(ctx) ? fieldOf(proof, "ifsc") : fieldOf(proof, "iban");
  const typedRouting = isIndia(ctx) ? ctx.form.ifsc : ctx.form.iban.replace(/\s+/g, "").toUpperCase();
  const typedAcct = ctx.form.account_number;
  if (!acct) return skip("X8", t, "No account number read from the proof yet (D3 routes it to a person).");
  const ev: Record<string, unknown> = {
    typedAccount: mask(typedAcct),
    proofAccount: mask(acct.value!),
    [isIndia(ctx) ? "typedIfsc" : "typedIban"]: typedRouting || null,
    [isIndia(ctx) ? "proofIfsc" : "proofIban"]: ifsc?.value ?? null,
    method: acct.method,
  };
  const acctSame = acct.value === typedAcct;
  const ifscSame = !ifsc || !typedRouting || ifsc.value === typedRouting;
  if (acctSame && ifscSame)
    return {
      checkId: "X8",
      status: "pass",
      title: t,
      explanation: `The proof shows the same account (${mask(typedAcct)}) and IFSC${strengthOf(acct.method) === "recognised" ? "; the OCR read is corroborated by the double-typed number" : ""}.`,
      evidence: ev,
    };
  const exactAcct = strengthOf(acct.method) === "exact";
  const exactIfsc = !!ifsc && strengthOf(ifsc.method) === "exact";
  if ((!acctSame && exactAcct) || (!ifscSame && exactIfsc))
    return {
      checkId: "X8",
      status: "fail",
      class: "RISK",
      title: t,
      explanation: `${!acctSame ? `The account typed twice (${mask(typedAcct)}) and the one on the proof (${mask(acct.value!)}) differ` : `The typed ${isIndia(ctx) ? "IFSC" : "IBAN"} ${typedRouting} and the proof's ${ifsc!.value} differ`}, and the proof's value is exact (${methodLabel(!acctSame ? acct : ifsc!)}). A number typed twice isn't a typo, and the system won't pick between the number we'd pay and the bank's own document.`,
      evidence: ev,
    };
  return {
    checkId: "X8",
    status: "warn",
    class: "UNCONFIRMED",
    title: t,
    explanation: `The ${methodLabel(acct)} read of the proof disagrees with the typed ${!acctSame ? "account number" : "IFSC"}. The AI rung (fixtures only) arrives on Day 4; a person looks at the image beside the typed value. Nothing is overwritten.`,
    evidence: ev,
    tasks: [
      {
        kind: "confirm_value",
        title: `Does the bank proof show account ${mask(typedAcct)}?`,
        payload: { field: !acctSame ? "account_number" : "ifsc", typedMasked: mask(typedAcct), readMasked: mask(acct.value!), slot: "bank_proof", method: acct.method },
      },
    ],
  };
}
