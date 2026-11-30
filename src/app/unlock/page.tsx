import { KeyRoundIcon } from "lucide-react";
import { DemoBanner } from "@/components/demo-banner";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export const metadata = { title: "Passcode" };

export default async function UnlockPage(props: PageProps<"/unlock">) {
  const sp = await props.searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  const error = sp.error === "1";
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <DemoBanner />
      <main className="grid flex-1 place-items-center px-6">
        <form method="post" action="/api/unlock" className="flex w-full max-w-sm flex-col gap-5 rounded-xl border bg-card p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-accent text-primary">
              <KeyRoundIcon aria-hidden className="size-4" />
            </span>
            <div>
              <h1 className="font-semibold">Vendor Onboarding demo</h1>
              <p className="text-sm text-muted-foreground">Enter the passcode you were given.</p>
            </div>
          </div>
          <input type="hidden" name="next" value={next} />
          <Field data-invalid={error || undefined}>
            <FieldLabel htmlFor="passcode">Passcode</FieldLabel>
            <Input id="passcode" name="passcode" type="password" autoComplete="current-password" autoFocus required aria-invalid={error || undefined} />
            <FieldError>{error ? "That passcode isn't right." : null}</FieldError>
          </Field>
          <Button type="submit">Continue</Button>
        </form>
      </main>
    </div>
  );
}
