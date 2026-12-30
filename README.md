# Payroll Desk

Local React + TypeScript payroll application for the Dharampur Chowk workflow. No hosting is required. The browser UI connects directly to Firebase Firestore for company data and Google Drive for uploaded files.

## Run locally

Requires Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5173. The server only listens on the loopback interface. It runs while the terminal process is open.

```sh
npm test
npm run build
```

## Connect Firebase

1. Create or choose a Firebase project, register a Web app, and create a Firestore database in production mode.
2. Enable Google in Firebase Authentication's sign-in providers. Add `localhost` and `127.0.0.1` to authorized domains for local development if absent.
3. Determine the payroll owner's Firebase Authentication UID. If the account has not signed in before, fill in the web configuration below, leave `VITE_OWNER_UID` empty, and restart the app. Sign in through Settings: the app will display your UID for setup, sign you out, and access no payroll records. You can also copy the UID from Firebase Authentication. Then complete the owner UID and rules setup below.
4. Copy `.env.example` to `.env.local`. Fill in all Firebase web configuration values and `VITE_OWNER_UID`. These are client configuration values; do not add service-account keys or OAuth client secrets.
5. In `firestore.rules`, replace `OWNER_FIREBASE_UID` with that same UID. Publish these rules using the Firebase console's Firestore Rules editor. The template denies every user until its owner placeholder is replaced.
6. Restart the local server. In **Settings**, sign in with the owner's Google account and load the Firestore workspace.

The initial access model is a single owner. There is no manager login or employee self-service yet. The manager's selected performance awards are entered by the payroll owner.

Sign-in uses persistent browser authentication. On refresh, the app waits for Firebase to restore the session and then loads Firestore records automatically. It shows a loading screen until records arrive, or a retry/sign-out screen on a connection error; it does not show demo records as a substitute for a failed cloud load. Explicit sign-out returns to the company sign-in screen. Use the same browser and address (`127.0.0.1` versus `localhost` are separate browser origins).

Firestore data is separated into employees, monthly attendance, monthly adjustments, approved runs, payments, file metadata, import history, settings, and a revision counter under `owners/{uid}`. Saves use a transaction and reject stale revisions from another browser session. Reload Firestore from Settings after a conflict. Approval snapshots, payments, files, and import logs are protected from ordinary edits. The explicit employee deletion workflow removes that employee’s history, including entries in approved payrolls.

Monthly attendance and each import log must remain below 900 KB, with a maximum of 450 changed documents per transaction. The app rejects larger saves with an error; it does not silently truncate records. This layout is intended for the current small team, not an unlimited multi-company payroll service.

## Connect Google Drive

Enable the Google Drive API in the Google Cloud project used by Firebase Authentication. Configure the OAuth consent screen and authorized test users as required for your project. Click **Connect Google Drive** in Settings or Documents and approve `drive.file` access with the payroll owner account. The app reauthenticates the existing owner and makes a read-only Drive request to verify access before enabling uploads. Authorization tokens stay in memory and expire; reconnect after refresh or when requested. Firebase sign-in remains persistent independently of Drive authorization.

Under **Documents**, choose an employee and upload a file up to 5 MB. Files are created in the owner's Drive root and remain private by default. The app stores only a Drive identifier, URL, employee code, filename, and timestamp in Firestore. Firebase Storage is not used. If a Drive upload succeeds but the Firestore save fails, the error includes the uploaded file link so it can be recovered; the app does not claim the reference was saved.

Shared-folder selection, resumable large uploads, and automatic archival of original attendance workbooks are not implemented yet.

Documents are linked using the immutable employee code, not the name or filename. Select an employee on the Documents page, then choose Aadhaar, Bank document, or Signed Offer Letter. Every upload keeps its own Drive file ID and Firestore record, so multiple promotion letters coexist. Signed offer letters require an effective date and may include a role/promotion note; they do not update salary rates automatically. Earlier uploads without a document type remain visible as unclassified. Uploads mark the corresponding Aadhaar/bank/offer-received checklist item complete. New types can be added to `DOCUMENT_TYPES` in `src/documents.ts`. If saving the employee link fails after a successful Drive upload, retry saving the link instead of uploading the file again.

**Delete document:** connect Drive, click Delete document beside the file, review its employee/type/name, then confirm. The app atomically saves a deletion request and recalculates that employee's affected checklist from remaining active files. Deleting the last Aadhaar, bank document, or signed offer letter clears its respective completion flag. Other files and employees remain unchanged. It then moves the file to Google Drive Trash (not permanent deletion) and records completion. Failed Drive cleanup remains visible with a retry button and survives refresh. Original file metadata is retained for audit; deleted files are excluded from the active document list. Restoring a file directly in Drive does not automatically restore its employee link.

