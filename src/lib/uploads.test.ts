import { describe, expect, it } from "vitest";
import { sniffMime } from "./uploads";

describe("sniffMime decides type from content, not the name", () => {
  it("accepts PDF, JPEG and PNG by magic number", () => {
    expect(sniffMime(Buffer.from("%PDF-1.7\n..."))).toBe("application/pdf");
    expect(sniffMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(sniffMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
  });
  it("rejects HTML renamed to .pdf, and empty files", () => {
    expect(sniffMime(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(sniffMime(new Uint8Array())).toBeNull();
  });
});
