// A vendor with no individual sponsor (sourced by procurement) is never auto-approved: a clean run ends
// "Approved — awaiting sign-off" with a signoff task (DECISIONS #17). The invite form requires a sponsor
// unless "No individual sponsor" is ticked, and the reason is always required.
import { describe, expect, it } from "vitest";
import type { CheckResult } from "@/lib/checks/types";
import { inviteInput } from "@/lib/intake";
import { STATUS } from "@/lib/status";
import { decide } from "./engine";

const clean: CheckResult[] = [{ checkId: "X1", status: "pass", class: null, title: "Names agree", explanation: "ok" }];
const run = (hasSponsor: boolean, submissionType: "new" | "bank_change" = "new") =>
  decide({ checks: clean, corrections: [], autoApprove: "on", hasSponsor, submissionType, ruleSetVersion: 2, codeSha: "test" });

describe("no individual sponsor", () => {
  it("with a sponsor and auto-approval on, a clean run is Approved", () => {
    const d = run(true);
    expect(d.status).toBe(STATUS.approved);
    expect(d.tasks.some((t) => t.kind === "signoff")).toBe(false);
  });

  it("with no sponsor, the same clean run waits for a person's sign-off", () => {
    const d = run(false);
    expect(d.status).toBe(STATUS.awaitingSignoff);
    expect(d.tasks.find((t) => t.kind === "signoff")?.title).toMatch(/no individual sponsor/);
    expect(d.badges).toContain("No individual sponsor");
    expect(d.tasks.some((t) => t.kind === "bank_verification")).toBe(true);
  });

  it("bank changes aren't affected (the vendor is already in the master)", () => {
    expect(run(false, "bank_change").status).toBe(STATUS.approved);
  });
});

describe("invite form: sponsor", () => {
  const base = { sponsorReason: "Won the Q3 RFQ for packaging", vendorName: "Acme", contactName: "Priya", contactEmail: "p@example.com", contactSource: "quote", createdBy: "t" };

  it("needs a sponsor name unless 'No individual sponsor' is ticked", () => {
    const r = inviteInput.safeParse(base);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["sponsorName"]);
  });

  it("ticked: no name needed, stored as null; the reason is still required", () => {
    const r = inviteInput.safeParse({ ...base, noSponsor: "on", sponsorName: "ignored" });
    expect(r.success && r.data.sponsorName).toBe(null);
    expect(inviteInput.safeParse({ ...base, noSponsor: "on", sponsorReason: "" }).success).toBe(false);
  });

  it("with a name: stored as given", () => {
    const r = inviteInput.safeParse({ ...base, sponsorName: "Ravi Iyer (Plant operations)" });
    expect(r.success && r.data.sponsorName).toBe("Ravi Iyer (Plant operations)");
  });
});
