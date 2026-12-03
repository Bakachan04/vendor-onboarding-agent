"use client";

import { useState } from "react";
import { CircleCheckIcon, MessageSquareTextIcon, SendIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Resubmission } from "@/lib/resubmit";
import { shrinkImage, type Resized } from "@/lib/shrink-image";
import { FileSlot, type Slot } from "../../onboard/[token]/onboard-form";

const FIELD_LABEL: Record<string, string> = {
  gstin: "GSTIN",
  pan: "PAN",
  ifsc: "IFSC",
  legal_name: "Legal name as per PAN",
  trade_name: "Trade name (optional)",
  entity_type: "Entity type",
  state: "State you'll invoice from",
  tax_id: "Tax ID",
  iban: "IBAN",
};
const SLOT_LABEL: Record<string, string> = {
  gst_certificate: "GST registration certificate",
  gst_declaration: "Non-registration declaration",
  pan_card: "PAN card",
  bank_proof: "Cancelled cheque or bank letter",
  msme_certificate: "Udyam certificate",
};
const FIELD_CHECKS: Record<string, string[]> = { gstin: ["V1", "V2", "V3", "X4"], pan: ["V4"], entity_type: ["V5"], ifsc: ["V7"], tax_id: ["V10"], iban: ["V11"], legal_name: ["X5"], trade_name: ["X5"], state: ["X4"] };

function AskNote({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="flex gap-2 rounded-md bg-st-vendor-bg/60 px-3 py-2 text-xs text-foreground">
      <MessageSquareTextIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-st-vendor" />
      {text}
    </p>
  );
}

export function ResubmitForm({ token, open, staff = false }: { token: string; open: Resubmission; staff?: boolean }) {
  const [files, setFiles] = useState<Partial<Record<string, File>>>({});
  const [resized, setResized] = useState<Partial<Record<string, Resized>>>({});
  const [busy, setBusy] = useState<Partial<Record<string, boolean>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<{ runId: string; attempt: number } | null>(null);
  const askFor = (ids: string[]) => open.asks.find((a) => ids.includes(a.checkId))?.text;

  async function setFile(slot: string, f: File | undefined) {
    setErrors(({ [slot]: _drop, ...rest }) => (void _drop, rest));
    setResized((r) => ({ ...r, [slot]: undefined }));
    if (!f || !f.type.startsWith("image/")) {
      setFiles((x) => ({ ...x, [slot]: f }));
      return;
    }
    setBusy((b) => ({ ...b, [slot]: true }));
    const r = await shrinkImage(f);
    setBusy((b) => ({ ...b, [slot]: false }));
    setFiles((x) => ({ ...x, [slot]: r.file }));
    setResized((x) => ({ ...x, [slot]: r.resized }));
  }

  async function onSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setFormError(null);
    const fd = new FormData(ev.currentTarget);
    fd.set("token", token);
    for (const [slot, f] of Object.entries(files)) if (f) fd.append(`file:${slot}`, f, f.name);
    setPending(true);
    try {
      const res = await fetch("/api/resubmissions", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (res.ok) setDone(body);
      else {
        setErrors(body.errors ?? {});
        setFormError(body.error ?? "Something went wrong. Nothing was submitted; please try again.");
      }
    } catch {
      setFormError("Couldn't reach the server. Nothing was submitted; check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (done)
    return (
      <div className="flex flex-col gap-6">
        <Alert className="border-st-approved/30 bg-st-approved-bg">
          <CircleCheckIcon className="text-st-approved" />
          <AlertTitle>Thanks — we&apos;ve received your update</AlertTitle>
          <AlertDescription>We check it the same way as before and will be in touch. You don&apos;t need to send anything else.</AlertDescription>
        </Alert>
        {staff && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">You&apos;re signed in to the procurement console.</span>{" "}
            <a className="font-medium text-link underline" href={`/runs/${done.runId}`}>
              Watch attempt {done.attempt} live
            </a>
          </p>
        )}
      </div>
    );

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col overflow-hidden rounded-lg border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
      {open.fields.map((f) => (
        <Field key={f.name} className="border-b p-6 md:p-7" data-invalid={errors[f.name] ? true : undefined}>
          <FieldLabel htmlFor={f.name}>{FIELD_LABEL[f.name] ?? f.name}</FieldLabel>
          <AskNote text={askFor(FIELD_CHECKS[f.name] ?? [])} />
          <Input
            id={f.name}
            name={f.name}
            defaultValue={f.current}
            autoComplete="off"
            className={["gstin", "pan", "ifsc"].includes(f.name) ? "font-mono uppercase" : undefined}
            aria-invalid={errors[f.name] ? true : undefined}
          />
          <FieldError>{errors[f.name]}</FieldError>
        </Field>
      ))}
      {open.slots.map((slot) => (
        <div key={slot} className="flex flex-col gap-2 border-b p-6 md:p-7">
          <AskNote text={askFor([`D1`, `D2.${slot}`, `D3.${slot}`, `D4.${slot}`])} />
          <FileSlot
            slot={slot as Slot}
            label={SLOT_LABEL[slot] ?? slot}
            hint="PDF, JPG or PNG. Large photos are resized in your browser."
            file={files[slot]}
            resized={resized[slot]}
            busy={busy[slot]}
            error={errors[slot]}
            onChange={(f) => void setFile(slot, f)}
          />
        </div>
      ))}
      {formError && (
        <Alert variant="destructive" className="m-6 w-auto md:m-7">
          <AlertTitle>Not submitted</AlertTitle>
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <div className="flex items-center justify-between gap-4 bg-muted/30 px-6 py-4 md:px-7">
        <p className="text-xs text-muted-foreground">Everything you sent before is kept.</p>
        <Button type="submit" disabled={pending || Object.values(busy).some(Boolean)}>
          <SendIcon data-icon="inline-start" />
          {pending ? "Sending…" : "Send"}
        </Button>
      </div>
    </form>
  );
}
