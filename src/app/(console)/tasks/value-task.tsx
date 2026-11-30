"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowRightIcon, CheckIcon, KeyboardIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { resolveTaskAction, type ResolveState } from "./actions";

const LABEL: Record<string, string> = {
  account_number: "Account number",
  account_holder: "Account holder name",
  ifsc: "IFSC",
  gstin: "GSTIN",
  pan: "PAN",
  name: "Name",
  constitution_of_business: "Constitution of business",
};

/**
 * A person reads the value off the document and types it. For the account number the typed value is never
 * shown: the server compares, so "looks the same" can't be clicked through (DECISIONS #3).
 */
export function ValueTaskForm({ taskId, field, kind, typed, read }: { taskId: string; field: string; kind: string; typed?: string; read?: string }) {
  const [state, action, pending] = useActionState<ResolveState, FormData>(resolveTaskAction, null);
  if (state?.ok)
    return (
      <Alert className="border-st-approved/30 bg-st-approved-bg">
        <CheckIcon className="text-st-approved" />
        <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-foreground">
          {state.runId ? "Saved. The checks are re-running with your value." : `Saved. ${state.remaining} more task${state.remaining === 1 ? "" : "s"} on this submission before the checks re-run.`}
          {state.runId && (
            <Link href={`/runs/${state.runId}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              Watch the re-run <ArrowRightIcon className="size-3.5" />
            </Link>
          )}
        </AlertDescription>
      </Alert>
    );
  const secretField = field === "account_number";
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="taskId" value={taskId} />
      {kind === "confirm_value" && !secretField && (typed || read) && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-md bg-muted/60 px-3 py-2 text-xs">
          {typed && (
            <>
              <dt className="text-muted-foreground">Vendor typed</dt>
              <dd className="font-mono">{typed}</dd>
            </>
          )}
          {read && (
            <>
              <dt className="text-muted-foreground">The automation read</dt>
              <dd className="font-mono">{read}</dd>
            </>
          )}
        </dl>
      )}
      <Field data-invalid={state && !state.ok ? true : undefined}>
        <FieldLabel htmlFor={`v-${taskId}`}>{LABEL[field] ?? field.replaceAll("_", " ")} as shown on the document</FieldLabel>
        <Input
          id={`v-${taskId}`}
          name="value"
          autoComplete="off"
          inputMode={secretField ? "numeric" : undefined}
          className={["gstin", "pan", "ifsc", "account_number"].includes(field) ? "font-mono uppercase" : undefined}
          aria-invalid={state && !state.ok ? true : undefined}
        />
        <FieldDescription>
          {secretField
            ? "Type the number you see on the image. We compare it with the number the vendor typed twice; neither is shown here."
            : "Type exactly what the document shows, even if it differs from what the vendor typed. It goes through the same validators."}
        </FieldDescription>
        <FieldError>{state && !state.ok ? state.error : null}</FieldError>
      </Field>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          <KeyboardIcon data-icon="inline-start" />
          {pending ? "Saving…" : "Save value"}
        </Button>
      </div>
    </form>
  );
}
