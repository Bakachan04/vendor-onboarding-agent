"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { resolveValueTask, TaskError } from "@/lib/tasks";

export type ResolveState = { ok: true; runId: string | null; remaining: number } | { ok: false; error: string } | null;

// One shared procurement reviewer identity until SSO is connected (SPEC.md §4 "Change process").
const ACTOR = "procurement:reviewer";

export async function resolveTaskAction(_prev: ResolveState, fd: FormData): Promise<ResolveState> {
  let r: Awaited<ReturnType<typeof resolveValueTask>>;
  try {
    r = await resolveValueTask({ taskId: String(fd.get("taskId") ?? ""), actor: ACTOR, value: String(fd.get("value") ?? "") });
  } catch (e) {
    if (e instanceof TaskError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/tasks");
  revalidatePath("/");
  if (r.rerun) {
    scheduleDrain();
    redirect(`/runs/${r.rerun}`); // watch the checks re-run with the person's value
  }
  return { ok: true, runId: null, remaining: r.remaining };
}
