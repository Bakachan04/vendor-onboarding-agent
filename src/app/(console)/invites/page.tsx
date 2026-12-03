import { connection } from "next/server";
import { CheckCircle2Icon, CircleDotIcon, TimerOffIcon } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listInvites } from "@/lib/intake";
import { InviteForm } from "./invite-form";

export const metadata = { title: "Invites" };

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const SOURCE: Record<string, string> = { quote: "Quote", email_thread: "Email thread", meeting: "Meeting", other: "Other" };

function InviteState({ usedAt, expired }: { usedAt: Date | null; expired: boolean }) {
  if (usedAt)
    return (
      <span className="inline-flex items-center gap-1.5 text-st-approved">
        <CheckCircle2Icon aria-hidden className="size-3.5" /> Used
      </span>
    );
  if (expired)
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <TimerOffIcon aria-hidden className="size-3.5" /> Expired
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-primary">
      <CircleDotIcon aria-hidden className="size-3.5" /> Open
    </span>
  );
}

export default async function InvitesPage() {
  await connection();
  const rows = await listInvites();
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Invite a vendor</h1>
          <p className="mt-1 text-sm text-muted-foreground">New vendors can only onboard through a single-use invite link.</p>
        </div>
        <InviteForm />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Invites</h2>
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
            No invites yet. The one you create appears here with its state.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="pl-4">Vendor</TableHead>
                  <TableHead>Contact on file</TableHead>
                  <TableHead>Sponsor</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="pr-4 text-right">Expires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-4 font-medium">{r.vendorName}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{r.contactName}</span>
                        <span className="text-xs text-muted-foreground">
                          {r.contactEmail} · {SOURCE[r.contactSource]}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-muted-foreground">{r.sponsorName ?? <span className="italic">None — sourced by procurement</span>}</TableCell>
                    <TableCell>
                      <InviteState usedAt={r.usedAt} expired={r.expired} />
                    </TableCell>
                    <TableCell className="tabular pr-4 text-right text-muted-foreground">{when.format(r.expiresAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
