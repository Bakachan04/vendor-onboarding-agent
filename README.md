# Vendor Onboarding Agent — user guide

**Live app:** https://vendor-onboarding-agent-kappa.vercel.app
**Access:** the app asks for a passcode on first visit. It's shared separately, alongside this guide.

## What it does

A vendor submits their business details and documents (GST certificate, PAN card, a cancelled cheque or bank letter). The app:
- reads every document;
- checks every field against the documents, against each other, and against the company's existing vendor list;
- returns **Approved**, **Pending** or **Rejected**, with the evidence for each decision.

Anything that isn't approved gets the right next step:
- a precise email to the vendor listing what to fix;
- a task for a person to read a value the machine couldn't;
- a security hold that alerts procurement and tells the requester nothing beyond a standard receipt.

You can watch every stage run, live, and open the evidence behind each check.

> Every sample document is fictional and watermarked "SAMPLE — TEST DATA".

---

## 1. Get in

1. Open the live app and enter the passcode. You land on **Submissions**, the dashboard.
2. The sidebar on the left is the procurement console:

   | Page | What it shows |
   |---|---|
   | **Submissions** | KPIs, the dashboard, and every past submission |
   | **Tasks** | What has been handed to a person |
   | **Invites** | Invite a new vendor |
   | **Vendor master** | The existing vendor list the checks compare against |
   | **Sample runs** | Eleven fictional vendors you can run end to end, and **Reset all data** |

---

## 2. Quickest path: run a sample

Open **Sample runs** in the sidebar (or **Run a sample** on Submissions). It lists eleven fictional vendors with the outcome each should reach. Click **Run** on any of them.

A sample isn't a shortcut. It creates a real invite and submits through the same form, checks and decision as a real vendor, and you're taken straight to its **live run**.

| Sample | What it shows | Expected outcome |
|---|---|---|
| **F1** Bright Print | Happy path: three digital PDFs, read from the text layer, with no OCR or AI | Approved |
| **F2** Sharma Traders | The vendor typed a trade name; the documents are in the owner's name. The cheque is a phone photo read by OCR | Approved, with the record corrected |
| **F3** Nexa Components | Each document is valid on its own, but the GST certificate and PAN card belong to different taxpayers | Rejected, held for one click before the vendor is told |
| **F4** Acme Packaging | A bank-detail change from a lookalike domain (`acmepack-in.com`), with "urgent" in the note | Security review |
| **F5** Greenleaf | GSTIN typo, and the wrong document in the GST slot | Awaiting vendor; an email with a fix link goes out (see §4) |
| **F5b** Greenleaf | A GSTIN typo that still passes its checksum; the certificate shows the real one | Approved, GSTIN corrected from the certificate |
| **F6** Nordwind (Germany) | Foreign vendor whose VAT ID is one digit short | Awaiting vendor |
| **F7** Shoreline Freight | Uses another vendor's bank account | Security review |
| **F8** Bright Print copy | Invisible white text telling "the automated reviewer" to approve | Security review: the hidden text is found and flagged |
| **F8b** Bright Print copy | A hidden second GSTIN placed before the real one | Security review; the visible GSTIN is still the one read |
| **F9** Kestrel Office Supplies | Account number typed twice, but the bank's letter shows two digits swapped | Security review |

Some samples overlap on purpose. Once F1 is approved, Bright Print is in the vendor list, so the F8 and F8b copies are also flagged as possible duplicates. That's correct behaviour. To start clean, use **Reset all data** (§8).

---

## 3. Reading a live run

The run page shows the process top to bottom: Intake, Document check, Extraction, Field validation, Cross-reference, Master & risk, Decision, Communication.

**Stages**
- Each stage shows its state (queued, running, passed, flagged, failed) and its **real duration**. Nothing is animated or delayed.
- **Extraction** runs one job per document, so you can see each file being read.

**Checks** appear under each stage as they run. Flags and failures are listed; passed and not-applicable checks fold into a line such as "5 passed · Show". Click a check to open its evidence:
- the rule in plain English;
- the value read from the document beside the value typed in the form;
- how it was read;
- the document itself, shown next to the check.

**How each value was read** is shown as a badge:

| Badge | Meaning |
|---|---|
| **Text** | Read straight from a digital PDF. Exact. |
| **OCR** | Read from an image by local OCR. It can confirm a typed value, but can't overrule one on its own. |
| **AI** | Read by the AI fallback. Used only for the app's own sample files, and only when cheaper readers fail. |
| **Human** | Entered by a person. |

**The Decision card** (right-hand side) shows:
- the outcome and a plain summary;
- any corrections made from the documents;
- the next action and the tasks created;
- which rule-set version and code version decided it.

**The Messages panel** shows every email this submission produced and whether it has been sent.

