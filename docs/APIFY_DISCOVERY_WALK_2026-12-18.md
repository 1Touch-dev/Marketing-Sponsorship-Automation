# Apify discovery walk report — #14 / GC-08 (18 Dec 2026)

**Environment:** Live `https://sponsorship.coritiba.com.br`  
**Abhishek ask (#14):** "GC-08: finish the Apify discovery run, or record why it can't run."  
**Background:** On 11 Dec (`docs/JAMES_GAP_CHECK_2026-12-11.md`, GC-08) the **⚡ Apify Discovery** tab was opened and **Run Autonomous Discovery** was not run to the end.  
**Operator:** Yash ran the click in the UI. Agent read the status endpoint and the code.  
**Rules kept:** One click on a company already created for #13. Nothing was saved with **Add to Companies**. No new records.

---

## Verdict

**Real Apify discovery cannot run on live today. The Apify token on the server is rejected by Apify.** The run was completed in the UI. It fell back to AI only and returned **0 competitors**. This is the "why it can't run" answer Abhishek allowed, not a code defect in the discovery itself. The way the page hides the failure is a defect (findings 1–4).

---

## 1. What was checked

### 1a. System status (read-only)

`GET /api/system/status`, logged in:

| Item | Value |
|------|-------|
| `services.apify.status` | **`error`** |
| `services.apify.description` | *Error: User was not found or authentication token is not valid* |
| `APIFY_API_TOKEN` in environment list | `configured: true`, `status: ok` (format check only) |
| `environment.healthy` | `true` |
| `serpapi` | `configured_legacy`, key present |
| `playwright` | `depends_on_install` |

So the token is **present and well-formed, but Apify refuses it** (revoked, wrong account, or account closed). Nobody can fix this from the app. Someone with access to the Apify account has to issue a new token and put it in the server environment.

### 1b. The UI run (company "QA Test Results Walk Dec17", no industry set)

Steps: Company page → **Intelligence** → **⚡ Apify Discovery** → **Run Autonomous Discovery**, wait, no other click.

What the page showed afterwards:

| Element | What it showed |
|---------|----------------|
| Badge above results | **🤖 AI analysis only** (not "⚡ Live Apify + AI") |
| Competitors tab | **Competitors (0)** |
| Market Landscape | "The supplied searches contain no domains, results, industry keywords, or advertising evidence that identify this company or its market… No companies have been classified or scored without supporting evidence." |
| Coritiba FC Angle | Generic text, "if the company is verified as a local consumer-facing business…" |
| Strip | **✓ Saved to database · Last run: 18/12/2026** |
| **Expand Industry** | Greyed out (the company has no industry; this is by design) |
| **Find Companies** | Greyed out (search box empty; by design) |
| Hint line | "Click 'Add to Companies' to save a competitor with status = competitor" with **no button anywhere** (no result cards) |

The AI behaved correctly: with no search evidence it declined to invent competitors.

---

## 2. How the code behaves (why the run looks "finished")

`frontend/lib/intelligence/google-search.ts`, `competitor-engine.ts`, `app/api/intelligence/discover/route.ts`:

1. Discovery builds up to 6 search queries and runs them through the Apify Google search actor, three at a time, each with 2 retries.
2. When Apify rejects the token, each search **catches the error and returns an empty result** (`emptySearchResult`). Nothing is shown to the user.
3. `apify_used` is set to `true` only if at least one result came back, so here it is `false`.
4. The AI step still runs with empty search signals and returns whatever it can (here: nothing concrete).
5. The result is **written to the 7-day cache and to the company record** (`competitor_discovery`, `discovery_method: "claude_only"`), and an audit entry says discovery completed.

The same fallback exists in **Expand Industry** (`industry-expand/route.ts`) and **Find Companies** (`goods-search/route.ts`). All three show the same small badge and no error.

---

## 3. Findings for Abhishek

1. **The failure is silent.** The tab is called "⚡ Apify Discovery" and the spinner says "Running Apify commercial intelligence… Searching web + AI enrichment". With a dead token the user gets a small grey badge and an empty list. No error, no warning, no hint that the token is the problem.
2. **The system status misleads.** `environment.healthy: true` because the token exists and looks right. The real failure appears only on the separate Apify service line. Anyone glancing at the environment block would think Apify is fine.
3. **An empty result is stored as a successful run.** The page says "✓ Saved to database · Last run 18/12/2026" and the cache lasts 7 days. **Re-run Discovery** calls the route without forcing a refresh, so it will return the cached empty copy rather than searching again. This is read from the code (`discover/route.ts`, cache check before the run). It was not re-tested after a fix, because there is no working token to test with. Whoever replaces the token must click **Refresh** (the force button) afterwards.
4. **The "Add to Companies" hint shows with no results.** The hint (`apify-discovery-panel.tsx`, around line 259) is fixed text. The button itself is drawn per result card (lines 262–273), so with 0 competitors there is nothing to click. Hide the hint when the list is empty, or say "No competitors found. Apify returned no search results."
5. **The page jumps to the Overview tab after a run.** When discovery finishes the panel calls `router.refresh()` (lines 114, 132, 156). Both tab levels keep their position only in React state (`company-detail-tabs.tsx` line 30, starts on "overview"; `company-ai-analysis.tsx` line 70, starts on "intelligence"), not in the URL. After the refresh the user lands on Overview and has to click back to Intelligence → Apify Discovery. The cause of the remount was not confirmed in a browser; `app/companies/[id]/loading.tsx` may be involved. Suggested fix: keep the tab in the URL (`?tab=intelligence&sub=discover`), or drop the `router.refresh()` calls because the panel already holds the result in its own state.
6. **The unused fallback key.** `SERPAPI_KEY` is still set on live and the status page lists it as "legacy", but the discovery code never uses it. Search could fall back to it, or the key can be removed.
7. **Industry is not required for discovery.** Only **Expand Industry** needs it. Not a defect, but the page does not say why the button is grey.

---

## 4. What would make this a pass

| Step | Owner | Done when |
|------|-------|-----------|
| New Apify API token issued and set in the server environment | Whoever owns the Apify account (James or Abhishek to decide) | `/api/system/status` shows `apify.status: active` with a username |
| Re-run on a throwaway company with a **Refresh** click | Yash | Badge reads **⚡ Live Apify + AI** and competitor cards appear |
| Do **not** click **Add to Companies** on throwaway results | Yash | No `competitor` company rows created |

Until then the answer is "cannot run: token rejected", recorded here.

---

## 5. Cleanup

- Nothing was created for #14 beyond what #13 already created. The discovery result lives on the QA company record (`full_intelligence.competitor_discovery`) and the audit log, and goes away with the QA company.
- No competitor companies were saved.
- The QA company is deleted in the #13 cleanup pass. See `docs/RESULTS_DEEP_WALK_2026-12-17.md`, section "Cleanup".

---

## Suggested Abhishek row

| ID | status | PR | how verified |
|----|--------|-----|--------------|
| #14 GC-08 Apify discovery | **Done — cannot run, reason recorded** | — | Live run completed on a QA company: badge "AI analysis only", 0 competitors. `/api/system/status` shows Apify **error: "User was not found or authentication token is not valid"**, so the server token is rejected and needs replacing by the Apify account owner. Findings: failure is silent, empty result cached 7 days as a success, "Add to Companies" hint shows with no results, page jumps to Overview after a run. |
