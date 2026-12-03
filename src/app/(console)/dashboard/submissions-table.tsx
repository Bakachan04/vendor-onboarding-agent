"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FlaskConicalIcon, SearchIcon } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Dashboard } from "@/lib/dashboard";

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const FILTERS = [
  { key: "all", label: "All" },
  { key: "Approved", label: "Approved" },
  { key: "awaiting vendor", label: "Awaiting vendor" },
  { key: "review", label: "In review" },
  { key: "Rejected", label: "Rejected" },
];

export function SubmissionsTable({ rows }: { rows: Dashboard["rows"] }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState("all");
  const shown = useMemo(
    () =>
      rows.filter((r) => {
        if (q && !`${r.vendor} ${r.id.slice(0, 8)}`.toLowerCase().includes(q.toLowerCase())) return false;
        if (f === "all") return true;
        if (f === "review") return /internal review|security review/.test(r.status);
        return r.status.includes(f);
      }),
    [rows, q, f],
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <SearchIcon aria-hidden className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search vendor or ref" aria-label="Search submissions" className="h-8 w-60 pl-8" />
        </div>
        <div role="radiogroup" aria-label="Filter by status" className="flex max-w-full overflow-x-auto whitespace-nowrap rounded-md border bg-card p-0.5 shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
          {FILTERS.map((x) => (
            <button
              key={x.key}
              type="button"
              role="radio"
              aria-checked={f === x.key}
              onClick={() => setF(x.key)}
              className={`h-7 rounded-[5px] px-2.5 text-xs ${f === x.key ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">
          {shown.length} of {rows.length}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="pl-4">Vendor</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right" title="Display only: the decision policy decides, never this score">
                Risk
              </TableHead>
              <TableHead className="text-right">Attempts</TableHead>
              <TableHead className="pr-4 text-right">Last updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="h-auto py-2.5 pl-4">
                  <div className="flex items-center gap-2">
                    <Link href={r.runId ? `/runs/${r.runId}` : `/submissions/${r.id}`} className="font-medium hover:underline">
                      {r.vendor}
                    </Link>
                    {r.isFixture && (
                      <span title="Sample data" className="inline-flex items-center gap-1 rounded-[4px] bg-muted px-1.5 text-[11px] leading-[18px] text-muted-foreground">
                        <FlaskConicalIcon aria-hidden className="size-3" /> Sample
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">{r.id.slice(0, 8).toUpperCase()}</span>
                </TableCell>
                <TableCell className="text-muted-foreground">{r.type === "new" ? "New vendor" : "Bank change"}</TableCell>
                <TableCell>
                  <StatusBadge status={r.status} />
                </TableCell>
                <TableCell className="tabular text-right text-muted-foreground">{r.risk ?? "—"}</TableCell>
                <TableCell className="tabular text-right">{r.attempts}</TableCell>
                <TableCell className="tabular pr-4 text-right text-muted-foreground">{when.format(new Date(r.updatedAt))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
