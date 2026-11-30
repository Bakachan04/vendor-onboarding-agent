import Link from "next/link";
import { connection } from "next/server";
import { InboxIcon, MailPlusIcon } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listSubmissions } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { SampleRunner } from "./samples/sample-runner";

export const maxDuration = 60;
export const metadata = { title: "Submissions" };

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default async function SubmissionsPage() {
  await connection();
  scheduleDrain(); // a dashboard visit is a heartbeat too (SPEC.md §12)
  const rows = await listSubmissions();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Submissions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every vendor submission and where its run stands. KPIs and the method mix arrive on Day 5.
          </p>
        </div>
        <Link href="/invites" className={buttonVariants()}>
          <MailPlusIcon data-icon="inline-start" />
          Invite a vendor
        </Link>
      </div>

      <SampleRunner />

      {rows.length === 0 ? (
        <Empty className="rounded-xl border border-dashed bg-card py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>No submissions yet</EmptyTitle>
            <EmptyDescription>
              Onboarding is by invitation. Create an invite, open its link as the vendor, and submit. The run starts at once.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link href="/invites" className={buttonVariants({ variant: "outline" })}>
              Create an invite
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="pl-4">Vendor</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Attempts</TableHead>
                <TableHead className="pr-4 text-right">Last updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-4 font-medium">
                    {r.runId ? (
                      <Link href={`/runs/${r.runId}`} className="hover:underline">
                        {r.vendor}
                      </Link>
                    ) : (
                      r.vendor
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.type === "new" ? "New vendor" : "Bank change"}</TableCell>
                  <TableCell>
                    <StatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="tabular text-right">{r.attempts}</TableCell>
                  <TableCell className="tabular pr-4 text-right text-muted-foreground">{when.format(r.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
