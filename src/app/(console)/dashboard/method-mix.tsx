"use client";

import { useState } from "react";

// Four categorical slots in fixed order, distinguishable without colour vision (lightness steps differ) and
// muted to sit in a calm UI. The legend below doubles as the table view and carries every value.
const SERIES = [
  { key: "text_layer", label: "Text", note: "PDF text layer — exact", color: "oklch(0.45 0.13 262)" },
  { key: "ocr", label: "OCR", note: "local OCR — recognised", color: "oklch(0.7 0.12 215)" },
  { key: "ai_fallback", label: "AI", note: "AI fallback — fixtures only", color: "oklch(0.62 0.14 300)" },
  { key: "human", label: "Human", note: "entered by a person — exact", color: "oklch(0.78 0.13 78)" },
] as const;

export function MethodMix({ mix }: { mix: Record<string, number> }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = SERIES.reduce((n, s) => n + (mix[s.key] ?? 0), 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const shown = SERIES.filter((s) => (mix[s.key] ?? 0) > 0);
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-xs text-muted-foreground">{total} extracted values, by how they were read</figcaption>
      {total === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">No documents read yet.</p>
      ) : (
        <div className="relative">
          <div className="flex h-2 gap-[2px]" role="img" aria-label={shown.map((s) => `${s.label} ${pct(mix[s.key])}%`).join(", ")}>
            {shown.map((s, i) => (
              <div
                key={s.key}
                onMouseEnter={() => setHover(s.key)}
                onMouseLeave={() => setHover(null)}
                className="relative h-full first:rounded-l-full last:rounded-r-full"
                style={{ width: `${pct(mix[s.key])}%`, minWidth: 4, background: s.color, opacity: hover && hover !== s.key ? 0.45 : 1 }}
              >
                {/* hit target taller than the mark */}
                <span aria-hidden className="absolute -inset-y-2 inset-x-0" />
                {hover === s.key && (
                  <span
                    role="tooltip"
                    className={`pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md ${i === shown.length - 1 ? "right-0" : "left-0"}`}
                  >
                    <span className="font-medium">{s.label}</span> · {mix[s.key]} values · {pct(mix[s.key])}%
                    <span className="block text-muted-foreground">{s.note}</span>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <table className="w-full text-xs">
        <caption className="sr-only">Values by reading method</caption>
        <tbody>
          {SERIES.map((s) => (
            <tr key={s.key} className="border-t first:border-t-0">
              <th scope="row" className="py-1.5 text-left font-normal">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="size-2 rounded-full" style={{ background: s.color }} />
                  <span className="w-12 font-medium">{s.label}</span>
                  <span className="text-muted-foreground">{s.note}</span>
                </span>
              </th>
              <td className="tabular py-1.5 text-right">{mix[s.key] ?? 0}</td>
              <td className="tabular w-14 py-1.5 text-right text-muted-foreground">{pct(mix[s.key] ?? 0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
