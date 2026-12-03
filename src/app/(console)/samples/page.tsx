import { StatusBadge } from "@/components/status-badge";
import { PageHeader } from "@/components/page-header";
import { FIXTURES } from "@/lib/fixtures";
import { runSampleAction } from "./actions";
import { ResetAllButton } from "./reset-button";
import { RunButton } from "./run-button";

export const metadata = { title: "Sample runs" };

/**
 * "Load sample" (SPEC.md §3): a committed fixture goes through the same invite → intake → pipeline as a
 * real vendor. Labelled as sample data everywhere it appears.
 */
export default function SamplesPage() {
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title="Sample runs"
        description="Fictional vendors with generated documents. Each run creates a real invite and goes through the same checks as a vendor would. Nothing is precomputed."
        actions={<ResetAllButton />}
      />
      <div className="overflow-hidden rounded-lg border bg-card">
        <ul className="divide-y">
          {FIXTURES.map((fx) => (
            <li key={fx.id}>
              <form action={runSampleAction} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-5 py-4 md:grid-cols-[3rem_minmax(0,1.1fr)_minmax(0,1fr)_auto]">
                <input type="hidden" name="fixture" value={fx.id} />
                <span className="pt-0.5 font-mono text-xs font-medium text-muted-foreground">{fx.id}</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {fx.invite?.vendorName ?? "Acme Packaging Pvt Ltd"}
                    {fx.type === "bank_change" && <span className="ml-2 text-xs font-normal text-muted-foreground">Bank-detail change</span>}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{fx.title}</p>
                </div>
                <div className="min-w-0 max-md:col-start-2">
                  <StatusBadge status={fx.expected.status} />
                  {fx.expected.notes[0] && <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{fx.expected.notes[0]}</p>}
                </div>
                <div className="max-md:col-start-3 max-md:row-start-1">
                  <RunButton />
                </div>
              </form>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
