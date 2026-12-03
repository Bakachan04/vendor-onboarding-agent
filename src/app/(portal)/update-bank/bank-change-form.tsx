"use client";

import { useState } from "react";
import { CircleCheckIcon, EyeIcon, EyeOffIcon, SendIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { StepNo } from "@/components/step-no";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { shrinkImage, type Resized } from "@/lib/shrink-image";
import { FileSlot } from "../onboard/[token]/onboard-form";

const MAX_FILE = 4_000_000;
type Errors = Record<string, string>;

export function BankChangeForm() {
  const staff = true; // /update-bank sits behind the console passcode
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
        {staff && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">You&apos;re signed in to the procurement console.</span>{" "}
            <a className="font-medium text-link underline" href={`/runs/${done.runId}`}>
              Watch this request live
            </a>
          </p>
        )}
      </div>
    );

  const err = (k: string) => errors[k];
  const inv = (k: string) => (errors[k] ? true : undefined);
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col overflow-hidden rounded-lg border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={1} />Which supplier</FieldLegend>
        <FieldGroup>
          <Field data-invalid={inv("vendor_gstin")}>
            <FieldLabel htmlFor="vendor_gstin">Your GSTIN</FieldLabel>
            <Input id="vendor_gstin" name="vendor_gstin" className="font-mono uppercase" maxLength={15} autoComplete="off" aria-invalid={inv("vendor_gstin")} />
            <FieldDescription>The GSTIN we already have for your business.</FieldDescription>
            <FieldError>{err("vendor_gstin")}</FieldError>
          </Field>
        </FieldGroup>
      </FieldSet>

      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={2} />New bank account</FieldLegend>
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

      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={3} />Who is asking</FieldLegend>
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


      {formError && (
        <Alert variant="destructive" className="mx-6 mb-6 w-auto md:mx-7">
          <AlertTitle>Not submitted</AlertTitle>
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end border-t bg-muted/30 px-6 py-4 md:px-7">
        <Button type="submit" size="lg" disabled={pending || busy}>
          <SendIcon data-icon="inline-start" />
          {pending ? "Submitting…" : "Submit request"}
        </Button>
      </div>
    </form>
  );
}
