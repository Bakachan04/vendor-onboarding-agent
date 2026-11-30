// IFSC lookup (SPEC.md §4 V7): the local copy of Razorpay's open IFSC dataset (public domain, MIT code),
// imported into ifsc_directory. No per-request network call. The public API is only a fallback for codes
// newer than the local copy, with a short timeout; it never decides on its own when it's unreachable.
import { inArray } from "drizzle-orm";
import type { DB } from "@/db/client";
import { ifscDirectory } from "@/db/schema";
import { ifscFormatOk } from "@/lib/validators/banking";

export type IfscRecord = { ifsc: string; bank: string; branch: string; city: string | null; state: string | null; source: "directory" | "api" };
export type IfscLookup = Record<string, IfscRecord | null>; // null = looked up, not found anywhere

const API_TIMEOUT_MS = 3_000;

async function fromApi(code: string): Promise<IfscRecord | null | "unreachable"> {
  try {
    const res = await fetch(`https://ifsc.razorpay.com/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    if (res.status === 404) return null;
    if (!res.ok) return "unreachable";
    const j = (await res.json()) as { BANK?: string; BRANCH?: string; CITY?: string; STATE?: string };
    return { ifsc: code, bank: j.BANK ?? code.slice(0, 4), branch: j.BRANCH ?? "", city: j.CITY ?? null, state: j.STATE ?? null, source: "api" };
  } catch {
    return "unreachable";
  }
}

/** Look up many codes at once. Codes that fail the format check aren't looked up (V7 reports the format). */
export async function lookupIfscs(db: DB, codes: string[], opts: { apiFallback?: boolean } = {}): Promise<{ found: IfscLookup; unreachable: string[] }> {
  const wanted = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(ifscFormatOk))];
  const found: IfscLookup = {};
  const unreachable: string[] = [];
  if (!wanted.length) return { found, unreachable };
  const rows = await db.select().from(ifscDirectory).where(inArray(ifscDirectory.ifsc, wanted));
  for (const r of rows) found[r.ifsc] = { ...r, source: "directory" };
  for (const code of wanted) {
    if (found[code] !== undefined) continue;
    if (opts.apiFallback === false) {
      found[code] = null;
      continue;
    }
    const r = await fromApi(code);
    if (r === "unreachable") unreachable.push(code);
    else found[code] = r;
  }
  return { found, unreachable };
}

/** "HDFC Bank — Bangalore - Indira Nagar, Bangalore" for display under the IFSC input. */
export function describeIfsc(r: IfscRecord): string {
  const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return `${r.bank} — ${title(r.branch)}${r.city ? `, ${title(r.city)}` : ""}`;
}
