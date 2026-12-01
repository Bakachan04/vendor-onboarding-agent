// Daily Vercel cron (the only schedule Hobby allows): sweeps up runs nobody was watching (SPEC.md §12, point 3).
import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { drain } from "@/lib/pipeline/drain";

export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const deadline = Date.now() + 50_000;
  const ran: string[] = [];
  while (Date.now() < deadline) {
    const r = await drain({ deadline });
    if (!r.ran && !r.mail) break;
    ran.push(r.ran ? `${r.ran}#${r.attempt}` : `mail:${r.mail}`);
  }
  return NextResponse.json({ ran });
}
