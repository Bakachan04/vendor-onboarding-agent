# Demo script (about 5 minutes)

**Live app:** https://vendor-onboarding-agent-kappa.vercel.app (passcode required)

The video uses five samples: two best paths and three edge cases. Each one is there to show a different thing the agent does. The runs are real, so each takes 8–15 seconds. Talk over the stages while they run.

| Sample | Type | What it shows |
|---|---|---|
| F1 Bright Print | Best path | A clean vendor gets approved without a person or an AI call |
| F2 Sharma Traders | Best path | A messy but honest vendor still gets approved, and the record gets fixed |
| F3 Nexa Components | Edge case | Documents that contradict each other get rejected |
| F4 Acme Packaging | Edge case | A fake bank-change request is held, and the fraudster learns nothing |
| F5 Greenleaf | Edge case | An incomplete submission is fixed by the vendor through a link, then approved |

---

## Setup (before you record)

1. Open the live app and enter the passcode.
2. Go to **Sample runs**, click **Reset all data**, and confirm. The dashboard should be empty.
3. Run **F1** once and let it finish, then reset again. The first request after a quiet spell is slow while the database wakes up, and you don't want that on camera.
4. Open a second tab with the inbox **adi.bhatt2004@gmail.com**. Sample emails land there, and their subjects start with `[to …]`.
5. Keep `fixtures/F5/gst-certificate.pdf` handy. You'll drag it in during F5.
6. Use a window at least 1400 px wide, zoom at 90–100%, with notifications off.

---

## 0:00–0:30 · What this is

*Screen: the empty Submissions page.*

> "When a company takes on a new supplier, someone has to check the GST certificate, the PAN card and the bank details, chase the supplier for whatever's missing, and watch for fraud. Most of that is done by hand over email.
>
> This agent does the checking. It reads each document, compares it with what the supplier typed and with the company's existing vendor list, and ends with approved, pending or rejected. For every decision it shows which rule fired and what it saw.
>
> Three rules I built it around. Fixed rules make the decision, not the AI. It reads documents the cheapest way that works: PDF text first, then free OCR, and AI only as a last resort. And it costs nothing to run."

---

## 0:30–1:20 · F1: the best path

*Go to **Sample runs** and click **Run** on F1, Bright Print Solutions.*

**Why this sample:** it's what most suppliers look like. Every document is a proper digital PDF and everything matches.

> "This goes through the same form a real supplier fills in. Nothing is pre-recorded."

While it runs, point at:
- The stages finishing one by one, each with its real time. Extraction runs one job per document.
- The **Text** badges. "All three documents are digital PDFs, so the text is read straight from the file. No OCR and no AI."

When it's done, click **Show** under Extraction and open **E.gst_certificate**.

> "Every check shows its evidence: the value it read, how it read it, and the document next to it."

*The decision says **Approved**.*

> "It's approved, but notice it says *not bank-verified*. Approval doesn't release payments. Someone still confirms the bank account before the first payment goes out."

---

## 1:20–2:30 · F2 and F3: two name mismatches

*Back to **Sample runs**, run F2, Sharma Traders.*

**Why this sample:** real suppliers are messy. Here the supplier typed their shop name, "Sharma Traders", but the PAN card is in the owner's name, Rakesh Sharma. And the cheque is a photo taken on a phone.

Point at:
- The cheque has an **OCR** badge. "The photo is read with free OCR, on our own server. Still no AI."
- **X8**. "The account number read from the photo matches the one the supplier typed twice."
- The decision. "**Approved**, and the record is corrected: legal name Rakesh Sharma, trade name Sharma Traders. This is normal for a sole proprietor, so the agent fixes the record instead of rejecting a real supplier."

*Back to **Sample runs**, run F3, Nexa Components.*

**Why this sample:** it looks just like F2 on the surface, and that's on purpose. It shows the rules can tell a harmless mismatch from a real problem.

Point at **X1** and **X6**:

> "The GST certificate belongs to one person's PAN, and the PAN card is a company's. The documents disagree about who this supplier is. That's **Rejected**. The supplier isn't told until someone in procurement confirms it with one click."

---

## 2:30–3:30 · F4: a fake bank-detail change

*Back to **Sample runs**, run F4, Acme Packaging.*

**Why this sample:** this is the most common way companies lose money to fraud. Someone pretends to be an existing supplier and asks for payments to go to a new account.

> "This email comes from acmepack**-in**.com. Acme's real domain is acmepack.in. It's urgent, and it wants payments moved to a new account."

Point at **M3**, the lookalike domain, and **M4**, a sender who isn't a known contact. Both are marked RISK.

Open **Messages** on the right and expand each one:

> "The person who asked gets the same receipt everyone gets, so they can't tell they've been caught. Priya Menon, Acme's real contact on file, is told a change was requested. And procurement gets the alert: call Priya on the number we already have, never a number from this request. Payments keep going to the old account."

---

## 3:30–4:40 · F5: fixing a submission through the email link

*Back to **Sample runs**, run F5, Greenleaf Facility Services.*

**Why this sample:** a lot of submissions aren't wrong, just incomplete. This shows the agent asking for exactly what's missing, and only that.

> "Two problems. The GSTIN has a typo, and its check digit doesn't add up. And the PAN card was uploaded where the GST certificate should go."

The decision is **Pending — awaiting vendor**. Click **Submission details**. If an email still says *Queued*, refresh once.

*Switch to the inbox and open "We need 2 things…". Read the two items, then click the link.*

> "The link works once, and the page only asks for the two things that were wrong."

Type the GSTIN **33AAQFG3398B1ZC**, drag in `gst-certificate.pdf`, and click **Send**.

> "This is attempt two. Only the checks that look at the GSTIN or the certificate run again. Everything else is carried over."

*The decision is **Approved**. Show the approval email in the inbox.*

---

## 4:40–5:00 · Dashboard and next steps

*Go back to **Submissions**.*

Point at the numbers at the top, then **Reading cost**, which shows how many values came from PDF text, OCR, AI or a person.

> "Most values come straight from the PDF text for free. AI is only a fallback, and it decides nothing. Next, I'd add live checks against the GST portal and the company registry, a small test payment to verify bank accounts, and a waiting period before changed bank details are used."

---

## If something goes wrong while recording

- **A run looks stuck.** Keep the page open; it moves the work along. Or refresh.
- **An email hasn't arrived.** Refresh the submission page once or twice, and check Spam.
- **You need to start over.** Go to **Sample runs**, then **Reset all data**.
