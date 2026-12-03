import { StatusBadge } from "@/components/status-badge";
import { PageHeader } from "@/components/page-header";
import { FIXTURES } from "@/lib/fixtures";
import { runSampleAction } from "./actions";
import { ResetAllButton } from "./reset-button";
import { RunButton } from "./run-button";

export const metadata = { title: "Sample runs" };

/**
 * The five samples a reviewer needs: two best paths and three edge cases (SPEC.md §15). The other fixtures
 * (F5b, F6–F9) are still committed and run by `npm run fixtures:test`; they prove single rules, so they
 * aren't listed here (DECISIONS #21).
 */
const SHOWN: { id: string; kind: "Best path" | "Edge case"; why: string }[] = [
  { id: "F1", kind: "Best path", why: "Clean digital documents. Everything is read from the PDF text layer, with no OCR and no AI, and the vendor is approved automatically." },
  { id: "F2", kind: "Best path", why: "Legitimate but messy: the vendor typed their shop name, the PAN is in the owner's name, and the cheque is a phone photo. It's read with OCR, the record is corrected, and the vendor is approved." },
  { id: "F3", kind: "Edge case", why: "Looks like F2, but the GST certificate and the PAN card belong to two different taxpayers. The documents contradict each other, so it's rejected." },
  { id: "F4", kind: "Edge case", why: "An urgent bank-detail change from a lookalike domain, the classic payment-fraud attempt. It's held for security review, and the requester is told nothing extra." },
  { id: "F5", kind: "Edge case", why: "A mistyped GSTIN and the wrong file in one slot. The vendor gets an email asking for exactly those two things, fixes them through a one-time link, and is approved." },
];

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
          {SHOWN.map(({ id, kind, why }) => ({ fx: FIXTURES.find((f) => f.id === id)!, kind, why })).map(({ fx, kind, why }) => (
            <li key={fx.id}>
              <form action={runSampleAction} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-5 py-4 md:grid-cols-[3rem_minmax(0,1.6fr)_minmax(0,0.7fr)_auto]">
                <input type="hidden" name="fixture" value={fx.id} />
                <span className="pt-0.5 font-mono text-xs font-medium text-muted-foreground">{fx.id}</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {fx.invite?.vendorName ?? "Acme Packaging Pvt Ltd"}
                    {fx.type === "bank_change" && <span className="ml-2 text-xs font-normal text-muted-foreground">Bank-detail change</span>}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{why}</p>
                </div>
                <div className="min-w-0 max-md:col-start-2">
                  <p className="eyebrow mb-1.5">{kind}</p>
                  <StatusBadge status={fx.expected.status} />
                </div>
                <div className="max-md:col-start-3 max-md:row-start-1">
                  <RunButton />
                </div>
              </form>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-muted-foreground">
        Six more cases (F5b, F6, F7, F8, F8b, F9) each test a single rule. They run automatically with <code className="font-mono">npm run fixtures:test</code> and aren&apos;t needed for a walkthrough.
      </p>
    </div>
  );
}
