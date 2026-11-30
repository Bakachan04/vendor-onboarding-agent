"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createInvite, inviteInput } from "@/lib/intake";

export type InviteState =
  | { ok: true; link: string; vendorName: string; contactEmail: string }
  | { ok: false; errors: Record<string, string>; values: Record<string, string> }
  | null;

async function origin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

export async function createInviteAction(_prev: InviteState, fd: FormData): Promise<InviteState> {
  const values = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  const parsed = inviteInput.safeParse({ ...values, createdBy: "demo:procurement" });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { ok: false, errors, values };
  }
  const { token } = await createInvite(parsed.data);
  revalidatePath("/invites");
  return {
    ok: true,
    link: `${await origin()}/onboard/${token}`,
    vendorName: parsed.data.vendorName,
    contactEmail: parsed.data.contactEmail,
  };
}
