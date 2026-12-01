"use client";

import { useState, useTransition } from "react";
import { Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteSubmissionAction } from "./actions";

/** "Delete this submission" (SPEC.md §12): permanent; the audit log keeps a stub with no personal data. */
export function DeleteSubmission({ submissionId }: { submissionId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  if (!confirming)
    return (
      <Button type="button" variant="ghost" size="sm" className="text-st-rejected" onClick={() => setConfirming(true)}>
        <Trash2Icon data-icon="inline-start" />
        Delete this submission
      </Button>
    );
  return (
    <div className="flex flex-col gap-2 text-xs">
      <p className="text-muted-foreground">
        Permanently deletes its documents, extracted values, messages, tasks and any vendor-master row it created. The audit log keeps a one-line stub. Emails
        already delivered stay in inboxes. This can&apos;t be undone.
      </p>
      <span className="flex gap-2">
        <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => start(() => deleteSubmissionAction(submissionId))}>
          {pending ? "Deleting…" : "Delete permanently"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </span>
    </div>
  );
}
