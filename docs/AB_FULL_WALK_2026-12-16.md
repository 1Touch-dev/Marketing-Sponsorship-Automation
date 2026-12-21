# Full A/B walk report — 16 Dec 2026 (+ 17 Dec re-run)

**Environment:** Live `https://sponsorship.coritiba.com.br`  
**Rules:** SES simulator addresses only; throwaway QA naming  
**Abhishek ask (#12):** One full **Email A/B** wave + one full **Campaign A/B** wave (not smoke), with holdout exercised

**Pass bar (Abhishek):** 4 recipients (`success+a1`…`a4@simulator.amazonses.com`), holdout **50%** → test 2 / holdout 2 with **A:1 · B:1** on the test wave; full path approve test → send → pick winner → approve winner → send holdout; final status **`completed`**.

---

## Summary table (17 Dec re-run — authoritative)

| ID | Status | How verified |
|----|--------|--------------|
| Email A/B — full wave | **Pass** | Create → approve test → send test → pick winner → approve winner → send holdout → `completed`. Sent 4. |
| Campaign A/B — full wave | **Pass** | Same dual-approval path → `completed`. Sent 4. |
| Overall #12 | **Pass** | Both waves: n=4, holdout 50%, A and B test arms sent, holdout wave sent |

**Operator (17 Dec):** Agent set up Email create/counts; Yash drove Email send→completed and full Campaign create→completed in UI.

---

## Email A/B (17 Dec)

**URL:** https://sponsorship.coritiba.com.br/emails/ab/09ca4db1-36b8-4008-a089-1d479bd12bbd  
**Name:** QA AB Walk Dec17 Email  
**holdout_pct:** 50 · **percent_a:** 50  
**Audience:** four SES simulators (`success+a1`…`a4@simulator.amazonses.com`)  
**Final status:** `completed`  
**Winner:** A  

| Metric | Value |
|--------|-------|
| Recipients | 4 |
| Test / Holdout | 2 / 2 |
| A / B (create assign) | 1 / 1 |
| Sent (final) | 4 |
| Variant cards (final) | A sent 3 · B sent 1 (holdout stamped to winner A) |
| Holdout send | Yes — progress `attempted:2, sent:2, remaining_queued:0` |

**Flow exercised:** Approve test → Send test batch → Pick winner A → Approve winner → Send holdout batch → `completed`.

---

## Campaign A/B (17 Dec)

**URL:** https://sponsorship.coritiba.com.br/campaigns/ab/facb7c3b-bfed-43fc-accd-7bc20ea3224b  
**Name:** QA AB Walk Dec17 Campaign.  
**Concepts:** A/B = Test Company Twenty × Coritiba FC — sponsorship (same concept pair)  
**holdout_pct:** 50  
**Audience:** same four SES simulators  
**Final status:** `completed`  
**Winner:** A  

| Metric | Value |
|--------|-------|
| Recipients | 4 |
| Test / Holdout | 2 / 2 |
| A / B (create assign) | 1 / 1 |
| Sent (final) | 4 |
| Variant cards (final) | A sent 3 · B sent 1 (holdout stamped to winner A) |
| Holdout send | Yes — progress `attempted:2, sent:2, remaining_queued:0, cap:2` |

**Flow exercised:** Create → Approve test → Send test → Pick winner A → Approve winner → Send holdout → `completed`.

---

## Findings (for Abhishek)

1. **Full wave path works** end-to-end on live for Email and Campaign A/B, including **holdout send** and **both test arms** (A and B each sent once in the test wave).
2. **17 Dec clears the Dec16 caveats** — with n=4 and holdout 50%, `floor(4*50/100)=2` holdout and exact A/B counts leave both arms ≥1 on the test wave.
3. After winner A, header/cards show **A 3 · B 1** because holdout rows are stamped to the winner; that does not undo the create-time **A:1 · B:1 · holdout:2** bar.
4. **Create UX:** Prefer plain bodies (or only `{{nome}}` / `[Nome]`); `{{first_name}}` is rejected. Paste audience must be real typed lines.
5. **UI:** Approve uses `window.confirm`. Secondary Send buttons can look muted when enabled.

---

## Prior run (16 Dec) — Pass with caveats (superseded)

Kept for history only. Both waves reached `winner_approved` but with **n=1** after suppressions → B unsent, holdout 0.

| Wave | ID | Final |
|------|-----|--------|
| Email | `c430ade6-862d-417f-bc9a-220f1b10964c` | `winner_approved`, sent 1, holdout N/A |
| Campaign | `297276d5-89d6-4579-8a50-f86cb4e740d9` | `winner_approved`, sent 1, holdout N/A |

---

## Cleanup (optional)

- Delete throwaway tests:
  - Email Dec17: `09ca4db1-36b8-4008-a089-1d479bd12bbd`
  - Campaign Dec17: `facb7c3b-bfed-43fc-accd-7bc20ea3224b`
  - Email Dec16: `c430ade6-862d-417f-bc9a-220f1b10964c`
  - Campaign Dec16: `297276d5-89d6-4579-8a50-f86cb4e740d9`
- Any CRM / audience leftovers from QA paste.

---

## Suggested Abhishek row

| ID | status | PR | how verified |
|----|--------|-----|--------------|
| #12 Full A/B walk | **Pass** | — | Email `09ca4db1…` + Campaign `facb7c3b…` both `completed`, sent 4 each; holdout 50%, A:1 B:1 on test wave, holdout send exercised (17 Dec re-run) |