Publish the updated `firestore.rules` before using deletion: the new owner-only `fileDeletions` collection records requests and permits only the pending-to-trashed completion update. If the initial Firestore request fails, the Drive file is left untouched.

## Monthly workflow

1. Import the daily `.xlsx` report containing the `Attendance` worksheet. Preview roles and month coverage, then confirm. Rows outside the selected payroll month remain available for their own months.
2. Only `FR_` roles enter payroll. Other source rows remain visible as excluded. Adjust the allowlist in `src/config/payroll.ts` when additional roles are authorized. The separate **Zepto Salary Structure** sheet is never imported.
3. Included employees receive profiles keyed by `employee_code`. Add each employee's daily wage and effective date in **Employees**. The app never guesses missing wages from names or roles.
4. Add dated wages for promotions. Earlier wage entries remain in history, and payroll applies the wage effective on each attendance date. Dated roles and employee attendance-bonus eligibility remain separate from the role inclusion rule.
5. In **Payroll**, add manager-selected performance bonuses, other bonuses, and deductions with a reason. These are month-specific amounts in INR.
6. Review missing wages, pending attendance, and full-month coverage. A month cannot be approved before its end. Confirm coverage only after reviewing missing dates, joining/leaving dates, and source corrections.
7. Approve payroll to save an immutable earnings snapshot. Payment is scheduled for the 8th of the following month.
8. Record completed payments with an amount, date, and reference. Partial payments are supported; duplicate references for the same employee/month and overpayments are rejected. The app does not initiate bank transfers.
9. Export a payroll CSV or open an approved employee payslip and print/save it as PDF.

Payslips show the Safa Enterprises name and supplied logo, including print/PDF styling. Payroll CSV exports include a Firm column and use a `safa-enterprises-payroll-YYYY-MM.csv` filename. The shared firm identity is in `src/config/company.ts`; the supplied logo is bundled locally as an application asset, not uploaded to Firebase Storage.

## Calculation rules

### Salary advances

Use **Advances → Record advance** after paying an employee. Enter the employee, amount, date, and payment reference, then add recovery installments by **salary month**. For example, a ₹4,000 advance paid in October can have ₹2,000 scheduled against November salary and ₹2,000 against December salary. These salaries are paid on December 8 and January 8 respectively; choose the salary month, not the bank-payment month.

The ledger shows issued, recovered, outstanding, and unscheduled amounts. Draft payroll includes the scheduled recovery as a separate deduction, but the outstanding advance balance reduces only when that payroll is approved. The approved payroll stores each advance ID and recovered amount, so reopening or recalculating cannot recover it twice. CSV exports and payslips list advance recoveries separately from other deductions. Do not enter the same recovery again as a manual deduction.

Use **Edit schedule** to move or split unrecovered installments. Issued advance details and approved installments are locked. Unallocated balances remain visible; a past-month installment remains outstanding until its payroll is approved or its installment is rescheduled. If the employee has no eligible payroll or the deduction exceeds earnings, approval is blocked rather than silently losing the recovery. There is no automatic transfer of money or automatic carry-forward to another month.

Advance records are stored in Firestore's `advances` collection under the owner. **Existing Firebase setups must publish the updated `firestore.rules`** to permit advance creation and schedule-only updates. Approved payrolls without advance fields continue to load.

### Earnings and deductions

- Included attendance: report role starts with `FR_`, or is explicitly added to the role inclusion constant.
- Base pay: sum of `muster_payable × effective daily wage`. Present = 1, half-day = 0.5. The source payable field is authoritative.
- Attendance bonus: ₹1,000 at 26 or more full `P` days with payable value 1. Half-days do not count toward this threshold.
- Shift-Incharge, Security, and Housekeeping are attendance-bonus ineligible. Individual wage entries can also disable eligibility.
- Performance and other bonuses are independent of attendance bonus; amounts vary by employee/month.
- Net: base + attendance bonus + performance bonus + other bonus − other deductions − scheduled advance recoveries.
- Monetary amounts are stored in paise. The editor accepts daily wages or a monthly base divided by a chosen number of days (such as 20,000 ÷ 26). Derived daily rates retain their precision until the monthly base earnings are rounded to paise.
- Current `FR_`-only payroll intentionally excludes non-FR security/housekeeping attendance. The previously discussed separate ₹36,000 security arrangement is documented but is not automatically added to FR payroll.

## Verified and outstanding

Current audit (2 November 2026): React/TypeScript local app, owner sign-in, Firestore persistence, Google Drive document folders, monthly attendance imports, dated wages, manual attendance, fixed monthly salaries, bonuses/deductions, advances, payment tracking, branded payslips, employee deletion, expenses and brand salary allocation are implemented. Demo mode has been removed. The owner has confirmed live Firebase persistence, restored sign-in and Drive connection in this chat; this is user-reported evidence, not a new end-to-end cloud test.

