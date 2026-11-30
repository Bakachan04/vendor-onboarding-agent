import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { NOT_CONFIGURED, PASS_COOKIE, passcodeConfigured, sessionValue } from "@/lib/passcode";

// Per-instance attempt limit: a speed bump, not a guarantee (a shared limiter is in the Day 6 security pass).
const attempts = new Map<string, { n: number; reset: number }>();
const LIMIT = 10;
const WINDOW_MS = 10 * 60_000;

export async function POST(req: Request) {
  if (!passcodeConfigured()) {
    // Same rule as the proxy: open locally, closed on Vercel (never report success for a gate that isn't set up).
    if (process.env.VERCEL) return NextResponse.json({ error: NOT_CONFIGURED }, { status: 503 });
    return NextResponse.json({ ok: true });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const now = Date.now();
  const a = attempts.get(ip);
  const cur = a && a.reset > now ? a : { n: 0, reset: now + WINDOW_MS };
  if (cur.n >= LIMIT) return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });

  const fd = await req.formData().catch(() => null);
  const code = String(fd?.get("passcode") ?? "");
  const next = String(fd?.get("next") ?? "/");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  if (!safeEqual(code, process.env.DEMO_PASSCODE!)) {
    attempts.set(ip, { ...cur, n: cur.n + 1 });
    return NextResponse.redirect(new URL(`/unlock?error=1&next=${encodeURIComponent(safeNext)}`, req.url), 303);
  }
  attempts.delete(ip);
  const res = NextResponse.redirect(new URL(safeNext, req.url), 303);
  res.cookies.set(PASS_COOKIE, sessionValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
