Production overlay: read ../DEPLOYMENT.txt and ../MERGE-REPORT.txt first.
The original organization notes below describe the local split; production storage and operational endpoints are now supplied by production-storage.js and production-routes.js.

# Server flows

`../server.js` remains the entry point for `npm start` and `npm run dev`. It owns configuration, service clients, schemas/models, upload middleware, scheduled-job startup, and the ordered list of route registrations.

`flows/` holds route handlers and helper functions grouped by business flow:

- `quickbooks.js`: property connections, OAuth, payment matching/import, and synchronization.
- `tenants.js`, `tenant-portal.js`, `units.js`, `properties.js`: rental operations.
- `maintenance.js`, `maintenance-schedules.js`, `maintenance-estimates.js`: requests, recurring work, reminders, and estimate synchronization.
- `payments.js`, `invoices.js`, `expenses.js`: money movement and accounting records.
- `applications.js`, `announcements.js`, `documents.js`: applications and property communication.
- `projects.js`, `tasks.js`, `vendors.js`, `clients.js`, `estimates.js`, `quotes.js`, `labor-costs.js`, `quality-control.js`, `catalog.js`: project workflows.
- `auth.js`, `email.js`, `uploads.js`, `shared.js`, `system.js`, `calorie-tracker.js`: supporting services and other existing endpoints.

Each module exports a factory receiving `serverContext`. Creating a flow only defines functions; it does not register routes or read models/configuration. `server.js` invokes each exported route-registration function at the original position relative to middleware and initialization.

The context uses getters/setters so a callback sees the current shared dependency when it runs. This matters for routes registered before a model or helper variable is initialized. It also retains the original root `__dirname` and `require`, so uploads, static files, and relative imports resolve as before. Do not eagerly destructure the context at factory creation.

Helper aliases are initialized before the existing bootstrap statements, matching the original availability of hoisted function declarations. Calls written as `(0, serverContext.helper)(...)` preserve the original standalone-function calling convention.

To edit a flow, change its module. To add an endpoint, export its registration function and call it from `server.js` at the appropriate point before the 404 fallback. Express route order matters; update the route-order fixture deliberately if changing that order is intended.

No endpoint was removed or renamed. Existing `maintenance-qc.js` and `eviction-cases.js` integrations retain their registration and setup locations.

## Matching local collections to QuickBooks receipts

Record cash and money orders locally when collected. After the deposit appears
in QuickBooks, open **Payments > Payment matches** to compare the local collection with
an imported or already-synced receipt for the same tenant and total. The
**Review payment match** action opens a suggestion below the payment row (or
above it when space is limited). Compare the receipts and confirm the match
or keep them separate without leaving the payment list. The Match dialog offers
this action separately from linking an unused
QuickBooks transaction. Suggestions require posting dates within 20 calendar
days in either direction and list the closest first. When both sides specify
an applied rent month, it must agree across the receipt's rent allocations.
A missing month does not bypass the date window. Split receipts are reviewed
as a whole.
**Keep separate** dismisses the unchanged suggestion without asking for a reason or changing either balance. Confirmation
voids only the local posting, keeps its history and the imported allocations,
and refreshes the ledger in one MongoDB transaction. It does not write to
QuickBooks. After confirmation the Payments list and Tenant Balance Sheet
payment history (including its PDF export) show the QuickBooks-linked receipt
and its allocations, not the superseded local posting. The original
collection date, method and note remain available in **Payment matches > Match history**.
Credit dependencies must be resolved first. Match history shows
the decision, manager, date, both ledger IDs and any previously recorded reason.

## Tenant transfers

For a completed move between properties, choose **Transfer tenant** on the active
tenant card. Review the old tenancy's last day, final rent and fees, and possession
return. Select a vacant unit at the destination and enter the new lease terms,
including the first month's charge. Enter zero explicitly if no charge or deposit
is due. A transfer does not move payments, refund a deposit, or settle old debt.

