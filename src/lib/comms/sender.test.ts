// The outbox sender against a real SMTP server running in-process (SPEC.md §12: fault-injection uses a local
// SMTP test server). Covers at-least-once delivery, the stable Message-ID, who gets what (redirect vs direct), and give-up.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import nodemailer from "nodemailer";
import { SMTPServer } from "smtp-server";

process.env.PGLITE_DIR = "memory";
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
process.env.HMAC_KEY ??= Buffer.alloc(32, 2).toString("base64");

const { getDb } = await import("@/db/client");
const { outbox, tasks } = await import("@/db/schema");
const { enqueue } = await import("./outbox");
const { sendOne, setMailerForTests, CrashAfterAccept, MAX_EMAIL_ATTEMPTS, routeFor, isProtectedAddress } = await import("./sender");

type Received = { to: string; subject: string; messageId: string };
const received: Received[] = [];
let server: SMTPServer;
let port = 0;

beforeAll(async () => {
  server = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    onData(stream, session, cb) {
      let raw = "";
      stream.on("data", (c: Buffer) => (raw += c.toString()));
      stream.on("end", () => {
        const header = (name: string) => raw.match(new RegExp(`^${name}: (.*)$`, "mi"))?.[1]?.trim() ?? "";
        received.push({ to: session.envelope.rcptTo.map((r) => r.address).join(","), subject: header("Subject"), messageId: header("Message-ID") });
        cb();
      });
    },
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  port = (server.server.address() as { port: number }).port;
  const transport = nodemailer.createTransport({ host: "127.0.0.1", port, secure: false, ignoreTLS: true });
  setMailerForTests({
    async send(m) {
      const info = await transport.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text, messageId: m.messageId });
      return { id: info.messageId };
    },
  });
  await getDb();
});

afterAll(async () => {
  setMailerForTests(undefined);
  await new Promise<void>((r) => server.close(() => r()));
});

afterEach(async () => {
  delete process.env.FAULT_INJECT;
  received.length = 0;
  const db = await getDb();
  await db.execute(sql`DELETE FROM outbox`);
});

async function queue(key: string, to = "accounts@vendor.example") {
  const db = await getDb();
  await enqueue(db, { orgId: "demo", submissionId: "00000000-0000-0000-0000-000000000001", key, to, channel: "vendor", templateId: "receipt", subject: "We've received your submission", body: "Hello" });
  const [row] = await db.select().from(outbox).where(eq(outbox.idempotencyKey, key));
  return row;
}

