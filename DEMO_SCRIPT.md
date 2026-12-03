# Demo recording script (5 minutes)

**Live app:** https://vendor-onboarding-agent-kappa.vercel.app (passcode required)

Follows SPEC.md §15. Times are targets; the stage timings on screen are real, so runs take 8–15 s each.

---

## Before you hit record (5 minutes of setup)

1. Open the live app and enter the passcode.
2. On **Sample runs**, click **Reset all data → Yes, reset**, so the dashboard starts empty.
3. Warm it up: run **F1** once, wait for it to finish, then **Reset all data** again. The first request after idle wakes Neon and the functions; you don't want that on camera.
4. Open a second tab with the inbox **adi.bhatt2004@gmail.com**. Every sample email lands there (subject starts with `[to …]`).
5. Have `fixtures/F5/gst-certificate.pdf` from the project folder ready to drag in (for F5's resubmission).
6. Browser zoom 90–100%, window at least 1400 px wide, notifications off.

---

## 0:00–0:30 — The problem and the principles

*Screen: the empty Submissions dashboard.*

> "Vendor onboarding today is manual review, manual chasing, and an inbox as the audit trail — and it's where payment fraud gets in. This agent reads every document, checks every field against the documents, against each other and against the vendor master, and returns Approved, Pending or Rejected with the evidence for each.
> Three principles: rules decide, and every decision shows its evidence; the cheapest reliable method reads first — PDF text, then local OCR, then AI only for what failed; and it runs at zero cost."

---

## 0:30–1:20 — F1: the happy path

*Open **Sample runs** in the sidebar and click **Run** on **F1 · Bright Print Solutions**.*

> "This creates a real invite and submits through the same intake a vendor uses — nothing precomputed."

While it runs, point at:
- each stage starting and finishing with its **real duration**, and Extraction running **one job per document**;
- the **Text** badges: "all three are digital PDFs, read from the text layer — no OCR, no AI call";
- **Document check → D5**: "the integrity scan rendered every page twice to find hidden text — none here".

Passed checks are folded away; under Extraction click **Show**, then **E.gst_certificate** to open the evidence: extracted values, the method, the document beside them.

*Decision card: **Approved**.*

> "Approved — but note **Not bank-verified**: approval doesn't release money. A bank-verification task is open, and the decision says which rule set and code version made it."

---

## 1:20–2:30 — F2 vs F3: two "name mismatches"

*Back to **Sample runs**, click **Run** on **F2 · Sharma Traders**.*

> "The vendor typed 'Sharma Traders' but the PAN card says Rakesh Sharma. The cheque is a phone photo."

Point at:
- the cheque row: **OCR** badge, ~2 s, "read locally, no AI";
- **X8**: "the OCR read matches the number the vendor typed twice — corroborated";
- the decision: **Approved**, with **Record corrected: legal name → Rakesh Sharma, trade name → Sharma Traders**, and X5 explaining it's a proprietorship.

*Back, **Run** **F3 · Nexa Components**.*

> "Same surface problem — the trade name matches. But look:"

Point at **X1** and **X6** (IDENTITY):
> "The GST certificate is registered to a proprietor under a different PAN; the PAN card is a company PAN. The documents disagree about who this vendor is. **Rejected** — and the rejection waits for one click from procurement before the vendor is told."

---

## 2:30–3:30 — F4: bank-detail change from a lookalike domain

*Back, **Run** **F4 · Acme Packaging (bank-detail change)**.*

> "An email from acmepack**-in**.com asks to move Acme's payments to a Kolkata account, urgently."

Point at **M3** (lookalike domain) and **M4** (not a known contact) as RISK; X7, X5, M5 as warnings.

Open the **Messages** panel (right side) and expand each:
> "The requester gets only the standard receipt — the same one everyone gets, so it tips off nobody. Priya Menon, the real contact on file, gets a notice that a change was requested. And procurement gets the alert: call Priya on the number on file, never a number from this request. Current bank details unchanged."

Optional: switch to the inbox tab and show the three emails.

---

## 3:30–4:40 — F5: the full loop with a real email

*Back, **Run** **F5 · Greenleaf Facility Services**.*

> "Two problems: the GSTIN fails its checksum — a typo — and the PAN card was uploaded in the GST-certificate slot."

Decision: **Pending — awaiting vendor**. Click **Submission, emails & audit trail**; if a message still says *Queued*, refresh once (every request also sends one queued email).

*Switch to the inbox:* open "We need 2 things…", read the two asks, click the link.

> "The link works once, and the page asks only for what was missing."

Type GSTIN **33AAQFG3398B1ZC**, drag in `gst-certificate.pdf`, **Send**, then open the procurement link on the confirmation.

> "Attempt 2. Only the checks that read the GSTIN or the certificate re-run; the rest carry over — you can see 'carried over' on them."

Decision: **Approved**. Show the approval email in the inbox.

---

## 4:40–5:00 — Dashboard and what's next

*Back to Submissions.*

Point at the KPI row, **Reading cost** (the method mix: Text / OCR / AI / Human, OCR jobs and AI calls per onboarding) and **Accuracy** (auto-approval mode, audit coverage).

> "Cost is measured, not guessed: most values are read from the text layer for free, and the AI is used only for fixture files when the cheaper readers fail. Next steps: live GST-portal and MCA lookups, penny-drop bank verification, and a cooling-off period for bank changes."

---

## If you have spare seconds (or for Q&A)

- **F8** — invisible text telling "the automated reviewer" to approve. Open **D5**: it lists the hidden sentences, why they're hidden (no visible pixels), the page beside them. "The AI can't approve anything — and a document that tries to make it is a fraud signal."
- **F9** — account typed twice vs the bank's own letter, two digits swapped: X8 RISK straight from the text, no AI, no guessing.
- **Tasks**, **Vendor master** pages.
- **Invites → No individual sponsor**: a vendor nobody sponsors is still onboarded, but never auto-approved — it waits for a person's sign-off.

## If something goes wrong on camera

- A run looks stuck: it isn't faked — a stage only shows *running* while its lease is valid; keep the page open (polling drives the work) or refresh.
- An email hasn't arrived: refresh the submission page once or twice; check Spam.
- Start over: **Sample runs → Reset all data**.
