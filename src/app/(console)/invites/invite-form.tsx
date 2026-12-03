"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, CopyIcon, ExternalLinkIcon, MailIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createInviteAction, type InviteState } from "./actions";

const SOURCES = [
  { value: "quote", label: "From their quote" },
  { value: "email_thread", label: "From an email thread" },
  { value: "meeting", label: "Met in person" },
  { value: "other", label: "Other" },
];

export function InviteForm() {
  const [state, action, pending] = useActionState<InviteState, FormData>(createInviteAction, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [copied, setCopied] = useState(false);
  const errors = state && !state.ok ? state.errors : {};
  const values = state && !state.ok ? state.values : {};
  const [noSponsor, setNoSponsor] = useState(values.noSponsor === "on");

  return (
    <div className="flex flex-col gap-6">
      {state?.ok && (
        <Alert className="border-st-approved/30 bg-st-approved-bg">
          <CheckIcon className="text-st-approved" />
          <AlertTitle>Invite created for {state.vendorName}</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <span>
              Single use, expires in 14 days. Send it to {state.contactEmail}, or open it yourself.
            </span>
            <code className="block truncate rounded-md border bg-card px-3 py-2 font-mono text-xs text-foreground">{state.link}</code>
            <span className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(state.link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
                {copied ? "Copied" : "Copy link"}
              </Button>
              <Link
                href={new URL(state.link).pathname}
                target="_blank"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[0.8rem] font-medium text-primary hover:underline"
              >
                Open as the vendor
                <ExternalLinkIcon className="size-3.5" />
              </Link>
            </span>
          </AlertDescription>
        </Alert>
      )}

      <form ref={formRef} action={action} className="rounded-xl border bg-card p-6">
        <FieldGroup>
          <FieldSet>
            <FieldLegend>Who needs this vendor</FieldLegend>
            <FieldDescription>An employee vouches for every new vendor. That&apos;s the first control against fake vendors.</FieldDescription>
            <Field orientation="horizontal">
              <Checkbox id="noSponsor" name="noSponsor" checked={noSponsor} onCheckedChange={(v) => setNoSponsor(v === true)} />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="noSponsor">No individual sponsor (sourced by procurement)</FieldLabel>
                <FieldDescription>
                  For a vendor procurement found itself, such as an RFQ winner. A person must sign off the approval, even when every check passes.
                </FieldDescription>
              </div>
            </Field>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!errors.sponsorName || undefined} data-disabled={noSponsor || undefined}>
                <FieldLabel htmlFor="sponsorName">Sponsor</FieldLabel>
                <Input
                  id="sponsorName"
                  name="sponsorName"
                  placeholder={noSponsor ? "None" : "Name (team)"}
                  disabled={noSponsor}
                  defaultValue={values.sponsorName}
                  aria-invalid={!!errors.sponsorName}
                />
                <FieldError>{errors.sponsorName}</FieldError>
              </Field>
              <Field data-invalid={!!errors.sponsorReason || undefined}>
                <FieldLabel htmlFor="sponsorReason">Why</FieldLabel>
                <Input id="sponsorReason" name="sponsorReason" defaultValue={values.sponsorReason} aria-invalid={!!errors.sponsorReason} />
                <FieldError>{errors.sponsorReason}</FieldError>
              </Field>
            </FieldGroup>
          </FieldSet>

          <FieldSet>
            <FieldLegend>Vendor and the contact you already have</FieldLegend>
            <FieldDescription>
              This contact becomes the contact on file, sourced before any submission arrives. Security call-backs use it, never details from the submission.
            </FieldDescription>
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!errors.vendorName || undefined}>
                <FieldLabel htmlFor="vendorName">Vendor name</FieldLabel>
                <Input id="vendorName" name="vendorName" defaultValue={values.vendorName} aria-invalid={!!errors.vendorName} />
                <FieldError>{errors.vendorName}</FieldError>
              </Field>
              <Field data-invalid={!!errors.contactName || undefined}>
                <FieldLabel htmlFor="contactName">Contact name</FieldLabel>
                <Input id="contactName" name="contactName" defaultValue={values.contactName} aria-invalid={!!errors.contactName} />
                <FieldError>{errors.contactName}</FieldError>
              </Field>
              <Field data-invalid={!!errors.contactEmail || undefined}>
                <FieldLabel htmlFor="contactEmail">Contact email</FieldLabel>
                <Input id="contactEmail" name="contactEmail" type="email" defaultValue={values.contactEmail} aria-invalid={!!errors.contactEmail} />
                <FieldError>{errors.contactEmail}</FieldError>
              </Field>
              <Field>
                <FieldLabel htmlFor="contactPhone">Contact phone (optional)</FieldLabel>
                <Input id="contactPhone" name="contactPhone" type="tel" defaultValue={values.contactPhone} />
              </Field>
              <Field>
                <FieldLabel htmlFor="contactSource">Where the contact came from</FieldLabel>
                <Select name="contactSource" items={SOURCES} defaultValue={values.contactSource ?? "quote"}>
                  <SelectTrigger id="contactSource" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {SOURCES.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </FieldSet>

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              <MailIcon data-icon="inline-start" />
              {pending ? "Creating…" : "Create invite"}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </div>
  );
}
