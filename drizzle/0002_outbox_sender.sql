ALTER TABLE "outbox" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbox" ADD COLUMN "delivered_to" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "resubmit_expires_at" timestamp with time zone;