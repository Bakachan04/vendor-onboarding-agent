// Demo passcode gate (SPEC.md §11, DECISIONS #8): every page and API route needs the passcode cookie,
// except capabilities we issued:
//   - /onboard/<token> and POST /api/submissions: the route itself checks the invite token first;
//   - /api/cron/drain: checks Authorization: Bearer CRON_SECRET itself.
// With no DEMO_PASSCODE set: open locally, closed on Vercel (fail closed, never silently public).
import { NextResponse, type NextRequest } from "next/server";
import { NOT_CONFIGURED, PASS_COOKIE, passcodeConfigured, sessionValue } from "@/lib/passcode";
import { safeEqual } from "@/lib/crypto";

const OPEN = [
  /^\/unlock$/,
  /^\/api\/unlock$/,
  /^\/onboard\/[A-Za-z0-9_-]+$/,
  /^\/api\/submissions$/,
  /^\/resubmit\/[A-Za-z0-9_-]+$/, // a valid resubmit token is the capability (SPEC.md §11); the page and route check it
  /^\/api\/resubmissions$/,
  /^\/api\/cron\/drain$/,
];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (OPEN.some((r) => r.test(pathname))) return NextResponse.next();

  if (!passcodeConfigured()) {
    if (process.env.VERCEL) return new NextResponse(NOT_CONFIGURED, { status: 503 });
    return NextResponse.next();
  }

  const cookie = req.cookies.get(PASS_COOKIE)?.value ?? "";
  if (cookie && safeEqual(cookie, sessionValue())) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Passcode required" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/unlock";
  url.search = `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