The former and new cards link to each other. On the former card, **View form
before transfer** opens a read-only copy of the lease form, including the original
contract end date. Earlier leases remain in that property's lease history.
The tenant signs in again for the destination tenancy; the old portal session
does not carry over. Transfers use a MongoDB transaction, so the deployment
must support transactions (a replica set or sharded cluster).

## Vendor maintenance dates

`GET /api/vendors/:vendorId/maintenance-schedules` returns `{ schedules: [...] }`
for the vendor's non-completed recurring schedules, including future schedules
without a work item. The vendor's Upcoming view groups these visits by Chicago
calendar date and does not offer work-order actions. Due Now contains actionable
work orders; historical work uses its own scheduled date and rate, not the
schedule's next date. Recurring-only jobs are omitted from New Jobs and In Progress.
On completion, the following visit advances by a calendar interval in
`America/Chicago`, from the due date or the completion day if overdue.
For one-time requests, `GET /api/vendors/:vendorId/assigned-items/:projectId`
includes the linked request's `scheduledFor`, or `null` if unscheduled.

## Manager email notifications

Managers can opt in to individual immediate emails under **My profile > Email notifications**.
All choices are off by default. Emails go to each opted-in manager's account address
for events across the whole portfolio, including the manager's own actions. Recurring
maintenance work is notified when its linked work item is created; payment alerts cover
payments recorded in the app, not QuickBooks imports. Existing vendor and maintenance
reminder emails are separate from these settings.

Delivery uses the existing `SMTP_HOST`, `SMTP_PORT`, `EMAIL_USER` and `EMAIL_PASS`
configuration. Notification failures are logged and do not roll back the underlying
operation; delivery is best-effort and is not retried.
Notification links default to `https://bluerainrealestate.com`; set
`MANAGER_NOTIFICATION_BASE_URL` when deploying the app at another public origin.
Links require a manager sign-in and open the relevant record. Project tasks open
a task preview with a link to the project task; recurring work opens its schedule.

## Website photo galleries

The **Website photos** section in the **Property** tab and unit details show
public website galleries. Select a photo or **View all photos** to browse
with the previous/next buttons or arrow keys; Escape closes the viewer.
Unit cards show up to three lazy-loaded previews and a link to the remaining
photos. Uploaded photos use thumbnails; existing website photos use their
original files.
Portfolio Overview shows the first photo of the property's first mapped listing,
using one authenticated cover request per visible page. Unmapped properties
show a placeholder.
Expand **Manage uploaded photos** to reorder, set the cover, or remove uploads.
The first photo is the cover. Select **Upload** to choose photos and start
uploading immediately, or drag and drop multiple photos. Managers can also
reorder or remove uploads; changes appear on the
website on its next load. Uploads require a manager session and accept JPEG,
PNG, WebP, or GIF images (20 MB and 60 megapixels maximum per image). Photos
are uploaded one at a time. New images are converted to WebP and a thumbnail is
created. Website cards use thumbnails; full images load when viewed. Gallery
metadata is not cached, and generated image URLs are immutable and cacheable.

To link a listing in the interface, select a property, open **Property**, and
choose **Map website listing** under **Website photos**.
Review the suggested address and unit matches, or select a listing and units
manually, then choose **Save mapping**. Existing website photos remain in
place and are displayed read-only; mapping does not copy or import them.
Unmatched units can be linked later;
they must be linked before photos can be uploaded for them. The same mapping
button appears in unit details. A listing already linked to another property
cannot be reassigned here.

For bulk mapping, back up MongoDB and the persistent upload directory and
prepare a reviewed mapping:

1. With the intended `MONGO_URI` configured, run
   `node server/migrate-marketing-galleries.js --suggest > /tmp/marketing-gallery-mapping.json`.
   This only reads MongoDB. It suggests projects with a unique matching street,
   city, and state, also checking ZIP when the project has one. Common street
   abbreviations are normalized. Projects with a second address line and
   ambiguous matches are left blank. Unit numbers are suggested only when
   unique and exact; a single-family home requires exactly one backend unit.
   Warnings for unmatched entries are printed separately from the JSON.
   To start entirely by hand instead, use `--template` in place of `--suggest`.
