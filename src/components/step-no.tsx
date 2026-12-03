/** A numbered step marker for long forms (Stripe Connect-style onboarding). */
export function StepNo({ n }: { n: number }) {
  return (
    <span aria-hidden className="tabular grid size-5 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-medium text-background">
      {n}
    </span>
  );
}
