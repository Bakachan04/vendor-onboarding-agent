import { isStaffRequest } from "@/lib/passcode";
import { connection } from "next/server";
import { LockKeyholeIcon } from "lucide-react";
import { findResubmission } from "@/lib/resubmit";
import { ResubmitForm } from "./resubmit-form";
import { PortalAside } from "@/components/portal-aside";
import { reference } from "@/lib/comms/templates";

export const metadata = { title: "Send what's missing" };

// SPEC.md §7: the link shows only what was asked, with the original ask next to each item.
export default async function ResubmitPage(props: PageProps<"/resubmit/[token]">) {
  await connection();
  const { token } = await props.params;
  const open = await findResubmission(token);
  if (!open)
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <LockKeyholeIcon aria-hidden className="size-8 text-muted-foreground" />
        <h1 className="text-xl font-semibold">This link has already been used or has expired</h1>
        <p className="text-sm text-muted-foreground">Each link works once. If you still need to send something, please contact the person you&apos;re working with.</p>
      </div>
    );
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="flex min-w-0 flex-col gap-8">
        <div className="max-w-xl">
          <p className="eyebrow mb-2">Ref {reference(open.submissionId)}</p>
          <h1 className="text-[26px] leading-tight font-semibold">Finish setting up {open.vendor}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            We need {open.asks.length === 1 ? "one thing" : `${open.asks.length} things`} before we can finish. Everything else you sent has been kept, so this
            page asks only for what&apos;s missing.
          </p>
        </div>
        <ResubmitForm token={token} open={open} staff={await isStaffRequest()} />
      </div>
      <PortalAside
        need={["The document or value named next to each box", "Nothing else: the rest of your submission is kept"]}
        next="We check your update the same way as the first submission. If it all matches, you'll hear back by email; this link then stops working."
      />
    </div>
  );
}
