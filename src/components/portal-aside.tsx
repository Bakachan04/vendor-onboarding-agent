import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

/** The portal's side column: what to have ready, and what happens next (Stripe Connect / Mercury onboarding pattern). */
export function PortalAside({ need, next }: { need: string[]; next: ReactNode }) {
  return (
    <aside className="flex flex-col gap-6 text-sm lg:sticky lg:top-8 lg:self-start">
      <div>
        <h2 className="eyebrow mb-3">Have these ready</h2>
        <ul className="flex flex-col gap-2.5">
          {need.map((n) => (
            <li key={n} className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-st-approved-bg text-st-approved">
                <CheckIcon aria-hidden className="size-2.5" strokeWidth={3} />
              </span>
              <span className="text-foreground/80">{n}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t pt-5">
        <h2 className="eyebrow mb-2">What happens next</h2>
        <div className="leading-relaxed text-muted-foreground">{next}</div>
      </div>
    </aside>
  );
}
