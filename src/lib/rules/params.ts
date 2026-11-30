// Typed view of a rule set's parameters (DECISIONS #6). A pinned rule set that predates a parameter
// (e.g. v1 before the Day 3 checks) falls back to the code default, which equals the value v2 introduced,
// and the check's evidence says which version supplied the value.
import { z } from "zod";

export const DEFAULT_PARAMS = {
  invite_expiry_days: 14,
  receipt_working_days: 3,
  auto_approve: "shadow" as "shadow" | "on",
  audit_full_first_n: 50,
  classify_min_score: 4,
  bank_letter_max_age_months: 3,
  ocr_poor_confidence: 60,
  name_match: 0.93,
  name_near: 0.8,
  lookalike_distance: 2,
  free_mail_domains: ["gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com", "rediffmail.com", "icloud.com", "aol.com", "proton.me", "protonmail.com", "zoho.com", "ymail.com"],
  pressure_phrases: [
    "urgent",
    "urgently",
    "immediately",
    "before the payment run",
    "account frozen",
    "account is frozen",
    "account blocked",
    "confidential",
    "don't call",
    "do not call",
    "new account effective today",
  ],
};
export type Params = typeof DEFAULT_PARAMS;

const schema = z
  .object({
    invite_expiry_days: z.number().int().positive(),
    receipt_working_days: z.number().int().positive(),
    auto_approve: z.enum(["shadow", "on"]),
    audit_full_first_n: z.number().int().nonnegative(),
    classify_min_score: z.number().positive(),
    bank_letter_max_age_months: z.number().positive(),
    ocr_poor_confidence: z.number().min(0).max(100),
    name_match: z.number().min(0).max(1),
    name_near: z.number().min(0).max(1),
    lookalike_distance: z.number().int().nonnegative(),
    free_mail_domains: z.array(z.string()),
    pressure_phrases: z.array(z.string()),
  })
  .partial();

/** Rule-set content → parameters, code defaults for anything the version doesn't define. */
export function readParams(content: unknown): Params & { fromDefaults: string[] } {
  const parsed = schema.safeParse(content ?? {});
  const given = (parsed.success ? parsed.data : {}) as Partial<Params>;
  const fromDefaults = (Object.keys(DEFAULT_PARAMS) as (keyof Params)[]).filter((k) => given[k] === undefined);
  return { ...DEFAULT_PARAMS, ...given, fromDefaults } as Params & { fromDefaults: string[] };
}
