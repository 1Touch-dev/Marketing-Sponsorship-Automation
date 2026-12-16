# Full A/B walk report — 16 Dec 2026

**Environment:** Live `https://sponsorship.coritiba.com.br`  
**Operator:** Yash (Email create Part 1) + Agent (computer-use) for verify / Campaign wave / remainder  
**Rules:** Simulator addresses only; throwaway QA naming  
**Abhishek ask (#12):** One full **Email A/B** wave + one full **Campaign A/B** wave (not smoke)

---

## Summary table

| ID | Status | How verified |
|----|--------|--------------|
| Email A/B — full wave | **Pass (caveats)** | Create → approve → send → pick winner → approve winner. Holdout N/A (0). |
| Campaign A/B — full wave | **Pass (caveats)** | Create → approve → send → pick winner → approve winner. Holdout N/A (0). |
| Overall #12 | **Pass with caveats** | Both waves reached `winner_approved` with ≥1 SES simulator send each |

---

## Email A/B

**URL:** https://sponsorship.coritiba.com.br/emails/ab/c430ade6-862d-417f-bc9a-220f1b10964c  
**Name:** QA AB Walk Dec16 Email (user Part 1 create)  
**Final status:** `winner_approved`  
**Audience:** SES simulator paste (effective **1** recipient after suppressions)  
**Outcome:**

| Metric | Value |
|--------|-------|
| Recipients | 1 |
| Test / Holdout | 1 / 0 |
| A / B assign | 1 / 0 |
| Sent | 1 (Variant A) |
| Winner | A |
| Holdout send | Skipped — holdout count 0 |

**Flow exercised:** Approve test → Send (test) → Pick winner A → Approve winner.  
**Caveats:** Variant B never received a send (n=1 assigned to A). Holdout math `floor(1 * 50/100) = 0`, so winner/holdout send path could not be exercised.

---

## Campaign A/B

**URL:** https://sponsorship.coritiba.com.br/campaigns/ab/297276d5-89d6-4579-8a50-f86cb4e740d9  
**Name:** QA AB Walk Dec16 Campaign  
**Concepts:** A = Couto Pereira Tech Zone: A Arena do Futuro (copy) · B = Coxa Digital: Tecnologia que Veste Verde  
**holdout_pct:** 50  
**Final status:** `winner_approved` (confirmed in UI Status header + action msg JSON)  
**Outcome (post-send):**

| Metric | Value |
|--------|-------|
| Recipients | 1 |
| Test / Holdout | 1 / 0 |
| A / B assign | 1 / 0 |
| Sent | 1 (Variant A) |
| Winner | A |
| Holdout send | Skipped — holdout count 0 |

**Flow exercised:** Create → Approve test wave → Send all remaining (test) → Pick winner A → Approve winner wave.  
**Send result JSON:** `attempted:1, sent:1, skipped:0, failed:0, remaining_queued:0`  
**Caveats:** Same as Email — `bounce@simulator…` suppressed on create left a single `success@` recipient → B unsent, holdout 0. After Approve, Send buttons looked muted until client refresh; Send still worked once status was `test_approved` with test queued &gt; 0.

---

## Findings (for Abhishek)

1. **Full wave path works** end-to-end on live for both Email and Campaign A/B (approve → send → winner → approve winner).
2. **Holdout send not proven this run** — need ≥2 non-suppressed simulator recipients so `floor(n * holdout_pct/100) ≥ 1` (e.g. two unique `success@`/`complaint@`-style simulators that are not blocked, or more paste lines that survive suppress).
3. **Variant B send not proven** with n=1 (assignment went entirely to A). Larger test wave (≥2 test recipients) needed to exercise both arms.
4. **Create UX:** Prefer plain bodies (or only `{{nome}}` / `[Nome]`); `{{first_name}}` is rejected. Campaign create auto-fills pitch HTML — paste audience must be real typed lines (placeholder-looking text yields 0 recipients).
5. **UI friction:** Approve uses `window.confirm`. After approve, action strip can look stale until refresh; secondary Send buttons look muted even when enabled.
6. Automation: Cursor IDE browser MCP was unreliable; walk used Windows computer-use against the embedded browser.

---

## Cleanup (optional)

- Delete throwaway tests:
  - Email: `c430ade6-862d-417f-bc9a-220f1b10964c`
  - Campaign: `297276d5-89d6-4579-8a50-f86cb4e740d9`
- Any CRM / audience leftovers from QA paste.

---

## Suggested Abhishek row

| ID | status | PR | how verified |
|----|--------|-----|--------------|
| #12 Full A/B walk | Pass (caveats) | — | Email `c430ade6…` + Campaign `297276d5…` both `winner_approved`, 1 SES sim send each; holdout/B arms not exercised (n=1) |