2. Review every suggestion and fill blank `projectId` and unit IDs manually.
   The `home` entry is the single-family home's unit. Review the two Regina
   listings especially: they may reference the same project but must retain
   their separate listing IDs. IDs can be found using the existing projects
   and property-units APIs. Create any missing backend units before mapping.
   No names or unit ordering are guessed.
3. With the intended `MONGO_URI` configured, run
   `node server/migrate-marketing-galleries.js --check /tmp/marketing-gallery-mapping.json`.
   Review its addresses, project IDs, and backend unit numbers. It validates
   references without writing to MongoDB. To process complete listings while
   others still need manual mapping, use `--check-ready` instead; it reports
   every skipped listing and still rejects invalid IDs.
4. Run `node server/migrate-marketing-galleries.js --apply /tmp/marketing-gallery-mapping.json`
   against that same database. It saves missing mappings without copying
   existing photos or overwriting saved galleries.
   Use `--apply-ready` instead to map only complete listings after
   `--check-ready`. Skipped listings retain their existing website photos.
   Either command can be rerun after an interruption or after completing more
   mappings. Keep the mapping and backups for rollback; restore both MongoDB
   and upload storage together if needed.

The homepage and manager view use the existing hardcoded photos when a
property or unit has no uploaded photos. New uploads replace that fallback
for the relevant gallery; removing the last upload brings the existing photos
back. During an API error the homepage shows the existing photos and an error.
Existing photos load lazily in management without generating copies or
thumbnails, so their original file sizes affect load time. The large homepage
banner is separate from these listing galleries.

Each gallery holds associations to photo URLs. Removing an association does
not delete a shared source file, and it does not remove a copy from another
gallery. Uploaded files are deliberately retained after removal or an
ambiguous database failure; storage should be monitored and any later cleanup
must verify references before deleting files. Existing static images are
never removed by mapping or gallery controls. Legacy records containing
previously imported static photo references are preserved but ignored in
uploaded galleries; existing generated files are not deleted. New website
listings still require listing data and an explicit gallery mapping.

## Website page views

The Portfolio Overview's Website views card shows the all-time count since
tracking was enabled and opens the homepage. Each load or refresh of the public
homepage that successfully reaches the server counts once, including visits by
managers and automated browsers. This is not a unique-visitor count and cannot
include earlier visits. The counter stores only an aggregate number, without
visitor identifiers or cookies. The count is available to authenticated managers;
use the dashboard refresh button to reload it.

## Maintenance invoices

Maintenance responses include an `invoices` array derived from invoice lines
matching both `linkedEstimateId` and `linkedEstimateItemId` on the same line.
Each summary contains `_id`, `invoiceNumber`, `date`, `status`, and `amount`.
The amount sums only the matching lines, not the entire invoice. Multiple
invoices per item are supported; unlinked work returns an empty array.
Recurring history entries match their own `estimateId` and `estimateItemId`,
never the current visit's item. The schedule's `invoices` array includes both
current and completed visits, so completing a visit and clearing its current
item link does not remove its invoice from the response. An invoice
covering multiple visits appears once on the schedule, with the sum of its
matching visit lines. No historical links are guessed.

Property and portfolio maintenance requests show invoice summaries. Recurring
cards and expanded rows show invoices only for the selected completion, updating
when another history date is selected; they do not display the schedule-wide
invoice aggregate. Invoice numbers/statuses remain beside completed dates.
Clicking the invoice number opens the existing
invoice preview using `invoice-creater.html?invoiceId=...`, without requiring
a vendor ID for that preview. Links are resolved on read, so edits, deletion,
and re-categorization are reflected on refresh without a backfill or migration.
`GET /api/invoices/:id` retrieves the exact invoice, including bills whose
reference number is blank or reused.

