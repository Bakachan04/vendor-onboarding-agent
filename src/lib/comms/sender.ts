// The outbox sender (SPEC.md §12 point 7): driven by drain(), like every other piece of work. Claims one
// message with a lease, sends it, then marks it sent — at-least-once. A crash after the SMTP server accepted
// the message but before it was marked sent means it's sent again, with the same Message-ID (many clients,
// Gmail included, merge those). Five failed attempts → marked failed and an email_failed task; never dropped.
//
// Demo safety: the fixture vendors' addresses may belong to real companies. The demo org therefore never
// emails anyone directly — every message goes to MAIL_REDIRECT_TO with the original recipient in the
// subject, and with no redirect configured nothing is sent at all. Real orgs send to real recipients.
import { eq, sql } from "drizzle-orm";
import nodemailer from "nodemailer";
import { rowsOf, type DB } from "@/db/client";
import { orgs, outbox, tasks } from "@/db/schema";

export type OutgoingMail = { from: string; to: string; subject: string; text: string; messageId: string };
export interface Mailer {
  send(m: OutgoingMail): Promise<{ id: string }>;
}

export const MAX_EMAIL_ATTEMPTS = 5;
const LEASE_S = 30;

function mailerFromEnv(): Mailer | null {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;
  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  return {
    async send(m) {
      const info = await transport.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text, messageId: m.messageId });
      return { id: info.messageId ?? m.messageId };
    },
  };
}

let override: Mailer | null | undefined;
export function setMailerForTests(m: Mailer | null | undefined) {
  override = m;
}
const mailer = () => (override !== undefined ? override : mailerFromEnv());
const fromAddress = () => `Demo Co. Procurement <${process.env.GMAIL_USER ?? "procurement@demo-co.example"}>`;

/** Where a message really goes: the demo redirect, the real recipient for a real org, or nowhere. */
export function routeFor(to: string, orgIsDemo: boolean): { address: string; subjectPrefix: string } | null {
  const redirect = process.env.MAIL_REDIRECT_TO;
  if (redirect) return { address: redirect, subjectPrefix: `[demo, to ${to}] ` };
  if (orgIsDemo) return null;
  return { address: to, subjectPrefix: "" };
}

/** Why nothing is being sent, for the UI ("Queued — …"), or null when sending is configured. */
export function sendingBlockedReason(): string | null {
  if (!mailer()) return "email isn't configured (GMAIL_USER / GMAIL_APP_PASSWORD)";
  if (!process.env.MAIL_REDIRECT_TO) return "demo messages go to MAIL_REDIRECT_TO, which isn't set";
  return null;
}

type Row = { id: string; org_id: string; submission_id: string | null; to: string; subject: string; body: string; message_id: string; attempts: number };

/** Send at most one message. Returns what happened, or null if there was nothing to send. */
export async function sendOne(db: DB): Promise<{ sent?: string; failed?: string; retry?: string } | null> {
  const m = mailer();
  if (!m) return null;
  const [row] = rowsOf<Row>(
    await db.execute(sql`
      UPDATE outbox SET status = 'sending', attempts = attempts + 1, lease_expires_at = now() + (${LEASE_S} * interval '1 second')
      WHERE id = (
        SELECT id FROM outbox
        WHERE (status = 'pending' OR (status = 'sending' AND lease_expires_at < now()))
          AND attempts < ${MAX_EMAIL_ATTEMPTS}
          AND (next_attempt_at IS NULL OR next_attempt_at <= now())
        ORDER BY created_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED)
      RETURNING id, org_id, submission_id, "to", subject, body, message_id, attempts`),
  );
  if (!row) return null;
  const [org] = await db.select({ isDemo: orgs.isDemo }).from(orgs).where(eq(orgs.id, row.org_id));
  const route = routeFor(row.to, !!org?.isDemo);
  if (!route) {
    // Nowhere safe to send it: back to pending, untouched, until a redirect is configured.
    await db.execute(sql`UPDATE outbox SET status = 'pending', attempts = attempts - 1, lease_expires_at = NULL WHERE id = ${row.id}`);
    return null;
  }
  try {
    const res = await m.send({ from: fromAddress(), to: route.address, subject: route.subjectPrefix + row.subject, text: row.body, messageId: row.message_id });
    // Fault hook (tests only): die after the SMTP server accepted, before we record it (§12 U-FI-3).
    if (process.env.NODE_ENV !== "production" && process.env.FAULT_INJECT === "crash_after_smtp_accept") throw new CrashAfterAccept();
    await db
      .update(outbox)
      .set({ status: "sent", sentAt: new Date(), providerId: res.id, deliveredTo: route.address, leaseExpiresAt: null, lastError: null })
      .where(eq(outbox.id, row.id));
    return { sent: row.id };
  } catch (e) {
    if (e instanceof CrashAfterAccept) throw e; // a crash does no cleanup: the lease expires and the next drain resends
    const error = e instanceof Error ? e.message : String(e);
    if (row.attempts >= MAX_EMAIL_ATTEMPTS) {
      await db.transaction(async (tx) => {
        await tx.update(outbox).set({ status: "failed", lastError: error, leaseExpiresAt: null }).where(eq(outbox.id, row.id));
        await tx.insert(tasks).values({
          orgId: row.org_id,
          submissionId: row.submission_id,
          kind: "email_failed",
          payload: { title: `Email failed after ${row.attempts} attempts: “${row.subject}”`, outboxId: row.id, to: row.to, error },
        });
      });
      return { failed: row.id };
    }
    // Exponential backoff: 30 s, 60 s, 120 s, 240 s.
    const wait = 30 * 2 ** (row.attempts - 1);
    await db.execute(sql`UPDATE outbox SET status = 'pending', last_error = ${error}, lease_expires_at = NULL, next_attempt_at = now() + (${wait} * interval '1 second') WHERE id = ${row.id}`);
    return { retry: row.id };
  }
}

export class CrashAfterAccept extends Error {
  constructor() {
    super("fault injected: crash after SMTP accept");
  }
}
