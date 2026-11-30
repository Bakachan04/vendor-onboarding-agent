// One layout model for both readers (DECISIONS #9): pdf.js text runs and tesseract words become Runs
// (top-left origin, same units within a page), grouped into Lines. Labelled fields are found by position —
// the value to the right of the label on the same line, or directly below it — never by text order.

export type Run = { text: string; x: number; y: number; w: number; h: number; page: number; conf?: number };
export type Line = { page: number; y: number; h: number; x0: number; x1: number; runs: Run[]; text: string };
export type Layout = { lines: Line[]; text: string; pages: number };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9/|]+/g, " ").trim();
/**
 * Label matching only: fold the classic OCR confusions (/ l 1 i |, 0 o) to one character, 1:1, so a scanned
 * "Alc No." still finds the "A/c No." label. Values are never folded: an account number is compared exactly.
 */
const fold = (s: string) => s.replace(/[/|1i]/g, "l").replace(/0/g, "o");

/** Group runs into lines: same page, vertical centres within half a line height, then sorted left to right. */
export function buildLayout(runs: Run[], pages: number): Layout {
  const sorted = runs.filter((r) => r.text.trim()).sort((a, b) => a.page - b.page || a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
  const lines: Line[] = [];
  for (const r of sorted) {
    const cy = r.y + r.h / 2;
    const line = lines.find((l) => l.page === r.page && Math.abs(l.y + l.h / 2 - cy) < Math.max(l.h, r.h) * 0.5);
    if (line) {
      line.runs.push(r);
      line.y = Math.min(line.y, r.y);
      line.h = Math.max(line.h, r.h);
    } else lines.push({ page: r.page, y: r.y, h: r.h, x0: r.x, x1: r.x + r.w, runs: [r], text: "" });
  }
  for (const l of lines) {
    l.runs.sort((a, b) => a.x - b.x);
    l.x0 = l.runs[0].x;
    l.x1 = Math.max(...l.runs.map((r) => r.x + r.w));
    l.text = joinRuns(l.runs);
  }
  lines.sort((a, b) => a.page - b.page || a.y - b.y);
  return { lines, pages, text: lines.map((l) => l.text).join("\n") };
}

function joinRuns(runs: Run[]): string {
  let out = "";
  let prevEnd = -Infinity;
  for (const r of runs) {
    const gap = r.x - prevEnd;
    if (out && gap > Math.max(1, r.h * 0.15) && !out.endsWith(" ")) out += " ";
    out += r.text;
    prevEnd = r.x + r.w;
  }
  return out.replace(/\s+/g, " ").trim();
}

export type LabelHit = { line: Line; x0: number; x1: number; label: string };

/**
 * Find a label on a line: the label's words must appear consecutively in the line's runs (case and
 * punctuation ignored). Returns the label's horizontal extent so the value can be located by position.
 */
export function findLabel(layout: Layout, variants: string[], opts: { page?: number } = {}): LabelHit | null {
  for (const variant of variants) {
    const want = fold(norm(variant));
    for (const line of layout.lines) {
      if (opts.page !== undefined && line.page !== opts.page) continue;
      // Build per-character x positions for the normalised line text.
      let text = "";
      const xs: number[] = [];
      for (const r of line.runs) {
        const t = fold(norm(r.text));
        if (!t) continue;
        if (text) {
          text += " ";
          xs.push(r.x);
        }
        for (let i = 0; i < t.length; i++) {
          text += t[i];
          xs.push(r.x + (r.w * i) / Math.max(1, t.length));
        }
      }
      const at = (" " + text + " ").indexOf(" " + want + " ");
      if (at < 0) continue;
      const end = at + want.length - 1;
      const runEnd = line.runs.find((r) => xs[end] >= r.x && xs[end] <= r.x + r.w);
      return { line, x0: xs[at], x1: runEnd ? Math.min(runEnd.x + runEnd.w, xs[end] + (runEnd.w / Math.max(1, runEnd.text.length)) * 1.2) : xs[end], label: variant };
    }
  }
  return null;
}

/** Text to the right of the label on the same line. A run that contains the label itself is cut after it. */
export function rightOf(hit: LabelHit): string {
  const words = hit.label
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const labelRe = new RegExp(words.join("[^A-Za-z0-9]*") + "[^A-Za-z0-9]*", "i");
  const parts: Run[] = [];
  for (const r of hit.line.runs) {
    if (r.x >= hit.x1 - 0.5) parts.push(r);
    else if (r.x + r.w > hit.x1 + 0.5) {
      const m = labelRe.exec(r.text);
      const rest = m ? r.text.slice(m.index + m[0].length) : r.text.slice(Math.round(((hit.x1 - r.x) / r.w) * r.text.length));
      if (rest.trim()) parts.push({ ...r, text: rest, x: hit.x1, w: r.x + r.w - hit.x1 });
    }
  }
  return joinRuns(parts).replace(/^[:\-–\s]+/, "").trim();
}

/** Split a line where the gap between runs is wider than ~2 character heights (separate columns). */
export function segments(line: Line): string[] {
  const out: Run[][] = [];
  for (const r of line.runs) {
    const cur = out.at(-1);
    const prev = cur?.at(-1);
    if (cur && prev && r.x - (prev.x + prev.w) < Math.max(prev.h, r.h) * 2) cur.push(r);
    else out.push([r]);
  }
  return out.map(joinRuns);
}

/** Lines directly below the label, overlapping its column, within a few line heights. */
export function linesBelow(layout: Layout, hit: LabelHit, opts: { max?: number; within?: number; minX?: number } = {}): Line[] {
  const h = hit.line.h;
  const out: Line[] = [];
  for (const l of layout.lines) {
    if (l.page !== hit.line.page || l.y <= hit.line.y + h * 0.5) continue;
    if (l.y - (hit.line.y + h) > h * (opts.within ?? 2.5) + (out.length ? out.length * h * 1.6 : 0)) break;
    const left = opts.minX ?? hit.x0 - h * 2;
    if (l.x1 < left || l.x0 > hit.x0 + h * 12) continue;
    out.push(l);
    if (out.length >= (opts.max ?? 1)) break;
  }
  return out;
}

/** The line directly above a label (e.g. the account holder's name printed above "Authorised Signatory"). */
export function lineAbove(layout: Layout, hit: LabelHit): Line | null {
  const h = hit.line.h;
  let best: Line | null = null;
  for (const l of layout.lines) {
    if (l.page !== hit.line.page || l.y >= hit.line.y - h * 0.3) continue;
    if (hit.line.y - l.y > h * 5) continue;
    const overlaps = l.x1 > hit.x0 - h * 6 && l.x0 < hit.x1 + h * 6;
    if (overlaps && (!best || l.y > best.y)) best = l;
  }
  return best;
}

/**
 * Value for a labelled field: right of the label on its line, else the line below. With `pattern`, the
 * first place (right, then below) whose text matches it wins — e.g. a date next to an unrelated "PHOTO" box.
 */
export function labelledValue(layout: Layout, variants: string[], pattern?: RegExp): { value: string; page: number; label: string } | null {
  const hit = findLabel(layout, variants);
  if (!hit) return null;
  const right = rightOf(hit);
  const below = linesBelow(layout, hit)[0];
  if (pattern) {
    for (const t of [right, below?.text ?? ""]) {
      const m = t.match(pattern);
      if (m) return { value: m[0], page: hit.line.page, label: hit.label };
    }
    return { value: "", page: hit.line.page, label: hit.label };
  }
  if (right) return { value: right, page: hit.line.page, label: hit.label };
  return below ? { value: below.text, page: below.page, label: hit.label } : { value: "", page: hit.line.page, label: hit.label };
}