## Maintenance chat updates

Posting, editing, and deleting chat updates synchronize the affected request's
thread in property and portfolio views without rebuilding the section, changing
filters, or discarding other message drafts. Request deletion removes its own
card/row and updates counts and portfolio pagination in place.

Managers can edit or delete management and tenant messages with
`PATCH` / `DELETE /api/properties/:propertyId/maintenance/:requestId/messages/:updateId`.
These endpoints require a manager bearer token, scope updates to the request and
property, and allow managers to edit/delete manager, tenant, system, and workflow
updates; vendor messages remain read-only. Edits preserve authorship
and creation time and record `editedAt`. Atomic per-message updates preserve
concurrently posted messages and reject changes to an update that changed during
the operation. Hover/focus reveals edit/delete icons; touch devices show them.
If the manager token is missing or expired, an in-place sign-in dialog renews
the session through the existing manager sign-in endpoint, then retries the
edit/delete once. Cancelling leaves the update and draft unchanged. Manager IDs
alone never authorize message changes, and invalid sessions are not bypassed.

Tenant notes can also be edited in place using the pencil beside the delete
icon on property/portfolio tenant cards, the tenant notes drawer, and the
portfolio notes sidebar. `PATCH /api/tenants/:id/notes/:noteId` requires a
manager bearer token and atomically changes only the matching note's text,
preserving its ID, creation time, and other notes. Empty text and invalid IDs
return 400; a missing tenant/note returns 404. Editing renews expired manager
sessions through the same sign-in dialog. Save updates the loaded tenant records
and visible copies of that note without rebuilding cards or clearing new-note
drafts; Cancel leaves the note unchanged.
Tenant card delete controls call the shared deletion handler directly in both
property and portfolio grids, including after cards are re-rendered.

Posting tenant notes (`POST /api/tenants/:id/notes`) requires a manager bearer
token. The server stores `authorRole: 'manager'` and an `authorName` snapshot
from the authenticated manager's profile, ignoring client-supplied authorship.
All tenant note posting surfaces use session renewal when needed. Cards, the
notes drawer, and the portfolio sidebar display the saved author. Older notes
without authorship remain labeled Management, not the current viewer's name;
their original author cannot be reconstructed. Edits preserve authorship.

Maintenance request workflow/status changes through PATCH and full-edit PUT
require a manager session. Their timeline entries store `authorRole: 'manager'`
and the authenticated manager's profile name as `authorName`. `kind: 'workflow'`
identifies generated workflow entries, which managers can also edit or delete.
Changing/removing a timeline entry does not change the request's workflow status.
Other automatic updates remain System; historical entries are not relabeled.
Inline, quick-status, and photo/full-edit saves all support session renewal and
preserve the existing media-upload flow.

## Lease renewals and history

Tenant cards and details show Lease history. Renew lease opens the tenant editor
with the next year's dates prefilled; review the new rent and fees before saving.
Moving the lease start beyond the old lease end automatically archives the old
dates, base rent, recurring fees, unit, lease type, and subsidy contributions.
Overlapping lease dates are rejected. Each previous lease has an actions menu
to edit or delete it; ordinary tenant edits cannot replace the saved history.
These actions recalculate payment balances and may change historical credits or
amounts due. Terminated tenants still require a new tenant/lease record.

For leases overwritten before history was supported, Add previous lease accepts
the original dates and charges (`priorLease` on the tenant PUT endpoint). Enter
the actual old terms; the application does not infer a contract from payments.
Historical rent calculations and monthly ledger schedules include saved leases
using their original charges and existing monthly overrides. Gaps are uncharged.
Renewal/history persistence and payment balance recalculation share a MongoDB
transaction, preserving receipts while correcting false credit balances.

## Tenant termination and overview accounting

