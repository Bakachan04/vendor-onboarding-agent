"use client";

import { useState } from "react";
import { CircleCheckIcon, EyeIcon, EyeOffIcon, SendIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { shrinkImage, type Resized } from "@/lib/shrink-image";
import { FileSlot } from "../onboard/[token]/onboard-form";

const MAX_FILE = 4_000_000;
type Errors = Record<string, string>;

export function BankChangeForm() {
  const [file, setFileState] = useState<File | undefined>();
  const [resized, setResized] = useState<Resized | undefined>();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<{ submissionId: string; runId: string } | null>(null);
  const [show, setShow] = useState(false);
  const [acct, setAcct] = useState("");
  const [acct2, setAcct2] = useState("");
  const mismatch = acct2.length > 0 && acct.replace(/[\s-]/g, "") !== acct2.replace(/[\s-]/g, "");

  async function setFile(f: File | undefined) {
    setErrors(({ bank_proof: _drop, ...rest }) => (void _drop, rest));
    setResized(undefined);
    if (!f || !["application/pdf", "image/jpeg", "image/png"].includes(f.type)) {
      setFileState(f);
      if (f) setErrors((e) => ({ ...e, bank_proof: "Use a PDF, JPG or PNG file." }));
      return;
    }
    if (f.type === "application/pdf") {
      setFileState(f);
      if (f.size > MAX_FILE) setErrors((e) => ({ ...e, bank_proof: "This PDF is over 4 MB. Save it again at a smaller size, or upload a photo of the page." }));
      return;
    }
    setBusy(true);
    const r = await shrinkImage(f);
    setBusy(false);
    setFileState(r.file);
    setResized(r.resized);
  }

  async function onSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setFormError(null);
    if (mismatch || busy) return;
    const fd = new FormData(ev.currentTarget);
    if (file) fd.append("file:bank_proof", file, file.name);
    setPending(true);
    try {
      const res = await fetch("/api/bank-changes", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (res.status === 413) setFormError(body.error ?? "The file is too large to send.");
      else if (res.ok) {
        setDone(body);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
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
          <AlertTitle>We&apos;ve received your request</AlertTitle>
          <AlertDescription>
            Reference <span className="font-mono">{done.submissionId.slice(0, 8).toUpperCase()}</span>. We check every request the same way and will be in touch.
            Until then, payments continue to the account we already have on file.
          </AlertDescription>
        </Alert>
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Demo only:</span> procurement&apos;s live view of this request is at{" "}
          <a className="font-medium text-primary underline" href={`/runs/${done.runId}`}>
            /runs/{done.runId.slice(0, 8)}…
          </a>
          . A real requester never sees this link.
        </p>
      </div>
    );

  const err = (k: string) => errors[k];
  const inv = (k: string) => (errors[k] ? true : undefined);
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-10">
      <FieldSet>
        <FieldLegend>Which supplier</FieldLegend>
        <FieldGroup>
          <Field data-invalid={inv("vendor_gstin")}>
            <FieldLabel htmlFor="vendor_gstin">Your GSTIN</FieldLabel>
            <Input id="vendor_gstin" name="vendor_gstin" className="font-mono uppercase" maxLength={15} autoComplete="off" aria-invalid={inv("vendor_gstin")} />
            <FieldDescription>The GSTIN we already have for your business.</FieldDescription>
            <FieldError>{err("vendor_gstin")}</FieldError>
          </Field>
        </FieldGroup>
      </FieldSet>

      <Separator />

      <FieldSet>
        <FieldLegend>New bank account</FieldLegend>
        <FieldDescription>Type the account number twice. The second box doesn&apos;t accept paste.</FieldDescription>
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={inv("account_holder")} className="sm:col-span-2">
            <FieldLabel htmlFor="account_holder">Account holder name</FieldLabel>
            <Input id="account_holder" name="account_holder" autoComplete="off" aria-invalid={inv("account_holder")} />
            <FieldError>{err("account_holder")}</FieldError>
          </Field>
          <Field data-invalid={inv("account_number")}>
            <FieldLabel htmlFor="account_number">Account number</FieldLabel>
            <div className="relative">
              <Input
                id="account_number"
                name="account_number"
                type={show ? "text" : "password"}
                inputMode="numeric"
                autoComplete="off"
                className="pr-9 font-mono"
                value={acct}
                onChange={(e) => setAcct(e.target.value)}
                aria-invalid={inv("account_number")}
              />
              <Button type="button" variant="ghost" size="icon-xs" className="absolute top-1/2 right-1.5 -translate-y-1/2" aria-label={show ? "Hide account number" : "Show account number"} onClick={() => setShow((s) => !s)}>
                {show ? <EyeOffIcon /> : <EyeIcon />}
              </Button>
            </div>
            <FieldError>{err("account_number")}</FieldError>
          </Field>
          <Field data-invalid={mismatch || inv("account_number_confirm")}>
            <FieldLabel htmlFor="account_number_confirm">Account number again</FieldLabel>
            <Input
              id="account_number_confirm"
              name="account_number_confirm"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              className="font-mono"
              value={acct2}
              onChange={(e) => setAcct2(e.target.value)}
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              aria-invalid={mismatch || inv("account_number_confirm")}
            />
            <FieldError>{mismatch ? "The two account numbers don't match" : err("account_number_confirm")}</FieldError>
          </Field>
          <Field data-invalid={inv("ifsc")}>
            <FieldLabel htmlFor="ifsc">IFSC</FieldLabel>
            <Input id="ifsc" name="ifsc" className="font-mono uppercase" maxLength={11} autoComplete="off" aria-invalid={inv("ifsc")} />
            <FieldError>{err("ifsc")}</FieldError>
          </Field>
        </FieldGroup>
        <FileSlot
          slot="bank_proof"
          label="Cancelled cheque or bank letter for the new account"
          hint="PDF, JPG or PNG. Large photos are resized in your browser."
          file={file}
          resized={resized}
          busy={busy}
          error={err("bank_proof")}
          onChange={(f) => void setFile(f)}
        />
      </FieldSet>

      <Separator />

      <FieldSet>
        <FieldLegend>Who is asking</FieldLegend>
        <FieldGroup className="grid gap-4 sm:grid-cols-3">
          <Field data-invalid={inv("contact_name")}>
            <FieldLabel htmlFor="contact_name">Your name</FieldLabel>
            <Input id="contact_name" name="contact_name" autoComplete="name" aria-invalid={inv("contact_name")} />
            <FieldError>{err("contact_name")}</FieldError>
          </Field>
          <Field data-invalid={inv("contact_email")}>
            <FieldLabel htmlFor="contact_email">Email</FieldLabel>
            <Input id="contact_email" name="contact_email" type="email" autoComplete="email" aria-invalid={inv("contact_email")} />
            <FieldError>{err("contact_email")}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="contact_phone">Phone (optional)</FieldLabel>
            <Input id="contact_phone" name="contact_phone" type="tel" autoComplete="tel" />
          </Field>
        </FieldGroup>
        <Field>
          <FieldLabel htmlFor="note_to_procurement">Anything we should know? (optional)</FieldLabel>
          <Textarea id="note_to_procurement" name="note_to_procurement" rows={3} maxLength={2000} />
        </Field>
      </FieldSet>

      <Field orientation="horizontal" data-invalid={inv("test_data_confirmed")}>
        <Checkbox id="test_data_confirmed" name="test_data_confirmed" aria-invalid={inv("test_data_confirmed")} />
        <FieldContent>
          <FieldLabel htmlFor="test_data_confirmed">These are test documents, not real ones</FieldLabel>
          <FieldDescription>This is a demo. Don&apos;t upload anyone&apos;s real documents.</FieldDescription>
          <FieldError>{err("test_data_confirmed")}</FieldError>
        </FieldContent>
      </Field>

      {formError && (
        <Alert variant="destructive">
          <AlertTitle>Not submitted</AlertTitle>
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end border-t pt-6">
        <Button type="submit" size="lg" disabled={pending || busy}>
          <SendIcon data-icon="inline-start" />
          {pending ? "Submitting…" : "Submit request"}
        </Button>
      </div>
    </form>
  );
}
