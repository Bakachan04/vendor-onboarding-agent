import { isStaffRequest } from "@/lib/passcode";
import { connection } from "next/server";
import { LockKeyholeIcon } from "lucide-react";
import { findResubmission } from "@/lib/resubmit";
import { ResubmitForm } from "./resubmit-form";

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
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Finish setting up {open.vendor}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          We need {open.asks.length === 1 ? "one thing" : `${open.asks.length} things`} before we can finish. Everything else you sent has been kept, so this page asks
          only for what&apos;s missing.
        </p>
      </div>
      <ResubmitForm token={token} open={open} staff={await isStaffRequest()} />
    </div>
  );
}
