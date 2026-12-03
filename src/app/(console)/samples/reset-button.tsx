"use client";

import { useState, useTransition } from "react";
import { RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { resetAllAction } from "./reset-actions";

export function ResetAllButton() {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  if (!confirming)
    return (
      <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
        <RotateCcwIcon data-icon="inline-start" />
        Reset all data
      </Button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <span className="max-w-xs text-muted-foreground">Delete every submission, message, task and invite, and restore the vendor master?</span>
      <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => start(async () => { await resetAllAction(); setConfirming(false); })}>
        {pending ? "Resetting…" : "Yes, reset"}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </span>
  );
}
