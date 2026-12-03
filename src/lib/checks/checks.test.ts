// Required unit tests from SPEC.md §5 with injected extractions: no OCR or AI call, so they're deterministic.
// U-EV (evidence strength), U-AC (account-number ladder / X8), U-IN-3..6 (M7), plus D2/D3/V5 basics.
import { describe, expect, it } from "vitest";
import { decide } from "@/lib/decision/engine";
import type { Field, Method } from "@/lib/extract/fields";
import { DEFAULT_PARAMS } from "@/lib/rules/params";
import { STATUS } from "@/lib/status";
import { X1, X2, X3, X5, X6, X8, effectiveRecord } from "./crossref";
import { D2, D3 } from "./documents";
import { M7 } from "./master";
import type { CheckContext, CheckResult, DocView, TypedForm } from "./types";
import { V5 } from "./validation";

const f = (value: string, method: Method = "text_layer"): Field => ({ value, found: true, confidence: method === "text_layer" ? 1 : 0.8, method });

function doc(slot: string, type: string, fields: Record<string, Field>, method: Method = "text_layer"): DocView {
  return {
    id: slot,
    slot,
    filename: `${slot}.pdf`,
    sha256: slot,
    mime: "application/pdf",
    read: { method, classification: { type: type as never, score: 9, scores: {}, matched: [] }, extractedAs: type as never, fields, ms: 1 },
  };
}

// Greenleaf (F5 data): PAN card exact AAQFG3398B.
const greenleaf: TypedForm = {
  legal_name: "Greenleaf Facility Services LLP",
  trade_name: "",
  entity_type: "LLP",
  country: "India",
  address_line: "Guindy",
  city: "Chennai",
  state: "Tamil Nadu",
  pincode: "600032",
  pan: "AAQFG3398B",
  gstin: "33AAQFG3398B1ZC",
  not_gst_registered: false,
  tax_id: "",
  account_holder: "Greenleaf Facility Services LLP",
  account_number: "50200061834471",
  ifsc: "HDFC0000184",
  iban: "",
  swift: "",
  contact_name: "A",
  contact_email: "accounts@greenleaf.example",
  contact_phone: "1",
  msme_registered: false,
  udyam_number: "",
  note_to_procurement: "",
};

function ctx(over: Partial<TypedForm>, docs: DocView[]): CheckContext {
  return {
    submissionType: "new",
    form: { ...greenleaf, ...over },
    docs,
    ifsc: { HDFC0000184: { ifsc: "HDFC0000184", bank: "HDFC Bank", branch: "BANGALORE - INDIRA NAGAR", city: "BANGALORE", state: "KARNATAKA", source: "directory" } },
    ifscUnreachable: [],
    params: { ...DEFAULT_PARAMS, auto_approve: "on" },
    ruleSetVersion: 2,
    invite: { contactEmail: "accounts@greenleaf.example", contactName: "A" },
    vendor: null,
    master: [],
    accountHmacs: [],
    isFixture: false,
    now: new Date("2026-12-01T00:00:00Z"),
  };
}

const gst = (gstin: string, method: Method = "text_layer") =>
  doc("gst_certificate", "gst_certificate", { gstin: f(gstin, method), legal_name: f("GREENLEAF FACILITY SERVICES LLP", method), constitution_of_business: f("Limited Liability Partnership", method) }, method);
const pan = () => doc("pan_card", "pan_card", { pan: f("AAQFG3398B"), name: f("GREENLEAF FACILITY SERVICES LLP") });
const cheque = (acct: string, method: Method = "ocr", ifsc = "HDFC0000184") =>
  doc("bank_proof", "cheque", { account_number: f(acct, method), ifsc: f(ifsc, method), account_holder: f("GREENLEAF FACILITY SERVICES LLP", method) }, method);

/** Cross-reference + decision for a context (the engine sees exactly what the pipeline would store). */
function run(c: CheckContext) {
  const first = [X1(c), X2(c), X3(c)];
  const { corrections } = effectiveRecord(c, [...first, X5(c)]);
  const checks: CheckResult[] = [...first, X5(c), X6(c), X8(c)];
  const d = decide({ checks, corrections, autoApprove: "on", hasSponsor: true, submissionType: "new", ruleSetVersion: 2, codeSha: "test" });
  return { checks: Object.fromEntries(checks.map((x) => [x.checkId, x])), d, corrections };
}

