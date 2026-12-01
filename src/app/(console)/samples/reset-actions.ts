"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { resetDemo } from "@/lib/lifecycle";

/** "Reset demo data" (SPEC.md §13 demo:reset): every rehearsal starts clean. Demo deployment only. */
export async function resetDemoAction() {
  await resetDemo(await getDb());
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/vendors");
}
