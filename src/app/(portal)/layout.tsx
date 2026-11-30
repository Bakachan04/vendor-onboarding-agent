import { DemoBanner } from "@/components/demo-banner";

// Vendor portal: light, open, no console chrome (SPEC.md §9: the two sides look different).
export default function PortalLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-card">
      <DemoBanner />
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-6">
          <span className="font-semibold tracking-tight">Demo Co. · Supplier onboarding</span>
          <span className="text-xs text-muted-foreground">Supplier portal</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">{children}</main>
      <footer className="border-t py-6 text-center text-xs text-muted-foreground">
        Your details are used only to set you up as a supplier and pay you. Questions? Contact the person you work with at Demo Co.
      </footer>
    </div>
  );
}
