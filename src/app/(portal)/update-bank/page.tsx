import { PortalAside } from "@/components/portal-aside";
import { BankChangeForm } from "./bank-change-form";

export const metadata = { title: "Update bank details" };

// SPEC.md §3 B: existing suppliers ask to change where they're paid. Open (no invite) so a fraudulent request is
// captured and checked rather than arriving as a loose email; it sits behind the console passcode (§11).
export default function UpdateBankPage() {
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="flex min-w-0 flex-col gap-7">
        <div>
          <p className="eyebrow mb-2">Existing suppliers</p>
          <h1 className="text-[26px] leading-tight font-semibold">Update your bank details</h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">Payments keep going to your current account until the change is verified.</p>
        </div>
        <BankChangeForm />
      </div>
      <PortalAside
        need={["Your GSTIN", "The new account number and IFSC", "A cancelled cheque or bank letter for the new account"]}
        next="We check every request the same way, and we tell the contact we already have on file that a change was requested. Someone will confirm the change with you before any payment moves."
      />
    </div>
  );
}
