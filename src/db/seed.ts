// Idempotent seed: the demo org, every rule set version in rules/ (v1, v2, …), and the vendor master
// from data/vendor_master.csv (SPEC.md §8). Approved versions are immutable: an existing version is
// never rewritten, a new file becomes a new version.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { parse } from "yaml";
import type { DB } from "./client";
import { orgs, ruleSets, vendors } from "./schema";
import { accountHmac, encrypt, normaliseAccountNumber } from "@/lib/crypto";

export const DEMO_ORG_ID = "demo";

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

async function seedRuleSets(db: DB) {
  const dir = path.join(process.cwd(), "rules");
  const files = readdirSync(dir)
    .filter((f) => /^rules\.v\d+\.yaml$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  let parentId: string | null = null;
  for (const f of files) {
    const file = parse(readFileSync(path.join(dir, f), "utf8"));
    const [existing] = await db
      .select({ id: ruleSets.id })
      .from(ruleSets)
      .where(and(eq(ruleSets.orgId, DEMO_ORG_ID), eq(ruleSets.version, file.version)));
    if (existing) {
      parentId = existing.id;
      continue;
    }
    const now = new Date();
    const [row]: { id: string }[] = await db
      .insert(ruleSets)
      .values({
        orgId: DEMO_ORG_ID,
        version: file.version,
        parentId,
        content: file.params,
        reason: file.reason,
        loosens: false,
        author: "seed:author",
        approvedBy: "seed:approver",
        approvedAt: now,
        effectiveAt: now,
      })
      .returning({ id: ruleSets.id });
    parentId = row.id;
  }
}

async function seedVendorMaster(db: DB) {
  const existing = await db.select({ id: vendors.id }).from(vendors).where(eq(vendors.orgId, DEMO_ORG_ID)).limit(1);
  if (existing.length) return;
  const rows = parseCsv(readFileSync(path.join(process.cwd(), "data", "vendor_master.csv"), "utf8"));
  for (const r of rows) {
    const acct = normaliseAccountNumber(r.account_number);
    await db.insert(vendors).values({
      orgId: DEMO_ORG_ID,
      legalName: r.legal_name,
      entityType: r.entity_type,
      gstin: r.gstin,
      pan: r.pan,
      state: r.state,
      domain: r.domain || null,
      knownContacts: [{ name: r.contact_name, email: r.contact_email, phone: r.contact_phone, source: "vendor_master" }],
      bank: {
        ifsc: r.ifsc,
        account_number_enc: encrypt(acct),
        account_last4: acct.slice(-4),
        account_hmac: accountHmac(DEMO_ORG_ID, r.ifsc, acct),
        bank_verification: "verified_callback",
        payment_release: "allowed",
      },
      sponsorName: "vendor master import",
    });
  }
}

export async function seed(db: DB) {
  await db.insert(orgs).values({ id: DEMO_ORG_ID, name: "Demo Co. (procurement)", isDemo: true }).onConflictDoNothing();
  await seedRuleSets(db);
  await seedVendorMaster(db);
}
