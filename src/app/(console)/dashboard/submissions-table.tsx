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
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search vendor or ref" aria-label="Search submissions" className="h-8 w-56 pl-8" />
        </div>
        <div role="radiogroup" aria-label="Filter by status" className="flex flex-wrap gap-1">
          {FILTERS.map((x) => (
            <button
              key={x.key}
              type="button"
              role="radio"
              aria-checked={f === x.key}
              onClick={() => setF(x.key)}
              className={`h-8 rounded-md px-2.5 text-xs ${f === x.key ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">
          {shown.length} of {rows.length}
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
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
                <TableCell className="pl-4">
                  <div className="flex items-center gap-2">
                    <Link href={`/submissions/${r.id}`} className="font-medium hover:underline">
                      {r.vendor}
                    </Link>
                    {r.isFixture && <FlaskConicalIcon aria-label="Sample data" className="size-3 text-muted-foreground" />}
                    {r.runId && (
                      <Link href={`/runs/${r.runId}`} className="text-xs text-primary hover:underline">
                        run
                      </Link>
                    )}
                  </div>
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
