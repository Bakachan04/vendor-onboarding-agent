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
      <main className="grid flex-1 place-items-center px-6">
        <form method="post" action="/api/unlock" className="flex w-full max-w-sm flex-col gap-5">
          <div className="mb-2 flex flex-col items-center gap-4 text-center">
            <span className="grid size-9 place-items-center rounded-md bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]">
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            </span>
            <div>
              <h1 className="text-lg font-semibold">Sign in to Vendor Onboarding</h1>
              <p className="mt-1 text-sm text-muted-foreground">Procurement console. Enter your team&apos;s passcode.</p>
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
