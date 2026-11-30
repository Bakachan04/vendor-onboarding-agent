// GET /api/runs/[id]/events?after=seq — the live view polls this every ~700 ms,
// and the polling is also what drives the work (SPEC.md §11, §12).
import { NextResponse } from "next/server";
import { getRunView } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";

export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request, ctx: RouteContext<"/api/runs/[id]/events">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const after = Math.max(0, Number(new URL(req.url).searchParams.get("after") ?? 0) || 0);
  scheduleDrain();
  const view = await getRunView(id, after);
  if (!view) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(view, { headers: { "Cache-Control": "no-store" } });
}
