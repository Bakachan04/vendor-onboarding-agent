import { LockIcon } from "lucide-react";

// Vendor portal: no console chrome, a single centred column on the warm ground (SPEC.md §9: the two sides look different).
export default function PortalLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <span className="flex items-center gap-2.5 text-sm font-semibold">
            <span aria-hidden className="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground">
              <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            </span>
            Supplier onboarding
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <LockIcon aria-hidden className="size-3.5" /> Secure form
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 md:py-12">{children}</main>
      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        Your details are used only to set you up as a supplier and pay you. Questions? Contact the person you work with in our procurement team.
      </footer>
    </div>
  );
}