`tenant-lifecycle.js` defines lease charge cutoffs and tenant/period payment
allocation. Tenant updates accept a reviewed `termination` containing an
effective date, reason, non-negative final rent, and possession confirmation.
The final rent is saved as that month's expected-rent override; existing late
fees remain separate. No final-month proration, write-off, or deposit refund is
automatic. Subsequent months stop accruing recurring rent and fees.

Termination, payment-balance recalculation, and possession release run in one
MongoDB transaction (a replica set or transaction-capable deployment is required,
as for payment allocations). A unit is released only when possession is
confirmed and it is still assigned to the tenant. Expiration/status edits alone
do not imply vacancy. Terminated lease history stays immutable through ordinary
tenant edits; create a new tenant/lease record for a new lease.

Overview expected rent and outstanding are calculated per tenant and applied
rent month, including historical/final charges through the lease cutoff.
`rentCollected` is capped payment/credit allocation against those charges,
not cash received. Operating `rentalIncome` uses `rentCollected` for the selected
rent months; `otherIncome` uses non-deposit receipts dated in the selected range.
`cashRentCollected` and `totalCashCollected` are separate receipt-date measures;
the latter includes non-deposit income. NOI and management fees use operating
income, not the receipt-date cash totals. `formerTenants` exposes cumulative
former rent balances separately from active/pending delinquency. These totals
overlap when the selected period includes former tenants' final charges; do not
add them together. Deposits remain in their existing separate ledger.

QuickBooks rent payments linked to invoices are assigned to the invoice's due
month, not its creation or payment date. If an invoice has no due date, its
invoice date remains the fallback rent month.
Payment-workspace success and informational statuses dismiss after four
seconds. Errors and in-progress loading statuses stay visible; a newer status
cancels any pending dismissal.
The payment table's informational QuickBooks connection reminder also dismisses
after four seconds, including when no transactions match. Error notices remain.
Property tabs fill the available viewport height. Record lists and payment
tables use the space below their actual headers and filters, reserving room for
pagination and mobile navigation. Sizing updates on tab changes, content
updates, and viewport resizing; short screens retain a usable scroll area.
Card-grid rows keep their intrinsic content height inside these scroll areas,
so utilities, details, and action buttons are not squeezed or clipped.

Overview clients send `from` and exclusive `to` timestamps plus the browser's
IANA `timeZone`. Rent months and month-based expense counts use that calendar,
so a UTC offset cannot include the previous or next month accidentally. Receipt
and expense date filters retain the original absolute timestamp boundaries.
Requests without `timeZone` retain the server-local calendar behavior.

The overview expected-payment table uses compact single-line summaries with
sticky Tenant / Unit, Status, Expected, and Due column headers inside its scroll
container. Due is the outstanding rent balance. Hover reveals the
full tenant, unit, rent month, and applied payment/credit details; the tenant
button exposes the same details to assistive technology and opens the lease
ledger as before.

Existing former leases are not rewritten or assigned invented termination dates.
Missing lease start/end information is flagged for review, not reported as settled.
Tenants with former leases or payment history cannot be deleted.
Former-tenant rent receipts and credit allocations must target a rent month
within the ended lease. The stored receipt date remains the actual payment date.
Voiding a payment keeps its ledger record and reason, excludes it from rent,
cash, deposit, and balance calculations, and recalculates the tenant ledger.
Posting a replacement receipt also excludes voided receipts and their late
fees from the prior-payment totals, so a returned payment cannot create credit.
New rent and deposit receipts and the tenant's recalculated running payment
balances are saved in one MongoDB transaction. Backdated receipts recalculate
later balances in date order. The deposit includes any pet deposit increase.
Non-rent categories retain their selected category and do not pay rent.
Existing incorrectly categorized payments cannot be identified automatically;
review and correct those records explicitly.
Payments linked to QuickBooks are voided locally; their QuickBooks transaction
must be voided separately.

