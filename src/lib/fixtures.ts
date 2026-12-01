// Fixture recognition (DECISIONS #8): a submission is fixture data only if every uploaded file's SHA-256
// is in the committed fixtures/manifest.json for the same fixture and slot, AND every typed value equals
// that fixture's submission.json. "Load sample" then one edited field → not a fixture (U-PII-8).
import { readFileSync } from "node:fs";
import path from "node:path";
import index from "../../fixtures/index.json";
import manifest from "../../fixtures/manifest.json";
import { sha256Hex } from "@/lib/crypto";

export type FixtureDef = {
  id: string;
  type: "new" | "bank_change";
  title: string;
  expected: { status: string; notes: string[] };
  invite: { sponsorName: string; sponsorReason: string; vendorName: string; contactName: string; contactEmail: string; contactPhone: string; contactSource: "quote" | "email_thread" | "meeting" | "other" } | null;
  form: Record<string, unknown>;
  files: Record<string, string>;
  resubmit?: { form: Record<string, string>; files: Record<string, string> };
};

export const FIXTURES = index as FixtureDef[];
const HASHES = manifest.files as Record<string, string>;

/** The SHA-256 allowlist (the AI hash gate reads this too, Day 4). */
export const isManifestHash = (sha: string) => Object.values(HASHES).includes(sha);

const canon = (o: Record<string, unknown>) =>
  JSON.stringify(
    Object.keys(o)
      .filter((k) => k !== "account_number_confirm")
      .sort()
      .map((k) => [k, typeof o[k] === "string" ? (o[k] as string).trim() : o[k]]),
  );

/** The fixture this submission is, or null. `form` is the parsed form (before the account number is removed). */
export function matchFixture(form: Record<string, unknown>, files: { slot: string; bytes: Buffer }[]): string | null {
  for (const fx of FIXTURES) {
    const slots = Object.keys(fx.files);
    if (files.length !== slots.length) continue;
    const filesMatch = files.every((f) => fx.files[f.slot] && HASHES[`${fx.id}/${fx.files[f.slot]}`] === sha256Hex(f.bytes));
    if (!filesMatch) continue;
    const subset = Object.fromEntries(Object.keys(fx.form).map((k) => [k, form[k]]));
    if (canon(subset) === canon(fx.form)) return fx.id;
  }
  return null;
}

export function fixtureFiles(id: string, which: "files" | "resubmit" = "files"): { slot: string; filename: string; bytes: Buffer }[] {
  const fx = FIXTURES.find((f) => f.id === id);
  if (!fx) throw new Error(`Unknown fixture ${id}`);
  const files = which === "resubmit" ? (fx.resubmit?.files ?? {}) : fx.files;
  return Object.entries(files).map(([slot, filename]) => {
    const bytes = readFileSync(path.join(process.cwd(), "fixtures", fx.id, filename));
    if (HASHES[`${fx.id}/${filename}`] !== sha256Hex(bytes)) throw new Error(`${fx.id}/${filename} doesn't match fixtures/manifest.json; regenerate and commit both`);
    return { slot, filename, bytes };
  });
}
