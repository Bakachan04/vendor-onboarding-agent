// POST /api/resubmissions — the vendor's resubmit link (SPEC.md §7). Reachable without the demo passcode only
// with a valid, unexpired, unused resubmit token (§11), which the intake checks before anything else.
import { NextResponse } from "next/server";
import { IntakeError, type UploadedFile } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { createResubmission } from "@/lib/resubmit";
import { MAX_TOTAL_BYTES } from "@/lib/uploads";

export const maxDuration = 60;

export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_TOTAL_BYTES + 200_000) return NextResponse.json({ error: "The upload is too large. All files together must be under 4.4 MB." }, { status: 413 });
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Couldn't read the form." }, { status: 400 });
  }
  const token = String(fd.get("token") ?? "");
  const values: Record<string, string> = {};
  const files: UploadedFile[] = [];
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("file:") && typeof v !== "string") files.push({ slot: k.slice(5), filename: v.name || "upload", bytes: Buffer.from(await v.arrayBuffer()) });
    else if (typeof v === "string" && k !== "token") values[k] = v;
  }
  try {
    const r = await createResubmission(token, values, files);
    scheduleDrain();
    return NextResponse.json(r, { status: 201 });
  } catch (e) {
    if (e instanceof IntakeError) {
      const errors = (e as IntakeError & { errors?: Record<string, string> }).errors ?? (e.field ? { [e.field]: e.message } : {});
      return NextResponse.json({ error: e.message, errors }, { status: e.message.includes("already been used") ? 410 : 422 });
    }
    console.error(e);
    return NextResponse.json({ error: "Something went wrong on our side. Nothing was submitted." }, { status: 500 });
  }
}
