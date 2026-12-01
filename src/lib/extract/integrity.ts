// Integrity scan (SPEC.md §4 Stage 2, DECISIONS #7): which text runs a reader can actually see. Runs before
// extraction, on every PDF page with a text layer. No OCR.
//
// Pixel check: render the page twice — normally, and with every text object (BT…ET) stripped from the content
// stream — and measure, inside each run's box, how much the run changes the pixels. White-on-white text, text
// under a filled shape or an image, and invisible render mode all change ≈ 0 pixels → hidden. A pale watermark
// still changes pixels clearly → visible. Font under 2 pt, or outside the page → hidden.
// Invisible text on a page that carries an image is a scan's OCR layer: not hidden, but not trusted either —
// it's excluded from the visible runs, so a scanned PDF goes down the OCR rung like any image.
// Known limit (logged in DECISIONS #16): a hidden run drawn exactly over visible text, or a rotated hidden run
// whose box overlaps visible text, shares pixels with that text and reads as visible.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFRef } from "pdf-lib";
import { getDocumentProxy, getResolvedPDFJS, renderPageAsImage } from "unpdf";

const SCALE = 2;
const DIFF = 12; // per-channel change (0–255) that counts as "this pixel changed"
const MIN_FONT_PT = 2;

export type ScanRun = { key: string; page: number; text: string; why?: string };
export type IntegrityScan = {
  pages: number;
  visible: number;
  hidden: ScanRun[];
  ocrLayer: ScanRun[];
  hiddenKeys: string[]; // page:index of every run extraction must ignore (hidden + OCR layer)
  ms: number;
  /** Set when the scan can't be trusted (the renderer drew no text at all): nothing is excluded or flagged. */
  unreliable?: string;
};

type Item = { str: string; transform: number[]; width: number; height: number };

/** The same PDF with every text object removed from each page's content stream. */
async function stripText(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const page of doc.getPages()) {
    const contents = page.node.get(PDFName.of("Contents"));
    const refs: PDFRef[] = [];
    const resolved = contents ? doc.context.lookup(contents) : undefined;
    if (resolved instanceof PDFArray) for (let i = 0; i < resolved.size(); i++) refs.push(resolved.get(i) as PDFRef);
    else if (contents) refs.push(contents as PDFRef);
    let src = "";
    for (const ref of refs) {
      const stream = doc.context.lookup(ref);
      if (stream instanceof PDFRawStream) src += Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") + "\n";
    }
    const stripped = src.replace(/(^|[\s\]>)])BT\b[\s\S]*?\bET(?=[\s[<(\/]|$)/g, "$1");
    page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(Buffer.from(stripped, "latin1"))));
  }
  return doc.save({ useObjectStreams: false });
}

async function pixels(bytes: Uint8Array, page: number) {
  const png = await renderPageAsImage(new Uint8Array(bytes), page, { canvasImport: () => import("@napi-rs/canvas"), scale: SCALE });
  const img = await loadImage(Buffer.from(png as Uint8Array));
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
}

export async function scanIntegrity(bytes: Uint8Array): Promise<IntegrityScan> {
  const started = Date.now();
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { OPS } = await getResolvedPDFJS();
  const stripped = await stripText(bytes);
  const hidden: ScanRun[] = [];
  const ocrLayer: ScanRun[] = [];
  let visible = 0;

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const items = (await page.getTextContent()).items as Item[];
    const ops = await page.getOperatorList();
    let invisibleMode = false;
    let hasImage = false;
    ops.fnArray.forEach((fn: number, i: number) => {
      if (fn === OPS.setTextRenderingMode && [3, 7].includes(ops.argsArray[i]?.[0])) invisibleMode = true;
      if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat) hasImage = true;
    });
    const scanLayer = invisibleMode && hasImage;
    const before = await pixels(bytes, p);
    const after = await pixels(stripped, p);

    items.forEach((it, index) => {
      if (!("str" in it) || !it.str.trim()) return;
      const key = `${p}:${index}`;
      const [a, b, c, d, e, f] = it.transform;
      const size = Math.hypot(c, d) || it.height;
      const run: ScanRun = { key, page: p, text: it.str };
      if (size < MIN_FONT_PT) return void hidden.push({ ...run, why: `font size ${size.toFixed(1)} pt (under ${MIN_FONT_PT} pt)` });
      // The run's box: along its baseline direction (handles rotated text), from just below the baseline to the cap height.
      const len = Math.hypot(a, b) || 1;
      const [ux, uy] = [a / len, b / len];
      const [vx, vy] = [-uy, ux];
      const corners = [
        [e - vx * size * 0.25, f - vy * size * 0.25],
        [e + ux * it.width - vx * size * 0.25, f + uy * it.width - vy * size * 0.25],
        [e + vx * size * 0.9, f + vy * size * 0.9],
        [e + ux * it.width + vx * size * 0.9, f + uy * it.width + vy * size * 0.9],
      ].map(([x, y]) => [x * SCALE, (vp.height - y) * SCALE]);
      const x0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[0]))));
      const x1 = Math.min(before.w - 1, Math.ceil(Math.max(...corners.map((q) => q[0]))));
      const y0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[1]))));
      const y1 = Math.min(before.h - 1, Math.ceil(Math.max(...corners.map((q) => q[1]))));
      if (x1 <= x0 || y1 <= y0) return void hidden.push({ ...run, why: "outside the page" });
      let changed = 0;
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = (y * before.w + x) * 4;
          if (Math.abs(before.data[i] - after.data[i]) > DIFF || Math.abs(before.data[i + 1] - after.data[i + 1]) > DIFF || Math.abs(before.data[i + 2] - after.data[i + 2]) > DIFF) changed++;
        }
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      if (changed >= Math.max(3, area * 0.002)) visible++;
      else if (scanLayer) ocrLayer.push({ ...run, why: "invisible text over a page image (a scan's OCR layer)" });
      else hidden.push({ ...run, why: "draws no visible pixels: white or same-colour text, invisible render mode, or covered by a shape or image" });
    });
  }
  await pdf.cleanup?.();
  // Fail safe: a document whose text the renderer didn't draw at all (missing fonts, an odd PDF) would otherwise look
  // like "everything is hidden". Say the scan couldn't run instead of accusing the document, and hide nothing.
  const drawable = hidden.filter((r) => !r.why?.startsWith("font size") && r.why !== "outside the page").length;
  if (visible === 0 && drawable >= 5)
    return {
      pages: pdf.numPages,
      visible: 0,
      hidden: [],
      ocrLayer: [],
      hiddenKeys: [],
      ms: Date.now() - started,
      unreliable: `the renderer drew none of the ${drawable} text runs, so visibility couldn't be measured`,
    };
  return { pages: pdf.numPages, visible, hidden, ocrLayer, hiddenKeys: [...hidden, ...ocrLayer].map((r) => r.key), ms: Date.now() - started };
}
