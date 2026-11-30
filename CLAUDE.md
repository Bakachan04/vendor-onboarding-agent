# Project: Vendor Onboarding Agent (ASA case study, PS-2)

Read `SPEC.md` before doing anything. It is the source of truth for the process, the checks, the decision policy, the fixtures and the UI. If something in the spec is ambiguous, make a reasonable assumption, add it to the Assumptions section of SPEC.md and the `/assumptions` page, and carry on.

## Non-negotiables
- **₹0 to run.** Only free tiers (SPEC.md §11). Never add a paid API or anything that needs a credit card. The AI fallback is optional: the app must run end to end with no AI key set.
- **The process must really run.** No mocked stages, no fake progress, no artificial delays. If something is cached or simulated, the UI says so with a badge.
- **Rules decide.** AI is only the third rung of the extraction ladder (text layer → OCR → AI → human). It never sets a submission's status, never writes vendor-facing text. The decision engine is a pure, unit-tested function over check results.
- **Every check returns evidence** (document, field, extracted value vs form value, extraction method, rule in plain English).
- **Never email a requester the details of a RISK flag.** Security-review cases alert procurement only.
- **Only fixture files reach the AI.** The single AI client wrapper refuses any call unless the document's SHA-256 is in the committed `fixtures/manifest.json` (SPEC.md Stage 3 hash gate, DECISIONS #8); every other upload goes text layer → OCR → person. Never add a code path that calls a model outside that wrapper. Regenerating fixtures means regenerating and committing the manifest. Account numbers are encrypted at rest and masked to the last 4 everywhere else.
- Validate every AI response with Zod; on failure retry once, then fall to the human data-entry task. Never crash a run.

## How to work
- Follow the milestones in SPEC.md §14 in order. Deploy to Vercel on day 2 and keep it deployed.
- Get the happy path (F1) working end to end before adding edge cases; add F2–F8 one at a time.
- Each check is its own file with unit tests. The GSTIN checksum must pass the sample `27AAPFU0939F1ZV` and every GSTIN in SPEC.md §8.
- `npm run fixtures:test` must pass (all expected outcomes in §8), with and without the AI key, before calling a milestone done.
- After UI work, open the page in a browser and look at it before saying it's done.
## Skills — use these when the work reaches them
- **Database setup (day 2):** `neon-drizzle` / `neon-postgres` — Drizzle + Neon serverless driver, migrations, connection pooling.
- **Any UI work:** `impeccable` to set the visual direction and, after each screen, its audit/polish commands; `shadcn` when adding or composing components. Calm, professional fintech look per SPEC.md §9 — distinctive, not flashy.
- **Next.js code:** `vercel-react-best-practices` / `next-best-practices` (route handlers, `after()`, server/client boundaries).
- **Test documents (fixtures):** `pdf` skill to generate the GST certificate, PAN card, bank letter and cheque files (with the SAMPLE — TEST DATA watermark; F8 needs hidden white text).
- **Checking the UI really works:** `webapp-testing` (Playwright) — run the F1–F8 flows in a real browser and take screenshots of the live run view and dashboard.
- **Before deploying (day 6):** `security-and-hardening` review — vendors upload files we don't control: enforce size limits and allowed types by content (not file extension), never render uploads as HTML, rate-limit the public form, keep secrets server-side.
- **Deploy:** `deploy-to-vercel`.
- **Stress-testing a decision:** `grill-me` — use it when the candidate asks to be grilled on the design or to rehearse the interview; questions should come from SPEC.md and DECISIONS.md.
- **Design reference (read, don't run):** Anthropic's `kyc-doc-parse` and `kyc-rules` skills (anthropics/financial-services) — the untrusted-document and "cite the rule for every outcome" patterns in SPEC.md come from them.
- These instructions and SPEC.md override any skill (e.g., if a process skill wants to re-brainstorm the design: the design is settled in SPEC.md).

- Keep a short `DECISIONS.md` log: each notable design choice and why — the candidate will be asked about these in the interview.
