# Results deep walk report — #13 (17–18 Dec 2026)

**Environment:** Live `https://sponsorship.coritiba.com.br`  
**Abhishek ask (#13):** Replies, views, interest form, bounce, analytics/ROI — findings, not a pass/fail checkbox. Record what works, what is unclear, what is a dead end, what is outside the app.  
**Rules (Abhishek):** Real inbox only if I own it (personal Gmail). Never a sponsor, James or club staff. "QA TEST" in company name and subject. Simulator only for the bounce. No fake active contract. No invented ROI numbers. Delete test data afterwards (including Pipedrive / Twenty).  
**Operator:** Yash drove the UI steps (create, send, Gmail open/click/reply). Agent did setup checks and code/data reads.

**Status of this report: test steps complete, cleanup pending.** Every step Abhishek listed has been run (18 Dec 2026). Only cleanup is left.

---

## Summary table

| Area | Result | Notes |
|------|--------|-------|
| Setup (QA company, proposal, approved, share link) | **Works** | Share link shows full content, not "not ready" |
| Send to own Gmail (SES) | **Works** | Draft outreach → approve & log → send; mail arrived in Gmail |
| Open / click tracking | **Works** | Status moved to `opened` after opening with images and clicking a link |
| Reply ingest | **Works** | Inbound row appeared (`Received`), original email moved to `replied` |
| Reply classification | **Works** | AI classified the reply **Interested**, confidence 99% |
| Opt-out detection on reply | **Bug (false positive)** | Quoted unsubscribe footer in the reply suppressed the sender |
| Follow-up send | **Blocked by the bug above** | "Do not contact" error on Send; draft + approve worked |
| Proposal view / Engagement | **Works** | Logged-out view counted with time on page and scroll depth |
| Interest form ("Tenho Interesse") | **Works** | Name, company and email appear under "By visitor"; requires the LGPD tick |
| Bounce (`bounce+qa13@simulator…`) | **Works** | Email turned `bounced`; address added to do-not-contact by SES feedback |
| Analytics (`/reports` vs dashboard) | **Works, 2 display bugs** | Revenue, contracts, win rate agree; email stats drop replied emails; "10 more in pipeline" is capped |
| ROI on share page | **None (expected)** | No match has reach figures, so the section is hidden; no numbers invented |
| Cleanup | *Not done* | See list at the end |

---

## 1. Setup

- QA company with "QA TEST" in the name, proposal created from the company detail page, then approved. Share link opens with the full proposal (executive summary, deliverables, activation plan, investment note, "Tenho Interesse").
- **Brief gate:** generating a proposal first requires a quick buyer brief (objective, point of contact, next action, period). The error "objective is required: what does the buyer want?" is this gate working as designed, not a defect. Worth a line in the user guide.
- **Reach / ROI input:** the `matches` and `match_media_reach` tables are **empty** on live. There is no past match with reach figures to attach, so the share page cannot show ROI. Per Abhishek: record "none", do not type made-up numbers.

**Share link:** `https://sponsorship.coritiba.com.br/proposals/view/5deb749609dd82fe4666014d0edcb93e416b629633686b83`

---

## 2. Send, open, click

- Outreach email id: `4111f33d-c75d-4eae-a2aa-4af2b5746246`
- To: own Gmail. Subject contains "QA Test Results Walk Dec17". Reply-To is the club mailbox `patrocinios@coritiba.com.br`; From is on `mail.sponsorship.coritiba.com.br`.
- "Approve & log to Pipedrive" only marks content OK and logs to Pipedrive; it does not email. **Send email** is the separate step that delivers through SES.
- After opening in Gmail with images on and clicking the proposal link: status **`opened`**.

---

## 3. Replies

**Plumbing checked before the test (agent):**
- Microsoft Graph env set (tenant, client, secret, mailbox `patrocinios@coritiba.com.br`); `MAIL_PROVIDER=ses`.
- `POST /api/mail/sync-replies` returned 200 with no errors; cron runs it every 5 minutes; `mail_sync_state` holds a live delta cursor.
- Before this walk there were **0** inbound rows (`direction=inbound` / `status=received`). Older "replied" rows in the database date from May 2026 and were not proof the current path worked.

**Result of the live test:**
- Gmail reply ("QA - Testing : Lets discuss") was ingested within the sync window.
- Inbound email shows status **Received**, linked to the originating proposal.
- Classification: **Interested**, confidence 99%.
- Original outreach email status: **`replied`**.

**Verdict: works end to end.**

---

## 4. Finding: reply with quoted footer is wrongly treated as an opt-out

**What happened.** The reply body had no stop wording. Gmail quoted our original email below it. Our outbound footer link text reads **"Não quero mais receber estas mensagens"** (`frontend/lib/mail/outreach.ts`, the unsubscribe link). Reply-sync then recorded the sender as suppressed (`asked_to_stop`) with the note `Replied: "Não quero mais receber"`.

**Why.** `detectOptOut` (`frontend/lib/contacts/model.ts`) scans only the text left after `stripQuoted`. `stripQuoted` cuts at an "On … wrote:" line only when that header is **one line and 120 characters or fewer**, or at `>`-prefixed lines. Gmail's plain-text quote header here was long (display name plus two addresses with a `mailto:`) and wrapped onto two lines, and the quoted body had no `>` prefixes. Nothing was cut, so our own footer was read as if the visitor wrote it. The pattern `não quero mais receber` matched.

**Impact.**
- The same reply is classified **Interested (99%)** and **suppressed**. These contradict each other.
- The sender is blocked from every later send. Here it stopped the follow-up (see section 5). With real sponsors, a normal Gmail reply that quotes our email could silently put them on the do-not-contact list.
- Abhishek's warning ("don't write unsubscribe… or your address gets blocked") covers wording the person types. This case is wording **we** put in the quote.

**Suggested fix (for Abhishek to scope; not done in this walk).**
1. Make quote stripping robust: handle a wrapped "wrote:" header, Gmail/Outlook plain-text quote shapes, and a quoted block with no `>` prefixes.
2. Do not run opt-out patterns over text that matches our own footer line, or over anything after the first quote marker.
3. Consider requiring the opt-out phrase to appear near the top of the reply, or letting the classifier veto a suppression when it says "interested".
4. Add a test with a real Gmail plain-text reply that contains our footer.

**Data note.** There is no staff screen to lift a suppression. The API supports it (`POST /api/suppressions` with `decision: "lifted"`, admin only, reason required), so it can be cleared without touching the table directly. Ask Abhishek before lifting it.

---

## 5. Follow-up

- Follow-up email id: `5a6dfa2b-8e07-4ac5-b733-fb4c245b7ca9` (from "Generate follow-up draft" on the sent email).
- Draft generated and **Approve & log to Pipedrive** worked (Pipedrive activity created).
- **Send email** failed with: *Do not contact: asked us to stop contacting them ("Replied: "Não quero mais receber""), recorded by reply-sync on 2026-12-18.*
- **Verdict:** blocked by the false-positive suppression in section 4, not by the follow-up feature itself. The block message is correct for what is stored, which is why it shows up as a dead end for this step.
- "Detect gone-cold proposals" was **not** clicked (Abhishek: it works on real proposals).

---

## 6. Proposal view / Engagement

- Share link opened logged out in a private window, scrolled, kept open about a minute, then closed.
- Engagement card on the staff proposal page, before → after:

| | Before | After |
|--|--------|-------|
| Views | 4 | **5** |
| Avg. time on page | 0.2 min | 0.4 min |
| Avg. scroll depth | 67% | 75% |
| New "By visitor" row | — | Visitante anônimo, 1x, **1 min** |

- The earlier 4 views were short checks of the share link during setup (0 to 0.3 min each). Whether any of them were logged-in staff views was not confirmed.
- **Verdict: works.** Views, time on page and scroll depth are recorded per visit. Visitors show as "Visitante anônimo" until they submit the interest form.

---

## 7. Interest form

- The form at the bottom of the share page (Nome, Empresa, E-mail, Telefone, Mensagem) was filled with own details and sent with **Enviar Interesse**.
- First attempt showed *"Por favor, aceite os termos da LGPD para continuar."* The LGPD consent checkbox above the button must be ticked. This is by design (`lead-interest-form.tsx`), not a defect.
- After ticking it: green **"Mensagem enviada! Nossa equipe de patrocínios entrará em contato em breve."**
- Staff Engagement then showed **QA Tester - yash · QA Test Results Walk Dec17 · vanjaniyash16…** under "By visitor" (views now 7).
- Only the views from the same browser session got the name. The earlier 1-minute view was in a private window that had been closed, so it stays anonymous. Identity is matched by a key stored in the browser.
- **Verdict: works.**
- **Observation for Abhishek:** submitting the form only stores the lead (`proposal_interests`), writes an audit entry, and names the visitor's views (`app/api/proposals/[id]/interest/route.ts`). It does not change the proposal status, notify anyone, or create anything in Pipedrive. A sponsor saying "I'm interested" is visible only if someone opens that proposal's Engagement card.

---

## 8. Bounce

- Second outreach email from the same proposal, to `bounce+qa13@simulator.amazonses.com` only. Email id `ad96d922-0327-41b8-853d-761130c7fbf8`. Approve & log created **Pipedrive activity #2715**.
- After sending, the email shows the red **Bounced** badge and *"Status reason: Permanent bounce reported by Amazon SES"*. Send is disabled.
- `GET /api/suppressions` lists the address: `reason_code: bounce`, `actor: amazon-ses`, `actor_kind: system`, `source: ses_feedback`, since 2026-12-18 09:51 UTC.
- **Verdict: works end to end** (SES → SNS → `/api/ses/events` → email status + do-not-contact list), with no manual step.
- The list has 7 entries in total. Two come from this walk (the bounce address and the Gmail from section 4). `admin@coritiba.com.br` is also on it, from before this walk; worth asking whether that is deliberate.

---

## 9. Analytics and ROI

**Dashboard vs `/reports`** (both read the shared definitions in `lib/metrics`):

| Figure | Dashboard | `/reports` | Agree |
|--------|-----------|------------|-------|
| Revenue | Total Active Revenue R$ 1K | Revenue vs Annual Target R$ 1K / R$ 2000K (0%) | Yes |
| Active contracts | 3 (2 with no value recorded) | "2 of 3 active contracts have no value recorded" | Yes |
| Win rate | 21%, 4 won / 19 decided | 21%, 4 won · 15 rejected · 19 decided | Yes |

- **Active Sponsors on `/reports` shows 4 against 3 contracts.** This is existing data, not a bug: 4 proposals are marked active contract, 3 contract records are active, and only one record links to one of those proposals. The dashboard says so itself ("3 more marked in contract, no record").
- The QA proposal appears under **Pipeline — Nearing Contract** as Approved, which is correct, and in the December bar of **Proposals Created — Last 6 Months** (December = 1). The hand-made draft from the failed first setup attempt (also created 17 Dec) is not counted there; checked during cleanup.
- No fake active contract was created.

**Bug: replied emails drop out of the email stats.** The dashboard showed *Email open rate 0%, 0 opened / 19 sent, 0 clicked* although the QA email was opened. Sent, opened and clicked counts only include emails whose **current** status is `sent` or `opened` (`frontend/lib/metrics/load.ts`, the `sent()` query). Once an email moves to `replied` it is no longer counted as sent, opened or clicked, so the most engaged emails disappear from the rates. Suggested fix: count from `sent_at` / `opened_at` / `clicked_at` (or include `replied`), not from the current status.

**Bug (minor): "N more in pipeline" is capped at 10.** The Active Sponsors tile on `/reports` says "10 more in pipeline" while the dashboard says 59 open proposals. The page loads the pipeline list with `.limit(10)` (`frontend/app/reports/page.tsx`) and prints the list length as the total. Suggested fix: use the pipeline count from `lib/metrics`.

**ROI on the share page: none.** The ROI section ("Alcance real de exposição…") only renders when a match has reach figures (`roi-section.tsx`, `if (!roi.has_data) return null`). `matches` / `match_media_reach` are empty on live, so nothing shows. Recorded as "none"; no numbers were typed in.

---

## 10. Findings for Abhishek

1. **Works end to end:** send, open/click, reply ingest and classification, proposal views with time and scroll, interest form with visitor identity, SES bounce to do-not-contact, dashboard vs reports totals.
2. **Bug:** quoted outbound footer triggers a false opt-out; the sender is suppressed while classified Interested. Blocks follow-up and could block real sponsors (section 4).
3. **Bug:** dashboard email stats exclude emails that moved to `replied`, so open/click rates under-report (section 9).
4. **Bug (minor):** `/reports` "N more in pipeline" is capped at 10 (section 9).
5. **Gap:** an interest-form submission notifies nobody and does not touch the proposal or Pipedrive (section 7).
6. **No reach data on live:** `matches` / `match_media_reach` are empty, so ROI on the share page cannot be exercised without real figures from the club.
7. **Brief gate** and **LGPD tick** are required before proposal generation and interest submission; both are by design, and their messages are clear.
8. **No UI to lift a do-not-contact entry** (API only, admin).
9. **Question:** `admin@coritiba.com.br` is on the do-not-contact list from before this walk.
10. Automation note: Cursor IDE browser MCP failed (`Buffer is not defined`), and computer-use clicks were unreliable, so the UI steps were run by hand.

---

## Cleanup (not done)

Delete when the walk is finished, including anything created in Pipedrive or Twenty.

- Outreach email `4111f33d-c75d-4eae-a2aa-4af2b5746246`, the inbound reply row, follow-up email `5a6dfa2b-8e07-4ac5-b733-fb4c245b7ca9`, and bounce email `ad96d922-0327-41b8-853d-761130c7fbf8`.
- Proposal views and the interest submission (`proposal_interests`) for the QA proposal.
- Pipedrive activities **#2709** (follow-up approval) and **#2715** (bounce email approval), plus any organisation, person or deal created for the QA company. Check Twenty for the same.
- The QA company and its proposal and campaign created in the UI (name contains "QA Test Results Walk Dec17"; confirm the exact record in the app before deleting).
- **Earlier hand-made rows from setup (not made through the UI):** company `0f94acf3-47b1-43d5-8786-d4281ee58ac0` ("QA TEST Results Walk Dec17"), campaign `c90d0704-8006-420c-a6ff-7e92d65b4243`, draft proposal `94f820c8-5943-4165-9cca-d64c9f8c03f0` and its revision `44b059d2-992a-420a-9ec8-14f2325d30c7`. These were inserted directly in the database during a failed first attempt; the staff page for that proposal errors out. Delete them.
- The suppression row for the Gmail address, once Abhishek agrees (it is test data and blocks further tests). The `bounce+qa13@simulator.amazonses.com` row can stay or go; it is a simulator address.
- Dec17 A/B tests from #12 are listed in `docs/AB_FULL_WALK_2026-12-16.md` and can be removed in the same pass.

---

## Suggested Abhishek row

| ID | status | PR | how verified |
|----|--------|-----|--------------|
| #13 Results deep walk | **Done — findings logged (cleanup pending)** | — | Live walk 17–18 Dec with own Gmail and the SES bounce simulator. Works: send, open/click, reply ingest + AI classification, proposal views (time, scroll), interest form with visitor identity, bounce → do-not-contact, dashboard vs reports totals. Bugs: quoted footer causes false opt-out and blocks follow-up; dashboard email stats drop replied emails; "more in pipeline" capped at 10. Gap: interest submissions notify nobody. ROI "none" (no match has reach data). |
