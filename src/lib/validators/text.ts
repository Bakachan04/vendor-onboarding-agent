// Name matching (SPEC.md §4 Stage 5 "Name-matching rules"), domains and string distance.

/** Uppercase; strip punctuation; drop M/S, MESSRS; PRIVATE LIMITED→PVT LTD, LIMITED→LTD, &→AND; collapse spaces. */
export function normaliseName(name: string): string {
  return ` ${name.toUpperCase()} `
    .replace(/&/g, " AND ")
    .replace(/\bM\s*\/\s*S\.?/g, " ")
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\bMESSRS\b/g, " ")
    .replace(/\bPRIVATE LIMITED\b/g, "PVT LTD")
    .replace(/\bPRIVATE\b/g, "PVT")
    .replace(/\bLIMITED\b/g, "LTD")
    .replace(/\s+/g, " ")
    .trim();
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am = new Array<boolean>(a.length).fill(false);
  const bm = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (bm[j] || a[i] !== b[j]) continue;
      am[i] = bm[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  for (let i = 0, k = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

export type NameVerdict = "match" | "near" | "mismatch";

/** Score two names after normalisation; thresholds come from the rule set (defaults 0.93 / 0.80). */
export function compareNames(a: string, b: string, matchAt = 0.93, nearAt = 0.8): { score: number; verdict: NameVerdict; a: string; b: string } {
  const na = normaliseName(a);
  const nb = normaliseName(b);
  const score = Math.round(jaroWinkler(na, nb) * 1000) / 1000;
  return { score, verdict: score >= matchAt ? "match" : score >= nearAt ? "near" : "mismatch", a: na, b: nb };
}

export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Second-level public suffixes common for Indian and UK vendors; enough for registrable-domain comparison here.
const TWO_LEVEL = new Set(["co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in", "ac.in", "gov.in", "co.uk", "org.uk", "com.au", "co.jp"]);

export function emailDomain(email: string): string {
  return email.trim().toLowerCase().split("@")[1] ?? "";
}

/** "mail.acmepack.co.in" → "acmepack.co.in"; "accounts@acmepack-in.com" → "acmepack-in.com". */
export function registrableDomain(emailOrDomain: string): string {
  const host = (emailOrDomain.includes("@") ? emailDomain(emailOrDomain) : emailOrDomain).replace(/\.$/, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const last2 = parts.slice(-2).join(".");
  return TWO_LEVEL.has(last2) ? parts.slice(-3).join(".") : last2;
}

/** The domain without its public suffix, split into tokens: "acmepack-in.com" → ["acmepack","in"]. */
export function domainTokens(domain: string): string[] {
  const reg = registrableDomain(domain);
  const parts = reg.split(".");
  const label = TWO_LEVEL.has(parts.slice(-2).join(".")) ? parts.slice(0, -2).join(".") : parts.slice(0, -1).join(".");
  return label.split(/[-_.]/).filter(Boolean);
}
