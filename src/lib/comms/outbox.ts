// Transactional outbox (SPEC.md §12 point 7). Stages never send mail: they insert a row in the same
// transaction as the state change it reports, keyed by a unique idempotency key, so a re-run stage can't
// enqueue twice. The sender (Day 5) claims rows with a lease and sends at-least-once; every resend
// carries the same Message-ID, derived from the key.
import { createHash } from "node:crypto";
import type { DB } from "@/db/client";
import { outbox } from "@/db/schema";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export type OutboxMessage = {
  key: string;
  to: string;
  channel: "vendor" | "contact_on_file" | "internal";
  templateId: string;
  subject: string;
  body: string;
};

export const messageIdFor = (key: string) => `<${createHash("sha256").update(key).digest("hex").slice(0, 32)}@vendor-onboarding.demo>`;

export async function enqueue(tx: Tx | DB, m: OutboxMessage & { orgId: string; submissionId: string; runId?: string | null }) {
  await tx
    .insert(outbox)
    .values({
      orgId: m.orgId,
      submissionId: m.submissionId,
      runId: m.runId ?? null,
      idempotencyKey: m.key,
      messageId: messageIdFor(m.key),
      to: m.to,
      channel: m.channel,
      templateId: m.templateId,
      subject: m.subject,
      body: m.body,
    })
    .onConflictDoNothing({ target: outbox.idempotencyKey });
}
