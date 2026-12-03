import { isStaffRequest } from "@/lib/passcode";
import { connection } from "next/server";
import { LockKeyholeIcon } from "lucide-react";
import { findOpenInvite } from "@/lib/intake";
import { OnboardForm } from "./onboard-form";

export const metadata = { title: "Supplier onboarding" };

export default async function OnboardPage(props: PageProps<"/onboard/[token]">) {
  await connection();
  const { token } = await props.params;
  const invite = await findOpenInvite(token);

  if (!invite) {
    // SPEC.md §3: no valid token, no form.
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <LockKeyholeIcon aria-hidden className="size-8 text-muted-foreground" />
        <h1 className="text-xl font-semibold">Onboarding is by invitation</h1>
        <p className="text-sm text-muted-foreground">
          This link has been used, has expired, or isn&apos;t valid. Please contact the person you&apos;re working with for a new invitation.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Set up {invite.vendorName} as a supplier</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {invite.sponsorName ? `${invite.sponsorName.split(" (")[0]} invited you.` : "Our procurement team invited you."} It takes about 10 minutes. Have your GST certificate, PAN card and a cancelled cheque
          or bank letter ready, as PDF, JPG or PNG.
        </p>
      </div>
      <OnboardForm
        token={token}
        staff={await isStaffRequest()}
        defaults={{ legal_name: invite.vendorName, contact_name: invite.contactName, contact_email: invite.contactEmail, contact_phone: invite.contactPhone ?? "" }}
      />
    </div>
  );
}
