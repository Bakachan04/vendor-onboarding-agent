# Decisions

Short log of notable design choices and why. Newest at the bottom. SPEC.md is the source of truth for behaviour; this file explains the reasoning.

---

## 1. Typed values are claims; documents are evidence

**Date:** 2026-11-30 · **Affects:** V5, X1, X2, X3, X6, §5 step 1, F3, F5, new fixture F5b, Assumption 8

**Problem.** The original design rejected a vendor (IDENTITY) when the *typed* GSTIN had a valid checksum but its embedded PAN differed from the typed PAN, on the theory that "valid checksum + wrong PAN = someone else's real registration." Two flaws:
1. **It rejects honest typos.** A checksum can't catch everything. Measured against the GSTIN checksum algorithm:
   - single-character typos: 0 of 490 pass (all caught)
   - two typos at any positions: ~2.9% pass (≈ 1 in 36)
   - two digit-for-digit typos: ~5.3% pass
   - adjacent swaps: the checksum alone misses `0`↔`Z`, but in a GSTIN those two can only sit next to each other across a digit/letter boundary, so the format check (V1) catches every one. V1 + V2 together catch all adjacent swaps.
   So a vendor who mistypes two digits has roughly a 1-in-20 chance of being rejected as an impersonator.
2. **It overclaims.** Offline, a valid checksum proves the string is well-formed, not that the registration exists, is active, or belongs to anyone in particular. Live GST portal lookup is out of scope (§1.5).

