"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { resetDemo } from "@/lib/lifecycle";

/** "Reset all data" (SPEC.md §13): delete every submission and reseed the vendor master. */
export async function resetAllAction() {
  await resetDemo(await getDb());
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/vendors");
}
