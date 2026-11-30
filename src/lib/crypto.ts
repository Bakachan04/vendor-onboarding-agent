// Secrets handling for bank details and tokens (SPEC.md §4 M2, §10, §12; DECISIONS #3, #10 note).
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

function key(name: "ENCRYPTION_KEY" | "HMAC_KEY"): Buffer {
  const raw = process.env[name];
  if (!raw) throw new Error(`${name} is not set`);
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes, base64-encoded`);
  return buf;
}

/** AES-256-GCM. Output: base64(iv | tag | ciphertext). */
export function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key("ENCRYPTION_KEY"), iv);
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function decrypt(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const d = createDecipheriv("aes-256-gcm", key("ENCRYPTION_KEY"), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

/**
 * One HMAC key per company: HKDF-SHA256(master HMAC_KEY, salt, info = "v1:" + org_id).
 * Two companies' hashes of the same account can't be compared, so cross-company
 * matching is impossible by construction (DECISIONS #10, note). The master key is never used directly.
 */
export function orgHmacKey(orgId: string): Buffer {
  return Buffer.from(hkdfSync("sha256", key("HMAC_KEY"), "vendor-onboarding/account-hmac", `v1:${orgId}`, 32));
}

export function normaliseAccountNumber(n: string): string {
  return n.replace(/[\s-]/g, "").toUpperCase();
}

/** M2 lookup key: HMAC-SHA256(org_key, IFSC + normalised account number). */
export function accountHmac(orgId: string, ifsc: string, accountNumber: string): string {
  return createHmac("sha256", orgHmacKey(orgId))
    .update(ifsc.trim().toUpperCase() + normaliseAccountNumber(accountNumber))
    .digest("hex");
}

export function maskAccount(n: string): string {
  const d = normaliseAccountNumber(n);
  return d.length <= 4 ? d : `••••${d.slice(-4)}`;
}

export const sha256Hex = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** URL-safe capability token; only its hash is stored. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: sha256Hex(token) };
}

export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}
