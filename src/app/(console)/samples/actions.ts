"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { FIXTURES, fixtureFiles } from "@/lib/fixtures";
import { bankChangeForm, createBankChangeSubmission, createInvite, createNewVendorSubmission, newVendorForm } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";

/**
 * "Load sample" (SPEC.md §3): a new vendor gets a real invite exactly as a sponsor would create it, then the
 * committed fixture goes through the same intake as the vendor portal; a bank change goes through the same
 * intake as /update-bank. Nothing is shortcut: same validation, same pipeline.
 */
export async function runSampleAction(fd: FormData) {
  const id = String(fd.get("fixture") ?? "");
  const fx = FIXTURES.find((f) => f.id === id);
  if (!fx) throw new Error("Unknown sample");
  const files = fixtureFiles(fx.id).map((f) => ({ slot: f.slot, filename: f.filename, bytes: f.bytes }));
  let runId: string;
  if (fx.type === "bank_change") {
    ({ runId } = await createBankChangeSubmission(bankChangeForm.parse(fx.form), files));
  } else {
    const { token } = await createInvite({ ...fx.invite!, createdBy: "procurement:sample" });
    ({ runId } = await createNewVendorSubmission(token, newVendorForm.parse(fx.form), files));
  }
  scheduleDrain();
  revalidatePath("/");
  redirect(`/runs/${runId}`);
}
