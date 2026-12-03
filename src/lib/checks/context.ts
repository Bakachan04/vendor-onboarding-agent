// Loads everything the checks need for one run, so the checks themselves stay pure (SPEC.md §11:
// "each a pure function (context) => CheckResult"). The account number is decrypted here, in memory,
// only to compare and hash; it is never written back in plain text.
import { and, eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import { documents, invites, orgs, ruleSets, runs, submissions, vendors } from "@/db/schema";
import { accountHmac, decrypt } from "@/lib/crypto";
import { lookupIfscs } from "@/lib/ifsc";
import { readParams } from "@/lib/rules/params";
import type { CheckContext, DocRead, MasterVendor, TypedForm } from "./types";

export async function loadCheckContext(db: DB, runId: string, now = new Date()): Promise<CheckContext & { orgIsDemo: boolean; ruleSetId: string; submissionId: string; orgId: string }> {
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  const [sub] = await db.select().from(submissions).where(eq(submissions.id, run.submissionId));
  const [rs] = await db.select().from(ruleSets).where(eq(ruleSets.id, sub.ruleSetId));
  const [org] = await db.select().from(orgs).where(eq(orgs.id, sub.orgId));
  const stored = sub.form as Record<string, unknown> & { bank: { account_number_enc: string } };
  const form = { ...(stored as object), account_number: decrypt(stored.bank.account_number_enc) } as unknown as TypedForm;

  const docRows = await db.select().from(documents).where(and(eq(documents.submissionId, sub.id), eq(documents.attempt, run.attempt)));
  const docs = docRows.map((d) => ({ id: d.id, slot: d.slot, filename: d.filename, sha256: d.sha256, mime: d.mime, read: (d.extraction as DocRead | null) ?? null }));

  const [invite] = sub.inviteId ? await db.select().from(invites).where(eq(invites.id, sub.inviteId)) : [];

  const masterRows = await db.select().from(vendors).where(eq(vendors.orgId, sub.orgId));
  const master: MasterVendor[] = masterRows.map((v) => {
    const bank = (v.bank ?? {}) as { account_hmac?: string; account_last4?: string };
    return {
      id: v.id,
      legalName: v.legalName,
      gstin: v.gstin,
      pan: v.pan,
      domain: v.domain,
      contacts: (v.knownContacts as MasterVendor["contacts"]) ?? [],
      accountHmac: bank.account_hmac ?? null,
      accountLast4: bank.account_last4 ?? null,
    };
  });

  const proofs = docs.filter((d) => d.slot === "bank_proof" && d.read);
  const ifscCodes = [form.ifsc, ...proofs.map((p) => p.read!.fields.ifsc?.value ?? "")].filter(Boolean);
  const { found, unreachable } = await lookupIfscs(db, ifscCodes);

  const accountHmacs: CheckContext["accountHmacs"] = [];
  if (form.ifsc && form.account_number) accountHmacs.push({ source: "typed", ifsc: form.ifsc, last4: form.account_number.slice(-4), hmac: accountHmac(sub.orgId, form.ifsc, form.account_number) });
  for (const p of proofs) {
    const a = p.read!.fields.account_number;
    const i = p.read!.fields.ifsc?.value ?? form.ifsc;
    if (a?.found && a.value && i && !(a.value === form.account_number && i === form.ifsc))
      accountHmacs.push({ source: `read from ${p.filename}`, ifsc: i, last4: a.value.slice(-4), hmac: accountHmac(sub.orgId, i, a.value) });
  }

  return {
    submissionType: sub.type,
    form,
    docs,
    ifsc: found,
    ifscUnreachable: unreachable,
    params: readParams(rs.content),
    ruleSetVersion: rs.version,
    invite: invite ? { contactEmail: invite.contactEmail, contactName: invite.contactName, sponsorName: invite.sponsorName ?? undefined } : null,
    vendor: master.find((v) => v.id === sub.vendorId) ?? null,
    master,
    accountHmacs,
    isFixture: sub.isFixture,
    now,
    orgIsDemo: !!org?.isDemo,
    ruleSetId: rs.id,
    submissionId: sub.id,
    orgId: sub.orgId,
  };
}