describe("outbox sender", () => {
  it("a sample submission never emails the real recipient: it goes to MAIL_REDIRECT_TO", async () => {
    process.env.MAIL_REDIRECT_TO = "demo-inbox@example.com";
    await queue("k1", "finance@brightprint.in");
    expect(await sendOne(await getDb())).toMatchObject({ sent: expect.any(String) });
    expect(received).toHaveLength(1);
    expect(received[0].to).toBe("demo-inbox@example.com");
    expect(received[0].subject).toMatch(/^\[to finance@brightprint\.in\]/);
  });

  it("with no redirect configured, a sample's message isn't sent and stays queued", async () => {
    delete process.env.MAIL_REDIRECT_TO;
    const row = await queue("k2");
    expect(await sendOne(await getDb())).toBeNull();
    expect(received).toHaveLength(0);
    const db = await getDb();
    const [after] = await db.select().from(outbox).where(eq(outbox.id, row.id));
    expect(after).toMatchObject({ status: "pending", attempts: 0 });
    process.env.MAIL_REDIRECT_TO = "demo-inbox@example.com";
  });

  it("the same key enqueued twice is one message (idempotency)", async () => {
    await queue("k3");
    await queue("k3");
    const db = await getDb();
    expect(await db.select().from(outbox).where(eq(outbox.idempotencyKey, "k3"))).toHaveLength(1);
  });

  it("U-FI-3: a crash after the SMTP server accepted → resent once the lease expires, same Message-ID, one row, ends sent", async () => {
    const row = await queue("k4");
    const db = await getDb();
    process.env.FAULT_INJECT = "crash_after_smtp_accept";
    await expect(sendOne(db)).rejects.toBeInstanceOf(CrashAfterAccept);
    delete process.env.FAULT_INJECT;
    // The function "died": nothing marked it sent. Nothing is resent while the lease is still valid...
    expect(await sendOne(db)).toBeNull();
    // ...and after it expires the next drain resends it.
    await db.execute(sql`UPDATE outbox SET lease_expires_at = now() - interval '1 second' WHERE id = ${row.id}`);
    expect(await sendOne(db)).toMatchObject({ sent: row.id });
    expect(received.length).toBeGreaterThanOrEqual(1);
    expect(received.length).toBeLessThanOrEqual(2);
    expect(new Set(received.map((r) => r.messageId)).size).toBe(1);
    expect(received[0].messageId).toBe(row.messageId);
    const rows = await db.select().from(outbox).where(eq(outbox.idempotencyKey, "k4"));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("sent");
  });

  it(`a message that keeps failing is marked failed after ${MAX_EMAIL_ATTEMPTS} attempts and raises an email_failed task — never dropped`, async () => {
    const row = await queue("k5");
    const db = await getDb();
    setMailerForTests({
      async send() {
        throw new Error("SMTP 421 try again later");
      },
    });
    for (let i = 0; i < MAX_EMAIL_ATTEMPTS; i++) {
      await db.execute(sql`UPDATE outbox SET next_attempt_at = NULL WHERE id = ${row.id}`); // skip the backoff wait
      await sendOne(db);
    }
    const [after] = await db.select().from(outbox).where(eq(outbox.id, row.id));
    expect(after.status).toBe("failed");
    const t = await db.select().from(tasks).where(eq(tasks.kind, "email_failed"));
    expect(t).toHaveLength(1);
    // restore the working mailer for any later test
    const transport = nodemailer.createTransport({ host: "127.0.0.1", port, secure: false, ignoreTLS: true });
    setMailerForTests({ async send(m) { const info = await transport.sendMail({ ...m }); return { id: info.messageId }; } });
  });
});

describe("who gets a message (DECISIONS #19)", () => {
  const base = { channel: "vendor", sample: false, protectedTo: false };
  it("an address a tester typed for their own submission gets the mail itself", () => {
    process.env.MAIL_REDIRECT_TO = "me@inbox.example";
    expect(routeFor({ ...base, to: "tester@gmail.com" })).toEqual({ address: "tester@gmail.com", subjectPrefix: "" });
  });
  it("samples, internal mail and protected or undeliverable addresses go to the redirect", () => {
    process.env.MAIL_REDIRECT_TO = "me@inbox.example";
    expect(routeFor({ ...base, to: "tester@gmail.com", sample: true })?.address).toBe("me@inbox.example");
    expect(routeFor({ ...base, to: "procurement@company.in", channel: "internal" })?.address).toBe("me@inbox.example");
    expect(routeFor({ ...base, to: "x@brightprint.in", protectedTo: true })?.subjectPrefix).toBe("[to x@brightprint.in] ");
    expect(routeFor({ ...base, to: "a@vendor.example" })?.address).toBe("me@inbox.example");
    expect(routeFor({ ...base, to: "a@example.com" })?.address).toBe("me@inbox.example");
  });
  it("a direct address is sent even with no redirect set; a redirected one waits", () => {
    delete process.env.MAIL_REDIRECT_TO;
    expect(routeFor({ ...base, to: "tester@gmail.com" })?.address).toBe("tester@gmail.com");
    expect(routeFor({ ...base, to: "tester@gmail.com", sample: true })).toBeNull();
    process.env.MAIL_REDIRECT_TO = "demo-inbox@example.com";
  });
  it("sample and seeded vendor addresses are protected by domain; free-mail domains only by exact address", () => {
    expect(isProtectedAddress("finance@brightprint.in")).toBe(true);
    expect(isProtectedAddress("someone.else@brightprint.in")).toBe(true); // same company domain
    expect(isProtectedAddress("priya.menon@acmepack.in", ["acmepack.in"])).toBe(true);
    expect(isProtectedAddress("tester@gmail.com", ["vendor@gmail.com"])).toBe(false);
    expect(isProtectedAddress("vendor@gmail.com", ["vendor@gmail.com"])).toBe(true);
  });
});
