import { describe, expect, it } from "vitest";
import { fitWithin, jpegName, needsShrink, TARGET_BYTES } from "./shrink-image";

describe("fitWithin", () => {
  it("scales a 12 MP landscape phone photo to 2000 px on the long side", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2000, height: 1500 });
  });
  it("scales portrait photos by height", () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1500, height: 2000 });
  });
  it("never enlarges a small image", () => {
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 });
  });
});

describe("needsShrink", () => {
  it("leaves a small file untouched whatever its pixels, so a fixture keeps its SHA-256", () => {
    expect(needsShrink(900_000)).toBe(false); // e.g. an A4 scan at 200 dpi, 1654x2339
    expect(needsShrink(TARGET_BYTES)).toBe(false);
  });
  it("shrinks a typical phone photo", () => {
    expect(needsShrink(5_800_000)).toBe(true);
    expect(needsShrink(TARGET_BYTES + 1)).toBe(true);
  });
});

describe("jpegName", () => {
  it("swaps the extension to .jpg", () => {
    expect(jpegName("IMG_2041.PNG")).toBe("IMG_2041.jpg");
    expect(jpegName("cheque.jpeg")).toBe("cheque.jpg");
    expect(jpegName("scan")).toBe("scan.jpg");
  });
});
