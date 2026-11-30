// Rung 2: local OCR with tesseract.js and the bundled English model (no external call, SPEC.md Stage 3).
// The worker is terminated when the job's budget runs out, so a timeout really stops the work (§12 point 1).
import path from "node:path";
import { createWorker, OEM, PSM } from "tesseract.js";
import { buildLayout, type Layout, type Run } from "./layout";

// node_modules/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz, traced into the deployment (next.config.ts).
const LANG_PATH = path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0");

type Bbox = { x0: number; y0: number; x1: number; y1: number };
type Word = { text: string; confidence: number; bbox: Bbox };
type OcrLine = { words: Word[] };
type Block = { paragraphs: { lines: OcrLine[] }[] };

export type OcrResult = Layout & { meanConfidence: number; words: number; ms: number };

export async function ocrImages(images: Buffer[], signal?: AbortSignal): Promise<OcrResult> {
  const started = Date.now();
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    langPath: LANG_PATH,
    gzip: true,
    cacheMethod: "none",
    cachePath: process.env.VERCEL ? "/tmp" : undefined,
  });
  const onAbort = () => void worker.terminate();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: "1" });
    const runs: Run[] = [];
    let confSum = 0;
    let words = 0;
    for (let i = 0; i < images.length; i++) {
      if (signal?.aborted) throw new Error("OCR stopped: the job's budget ran out.");
      const { data } = await worker.recognize(images[i], {}, { blocks: true });
      for (const block of ((data as unknown as { blocks?: Block[] }).blocks ?? []) as Block[])
        for (const para of block.paragraphs)
          for (const line of para.lines)
            for (const w of line.words) {
              const t = w.text.trim();
              if (!t) continue;
              runs.push({ text: t, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0, page: i + 1, conf: w.confidence });
              confSum += w.confidence;
              words++;
            }
    }
    return { ...buildLayout(runs, images.length), meanConfidence: words ? Math.round(confSum / words) : 0, words, ms: Date.now() - started };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await worker.terminate().catch(() => {});
  }
}