Automated tests cover calculation, imports, advances, documents, deletion recovery, authentication session handling, expenses and salary allocation. They include 35 synthetic employee payroll approval and role changes under one code. Successful builds and unit tests do not prove deployed Firestore rules.

Remaining verification/work:

- Verify deployed Firestore authorization rules, concurrent-session behavior and complete cloud workflows; local emulator tests now cover unauthorized access, workspace isolation, payment void immutability, and the employee-deletion gate. Owner confirmed publication; the revision-history rule was inspected in Firebase Console. Live revision writes were not performed.
- Historical salary-workbook import is excluded at the owner’s request (2 November 2026).
- Approved earnings can now be revised with a reason, preserving all earlier versions and payments. Incorrect salary payments can be voided with a reason while preserving the original record.
- Mixed-role attendance-bonus exclusion can now be explicitly reviewed with a reason in Payroll → Adjust. Changed attendance/wages invalidate the review.
- Fixed monthly pay has no automatic partial-month proration. No statutory deductions or automatic bank transfers are assumed.

## Integration references

- [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Google Drive uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Firebase Google authentication](https://firebase.google.com/docs/auth/web/google-signin)

## Delete an employee

Publish the latest firestore.rules before using this feature. Employees → Delete employee shows the affected record counts and requires the exact employee code. Deletion removes their profile, attendance, wage history, adjustments, payroll lines, payments, advances, document metadata, and attendance revision details. Shared monthly records retain other employees.

Uploaded documents move to Google Drive Trash (Google Drive access is required). A persistent deletion job locks workspace changes until all cleanup completes; reconnect Drive and choose Continue deletion after an interruption. Firestore cleanup uses bounded transactions. There is no in-app undo. Previously downloaded exports and original import workbooks are unaffected, and reimporting old attendance can recreate the employee.

The app now requires company sign-in. Sample data is available only in automated test fixtures; the former local demo cache is cleared on startup.

### Drive folders

New uploads automatically create/reuse `employees/{name-employeeCode}/` in Google Drive. App properties identify folders by owner and employee code, so equal names do not merge employees. Folder names refresh on upload or organization after a name change. In Documents, connect Drive and choose **Organize existing documents into folders** to move earlier uploads without changing file IDs or Firestore links. The operation skips removed document links and can be retried after a partial failure. Empty employee folders are retained when employee documents are deleted.

### Fixed monthly and manual payroll

In Employees → Add employee, keep the generated internal SE code when no official code exists. Enable Manual payroll for staff absent from imported reports; this explicitly includes their non-FR roles. Add a dated wage using Fixed monthly — regardless of attendance, enter 10000 for ₹10,000, and choose the first day of the starting month. Save the wage and employee. Active fixed-pay employees appear in payroll without attendance; attendance bonus is disabled, while bonuses, deductions and advance recovery still apply. Fixed-pay changes must start on a month boundary; no automatic partial-month proration is performed.

For manual attendance-based wages, choose Daily wage or Monthly base ÷ days instead. Under Attendance → Manual attendance, select the employee and enter every day of the selected month (P full, HD half, A/WO/L unpaid). Half-days count toward pay but not the 26-day bonus threshold. Missing days block approval for manual attendance employees. Review month coverage and approve payroll as usual after month end. Manual edits to approved months update inputs only until a revision is approved; imported reports cannot overwrite employees explicitly configured for manual payroll.

## Business expenses

The **Expenses** module keeps business purchasing separate from payroll. Open
**Brands & businesses** to add Basickwear, other brands, and the
legal business named on your invoices. Multiple registrations are supported;
an expense belongs to one registration and can be split across brands by exact
amount or percentage. Totals include GST, with the GST amount entered separately.
Money is stored in paise, and brand rounding preserves the overall total.

Create a purchase first or select its invoice when creating it. Details are entered
manually. PDF, JPEG, PNG and WebP invoices up to 5 MB are stored privately in the
connected Google Drive account, in **Business invoices / Brand name**.
Shared expenses use **Business invoices / Shared / Brand A + Brand B** and upload
one copy of the invoice. Folder identity uses stable brand IDs, so a brand rename
reuses its folder on the next upload. Existing files are not automatically moved
when an expense's brand allocations change; new uploads use the current brands. Upload additional invoices
later using **Edit / attach invoice**. Missing invoices and cash purchases with no
invoice expected have different statuses. An upload completed before a failed
Firestore save remains available in the open editor for retry; do not close the
editor before retrying. Invoice files are not deleted by employee cleanup.

GSTR-2B confirmation records **Appeared in GSTR-2B**, plus the period; it does not
assert that credit was included in a filed return. Confirmation requires an attached
invoice, GST amount and registered GSTIN. Equipment can optionally reference an
employee. Expense payment entries record completed payments, with their actual date,
method and reference, and prevent overpayment. They do not initiate bank transfers.

The dashboard filters purchases by purchase date and cash paid by payment date
(including payments for older purchases). Outstanding and GST cards refer to purchases
in the selected purchase date range. Shared amounts follow the selected brand's share.
Use each expense's details to see the full purchase, allocations and payment dates.

Choose **Make recurring** on a purchase to create a monthly or yearly template.
Generated expenses are unpaid, await review and have no carried-over invoice or
GSTR-2B confirmation. Edit **future expenses** to change the next price, allocations,
frequency or date without altering past purchases. Pause skips generation; **Resume
today** restarts today, skipping paused dates. Cancel stops future generation and
preserves existing records. Month-end schedules restore their original day after
short months. Due expenses are generated on workspace sign-in/reload and with
**Check schedule**; this local app does not run a background scheduler while closed.
Up to 150 occurrences are processed per check to stay within transaction limits;
check again for larger backlogs. New schedules can be checked immediately.

### Enable storage and admin access

Publish this repository's updated **firestore.rules** before using Expenses with
Firestore. The new collections are `businessBrands`, `businessRegistrations`,
`businessExpenses` and `businessRecurrences`, under the existing owner workspace.
Existing payroll records do not need migration. Business collections participate in
the existing revision transaction, so concurrent changes require reloading.

By default, only the existing owner has access. To authorize an administrator, add
their Firebase UID to both the allowed UID list in `firestore.rules` and the
comma-separated `VITE_ADMIN_UIDS` setting, publish the rules, then restart the app.
`VITE_OWNER_UID` stays set to the original owner for all users. Admins share the
company workspace, including payroll; employees are not authorized. The server rules,
not the browser configuration alone, enforce access. Google Drive document access
still follows Drive permissions: share relevant folders with an authorized admin
when they need to open another user's uploads. Each uploader connects their own
Drive account. No live cloud rules are published by a local build.

## Code formatting

Prettier keeps TypeScript, React components, CSS, HTML, JSON and Markdown consistent
across the project. Run `npm run format` to format files, or `npm run format:check`
to verify formatting without changing anything. The shared configuration uses two
spaces, single quotes in JavaScript/TypeScript, semicolons and a 100-character
preferred line width.

VS Code recommends the Prettier extension and formats on save when it is installed.
EditorConfig supplies matching indentation and line endings for other editors.
Generated output, dependency lockfiles and environment files are excluded. Firebase
Security Rules are formatted manually because Prettier has no built-in rules parser.

### Brands and legal businesses

In Expenses, open **Brands & businesses**. Brand cards show the shared legal
business name and GSTIN. **Add brand** lets you select an existing legal business
or create one in the same dialog. Several brands can use the same legal business;
there is no need to create a duplicate GSTIN record. Edit business details in the
**Legal businesses** tab; the updated details appear on every linked brand.
Existing brands inherit the sole registration until assigned explicitly. Adding a
second legal business preserves those existing assignments. New expenses use the
selected brand's business; shared expenses using the same business fill it in too.
If selected brands have different businesses, choose the invoice's registration.
Previously saved expenses retain their original registration selection.

The expense dashboard opens on the **current calendar month, All brands**.
Click the period (for example, **December 2026**) to choose any month and year.
Selecting a month immediately applies its full first-to-last-day range. Use **All dates**
to see historical purchases, or choose **Custom range** inside the period picker for specific dates. A notice shows how
many purchases fall outside the chosen dates, with **Show all dates** to reveal them.

### Adding subscriptions

Open **Expenses → Recurring expenses & subscriptions → Add subscription**. Enter
the supplier, amount, brand allocation, monthly or yearly frequency, and next
occurrence date. Saving creates any already-due expenses as unpaid records for
review; future occurrences are created on workspace load or **Check schedule**.
You can also use **Make recurring** on an existing expense. Price changes, pausing,
and cancellation are available on the schedule. This records expenses and payments;
it never charges a card or sends money automatically.

Expense, recurring-schedule and payment-dialog errors appear inside their dialog,
with focus moved to the error. Entered values remain available for correction or
retry after an upload or save failure.

Saving an expense shows progress inside the dialog: checking details, uploading
an attached invoice to Google Drive, then saving the expense. The current step
uses an activity indicator rather than an estimated percentage. Duplicate submits
and closing the dialog are disabled while a save is running. If saving fails, the
form returns with the error and entered details available for retry; a completed
invoice upload is retained in the editor.

### Multiple items on an invoice

New expenses support multiple product or service lines. Enter each item's description,
quantity (up to three decimal places), unit price before GST, and the total GST amount
for that line. The app calculates the line totals and full invoice amount automatically.
Use the final unit price after any discount; enter delivery or other charges as another
line when needed. One PDF, payment ledger and brand allocation apply to the whole
invoice. Existing expenses keep their totals and can gain an item breakdown using
**Add item breakdown**. Invoice details show the saved items. Recurring schedules
also retain their item breakdown.

If an invoice is selected but Drive is disconnected, Save opens a connection prompt
inside the expense dialog. Connect there, then press Save again. Expense fields,
item lines, brand splits and the selected file stay in memory in the mounted form.
Cancelling or failing Google sign-in leaves the draft available for another attempt.
Expired Drive access also offers reconnection in the dialog. This is an in-session
draft; reloading the page or closing the expense dialog still discards unsaved work.

### Deleting an expense

Choose **Delete expense** on an invoice and type **DELETE** to confirm. This removes
its expense record, item breakdown, GST status, allocations and payment history.
Attached files move to Google Drive Trash; connect the Drive account that owns
those files before deleting. Brands, legal businesses, recurring schedules and
other expenses are preserved. Pause a subscription separately to stop future invoices.

Cleanup is checkpointed before touching files. During pending cleanup, other saves
are blocked. If interrupted, reload and use **Continue deletion** on that expense.
Files already confirmed in Trash are skipped on retry. Invoice records are removed
only after all attached files have been confirmed in Trash. Publish the updated
`firestore.rules` to enable deleting business expense records.

### Salaries in brand expenses

In **Employees → Add/Edit employee → Salary brands**, choose the effective payroll
month and assign 100% to a brand, or split across brands with percentages totaling
100%. Keep salary entry and payment recording in Payroll; do not add the salary
again as a business expense. For a fixed ₹10,000 monthly employee, select manual
payroll if absent from attendance imports and add a fixed monthly wage effective
from the first day of the starting month.

The Expenses dashboard includes **Approved salaries**, **Combined cost**, **Total
cash paid**, **Combined outstanding**, and a salary ledger under the selected brand.
Salary costs follow payroll month-end dates; cash payments follow actual payment
dates. Draft payroll is excluded. Salary cost includes net pay plus recovered salary
advances; cash paid includes recorded salary payments, not separately issued advances.
Outstanding reflects remaining approved net pay. GST and invoice follow-up totals
continue to apply to business purchases only.

New payroll approvals snapshot salary brand allocations so later employee changes
do not move approved salaries to different brands. Older approvals without allocation
snapshots use the employee's dated assignment history. Unassigned salaries are shown
in all-brand totals and flagged; they are not attributed to a specific brand. No new
Firestore collections or rule changes are needed for salary brand allocation.

Manual attendance defaults unrecorded dates in an unapproved month to **P**. Existing
saved attendance is preserved. The selected employee's overview updates while editing
and shows P, HD, A, WO, L, total calendar days and payable days (P + 0.5 × HD).
Review defaults before saving; they are not automatically written to Firestore.
Approved attendance stays locked, and missing dates in approved months are shown as
unrecorded rather than assumed present. Fixed monthly wages remain independent of
attendance totals.

Manual attendance uses a Sunday-first calendar. Each day is circular and shows its
number and status; tap a day to select its attendance status. P is green, A is red,
WO is yellow and F (Failed) is grey. Half-days and leave have separate colors and
labels. The employee summary updates immediately; save to persist the changes.
F is unpaid and does not count toward full-present-day bonuses. Excel imports accept
both F and Failed, normalized to F, and require zero payable days for these rows.
Approved payroll and attendance remain locked; fixed monthly wages are unaffected.

### Correct an incorrectly recorded salary payment

Publish the updated firestore.rules before using this workflow. In Payroll → Payment ledger, choose **Void incorrect payment**, review the employee and amount, and enter a reason. The original payment facts remain visible alongside the void timestamp and reason; payroll paid/outstanding values, CSV balances, and brand salary payment summaries exclude the voided amount. Record the correct payment separately if needed. This is a bookkeeping correction, not a bank transfer reversal, and does not change approved earnings or advance recoveries.

### Local Firestore rules tests

Run `npm run test:rules` with Java 21+ and Firebase CLI installed. The command starts Firestore on 127.0.0.1:8085 using demo-payroll-rules, runs seven authorization and transaction tests, and stops the emulator. The first run downloads the emulator. No live database is accessed or rules deployed. This targeted coverage is not a complete security audit.

The emulator suite also executes the production save transaction: simultaneous saves from the same revision allow only one winner, failed writes roll back all changes, and pending deletion blocks normal saves. Approved payroll, import audit records and document links reject ordinary overwrites. The Node-based rules test runner requires Node 24 (for direct TypeScript imports).

Browser verification on 2 November 2026: authenticated live workspace displayed 40 employees, a persisted approved payroll, matching payslip totals and separate deduction/recovery fields. The payment-void confirmation was opened and cancelled without modifying company records. This verifies read/display behavior, not a live correction write or Drive upload. Vitest was upgraded to 5.0.5; all 117 app tests and the production build pass. npm audit no longer reports critical advisories; 14 moderate/high dependency findings remain for focused review.

Dependency follow-up: @grpc/grpc-js is overridden to 1.14.7 because Firebase 12.19 pins an older vulnerable Node transport. The updated transport passed all seven emulator tests, including production transaction conflict and rollback checks; 117 app tests and the build also pass. npm audit now reports nine moderate findings and no high/critical findings. Remaining ExcelJS transitive dependencies need compatibility review before major-version overrides; no forced downgrade was applied.

### Revise approved payroll

Publish the updated firestore.rules first. Correct dated wages, imported/manual attendance, or **Edit revision inputs** in Payroll. These edits do not alter the approved snapshot. Choose **Review revision**, compare old/new net amounts and paid balances, enter a reason, confirm review of the entire month, and choose **Approve revised payroll**. The original and each subsequent approved version remain under Previous approved versions, while all payment records stay unchanged. Payslips show the current version number. If revised pay is below payments already recorded, the difference remains an overpayment/credit; the app does not automatically recover it or deduct it next month. Advance recovery totals use the current approved version only. Employee deletion also removes that employee's entries from prior versions, as requested for full employee deletion.

Payroll versions are stored within the monthly Firestore document; the existing 900 KB pre-save limit applies. A failed or oversized save leaves the approved cloud version unchanged.

To fix an existing wage typo, open Employees → Edit → Wage history → Correct entry. The effective date stays fixed; change the amount, role, calculation or eligibility and enter a reason. Click Apply wage correction, then Save employee. Before/after values are retained in Wage correction history. Existing approved payroll amounts remain unchanged until Payroll → Review revision is approved. For a genuine promotion or future raise, continue using Add dated wage instead.

Owner confirmation, 2 November 2026: the latest Firestore rules including payroll revision history are published. Historical salary import is explicitly skipped. This confirmation does not represent a live revision write by the agent.

The `test:rules` command also exercises production cloud save/load with a 35-employee fictional payroll, advances, payments and two revisions in an isolated emulator project. The integration test skips during ordinary `npm test` runs without the emulator.

### Attendance bonus role settings

Use Settings → Attendance bonus roles to add, edit or remove exact excluded role names. Choose names suggested from employee wage profiles and attendance; the searchable role preview shows eligibility before saving. Matching ignores capitalization and outer spaces only: FR_Security and FR_Security Guard are separate roles. New unlisted roles can qualify subject to employee eligibility and 26 full present days; fixed monthly pay remains excluded. Existing broad rules remain active until the user saves the proposed exact list, which includes known roles matched by the old exclusions. Removing an exclusion does not enable an employee’s individual bonus checkbox. Settings persist in Firestore under settings/attendanceBonus with the exactMatch flag. Changes affect drafts and explicit revisions, never existing approved snapshots, and invalidate promotion reviews.

### Inactive employees and rejoining

Employees → Mark inactive records the last working day, required exit reason and optional notes. The directory defaults to Active; choose Inactive or All employees to find retained records. Edit profile shows employment history. Permanent deletion remains available at the bottom of Edit profile, separately from this workflow.

Attendance after the last working day is retained but excluded from draft pay. Historical months remain calculable and approved runs remain unchanged until explicitly revised. Fixed-monthly employees require a manually entered final month base salary (zero allowed); regular bonuses, deductions and advance recoveries still apply separately. This amount overrides the base salary for the entire leaving month, including if the employee rejoins in that same month. No automatic final settlement or bank transfer occurs.

Reactivate records a rejoining date and reason, preserves earlier exit records, and excludes the employment gap from attendance-based pay. Imports do not reactivate employees. Open payments, advances and documents remain attached to the same code. Future advance installments must be reviewed/rescheduled; approval blocks a scheduled recovery when the employee has no eligible payroll. Older inactive profiles without exit dates remain visible with “Leaving date not recorded”; the app does not invent historical dates. The existing Firestore employee permissions support these fields, so no rules publication is needed.

### Attendance cards and corrections

Attendance now shows one card per employee/report identity with P, A, WO, HD, L, F, A-R and Pending counts, actual summed payable days, and unrecorded dates. Open a card for the monthly calendar; arrows browse earlier/later months. Missing dates remain unrecorded. Both imported and manual employees use this calendar.

Select a date on or before today to add or correct attendance. Review status, payable days and role, enter a reason and Save attendance. Original corrections are retained in import history. Approved payroll snapshots are untouched until explicitly revised. Manual corrections are marked with an asterisk and protected from later report imports. To return a date to report control, enter a reason and choose Allow future imports for this date; its current record stays until a subsequent import replaces it. Employment-date payroll exclusions still apply. Company records are never modified merely by opening a calendar or changing an unsaved editor.

### Monthly attendance salary caps

All existing and new attendance-based monthly salary rates are capped automatically, regardless of role or the legacy cappedMonthly flag. Choose Monthly salary — attendance based, capped in the wage editor. Base pay is monthly amount × payable days ÷ min(configured divisor, calendar days), capped at the monthly amount for a single rate. For ₹13,000 ÷ 26, 26, 27 or 28 payable days pay ₹13,000 base; 25 days pay ₹12,500. Bonuses and deductions apply afterward; attendance counts are never truncated. Fully attended short months also pay the full monthly salary.

For dated monthly wage changes, earnings retain their dated rates. If their combined payable-day/divisor fractions exceed one salary-month, monthly earnings are proportionally scaled to one salary-month rather than granting a separate full cap for each wage entry. Pure daily wages have no monthly amount to cap and keep their daily-rate calculation; configure a monthly amount and divisor for staff who should have a monthly ceiling. Attendance-independent fixed salaries are unchanged. Previously approved payroll remains unchanged until explicitly revised.

### Merge an employee whose code changed

In **Employees → Merge records**, select the previous profile and the current profile. The current profile's code becomes the attendance import identity. Choose which profile supplies the name, bank type and employment status, select attendance reports or manual attendance, and enter a reason. Review the summary and confirm that both profiles belong to the same person before saving.

- Old codes remain linked and searchable. Imported attendance under either code reaches the current profile.
- Wage histories and document checklists are combined. Matching attendance dates count once; conflicting attendance, wages, employment histories, salary adjustments or two approved payroll entries in the same month block the merge for review.
- Previously entered manual attendance stays protected from imports. Existing approved payroll, payment, advance and Drive-file records retain their original codes and IDs. Balances, recovery schedules and document checklists resolve those codes to the merged employee.
- The previous profiles and merge reasons remain as identity/audit records, hidden from the ordinary directory. Employee details show previous codes. Attendance changes have before/after audit entries.
- Saving is one revision-checked Firestore transaction. A stale session or validation error cannot leave a partial merge. Existing Firestore rules support this operation.
- Recheck affected month-end attendance coverage. Approved salaries change only through the explicit payroll revision workflow. There is no automatic undo operation for a merge.
- Existing Drive files keep their folders. The existing document organization action can move linked files into the current employee folder without changing file IDs.

## Role Based Team

**Use Node 24.** The Vite dev server serves the app and the Team API on the same origin. Run `npm ci` and `npm run dev` and sign in with an authorized Google admin. Open **Team → Roles**, create a role, then use **Members → Add member**. Share the displayed account ID, username, and temporary password privately. The temporary password is shown once, expires after 24 hours and must be changed at the next sign-in. Use **Reset password** to issue another one.

### Configure the service

1. Keep the Firebase web settings and owner UID from the existing setup. The server uses `VITE_FIREBASE_PROJECT_ID`, `VITE_OWNER_UID`, and the optional comma-separated `VITE_ADMIN_UIDS`. Keep these admin UIDs aligned with the owner function in `firestore.rules`. Admins sign in with Google. Each server instance serves one parent workspace. By default the workspace owner UID is the account ID. To show a shorter ID on the Team page, set the server variable `TEAM_ACCOUNT_ID` before inviting anyone. Route each company to its own deployment.
2. Provide Firebase Admin application default credentials with access to the configured Firestore project. Use a runtime service identity in production. For development, use authorized local application credentials or set `GOOGLE_APPLICATION_CREDENTIALS` to a path outside the repo. Keep server credentials and Drive secrets out of all VITE_ variables. Place non-public local values in the ignored `.env.local` and restart after changes.
3. Publish the updated Firestore rules for the intended project before rolling out the client. They allow existing Google admins to append their own activity entry in the same transaction as a save. The API owns team logins, roles, sessions, and activity reads. Team logins receive a scoped session and use the API for company records. They have no direct Firestore account. Keep the `teams` collection private.
4. For employee documents and expense invoices, enable Google Drive API and reuse the Google sign-in web client so that previous uploads can remain available under `drive.file`. Add the production origin followed by `/api/team/drive/callback` to **Authorized redirect URIs**. Keep Firebase’s existing URLs. Set `DRIVE_CLIENT_ID`, `DRIVE_REDIRECT_URI`, and the verified payroll owner's Google email in `DRIVE_OWNER_EMAIL` on the server. Provide `DRIVE_CLIENT_SECRET` from Secret Manager. For Cloud Run, set `DRIVE_SECRET_VERSION` to the version of `payroll-team-drive-oauth` at deployment and grant the runtime identity access to just that secret. Keep server credentials out of client builds. The deployment updates existing Drive settings only when supplied.

   The Google payroll owner opens **Team → Connect company Drive** and grants offline access. Refresh Team after consent. Only the owner can connect. The server checks the approved email and pins Google's Drive account identifier on first authorization. A different account cannot replace the connection. Team members use their Payroll Desk sessions and receive uploads or downloads through the API according to their Documents and Expenses role. Read access permits downloads. Write access also permits uploads. Direct owner uploads use the same payroll owner's reauthenticated Google session. Existing records retain their file IDs. Test an existing employee file and an invoice with an authorized role. If an item belongs to another account or Google has not granted the app access, access can fail. Keep payroll folders private.

5. For production, serve the Vite build and forward `/api/team/*` on the same HTTPS origin to `npm run team:server`. The service defaults to `127.0.0.1:8080`; use `TEAM_HOST` and `PORT` for the deployment. Forward Authorization headers and allow JSON requests up to 12 MiB for uploads. Keep request bodies, authorization headers and OAuth query strings out of proxy logs. Apply request rate limits to the login route at the proxy. The service starts cleanup on startup and repeats it daily. For deployments that scale to zero, schedule `npm run team:cleanup` daily with the same server environment. History queries exclude entries older than 12 months even between cleanup runs.
6. Run a trial with isolated employee codes before rollout. Check attendance entries, a denied Payroll request, a company file download, role changes on two devices and activity as an admin. If access must be suspended, block team API traffic and revoke member access from Team before re-enabling the route.

### Deploy Team on Cloud Run and Cloudflare

1. Link a billing account to the payroll Firebase project. The service uses request-based billing, zero minimum instances and a service-level maximum of three. Storage, builds, Firestore and network charges are separate.
2. From the repository root, use Node 24, the Google Cloud CLI and application default credentials authorized for this project. Check `VITE_FIREBASE_PROJECT_ID`, `VITE_OWNER_UID` and any optional `VITE_ADMIN_UIDS` and `TEAM_ACCOUNT_ID` in the ignored `.env.local`. Run `npm ci`, then `npm run team:deploy`. This enables the deployment APIs, creates separate runtime and build identities, builds the Dockerfile and verifies the sign-in challenge. The service runs in Mumbai with Firestore access through its service account. The public HTTPS endpoint checks Firebase and Team credentials in the application. Configure optional Drive secrets on the service separately.
3. Verify the deployed Firestore rules against `firestore.rules` before release. Run `npm run test:rules` against the emulator. Publish the reviewed activity rule to the payroll project so admin saves can append their audit entry.
4. The existing Cloudflare build uses `npm run build` and `npx wrangler deploy`. Deploy the Worker after the origin is ready. Keep the Firebase web build variables in Cloudflare Builds. The Worker uses the fixed Cloud Run URL in `wrangler.json` and forwards the Team requests on the same domain. Re-run `npm run team:deploy` for subsequent API updates.
5. Check the live site with an unauthenticated JSON POST containing `{}` to `/api/team/list`. Expect HTTP 401 and a JSON sign-in message. Sign in as an admin and check Team → Activity for the new view.

### When payroll works but Team says Firestore denied access

Google sign-in authorizes the admin in the browser. The Team service runs separately and uses its own application credentials to read members and write activity. The browser’s Firebase admin UID list does not grant this server access.

1. Check that the Google identity provided to the Team server can use Firestore in the project configured by `VITE_FIREBASE_PROJECT_ID`. The server needs to read and write records and run transactions. A browser sign-out or a different default project in the CLI alone cannot grant that access.
2. For this workspace only, use `GOOGLE_APPLICATION_CREDENTIALS` in `.env.local` to point to the absolute path of a credential file already authorized for this project. Keep it outside the repository. Application default credentials may already be configured for a different workspace on the same computer.
3. Restart the Team server or Vite and open **Team**. Click **Retry**, then check **Activity** for the new Team view. Entries that failed to record during the outage will be missing.

### Test with isolated records

Run `npm test` for the client-side upload and download checks, owner sign-in, permissions and Worker routing. Run `npm run test:rules` too for the Firestore rules and Team HTTP tests. The latter requires the Firebase CLI and Java and stops its local emulator when the tests finish.

```sh
npm test
npm run test:rules
```

The Team tests use synthetic accounts and simulated Google responses. They exercise all three permission levels independently for Documents and Expenses, including opening existing attachments, saving uploads, and downloading them as a different authorized member. They reject unrelated accounts, shared folders and unlinked files. These tests run without production credentials. Google’s actual ownership and sharing settings require a separate live check.

For manual verification, keep the app on one origin and check that a restricted member's browser receives only permitted data. Activity captures app-level opens, edits, transfers, exports and print requests. The app can record the print request even when the user cancels the system print dialog.
