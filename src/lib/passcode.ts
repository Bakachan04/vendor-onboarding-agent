// Demo passcode (SPEC.md §11, DECISIONS #8). The cookie holds an HMAC derived from the passcode,
// never the passcode itself, so the cookie is useless if the passcode is rotated.
import { createHmac } from "node:crypto";

export const PASS_COOKIE = "vo_pass";
export const NOT_CONFIGURED = "DEMO_PASSCODE is not set for this deployment. Set it in Vercel and redeploy.";

export function passcodeConfigured() {
  return !!process.env.DEMO_PASSCODE?.trim();
}

export function sessionValue(): string {
  return createHmac("sha256", process.env.DEMO_PASSCODE ?? "").update("vo-demo-session-v1").digest("base64url");
}

/** True when this request carries a valid console session: procurement staff, not the vendor. */
export async function isStaffRequest(): Promise<boolean> {
  const { cookies } = await import("next/headers");
  const { safeEqual } = await import("@/lib/crypto");
  if (!passcodeConfigured()) return !process.env.VERCEL;
  const c = (await cookies()).get(PASS_COOKIE)?.value ?? "";
  return !!c && safeEqual(c, sessionValue());
}
