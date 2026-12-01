import Link from "next/link";
import { DemoBanner } from "@/components/demo-banner";
import { ConsoleNav } from "./console-nav";

// Procurement console: a dark ink bar sets it apart from the vendor portal (SPEC.md §9: two sides, visually distinct).
export default function ConsoleLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <DemoBanner />
      <header className="bg-sidebar text-sidebar-foreground">
        <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center gap-x-8 gap-y-1 px-6 py-2">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 font-semibold tracking-tight whitespace-nowrap text-sidebar-primary">
            <span aria-hidden className="grid size-6 place-items-center rounded-md bg-sidebar-primary text-[11px] font-bold text-sidebar-primary-foreground">
              VO
            </span>
            Vendor Onboarding
            <span className="hidden font-normal text-sidebar-foreground/60 sm:inline">· Procurement</span>
          </Link>
          <ConsoleNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">{children}</main>
    </div>
  );
}
