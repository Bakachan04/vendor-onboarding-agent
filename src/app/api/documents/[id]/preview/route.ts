// GET /api/documents/[id]/preview — a reviewer sees the document beside the value they enter (SPEC.md §9).
// Uploads are never rendered as HTML or served as the file the vendor sent: images go out as images with the
// sniffed type, and a PDF's first page is rendered to PNG on the server. Locked down with nosniff and a
// sandboxing CSP. Passcode-gated like every console route (proxy.ts).
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { documentBlobs, documents } from "@/db/schema";
import { renderPdfPage } from "@/lib/extract/pdf";
import { sniffMime } from "@/lib/uploads";

export const maxDuration = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, ctx: RouteContext<"/api/documents/[id]/preview">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const db = await getDb();
  const [doc] = await db.select().from(documents).where(eq(documents.id, id));
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [blob] = await db.select().from(documentBlobs).where(eq(documentBlobs.sha256, doc.sha256));
  if (!blob) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const mime = sniffMime(blob.bytes);
  let body: Buffer;
  let type: string;
  if (mime === "application/pdf") {
    body = await renderPdfPage(blob.bytes, 1, 1.6);
    type = "image/png";
  } else if (mime === "image/jpeg" || mime === "image/png") {
    body = blob.bytes;
    type = mime;
  } else return NextResponse.json({ error: "Unsupported" }, { status: 415 });
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=300",
    },
  });
}
