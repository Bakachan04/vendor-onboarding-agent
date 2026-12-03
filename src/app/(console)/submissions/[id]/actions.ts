"use server";

import { revalidatePath } from "next/cache";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { closeVerificationTask, ReviewError, reviewSubmission, type ReviewAction } from "@/lib/review";

export type ActionState = { ok: true; message: string } | { ok: false; error: string } | null;

// One shared procurement reviewer identity until SSO is connected (SPEC.md §4 "Change process").
const ACTOR = "procurement:reviewer";

export async function reviewAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const submissionId = String(fd.get("submissionId") ?? "");
  const action = String(fd.get("action") ?? "") as ReviewAction;
  try {
    await reviewSubmission({
      submissionId,
      actor: ACTOR,
      action,
      note: String(fd.get("note") ?? ""),
      verificationSource: String(fd.get("verificationSource") ?? "") || undefined,
      verificationDetail: String(fd.get("verificationDetail") ?? "") || undefined,
    });
  } catch (e) {
    if (e instanceof ReviewError) return { ok: false, error: e.message };
    throw e;
  }
  scheduleDrain(); // sends the queued message on this request's heartbeat
  revalidatePath(`/submissions/${submissionId}`);
  revalidatePath("/");
  const done: Record<ReviewAction, string> = {
    approve: "Approved. The vendor and procurement messages are queued, and a bank-verification task is open.",
    reject: "Rejected. The vendor's notice is queued.",
    request_info: "Sent. The submission is waiting on the vendor.",
    confirm_rejection: "Rejection confirmed. The vendor's notice is queued.",
  };
  return { ok: true, message: done[action] };
}

export async function closeTaskAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await closeVerificationTask({
      taskId: String(fd.get("taskId") ?? ""),
      actor: ACTOR,
      outcome: fd.get("outcome") === "not_verified" ? "not_verified" : "verified",
      source: String(fd.get("source") ?? "") || undefined,
      detail: String(fd.get("detail") ?? "") || undefined,
    });
  } catch (e) {
    if (e instanceof ReviewError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/tasks");
  return { ok: true, message: "Closed, with the source recorded in the audit trail." };
}

export async function deleteSubmissionAction(submissionId: string) {
  const { getDb } = await import("@/db/client");
  const { deleteSubmission } = await import("@/lib/lifecycle");
  const { redirect } = await import("next/navigation");
  await deleteSubmission(await getDb(), submissionId, ACTOR, "request");
  revalidatePath("/");
  redirect("/");
}