New positive local payments are automatically checked against existing
QuickBooks payments or sales receipts when the property is connected, regardless
of the former payment sync setting. Matching requires the same tenant, receipt
date, amount, and, for invoice allocations, rent period. Only one unlinked
candidate is linked; missing or ambiguous matches remain local for review or
retry. A transaction already linked to another local payment is not reused.
The Payments Match action opens a read-only review of unlinked transactions with
the same tenant and amount. It highlights date and invoice-period differences;
linking an invoice allocation updates the local rent period. The user must select
and confirm a transaction. The server rechecks the reviewed details and rejects
voided, changed, or already-linked payments before linking. The Conflicts Retry
action still runs the automatic check. Neither path creates a QuickBooks payment,
sales receipt, or customer. Existing QuickBooks-to-local imports and expense
synchronization remain separate workflows.

Saving a payment updates the affected tenant's portfolio rent row and cached
selected-month totals in place, without rebuilding the workspace. Search, filters,
page, scroll, row selection, and notes remain undisturbed. A row that becomes paid
stays in place until the next filter/page change or explicit refresh. Summary
cards reload only the affected property's overview, not all portfolio sections
or QuickBooks payments on the legacy view. The paginated view refreshes portfolio
summary values in place; summary failures are reported without retrying the save.
Coming Rent includes receipts posted through now for the selected applied month,
including late receipts. Historical property and portfolio overview periods
remain snapshots through their selected period end.

Voided payments can be reinstated through the payment Actions menu. Reinstatement
restores the pre-void posting status (posted for older voids), retains the void
reason/date, and records a reinstatement timestamp. All rows of a split allocation
are restored together in one transaction, including deposit-paid tracking and
tenant balance recalculation. Duplicate reinstatements and partially voided
allocation groups are rejected. This operation does not modify QuickBooks.
Monthly override updates validate the lease period and non-negative amounts,
preserve omitted fields, and recalculate stored payment balances transactionally.
Changing final-month expected rent also updates the reviewed termination charge.
The Tenant Balance Sheet and tenant lease ledger allow each month's late fee to be edited as a dollar
amount using the same save flow as expected rent. Saving replaces any percentage
or payment-level late fees for that month while preserving expected rent. Schedule
Save buttons appear on hover or keyboard focus and remain visible on touch devices.
After the 3rd of a rent month (browser-local calendar), unpaid or partially paid
months without an existing late fee offer a 12% suggestion based on expected rent
and recurring fees, excluding late fees, rounded to cents. Past months are eligible;
future and fully paid rent months are not. Selecting the suggestion only fills the
late-fee input; Save is required to persist the dollar amount.

### Credit application

Credits are applied explicitly through the shared Allocate payment modal, with
multiple categories and months in one save. Posting a receipt no longer automatically consumes legacy
`carryForward` credits. Partial applications leave the unused amount available.
The payment table displays applied months as `NOV-26`. Generated credit notes
use the source credit's period, for example `(Credit applied from OCT-26)`,
while `creditSourceId` retains the audit link. Older ID-based notes are formatted
for display when their source is loaded, without rewriting historical records.

The source stores `creditConsumed`; a zero-cash adjustment stores `appliedCredit`,
`creditSourceId`, and an idempotency UUID (`creditApplicationKey`). Source
consumption, all adjustments, deposit tracking, and balance recalculation commit
in one MongoDB transaction. Retrying the same UUID returns the original result;
changing an allocation returns a conflict. Invalid or
excessive amounts are rejected rather than silently replaced or capped.
Rent and deposit applications cannot exceed the outstanding balance; any
unused source credit remains available. Validation alerts identify the row,
category and rent month, entered amount, and remaining unpaid balance (including
earlier draft rows), with guidance for fully paid destinations.

