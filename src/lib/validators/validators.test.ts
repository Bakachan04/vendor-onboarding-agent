import { describe, expect, it } from "vitest";
import { gstinCheckChar, gstinChecksumOk, gstinFormatOk, gstinValid, panInGstin, stateCodeFor } from "./gstin";
import { panFormatOk, panNameLetter } from "./pan";
import { ibanValid, ifscFormatOk, taxIdValid } from "./banking";
import { compareNames, domainTokens, levenshtein, normaliseName, registrableDomain } from "./text";

describe("GSTIN (V1–V3)", () => {
  it("passes the published sample", () => {
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
    expect(gstinValid("27AAPFU0939F1ZV")).toBe(true);
  });

  // Every GSTIN in SPEC.md §8, except the deliberate typo (CLAUDE.md requirement).
  it.each([
    "29AAJCB4821K1ZE", // F1
    "27BQSPS7314M1ZX", // F2
    "27CHNPN5520R1ZJ", // F3 certificate
    "29AADCA6612H1ZR", // F4 Acme (master)
    "33AAQFG3398B1ZC", // F5 correct
    "33AAQFG0998B1ZC", // F5b typo that still passes the checksum
    "29AAJCB4812K1ZF", // F8b hidden second GSTIN
    "36AALCK7712Q1ZS", // F9
    "27AAGCC2209L1ZO", // F7 Coastal (master)
  ])("§8 GSTIN %s passes format, checksum and state", (g) => {
    expect(gstinValid(g)).toBe(true);
  });

  it("catches F5's one-digit typo by checksum", () => {
    expect(gstinFormatOk("33AAQFG4398B1ZC")).toBe(true);
    expect(gstinChecksumOk("33AAQFG4398B1ZC")).toBe(false);
  });

  it("rejects bad format, bad state code", () => {
    expect(gstinFormatOk("29AAJCB4821K1E")).toBe(false);
    expect(gstinValid("99AAJCB4821K1ZE")).toBe(false);
  });

  it("extracts the PAN and maps state names", () => {
    expect(panInGstin("29AAJCB4821K1ZE")).toBe("AAJCB4821K");
    expect(stateCodeFor("Karnataka")).toBe("29");
    expect(stateCodeFor("TAMIL NADU")).toBe("33");
    expect(stateCodeFor("Orissa")).toBe("21");
    expect(stateCodeFor("Atlantis")).toBeNull();
  });
});

describe("PAN (V4–V6)", () => {
  it("checks format and holder type", () => {
    expect(panFormatOk("AAJCB4821K")).toBe(true);
    expect(panFormatOk("AAJXB4821K")).toBe(false); // X isn't a holder type
    expect(panFormatOk("AAJCB482K")).toBe(false);
  });
  it("5th char: company name first letter, individual surname", () => {
    expect(panNameLetter("AAJCB4821K", "Bright Print Solutions Pvt Ltd")?.ok).toBe(true);
    expect(panNameLetter("AAJCB4821K", "The Bright Print Co")?.ok).toBe(true);
    expect(panNameLetter("BQSPS7314M", "Rakesh Sharma")?.ok).toBe(true);
    expect(panNameLetter("BQSPS7314M", "Sharma Traders")?.ok).toBe(false); // surname of a business name: T
  });
});

describe("IFSC, IBAN, tax IDs (V7, V10, V11)", () => {
  it("IFSC format", () => {
    expect(ifscFormatOk("HDFC0001234")).toBe(true);
    expect(ifscFormatOk("HDFCO001234")).toBe(false); // letter O where the 0 must be
  });
  it("IBAN mod-97", () => {
    expect(ibanValid("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(ibanValid("DE89370400440532013001")).toBe(false);
    expect(ibanValid("GB82WEST12345698765432")).toBe(true);
  });
  it("foreign tax IDs per country", () => {
    expect(taxIdValid("Germany", "DE12345678")?.ok).toBe(false); // F6: 8 digits, DE needs 9
    expect(taxIdValid("Germany", "DE123456789")?.ok).toBe(true);
    expect(taxIdValid("France", "FRXX123456789")?.ok).toBe(true);
    expect(taxIdValid("Netherlands", "NL123456789B01")?.ok).toBe(true);
    expect(taxIdValid("USA", "12-3456789")?.ok).toBe(true);
    expect(taxIdValid("Atlantis", "123")).toBeNull();
  });
});

describe("names and domains", () => {
  it("normalises legal suffixes and prefixes", () => {
    expect(normaliseName("M/s. Bright Print Solutions Private Limited")).toBe("BRIGHT PRINT SOLUTIONS PVT LTD");
    expect(normaliseName("Sharma & Sons Ltd.")).toBe("SHARMA AND SONS LTD");
  });
  it("scores match / near / mismatch", () => {
    expect(compareNames("Bright Print Solutions Pvt Ltd", "BRIGHT PRINT SOLUTIONS PRIVATE LIMITED").verdict).toBe("match");
    expect(compareNames("Acme Packaging Pvt Ltd", "ACME PACKAGING").verdict).toBe("near");
    expect(compareNames("Sharma Traders", "Rakesh Sharma").verdict).toBe("mismatch");
  });
  it("registrable domains and lookalike tokens", () => {
    expect(registrableDomain("accounts@acmepack-in.com")).toBe("acmepack-in.com");
    expect(registrableDomain("finance@mail.brightprint.co.in")).toBe("brightprint.co.in");
    expect(domainTokens("acmepack-in.com")).toEqual(["acmepack", "in"]);
    expect(domainTokens("acmepack.in")).toEqual(["acmepack"]);
    expect(levenshtein("acmepack", "acmepak")).toBe(1);
  });
});
