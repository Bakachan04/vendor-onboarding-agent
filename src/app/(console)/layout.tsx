import Link from "next/link";
import { and, count, eq, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import { tasks } from "@/db/schema";
import { ConsoleNav } from "./console-nav";

// Procurement console: a quiet sidebar shell (after Stripe's dashboard and Linear). The vendor portal has no
// sidebar at all, so the two sides never look alike (SPEC.md §9).
async function openTaskCount() {
  try {
    const db = await getDb();
    const [r] = await db.select({ n: count() }).from(tasks).where(and(eq(tasks.status, "open"), ne(tasks.kind, "audit")));
    return Number(r?.n ?? 0);
  } catch {
    return 0;
  }
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-md px-1 py-1">
      <span aria-hidden className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-semibold text-foreground">Vendor Onboarding</span>
        <span className="text-[11px] text-muted-foreground">Procurement</span>
      </span>
    </Link>
  );
}

export default async function ConsoleLayout({ children }: LayoutProps<"/">) {
  const open = await openTaskCount();
  return (
    <div className="flex min-h-full flex-1">
      <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col gap-6 border-r bg-sidebar px-3 py-4 md:flex">
        <Brand />
        <ConsoleNav openTasks={open} />
        <div className="mt-auto flex flex-col gap-0.5 border-t pt-3 text-xs text-muted-foreground">
          <Link href="/update-bank" className="rounded-md px-2.5 py-1.5 hover:bg-sidebar-accent/60 hover:text-foreground">
            Bank-detail change form ↗
          </Link>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-col gap-2 border-b bg-sidebar px-4 py-3 md:hidden">
          <Brand />
          <ConsoleNav openTasks={open} layout="bar" />
        </header>
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-5 py-7 md:px-10 md:py-9">{children}</main>
      </div>
    </div>
  );
}
