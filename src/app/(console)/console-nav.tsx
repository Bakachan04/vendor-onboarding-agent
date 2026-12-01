"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// Only screens that exist are linked (the rules editor is a should-have that isn't built).
const LINKS = [
  { href: "/", label: "Submissions" },
  { href: "/tasks", label: "Tasks" },
  { href: "/invites", label: "Invites" },
  { href: "/vendors", label: "Vendors" },
  { href: "/assumptions", label: "Assumptions" },
];

export function ConsoleNav() {
  const path = usePathname();
  return (
    <nav aria-label="Console" className="-mx-1 flex items-center gap-1 overflow-x-auto text-sm">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" || path.startsWith("/runs") || path.startsWith("/submissions") : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-md px-3 py-1.5 whitespace-nowrap transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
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