describe("evidence strength (U-EV)", () => {
  it("U-EV-1: OCR misread of the certificate GSTIN → UNCONFIRMED, not overwritten, never IDENTITY", () => {
    const r = run(ctx({}, [gst("33AAQFG0998B1ZC", "ocr"), pan(), cheque("50200061834471")]));
    expect(r.checks.X2.status).toBe("warn");
    expect(r.checks.X2.class).toBe("UNCONFIRMED");
    expect(r.checks.X2.tasks?.[0].kind).toBe("confirm_value");
    expect(r.corrections.find((c) => c.field === "gstin")).toBeUndefined();
    expect(r.checks.X1.class).not.toBe("IDENTITY");
    expect(r.d.status).toBe(STATUS.pendingInternal);
  });
  it("U-EV-2: same with an AI read", () => {
    const r = run(ctx({}, [gst("33AAQFG0998B1ZC", "ai_fallback"), pan(), cheque("50200061834471")]));
    expect(r.checks.X2.class).toBe("UNCONFIRMED");
    expect(r.d.status).toBe(STATUS.pendingInternal);
  });
  it("U-EV-3: exact (text layer) certificate disagrees → record corrected; X1 IDENTITY → Rejected", () => {
    const r = run(ctx({}, [gst("33AAQFG0998B1ZC"), pan(), cheque("50200061834471")]));
    expect(r.checks.X2.status).toBe("info");
    expect(r.corrections).toContainEqual(expect.objectContaining({ field: "gstin", to: "33AAQFG0998B1ZC" }));
    expect(r.checks.X1.class).toBe("IDENTITY");
    expect(r.d.status).toBe(STATUS.rejected);
  });
  it("U-EV-4 (F5b): typo that passes the checksum, exact certificate → corrected, X1 PASS → Approved", () => {
    const r = run(ctx({ gstin: "33AAQFG0998B1ZC" }, [gst("33AAQFG3398B1ZC"), pan(), cheque("50200061834471")]));
    expect(r.checks.X2.status).toBe("info");
    expect(r.checks.X1.status).toBe("pass");
    expect(r.d.status).toBe(STATUS.approved);
  });
  it("U-EV-5: OCR read equal to the typed value → corroborated PASS → Approved, no task", () => {
    const r = run(ctx({}, [gst("33AAQFG3398B1ZC", "ocr"), pan(), cheque("50200061834471")]));
    expect(r.checks.X2.status).toBe("pass");
    expect(r.d.status).toBe(STATUS.approved);
    expect(r.d.tasks.filter((t) => t.kind === "confirm_value")).toEqual([]);
  });
});

describe("account-number ladder (U-AC)", () => {
  const typed = "50200061834471";
  it("U-AC-1: OCR = typed → X8 PASS (corroborated)", () => {
    expect(X8(ctx({}, [cheque(typed)])).status).toBe("pass");
  });
  it("U-AC-3/4: OCR ≠ typed (no AI yet) → UNCONFIRMED + confirm_value; internal review", () => {
    const r = run(ctx({}, [gst("33AAQFG3398B1ZC"), pan(), cheque("50200061884471")]));
    expect(r.checks.X8.class).toBe("UNCONFIRMED");
    expect(r.checks.X8.tasks?.[0].kind).toBe("confirm_value");
    expect(r.d.status).toBe(STATUS.pendingInternal);
  });
  it("U-AC-7 (F9): digital bank letter ≠ typed → RISK directly, no task", () => {
    const x = X8(ctx({}, [cheque("50200061834417", "text_layer")]));
    expect(x.status).toBe("fail");
    expect(x.class).toBe("RISK");
    expect(x.tasks).toBeUndefined();
  });
  it("U-AC-8: the extracted value never overwrites the typed account number", () => {
    const c = ctx({}, [cheque("50200061834417", "text_layer")]);
    const { record } = effectiveRecord(c, [X8(c)]);
    expect(record.account_number).toBe(typed);
  });
  it("U-AC-9: exact proof IFSC ≠ typed IFSC, same account → RISK, neither overwritten", () => {
    const x = X8(ctx({}, [cheque(typed, "text_layer", "HDFC0001755")]));
    expect(x.class).toBe("RISK");
    expect(x.corrections).toBeUndefined();
  });
});

describe("M7 — submitter vs invited contact (U-IN-3..6)", () => {
  const m7 = (invited: string, submitter: string) =>
    M7({ ...ctx({ contact_email: submitter }, []), invite: { contactEmail: invited, contactName: "x" } });
  it("U-IN-3 same address → PASS", () => expect(m7("finance@brightprint.in", "finance@brightprint.in").status).toBe("pass"));
  it("U-IN-4 same domain, other mailbox → WARN", () => expect(m7("finance@brightprint.in", "accounts@brightprint.in").status).toBe("warn"));
  it("U-IN-5 lookalike domain → RISK", () => expect(m7("finance@brightprint.in", "finance@brightprint-in.com").class).toBe("RISK"));
  it("U-IN-6 free mail needs an exact match → RISK", () => expect(m7("rakesh.sharma@gmail.com", "sharmatraders@gmail.com").class).toBe("RISK"));
});

describe("documents and typed values", () => {
  it("D2: a PAN card in the GST certificate slot → FIXABLE ask", () => {
    const d = { ...pan(), slot: "gst_certificate" };
    const r = D2(d);
    expect(r.class).toBe("FIXABLE");
    expect(r.ask).toMatch(/PAN card/);
    expect(r.ask).toContain("your GST registration certificate"); // acronyms keep their capitals mid-sentence
    expect(D2({ ...pan(), slot: "bank_proof" }).ask).toContain("your cancelled cheque or bank letter");
  });
  it("D3: OCR found nothing and the image is fine → a person enters it (UNREADABLE), not the vendor", () => {
    const d = doc("bank_proof", "cheque", { account_number: { value: null, found: false, confidence: 0, method: "ocr", note: "x" }, ifsc: f("HDFC0000184", "ocr") }, "ocr");
    d.read!.ocr = { words: 40, meanConfidence: 80, ms: 1, pages: 1 };
    const r = D3(d, ctx({}, [d]));
    expect(r.class).toBe("UNREADABLE");
    expect(r.tasks?.[0].kind).toBe("data_entry");
  });
  it("V5: two typed values that disagree are a question (FIXABLE), never IDENTITY", () => {
    const r = V5(ctx({ entity_type: "Private Limited" }, []));
    expect(r.class).toBe("FIXABLE");
  });
});
