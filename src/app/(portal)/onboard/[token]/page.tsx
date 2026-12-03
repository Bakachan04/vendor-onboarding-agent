import { isStaffRequest } from "@/lib/passcode";
import { connection } from "next/server";
import { LockKeyholeIcon } from "lucide-react";
import { findOpenInvite } from "@/lib/intake";
import { PortalAside } from "@/components/portal-aside";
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
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="flex min-w-0 flex-col gap-7">
        <div>
          <p className="eyebrow mb-2">{invite.sponsorName ? `Invited by ${invite.sponsorName.split(" (")[0]}` : "Invited by our procurement team"}</p>
          <h1 className="text-[26px] leading-tight font-semibold">Set up {invite.vendorName} as a supplier</h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">It takes about 10 minutes. We check every submission the same way and email you if we need anything else.</p>
        </div>
        <OnboardForm
          token={token}
          staff={await isStaffRequest()}
          defaults={{ legal_name: invite.vendorName, contact_name: invite.contactName, contact_email: invite.contactEmail, contact_phone: invite.contactPhone ?? "" }}
        />
      </div>
      <PortalAside
        need={["GST registration certificate (Form REG-06)", "PAN card or e-PAN", "A cancelled cheque or a bank letter", "Udyam certificate, if MSME registered"]}
        next="We read your documents and check them against what you typed. If everything matches you'll hear back by email; if something's missing, we'll ask for exactly that, with a link to fix it."
      />
    </div>
  );
}
