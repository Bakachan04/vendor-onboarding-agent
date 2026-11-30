// GSTIN structure, checksum and state codes (SPEC.md §4 V1–V3).
// Structure: 1–2 state code · 3–12 PAN · 13 registration number for that PAN in that state · 14 'Z' · 15 checksum.

const CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** For finding candidates anywhere in a page's text (DECISIONS #9: IDs by pattern, not by label). */
export const GSTIN_FIND_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;

export const GST_STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};

/** The checksum character for the first 14 characters (verified against the published sample 27AAPFU0939F1ZV). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARSET.indexOf(first14[i]);
    if (v < 0) return "?";
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36];
}

export const gstinFormatOk = (g: string) => GSTIN_RE.test(g);
export const gstinChecksumOk = (g: string) => gstinFormatOk(g) && gstinCheckChar(g.slice(0, 14)) === g[14];
export const gstinStateOk = (g: string) => g.slice(0, 2) in GST_STATE_CODES;
/** Fully valid: format, checksum and a real state code. */
export const gstinValid = (g: string) => gstinChecksumOk(g) && gstinStateOk(g);
export const panInGstin = (g: string) => g.slice(2, 12);
export const gstinState = (g: string) => GST_STATE_CODES[g.slice(0, 2)] ?? null;

const STATE_ALIASES: Record<string, string> = {
  "jammu & kashmir": "01",
  "j&k": "01",
  hp: "02",
  "new delhi": "07",
  "nct of delhi": "07",
  up: "09",
  orissa: "21",
  mp: "23",
  "dadra & nagar haveli and daman & diu": "26",
  "daman and diu": "26",
  "dadra and nagar haveli": "26",
  bangalore: "29",
  bengaluru: "29",
  "tamilnadu": "33",
  pondicherry: "34",
  "andaman & nicobar islands": "35",
  "andaman and nicobar": "35",
  ap: "37",
  // spellings found in the Razorpay IFSC dataset
  odhisa: "21",
  "madhy pradesh": "23",
  uttarkhand: "05",
  "dadar and nagar haveli": "26",
};

/** "Karnataka", "KARNATAKA", "Tamilnadu" → "29"/"33"; null if unknown. */
export function stateCodeFor(stateName: string | null | undefined): string | null {
  if (!stateName) return null;
  const s = stateName.trim().toLowerCase().replace(/\s+/g, " ");
  for (const [code, name] of Object.entries(GST_STATE_CODES)) if (name.toLowerCase() === s) return code;
  return STATE_ALIASES[s] ?? STATE_ALIASES[s.replace(/&/g, "and")] ?? null;
}