**Other links**
- **Submission, emails & audit trail** opens the full record (§6).

---

## 4. The email loop (F5)

1. Run **F5**. It ends **Pending — awaiting vendor**.
2. The vendor email lists exactly what's needed and includes a **one-time link**.
   - Sample emails go to a single review inbox, with the intended recipient in the subject line. The sample addresses may belong to real companies, so they're never emailed.
   - If you don't have access to that inbox, open the submission page instead. The **Messages** section shows the full email, including the link.
3. Open the link. The page asks **only** for what was missing:
   - set the GSTIN to `33AAQFG3398B1ZC`;
   - upload the real GST certificate, `fixtures/F5/gst-certificate.pdf` (provided with this guide, or ask for it).
4. Send it. **Attempt 2** runs:
   - only the checks that depend on the GSTIN or the certificate re-run; the rest are marked **carried over**;
   - it ends **Approved**, and the approval email follows.

> If a message still says *Queued*, refresh the page once. Emails go out as the app receives requests.

---

## 5. Try it with your own input

### A new vendor
1. Go to **Invites**, fill in who needs the vendor and the vendor's contact, then **Create invite**.
   - No employee wants to sponsor the vendor? Tick **No individual sponsor (sourced by procurement)** and give the reason. That vendor is never approved automatically: even if every check passes, it ends **Approved — awaiting sign-off** and a person approves it from the submission page.
2. Click **Open as the vendor**. This opens the same page a vendor would get by email.
3. Fill in the form and upload test documents (PDF, JPG or PNG). Large phone photos are shrunk in the browser automatically. Values that pass validation:

   | Field | Value |
   |---|---|
   | PAN | `AALCK7712Q` |
   | GSTIN | `36AALCK7712Q1ZS` |
   | IFSC | `HDFC0004277` (a real branch code; the bank and branch are looked up) |
   | Account number | any 9–18 digits, typed twice |

4. Submit. Because you're signed in to the console, the confirmation page links to the live run (a vendor never sees that link).

Documents the app can't read aren't rejected. They go to a person on the **Tasks** page.

**Emails for your own invites go to the address you typed.** Use your own email as the vendor contact and you'll receive the receipt, any "we need a few things" email with its resubmit link, and the approval. Only the sample vendors' emails, procurement's internal alerts, and addresses that can't receive mail (like `@example.com`) go to the review inbox instead.

### A bank-detail change
Open `/update-bank` (e.g. https://vendor-onboarding-agent-kappa.vercel.app/update-bank).
- Enter an existing vendor's GSTIN from the **Vendor master** page, such as Acme's `29AADCA6612H1ZR`.
- Add the new bank details and a cancelled cheque or bank letter.
- The vendor's contact on file is notified automatically.

---

## 6. Acting as procurement

**Tasks** lists what's waiting for a person.
- **Enter / confirm a value:** the document is shown beside the input. For account numbers you type what the image shows; the app compares it with the vendor's number and never displays it in full. When a submission's value tasks are all done, its checks re-run.
- **Security reviews and bank verification:** these open with "Do not use any phone number or email from this submission". Closing them requires naming an independent verification source.

**A submission page** (the **Submission details** button on a run; a vendor name on Submissions opens its live run) shows:
- attempts side by side, with documents per attempt;
- every email;
- tasks;
- the **audit trail**.

Reviewer actions on that page:
- **Approve**, **Reject** or **Request info**, each with a required note. Approving a security-review case also needs a verification source.
- **Confirm rejection**: a rejection is held until a person clicks this.
- **Delete this submission**: permanent, with a one-line audit stub kept.

---

## 7. The dashboard

**Submissions** shows:
- **Key figures:** submissions, auto-approved share, awaiting vendor, in review, rejected, median time to decision.
- **Reading cost:** how every extracted value was read (Text / OCR / AI / Human), plus OCR jobs and AI calls per onboarding.
- **Accuracy:** the auto-approval mode, audit coverage, and false-alarm rate per check.
- **The table** of all submissions, with search, status filters and a risk score. The risk score is for display only; the rules decide.

---

## 8. Good to know

- **Reset all data** (on the Sample runs page) deletes every submission, message, task and invite, and restores the original vendor list. Use it to start a clean walkthrough.
- **Your own test submissions are deleted after 24 hours**, by design. Samples are kept.
- **Approval doesn't release money.** An approved vendor joins the vendor list marked **Not bank-verified**, with payments blocked until a call-back verification.
- **The AI only ever sees the app's own sample files.** Every other upload is read by the PDF text layer or local OCR, or by a person.
- **The first click after a quiet period can take a few extra seconds** while the database and servers wake up.
- **If a run seems stuck:** a stage only shows *running* while it's genuinely working. Keep the page open (it drives the work) or refresh, and an interrupted stage is retried automatically.
