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
  { match: /^Approved/, icon: CircleCheckIcon, cls: "bg-st-approved-bg text-st-approved ring-st-approved/20" },
  { match: /awaiting vendor/, icon: ClockIcon, cls: "bg-st-vendor-bg text-st-vendor ring-st-vendor/25" },
  { match: /security review/, icon: ShieldAlertIcon, cls: "bg-st-security-bg text-st-security ring-st-security/30" },
  { match: /^Rejected/, icon: XCircleIcon, cls: "bg-st-rejected-bg text-st-rejected ring-st-rejected/25" },
  { match: /internal review/, icon: UserRoundSearchIcon, cls: "bg-st-internal-bg text-st-internal ring-st-internal/20" },
  { match: /^Running|^Received/, icon: LoaderIcon, cls: "bg-st-neutral-bg text-st-neutral ring-st-neutral/20" },
];

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const m = MAP.find((x) => x.match.test(status));
  const Icon = m?.icon ?? CircleDashedIcon;
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1 rounded-[5px] px-1.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        m?.cls ?? "bg-st-neutral-bg text-st-neutral ring-st-neutral/20",
        className,
      )}
    >
      <Icon aria-hidden className="size-3" strokeWidth={2.25} />
      {status}
    </span>
  );
}
