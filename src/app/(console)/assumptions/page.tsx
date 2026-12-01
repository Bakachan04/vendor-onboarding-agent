import { readFileSync } from "node:fs";
import path from "node:path";
import Link from "next/link";

export const metadata = { title: "Assumptions" };

// SPEC.md §1 is the single source: this page renders that section as written, so the two can't drift.
function assumptions(): string[] {
  const spec = readFileSync(path.join(process.cwd(), "SPEC.md"), "utf8");
  const section = spec.split(/\n## 1\. Assumptions[^\n]*\n/)[1]?.split(/\n---\n|\n## 2\./)[0] ?? "";
  return section
    .split(/\n(?=\d+\. )/)
    .map((s) => s.trim())
    .filter((s) => /^\d+\. /.test(s))
    .map((s) => s.replace(/^\d+\. /, ""));
}

/** Minimal inline markdown: **bold**, `code`, and (DECISIONS #n) / §n references left as text. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") ? (
          <strong key={i} className="font-semibold text-foreground">
            {p.slice(2, -2)}
          </strong>
        ) : p.startsWith("`") ? (
          <code key={i} className="rounded bg-muted px-1 font-mono text-[0.85em]">
            {p.slice(1, -1)}
          </code>
        ) : (
          p
        ),
      )}
    </>
  );
}

export default function AssumptionsPage() {
  const items = assumptions();
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Assumptions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          What this build assumes about the company, the vendors and the demo. Where the spec was ambiguous, the choice is written down here rather than hidden in
          code; the design decisions behind each are in DECISIONS.md.
        </p>
      </div>
      <ol className="flex flex-col gap-3">
        {items.map((a, i) => (
          <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 rounded-xl border bg-card p-4 text-sm leading-relaxed text-muted-foreground">
            <span className="tabular font-mono text-xs text-muted-foreground/70">{String(i + 1).padStart(2, "0")}</span>
            <p>
              <Inline text={a} />
            </p>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">
        Rendered from SPEC.md §1. <Link href="/vendors" className="text-primary hover:underline">See the vendor master</Link> the checks compare against.
      </p>
    </div>
  );
}
