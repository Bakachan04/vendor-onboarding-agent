// Reads one document: the text layer for digital PDFs, OCR for images and scanned PDFs, then classifies it
// and extracts the fields for its type. Rung 3 (AI, fixtures only) is Day 4; rung 4 is a person.
import { sniffMime } from "@/lib/uploads";
import { classify, SLOT_ACCEPTS, type Classification, type DocType } from "./classify";
import { extractFields, type Fields, type Method } from "./fields";
import type { Layout } from "./layout";
import { ocrImages } from "./ocr";
import { pdfPageCount, pdfTextLayout, renderPdfPage } from "./pdf";

export const MIN_TEXT_LAYER_CHARS = 40; // fewer usable characters than this → treat as a scan and OCR it
const MAX_OCR_PAGES = 3;

export type ReadResult = {
  method: Method;
  layout: Layout;
  classification: Classification;
  /** The type fields were extracted as: the classified type, or the slot's expected type if unrecognised. */
  extractedAs: DocType | null;
  fields: Fields;
  ocr?: { words: number; meanConfidence: number; ms: number; pages: number };
  textLayer?: { chars: number; rotatedRuns: number };
  ms: number;
};

function finish(layout: Layout, method: Method, confidence: number, slot: string, started: number, extra: Pick<ReadResult, "ocr" | "textLayer">): ReadResult {
  const classification = classify(layout.text);
  const accepted = SLOT_ACCEPTS[slot] ?? [];
  // Extract as the classified type; if unrecognised, try the slot's own type so D3 can say what was missing.
  const extractedAs = classification.type ?? (slot === "auto" ? null : accepted[0] ?? null);
  const fields = extractedAs ? extractFields(extractedAs, layout, method, confidence) : {};
  return { method, layout, classification, extractedAs, fields, ...extra, ms: Date.now() - started };
}

/** Stage 2's cheap probe: a digital PDF's visible text layer only. Null for images and scans (they wait for OCR). */
export async function readTextLayer(bytes: Buffer, slot: string, hiddenKeys: string[] = []): Promise<ReadResult | null> {
  if (sniffMime(bytes) !== "application/pdf") return null;
  const started = Date.now();
  const t = await pdfTextLayout(bytes, new Set(hiddenKeys));
  if (t.chars < MIN_TEXT_LAYER_CHARS) return null;
  return finish(t, "text_layer", 1, slot, started, { textLayer: { chars: t.chars, rotatedRuns: t.rotatedRuns } });
}

/** The full ladder up to OCR: text layer if the PDF has one, else OCR of the image or rendered pages. */
export async function readDocument(bytes: Buffer, opts: { slot: string; signal?: AbortSignal; hiddenKeys?: string[] }): Promise<ReadResult> {
  const started = Date.now();
  const text = await readTextLayer(bytes, opts.slot, opts.hiddenKeys);
  if (text) return text;

  let images: Buffer[];
  let textLayer: ReadResult["textLayer"];
  if (sniffMime(bytes) === "application/pdf") {
    const t = await pdfTextLayout(bytes);
    textLayer = { chars: t.chars, rotatedRuns: t.rotatedRuns };
    const pages = Math.min(await pdfPageCount(bytes), MAX_OCR_PAGES);
    images = [];
    for (let p = 1; p <= pages; p++) images.push(await renderPdfPage(bytes, p));
  } else images = [bytes];

  const r = await ocrImages(images, opts.signal);
  return finish(r, "ocr", r.meanConfidence / 100, opts.slot, started, {
    ocr: { words: r.words, meanConfidence: r.meanConfidence, ms: r.ms, pages: images.length },
    textLayer,
  });
}
