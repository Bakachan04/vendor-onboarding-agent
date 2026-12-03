// The decision engine (SPEC.md §5): a pure function over check results. Same inputs, same outcome.
// Order: IDENTITY → Rejected; RISK → security review; UNREADABLE/UNCONFIRMED → internal review;
// FIXABLE → awaiting vendor; else Approved (or awaiting sign-off in shadow mode, or when no employee sponsored
// the vendor: the missing vouch is replaced by a person's sign-off, never skipped).
// Summaries are templates over the results: no AI call, nothing invented.
import type { CheckResult, Correction, TaskSpec } from "@/lib/checks/types";
import { STATUS } from "@/lib/status";

/** "GSTIN checksum" keeps its capitals mid-sentence; "Names agree" becomes "names agree". */
const inSentence = (t: string) => (/^[A-Z]{2}/.test(t) ? t : t[0].toLowerCase() + t.slice(1));

export type DecisionInput = {
  checks: CheckResult[];
  corrections: Correction[];
  autoApprove: "shadow" | "on";
  /** False when procurement sourced the vendor with no individual sponsor: never auto-approved. */
  hasSponsor: boolean;
  submissionType: "new" | "bank_change";
  ruleSetVersion: number;
  codeSha: string;
};

export type Decision = {
  status: string;
  summary: string;
  nextAction: string;
  reasons: { checkId: string; class: string; title: string; explanation: string }[];
  asks: { checkId: string; text: string }[];
  notes: { checkId: string; status: string; title: string; explanation: string }[];
  corrections: Correction[];
  notChecked: { checkId: string; title: string; stubUntil?: string }[];
  tasks: (TaskSpec & { sourceCheckIds: string[] })[];
  riskScore: number;
  badges: string[];
  provenance: string;
};

// A typed value that a document corrected no longer needs the vendor's attention (F5b, DECISIONS #1).
const CHECK_FIELD: Record<string, string> = { V1: "gstin", V2: "gstin", V3: "gstin", V4: "pan", V5: "pan" };

const WEIGHT = { IDENTITY: 50, RISK: 40, UNREADABLE: 10, UNCONFIRMED: 10, FIXABLE: 15, warn: 8 };

