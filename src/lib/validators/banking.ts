// IFSC format (V7, lookup lives in lib/ifsc.ts), IBAN mod-97 (V11), foreign tax IDs (V10).
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const IFSC_FIND_RE = /\b[A-Z]{4}0[A-Z0-9]{6}\b/g;
export const ifscFormatOk = (s: string) => IFSC_RE.test(s);

/** ISO 13616: move the first 4 chars to the end, letters → 10..35, the number mod 97 must be 1. */
export function ibanValid(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** V10: tax ID format per country (at least DE, FR, GB, NL, US). Unknown country → null (SKIPPED). */
export const TAX_ID_FORMATS: Record<string, { re: RegExp; example: string; name: string }> = {
  DE: { re: /^DE\d{9}$/, example: "DE123456789", name: "German VAT ID" },
  FR: { re: /^FR[0-9A-Z]{2}\d{9}$/, example: "FRXX123456789", name: "French VAT ID" },
  GB: { re: /^GB(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/, example: "GB123456789", name: "UK VAT number" },
  NL: { re: /^NL\d{9}B\d{2}$/, example: "NL123456789B01", name: "Dutch VAT ID" },
  US: { re: /^\d{2}-\d{7}$/, example: "12-3456789", name: "US EIN" },
};

const COUNTRY_CODES: Record<string, string> = {
  germany: "DE",
  deutschland: "DE",
  france: "FR",
  "united kingdom": "GB",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  netherlands: "NL",
  "the netherlands": "NL",
  holland: "NL",
  "united states": "US",
  "united states of america": "US",
  usa: "US",
  us: "US",
};

export const countryCode = (country: string) => COUNTRY_CODES[country.trim().toLowerCase()] ?? null;

export function taxIdValid(country: string, taxId: string): { ok: boolean; code: string; rule: string } | null {
  const code = countryCode(country);
  const fmt = code ? TAX_ID_FORMATS[code] : null;
  if (!code || !fmt) return null;
  const id = taxId.replace(/\s+/g, "").toUpperCase();
  return { ok: fmt.re.test(id), code, rule: `${fmt.name}, e.g. ${fmt.example}` };
}
