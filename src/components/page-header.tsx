import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Page title row: title, one short line of context, actions on the right (Stripe-style, no card). */
export function PageHeader({ title, description, actions, back, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: ReactNode; className?: string }) {
  return (
    <header className={cn("flex flex-col gap-3", className)}>
      {back}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-tight font-semibold">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** A section heading with an optional right-hand slot, sitting on a hairline rule. */
export function SectionHeader({ title, meta, className }: { title: ReactNode; meta?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", className)}>
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {meta && <div className="text-xs text-muted-foreground">{meta}</div>}
    </div>
  );
}
