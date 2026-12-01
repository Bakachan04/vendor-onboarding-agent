"use client";

import { useState } from "react";

// Categorical slots 1–4 in fixed order (dataviz reference palette, validated on white: CVD ΔE ≥ 9.1, normal ≥ 22.9).
// Two of them sit under 3:1 on white, so the legend below doubles as the table view and carries every value.
const SERIES = [
  { key: "text_layer", label: "Text", note: "PDF text layer — exact", color: "#2a78d6" },
  { key: "ocr", label: "OCR", note: "local OCR — recognised", color: "#eb6834" },
  { key: "ai_fallback", label: "AI", note: "AI fallback — fixtures only", color: "#1baf7a" },
  { key: "human", label: "Human", note: "entered by a person — exact", color: "#eda100" },
] as const;

export function MethodMix({ mix }: { mix: Record<string, number> }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = SERIES.reduce((n, s) => n + (mix[s.key] ?? 0), 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const shown = SERIES.filter((s) => (mix[s.key] ?? 0) > 0);
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-xs text-muted-foreground">How each extracted value was read · {total} values</figcaption>
      {total === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">No documents read yet.</p>
      ) : (
        <div className="relative">
          <div className="flex h-3 gap-[2px]" role="img" aria-label={shown.map((s) => `${s.label} ${pct(mix[s.key])}%`).join(", ")}>
            {shown.map((s, i) => (
              <div
                key={s.key}
                onMouseEnter={() => setHover(s.key)}
                onMouseLeave={() => setHover(null)}
                className="relative h-full first:rounded-l-[4px] last:rounded-r-[4px]"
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
                  <span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: s.color }} />
                  <span className="font-medium">{s.label}</span>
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
