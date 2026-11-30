// PAN format and holder type (SPEC.md §4 V4–V6).
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
export const PAN_FIND_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/g;

export const PAN_HOLDER_TYPES: Record<string, string> = {
  C: "Company",
  F: "Firm / LLP / partnership",
  P: "Individual / proprietor",
  H: "Hindu Undivided Family",
  A: "Association of persons",
  T: "Trust",
  B: "Body of individuals",
  G: "Government",
  L: "Local authority",
  J: "Artificial juridical person",
};

export const panFormatOk = (p: string) => PAN_RE.test(p) && p[3] in PAN_HOLDER_TYPES;
export const panHolderType = (p: string) => p[3];

/** Which PAN holder type (4th char) each entity type on the form must have (V5). */
export const ENTITY_PAN_TYPE: Record<string, string[]> = {
  "Private Limited": ["C"],
  "Public Limited": ["C"],
  LLP: ["F"],
  Partnership: ["F"],
  Proprietorship: ["P"],
  Trust: ["T"],
  "Foreign company": ["C"],
};

/**
 * V6: the 5th character is the first letter of the name. Companies and firms: the entity name
 * (skipping a leading "THE"); individuals: the surname (last word).
 */
export function panNameLetter(pan: string, name: string): { expected: string; actual: string; ok: boolean } | null {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length || !PAN_RE.test(pan)) return null;
  const individual = pan[3] === "P";
  const word = individual ? words[words.length - 1] : words[0] === "THE" && words.length > 1 ? words[1] : words[0];
  const expected = word[0];
  return { expected, actual: pan[4], ok: expected === pan[4] };
}
