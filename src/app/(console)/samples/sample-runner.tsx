import { FlaskConicalIcon, PlayIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FIXTURES } from "@/lib/fixtures";
import { runSampleAction } from "./actions";
import { ResetDemoButton } from "./reset-button";

/**
 * "Load sample" (SPEC.md §3): a committed fixture goes through the same invite → intake → pipeline as a
 * real vendor. Labelled as sample data everywhere it appears.
 */
export function SampleRunner() {
  return (
    <section className="rounded-xl border border-dashed bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <FlaskConicalIcon aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Run a sample submission</h2>
            <ResetDemoButton />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Fictional vendors with generated documents (watermarked “SAMPLE — TEST DATA”). Each one creates a real invite and goes through the same pipeline as
            a vendor would; nothing is precomputed.
          </p>
        </div>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {FIXTURES.map((fx) => (
          <li key={fx.id}>
            <form action={runSampleAction} className="flex h-full items-start gap-3 rounded-lg border bg-background p-3">
              <input type="hidden" name="fixture" value={fx.id} />
              <span className="mt-0.5 rounded bg-muted px-1.5 font-mono text-xs font-semibold">{fx.id}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">
                  {fx.invite?.vendorName ?? "Acme Packaging Pvt Ltd"}
                  {fx.type === "bank_change" && <span className="ml-1.5 text-xs font-normal text-muted-foreground">· bank-detail change</span>}
                </span>
                <span className="block text-xs text-muted-foreground">{fx.title}</span>
                <span className="mt-1 block text-xs">
                  Expected: <span className="font-medium">{fx.expected.status}</span>
                  {fx.expected.notes.length > 0 && <span className="text-muted-foreground"> · {fx.expected.notes[0]}</span>}
                </span>
              </span>
              <Button type="submit" size="sm" variant="outline">
                <PlayIcon data-icon="inline-start" />
                Run
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
