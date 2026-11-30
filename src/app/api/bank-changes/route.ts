// POST /api/bank-changes — the vendor-side "update bank details" form (SPEC.md §3 B). No invite: the
// request names an existing vendor by GSTIN, and everything about the vendor's identity comes from the
// vendor master. Behind the demo passcode like every route except invite/resubmit capabilities (§11).
import { NextResponse } from "next/server";
import { bankChangeForm, createBankChangeSubmission, IntakeError, type UploadedFile } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { MAX_TOTAL_BYTES } from "@/lib/uploads";

export const maxDuration = 60;

export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_TOTAL_BYTES + 200_000) return NextResponse.json({ error: "The upload is too large. The file must be under 4 MB." }, { status: 413 });
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Couldn't read the form." }, { status: 400 });
  }
  const raw: Record<string, unknown> = {};
  const files: UploadedFile[] = [];
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("file:") && typeof v !== "string") files.push({ slot: k.slice(5), filename: v.name || "upload", bytes: Buffer.from(await v.arrayBuffer()) });
    else if (typeof v === "string") raw[k] = v;
  }
  raw.test_data_confirmed = raw.test_data_confirmed === "on" || raw.test_data_confirmed === "true";
  const parsed = bankChangeForm.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return NextResponse.json({ error: "Some fields need attention.", errors }, { status: 422 });
  }
  try {
    const result = await createBankChangeSubmission(parsed.data, files);
    scheduleDrain();
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof IntakeError) return NextResponse.json({ error: e.message, errors: e.field ? { [e.field]: e.message } : {} }, { status: 422 });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong on our side. Nothing was submitted." }, { status: 500 });
  }
}
