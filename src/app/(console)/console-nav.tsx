"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BuildingIcon, FlaskConicalIcon, InboxIcon, ListChecksIcon, MailPlusIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; icon: LucideIcon; count?: number };

const active = (path: string, href: string) =>
  href === "/" ? path === "/" || path.startsWith("/runs") || path.startsWith("/submissions") : path.startsWith(href);

export function ConsoleNav({ openTasks, layout = "sidebar" }: { openTasks: number; layout?: "sidebar" | "bar" }) {
  const path = usePathname();
  const groups: { label?: string; items: Item[] }[] = [
    {
      items: [
        { href: "/", label: "Submissions", icon: InboxIcon },
        { href: "/tasks", label: "Tasks", icon: ListChecksIcon, count: openTasks },
      ],
    },
    {
      label: "Vendors",
      items: [
        { href: "/invites", label: "Invites", icon: MailPlusIcon },
        { href: "/vendors", label: "Vendor master", icon: BuildingIcon },
      ],
    },
    { label: "Testing", items: [{ href: "/samples", label: "Sample runs", icon: FlaskConicalIcon }] },
  ];

  if (layout === "bar")
    return (
      <nav aria-label="Console" className="-mx-1 flex gap-1 overflow-x-auto text-sm">
        {groups.flatMap((g) => g.items).map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active(path, l.href) ? "page" : undefined}
            className={cn("shrink-0 rounded-md px-2.5 py-1.5 whitespace-nowrap", active(path, l.href) ? "bg-sidebar-accent font-medium text-foreground" : "text-sidebar-foreground")}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    );

  return (
    <nav aria-label="Console" className="flex flex-col gap-5 text-sm">
      {groups.map((g, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          {g.label && <span className="px-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground/80 uppercase">{g.label}</span>}
          {g.items.map((l) => {
            const on = active(path, l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "group flex h-8 items-center gap-2.5 rounded-md px-2.5 transition-colors",
                  on ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <l.icon aria-hidden className={cn("size-4", on ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")} strokeWidth={1.75} />
                <span className="flex-1">{l.label}</span>
                {!!l.count && (
                  <span className="tabular min-w-5 rounded-[4px] bg-foreground/[0.07] px-1.5 text-center text-[11px] leading-5 font-medium text-foreground/80">{l.count}</span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