**Decision.**
- IDENTITY checks (X1, X6) compare **document against document**: the PAN inside the GSTIN printed on the GST certificate against the PAN printed on the PAN card; the certificate's constitution of business against the PAN card's holder type. They run only when both documents are present and their extracted values pass their own validators; otherwise SKIPPED, and D1/D3 ask for the document.
- A **typed field can never cause an IDENTITY fail.** When a typed value disagrees with a valid document value (X2, X3, entity type vs X6), the document wins *(qualified by #2: only if that document value is exact or corroborated)*, the record is corrected, and the correction is shown as an INFO note in the decision and in the vendor's email.
- With no usable document value, a typed value stands on its own validators (e.g., GSTIN checksum fail → FIXABLE ask, as in F5). V5 (typed PAN type vs typed entity type) is downgraded from IDENTITY to FIXABLE.
- Backstop (unchanged): a rejection is fully evidenced, but the notice to the vendor waits for one procurement click, so even a rule bug can't turn a vendor away on its own.

**How F3 is now justified.** "The documents disagree about who this vendor is." The GST certificate the vendor uploaded is registered to Prakash Nair, a proprietor, under PAN `CHNPN5520R`; their PAN card is a company PAN, `AAKCN9087D`. That's two documents disagreeing, not a typing judgement. Whether that registration is live is a stated limit and the first "build next" item.

**Regression guard.** Fixture **F5b**: typed GSTIN `33AAQFG0998B1ZC` (two digits off, checksum still valid), certificate shows `33AAQFG3398B1ZC` → Approved, GSTIN corrected from the certificate. The old design would have rejected it.

**Interview line.** "Typed values never reject a vendor. No document → ask. Typed value disagrees with a valid document → the document wins and we show the correction. Two documents disagree about who the vendor is → reject, with a human signing off before the vendor hears."

**Left open for later decisions.** Name mismatch between two documents (GST legal name vs PAN card name) stays in X5 (FIXABLE / WARN) rather than IDENTITY, because fuzzy name matching is too noisy to reject on. The constitution-vs-PAN-type contradiction in X6 is the hard identity signal.

---

## 2. Values get power based on how they were read

**Date:** 2026-11-30 · **Affects:** Stage 3 (new "Evidence strength"), X1, X2, X3, X6, §4 classes, §5 step 1 and step 3, new unit tests U-EV-1…6, `tasks.kind` · **Qualifies:** #1

**Problem.** Decision #1 let a document value overwrite a typed value and made document values the only route to IDENTITY. But some document values come from OCR or the AI fallback. A misread that still passes the checksum (≈ 1 in 20–36 for two-character errors) could overwrite the vendor's correct GSTIN (X2) and then fire X1 → Rejected. In that path the AI is effectively deciding, so "rules decide, AI only extracts" wasn't true as written. It only holds if the rules know how each value was read.

**Decision.** Every extracted field already records `method`; derive a `strength` from it and let the rules use it.
- **Exact:** text layer of a digital PDF (no recognition step, so no misread) or a value a person entered or picked. It can override a typed value and can count toward IDENTITY.
- **Recognised:** OCR or AI fallback. It can **confirm** but never **contradict**.
  - **Corroborated:** the whole normalised value equals the same field from an independent source (the typed value, or an exact value on another document). That's strong evidence: a misread that passes the checksum *and* lands exactly on an independently typed value is vanishingly unlikely. Agreement between independent sources is trustworthy; disagreement isn't. A corroborated value may count toward IDENTITY.
  - **Uncorroborated and disagreeing:** nothing is overwritten and X1/X6 can't fire. The check returns WARN `UNCONFIRMED` and opens a `confirm_value` task ("Vendor typed X, the scan reads Y — which is right?", image beside both). The submission goes to *Pending — internal review*. When a person picks a value it becomes `method: human` (exact) and the dependent checks re-run, so the case can still end Rejected, but only on a value a person fixed.
- One-liner: **OCR and AI can read, confirm and ask. Only exact text or a person can contradict.**

**Why not lean on the one-click rejection backstop?** A backstop that's often wrong trains reviewers to click through. Rejections should reach a person already built on exact evidence.

**Cost.** Almost nothing. GST certificates and e-PAN files are digital PDFs, so they're exact. Recognised values mostly come from cheques, where a matching typed value is simply confirmed. Review tasks appear only when a scan and the typed value disagree.

**Scope.** Exact proves we *read* the document correctly, not that the document is *genuine*. Authenticity is D5 (hidden or instruction-like text) plus the GST portal lookup in "build next".

**Choices made while writing it up.**
- Corroboration needs a **whole-field** match. The PAN inside a GSTIN matching the PAN card doesn't corroborate the GSTIN's state code, entity number or checksum. So a recognised certificate GSTIN that disagrees with the typed one goes to review even if its PAN part matches the PAN card. This is conservative and costs one review task.
- `UNCONFIRMED` is a fifth class next to `UNREADABLE`, and both route to step 3 of the policy. `UNCONFIRMED` gets its own task kind (`confirm_value`, two values to pick from) because it's a different job from typing a value in from scratch.

**Tests, not a fixture.** AI output isn't deterministic, so this is pinned by unit tests of checks + decision engine with an injected extraction (SPEC §5, U-EV-1…6): the same checksum-valid disagreement from `ocr` or `ai_fallback` → Pending — internal review, never Rejected; from `text_layer` → correction from #1 (and here, a correct rejection, because the exact certificate genuinely names a different PAN); F5b values from `text_layer` → corrected and Approved; a recognised value equal to the typed one → Approved with no task; a reviewer's pick → re-run → Approved.

**Interview line.** "The AI can read, confirm and ask. Only exact text or a person can contradict the vendor, and only those can get anyone rejected."

---

## 3. The bank account number gets its own rules

**Date:** 2026-11-30 · **Affects:** §3 form (double entry), Stage 3 (account-number stop rule), new X8, M2 (HMAC), §5 (approval ≠ payment release, "Not bank-verified"), §6, §10, `.env` (`HMAC_KEY`), new fixture F9, unit tests U-AC-1…8, §16 · **Exception to:** #1

**Problem.** Principle 2 ("Indian IDs are self-verifying, so the pipeline knows when a cheap read was wrong") holds for GSTIN, PAN and IFSC, but not for the account number, which is the field the money goes to. "9–18 digits" passes almost any misread, so the ladder would stop at a wrong OCR read. No check compared the typed number with the proof, so a vendor could type account A, upload a cheque for B, and nothing would fire. M2 only looked at the typed number.

**Decision.**
1. **Stop typos where they happen.** The form asks for the number twice, masked, like adding a payee. The confirm field blocks paste and autofill, so both entries are really typed. If the number still disagrees with the proof after that, it isn't a typo: the vendor got it "wrong" the same way twice.
2. **The typed value is this field's validator.** With no checksum, a recognised read can't check itself, so for this field the ladder stops on *agreement with the double-typed value* (decision #2's corroboration), not on "passes validation". New check **X8**:
   - OCR = typed → corroborated, stop. OCR ≠ typed → escalate to AI anyway. AI = typed → corroborated.
   - Neither matches (or no AI key) → `confirm_value` task. A person checks the image: shows the typed number → misread, confirm, continue. Shows a different number → **RISK**.
   - Digital bank letter (exact text) disagrees → **RISK** directly; no read needs reviewing.
   - Neither value ever overwrites the other. Decision #1's "document wins" assumed a typo was the likely explanation; double entry rules that out here.
3. **M2 checks every account number in the submission**, typed and extracted, against the vendor master, matched on `HMAC-SHA256(HMAC_KEY, IFSC + account)` stored next to the encrypted number. The lookup never decrypts, and the hash is useless without a key kept separate from the encryption key.
4. **A cheque is never proof of ownership, and the system says so.** A matching proof shows the submission is consistent, not that the vendor owns the account; a cheque leaf can be forged in an image editor. Ownership needs a bank-side check (penny-drop: paid, out of scope) or a channel the vendor doesn't control.
   - New vendors can be **Approved**, but their bank details carry **"Not bank-verified"** and the next action is "verify before the first payment" (production: penny-drop; this build: a call-back, logged as a `bank_verification` task). **Approving a vendor and releasing payment are separate controls.** Nothing simulates a penny-drop.
   - Bank-detail changes (F4): the control is the call-back to the contact on file, which doesn't depend on any document. Production adds a cooling-off period and an automatic notice to the old contact.

**Reliable fixture.** **F9**: new vendor types `50200061834471` twice and uploads a digital bank letter for `50200061834417` → Pending — security review, from exact text, with no OCR or AI involved. Ladder behaviour (OCR match; OCR miss + AI match; both miss; reviewer outcomes) is pinned by unit tests with injected reads (U-AC-1…8), because OCR/AI output isn't deterministic.

**Choices made while writing it up.**
- The confirm field blocks paste and autofill. Without that, a pasted wrong number defeats the "typed twice, so not a typo" argument.
- X8 is never FIXABLE. A vendor with two accounts who uploaded the other one's cheque is honest but lands in security review; procurement resolves it with a call. That's the right cost for the one field where fraud pays out.

**Left open (resolved in #4).** The typed IFSC isn't compared with the IFSC on the proof. It's self-verifying (format + directory lookup) but a valid neighbouring branch code would pass, and IFSC + account together are the payment destination. Candidate: fold it into X8 under the same "no overwrite" rule.

**Interview line.** "Approving a vendor and paying a vendor are separate controls. We can prove the paperwork is consistent; we can't prove they own the account, so the system says 'Not bank-verified' instead of pretending."

---

## 4. Contact details must come from before the submission

**Date:** 2026-11-30 · **Affects:** Assumption 2, §2 intake, §3 (invites, live IFSC display, bank-change notice), X8 (now a pair), new M7, §5 step 2 and "Independent contact sources only", §6 (intake receipt), F4, F9, §9 (`/onboard/[inviteToken]`, `/invites`), §10 (`invites`, `tasks.verification_source`, `vendors.payment_release`), unit tests U-AC-9, U-IN-1…8, §16 · **Resolves:** #3 "left open"

**Problem.** Several controls rested on "call the contact on file". A new vendor has no contact on file: every name, number and email came from the submitter, the person under suspicion. A call to a number the submitter gave us verifies nothing, because whoever is running the fraud answers it. And the "neutral acknowledgment to the contact on file" had nowhere to go for a new vendor.

**Decision.**
1. **New-vendor onboarding is invitation-only, started by an internal sponsor.** That's how real procurement works: someone in the company needs the vendor. A procurement user creates an invite with the sponsor, the vendor name, and the contact email and phone the sponsor already has from existing dealings (with where they came from). The link is single-use, expires, and is stored hashed; the portal refuses submissions without one. A new vendor now has a contact on file that existed *before* the submission, from someone we trust. Demo "Load sample" creates the invite automatically.
2. **M7:** submitter vs invited contact. Different domain → RISK.
3. **Who calls (F9 and every security / bank-verification task):** the invited contact (via the sponsor), the contact on file (existing vendor), or a public source (company website, MCA). The task says outright: "Do not use any phone number or email from this submission." The reviewer must record the source; it goes in the audit log, and a task can't be closed as verified without one.
4. **What clears "Not bank-verified".** Production: penny-drop. The bank returns the registered holder's name, compared with the legal name, and that's the only check that proves ownership. A small test payment doesn't: it proves whoever confirms can see the account, and a fraudster can see their own. This build: a call to an independently sourced number, source recorded. No independent source → status stays "Not bank-verified" and `payment_release: blocked`.
5. **Acknowledgment.** Every submission gets the same receipt at intake, before any check runs ("Received; we'll be in touch within N working days"). Identical wording and timing means it can't tip anyone off, and the decision is decoupled from it. Bank-change requests also trigger a notice to the contact on file ("A request to change your bank details was received"), which is standard bank practice and often how the real vendor finds out.
6. **IFSC folded into X8.** X8 compares the (IFSC, account number) pair, because together they are the payment destination. Same no-overwrite rule; an exact proof disagreeing on either half → RISK.

**Stated limit: two different threats.**
- *Impersonation* (a real vendor exists and someone slips in their own bank account: F4, F9, a hijacked invite) → defeated by independent contact details plus penny-drop.
- *Fake vendor* (shell company, possibly with an insider's help) → no phone call helps. That needs public registry checks (GST portal, MCA), sponsor accountability, and matching payments to purchase orders and deliveries. All out of scope; listed in §16.

**Choices made while writing it up.**
- **M7 is graded, not binary.** Same company domain, different mailbox (invite forwarded from sales to finance) → WARN, not RISK, since that's the commonest honest case. If the invited contact is on a free-mail domain (gmail etc., common for proprietorships), domain comparison means nothing, so an exact address match is required, else RISK.
- **Bank-change requests stay open (no invite).** If the portal refused them, the F4 attacker would just email procurement and skip every check. Capturing the request is what lets M3/M4, the call-back and the notice to the real contact do their work.
- **The IFSC gets its own "type it twice".** The form resolves the IFSC live and shows the bank and branch name under the field. A valid-but-wrong neighbouring branch code would pass the lookup, so this is what makes "a disagreement isn't a typo" hold for the IFSC half of X8 too.
- **Redeeming an invite is atomic.** `used_at` is set in the same transaction that creates the submission, so a double-click or replay can't create two.

**Interview line.** "A phone number the suspect gave you isn't verification. New vendors come in through a sponsor's invite, so we have contact details from before the submission, and every verification task records where its number came from."

---

## 5. No worker on Vercel: the traffic is the worker, and email is at-least-once

**Date:** 2026-11-30 · **Affects:** §11 pipeline, §12 (new "Execution model", replaces the old Scalability/Reliability claims), §9 live view states, §10 (`jobs`, `run_events`, new `outbox` replacing `communications`, task kinds), §13 (`faults:test`), tests U-FI-1…5

**Problem.** §12 claimed a Postgres queue "so more workers can be added" and "a retry never double-sends an email". On Vercel there is no long-running worker: the pipeline ran in `after()` inside the submit request. If that function hit its limit mid-OCR or crashed, the job stayed `running` with `locked_at` and nothing would ever reclaim it, so the live view would show "running" forever. And no stage design can make SMTP exactly-once: if the function dies after the server accepted the mail but before we record it, the database never learned it was sent.

**Decision.**
1. **Fail on our own deadline.** Per-job budgets far below the platform limit (OCR 45 s per document, everything else ≤ 15 s), each document's OCR its own job. Our timeout fires first, so our error handling runs and records a visible failure; a platform kill becomes rare.
2. **Leases, not locks.** `lease_expires_at` instead of `locked_at`; claims use `SKIP LOCKED` over queued jobs and expired leases.
3. **Every request is a heartbeat.** `drain()` runs on the live-view poll, dashboard loads, new submissions and the status page: one job per call, within the time the request has left. A watched run recovers on the first poll after its lease expires; an unwatched one on the next visit, with the daily cron as the sweep. Re-runs are safe because results upsert on `(run_id, stage, check_id)`.
4. **The live view never lies.** "Running" only while the lease is valid; expired → "Stalled — retrying (attempt n of 3)"; after 3 attempts → Pending — internal review with an `automation_failed` task.
5. **Transactional outbox, at-least-once for every message.** Stages write an `outbox` row in the same transaction as the decision, with a unique idempotency key (`submission + template + attempt`); a leased sender sends then marks sent. A crash in the gap resends. Chosen per message: the intake receipt (duplicate is cosmetic), the vendor's "please send X" (losing it stalls onboarding forever; the resubmit token belongs to the request, so duplicates carry the same link), the security alert and old-contact notice (a missed fraud alert is the worst outcome), and the rejection (already human-confirmed). All at-least-once. Resends reuse one `Message-ID` so clients like Gmail can merge them, which reduces duplicates but doesn't guarantee none. **Email is a notification, not the record**; the state lives in the database.
6. Same `drain()` code would run unchanged on a real worker or managed queue in production; only the trigger changes.

**New claims (replacing "never double-sends").** "A crashed stage is retried on the next request and is never shown as running after its lease expires. No notification is lost silently; a rare duplicate is possible and harmless by design."

**Fault injection.** `FAULT_INJECT=crash_after_ocr` and `crash_after_smtp_accept` abort `drain()` with no cleanup, which is what a platform kill looks like from the database. Tests assert the run recovers to the same decision, the view shows "stalled" rather than "running", and each email is received at least once (≤ 2) and never lost.

**Choices made while writing it up.**
- **The lease always outlives the budget** (`budget + 15 s`), so a healthy, still-running job is never reclaimed and run twice.
- **The timeout has to stop the work**, not just stop waiting: terminate the tesseract.js worker. `Promise.race` alone leaves the CPU busy and the next job starved.
- **`drain()` runs in the poll's `after()`, not inline.** Otherwise a 700 ms poll becomes a 45 s request and the live view freezes while it does the work it's supposed to be showing. It claims nothing if the request has less time left than the job's budget.
- **`run_events` carry `job_attempt`.** Without that, a retried stage streams its checks twice into the live view. Earlier attempts show as "superseded", which is honest and not duplicated.
- **Enqueue is exactly-once, delivery is at-least-once.** The unique idempotency key means a re-run stage can't create a second outbox row; only the SMTP gap can produce a duplicate.
- **"Never lost" means never lost *silently*.** A message that fails 5 times (e.g., a bad address) is marked `failed` and raises an `email_failed` task.
- **`outbox` replaces `communications`.** One table is both the send queue and the in-app record of what was sent.
- **Fault hooks are ignored in production** (`NODE_ENV`), so the test switch can't be flipped on the live deploy.
- **To verify while building:** that Gmail SMTP keeps a client-supplied `Message-ID`, by checking the received headers in U-FI-3 against a real inbox once.

**Interview line.** "There's no worker on serverless, so every request is a heartbeat and jobs hold leases, not locks. A crash shows up as 'stalled, retrying', never as a spinner that lies. Email can't be exactly-once over SMTP, so we chose at-least-once for every message and made duplicates harmless, because the database is the record and email only points to it."

---

## 6. Thresholds and lists are configuration; guardrails and logic are code

**Date:** 2026-11-30 · **Affects:** design principle 5, §4 (new "Rule sets" section, D4), §5 (provenance, pinning, re-evaluate, tests U-RS-1…6), §7, §9 (`/rules`, demo user switcher), §10 (`rule_sets`, `submissions.rule_set_id`, `runs` / `check_results` versions), §16

**Problem.** Principle 5 said "rules are configuration, not code" and promised procurement could tighten without a deploy. Three holes:
1. The rules lived in `rules/rules.v1.yaml` in the repo, and Vercel's filesystem is read-only at runtime, so every change *was* a deploy.
2. Resubmissions carry checks over from attempt 1, so a threshold change between attempts would leave one decision resting on two rule versions while recording only one.
3. Rules editable without a deploy are a lever for the insider in #4's fake-vendor threat. Widen the name band, stretch bank-letter age to 36 months, or turn RISK into WARN, and every decision still looks rule-cited.

**Decision.**
1. **Where rules live.** A `rule_sets` table; each version is an immutable row with content, author, approver, required reason, diff from the previous version, and timestamps. Edits create a new draft, never an in-place change. `rules.v1.yaml` becomes the starting version and the Zod schema. "Without a deploy" is true only for parameters: thresholds, required-document lists, free-mail domains, pressure phrases. Changing what a check does is code: review and deploy.
2. **Guardrails in code.** Each parameter has a hard bound: bank-letter age ≤ 6 months, name-match threshold ≥ 0.85, and so on. RISK and IDENTITY classes are locked. Config can tighten without limit and loosen only within bounds; moving a guardrail is a code change. "36 months" and "RISK→WARN" can't be expressed in config at all.
3. **Two people, and loosening is slower.** Author ≠ approver, enforced by the database. Tightening takes effect on approval. Loosening takes effect 24 hours later and is announced to the security/audit channel, the same cooling-off idea as for bank changes, so a quiet loosening becomes a visible one. The demo uses a labelled user switcher; production uses SSO roles.
4. **Pinning.** A submission records `rule_set_id` at intake and every attempt uses it, so versions never mix and a loosened rule never reaches a submission in flight. A tightened rule can be applied to in-flight cases only by an explicit, logged "re-evaluate under vN", which starts a fresh attempt with every check re-run. That's for security fixes: if we tighten because of a discovered fraud, cases under review should face it too.
5. **Reproducibility.** A decision depends only on stored inputs (values plus how each was read), the pinned rule set, and the code version (`VERCEL_GIT_COMMIT_SHA`). OCR/AI reads aren't repeatable, but they're stored, so the decision is. A replay test re-runs the engine on stored inputs and asserts the same outcome.
6. **What the auditor sees.** "Decided under rules v7 (approved by X on date), code abc123", with a link to the diff from v6.

**Scope.** Must: pinning, versions table, guardrail bounds, replay test, version on every decision. Should: `/rules` page with two-person approval via the user switcher. Production: SSO roles; re-checking already-approved vendors when a rule is tightened.

**Choices made while writing it up.**
- **Every parameter declares in code which direction is "tighter".** Without that, the system can't tell a tightening from a loosening, and both the bounds and the 24-hour delay depend on it. A mixed change (tightens one, loosens another) counts as loosening.
- **Both name-match cutoffs are bounded:** the match threshold ≥ 0.85, and also the near-match floor ≥ 0.75. Dropping the floor to 0.5 is a loosening too: names that should be "mismatch → ask the vendor" would become a mere WARN.
- **Every RISK and IDENTITY class is locked,** including M1 (duplicate) and M4 (bank change from an unknown email), which weren't in the original list. M4 is the heart of F4.
- **The required-document minimum is a code guardrail** (GST certificate or declaration, PAN card, bank proof). Removing one from the list is the biggest loosening possible.
- **"Re-evaluate under vN" is refused unless vN is no looser than the pinned version on *every* parameter.** Otherwise "re-evaluate under v9" could smuggle in a loosening that v8 made in between.
- **Pinning the rules doesn't pin the code.** A deploy between attempts means carried-over checks ran under an older commit. So `code_sha` is stored on each check result (and run), not only on the decision, and the UI shows it on carried-over rows. Historical reproducibility = stored inputs + pinned rules + the recorded commit.
- **The replay test is a CI regression guard.** It runs *current* code over stored inputs and pinned rules for every fixture plus a golden corpus. A difference fails CI and has to be accepted deliberately as a behaviour change. Reproducing an old decision exactly means checking out its recorded commit.

**Interview line.** "Procurement can tighten a threshold today. Nobody can quietly loosen one: there's a floor in code, a second approver, a 24-hour delay and an announcement. And every case is judged under the rules it arrived under, with the version and the commit printed on the decision."

---

## 7. Hidden-text detection: read the PDF's structure, not OCR, and only meaning is RISK

**Date:** 2026-11-30 · **Affects:** §2 process map, D5 (rewritten), new D6, new "Integrity scan" (Stage 2), Stage 3 rung 1 (visible runs only), F8, new F8b, §9 dashboard metrics, §12 cost wording, tests U-IS-1…9

**Problem.** D5 found hidden text "by comparing the text layer with OCR of the rendered page". That (1) ran the most expensive step on every page of every digital PDF, making the "Text" badge and the cost claims dishonest, and (2) reported OCR's own misses (footers, small print, watermark-crossed text) as tampering. And D5 is a locked RISK, so a clean F1 could land in security review.

**Decision.** Two cheap, exact steps and a gate.
1. **Visibility from the PDF's own structure plus a pixel check, no OCR.** A text run is hidden if its render mode is invisible with no image under it, its font is under 2 pt, it sits outside the visible page, or the pixel check finds it makes no visible difference. Invisible text over an image is a legitimately searchable scan and doesn't count as hidden. A pale watermark is low-contrast but above the cut-off, which matters because every fixture carries one. Cost: a page render, a few hundred ms.
2. **The extractor reads visible text only.** Hidden text can't change any extracted value; a hidden second GSTIN can't win the regex's "first match". That is the actual defence.
3. **RISK needs hidden text that means something.** D5 (RISK, locked) fires on instruction-style phrases aimed at a reviewer or AI (a precise multi-word list, never single words like "approve", which appears legitimately in "approved by"), visible or hidden, or on hidden IDs, labels or values that differ from the visible ones. D6 (WARN, not locked) takes everything else hidden; it's evidence, never a decision. D5 stays locked per #6. What changed is that it only fires on signals a genuine document doesn't produce, and the noisy signals got their own unlocked check.
4. **Honest cost.** F1 stays text-layer only with zero OCR, so its "Text" badge is honest. The method-mix chart measures how each *value* was read; the integrity scan is its own stage with its own timing on the live view and dashboard. The cost claim is a test: F1 creates zero OCR jobs.

**Choices made while writing it up.**
- **Render twice and diff, not one render and contrast.** Rendering once with text and once with text-show operators stripped, then measuring how much each run changes the pixels in its box, catches white-on-white, text under a filled rectangle, *and text under an image*. A single contrast measurement misses that last case, because a busy image has contrast whether or not text hides beneath it. Build risk: confirm early that pdf.js can render with text suppressed; the fallback is the single-render contrast check, with that gap stated.
- **An embedded OCR layer over an image is "not hidden" but also not trusted.** It's excluded from visible runs, so a scanned PDF goes down our own OCR rung. Otherwise a forger could pair a real certificate's image with an invisible layer saying anything, and we'd read it as exact text.
- **The image exemption doesn't exempt content.** Instruction phrases count in *any* layer, including an embedded OCR layer, so "put an image underneath" isn't a way around D5 (U-IS-9). An OCR layer whose IDs differ from our own OCR of the image is a D6 WARN, not RISK, because third-party OCR is noisy.
- **"Differs from the visible ones" applies to labels too.** A hidden duplicate of visible text, which some PDF generators produce for accessibility, is D6 at most, never RISK.
- **The instruction-phrase list has a code-locked minimum,** like the other guardrails in #6. Removing a phrase is loosening.
- **The fill colour and render mode come from `getOperatorList()`.** `getTextContent()` gives positions and sizes only, which is worth knowing before day 3.
- **Hidden-text checks use the CropBox, not the MediaBox,** because the CropBox is what a viewer actually shows.

**Interview line.** "We read what a person would see, and we read it from the PDF itself, not by OCR'ing a document that already has exact text. Hidden text can't change a value. Hidden text that tries to say something is what gets flagged."

---

## 8. Only files we generated can reach the free AI tier, and the demo doesn't keep what it shouldn't hold

**Date:** 2026-11-30 · **Affects:** CLAUDE.md non-negotiable, §3 (demo banner), Stage 2 classification + Stage 3 rung 3 (hash gate), §8 (`fixtures/manifest.json`), §9, §10 (`submissions.is_fixture`, audit stub), §11 (passcode, `CRON_SECRET`), §12 (privacy, retention, deletion), §13 (`fixtures:generate`, tests U-PII-1…9), §16

**Problem.** "Only synthetic data goes to any free AI tier" was a promise about who uses the app, not something the code enforced. The app is live on a public URL, `/update-bank` needs no invite, and decision #3 escalates a misread account number to Gemini automatically, so a stranger's real cheque would go to a free tier that may train on it. The watermark can't be the check: anyone can type "SAMPLE — TEST DATA" onto a real document. And real PANs and bank details from strangers would sit in a free database indefinitely, with no consent and no deletion path.

**Decision.**
1. **Gate on provenance: a hash list.** The fixture generator writes `fixtures/manifest.json` (SHA-256 of every file it creates), committed with the fixtures. The AI client wrapper, the one place a model can be called, refuses any call without a matching hash. Any other upload goes text layer → OCR → person. A real cheque with a misread account number becomes a review task and never reaches Gemini. One changed byte changes the hash, so nothing can be smuggled through. Production: a paid tier with no-training terms and a DPA, and the gate becomes a config setting.
2. **The watermark is a label for people, not a gate.** A file we didn't generate can't have a hash we recorded.
3. **The live demo doesn't collect what it isn't meant to hold.**
   - *Passcode:* middleware guards the whole deployed app; strangers get 401 on the portal and every API, `/update-bank` included. This closes the demo's public write surfaces without undoing #4, which is about real deployments.
   - *Banner and confirmation:* "Demo — don't upload real documents", plus an "these are test files" confirmation. Honest labelling, not enforcement.
   - *Retention:* everything that isn't a fixture is permanently deleted after 24 h (by `drain()`, the daily job and `demo:reset`). Fixtures are kept.
   - *Deletion on request:* removes files, values, emails and cache entries; the audit log keeps a stub with no personal data.
   - *Minimisation (already in place):* encryption, masking, no full values in logs.
   - *Stated limit:* DPDP production needs consent, purpose, a retention policy and processor agreements. Next steps, not built.

**Choices made while writing it up.**
- **The emailed links still have to work.** The passcode would block the invite and resubmit links in the "vendor" inbox the moment they're opened in another browser or on a phone. So a valid, unexpired invite or resubmit token opens *that one page and its submit* without the passcode. Those tokens are capabilities we issued and only ever sent by email, so this reopens nothing to strangers.
- **The cron route uses Vercel's bearer secret** (`CRON_SECRET`) instead of the passcode, or the daily sweep would get a 401.
- **"Fixture" is defined by hashes, not by "Load sample".** `is_fixture` is true only when the form JSON's hash and every file's hash are in the manifest. A stranger could load a sample and then type a real PAN into the form. Typed fields never go to the AI, but they'd otherwise dodge retention, so an edited sample isn't a fixture and is deleted after 24 h. The manifest therefore also records each `submission.json` hash.
- **The gate covers classification too.** Stage 2's AI classifier sits behind the same wrapper (U-PII-9).
- **Retention also removes any vendor-master row a non-fixture submission created.** Otherwise an approved test vendor's bank details would outlive the submission.
- **Two deletion limits, stated honestly:** emails already delivered stay in inboxes, and the database host's point-in-time restore history keeps deleted rows until its window expires.
- **Passcode hygiene:** constant-time compare, rate-limited attempts, and an HttpOnly, Secure, SameSite=Lax cookie.

**Interview line.** "The free AI tier only ever sees files whose hash we generated and committed. That's enforced in the one wrapper that can call a model, not by asking people to behave. And the demo deletes anything it wasn't meant to keep after 24 hours."

---

## 9. Fixtures prove the parts fit; earn auto-approval on real evidence and lose it automatically

**Date:** 2026-11-30 · **Affects:** Stage 3 field extraction (pattern IDs, positional labels, closed-list constitution), X6, §4 rule-set parameters, §5 (shadow mode, guardrail, auto-off, accuracy measurement, tests U-EX-1…8), §8 fixtures from the real layout, §9 accuracy panel, §10 `tasks`, §13 `corpus:test`, §16

**Problem.** `fixtures:test` is the acceptance bar, but every fixture document was generated by us, for the same regexes and label anchors that read it. That proves the parts fit together, not that they work on a real REG-06, a real e-PAN or a real cheque photo. There was no evidence for real layouts, no false-alarm measurement, and no rule for when auto-approval is safe.

**Decision.**
1. **The fields that can reject someone don't depend on layout.** GSTIN, PAN and IFSC are found by pattern plus checksum or lookup anywhere on the page, not by label. Names depend on layout but can only cause a WARN or an ask (#6). Constitution of business, the one layout-dependent field feeding IDENTITY (X6), must match exactly one value from a closed list near its label; zero or several matches → "not found" → X6 skipped.
2. **Extract labelled fields by position, not text order**: the label's box, then the value to its right or below. Accept label variants, including Hindi labels.
3. **Build fixtures from the real layout:** the REG-06 structure as published in the GST portal's own manuals and sample screens.
4. **Evidence from a local corpus that's never deployed.** Self-published company GST certificates (tender documents, vendor-registration pages) plus documents with explicit permission, git-ignored, never sent to any AI, hand-labelled. `corpus:test` reports per-field accuracy and rung used.
5. **False alarms measured from reviewer verdicts.** Every task resolution has a reason code; false-alarm rate per check is on the dashboard; every human confirmation is a free accuracy label.
6. **Production: earn auto-approval, lose it automatically.** Shadow mode first: the pipeline decides, a person signs off every outcome, and agreement is tracked by outcome. Turning auto-approval on needs ≥ 200 shadow decisions with zero "system approved, person rejected" and every check under its false-alarm target. That's a loosening under #6 (two people, 24 h). It turns off automatically, immediately (a tightening), on a false approval found by the random audit, a false-alarm spike, or a detected layout change, which sends that document type alone to people and alerts procurement.

**Choices made while writing it up.**
- **The demo org starts with `auto_approve: on`, and says so.** With `shadow` as the default, F1 would sit at "awaiting sign-off" and contradict the demo and `fixtures:test`. The seeded demo rule set is `on`, exempt from the guardrail, with a badge on the decision card: "Auto-approval on — demo org, not earned via shadow mode". That follows CLAUDE.md's "if simulated, say so". New orgs default to `shadow`.
- **The 200-decision bar is a code guardrail, not a policy note.** The rule-set validator refuses `auto_approve: on` unless the org's shadow stats meet it (U-EX-7), so it can't be skipped by a two-person approval alone.
- **The number for the interview:** 0 false approvals in 200 gives ~95% confidence the false-approval rate is under 1.5% (rule of three: 3/n).
- **In shadow mode the vendor hears nothing until sign-off,** including FIXABLE asks. Otherwise "a person signs off every outcome" isn't true for the outcome the vendor sees first.
- **A company certificate still names people.** REG-06 annexures list proprietors, partners, directors and signatories. "Companies only" doesn't mean "no personal data", so annexures are redacted before labelling and the corpus never leaves the machine.
- **OCR is English-only,** so Hindi label variants help on digital text layers only; scans rely on the English labels.
- **Auto-off writes a new rule-set version,** so the switch back to shadow is pinned, audited and visible, like any other change.

**Open, see Q10 (resolved in #10).** At the stated volume ("dozens of vendors per quarter"), 200 shadow decisions and a weekly 5% audit sample may not be reachable or meaningful for one company. #10 also replaces "layout change writes `auto_approve: shadow`" with a hold on the document type.

**Interview line.** "Our fixtures prove the parts fit. Real-layout evidence comes from a local corpus. And auto-approval is earned in shadow mode, with a bar the code enforces, and switches itself off the moment the evidence turns."

## 10. One company can't earn auto-approval, and doesn't need to; pool evidence about the world, never about the company

**Date:** 2026-11-30 · **Affects:** §4 rule-set parameters (audit sampler, layout window), §5 (low-volume stance, audit sampling, single-company layout rule, holds, pooled evidence only tightens, tests U-LV-1…7, U-EX-6 rewritten), §9 accuracy panel, §10 `tasks` and new `doc_type_holds`, §12 pooled evidence (designed, not built), §16

**Problem.** At "dozens of vendors per quarter", #9's thresholds don't work for one company: 200 shadow decisions take more than a year, a weekly 5% audit of 3–4 auto-approvals checks nothing most weeks, and a "label not found" rate over a handful of documents is noise. Pooling across companies would fix the numbers, but some evidence is about the company and must not cross over.

**Decision.**
1. **At one company's volume, auto-approval doesn't ship, and that's right.** 0 failures in n checked decisions bounds the failure rate at about 3/n (95%), so 200 is what "under 1.5%" costs. At this volume auto-approval saves one click on an already-evidenced decision; the value is the reading, checking, chasing and audit trail, and sign-off stays a one-click human step. It's a feature for scale. It's safe to consider at all because approval doesn't release money (#3).
2. **Pool the evidence that describes the world; keep the evidence that describes the company separate.** Pooled: extraction accuracy per document type, layout and rung; layout-change detection; false-alarm rates for document checks, only among orgs on identical parameters. Per company: thresholds and risk appetite, the vendor master, reviewers' verdicts, the auto-approval setting, contacts, all data (`org_id`). Cross-company fraud sharing (by HMAC) is opt-in, needs a legal basis and contracts, can only add a RISK, and is a next step.
3. **Pooled evidence only tightens automatically.** A pooled layout alert sends that document type to people at every company. Loosening is only ever a recommendation that each company's rule owners adopt through #6. Why: #6's asymmetry; reviewers differ in quality; an insider at one company could otherwise poison pooled figures to loosen everyone's controls. Pooled figures never change how much a reading method is trusted (#2, code).
4. **Audit: a minimum, then a rate.** Every auto-approval is audited until the company has had 50. Then max(5%, 2 a week), all of them if fewer than 2. Weighted towards risk. The dashboard shows "0 false approvals in N audited → under 3/N at 95% confidence".
5. **Layout change: one company uses a rule, many use a rate.** Single company: any "label not found" on a document type that had none in its last 20 opens a review task for that document. Pooled: a rate alert against the pooled baseline.

Build: one org, so pooling is designed, not built. `org_id` everywhere, pooled views tagged as such, `audit_full_first_n` and `audit_min_per_week`, the rule-of-three bound, the single-company layout rule. Tests: 3 auto-approvals in a week → all audited; a company's first 50 all audited; no code path lets pooled metrics change a rule set; one odd scan → a review task, not a company-wide alert.

**Choices made while writing it up.**
- **The audit quota is uniform random; risk weighting is on top.** A risk-weighted sample over-represents hard cases, so a 3/N bound computed from it isn't a bound on the real false-approval rate. The required quota is drawn uniformly and is the only thing the bound counts; up to 1 extra risk-weighted pick a week (`audit_risk_extra_per_week`) catches the borderline cases. Each `audit` task records its `audit_draw`.
- **A pooled layout alert is a hold, not a rule-set write.** #9 had a layout change write `auto_approve: shadow`. A pooled alert writing every org's rule set would break "no code path lets pooled metrics change a company's rule set". So it inserts a `doc_type_holds` row (routing: that document type goes to signoff whatever `auto_approve` says) until a person clears it. Audit and false-alarm triggers still write `shadow`, because they're the company's own evidence.
- **"No code path" is enforced by an import boundary.** An architecture test (dependency-cruiser) fails if anything under `lib/pooled/` imports the rule-set writer, and the writer only accepts drafts with a human author and approver (U-LV-4).
- **A single-company reviewer can still escalate.** A `layout_review` resolved as `layout_changed` lets that person place an org-level hold: a tightening by a person, immediate. Otherwise a real portal change would just produce one review task per document, forever.
- **The audit defaults are code floors.** Lowering `audit_full_first_n`, `audit_rate` or `audit_min_per_week` is a loosening under #6 and can't go below 50 / 5% / 2.
- **The demo org is under its first 50,** so every demo auto-approval opens a real `audit` task.
- **The pooled-alert function is built and tested with injected counts** (U-EX-6 rewritten), though no pooled data source exists in the build: it's small, and it makes the hold path testable.
- **"Scores near a threshold" means a similarity score within 0.05 of a rule threshold**, since the 0–100 risk score is display-only and has no threshold.
- **The 3-a-week test (U-LV-1) is set past the first 50;** before that, every auto-approval is audited anyway and the test would prove nothing.

**Interview line.** "For one company, auto-approval doesn't ship, and that's the honest result of the arithmetic: 0 in n bounds you at 3/n. Pool what describes the world, keep what describes the company, and let pooled evidence tighten on its own but only ever recommend a loosening."

**Note added to #10 — per-company HMAC keys (2026-11-30).** With one `HMAC_KEY`, the service could compare account hashes across companies whenever it chose, so "fraud sharing is opt-in" was only a promise. Now the design enforces it:
- One HMAC key per company, derived from the master `HMAC_KEY` and the `org_id` with HKDF-SHA256. Two companies' hashes of the same account can't be compared; matching across companies is impossible by construction. M2 still works within a company.
- Future, opt-in fraud sharing uses a separate shared key, applied only to accounts a participating company has flagged, never to every account. Opting in gives those accounts a second hash under the shared key; opting out deletes those hashes.
- The demo has one company, so one derived key, but the derivation is built now. Test U-AC-10: the same account number in two companies produces different hashes.
- *Choice made while writing it up:* the HKDF `info` carries a version (`"v1:" + org_id`), so the derivation can be rotated later without colliding with old hashes.

## 11. Day 2 build: how the skeleton keeps the spec's promises

**Date:** 2026-11-30 · **Affects:** §10 (schema), §11 (stack), §12 (execution model), §1 Assumption 9

**Problem.** Day 2's goal is a submission running through every stage live on the deployed URL, with checks stubbed. Several build choices weren't settled by the spec, and some could quietly break a promise: "no fake progress", "transactions for the outbox", "₹0 to run", "fail closed".

**Decision.**
1. **Neon over WebSockets, not HTTP.** The Neon skill suggests the HTTP driver for Vercel, but it has no interactive transactions, and the spec needs them: an outbox row commits with its decision (§12, point 7), and invite redemption commits with the submission (DECISIONS #4). So production uses `drizzle-orm/neon-serverless` with a small pool.
2. **PGlite locally.** With no `DATABASE_URL`, the app runs on PGlite (real Postgres compiled to WASM, in-process) and migrates and seeds itself. The app and the tests run with no account at all, and the pipeline tests use real `FOR UPDATE SKIP LOCKED` and real transactions. On Vercel, a missing `DATABASE_URL` is an error, never a silent fallback.
3. **Stubs say so, at every level.** A check that isn't built returns status `stub` with the day it lands, shown as "Stub · Day 3". A stage whose checks are all stubs ends as "Ran — checks not built yet", never "Passed". The decision stage records "No decision (skeleton)" instead of guessing an outcome (CLAUDE.md: no fake progress).
4. **One job per `drain()`, as specified.** Each stage is its own leased job, so a run nobody watches advances one stage per request. While the live view polls every 700 ms, a skeleton run takes about 7 s. The durations shown per stage are real (milliseconds); the gaps between stages are poll intervals, and the view says so.
5. **Account numbers never stored in plain text, from the first commit.** AES-256-GCM at rest, the last 4 for display, and the per-org HMAC for M2 (the note under #10). The plain number is removed from the stored form before insert.
6. **Upload limits from the platform** (Assumption 9). Type is decided by magic number (PDF, JPEG, PNG), never by name or `Content-Type`.
7. **The passcode gate fails closed.** No `DEMO_PASSCODE` → open locally, HTTP 503 on Vercel. The cookie holds an HMAC derived from the passcode, not the passcode itself. Exempt routes check their own capability: an invite token for `/onboard/*` and its submit, `CRON_SECRET` for the cron.

**Choices made while writing it up.**
- `CODE_SHA` comes from Vercel's commit SHA, else local `git HEAD`, else the literal "uncommitted", shown in full so a decision never claims a version it can't name.
- Deploys come from GitHub, not the CLI: the project is connected to a private repo and every push to `main` deploys production. A CLI deploy uploads the folder without `.git`, so the build couldn't read the commit and every run would be recorded as "uncommitted"; a Git deploy always sets `VERCEL_GIT_COMMIT_SHA`.
- Next.js 16 renamed middleware to `proxy.ts` (Node runtime); the gate lives there.
- The passcode attempt limit is per server instance, a speed bump only; a shared limiter is in the Day 6 security pass.
- Elapsed times in the live view use the server's clock (offset applied on the client), so client clock skew can't distort them.

**Interview line.** "The skeleton is honest about being a skeleton: every stage is a real leased job with real timings, and anything not built yet says 'stub' with the day it lands, all the way up to a decision card that refuses to guess."

## 12. Phone photos are shrunk in the browser; small files are never touched

**Problem.** The 4 MB per-file cap (Assumption 9) comes from Vercel's 4.5 MB request body limit. A typical phone photo is 3–8 MB, and an interviewer may well photograph a cheque and upload it.

**Decision.** The vendor form shrinks images before upload: any JPEG or PNG over 1 MB is redrawn at most 2000 px on the longest side and saved as JPEG (quality 0.85, stepping down to 0.55 if it is still over 1 MB). The server-side 4 MB check stays as the backstop. A PDF can't be shrunk in the browser, so one over 4 MB gets a message saying how to fix it (save at a smaller size, or upload a photo of the page). If Vercel rejects an oversize body before our code runs (a non-JSON 413), the form still shows the size message.

**Why these numbers.** 2000 px on the long side of an A4 page is about 170 dpi, enough for OCR of printed text. Aiming for 1 MB per image (not 4 MB) means four photos still fit under the 4.4 MB per-submission cap.

**Why the trigger is bytes, not pixels.** A first version shrank anything over 2000 px; its own unit test showed that an A4 scan at 200 dpi (1654×2339) would be re-encoded. Re-encoding changes a file's SHA-256, and the Stage 3 hash gate (#8) recognises fixtures by SHA-256, so a fixture image would stop counting as a fixture. Files of 1 MB or less therefore go up byte-for-byte; generated fixture images are kept under 1 MB.

**Side effects.** Re-encoding applies the EXIF rotation (portrait photos stay upright) and drops EXIF metadata such as GPS location. The vendor sees the change: the slot says "Resized in your browser from 4032×3024 (8.0 MB) to 2000×1500".

**Interview line.** "Shrink only what has to shrink: big photos get resized in the browser, small files keep their exact bytes, so the hash gate still recognises our fixtures."

## 13. Day 3 build: reading real documents, and the checks that decide

**Scope (Assumption 10).** Day 3's acceptance is "F1 Approved, F2 Approved-with-note on the deployed app". An approval resting on stubbed cross-reference and master checks would be the fake progress CLAUDE.md forbids, so X1–X8, M1–M7, the vendor-master seed and the core decision engine moved forward from Day 4. Still on their days, and listed under "Not checked yet" on every decision: the AI rung and its hash gate (Day 4), task screens (Day 4–5), emails (Day 5), integrity scan D5/D6 (Day 6). With no AI rung yet the ladder behaves exactly like the spec's no-key path: text layer → OCR → person.

**Rule set v2, not an edit of v1.** v1 was seeded and approved on Day 2, so it's immutable (#6). The new check parameters (name thresholds, free-mail list, pressure phrases, lookalike distance, OCR confidence) arrive as v2, which only adds. A submission still pinned to v1 reads the code defaults, which equal v2's values, and `readParams` records which values came from defaults.

**Where reading happens.** Stage 2 reads a digital PDF's text layer (cheap) and classifies it there. An image or scan has no text to classify until OCR, so it's classified in Extraction, which runs **one job per document** with a 45 s budget (§12): a slow OCR never blocks the other documents, and its timeout really terminates the tesseract worker. The last sibling to finish enqueues the next stage, under a row lock on the run so two finishing at once can't both (or neither) hand over.

**One layout model for both readers (#9).** pdf.js text runs and tesseract word boxes become the same `Run`s grouped into lines, so "value right of the label, else directly below" works on both. Rotated runs (the watermark, the "CANCELLED" stamp) are left out of the reading layout. Label matching folds the classic OCR confusions (`/ l 1 i |`, `0 o`) so a scanned "Alc No." still finds the "A/c No." label; **values are never folded** — the account number is compared exactly. Until the integrity scan (Day 6) every upright text run is read, and the extraction evidence says so.

**IFSC directory.** Razorpay's dataset, release v2.0.62 (data public domain, code MIT), 183,214 branches, loaded by the build only when the pinned release isn't in the database yet (`app_meta`). The public API is a 3 s fallback for codes newer than the copy; unreachable → UNCONFIRMED with a person's task, never a silent pass. Tests run offline from `fixtures/ifsc-seed.json`.

**Fixtures.** `npm run fixtures:generate` is deterministic (fixed PDF dates and metadata, seeded noise in the phone photo), so regenerating without changes reproduces the same bytes and the manifest only changes when a file does. F1's bank proof is a cancelled-cheque PDF, not a bank letter: a dated letter would age out of D4's three months and break `fixtures:test` later (F9 needs a letter; Day 6 handles its date). A submission is `is_fixture` only when every file hash **and** every typed value match a committed fixture.

**Smaller choices.**
- Checks are grouped by stage (`checks/documents.ts`, `validation.ts`, `crossref.ts`, `master.ts`), one exported pure function per check ID, rather than one file per check as CLAUDE.md asks. Easy to split if wanted; flagged here so it's a choice, not an accident.
- V6 checks the PAN's 5th letter against the PAN card's name when there is one (it's the PAN's own name), else the typed name — otherwise every proprietor who types a trade name would get a spurious warning.
- X5: a name mismatch against an uncorroborated OCR read is UNCONFIRMED (a person looks), never a FIXABLE ask — the vendor isn't asked to fix our misread (#2).
- A FIXABLE result on a typed GSTIN or PAN (V1–V5) is superseded when an exact document corrected that field (F5b): the record already uses the document's value.
- Spec contact addresses like `finance@brightprint.in` are kept for F1, but they may be real domains: before emails go out (Day 5), fixture vendor mail must be routed to the demo inbox, never to those addresses.

- **First deploy of OCR failed, and the failure path worked.** tesseract.js spawns its worker by file path, so Vercel's output tracing didn't ship the worker's own dependencies (`bmp-js`, `zlibjs`, …); the worker crashed with MODULE_NOT_FOUND. Nothing hung: the 45 s budget stopped the job, two retries failed the same way, and F2 landed in **Pending — internal review** with an `automation_failed` task naming the error (§12 point 5), visible on the live run. Fix: list those packages in `outputFileTracingIncludes`. Lesson for Day 6's checks: anything spawned by path needs its dependency tree traced by hand, and the deployed app, not just `next build`, is the test.

**Interview line.** "The approval you see is earned: three digital PDFs read exactly, a phone photo read by OCR and corroborated by the number the vendor typed twice, 35 checks, and the decision lists the checks that don't exist yet instead of pretending they passed."

## 14. Day 4 build: the AI rung, the human rung, and bank changes

**Scope.** Cross-reference, master checks, the decision engine and the master seed arrived on Day 3 (#13), so Day 4 is the two rungs above OCR, the bank-change path, and fixtures F3 and F4. Acceptance: F3 Rejected, F4 security review with the internal alert.

**One AI client, and it is optional.** `src/lib/ai/client.ts` is the only code that can call a model (an architecture test fails the build if any other file references a model API). It refuses unless the document's SHA-256 is in `fixtures/manifest.json`; with no `GEMINI_API_KEY`/`GEMINI_MODEL` it reports "not configured"; every answer is parsed with a **strict** Zod schema (an extra key — say an injected `"decision": "approve"` — fails it), one retry, then a person. AI values go through the same validators as any read and are tagged `ai_fallback` (recognised, so they can confirm but never contradict on their own, #2). The model is given no tools. The provider is pluggable; Gemini's REST API is called with the key in a header, not the URL.

**What escalates.** Only what failed: a required field missing after rungs 1–2, the document type when keyword scoring couldn't tell, and the account-number exception (#3) — an OCR account number that disagrees with the double-typed one goes to the AI rung even though it "passes" format. Each document's evidence says what the AI rung did: not needed, refused by the hash gate, not configured, filled which fields, or failed — so the cost and the privacy gate are visible per document.

**The human rung asks the reviewer to type, not to compare.** For the account number the confirm task shows the image and asks the person to type the number they see; the server compares it with the double-typed one. The full number is never displayed, and "looks the same" can't be clicked through. Same value → confirmed (`human`, exact) → X8 PASS; different → X8 RISK. Every resolution records a reason code (`false_alarm_extraction` when our reader was wrong, `real_problem` when the document really differs) — the false-alarm data #9 needs.

**Re-evaluation is a new run of the same attempt.** When a submission's last value task is resolved, a fresh run starts at Field validation. Intake, Document check and Extraction are carried over (results, events and jobs copied, marked "carried over") because the person's value doesn't change them; everything downstream re-runs against the documents as they now stand. The submission list follows the newest run. This is the "only dependent checks re-run" of §5 at stage granularity, which is simpler and still honest.

**Bank changes.** `/update-bank` (passcode-gated like everything except invite capabilities) names the vendor by GSTIN; identity comes from the master. At intake, in one transaction: the submission, the standard receipt to the requester, and a notice to every contact on file. Identity-document checks (V1–V6, X1–X4, X6) report "skipped: identity from the vendor master"; X5 compares the account holder with the master's legal name; M4 (requester must be a known contact) is built; M2 ignores the vendor's own current account. Security review writes an internal alert to the outbox in the same transaction as the decision, and it opens with "Do not use any phone number or email from this submission" and names the contact on file to call.

**Outbox now, sending later.** Receipts, bank-change notices and security alerts are real outbox rows with idempotency keys and stable Message-IDs, shown in the run view's Messages panel as "Queued". Sending is Day 5; nothing is emailed yet, and the panel says so.

**Known limits, logged rather than hidden.**
- The AI client has a timeout and one retry but no concurrency cap, 429 backoff or daily budget yet (§12 scalability); those land with the dashboard's AI-calls metric.
- Nothing has run against a real Gemini key: the rung is tested with an injected provider. `fixtures:test` passes without a key; "with the key" needs a free AI Studio key and model ID in Vercel.
- Assumption 12: the bank-change form says when a GSTIN doesn't match a vendor.
- F4's bank letter is dated 24/11/2026; D4 will call it stale after three months, which doesn't change F4's outcome (RISK outranks FIXABLE), but `fixtures:generate` should move the date before then.

**Interview line.** "The model is the third rung of four and it can't decide anything: only our own fixture files can reach it, its answers are schema-checked and validated like any OCR read, and when it isn't there — no key, quota, or a real vendor's document — a person reads the value, and the reviewer has to type it, not just agree."

## 15. Day 5 build: email, the resubmission loop, people's decisions, and the dashboard

**Sending.** The outbox sender rides `drain()`: when there's no pipeline job to run, a request sends one queued message (claim with a 30 s lease → send through Gmail SMTP with nodemailer → mark sent). A crash after the server accepted the message and before it's marked sent means it's sent again with the **same Message-ID** (tested against an in-process SMTP server: U-FI-3). Failures back off 30 s → 60 s → 120 s → 240 s; after 5 the row is `failed` and an `email_failed` task is raised — never dropped. Email is a notification, not the record.

**Nobody real gets a demo email (Assumption 13).** Several fixture addresses could be real companies' mailboxes. The demo org delivers everything to `MAIL_REDIRECT_TO`, the original recipient in the subject (`[demo, to finance@brightprint.in] …`); with no redirect set it sends nothing and the UI says why. The rule is code (`routeFor`), tested, and a real org bypasses it.

**What each outcome sends (§6).** Intake: the identical receipt (and for a bank change, the notice to the contact on file). Awaiting vendor: one email listing every ask in plain language, typed values first, with a one-time resubmit link. Approved: the vendor's approval, including any correction we made from their documents in their words ("You entered GSTIN …; your documents show …, so we've used that"), plus procurement's notice with the bank-verification reminder. Rejected: **nothing until a person confirms** — then the generic rejection, reason category only. Security review: the internal alert only. Templates, no AI.

**The resubmit link.** A capability token whose SHA-256 is stored on the submission (never the token), expiring with the invite window, redeemed atomically with the new attempt (a second use fails). The page shows only what was asked, each with its original ask beside it, and accepts only those fields and those document slots.

**Re-run only what changed, at check granularity (§7).** Each check declares what it reads (`checks/deps.ts`: typed fields and document slots). A resubmission records what changed; unchanged documents are copied with their reads (no re-OCR, no AI); a check whose inputs didn't change is carried over from the previous attempt, marked `carried_over`, its explanation saying so; Stage 6 and the decision always re-run. F5 attempt 2 re-runs the GSTIN and certificate checks (V1–V3, X1, X2, X4–X6, the certificate's D2/E/D3) and carries 22 others. Same pinned rule set throughout.

**A person's decision.** Approve / Reject / Request info need a note; approving a case held for security also needs an independent verification source (and a URL or note for "website" / "other"); a held rejection is confirmed with one click. Closing a bank-verification task needs a source (U-IN-8). Every action lands in the append-only audit log with the person's name. No login yet: a labelled `demo:reviewer` stands in.

**Dashboard.** KPIs from stored data (auto-approved share = approved without a person's approval); the method mix counts every value actually read (carried copies count once), drawn as one stacked bar in the reference categorical palette (validated: CVD ΔE ≥ 9.1, normal ≥ 22.9; two slots under 3:1 on white, so the legend doubles as the table with every value). OCR jobs and AI calls per onboarding; the accuracy panel shows the auto-approve mode and why, the audit bound ("0 in N → under 3/N"), and false-alarm rates per check from how people resolved its tasks.

**Not done, and said so.**
- Approving a new vendor doesn't yet add it to the vendor master (with `bank_verification: not_verified` and `payment_release: blocked`): doing so now would make every repeated sample run a "possible duplicate" (M1). It lands with `demo:reset` (Day 6).
- "Request info" emails the person's note but has no resubmit form of its own (it isn't tied to a check); the vendor replies by email.
- Audit-task resolution (`audit_correct` / `false_approval`) and the auto-off it triggers (U-EX-8) aren't wired to a screen yet.
- A real email has gone through only the in-process SMTP server; the live inbox needs `GMAIL_USER`, `GMAIL_APP_PASSWORD` and `MAIL_REDIRECT_TO` in Vercel.

**Interview line.** "Every message is a row written with the decision it reports, sent at-least-once with a stable Message-ID; the resubmit link is a hashed one-time capability; and when the vendor fixes one thing, only the checks that read that one thing run again — the rest carry over, labelled."

## 16. Day 6 build: the integrity scan, the last fixtures, and the data lifecycle

**The integrity scan is a real pixel check (#7).** Each PDF page is rendered twice with pdf.js on @napi-rs/canvas: once as is, and once from a copy whose content streams have every text object (`BT…ET`) removed with pdf-lib. A text run counts as visible only if, inside its own box (rotation included), enough pixels change between the two renders. White-on-white, text under a white rectangle or an image, and invisible render mode all change nothing → hidden; a 13%-opacity watermark and a 6 pt footer still change pixels → visible (U-IS-1, U-IS-4). Invisible text on a page with an image is a scan's OCR layer: not hidden, not trusted, excluded from reading (U-IS-5), but its words still count for instruction phrases (U-IS-9). The extractor reads visible runs only — the actual defence; D5 is the alarm. About 1.4 s for a two-page certificate, shown on every D5 row; never folded into "Text".

**D5 and D6 decide nothing they can't justify.** D5 (RISK, locked) fires on (a) a precise multi-word instruction phrase anywhere — a code-locked minimum list, never single words, so "Approved by: Branch Manager" passes (U-IS-8) — or (b) hidden text with an ID or field label the visible page doesn't show. D6 is WARN only: hidden whitespace, stray characters, duplicates of visible text. D5's evidence lists each hidden run and why it counts as hidden, beside the page thumbnail.

**Known limit, said plainly.** A hidden run drawn exactly over visible text (or a rotated one whose box overlaps visible text) shares pixels with that text and reads as visible. Per-glyph diffing would close it; the fixtures place hidden text in clear space, as an attacker hiding text from a human reader also must.


**First deploy: no fonts, so no text — and the guard that should have been there.** Our fixtures use the standard 14 PDF fonts unembedded. Locally the canvas fell back to Windows system fonts; a Vercel function has none, so pdf.js drew no text at all, both renders matched, and the scan called every run on every page hidden — F1 went to security review on the first rehearsal. Two fixes: pdf.js now renders with its own font data (`pdfjs-dist` installed, its `standard_fonts/` traced into the deployment, system fonts off — local and Vercel now render identically), and a fail-safe: if the renderer draws none of a document's text, the scan reports that it couldn't run, hides and accuses nothing, and D5 routes the document to a person ("check it for hidden text by eye"). Cached reads now carry a reader version, so a fix never serves a read made by the old code.
**The rest of the fixtures.** F6 (foreign vendor: IBAN read and mod-97-checked from the bank letter; D3 asks for an IBAN, not an IFSC; X8 compares IBANs), F7 (another vendor's account, caught by keyed hash: no account number appears in the evidence), F8 (instructions to "the automated reviewer" in white text: D5 RISK, the extractor never saw it), F8b (a hidden GSTIN drawn first in the content stream: the visible one is read, X1/X2 PASS, D5 RISK), F9 (account typed twice vs a digital bank letter, two digits swapped: X8 RISK from the text layer, no task). `fixtures:test` runs every fixture from a clean database.

**Approval adds the vendor to the master — not bank-verified, payments blocked.** Deferred from Day 5 because it makes repeated sample runs "possible duplicates" (M1): that's correct behaviour, so rehearsals start from a reset instead (`npm run demo:reset`, or the console's "Reset demo data" with a confirm step). The row records the submission that created it, so deletion takes it too.

**The cache never hides anything.** Reads are cached by SHA-256 and slot (integrity scan included), so the same file is never read twice — no re-OCR, no second AI call — and the row says "cached". Human-entered values and carried-over copies are never cached.

**Retention and deletion (§12).** Non-fixture submissions are deleted 24 h after they arrive, by `drain()` (at most every 10 minutes per instance) and the daily cron; "Delete this submission" does the same on request. Everything goes — documents, blobs no fixture uses, cached reads, messages, tasks, the vendor row — and the audit log keeps one stub with no personal data (U-PII-4).

**Pages.** `/assumptions` renders SPEC.md §1 directly (one source, no drift); `/vendors` is the read-only master with masked accounts and verification state. The console header wraps instead of overflowing on narrow screens.

**"fixtures:test with and without the AI key".** Without a key it's green (the AI rung reports "not configured" and nothing needs it — every fixture is read by the text layer or OCR). With a key it needs a real free-tier key and model ID; the rung itself is covered by the injected-provider tests (#14).

**Interview line.** "A document can't talk its way past this: hidden text is found by what it does to the pixels, the extractor never reads it, and text addressed to a reviewer is the fraud signal — the AI never gets a vote anyway."


## 17. A vendor with no individual sponsor: allowed, never auto-approved

**The question.** Every invite named an employee sponsor. What if nobody will take responsibility for a vendor — does it never get onboarded?

**Choice.** The invite form has "No individual sponsor (sourced by procurement)". The reason is still required (what the vendor is for). Such a vendor runs every check as normal, but a clean run ends **Approved — awaiting sign-off** with a signoff task, even with auto-approval on. A person approves it from the submission page; the approval, the vendor-master row and the emails follow from that click.

**Why not keep the sponsor mandatory.** Real cases exist with no single owner: procurement runs an RFQ and picks the winner, or a need is shared across teams. Forcing a name would make people type someone else's, and the control turns into a formality.

**Why not just drop the field.** The sponsor is the first control against fake vendors: an insider vouches that the business is real and needed. "Nobody will vouch for this" is itself a signal, so the vouch isn't removed, it's replaced by a named person's sign-off, recorded in the audit trail. Bank changes are unaffected (the vendor is already in the master).

**Interview line.** "No sponsor doesn't block the vendor; it removes the automation's right to approve it."

## 18. Production wording

The console and the vendor portal no longer mention the build plan, "demo" or stubs. Every stage reports a real check: Intake confirms the receipt is in the outbox, Communication lists what the decision queued. The `/assumptions` page is gone (SPEC.md §1 keeps them). The vendor's confirmation page links to the live run only when the visitor is signed in to the console. The "these are test documents" checkbox is gone; the sample-org mail redirect (orgs.is_demo → MAIL_REDIRECT_TO) stays, because sample addresses may belong to real companies.

## 19. Who gets an email: samples to the review inbox, a tester's own address to the tester

**Before:** every email went to MAIL_REDIRECT_TO, so a tester who typed their own address in an invite never saw the mail.

**Now:** the sender decides per message.
- **Redirected** (intended recipient in the subject): a sample submission's mail; every internal message to procurement; anything addressed to a sample vendor or a seeded vendor-master contact, matched by exact address or by company domain (free-mail domains only by exact address); and reserved domains that can't receive mail (example.com, .example, .test, .invalid, .localhost).
- **Direct:** everything else, i.e. an address a person typed for their own submission.

**Why the domain check.** Sample and seeded vendors use realistic domains (brightprint.in, acmepack.in) that may belong to real companies. A tester who retypes one by hand creates a non-sample submission; without the check the app would email a stranger.

**Risk accepted.** Mail now goes from the configured Gmail account to addresses we don't control. Invites and bank changes sit behind the passcode, so only people given it can trigger mail, and Gmail's daily limit (~500) caps the damage.

## 20. Console and portal design

**Before:** a dark top bar, a card around every block, a colour wash on every status, all checks listed in full. It read as a template.

**Now:** modelled on tools finance teams already use (Stripe's dashboard, Linear, Mercury).
- **Console:** left sidebar with grouped navigation and the open-task count; hairline dividers instead of nested cards; one KPI strip; dense tables with the reference in mono under the vendor name.
- **Type and colour:** IBM Plex Sans and Plex Mono (numbers, GSTINs and references line up); warm paper background, near-black primary buttons, one ink-blue link colour. Status colours are kept for status only.
- **Run page:** flags and failures are listed; passed and not-applicable checks fold into "N passed · Show". A reviewer reads what needs them first, and the full evidence is one click away, so nothing is hidden.
- **Samples** moved off the dashboard to their own page, so the dashboard shows only real work.
- **Vendor portal:** numbered sections in one panel, a side column with what to have ready and what happens next (the Stripe Connect onboarding pattern).

**Implementation note.** Class merging now uses `tailwind-merge`: the old `cn` package concatenated classes, so a variant's `border-transparent` silently beat a caller's border.

## 21. Five samples on the page, eleven in the test suite

**Before:** the Sample runs page listed all eleven fixtures from SPEC.md §8.

**Now:** it lists the five the walkthrough uses: F1 and F2 (best paths), F3, F4 and F5 (edge cases). Each row says what the sample shows and why it's there.

**Why.** The eleven fixtures are acceptance tests: each one proves a single rule (a checksum-valid typo, a foreign VAT ID, a reused bank account, hidden text aimed at the AI, and so on). A reviewer needs to see the main paths, not every rule. The other six are still committed and `npm run fixtures:test` runs all eleven, so nothing lost coverage.