Receipt amounts and dates remain unchanged. Transferring an overpayment reduces
its source-category applied value and applies it to the selected destination;
it does not create new cash or update QuickBooks. A source cannot be re-applied
to its existing category and month, and allocation entries cannot become new
credit sources. Used sources and their adjustments cannot be edited, deleted,
voided, or split without a supported reconciliation flow.
Clicking a voided or credit-linked payment row opens a compact anchored
explanation box without an inline lock indicator. Focused locked rows also open
the box with Enter or Space. Its close button, Escape, outside clicks, and
viewport changes dismiss it. Ordinary payments remain editable.

Legacy negative credits retain their previously consumed amount. Legacy
positive payments with ambiguous `appliedCredit` history are rejected for
further credit application and require reconciliation; no historical records
are guessed or bulk-migrated.

## Checks

Run `npm test -- --runInBand`. `__tests__/serverFlows.test.js` covers module initialization, the original 253 endpoint registrations (paths, methods, handler counts, and order), tenant handlers, payment calculations, maintenance normalization, and QuickBooks configuration/encryption. Tests use mocked dependencies and do not start the production server.

The extraction was also checked by comparing parsed code before and after dependency qualification: all 98 helper functions and 253 handlers retained their logic, and other startup statements retained their order. Live database, email, OCR, and QuickBooks integrations still require environment-backed testing.


## Property expense imports

Property Management uses the dedicated `PropertyExpense` model and
`property_expenses` collection. Construction `Expense` records, estimate line
allocations, receipts, and export routes are unchanged. No construction data is
migrated or matched into this ledger.

`POST /api/properties/:propertyId/expenses/sync` requires the existing manager
bearer token and an inclusive `{from: "YYYY-MM-DD", to: "YYYY-MM-DD"}` range.
The property’s existing one-company connection is the sole source. This version
imports QuickBooks `Purchase` transactions (cash/check/card expenses and credits);
`Bill` and `BillPayment` processing is outside this first version. No QuickBooks
records are written. Opening Expenses or changing dates reads saved records via
authenticated `GET /api/properties/:propertyId/expenses?from=YYYY-MM-DD&to=YYYY-MM-DD`
without contacting QuickBooks or adding import history. Only **Sync now** and
**Save mappings and sync** invoke imports; busy-session polling only reads saved
records. There is no scheduled background import. This month is the default in the browser’s
calendar, with last month, quarter, year, and custom dates available.

Source keys include environment, company, entity type, and transaction ID and
have a unique index. A renewable connection lease prevents overlapping imports.
All query pages are fetched before saving. Missing imported IDs are read directly
to distinguish a moved date from deletion; only QuickBooks error 610 archives a
missing record. Failed syncs show saved records as potentially incomplete, retain
the last successful timestamp, and can be retried. The last 20 import attempts
are retained on the connection. Amounts include tax and use QuickBooks exchange
rates to express transaction totals in company home currency; credits are signed.

The mapping catalog accepts an optional inclusive `from` / `to` query on
`GET /api/properties/:propertyId/expenses/mappings`. With dates, it reads all
QuickBooks Purchase pages across all dates, deduplicating transaction usage by
account into `accountActivity`. Historical, zero-net, and currently unimported
transactions count as activity. Only purchases within the selected range enter
the read-only financial impact preview. It never saves purchases or
adds import history. Preview failures are reported rather than presented as
zero activity. Account activity is deduplicated by transaction in the UI.
Mapping PUTs additionally accept `excludedAccountIds`, a unique array of account
IDs disjoint from mapped accounts. These explicit exclusions are stored on the
same company connection and protected by the existing mapping version/lease
check. Legacy unmapped accounts remain unreviewed, and intentional exclusions
are omitted from sync's needs-mapping warnings. No QuickBooks records are written.

The overview’s recorded expense amount reads only the property ledger, using
calendar dates. Its existing broader operating estimate still includes saved
property assumptions and tracked maintenance/utilities; the UI labels that
estimate separately. Construction costs are no longer part of this property
ledger total. No new environment variables are needed. Deploy the server and
static files together; allow Mongoose to create the new collection and indexes.
Live QuickBooks and database validation should be performed in a sandbox company
before production rollout.
