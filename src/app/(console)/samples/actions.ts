"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { FIXTURES, fixtureFiles } from "@/lib/fixtures";
import { createInvite, createNewVendorSubmission, newVendorForm } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";

/**
 * "Load sample" (SPEC.md §3): creates the invite exactly as a sponsor would, then submits the committed
 * fixture through the same intake as the vendor portal. Nothing is shortcut: same validation, same pipeline.
 */
export async function runSampleAction(fd: FormData) {
  const id = String(fd.get("fixture") ?? "");
  const fx = FIXTURES.find((f) => f.id === id);
  if (!fx) throw new Error("Unknown sample");
  const { token } = await createInvite({ ...fx.invite, createdBy: "demo:load-sample" });
  const form = newVendorForm.parse(fx.form);
  const files = fixtureFiles(fx.id).map((f) => ({ slot: f.slot, filename: f.filename, bytes: f.bytes }));
  const { runId } = await createNewVendorSubmission(token, form, files);
  scheduleDrain();
  revalidatePath("/");
  redirect(`/runs/${runId}`);
}
