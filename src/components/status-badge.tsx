import {
  CircleCheckIcon,
  CircleDashedIcon,
  ClockIcon,
  LoaderIcon,
  ShieldAlertIcon,
  UserRoundSearchIcon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Status vocabulary (SPEC.md §9): green approved, amber pending-vendor, purple security review,
// red rejected. Never colour alone: every status has an icon and its label.
const MAP: { match: RegExp; icon: LucideIcon; cls: string }[] = [
  { match: /^Approved/, icon: CircleCheckIcon, cls: "bg-st-approved-bg text-st-approved" },
  { match: /awaiting vendor/, icon: ClockIcon, cls: "bg-st-vendor-bg text-st-vendor" },
  { match: /security review/, icon: ShieldAlertIcon, cls: "bg-st-security-bg text-st-security ring-1 ring-inset ring-st-security/30" },
  { match: /^Rejected/, icon: XCircleIcon, cls: "bg-st-rejected-bg text-st-rejected" },
  { match: /internal review/, icon: UserRoundSearchIcon, cls: "bg-st-internal-bg text-st-internal" },
  { match: /^Running|^Received/, icon: LoaderIcon, cls: "bg-st-neutral-bg text-st-neutral" },
];

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const m = MAP.find((x) => x.match.test(status));
  const Icon = m?.icon ?? CircleDashedIcon;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        m?.cls ?? "bg-st-neutral-bg text-st-neutral",
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {status}
    </span>
  );
}
