# James gap check — live UI

**Date:** 11 December 2026  
**Site:** https://sponsorship.coritiba.com.br  
**Scope:** Research → proposal/presentation → outreach → results (+ A/B)  
**Rules:** Throwaway data only; SES simulator only; findings only (no code fixes until asked); delete what we create.

**Accounts used:** first pass `admin` as **Approver** (blocked create); continued as `admin` **Admin**.

---

## Throwaway inventory

| Record | ID / detail | Status |
|--------|-------------|--------|
| Company `QA Gap Check Dec11` | `ad800ad0-326d-4f1b-85f0-7480cf8b90d0` | **Deleted** (tombstone kept) |
| Contact | `success+gapcheck@simulator.amazonses.com` | Removed with company |
| Proposal | `1660caef-075d-461c-8ac8-67471e0774a5` | Removed with company |
| Email (SES) | `4b952a05-36b3-48e0-8b13-bcdfbb48e044` → simulator | **Sent** via SES; company_id unlinked on delete |
| Public share | `/proposals/view/APO7p6J9MG8s5RGR1NsHW6jqrFSBQPID` | Worked **after** approve; blank before |

---

## Abhishek summary (sized list)

| ID | Area | What | Size | Recommendation |
|----|------|------|------|----------------|
| GC-01 | Research | Approver cannot `create_company` | S | Document persona; gap check needs Admin/editor |
| GC-02 | Results | Hoje “Emails Marked Sent … **not emailed by the platform**” increments on real SES send | **M** | Fix metric/label: separate CRM-log vs SES delivery |
| GC-03 | Proposal | Pre-existing failed `proposal.generate` 401/400 on Hoje | M–L | Ops: API keys / failed jobs (not throwaway) |
| GC-07 | Research | Enrich Contacts people search needs Apollo Basic | M | Upgrade plan or show gate before click |
| GC-11 | Presentation | Public share blank until approved; opaque English copy; WhatsApp can share broken draft URL | **L** | Clear “not ready” gate; don’t WhatsApp share until approved; render draft or block explicitly |
| GC-15 | Presentation | Export Branded PDF fails (Playwright Chromium missing on server) | **M** | Install Playwright browsers on host / fix PDF worker |
| GC-09 | Proposal | `company_id` query doesn’t pre-select in wizard | S | Honor query param |
| GC-10 | Proposal | Inventory Select all shows `Package total: R$ 0` | S–M | Fix rate-card sum or “TBD” |
| GC-12 | Proposal | Past period dates allowed; AI then says window elapsed | S | Validate/warn dates on generate |
| GC-04 | Research | AI text says “empty website” while URL set | S | Use post-scrape fields consistently |

**Worked end-to-end (Admin):** create company → scrape/AI/competitors/opportunity gap → proposal wizard → generate → submit → approve → draft outreach → **SES send to simulator** → Email/Campaign A/B UIs present. Deck HTML view OK. Staff landing OK after generate.

---

## Findings (detail)

### GC-01 — Approver cannot create companies

| | |
|--|--|
| **Type** | Dead end |
| **Size** | S |
| **What** | Approver: `Role "approver" is not permitted to perform "create_company".` Admin: create succeeded. |
| **Recommendation** | Confirm Approver is review-only. |

### GC-02 — Dashboard “not emailed by the platform” after real SES send

| | |
|--|--|
| **Type** | Looks fine but wrong |
| **Size** | M |
| **What** | After SES send to simulator, Hoje showed **Emails Marked Sent 31 — “logged in the CRM, not emailed by the platform”** and Recent emails listed the same message as **Sent**. Label contradicts SES delivery. |
| **Recommendation** | Split counters / fix copy. |

### GC-03 — Failed `proposal.generate` on dashboard

| | |
|--|--|
| **Type** | Dead end (pre-existing) |
| **Size** | M–L |
| **What** | Multiple 401/400 failures on Hoje. Throwaway generate still succeeded. |
| **Recommendation** | Ops investigate keys/jobs. |

### GC-04 — AI analysis vs website field inconsistency

| | |
|--|--|
| **Type** | Looks fine but inconsistent |
| **Size** | S |
| **What** | After scrape: ✓ Analyzed + Scraped; copy still said “empty website fields” while Products mentioned `example.com`. |

### GC-05 — Find Competitors works (slow)

| | |
|--|--|
| **Type** | Works |
| **What** | ~30–45s → Competitors (5). Do not bulk-add in QA. |

### GC-06 — Opportunity Gap works

| | |
|--|--|
| **Type** | Works |

### GC-07 — Enrich Contacts / Apollo Basic

| | |
|--|--|
| **Type** | Dead end / workaround |
| **Size** | M |
| **What** | *“People search requires Apollo Basic plan or higher.”* Contacts (0) from enrich. Manual contact still works. |

### GC-08 — Apify Discovery second click

| | |
|--|--|
| **Type** | Incomplete on throwaway |
| **Size** | S |
| **What** | Opens **Run Autonomous Discovery**; not fully run on `example.com`. |

### GC-09 — `company_id` not pre-selected

| | |
|--|--|
| **Type** | Manual workaround |
| **Size** | S |

### GC-10 — Package total R$ 0 after Select all

| | |
|--|--|
| **Type** | Misleading |
| **Size** | S–M |

### GC-11 — Public share blank until approved

| | |
|--|--|
| **Type** | Dead end before approve / friction |
| **Size** | L |
| **What** | Draft share URL showed only *“The approved version has not been recorded…”*. After approve, same URL rendered full Premium content. WhatsApp button shared the public URL while still draft. UI also said “Landing page is live and shareable” while under review. |
| **Recommendation** | Gate share/WhatsApp until approved; clearer empty state. |

### GC-12 — Past period dates

| | |
|--|--|
| **Type** | Misleading / weak validation |
| **Size** | S |
| **What** | Allowed Jan–Jun 2026; AI correctly said window elapsed (on 11 Dec 2026). Wizard should warn. |

### GC-13 — Outreach gated on proposal approval

| | |
|--|--|
| **Type** | Expected manual step |
| **What** | Submit → Approve → Generate email → Approve & log Pipedrive → Send SES. Copy correctly says Approve does **not** email. |

### GC-14 — Proposal generate works for Admin

| | |
|--|--|
| **Type** | Works |

### GC-15 — Export Branded PDF broken on server

| | |
|--|--|
| **Type** | Dead end |
| **Size** | M |
| **What** | `/api/proposals/.../export-pdf` JSON error: Playwright Chromium executable missing under `~/.cache/ms-playwright/...`. Deck page (`/deck`) still works as HTML + print. |
| **Recommendation** | `npx playwright install` (or package browsers) on the app host. |

### GC-16 — Email / Campaign A/B surfaces present

| | |
|--|--|
| **Type** | Works (smoke) |
| **What** | `/emails/ab` and `/campaigns/ab` create UIs + existing simulator tests listed. Full new A/B send not re-run this session (prior SIM tests exist). |

---

## Area status

| Area | Status |
|------|--------|
| Research | **Done** |
| Proposal / presentation | **Done** (deck OK; branded PDF broken; share OK after approve) |
| Outreach | **Done** (simulator SES **Sent**) |
| Results | **Done** (GC-02 confirmed on live send) |
| A/B | **Smoke only** (UI present; no new full wave) |

---

## Cleanup

- Company **QA Gap Check Dec11** deleted with tombstone (contacts/campaigns/proposals removed; email unlinked).  
- No further throwaway CRM rows left from this walk.
