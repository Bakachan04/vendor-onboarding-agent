// POST /api/submissions — the vendor portal's submit (SPEC.md §11 "Pipeline").
// Reachable without the demo passcode only with a valid invite token, which is checked first.
import { NextResponse } from "next/server";
import { createNewVendorSubmission, findOpenInvite, IntakeError, newVendorForm, type UploadedFile } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { MAX_TOTAL_BYTES } from "@/lib/uploads";

export const maxDuration = 60;

const BOOLEANS = ["not_gst_registered", "msme_registered", "test_data_confirmed"];

export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_TOTAL_BYTES + 200_000) {
    return NextResponse.json({ error: "The upload is too large. All files together must be under 4.4 MB." }, { status: 413 });
  }

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Couldn't read the form." }, { status: 400 });
  }

  const token = String(fd.get("token") ?? "");
  if (!token || !(await findOpenInvite(token))) {
    return NextResponse.json({ error: "This invitation link has already been used or has expired." }, { status: 401 });
  }

  const raw: Record<string, unknown> = {};
  const files: UploadedFile[] = [];
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("file:") && typeof v !== "string") {
      files.push({ slot: k.slice(5), filename: v.name || "upload", bytes: Buffer.from(await v.arrayBuffer()) });
    } else if (typeof v === "string" && k !== "token") {
      raw[k] = v;
    }
  }
  for (const b of BOOLEANS) raw[b] = raw[b] === "on" || raw[b] === "true";

  const parsed = newVendorForm.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return NextResponse.json({ error: "Some fields need attention.", errors }, { status: 422 });
  }

  try {
    const result = await createNewVendorSubmission(token, parsed.data, files);
    scheduleDrain(); // start the run right after responding
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof IntakeError) {
      return NextResponse.json({ error: e.message, errors: e.field ? { [e.field]: e.message } : {} }, { status: 422 });
    }
    console.error(e);
    return NextResponse.json({ error: "Something went wrong on our side. Nothing was submitted." }, { status: 500 });
  }
}
