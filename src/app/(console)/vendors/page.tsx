import Link from "next/link";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { BadgeCheckIcon, CircleAlertIcon } from "lucide-react";
import { getDb } from "@/db/client";
import { DEMO_ORG_ID } from "@/db/seed";
import { vendors } from "@/db/schema";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Vendor master" };

// Read-only (SPEC.md §9). The table M1–M4 compare against. Account numbers: last 4 only, never decrypted here.
export default async function VendorsPage() {
  await connection();
  const db = await getDb();
  const rows = await db.select().from(vendors).where(eq(vendors.orgId, DEMO_ORG_ID)).orderBy(desc(vendors.createdAt));
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Vendor master</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Who the company already pays. Duplicate, shared-account, lookalike-domain and bank-change checks compare against this list. An approved new vendor
          lands here not bank-verified, with payments blocked until a call-back.
        </p>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="pl-4">Vendor</TableHead>
              <TableHead>GSTIN</TableHead>
              <TableHead>Domain</TableHead>
              <TableHead>Contact on file</TableHead>
              <TableHead>Bank</TableHead>
              <TableHead className="pr-4">Payments</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((v) => {
              const bank = (v.bank ?? {}) as { ifsc?: string; iban?: string; account_last4?: string; bank_verification?: string; payment_release?: string };
              const contact = ((v.knownContacts as { name: string; email: string }[]) ?? [])[0];
              const verified = bank.bank_verification && bank.bank_verification !== "not_verified";
              return (
                <TableRow key={v.id}>
                  <TableCell className="pl-4">
                    <div className="flex flex-col">
                      <span className="font-medium">{v.legalName}</span>
                      <span className="text-xs text-muted-foreground">
                        {v.entityType} · {v.state}
                        {v.submissionId && (
                          <>
                            {" · "}
                            <Link href={`/submissions/${v.submissionId}`} className="text-primary hover:underline">
                              approved here
                            </Link>
                          </>
                        )}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{v.gstin ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{v.domain ?? "—"}</TableCell>
                  <TableCell className="text-xs">
                    {contact ? (
                      <>
                        {contact.name}
                        <span className="block text-muted-foreground">{contact.email}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {bank.ifsc ?? bank.iban ?? ""} ••••{bank.account_last4}
                  </TableCell>
                  <TableCell className="pr-4 text-xs">
                    {verified ? (
                      <span className="inline-flex items-center gap-1 text-st-approved">
                        <BadgeCheckIcon aria-hidden className="size-3.5" /> Verified ({bank.bank_verification?.replace("_", " ")})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-st-vendor">
                        <CircleAlertIcon aria-hidden className="size-3.5" /> Not bank-verified · blocked
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
