import { beforeAll, describe, expect, it } from "vitest";
import { accountHmac, decrypt, encrypt, maskAccount } from "./crypto";

beforeAll(() => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.HMAC_KEY = Buffer.alloc(32, 9).toString("base64");
});

describe("per-org account HMAC (U-AC-10, DECISIONS #10 note)", () => {
  it("same IFSC + account in two orgs gives different hashes", () => {
    const a = accountHmac("org-a", "HDFC0001234", "50200061834471");
    const b = accountHmac("org-b", "HDFC0001234", "50200061834471");
    expect(a).not.toEqual(b);
  });
  it("same org twice gives the same hash, so M2 still works within a company", () => {
    expect(accountHmac("org-a", "hdfc0001234", "5020 0061 8344 71")).toEqual(
      accountHmac("org-a", "HDFC0001234", "50200061834471"),
    );
  });
});

describe("encryption at rest", () => {
  it("round-trips and never stores the plaintext", () => {
    const ct = encrypt("50200061834471");
    expect(ct).not.toContain("50200061834471");
    expect(decrypt(ct)).toBe("50200061834471");
  });
  it("masks to the last 4", () => {
    expect(maskAccount("50200061834471")).toBe("••••4471");
  });
});
