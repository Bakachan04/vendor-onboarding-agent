// Rung 1: the PDF text layer (SPEC.md Stage 3), via unpdf / pdf.js. Local, free, no OCR.
// Day 3: every upright text run is used. The integrity scan that drops hidden runs (white text, text under
// shapes, invisible render mode) is Day 6 (D5/D6); until then the extraction evidence says so.
import { getDocumentProxy, renderPageAsImage } from "unpdf";
import { buildLayout, type Layout, type Run } from "./layout";

type TextItem = { str: string; transform: number[]; width: number; height: number };

export async function pdfTextLayout(bytes: Uint8Array): Promise<Layout & { chars: number; rotatedRuns: number }> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const runs: Run[] = [];
  let rotatedRuns = 0;
  let chars = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    for (const it of content.items as TextItem[]) {
      if (!("str" in it) || !it.str.trim()) continue;
      const [a, b, c, d, e, f] = it.transform;
      const size = Math.hypot(c, d) || it.height;
      // Rotated runs (watermarks, "CANCELLED" stamps) aren't part of the page's reading layout.
      if (Math.abs(b) > 0.01 * Math.abs(a) || Math.abs(c) > 0.01 * Math.abs(d)) {
        rotatedRuns++;
        continue;
      }
      chars += it.str.replace(/\s/g, "").length;
      runs.push({ text: it.str, x: e, y: vp.height - f - size * 0.8, w: it.width, h: size, page: p });
    }
  }
  await pdf.cleanup?.();
  return { ...buildLayout(runs, pdf.numPages), chars, rotatedRuns };
}

/** Render one page to PNG for OCR (scanned PDFs: no usable text layer). */
export async function renderPdfPage(bytes: Uint8Array, page: number, scale = 2.5): Promise<Buffer> {
  const out = await renderPageAsImage(new Uint8Array(bytes), page, {
    canvasImport: () => import("@napi-rs/canvas"),
    scale,
  });
  return Buffer.from(out);
}

export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  return pdf.numPages;
}