export function decide(input: DecisionInput): Decision {
  const corrected = new Set(input.corrections.map((c) => c.field));
  const checks = input.checks.map((c) =>
    c.class === "FIXABLE" && CHECK_FIELD[c.checkId] && corrected.has(CHECK_FIELD[c.checkId])
      ? { ...c, status: "info" as const, class: null, ask: undefined, explanation: `${c.explanation} Superseded: the record now uses the value from the document.` }
      : c,
  );
  const flagged = (cls: string) => checks.filter((c) => (c.status === "fail" || c.status === "warn") && c.class === cls);
  const identity = flagged("IDENTITY");
  const risk = flagged("RISK");
  const internal = [...flagged("UNREADABLE"), ...flagged("UNCONFIRMED")];
  const fixable = flagged("FIXABLE");
  const notes = checks.filter((c) => c.status === "info" || (c.status === "warn" && !c.class)).map((c) => ({ checkId: c.checkId, status: c.status, title: c.title, explanation: c.explanation }));
  const notChecked = checks.filter((c) => c.status === "stub").map((c) => ({ checkId: c.checkId, title: c.title, stubUntil: c.stubUntil }));
  const reasonOf = (c: CheckResult) => ({ checkId: c.checkId, class: c.class ?? "", title: c.title, explanation: c.explanation });
  const tasksFrom = (cs: CheckResult[]) => cs.flatMap((c) => (c.tasks ?? []).map((t) => ({ ...t, sourceCheckIds: [c.checkId] })));

  const riskScore = Math.min(
    100,
    checks.reduce((s, c) => s + (c.status === "fail" || c.status === "warn" ? (c.class ? WEIGHT[c.class as keyof typeof WEIGHT] ?? 0 : WEIGHT.warn) : 0), 0),
  );
  const provenance = `Decided under rules v${input.ruleSetVersion}, code ${/^[0-9a-f]{40}$/.test(input.codeSha) ? input.codeSha.slice(0, 7) : input.codeSha}`;
  const base = { notes, corrections: input.corrections, notChecked, riskScore, provenance, asks: [] as Decision["asks"], badges: [] as string[] };
  const securityTask = (cs: CheckResult[]): Decision["tasks"][number] => ({
    kind: "security_review",
    title: "Security review",
    payload: {
      firstLine: "Do not use any phone number or email from this submission.",
      signals: cs.map((c) => `${c.checkId}: ${c.title}`),
      verify: "Call the invited contact (reached via the sponsor), or a public source (company website, MCA). Record the source you used.",
    },
    sourceCheckIds: cs.map((c) => c.checkId),
  });

  if (identity.length)
    return {
      ...base,
      status: STATUS.rejected,
      summary: `Rejected: the documents disagree about who this vendor is (${identity.map((c) => `${c.checkId}, ${inSentence(c.title)}`).join("; ")}). ${identity[0].explanation}`,
      nextAction: "A procurement user confirms the rejection with one click before the vendor is told (the notice is held until then).",
      reasons: identity.map(reasonOf),
      tasks: [{ kind: "signoff", title: "Confirm rejection before the vendor is notified", payload: { outcome: "rejected" }, sourceCheckIds: identity.map((c) => c.checkId) }],
    };
  if (risk.length)
    return {
      ...base,
      status: STATUS.pendingSecurity,
      summary: `Held for security review: ${risk.map((c) => `${c.checkId} (${inSentence(c.title)})`).join("; ")}. The requester gets nothing beyond the standard receipt.`,
      nextAction: "Procurement verifies through an independent contact source before anything changes. Do not use any phone number or email from this submission.",
      reasons: risk.map(reasonOf),
      tasks: [securityTask(risk)],
    };
  if (internal.length)
    return {
      ...base,
      status: STATUS.pendingInternal,
      summary: `A person needs to ${internal.some((c) => c.class === "UNREADABLE") ? "enter a value the automation couldn't read" : "confirm a value the automation read but couldn't corroborate"} (${internal.map((c) => c.checkId).join(", ")}). The vendor isn't asked for anything.`,
      nextAction: "Open the task, look at the document beside the value, and enter or pick the right one; dependent checks then re-run.",
      reasons: internal.map(reasonOf),
      tasks: tasksFrom(internal),
    };
  if (fixable.length)
    return {
      ...base,
      status: STATUS.pendingVendor,
      summary: `We need ${fixable.length === 1 ? "one thing" : `${fixable.length} things`} from the vendor: ${fixable.map((c) => inSentence(c.title)).join("; ")}.`,
      nextAction: "The vendor gets one email listing each item, with a one-time resubmit link.",
      reasons: fixable.map(reasonOf),
      // Typed values first (quickest to fix), then documents to upload — the order of the F5 email in SPEC.md §8.
      asks: fixable
        .filter((c) => c.ask)
        .sort((a, b) => Number(a.checkId.startsWith("D")) - Number(b.checkId.startsWith("D")))
        .map((c) => ({ checkId: c.checkId, text: c.ask! })),
      tasks: [],
    };

  const noSponsor = input.submissionType === "new" && !input.hasSponsor;
  const shadow = input.autoApprove === "shadow" || noSponsor;
  const tasks: Decision["tasks"] = [];
  if (shadow)
    tasks.push({
      kind: "signoff",
      title: noSponsor ? "Sign off the approval (no individual sponsor)" : "Sign off the approval",
      payload: { outcome: "approved", ...(noSponsor ? { reason: "No employee sponsored this vendor, so a person approves it instead of the rules alone." } : {}) },
      sourceCheckIds: [],
    });
  if (input.submissionType === "new")
    tasks.push({
      kind: "bank_verification",
      title: "Verify bank details before the first payment",
      payload: { firstLine: "Do not use any phone number or email from this submission.", status: "not_verified" },
      sourceCheckIds: ["X8"],
    });
  const badges = ["Not bank-verified"];
  if (noSponsor) badges.push("No individual sponsor");
  else if (!shadow) badges.push("Auto-approved");
  const correctionText = input.corrections.length ? ` Record corrected from the documents: ${input.corrections.map((c) => `${c.field.replaceAll("_", " ")} → ${c.to}`).join("; ")}.` : "";
  const noteText = notes.length ? ` ${notes.length} note${notes.length > 1 ? "s" : ""} for the reviewer.` : "";
  return {
    ...base,
    badges,
    status: shadow ? STATUS.awaitingSignoff : STATUS.approved,
    summary: `Every check that ran passed.${correctionText}${noteText}`,
    nextAction: shadow
      ? noSponsor
        ? "No employee sponsored this vendor, so a person signs off before anything goes to the vendor."
        : "A person signs off before anything goes to the vendor (shadow mode)."
      : "Verify the bank details by a call-back before the first payment (bank details aren't bank-verified).",
    reasons: [],
    tasks,
  };
}
