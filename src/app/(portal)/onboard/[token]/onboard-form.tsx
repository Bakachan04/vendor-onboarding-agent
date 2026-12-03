"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleCheckIcon, EyeIcon, EyeOffIcon, FileTextIcon, ImageIcon, Loader2Icon, LockIcon, SendIcon, UploadIcon, XIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StepNo } from "@/components/step-no";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { shrinkImage, type Resized } from "@/lib/shrink-image";
import { cn } from "@/lib/utils";

const ENTITY_TYPES = ["Private Limited", "Public Limited", "LLP", "Partnership", "Proprietorship", "Trust", "Foreign company"].map((v) => ({
  value: v,
  label: v,
}));
const MAX_FILE = 4_000_000;
const MAX_TOTAL = 4_400_000;
const ALLOWED = ["application/pdf", "image/jpeg", "image/png"];
const PDF_TOO_BIG = (size: number) =>
  `This PDF is ${bytes(size)} and the limit is 4 MB. PDFs can't be shrunk here: save it again at a smaller size (most PDF apps have "Reduce file size"), or upload a photo of the page instead.`;

export type Slot = "gst_certificate" | "gst_declaration" | "pan_card" | "bank_proof" | "msme_certificate";
type Errors = Record<string, string>;

function bytes(n: number) {
  return n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`;
}

export function FileSlot({
  slot,
  label,
  hint,
  file,
  resized,
  busy,
  error,
  onChange,
}: {
  slot: Slot;
  label: string;
  hint: string;
  file: File | undefined;
  resized?: Resized;
  busy?: boolean;
  error?: string;
  onChange: (f: File | undefined) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const preview = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  return (
    <Field data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={`file-${slot}`}>{label}</FieldLabel>
      {busy ? (
        <div className="flex items-center gap-3 rounded-lg border bg-background p-3.5 text-sm text-muted-foreground" role="status">
          <Loader2Icon aria-hidden className="size-4 animate-spin" />
          Preparing the photo for upload…
        </div>
      ) : file ? (
        <div className="flex items-center gap-3 rounded-lg border bg-background p-2.5">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
            <img src={preview} alt="" className="size-12 rounded-md border object-cover" />
          ) : (
            <span className="grid size-12 place-items-center rounded-md border bg-muted text-muted-foreground">
              <FileTextIcon aria-hidden className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{file.name}</p>
            <p className="tabular text-xs text-muted-foreground">
              {file.type === "application/pdf" ? "PDF" : file.type.replace("image/", "").toUpperCase()} · {bytes(file.size)}
            </p>
            {resized && (
              <p className="tabular text-xs text-muted-foreground">
                Resized in your browser from {resized.from.width}×{resized.from.height} ({bytes(resized.from.bytes)}) to {resized.to.width}×
                {resized.to.height}
              </p>
            )}
          </div>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${file.name}`} onClick={() => onChange(undefined)}>
            <XIcon />
          </Button>
        </div>
      ) : (
        <label
          htmlFor={`file-${slot}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) onChange(f);
          }}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-lg border border-dashed bg-background p-3.5 text-sm transition-colors hover:border-primary/50 hover:bg-accent/40",
            over && "border-primary bg-accent",
            error && "border-destructive/60",
          )}
        >
          <span className="grid size-9 place-items-center rounded-md bg-muted text-muted-foreground">
            {slot === "bank_proof" ? <ImageIcon aria-hidden className="size-4" /> : <UploadIcon aria-hidden className="size-4" />}
          </span>
          <span className="flex flex-col">
            <span className="font-medium">Drop a file or browse</span>
            <span className="text-xs text-muted-foreground">{hint}</span>
          </span>
        </label>
      )}
      <input
        ref={inputRef}
        id={`file-${slot}`}
        type="file"
        className="sr-only"
        accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
        onChange={(e) => {
          onChange(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <FieldError>{error}</FieldError>
    </Field>
  );
}

export function OnboardForm({
  token,
  defaults,
  staff = false,
}: {
  token: string;
  staff?: boolean;
  defaults: { legal_name: string; contact_name: string; contact_email: string; contact_phone: string };
}) {
  const [files, setFiles] = useState<Partial<Record<Slot, File>>>({});
  const [resized, setResized] = useState<Partial<Record<Slot, Resized>>>({});
  const [busy, setBusy] = useState<Partial<Record<Slot, boolean>>>({});
  const picks = useRef<Partial<Record<Slot, number>>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<{ submissionId: string; runId: string } | null>(null);
  const [notGst, setNotGst] = useState(false);
  const [country, setCountry] = useState("India");
  const [showAcct, setShowAcct] = useState(false);
  const [acct, setAcct] = useState("");
  const [acct2, setAcct2] = useState("");
  const india = country.trim().toLowerCase() === "india";
  const mismatch = acct2.length > 0 && acct.replace(/[\s-]/g, "") !== acct2.replace(/[\s-]/g, "");

  const setSlotError = (slot: Slot, message?: string) =>
    setErrors((prev) => {
      const next = { ...prev };
      if (message) next[slot] = message;
      else delete next[slot];
      return next;
    });

  async function setFile(slot: Slot, picked: File | undefined) {
    // A later pick for the same slot wins, even if an earlier photo is still being resized.
    const pick = (picks.current[slot] = (picks.current[slot] ?? 0) + 1);
    setSlotError(slot);
    setResized((r) => ({ ...r, [slot]: undefined }));

    if (!picked || !ALLOWED.includes(picked.type)) {
      setFiles((f) => ({ ...f, [slot]: picked }));
      if (picked) setSlotError(slot, "Use a PDF, JPG or PNG file.");
      return;
    }
    if (picked.type === "application/pdf") {
      setFiles((f) => ({ ...f, [slot]: picked }));
      if (picked.size > MAX_FILE) setSlotError(slot, PDF_TOO_BIG(picked.size));
      return;
    }

    setBusy((b) => ({ ...b, [slot]: true }));
    const { file, resized: r } = await shrinkImage(picked);
    if (picks.current[slot] !== pick) return;
    setBusy((b) => ({ ...b, [slot]: false }));
    setFiles((f) => ({ ...f, [slot]: file }));
    setResized((prev) => ({ ...prev, [slot]: r }));
    if (file.size > MAX_FILE) setSlotError(slot, `This image is ${bytes(file.size)} and couldn't be reduced below 4 MB. Try a JPG photo instead.`);
  }

  const anyBusy = Object.values(busy).some(Boolean);

  async function onSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setFormError(null);
    const total = Object.values(files).reduce((n, f) => n + (f?.size ?? 0), 0);
    if (total > MAX_TOTAL) {
      setFormError(`All files together are ${bytes(total)}; the limit is 4.4 MB. Try a smaller scan or photo.`);
      return;
    }
    if (mismatch || anyBusy) return;
    const fd = new FormData(ev.currentTarget);
    fd.set("token", token);
    for (const [slot, f] of Object.entries(files)) if (f) fd.append(`file:${slot}`, f, f.name);
    setPending(true);
    try {
      const res = await fetch("/api/submissions", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (res.status === 413) {
        // Vercel rejects bodies over 4.5 MB before our code runs, with a non-JSON page.
        setFormError(body.error ?? "The files are too large to send. All files together must be under 4.4 MB.");
      } else if (res.ok) {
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

  if (done) {
    return (
      <div className="flex flex-col gap-6">
        <Alert className="border-st-approved/30 bg-st-approved-bg">
          <CircleCheckIcon className="text-st-approved" />
          <AlertTitle>We&apos;ve received your details</AlertTitle>
          <AlertDescription>
            Reference <span className="font-mono">{done.submissionId.slice(0, 8).toUpperCase()}</span>. We check every submission the same way and
            will email you if we need anything else.
          </AlertDescription>
        </Alert>
        {staff && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">You&apos;re signed in to the procurement console.</span>{" "}
            <a className="font-medium text-link underline" href={`/runs/${done.runId}`}>
              Watch this run live
            </a>
          </p>
        )}
      </div>
    );
  }

  const err = (k: string) => errors[k];
  const inv = (k: string) => (errors[k] ? true : undefined);

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col overflow-hidden rounded-lg border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)]">
      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={1} />Business</FieldLegend>
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={inv("legal_name")} className="sm:col-span-2">
            <FieldLabel htmlFor="legal_name">Legal name as per PAN</FieldLabel>
            <Input id="legal_name" name="legal_name" defaultValue={defaults.legal_name} aria-invalid={inv("legal_name")} />
            <FieldDescription>Exactly as printed on the PAN card, not your brand or shop name.</FieldDescription>
            <FieldError>{err("legal_name")}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="trade_name">Trade name (optional)</FieldLabel>
            <Input id="trade_name" name="trade_name" />
          </Field>
          <Field data-invalid={inv("entity_type")}>
            <FieldLabel htmlFor="entity_type">Entity type</FieldLabel>
            <Select name="entity_type" items={ENTITY_TYPES}>
              <SelectTrigger id="entity_type" className="w-full" aria-invalid={inv("entity_type")}>
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {ENTITY_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldError>{err("entity_type")}</FieldError>
          </Field>
          <Field data-invalid={inv("address_line")} className="sm:col-span-2">
            <FieldLabel htmlFor="address_line">Registered address</FieldLabel>
            <Input id="address_line" name="address_line" autoComplete="street-address" aria-invalid={inv("address_line")} />
            <FieldError>{err("address_line")}</FieldError>
          </Field>
          <Field data-invalid={inv("city")}>
            <FieldLabel htmlFor="city">City</FieldLabel>
            <Input id="city" name="city" autoComplete="address-level2" aria-invalid={inv("city")} />
            <FieldError>{err("city")}</FieldError>
          </Field>
          <Field data-invalid={inv("state")}>
            <FieldLabel htmlFor="state">State</FieldLabel>
            <Input id="state" name="state" autoComplete="address-level1" aria-invalid={inv("state")} />
            <FieldError>{err("state")}</FieldError>
          </Field>
          <Field data-invalid={inv("pincode")}>
            <FieldLabel htmlFor="pincode">PIN code</FieldLabel>
            <Input id="pincode" name="pincode" inputMode="numeric" autoComplete="postal-code" aria-invalid={inv("pincode")} />
            <FieldError>{err("pincode")}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="country">Country</FieldLabel>
            <Input id="country" name="country" value={country} onChange={(e) => setCountry(e.target.value)} autoComplete="country-name" />
          </Field>
        </FieldGroup>
      </FieldSet>

      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={2} />Tax registration</FieldLegend>
        {india ? (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={inv("pan")}>
              <FieldLabel htmlFor="pan">PAN</FieldLabel>
              <Input id="pan" name="pan" className="font-mono uppercase" maxLength={10} autoComplete="off" aria-invalid={inv("pan")} />
              <FieldError>{err("pan")}</FieldError>
            </Field>
            <Field data-invalid={inv("gstin")}>
              <FieldLabel htmlFor="gstin">GSTIN</FieldLabel>
              <Input id="gstin" name="gstin" className="font-mono uppercase" maxLength={15} disabled={notGst} autoComplete="off" aria-invalid={inv("gstin")} />
              <FieldError>{err("gstin")}</FieldError>
            </Field>
            <Field orientation="horizontal" className="sm:col-span-2">
              <Checkbox id="not_gst_registered" name="not_gst_registered" checked={notGst} onCheckedChange={(v) => setNotGst(!!v)} />
              <FieldContent>
                <FieldLabel htmlFor="not_gst_registered">Not GST registered</FieldLabel>
                <FieldDescription>You&apos;ll upload a declaration of non-registration instead of a GST certificate.</FieldDescription>
              </FieldContent>
            </Field>
          </FieldGroup>
        ) : (
          <FieldGroup>
            <Field data-invalid={inv("tax_id")}>
              <FieldLabel htmlFor="tax_id">Tax ID (e.g. EU VAT ID)</FieldLabel>
              <Input id="tax_id" name="tax_id" className="font-mono uppercase" aria-invalid={inv("tax_id")} />
              <FieldError>{err("tax_id")}</FieldError>
            </Field>
          </FieldGroup>
        )}
      </FieldSet>

      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={3} />Bank account for payments</FieldLegend>
        <FieldDescription>Type the account number twice, like adding a payee in net banking. The second box doesn&apos;t accept paste.</FieldDescription>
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
                type={showAcct ? "text" : "password"}
                inputMode="numeric"
                autoComplete="off"
                className="pr-9 font-mono"
                value={acct}
                onChange={(e) => setAcct(e.target.value)}
                aria-invalid={inv("account_number")}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute top-1/2 right-1.5 -translate-y-1/2"
                aria-label={showAcct ? "Hide account number" : "Show account number"}
                onClick={() => setShowAcct((s) => !s)}
              >
                {showAcct ? <EyeOffIcon /> : <EyeIcon />}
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
          {india ? (
            <Field data-invalid={inv("ifsc")}>
              <FieldLabel htmlFor="ifsc">IFSC</FieldLabel>
              <Input id="ifsc" name="ifsc" className="font-mono uppercase" maxLength={11} autoComplete="off" aria-invalid={inv("ifsc")} />
              <FieldError>{err("ifsc")}</FieldError>
            </Field>
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor="iban">IBAN</FieldLabel>
                <Input id="iban" name="iban" className="font-mono uppercase" />
              </Field>
              <Field>
                <FieldLabel htmlFor="swift">SWIFT / BIC</FieldLabel>
                <Input id="swift" name="swift" className="font-mono uppercase" />
              </Field>
            </>
          )}
        </FieldGroup>
      </FieldSet>

      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={4} />Contact</FieldLegend>
        <FieldGroup className="grid gap-4 sm:grid-cols-3">
          <Field data-invalid={inv("contact_name")}>
            <FieldLabel htmlFor="contact_name">Name</FieldLabel>
            <Input id="contact_name" name="contact_name" defaultValue={defaults.contact_name} autoComplete="name" aria-invalid={inv("contact_name")} />
            <FieldError>{err("contact_name")}</FieldError>
          </Field>
          <Field data-invalid={inv("contact_email")}>
            <FieldLabel htmlFor="contact_email">Email</FieldLabel>
            <Input id="contact_email" name="contact_email" type="email" defaultValue={defaults.contact_email} autoComplete="email" aria-invalid={inv("contact_email")} />
            <FieldError>{err("contact_email")}</FieldError>
          </Field>
          <Field data-invalid={inv("contact_phone")}>
            <FieldLabel htmlFor="contact_phone">Phone</FieldLabel>
            <Input id="contact_phone" name="contact_phone" type="tel" defaultValue={defaults.contact_phone} autoComplete="tel" aria-invalid={inv("contact_phone")} />
            <FieldError>{err("contact_phone")}</FieldError>
          </Field>
        </FieldGroup>
      </FieldSet>

      <FieldSet className="border-b p-6 md:p-7 [&>legend+*]:clear-both">
        <FieldLegend className="float-left mb-2 flex w-full items-center gap-2.5 [&+*]:clear-both"><StepNo n={5} />Documents</FieldLegend>
        <FieldDescription>
          PDF, JPG or PNG. A clear phone photo is fine: large photos are resized in your browser before upload. PDFs must be under 4 MB each.
        </FieldDescription>
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          {india && !notGst && (
            <FileSlot slot="gst_certificate" label="GST registration certificate" hint="Form REG-06 from the GST portal" file={files.gst_certificate} resized={resized.gst_certificate} busy={busy.gst_certificate} error={err("gst_certificate")} onChange={(f) => setFile("gst_certificate", f)} />
          )}
          {india && notGst && (
            <FileSlot slot="gst_declaration" label="Non-registration declaration" hint="Signed, on letterhead" file={files.gst_declaration} resized={resized.gst_declaration} busy={busy.gst_declaration} error={err("gst_declaration")} onChange={(f) => setFile("gst_declaration", f)} />
          )}
          {india && (
            <FileSlot slot="pan_card" label="PAN card" hint="e-PAN or a scan of the card" file={files.pan_card} resized={resized.pan_card} busy={busy.pan_card} error={err("pan_card")} onChange={(f) => setFile("pan_card", f)} />
          )}
          <FileSlot slot="bank_proof" label="Cancelled cheque or bank letter" hint="Shows the account number and IFSC" file={files.bank_proof} resized={resized.bank_proof} busy={busy.bank_proof} error={err("bank_proof")} onChange={(f) => setFile("bank_proof", f)} />
          <FileSlot slot="msme_certificate" label="Udyam certificate (optional)" hint="Only if MSME registered" file={files.msme_certificate} resized={resized.msme_certificate} busy={busy.msme_certificate} error={err("msme_certificate")} onChange={(f) => setFile("msme_certificate", f)} />
        </FieldGroup>
      </FieldSet>

      <Field className="p-6 md:p-7">
        <FieldLabel htmlFor="note_to_procurement">Anything we should know? (optional)</FieldLabel>
        <Textarea id="note_to_procurement" name="note_to_procurement" rows={3} maxLength={2000} />
      </Field>


      {formError && (
        <Alert variant="destructive" className="mx-6 mb-6 w-auto md:mx-7">
          <AlertTitle>Not submitted</AlertTitle>
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center justify-between gap-4 border-t bg-muted/30 px-6 py-4 md:px-7">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <LockIcon aria-hidden className="size-3.5" /> Account numbers are encrypted when you submit.
        </p>
        <Button type="submit" size="lg" disabled={pending || anyBusy}>
          <SendIcon data-icon="inline-start" />
          {pending ? "Submitting…" : "Submit for review"}
        </Button>
      </div>
    </form>
  );
}
