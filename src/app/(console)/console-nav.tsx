"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// Only screens that exist are linked. Vendors, Rules and Assumptions arrive on later days (SPEC.md §14).
const LINKS = [
  { href: "/", label: "Submissions" },
  { href: "/tasks", label: "Tasks" },
  { href: "/invites", label: "Invites" },
];

export function ConsoleNav() {
  const path = usePathname();
  return (
    <nav aria-label="Console" className="flex items-center gap-1 text-sm">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" || path.startsWith("/runs") : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75",
            )}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
