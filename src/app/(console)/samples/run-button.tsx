"use client";

import { useFormStatus } from "react-dom";
import { LoaderIcon, PlayIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RunButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="sm" variant="outline" disabled={pending}>
      {pending ? <LoaderIcon data-icon="inline-start" className="animate-spin" /> : <PlayIcon data-icon="inline-start" />}
      {pending ? "Starting…" : "Run"}
    </Button>
  );
}
