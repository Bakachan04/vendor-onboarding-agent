import { FlaskConicalIcon } from "lucide-react";

// SPEC.md §3 (DECISIONS #8): honest labelling on every page. Enforcement is the passcode,
// the AI hash gate and 24-hour retention, not this banner.
export function DemoBanner() {
  return (
    <div className="border-b border-st-vendor/25 bg-st-vendor-bg px-4 py-1.5 text-center text-xs text-st-vendor">
      <FlaskConicalIcon aria-hidden className="mr-1.5 inline size-3.5 -translate-y-px" />
      <span className="font-medium">Demo</span> — don&apos;t upload real documents. Use the test files only.
    </div>
  );
}
