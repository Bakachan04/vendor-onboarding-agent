"use client";

import { useActionState, useState } from "react";
import { CheckIcon, MessageCircleQuestionIcon, ShieldCheckIcon, XIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { closeTaskAction, reviewAction, type ActionState } from "./actions";

export const SOURCES = [
  { value: "contact_on_file", label: "Contact on file (existing vendor)" },
  { value: "invited_contact_via_sponsor", label: "Invited contact, reached through the sponsor" },
  { value: "company_website", label: "Company website (URL)" },
  { value: "mca_registry", label: "MCA registry" },
  { value: "other", label: "Other (explain)" },
];

function SourceFields({ id }: { id: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-st-security/30 bg-st-security-bg/40 p-3">
      <p className="flex items-center gap-2 text-xs font-medium text-st-security">
        <ShieldCheckIcon aria-hidden className="size-3.5" /> Do not use any phone number or email from this submission.
      </p>
      <Field>
        <FieldLabel htmlFor={`src-${id}`}>How you verified it</FieldLabel>
        <select id={`src-${id}`} name="verificationSource" defaultValue="" className="h-8 rounded-md border bg-background px-2 text-sm">
          <option value="" disabled>
            Choose an independent source…
          </option>
          {SOURCES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      <Field>
        <FieldLabel htmlFor={`det-${id}`}>URL or note (for website / other)</FieldLabel>
        <Input id={`det-${id}`} name="verificationDetail" autoComplete="off" />
      </Field>
    </div>
  );
}

const ACTION_UI = {
  approve: { label: "Approve", icon: CheckIcon, variant: "default" as const },
  reject: { label: "Reject", icon: XIcon, variant: "destructive" as const },
  request_info: { label: "Request info", icon: MessageCircleQuestionIcon, variant: "outline" as const },
  confirm_rejection: { label: "Confirm rejection", icon: XIcon, variant: "destructive" as const },
};

export function ReviewPanel({ submissionId, actions, needsSource }: { submissionId: string; actions: (keyof typeof ACTION_UI)[]; needsSource: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reviewAction, null);
  const [chosen, setChosen] = useState<keyof typeof ACTION_UI>(actions[0]);
  if (!actions.length) return null;
  if (state?.ok)
    return (
      <Alert className="border-st-approved/30 bg-st-approved-bg">
        <CheckIcon className="text-st-approved" />
        <AlertDescription className="text-foreground">{state.message}</AlertDescription>
      </Alert>
    );
  const onlyConfirm = actions.length === 1 && actions[0] === "confirm_rejection";
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="submissionId" value={submissionId} />
      <input type="hidden" name="action" value={chosen} />
      {onlyConfirm ? (
        <p className="text-sm text-muted-foreground">The decision is made and evidenced. The vendor isn&apos;t told until a person confirms it.</p>
      ) : (
        <>
          <div role="radiogroup" aria-label="Decision" className="flex flex-wrap gap-1.5">
            {actions.map((a) => {
              const ui = ACTION_UI[a];
              const Icon = ui.icon;
              return (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={chosen === a}
                  onClick={() => setChosen(a)}
                  className={cn("inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm", chosen === a ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground shadow-xs hover:bg-muted hover:text-foreground")}
                >
                  <Icon aria-hidden className="size-3.5" /> {ui.label}
                </button>
              );
            })}
          </div>
          <Field>
            <FieldLabel htmlFor={`note-${submissionId}`}>Note (required)</FieldLabel>
            <Textarea id={`note-${submissionId}`} name="note" rows={3} placeholder={chosen === "request_info" ? "What you need from the vendor — this goes in the email" : "Why — this goes in the audit trail"} />
            {chosen === "request_info" && <FieldDescription>The note is sent to the vendor as written.</FieldDescription>}
          </Field>
          {chosen === "approve" && needsSource && <SourceFields id={submissionId} />}
        </>
      )}
      {state && !state.ok && (
        <p role="alert" className="text-sm text-st-rejected">
          {state.error}
        </p>
      )}
      <div>
        <Button type="submit" size="sm" variant={ACTION_UI[chosen].variant} disabled={pending}>
          {pending ? "Saving…" : ACTION_UI[chosen].label}
        </Button>
      </div>
    </form>
  );
}

export function CloseVerificationTask({ taskId }: { taskId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(closeTaskAction, null);
  if (state?.ok) return <p className="text-sm text-st-approved">{state.message}</p>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="outcome" value="verified" />
      <Field>
        <FieldLabel htmlFor={`src-${taskId}`}>Verified through</FieldLabel>
        <select id={`src-${taskId}`} name="source" defaultValue="" className="h-8 rounded-md border bg-background px-2 text-sm">
          <option value="" disabled>
            Choose an independent source…
          </option>
          {SOURCES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      <Field>
        <FieldLabel htmlFor={`det-${taskId}`}>URL or note (for website / other)</FieldLabel>
        <Input id={`det-${taskId}`} name="detail" autoComplete="off" />
      </Field>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-st-rejected">
          {state.error}
        </p>
      )}
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          <ShieldCheckIcon data-icon="inline-start" />
          {pending ? "Saving…" : "Mark verified"}
        </Button>
      </div>
    </form>
  );
}
