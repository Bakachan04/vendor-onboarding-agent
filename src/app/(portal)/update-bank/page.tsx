import { BankChangeForm } from "./bank-change-form";

export const metadata = { title: "Update bank details" };

// SPEC.md §3 B: existing suppliers ask to change where they're paid. Open (no invite) so a fraudulent request is
// captured and checked rather than arriving as a loose email; on this demo it sits behind the passcode (§11).
export default function UpdateBankPage() {
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Update your bank details</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          For suppliers we already pay. We check every request the same way, and we let the contact we have on file know that a change was requested. Payments
          keep going to your current account until the change is verified.
        </p>
      </div>
      <BankChangeForm />
    </div>
  );
}
