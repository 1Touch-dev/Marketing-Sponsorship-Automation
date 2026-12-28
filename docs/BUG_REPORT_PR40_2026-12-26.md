# Testing report: PR #40, PR #41 and PR #42

- **Tested on:** 25–26 December 2026
- **Report written and last updated:** 26 December 2026
- **Environment:** live site, https://sponsorship.coritiba.com.br
- **Accounts:** admin, approver and viewer
- **Proposals:**
  - Initial testing: Google × Coritiba FC — O Futuro em Verde e Branco (`1625ed55-9457-4c7a-94b2-aa0f30e71f33`), approved, with wording not frozen
  - Proposal A: QA PR40 Dec26 - Proposal A (`21b74772-b0a4-4559-95da-a6a5b2f46973`)
  - Proposal B: QA PR40 Dec26 - Proposal B (`e5dc8960-1916-4e0b-867d-73ace5159b9b`)
- **QA company:** QA Test Results Walk Dec17 (`18058fca-1103-4df6-a6d6-7dbce439df4e`)
- **Related PR:** [PR #40](https://github.com/1Touch-dev/Marketing-Sponsorship-Automation/pull/40)

# PR #40

## Summary

The tester reported on 26 December 2026 that testing of all four fixes was complete. Two bugs remain open. The details below come from the tester's messages and screenshots and from read-only checks of the database and audit log.

| Item | Result |
| --- | --- |
| Fix 1 (GC-11): hide sharing until approved wording is frozen | Partially passed. Public sharing is correctly blocked before freezing, and freeze controls follow user roles. The share area is missing **Internal Preview** (BUG-2). |
| Fix 2 (GC-11): internal staff preview and Copy gate | Partially passed. Public sharing is correctly blocked, and the public not-ready page works as expected. The freeze button is missing on the internal view (BUG-1), and **Internal Preview** is missing from the share area (BUG-2). |
| Fix 3 (GC-03): Dismiss on Hoje by role | Testing completed. The QA failed workflow was dismissed from Hoje. No bugs reported. |
| Fix 4 (GC-12): brief date warnings in Brazil time | Testing completed. All date combinations on the company brief page behaved as expected. No bugs reported. |

## Findings

### Fix 1: sharing gated until wording is frozen

Initial testing on 25 December 2026, as admin, on `/proposals/1625ed55-9457-4c7a-94b2-aa0f30e71f33`:

- The proposal shows **Approved**, and a banner says "Approved wording has not been frozen yet", with a freeze button.
- The toolbar shows **Freeze to Share**.
- The share area does not show **Internal Preview** next to **Freeze to Share**. The original PR #40 plan required both. See BUG-2.
- There is no WhatsApp button, no public link and no Copy button.
- **Export Branded PDF** is disabled.

Further testing on 26 December 2026 on Proposal A. The tester approved Proposal A, cleared its frozen revision (`approved_revision_id`) in Supabase and refreshed the page.

- All three accounts saw the approved, unfrozen state, with **Revoke link** and a disabled **Export Branded PDF**. No WhatsApp button, public link or Copy button appeared in the visible toolbar.
- **Admin:** the toolbar shows **Freeze to Share**.
- **Approver:** the toolbar shows **Freeze to Share**, and both **Proposal Flow** and the amber banner show **Freeze approved wording**.
- **Viewer:** the toolbar shows "Unfrozen — ask an approver to freeze". **Proposal Flow** and the amber banner ask the viewer to contact an approver. No freeze button is shown.
- All three accounts are missing **Internal Preview** from the top toolbar. See BUG-2.
- The audit log records two manual freezes of Proposal A. Proposal A is currently approved and has a frozen revision.

### Fix 2: internal preview and Copy gate

Initial testing on 25 December 2026, as admin, on the main proposal page and on `/proposals/1625ed55-9457-4c7a-94b2-aa0f30e71f33/view`:

- **Landing Page ↗** opens the internal view, marked **Modo Interno**.
- The internal view does not show **Gerar link público** or **Copiar link**, which is correct for an unfrozen proposal.
- The main proposal page shows **Freeze to Share** without **Internal Preview**. See BUG-2.
- The internal view is missing the freeze button. See BUG-1.

Further testing on 26 December 2026 on Proposal A:

- While unfrozen, **Proposal Flow** shows an **Internal view** button to the approver and the viewer.
- While unfrozen, opening the public link in a private window shows the proposal not-ready page.
- In the normal, signed-in browser, the same not-ready page also shows **Open internal view →**. This is expected: the page offers that button to signed-in staff of the same club. Neither version shows the proposal content.
- **Revoke link** is visible while the proposal is unfrozen and has an existing share link. The audit log later records that the share link was revoked, the wording was frozen again and a new share link was created.

### Fix 3: Dismiss on Hoje by role

- Initially, **Today** (Hoje) showed approval and contract rows and no failed workflow. No **Dismiss** button was visible, which is expected because **Dismiss** appears only on **FAILED WORKFLOW** rows from the last 30 days.
- The tester added a QA failed workflow, **QA PR40 Dec26 failed workflow**, in Supabase. **Today** then showed the banner "1 workflow failed. View details →".
- The audit log records that this QA workflow was dismissed from Hoje on 26 December 2026. Its database status is now `completed`, with `dismissed` set to `true`.
- The tester reported completing all PR #40 tests and did not report any bugs for Fix 3. Individual screenshots or results for each role on Hoje were not shared.

### Fix 4: brief date warnings in Brazil time

- On the company brief page for **QA Test Results Walk Dec17**, the tester tried all the date combinations and reported that the results were as expected. The combinations were a past start date with a future end date, a past end date, future start and end dates, and an end date of today in Brazil.
- The tester was also given steps to repeat these checks in the quick brief panel on the **Generate** step of **New Proposal**, and to check the difference between Brazil time and India/UTC time between 05:30 and 08:30 IST.
- The tester reported completing all PR #40 tests and did not report any bugs for Fix 4. Separate results for the quick brief panel and the Brazil-time boundary were not shared.

During PR #42 testing on 26 December 2026, the new draft proposal `e68a389f-6f45-4407-8ed4-ec86d2cf38bd` showed **Internal Preview** in the top toolbar and a disabled **Export Branded PDF**, as expected for a draft.

## BUG-1: Freeze button missing on the internal proposal view

- **Status:** Open
- **Severity:** Medium. Approvers cannot freeze wording from the internal view, but they can still do it from the main proposal page. Unfrozen proposals remain blocked from public sharing.
- **Affects:** Fix 2 (GC-11)

### Steps to reproduce

1. Log in as an admin.
2. Open an approved proposal whose wording has not been frozen, for example `/proposals/1625ed55-9457-4c7a-94b2-aa0f30e71f33`.
3. Confirm that the main page shows **Freeze to Share** and the banner "Approved wording has not been frozen yet".
4. Click **Landing Page ↗** to open `/proposals/<id>/view`.
5. Look at the right side of the dark top bar.

### Expected result

An amber **Congelar texto aprovado** button appears to the left of **Imprimir / PDF**. Users without approval permission should see the text "Texto aprovado ainda não congelado" in the same place.

### Actual result

The top bar shows only **Imprimir / PDF** on the right. Neither the freeze button nor any message about the unfrozen wording appears.

### Root cause

1. `frontend/app/proposals/[id]/view/share-link-display.tsx` renders `FreezeWordingButton` when the proposal needs freezing.
2. `frontend/app/proposals/[id]/freeze-wording-button.tsx` wraps that button in `RoleGate permission="approve_proposal"`.
3. `frontend/components/auth/role-gate.tsx` renders nothing while the role is loading.
4. `frontend/components/shared/app-shell.tsx` provides `UserRoleProvider` only for pages with the normal staff layout. For `/proposals/[id]/view` and `/proposals/[id]/deck`, it returns the page without the provider.
5. Without the provider, `useUserRole()` in `frontend/lib/auth/use-user-role.tsx` uses its default context value, `{ role: null, loading: true }`. The role therefore stays loading, and the button never renders for any user.

The main proposal page is inside the provider, which is why **Freeze to Share** appears there.

### Workaround

Go back to the main proposal page and use **Freeze to Share** or the freeze button in the banner.

### Suggested fix

In `frontend/components/shared/app-shell.tsx`, wrap the staff `/view` and `/deck` pages in `UserRoleProvider` while keeping the sidebar hidden. Leave public pages, including the sponsor link `/proposals/view/<token>`, unchanged.

```tsx
const isStaffFullscreen =
  /^\/proposals\/[^/]+\/(view|deck)$/.test(pathname);

if (isPublicPath(pathname)) return <>{children}</>;
if (isStaffFullscreen) return <UserRoleProvider>{children}</UserRoleProvider>;
```

Also check the fallback text for users without permission: it uses dark amber (`text-amber-800`), which may be hard to read on the dark top bar.

### Retest after the fix

1. As admin, open `/view` on an approved, unfrozen throwaway proposal. **Congelar texto aprovado** should appear next to **Imprimir / PDF**.
2. As a sales rep or viewer, open the same page. The fallback text should appear and be readable.
3. Freeze the throwaway proposal from `/view`. The "Approved wording frozen" message should appear, followed by **Gerar link público** or **Copiar link**.
4. Open a draft proposal's internal view. It should show the disabled **Link público após aprovação** button.
5. Open a public sponsor link in a private window and confirm it still loads without the staff sidebar.

## BUG-2: Internal Preview missing next to Freeze to Share

- **Status:** Open
- **Severity:** Low. Staff can still open the same internal page with **Landing Page ↗**. Unfrozen proposals remain blocked from public sharing.
- **Affects:** Fix 1 and Fix 2 (GC-11)

### Steps to reproduce

1. Log in as an admin.
2. Open an approved proposal whose wording has not been frozen, for example `/proposals/1625ed55-9457-4c7a-94b2-aa0f30e71f33`.
3. Look at the share area in the top toolbar.

### Expected result

The original PR #40 plan says that when a proposal needs freezing, the share area should show the freeze button, an **Internal Preview** link to `/proposals/<id>/view`, and **Revoke link** if a share token exists.

### Actual result

The share area shows **Freeze to Share**, and **Internal Preview** is missing. This was also observed on Proposal A for admin, approver and viewer accounts. The viewer sees "Unfrozen — ask an approver to freeze" without **Internal Preview**.

### Root cause

In `frontend/app/proposals/[id]/proposal-share-button.tsx` (lines 96–116), the component renders either **Freeze to Share** or **Internal Preview**. When `needsFreeze` is true, it renders only **Freeze to Share**. **Internal Preview** appears only for proposals that are not ready for sponsors and do not need freezing, such as drafts.

This is independent of BUG-1. Adding `UserRoleProvider` in `app-shell.tsx` restores the freeze button on the internal view, but it does not add **Internal Preview** to the main proposal page.

### Workaround

Click **Landing Page ↗** in the same toolbar, which opens `/proposals/<id>/view`.

### Suggested fix

In `frontend/app/proposals/[id]/proposal-share-button.tsx`, keep the freeze button conditional and render **Internal Preview** for every proposal that is not ready for sponsors:

```tsx
{needsFreeze && (
  <FreezeWordingButton
    proposalId={proposalId}
    variant="outline"
    label="Freeze to Share"
    fallbackText="Unfrozen — ask an approver to freeze"
  />
)}
<Button
  asChild
  variant="outline"
  size="sm"
  className="gap-1.5"
  title="Public sponsor link unlocks after approval; open the internal view to preview."
>
  <Link href={`/proposals/${proposalId}/view`} target="_blank">
    <Eye className="h-3.5 w-3.5" />
    Internal Preview
  </Link>
</Button>
```

### Retest after the fix

1. As admin, open an approved, unfrozen throwaway proposal. The share area should show both **Freeze to Share** and **Internal Preview**, plus **Revoke link** if a share token exists.
2. Click **Internal Preview**. It should open `/proposals/<id>/view`.
3. As a sales rep or viewer, open the same proposal. **Internal Preview** should appear next to "Unfrozen — ask an approver to freeze".
4. Open a draft proposal. **Internal Preview** should still appear.
5. Open an approved, frozen throwaway proposal. The share area should show the normal public sharing controls.

# PR #41

- **Tested on:** 26 December 2026, with earlier Apify results from previous testing
- **Environment:** live site, https://sponsorship.coritiba.com.br
- **Related PR:** [PR #41](https://github.com/1Touch-dev/Marketing-Sponsorship-Automation/pull/41)

## Summary

| Item | Result |
| --- | --- |
| Fix 1: interest requests on the proposal page and Hoje | Passed |
| Fix 2: visible Apify errors and no caching of empty discovery | Partially completed. Test A (failure case) passed earlier. Test B (successful live run) is pending until Abhishek checks and confirms. |
| Fix 3: email counts and pipeline in reports | Passed |

## Findings

### Fix 1: interest requests on the proposal page and Hoje

The tester inserted a fake interest request directly in Supabase for **QA PR40 Dec26 - Proposal A** (`21b74772-b0a4-4559-95da-a6a5b2f46973`). This direct insert did not send an email. The tester checked the following and reported that everything was as expected:

- **Today** (Hoje) shows the request as **Sponsor interest**, with the proposal title, contact name and company. The phone number, email address and message are not shown there.
- Clicking that item opens `/proposals/21b74772-b0a4-4559-95da-a6a5b2f46973#interest`.
- The proposal page shows **Interest requests** with the full details: name, company, email, phone and message.
- The public proposal link, opened in a private window, does not show these contact details.

This test used a database row. Submitting the public interest form itself was not part of this check.

### Fix 2: Apify discovery

- **Test A, failure case:** Passed in earlier testing. Apify failures are shown to the user, and runs without live results are not saved.
- **Test B, successful live run:** Pending. Previously, this test could not be completed because all AI providers were failing. On 26 December 2026, the tester said that Abhishek is looking into it. Run Test B only after Abhishek checks and confirms.
- **Known separate issue:** After a discovery run, the company page can jump back to **Overview**. Saving the selected tab in the URL was planned as a separate change.

Expected result for Test B: the company page shows **⚡ Live Apify + AI**, competitor results and **✓ Saved to database**, and the saved results remain after reloading.

### Fix 3: email counts and pipeline in reports

The tester compared the live pages with read-only queries in Supabase and reported that all steps were as expected.

- Supabase contained one SES email that had been opened or replied to. The **Emails Sent** count on **Today** matched the database count, which includes opened and replied emails.
- The CRM-only email count matched the database.
- On **Reports**, the **more in pipeline** count matched the number of open proposals, and the **Pipeline — Nearing Contract** list showed the expected results.

## Bugs

No new bugs have been reported for PR #41 so far.

# PR #42

- **Tested on:** 26 December 2026
- **Environment:** live site, https://sponsorship.coritiba.com.br
- **Account:** admin
- **Related PR:** [PR #42](https://github.com/1Touch-dev/Marketing-Sponsorship-Automation/pull/42)

## Summary

| Item | Result |
| --- | --- |
| Fix 1: remove only the proposal link when no public link is available | Passed |
| Fix 2: approve and reject cannot overwrite sending or sent emails | Passed |
| Fix 3: do not present a partial package sum as the total | Passed |

## Findings

### Fix 1: email links for proposals with and without a public link

Two outreach email drafts were generated for **QA PR40 Dec26 - Proposal A**, addressed to `qa-pr42@example.com`. Neither was sent.

- **With a public link:** while Proposal A was approved and frozen, the draft (`38948c2e-b838-468f-9d7f-7581b7b5ba32`) ended with **Ver Proposta Completa** and the public proposal link.
- **Without a public link:** after the tester temporarily cleared Proposal A's frozen revision in Supabase, the draft (`1112334e-3500-4229-9b7e-4aafffd19214`) contained no proposal link, empty link line or leftover placeholder. The greeting, main text and signature remained intact. The saved HTML of this draft also contains no link or placeholder.
- Both drafts showed a warning that approval and sending are blocked because the recipient uses a reserved test domain. This is expected for `example.com`.

The second draft did not contain a heading introducing a list, so that specific case was not observed on screen. It is covered by `frontend/tests/email-template-vars.test.ts`.

### Fix 2: approve and reject protection for sending or sent emails

The tester reused the second email draft (`1112334e-3500-4229-9b7e-4aafffd19214`), temporarily changing its recipient to the Amazon SES simulator address and changing its status in Supabase. The tester reported that all steps were as expected.

- While the email was set to `sending` or `sent`, approval and sending were locked. Approve and reject requests were refused, and the email kept its status.
- After the email was returned to `pending_approval`, a normal approval and rejection worked.
- At the start of this test, the tester accidentally clicked **Approve & log to Pipedrive** while the email was still a normal pending draft. The email was approved and Pipedrive activity **2718** was created. No email was sent. This was the expected behavior for a pending draft, so it is not recorded as a bug.
- The email was restored to `pending_approval` with the recipient `qa-pr42@example.com`.

### Fix 3: partial package totals

The tester generated a new proposal for **QA Test Results Walk Dec17**: **QA Test Results Walk Dec17 × Coritiba Foot Ball Club — Presence at Couto Pereira** (`e68a389f-6f45-4407-8ed4-ec86d2cf38bd`).

- In the wizard, 12 items were selected. The wizard showed **Package total: R$25.000 + items on request**.
- The generated **Investment** section lists Jersey Back / Name Sponsor at R$15.000 per month, Press Backdrop / Flash Zone at R$5.000 per month and Training Kit Sponsor at R$5.000 per month.
- It states: "R$25.000 is the priced-items subtotal only, not the full package price or a campaign-term total."
- The remaining nine items are listed as price on request, and the text says the full package total remains unknown.
- The proposal remains a draft.

## Bugs

No new bugs have been reported for PR #42 so far.

# Test data for cleanup

These records were still present when this report was updated:

| Record | ID |
| --- | --- |
| Proposal A: QA PR40 Dec26 - Proposal A | `21b74772-b0a4-4559-95da-a6a5b2f46973` |
| Proposal B: QA PR40 Dec26 - Proposal B | `e5dc8960-1916-4e0b-867d-73ace5159b9b` |
| Workflow event inserted in Supabase: QA PR40 Dec26 failed workflow | `a45c3cd9-a056-4923-830a-5749cacef100` |
| Interest request inserted in Supabase: QA PR41 Dec26 | `8db44099-f309-4783-9d16-3380ddbdcd5b` |
| Email draft with public link: PR #42 | `38948c2e-b838-468f-9d7f-7581b7b5ba32` |
| Email draft without public link: PR #42 | `1112334e-3500-4229-9b7e-4aafffd19214` |
| Draft proposal with mixed priced and unpriced items: PR #42 | `e68a389f-6f45-4407-8ed4-ec86d2cf38bd` |
| Pipedrive activity created when approving the PR #42 test email | `2718` |

Keep a throwaway proposal if it is needed to retest BUG-1 and BUG-2. Dismissing the workflow event hides it from Hoje and leaves the database row in place. Approving Proposal A and generating the new PR #42 proposal may also have created CRM entries; check those during cleanup.

When this report was updated, Proposal A's frozen revision was still cleared after the PR #42 test. Restore it when finished. The revision recorded before this test was `269ace7d-85fa-4373-8f1b-35a716fdc560`.
