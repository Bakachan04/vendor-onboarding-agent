// Idempotent seed: the demo org and its rule set v1 (from rules/rules.v1.yaml).
import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { parse } from "yaml";
import type { DB } from "./client";
import { orgs, ruleSets } from "./schema";

export const DEMO_ORG_ID = "demo";

export async function seed(db: DB) {
  await db
    .insert(orgs)
    .values({ id: DEMO_ORG_ID, name: "Demo Co. (procurement)", isDemo: true })
    .onConflictDoNothing();

  const existing = await db
    .select({ id: ruleSets.id })
    .from(ruleSets)
    .where(and(eq(ruleSets.orgId, DEMO_ORG_ID), eq(ruleSets.version, 1)));
  if (existing.length) return;

  const file = parse(readFileSync(path.join(process.cwd(), "rules", "rules.v1.yaml"), "utf8"));
  const now = new Date();
  await db.insert(ruleSets).values({
    orgId: DEMO_ORG_ID,
    version: 1,
    content: file.params,
    reason: file.reason,
    author: "seed:author",
    approvedBy: "seed:approver",
    approvedAt: now,
    effectiveAt: now,
  });
}
