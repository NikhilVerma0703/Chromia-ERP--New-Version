# Chromia ERP — change round of 30 Nov 2026

The running record of this round's changes, in the order they were asked for.
Built on `main` at `62da6da` (the 21 Nov round), on branch `chromia-round-30-11-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Recalibration and Trimming Dashboards: Search by Slab Number in the 8 Current Status KPI drill-downs | Done |
| 2 | Orders: the Dashboard for the Chromia Operator, Delivery Status only for operators, ORDERS (every order) with Search by Design Name | Done |
| 3 | Recalibration: SENT TO on Ready and Received (Trimming, Base Material, Reject), the Rejected Slabs KPI and table, Rejected on Slab Records and the Dashboard | Done |
| 4 | Clear on every editable field (tablet-friendly), saved empty / null; trip dates, a QC Grade, Trimming From → To and an order's photo undone properly | Done |
| 5 | One Current Status everywhere, derived from the slab's latest state — "Nth Recalibration Completed — QC Awaiting", "Dispatched", trimming and rejected stages; no page contradicts another | Done |
| 6 | Faster saves: back to the list in one round trip, the Recalibration board read once, locations remembered; one submission at a time on every form; In-time kept and future trip dates refused | Done |
| 7 | Received from Recalibration cumulative (each slab once, kept after reprinting); Available = Received − reprinted; all 17 KPIs rechecked, Trimming Received cumulative too | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Slab Number Search in Recalibration & Trimming KPI Drill-Down

#### Requirement (as given)

> Add a Slab Number search option inside the slab lists opened by clicking any of the 4 Current Status KPI cards in both the Recalibration and Trimming Dashboards. Apply this to all 8 KPI drill-down views (4 Recalibration + 4 Trimming). Add a clearly visible Search by Slab Number field in each drill-down view. Allow users to enter a complete or partial Slab Number and instantly filter the displayed records. Ensure search works within the selected KPI's results only, without displaying slabs from other categories. Provide a Clear Search option to restore the complete list for that KPI. Keep the existing KPI calculations, drill-down functionality, table columns, and other features unchanged. Example: if the Received from Trimming KPI contains 108 slabs, users should be able to search for a particular Slab Number and quickly find the exact slab they need to print. Expected: all 8 Current Status KPI drill-down views support fast, accurate Slab Number searching without affecting existing functionality.

#### How the drill-downs work (analysed first)

- A KPI card is a link that puts `?view=<card>` in the URL; the page's Records table (Recalibration Records / Trimming Records) then shows exactly that card's rows (`boardRows` / `trimBoardRows`) — a card's number is always its row count.
- **Recalibration Records is paged, 100 rows a page** (CHR-10). A search that only hid rows already in the browser would miss a slab on page 2 — which is exactly the 108-slab case in the requirement. So the search has to narrow the card's rows on the server, before the page is cut.
- Both pages already have **Find a Slab** (five fields, Apply Filters) above the table. It stays as it is; this search is a separate, quicker control inside the opened card.

#### Decisions taken (for the owner to confirm or change)

- **Where:** a "Search by Slab Number" band at the top of the Records card, shown only while one of the four **Current Status** cards is open (Ready / Sent / Received / Available, on each Dashboard). The Overall Status cards and the unfiltered list are unchanged, as asked.
- **Instant:** the list narrows as the number is typed (0.3 s after the last key), or at once on Enter, without reloading the page; the field keeps the cursor. Underneath it is a GET form, so Enter still searches without JavaScript.
- **Full or partial, capitals or not:** a slab number containing what was typed — the same "contains" Find a Slab's Slab Number uses (`730002` finds that slab; `73002` finds 730020–730029; `demo` finds DEMO-20521).
- **That card's rows only:** the search can only remove rows from the card's own list, so a slab of another card is never shown; searching inside Sent for Recalibration for a slab that is in Received shows "No slab in Sent for Recalibration matches “…”." On Recalibration it covers every page of the card, and Previous / Next keep it.
- **Clear Search** empties the field and shows the card's whole list again (disabled when there is nothing to clear). **Choosing another card, or closing the card, starts unsearched.** Applying Find a Slab also starts the card unsearched; Find a Slab's own fields and the card stay as they were when searching.
- **Nothing else moves:** the eight KPIs, their definitions, the card links, the table columns, Find a Slab, Edit / Delete and paging are unchanged. The search is not counted as a Find a Slab field; the count pill reads "· filtered" while a search narrows the list, and the band says "3 of 108 slabs in Received from Recalibration match “…”".
- The search travels in the URL as `slabSearch` (beside `view`), so a searched list can be refreshed or bookmarked; it is ignored unless a Current Status card is chosen.

#### Implemented

- `src/lib/chromia/kpi-slab-search.ts` (new, pure) — `parseSlabSearch`, `matchesSlabSearch`, `searchBySlabNo`, `SLAB_SEARCH_PARAM`.
- `src/lib/chromia/recalibration-board.ts`, `src/lib/chromia/trimming-board.ts` — `slabSearch` in the filters (kept only with a Current card), carried by `buildBoardQuery` / `buildTrimQuery`; `isCurrentView` / `isTrimCurrentView`; `BoardSlab.slabNo`.
- `src/lib/chromia/server/repositories/recalibration-flow-repository.ts` — the card's rows narrowed before paging; `inView` (the card's rows before the search).
- `src/lib/chromia/server/repositories/trimming-repository.ts` — the same for Trimming Records.
- `src/components/chromia/ui/kpi-slab-search.tsx` (new, client) — the band: field, Clear Search, the live count.
- `src/app/chromia/recalibrations/page.tsx`, `src/app/chromia/trimming/page.tsx` — the band in the four Current cards' lists; a card link clears the search; Find a Slab is not remounted by a search.
- `tests/chromia/kpi-slab-search.test.ts` (new) — the rule, the four cards on each board, "only that card's rows" with 108 slabs, KPIs untouched, and the pages' wiring.
- `scripts/workflow/chromia-workflows.ts` — two steps on the test database.

#### Database

None.

#### Verified

- **In the browser (test database, 122 demo slabs entered through the app's own actions, removed afterwards — the database is back to 8 slabs, 2 trips, 0 trimming records, audit 84/84):**
  - Recalibration · Received from Recalibration, 108 slabs over two pages: typing `73002` narrowed the list to 730020–730029 while typing ("10 of 108 … match"), the cursor stayed in the field; `730000` — row 108, on page 2 unsearched — was found alone on page 1, no pager, all eight KPI cards unchanged.
  - Clicking Sent for Recalibration opened it unsearched; `730000` there found nothing ("No slab in Sent for Recalibration matches “730000”."); Clear Search showed its three slabs again and returned the cursor to the field.
  - Ready (`731002` → 1 of 3), Available (`73010` → 730100–730107, 8 of 108); `73` in Received matched all 108 and Next kept the search on page 2.
  - Trimming · Received from Trimming: `0003` + Enter → 740003, 1 of 4, KPIs unchanged; Ready (`741002`), Sent (`42` → both), Available (`740001`); `740003` inside Ready found nothing.
  - An Overall card with a search in the URL shows no band and its full list (Total Slabs Received from Recalibration 110, two pages); still one table on Trimming.
  - Phone width (375 px): the band stacks — field, Clear Search, count. No console errors.
- **Workflow (test database):** a slab graded C → Recalibration is found in Ready by its number in lower case, on page 1 at one row a page, out of the whole card, with the KPIs as they were; a part of its number finds it; Sent finds nothing; an Overall card ignores the search; Clear Search gives the whole card. On Trimming, the slab out on its 2nd trimming is found in Sent for Trimming and not in Ready.
- **Tests:** typecheck clean; Vitest 644 (UTC and IST); node tests 81; workflows 100 steps; attendance 40; audit 84 checks (test and local databases); production build.

#### Main ERP notes

- Port the files above; no schema change, no standalone-only code. The two boards' filter types gain `slabSearch`, so any other caller of `parseBoardFilters` / `parseTrimFilters` in Pacific-ERP keeps working unchanged (it parses to `''`).

---

### Change #2: Orders — updated role-based access and UI

#### Requirement (as given)

> Update the existing Orders section. **1. Dashboard – Chromia Operator access:** make the Dashboard visible to Chromia Operators as well; display both existing KPIs (Pending Orders and Completed Orders); higher-level users retain Search by Customer Name; Chromia Operators get only Search by Design Name, and still see no Customer Name or Order Initiated By. **2. Order Entry Form – operator access:** for Chromia Operators, completely hide the existing Order Entry form fields and sections except Delivery Status; move Printing Completed? as the first field inside the Delivery Status section; show only the Delivery Status section and its 3–4 existing fields to operators; allow operators to fill in and edit these fields; no access to Customer Name, Order Initiated By or other restricted fields. Higher-level users retain the complete form. **3. Recent Orders → ORDERS:** rename the heading to ORDERS; remove the latest-10 restriction and display all orders ever created, for every role; add Search by Design Name for all roles; for Chromia Operators hide only Customer Name and Order Initiated By, all other columns visible. **4. Edit permissions:** operators view all orders and all columns except the two, can click Edit but modify only the Delivery Status fields, cannot modify other details or delete; higher-level roles keep full visibility, editing and Delete; the Fab & Chromia Head (gibin@thepacific.group) keeps complete access, Edit and Delete included. **5.** Enforce every restriction on the frontend and the backend/API; apply the two-field restriction consistently across Orders; preserve existing records, KPI calculations, printing status, delivery workflows and the Excel downloads; no duplicate records; no accidental restriction of higher-level users; test with both an operator and a higher-level account.

#### What was there (19 Nov 2026)

- The operator had **no Dashboard** (not drawn, not read; the Excel answered 403), **could enter new orders** (the owner's answer of 19 Nov) and edit every field except Customer Name and Order Initiated By, which the server kept.
- Recent Orders showed the **latest 10**; Printing Completed? was the last of the Order Details, before the DELIVERY STATUS heading (Actual Delivery Date, Person In-Charge Name, Remarks, Reference Photo).

#### Decisions taken

- **Operators enter no new orders** (the owner's answer, 30 Nov 2026 — this replaces the 19 Nov answer): with only Delivery Status theirs, a new order from them would hold no order details. The Order Entry section is not drawn for them, and the save refuses an operator's request without an order id: "The Chromia Operator login cannot enter a new order. Ask the In-Charge or an admin."
- **Operators get the KPI lists and the Excel** (the owner's answer, 30 Nov 2026): both cards open their lists with the Total of Quantity of Slabs and Download Excel; the operator's table and workbook have every column but Customer Name and Order Initiated By (13 columns), decided on the server from the login.
- **DELIVERY STATUS** is Printing Completed? (moved there, first, **for every role**, so there is one form), Actual Delivery Date, Person In-Charge Name, Remarks, and the Reference Photo under them — the photo was part of Delivery Status in the 17 Nov requirement, so operators keep it.
- **The operator's Edit** opens "Update Delivery Status": the order's design name as the title, then DELIVERY STATUS alone. On the server, only those four fields (and a new photo) are read from an operator's request and only they are written — whatever else the request carries, the order keeps its details and customer. The audit row says `deliveryStatusOnly` and names the order's real customer.
- **Two searches, as asked:** the Dashboard's search is Search Customer Name for higher roles and Search Design Name for operators (each opening its own results card, as before); ORDERS has its own Search by Design Name for every role, narrowing the ORDERS table (any part of the name, any case) with Clear Search. The searches and the open KPI list are kept in the address, so using one keeps the others.
- **No customer data reaches the operator's browser:** every row the operator is shown has Customer Name and Order Initiated By emptied first (`hideCustomer`), so they are not in the page's HTML or data either; the Order Details' suggestion lists are not sent to them.
- **ORDERS** keeps every column and the S.No. counting down (14 orders → 14 … 1); the count beside the heading reads "All 14 orders", or "3 of 14 orders" when searched.
- **Unchanged:** who has full access (`chromiaHasFullOrderAccess` — every Chromia login but the Chromia Operator, so Gibin in his Chromia job has everything), the KPI counts and lists, Printing Status, the delivery rules, the higher roles' form and Excel, Delete and its dialog.

#### Implemented

- `src/lib/chromia/orders.ts` — `ORDER_DELIVERY_FIELDS`, `deliveryStatusOf`, `hideCustomer`, `parseOrderSearch`, `orderExportColumns`; `orderExportMatrix` with `withCustomer`; `RECENT_ORDERS_LIMIT` removed.
- `src/lib/chromia/server/actions/orders.ts` — the operator: no new order; Delivery Status only, read and written.
- `src/lib/chromia/server/repositories/order-repository.ts` — `listOrders({ design })` (every order, optional Design Name search) replaces `listRecentOrders`.
- `src/app/api/chromia/orders-export/route.ts` — every Chromia login; the operator's workbook without the two columns.
- `src/app/chromia/orders/page.tsx` — the Dashboard for every role (search by role), Order Entry for higher roles, ORDERS with Search by Design Name; operator rows emptied of the two fields.
- `src/app/chromia/orders/order-form.tsx` — Printing Completed? first in DELIVERY STATUS; the operator's form is DELIVERY STATUS alone ("Update Delivery Status").
- `src/app/chromia/orders/[id]/page.tsx`, `orders-table.tsx`, `delete-order-button.tsx` — titles and wording.
- `tests/chromia/orders.test.ts` — updated to the new rules; new tests for the Delivery Status set, `hideCustomer`, the operator's Excel and the searches.
- `scripts/workflow/chromia-workflows.ts` — the Orders steps rewritten for the new rules.

#### Database

None. Existing orders are unchanged.

#### Verified

- **Workflow (test database), the real actions as each login:** an admin's order still needs its customer; the Chromia Operator's new order is refused and nothing is saved; the operator's Edit, with a forged customer, initiator, design, quantity, thickness, finishing and requested date in the request, saved only Printing Completed? / Actual Delivery Date / Person In-Charge / Remarks and kept every other value; Printing Completed? No → Yes kept the customer and quantity; `listOrders` returned every order and found one by part of its design name in lower case; the operator's Delete was refused; Gibin changed the customer, initiator and quantity and deleted both orders, each logged. 101 steps, the full audit after each.
- **In the browser, as the Chromia Operator (test database, 12 demo orders entered through the save action, removed afterwards — the database is back to 2 orders, 2 photos and its audit rows):** Dashboard with Search Design Name and both KPIs (5 / 9), no Order Entry; ORDERS listing all 14 orders without the two columns, Edit on each, no Delete; no demo customer name or initiator anywhere in the page source; "design 0" on the Dashboard → 9 orders; Pending Orders → 9 rows, Total 68; its Excel (HTTP 200) — 13 columns, 9 rows, Total 68, no customer data; Edit → "Update Delivery Status" with exactly Printing Completed?, Actual Delivery Date, Person In-Charge Name, Remarks and the photo; saved Yes / 30 Nov / Ravi / "Loaded on truck" — in the database every order detail and the customer were unchanged, and the audit row says `deliveryStatusOnly`.
- **In the browser, as Gibin (Fab & Chromia Head, Chromia job):** Search Customer Name ("alpha" → 6), Completed Orders 6 (the operator's delivery counted), the full Order Entry with Printing Completed? first in DELIVERY STATUS, ORDERS with Customer Name and Order Initiated By and Delete on all 14 rows; Search by Design Name "design 1" → Designs 10–12, "3 of 14 orders", Clear Search; his Excel has all 15 columns; his Edit is the full form; Delete through the dialog removed the order (13 orders, Pending 8 → 7). No console errors.
- **Tests:** typecheck clean; Vitest 650 (UTC and IST); node tests 81; workflows 101 steps; attendance 40; audit 84 checks (test and local databases); production build.

#### Main ERP notes

- Port the files above; no schema change, no standalone-only code. After the port, sign in as chromia@ (Dashboard with Search Design Name, no Order Entry, Edit → Delivery Status only, no customer anywhere, the 13-column Excel) and as gibin@ in his Chromia job (everything, Delete included).

---

### Change #3: Recalibration — SENT TO Options & Rejected Slabs Management

#### Requirement (as given)

> **1.** Ready for Recalibration → Click to View Slabs: a SENT TO column after Current Status, before Action — a dropdown (Trimming (Without Printing), Dispatched As Base Material) and a calendar date, like the Stockyard's Stock Outcome. Trimming moves the slab from Recalibration to Trimming (Recalibration −1, Trimming +1, Current Status and Trimming Records updated); Dispatched As Base Material removes the slab from the Chromia records and the Recalibration counts, without raising the Dispatched count. **2.** Received from Recalibration → Click to View Slabs: the same column with Trimming (Without Printing) and Reject; Reject opens one more small dropdown — Crack Slab, Bend Slab, Others — saves the reason and moves the slab into Rejected Slabs. **3.** A fifth Current Status KPI, Rejected Slabs, after Available Slabs after Recalibration; the five cards resized to fit one row; Click to View Slabs opens a rejected-slabs table in the page (no new sidebar item), with Search by Slab Number and the columns Production Date, Batch No., Slab No., Base Material / Slab Name, File Name / Planned Design, Thickness (cm), Grade, Slab Outcome, Reason for Recalibration, Slab Remarks, Current Status (always Rejected Slab), Reason for Rejection, Action (Edit, Delete). The Slab No. opens the full Slab Entry page with the details filled in, so a rejected slab can be reprinted with new details or go straight to a new QC Report, keeping its history. Duplicate Slab Detection on Slab Entry also warns "This slab is already present in the REJECTED SLABS." **4.** Slab Records shows Rejected Slab as Current Status; Recalibration −1 / Rejected +1 on a rejection; Rejected added to the main Dashboard's colour legend right after Trimming, in its own colour; every KPI, report, record and count follows the move. **5.** Real database records for SENT TO, the date, the reason and the status; no duplicates or double counting; full history including earlier attempts; Edit / Delete by the existing role rules; existing Recalibration and Trimming workflows unchanged.

#### How Recalibration works (analysed first)

- A slab's recalibration journey is its trips (`chromia_recalibration_cycle`, one row per attempt, 1st–5th): created waiting when QC gives Grade C → Recalibration (**Ready**), sent (**Sent**), received (**Received**, and its receipt counted in **Available**), then reprinted (restart). The Current Status cards are computed from the slab and its trips (`currentPositionOf`, `availableTrip`); the Overall cards count trip events.
- The Dashboard's colour bar and the Reports charts count each physical slab once by its *place* (`placeOf`): Recalibration, Trimming, Stock … The Trimming section is a slab GRADED with outcome TRIMMING plus its Trimming record — what a Grade C → Trimming QC produces.
- So SENT TO has to **close the trip it leaves on** (the slab stops being Ready / Received / Available) while **keeping the trip** (the Overall counts and the history stay right), and put the slab in its new place.

#### Decisions taken (for the owner to confirm or change)

- **Stored on the trip it closes:** `sent_to`, `sent_to_date` and `rejection_reason` on the recalibration trip (migration 0013). Every earlier attempt, and this one, stays in the slab's history; the slab's recalibration page reads "Sent to Trimming (Without Printing) after the 1st attempt" / "Rejected after the 1st attempt".
- **Trimming (Without Printing):** the slab becomes GRADED, Grade C, outcome TRIMMING, and its Trimming record is opened exactly as a Grade C → Trimming QC opens it — it is in Ready for Trimming and the Trimming Records, without reprinting.
- **Dispatched As Base Material (Ready only):** the slab — and any earlier entry of the same physical slab (14567 / 14567-A) — leaves every Chromia list and count, Total Produced included; the record is kept marked deleted, with the move in its history and an audit entry. It is not a Chromia dispatch, so Dispatched does not move. Its batch's slab count goes down by one.
- **Reject (Received only):** the slab becomes GRADED, Grade C, outcome **REJECTED** (a new outcome, never offered as a QC Outcome) with its reason. It counts in Rejected Slabs, the Dashboard's new Rejected place and Slab Records' "Rejected Slab" — and no longer in Recalibration or Available.
- **The date:** a calendar defaulting to today (plant time), never after today, and never before the slab reached the list (the day QC sent it to recalibration for Ready, the day it came back for Received). The server checks it again.
- **Who:** every Chromia login can use SENT TO, as with the Stockyard's Stock Outcome. The slab's position is re-read on save, so a slab moved on another tablet a moment earlier is refused ("not in Ready … any more. Reload the page") instead of moved twice.
- **Rejected Slabs card:** fifth in Current Status; with five cards the row uses five columns and slightly smaller padding, label and number. It opens its own 13-column table inside Recalibration Records (no new sidebar item), with the Slab Number search of change #1 and paging.
- **Reprinting a rejected slab:** the Slab No. and Edit open Slab Entry with the details filled in (back link to Rejected Slabs). Saving the details alone keeps it a Rejected Slab; saving a **new QC Report** (the QC section starts empty) starts its next pass on the details just saved — the production date as typed, so it may be a new one — and grades it. The rejection stays on its trip (marked reprinted), so it leaves Rejected Slabs but not its history. Its old recalibration page redirects to this Slab Entry page.
- **Delete** on the Rejected table follows the slab tables' existing rule (`chromiaCanDeleteSlab` — hidden for the Chromia Operator).
- **Duplicate Slab Detection** names a third section: a number in Rejected Slabs warns "This slab is already present in the REJECTED SLABS." (database records, any operator, same physical slab included).
- **Colour:** rust brown `#7c2d12` for Rejected — distinct from the waste red, the amber and the trimming pink.

#### Implemented

- `prisma/schema.prisma`, `prisma/migrations/0013_recalibration_sent_to/` — `REJECTED` outcome; `chromia_recalibration_sent_to` and `chromia_rejection_reason` enums; three nullable trip columns.
- `src/lib/chromia/recalibration-sent-to.ts` (new, pure) — choices per list, labels, reasons, the date rule.
- `src/lib/chromia/validation/recalibration-sent-to.ts`, `server/actions/recalibration-sent-to.ts`, `server/services/recalibration-sent-to-service.ts` (new) — the save, in one transaction.
- `src/app/chromia/recalibrations/sent-to-form.tsx`, `rejected-table.tsx` (new); `page.tsx` — the SENT TO column on Ready / Received, the fifth card, the Rejected table; `[slabId]/page.tsx` — trip wording, redirect for a rejected slab.
- `src/lib/chromia/recalibration-flow.ts`, `recalibration-board.ts` — the REJECTED stage and card; a trip closed by SENT TO is not Ready / Received / Available.
- `src/lib/chromia/server/services/recalibration-flow-service.ts` — closed trips are never sent / received again; a rejected slab's reprint from Slab Entry (`restartForQcCorrection`); a slab sent to Trimming from Ready and condemned again reopens its waiting trip.
- `src/app/chromia/operator/page.tsx` — a rejected slab's Slab Entry: details prefilled, an empty QC Report.
- `production-places.ts`, `current-status.ts`, `slab-status-label.ts`, `slab-section.ts`, `process-stages.ts`, `ui/index.tsx`, `ui/status.tsx`, `globals.css`, `tailwind.config.ts` — the Rejected place, label, colour and duplicate-detection section.
- Every query that reads trips for a status selects `sentTo` (slab, slab-section, export, recalibration, stockyard, dispatched-alter repositories / services).
- `src/lib/chromia/server/audit/consistency.ts` — Rejected Slabs = the Dashboard's Rejected place; a rejected slab is Grade C with a dated, reasoned rejection on its latest trip; only Reject has a reason; no closed trip is out; no base-material slab left in the records.
- `tests/chromia/recalibration-sent-to.test.ts` (new); `production-dashboard`, `recalibration-board`, `reports-charts` tests updated for the eighth place.
- `scripts/workflow/chromia-workflows.ts` — the SENT TO steps on the test database.

#### Database

Migration `0013_recalibration_sent_to` — additive: one enum value, two enums, three nullable columns; no row changed. Applied to the local and test databases (backup `db-backups/chromia_erp-before-0013-2026-12-01.dump`).

#### Verified

- **In the browser (test database, 6 demo slabs entered through the app's own actions — 3 Ready, 3 Received — removed afterwards; the database is back to 8 slabs, 0 trimming records, audit 91/91):**
  - Ready offered exactly Trimming (Without Printing) / Dispatched As Base Material with today's date; Received, Trimming / Reject. Reject brought up the Reason dropdown (Crack Slab, Bend Slab, Others).
  - 751003 Ready → Trimming; 751002 Ready → Base Material; 752002 Received → Reject · Bend Slab; 752003 Received → Trimming. Each row left its list on save (Ready 3 → 1, Received 3 → 1).
  - Dashboard: Total Produced 14 → 13, Dispatched 3 (unchanged), Recalibration 6 → 2, Trimming 0 → 2, **Rejected 0 → 1** — in the legend right after Trimming, rust brown.
  - Recalibration: five Current cards in one row — Ready 1, Sent 0, Received 1, Available 1, **Rejected Slabs 1**; Total Recalibrated 8 → 7 (the base-material slab left the records), Sent / Received 5 unchanged.
  - Rejected Slabs table: the 13 columns in order; 752002 · Grade C · Rejected · Pinholes · **Rejected Slab** · **Bend Slab** · Edit / Delete. Search "7520" → 1 of 1; "752001" (a Received slab) → "No slab in Rejected Slabs matches".
  - Trimming: Ready for Trimming 2 (751003, 752003). Slab Records: 751002 gone, 752002 "Rejected Slab", the Trimming pair "Trimming".
  - Slab Entry → typing 752002 warned "This slab is already present in the REJECTED SLABS."; its Slab No. link opened Slab Entry with every detail filled in and an empty QC Report.
- **Workflow (test database):** Reject refused from Ready and a future date refused, nothing moves; Base Material out of every count with Dispatched unchanged; Reject needs its reason, Base Material refused from Received; Reject (Crack Slab) Recalibration −1 / Rejected +1; Trimming from Ready and from Received; a rejected slab's details corrected with no QC Report stays Rejected; reprinted from Slab Entry with a new QC Report (Grade A → Stock) it leaves Rejected for Stock, its rejection kept on its trip. 114 steps, the full audit after each.
- **Tests:** typecheck clean; Vitest 665 (UTC and IST); node tests 81; workflows 114 steps; attendance 40; audit 91 checks (test and local databases).

#### Main ERP notes

- Apply migration 0013 (additive, guarded — safe to run twice) before deploying the code; then port the files above. No standalone-only code. After the port, check SENT TO from Ready and Received on a real slab, the Rejected Slabs card, and the Dashboard legend.

---

### Change #4: Editing and Field-Clearing for Chromia Operators and Higher Roles

#### Requirement (as given)

> Operators have no proper way to correct or clear data entered by mistake — e.g. a slab sent for recalibration but not received, where a Received Date was typed while recording the Send Date: Edit must let them clear it completely. **Clear on every date field** (Production, Stock, Dispatch, Send, Received and all others). **Clear any field**, not only dates — Printing File Name, Design Name, Remarks, dropdowns, text fields. **Empty / null values:** a cleared field saved must be empty / null in the database and show so in every section, table, dashboard and record. **Tablet-friendly** Clear and editing controls. **Operator access** within the existing Chromia Operator permissions, no new access to restricted fields. Through the existing Edit; not just overwriting — removing a value and saving it; preserve workflows, validations, permissions and database integrity.

#### What was there (analysed first)

Every Edit button leads to one of five save paths: Slab Entry (Slab Records / Recent Slabs / Rejected Slabs Edit), Recalibration, Stockyard / Dispatched / Approved, Trimming and Orders. Each compares the form with the saved values and saves only what changed.

- **Already saved empty:** Thickness, In-time and Slab Remarks on the slab paths (`updateSlabRecord` writes null); every Orders field but Customer Name; Trimming's own details and its Sent / Received dates. But there was **no control to clear** with: a tablet's date picker cannot be emptied, a select cannot go back to "nothing", a pick-or-type list reopens on every Backspace.
- **Not clearable at all:**
  - **Recalibration dates** — the example. A Received Date saved with the Send Date makes the trip "back" (Received from Recalibration); emptying it was refused ("a trip that is back needs both its dates"), and emptying the Sent Date of a trip out was silently ignored ("Nothing was changed").
  - **A QC Grade** on the Edit path — "Not graded yet" was disabled once a slab had a grade.
  - **Trimming's From → To** — an empty choice was ignored; and clearing a Received Date left the thickness the receipt had set from the To value.
  - **An order's saved Reference Photo** — it could be replaced, never removed.

#### Decisions taken (for the owner to confirm or change)

- **A Clear button on every editable field of every Edit form** (and the same fields on a new Slab Entry / Order), in the field's label row at the right, so the control keeps its full width on a tablet's three-column grid: a 44 px touch target — a boxed × on a tablet, "× Clear" from 1024 px — named for screen readers ("Clear Received Date"). A trip date in the Recalibration trip table has a 36 px × beside it, the size of that row's inputs. Clear empties the field the way deleting the text would, so the form reacts at once (e.g. clearing Grade empties QC Outcome and shows what saving will do).
- **Optional fields are saved empty (null)**; the change shows on every page that reads them, since every page reads the slab / order record.
- **Required fields** — Production Date, Batch No., Slab No., Base Material / Slab Name, File Name / Planned Design, an order's Customer Name, a Stock Outcome's date, Stockyard's Grade — **can be cleared on the form but not saved empty**: the save is refused under the field ("Slab number is required", "Enter the customer name" …) and nothing is written. A slab with no number or production date cannot exist in the database or on any page. To change one, clear it and type the right value.
- **Recalibration — a trip date saved by mistake is undone, not just blanked** (`clearTripDates`):
  - the latest trip's **Received Date cleared** → the trip is out again, and the slab is *Sent for its Nth Recalibration*, at the facility (Received −1, Sent for Recalibration +1);
  - a **Sent Date cleared** (with no Received Date, or both cleared) → the trip waits again, and the slab is *Ready for Recalibration*, back where it was sent from, with the attempt it counted given back;
  - only the **latest** trip, and only while the slab has **not moved on** since (not reprinted, not SENT TO Trimming / Rejected, not written off) — otherwise its dates can be corrected but not emptied, and the form says so. Clearing a Sent Date but keeping a Received Date is refused ("clear its Received Date too to undo the send").
  - The trip row stays; the movement and a CORRECTION event ("Received Date of the 1st attempt cleared — entered by mistake") are added to the slab's history.
- **QC Grade cleared on the Edit path** (Slab Entry / Slab Records Edit) → the slab's QC on its current pass is undone exactly as a regrade first undoes it (`resetSlabQcForCorrection`): it is **In-Processing, QC awaiting**, and what the QC opened — stock entry, sample cut, a recalibration trip not yet back — goes with it. Refused, with the reason under Grade, where the grade shown is not this pass's own to undo: a dispatched / written-off slab (the existing rule), a slab back from recalibration (its next pass is graded instead), a slab in Trimming or a Rejected Slab (moved on from their own pages).
- **Trimming:** From → To can be cleared until the slab is back from trimming (its thickness was set from the To value — clear the Received Date first); a Received Date cleared gives the thickness back to the From value, and is refused once the QC Report after trimming is saved on that receipt.
- **Orders:** every field but Customer Name can be cleared, and **Remove Saved Photo** (Keep Saved Photo to undo before saving) saves the order with no Reference Photo — part of Delivery Status, so the Chromia Operator's Update can do it too.
- **Access is unchanged:** Clear only empties fields a login can already edit. The Chromia Operator still sees only Delivery Status on an order, and the server still writes only those fields for them.

#### Implemented

- `src/components/chromia/ui/clear-button.tsx` (new) — `ClearButton`, `clearControl`.
- `src/components/chromia/ui/index.tsx` — `Field`'s `clearable` option.
- `src/app/chromia/operator/entry-form.tsx`, `slabs/new/qc-section.tsx`, `recalibrations/[slabId]/slab-form.tsx`, `stockyard/slab-edit-form.tsx`, `trimming/[id]/trimming-form.tsx`, `orders/order-form.tsx` — `clearable` on every editable field; Clear on each date of a trip back; the Edit path's Grade may be "Not graded yet"; Remove Saved Photo.
- `src/lib/chromia/server/services/recalibration-flow-service.ts` — `clearTripDates`.
- `src/lib/chromia/server/actions/recalibration-flow.ts` — a cleared Sent Date of the trip out, and a cleared date of the latest trip back.
- `src/lib/chromia/server/services/intake-outcome-service.ts` — `qcClearRefusal`, `clearSlabQc`; `server/actions/operator.ts` — the cleared Grade, checked before anything is written.
- `src/lib/chromia/server/services/trimming-service.ts`, `server/actions/trimming.ts` — From → To cleared; a cleared receipt's thickness given back.
- `src/lib/chromia/server/actions/orders.ts` — Remove Saved Photo.
- `tests/chromia/field-clearing.test.ts` (new); `orders`, `recalibration-board`, `slab-section` tests' source patterns updated for `clearable`.
- `scripts/workflow/chromia-workflows.ts` — 22 Clear steps; the Trimming helper now sends the saved From → To as the page pre-fills it (an empty one now clears).

#### Database

None — every cleared value goes into a column that was already nullable. Existing records are unchanged.

#### Verified

- **In the browser at tablet size (768 × 1024; test database, 6 demo slabs, removed afterwards — back to 8 slabs, 2 orders, audit 91/91):**
  - Recalibration → 752001 (sent and received the same day): × beside the 1st trip's Received Date emptied it; Update Slab → back on Recalibration with Received from Recalibration 3 → 2 and Sent for Recalibration 0 → 1; the Sent list and Slab Records both read "Sent for 1st Time Recalibration".
  - Slab Entry Edit (751003, Grade C → Recalibration): every field had its ×, the inputs kept their width; × on Thickness emptied it; × on Decide Grade set "Not graded yet", emptied QC Outcome, hid the reason and said what saving does; Save Entry → Slab Records "In-Processing", Ready 3 → 2, Dashboard In Processing 0 → 1.
  - Orders: every Order Details and Delivery Status field has its ×. No console errors (two dev-server hot-reload 404s only).
- **Workflow (test database), as the Chromia Operator:** Received Date cleared → out again, at the facility, trip SENT with no receipt; Sent Date cleared → Ready, no attempt counted, not at the facility, both clears in its history; both dates of a trip back cleared → Ready; the Sent Date alone of a trip back refused; a reprinted slab's trip dates refused; Thickness, In-time and Slab Remarks cleared → null; Slab No. and Production Date cleared → refused, nothing saved; QC Grade cleared on an A → Stock slab → In-Processing, stock entry gone, then graded again B → Sample Cutting; clearing the grade of a slab back from recalibration refused; Trimming From → To cleared while back refused, Received Date cleared → thickness 20 → 30 mm, then Sent Date and From → To cleared → nothing left. As an admin: every optional order field cleared → null with the customer kept; Customer Name cleared → refused. 136 steps, the full audit after each.
- **Tests:** typecheck clean; Vitest 677 (UTC and IST); node tests 81; workflows 136 steps; attendance 40; audit 91 checks (test and local databases).

#### Main ERP notes

- Port the files above; no schema change, no standalone-only code. After the port, as chromia@: Edit a slab sent and received by mistake → × on the Received Date → Update Slab → it is back in Sent for Recalibration.

---

### Change #5: Review and Correct All Current Status Values

#### Requirement (as given)

> Review every Current Status column and value across the ERP — every page, section, table, drill-down and record. Some slabs show incorrect or outdated statuses; e.g. a slab back from its 1st recalibration and reprinted should read something like "1st Recalibration Completed – QC Awaiting". The status must reflect the slab's latest completed action and its real pending stage — production, Stock, Dispatch, Recalibration 1st–5th, receipt, reprinting, QC awaiting, Trimming, Rejected… — update automatically on every action, edit or clear, use one terminology, never conflict between pages, and never let history override the latest state. Correct the logic, not the labels: derive it from the slab's latest valid workflow state.

#### What was there (analysed first)

Five separate derivations, each used by different pages:

- `currentStatusOf` (Slab Records, Complete Production download): the recalibration journey, else a place label ("Dispatch", "Trimming", "In-Processing").
- `statusLabel` (Recalibration page, Recal. Tracking, the slab's page header, Recalibration download): for a cleared slab it kept saying the recalibration result — "Cleared — Grade A: Stock" — after the slab had been dispatched or approved; "In Processing — After Attempt 1" for the reprinted slab of the example.
- `trimmingStatus` (Trimming page and download): "Trimmed — Grade A: Stock" after the slab had moved on.
- `slabStatusView` (the Dashboard's In-Processing badges) and the Dashboard's own "Awaiting QC — after 1st recalibration".

So one slab could read "Trimming" on Slab Records, "Moved to Trimming — Grade C" on Recalibration and "Ready for Trimming" on Trimming.

#### Decisions taken (for the owner to confirm or change)

- **One rule, everywhere:** `currentStatusOf(slab, trips, trimming)` in `src/lib/chromia/current-status.ts` decides every Current Status column, drill-down, header and download. It reads the slab's own status, QC outcome, every recalibration trip and its trimming record — the latest state, never an older attempt's.
- **Wording**, by the slab's stage now:
  - Recalibration: "Ready for Recalibration", "Need Nth Time Recalibration", "Sent for Nth Time Recalibration", "Received from the Nth Time Recalibration — Reprinting Awaiting", **"Nth Recalibration Completed — QC Awaiting"** (reprinted, not yet graded), "Written Off / Waste", "Rejected Slab".
  - Trimming: "Ready for Trimming", "Sent for Trimming (3 cm → 2 cm)", "Received from Trimming (…) — QC Awaiting".
  - Elsewhere: "In Stock", "Dispatched" (was "Dispatch"), "Approved", "Sample Cutting", "In-Processing — QC Awaiting", "In-Processing".
- **A slab that has left recalibration or trimming says where it is now.** The Recalibration page used to show "Cleared — Grade A: Stock" for every cleared slab, the Trimming page "Trimmed — Grade A: Stock"; they now say "In Stock", "Dispatched"… as Slab Records does. An earlier trimming attempt's row shows the slab's one current status too.

#### Implemented

- `src/lib/chromia/current-status.ts` — rewritten as the one rule (`currentStatusOf`, `QC_AWAITING`, `STATUS_TRIMMING_FIELDS`, `trimmingStateOf`).
- `src/lib/chromia/recalibration-flow.ts` (`statusLabel`), `trimming.ts` (`trimmingStatus`), `constants/process-stages.ts`, `download-reports.ts` — the wording above.
- Every consumer reads `currentStatusOf`: `slabs/page.tsx`, `recalibrations/page.tsx`, `recalibrations/[slabId]/page.tsx`, `recalibration-tracking/page.tsx`, `dashboard/page.tsx`, and the repositories `slab-repository`, `recalibration-flow-repository`, `slab-record-repository`, `trimming-repository`, `export-repository` (one Current Status for every download).
- `src/lib/chromia/server/audit/consistency.ts` — new checks: Recalibration rows, Trimming rows and every Downloads report say the same Current Status as Slab Records.
- Tests: `tests/chromia/current-status-everywhere.test.ts` (new); the wording in `recalibration-board`, `recalibration-flow`, `slab-records-status`, `trimming`, `slab-status-label`, and `tests/chromiaReportDays.test.ts` (the Recalibration download now reads the shared rule).

#### Database

None. Every status is derived from records already stored.

#### Verified

- **Browser (test database, demo slabs, removed afterwards):** slab 752001, back from its 1st recalibration and reprinted, read "1st Recalibration Completed — QC Awaiting" on Recalibration (Received list), Slab Records, Recal. Tracking, its own page header, the Dashboard's In-Processing list (QC Status) and the Downloads preview. 752002 / 752003 (back, not reprinted) read "Received from the 1st Time Recalibration — Reprinting Awaiting" on every one of them.
- **Workflow:** every attempt 1st–5th checks its status out / back / reprinted; the cross-page audit runs after each of the 143 steps.

#### Main ERP notes

- Port the files above. After the port, open a reprinted slab on Slab Records, Recalibration and Recal. Tracking: all three must say "Nth Recalibration Completed — QC Awaiting".

---

### Change #6: Save and Update Performance

#### Requirement (as given)

> Noticeable delay on Save, Update Slab and every other save. Find the real causes — slow queries, unnecessary calls, repeated fetching, server logic, rendering — and optimise them; avoid re-fetching and re-rendering after a save; clear loading and button states; prevent duplicate submissions; keep validations, integrity and workflows; across all pages, especially on tablets.

#### What was there (measured first)

Each save action was timed and its queries counted on the test database (a temporary script, `scripts/workflow/_perf.ts`):

| Save | Queries | Time (local Postgres) |
|---|---|---|
| Slab Entry, new slab + QC C → Recalibration | 30 | 90–160 ms |
| Slab Entry Edit, remark only | 15 | ~20 ms |
| Recalibration Update Slab: sent / received / reprinted / graded / remark | 11 / 12 / 14 / 21 / 17 | 10–40 ms |
| Recalibration page, unfiltered | 14 | ~10 ms |

The database work itself is small. The delay is in what happens around it:

1. **Two server round trips and two page renders per Update.** An Edit form saved, the action called `revalidatePath`, so Next re-rendered **the form page being left** and sent it back with the answer. Only then did the browser ask for the list page: a second trip and a second render. Measured in the browser: 149 ms for the save, which includes rendering the page being left, then 68 ms for the list. On a hosted database each query is a network round trip, so every wasted render costs far more there.
2. **The Recalibration page read the whole board twice** on every visit, once for the KPIs and once for the list, even with no filter. That unfiltered page is where every Recalibration save lands.
3. **The same location rows were looked up on every save** (Stock Rack, Yard, External Facility, Dispatch Bay, Sample Area, Waste Area), one query each.
4. **Duplicate submissions were possible.** A button is disabled only from React's next render. Three quick clicks on Update Slab in the browser all landed while it was still enabled, and React queues each submit to run after the previous one. Orders and the Approved-slab photo were worse: they prepare the photo first (hundreds of ms on a tablet) with the button still enabled, so a double tap created **two new orders**. Attendance's Save / Mark out had the same gap.
5. **`next dev` compiles each page the first time it is opened** (1–2 s seen on the first visit to Trimming, Stockyard and the slab page). That is the development server, not the app, but this app is run with `npm run dev`.

#### Decisions taken (for the owner to confirm or change)

- **Back to the list in the save's own round trip** (`src/lib/chromia/return-to.ts`). The six forms that leave their page after saving send a hidden `returnTo`: Recalibration, Stockyard / Dispatched / Approved Edit, Trimming, Slab Entry opened from a table, an order opened to change, and the Approved-slab photo. After a fully successful save the action redirects there, and Next sends the list page as the save's answer. That is one trip and one render, and nothing is thrown away. A refused or partly-saved form keeps its state and stays on the page, exactly as before. Only a path inside `/chromia` is followed. A new Slab Entry, a new order and the in-table forms (SENT TO, Stock Outcome, Alter) still stay where they are.
- **One submission at a time.** `useSubmitGuard` (`src/components/chromia/ui/submit-guard.ts`) is the onSubmit of all 13 action forms. The first submit marks the form in flight at once, and any further submit is dropped until it is idle again (if a submit is never taken up, the mark lifts after a second, so a form can never stick). Orders and the Approved-slab photo lock from the first tap and show "Preparing photo…" / "Saving…" while the photo is prepared. Attendance's three saves take a lock the same way. The server's own guards are unchanged: claimed slabs and unique numbers.
- **The Recalibration board is read once when nothing is filtered** (both reads still happen with Find a Slab filters).
- **Locations remembered for 5 minutes** (`activeLocationId`, `server/repositories/locations.ts`). A deactivated or replaced location is picked up within that time. A missing one is never remembered.
- **Not changed:** validations, transactions and the history written. The two-step QC save (entry, then QC, each in its own transaction) was left as it is, because merging it would change the established "entry saved, QC not" recovery.
- **For tablets on the shop floor, run the production server** (`npm run build`, then `npm start`) rather than `npm run dev`. It has no first-visit compiling and no development-mode React overhead.

#### Found and fixed along the way

- **A slab back from recalibration lost its In-time.** On the Recalibration form the In-time box of a slab back and waiting is the *new* pass's, so it is empty. Saving a remark or another detail with it empty wiped the last pass's In-time (the history read "In-time 09:30 → —"). This dated from 27 Oct. The last pass now keeps its In-time; typing an In-time still starts the new pass.
- **A future Sent / Received Date could be saved** for the trip waiting or out. Only the date box's own limit stopped it, and a forced save stored 15 Jan 2027. The server now refuses it ("A date cannot be later than today."), as it already did for an earlier trip's dates.

#### Implemented

- `src/lib/chromia/return-to.ts` (new) — `safeReturnPath`, `returnAfterSave`. Called last in `server/actions/recalibration-flow.ts`, `stockyard-edit.ts`, `trimming.ts`, `orders.ts`, `approved.ts` and the three successful ends of `saveSlabEntryAction` (`operator.ts`), never where only the QC failed.
- `returnTo` hidden fields: `recalibrations/[slabId]/slab-form.tsx`, `stockyard/slab-edit-form.tsx`, `trimming/[id]/trimming-form.tsx`, `operator/entry-form.tsx` (when editing), `orders/order-form.tsx` (when editing), `approved/[slabId]/photo-capture.tsx`.
- `src/components/chromia/ui/submit-guard.ts` (new), used by the 13 action forms; the photo lock in `order-form.tsx` and `photo-capture.tsx`; `oneAtATime` in `components/attendance/AttendanceClient.tsx`.
- `src/lib/chromia/server/repositories/locations.ts` (new), used by `disposition-service.ts` (4 places) and `recalibration-flow-service.ts` (2).
- `server/repositories/recalibration-flow-repository.ts` — the board read once when unfiltered.
- `server/actions/recalibration-flow.ts` — the In-time kept, the future-date refusal.
- `tests/chromia/save-performance.test.ts` (new, 27 tests); `scripts/workflow/chromia-workflows.ts` — In-time kept, future Sent Date refused.

#### Database

None.

#### Verified

- **Browser (test database, demo data removed afterwards):**
  - Recalibration Update Slab clicked three times in a row: one POST, and the Recalibration list came back inside it, with no second request. The slab's history has exactly one correction.
  - Slab Records → Edit → Save Entry (clicked twice) → back on the same filtered Slab Records page with the new remark.
  - Order Update clicked twice → back on Orders, one UPDATE in the order's audit log.
  - The save still returned cleanly after the server had been idle for 80 s, and after a hot reload.
  - On a stale dev server (after many hot reloads in this session) the list page's script was missing and the page failed to load. A plain visit to that page failed the same way, and restarting the dev server cleared it. It is a development-server state, not the app.
- **Measured after:** the unfiltered Recalibration page went from 14 to 11 queries, losing the two whole-board reads. Each location is now looked up once per 5 minutes instead of on every send, receipt, stock, sample cut, dispatch and write-off. An Edit save returns in one round trip with one render, where it used to take two of each.
- **Tests:** typecheck clean; Vitest 711 (UTC and IST); node tests 81; workflows 143 steps; attendance 40; audit 112 checks (test and local databases).

#### Main ERP notes

- Port the files above. On Vercel and Neon the gains are larger than locally, because every query and render saved is a network round trip. In the main ERP keep `returnTo` paths under `/chromia`: `safeReturnPath` refuses anything else.

---

### Change #7: Recheck and Correct the 17 Recalibration and Trimming KPIs

#### Requirement (as given)

> On the Recalibration Dashboard (Current Status), **Received from Recalibration** and **Available Slabs after Recalibration** always show the same count. Received must count every slab received back, reprinted since or not, and keep it — its Current Status updating through reprinting and QC, still reachable from the Received drill-down where its QC is completed. Available = Received − received slabs already reprinted. Example: 5 received (2 after their 2nd attempt, 3 after their 1st), none reprinted → 5 / 5; one reprinted → 5 / 4. Recheck all 17 KPIs: cumulative vs current, attempts 1st–5th, no double counting, drill-downs, Current Status and database in sync. Fix the queries and logic, not the numbers.

#### What was there (analysed first)

Received counted a slab only while its stage was RETURNED (back, not reprinted), and Available counted receipts not reprinted. So for any slab back and waiting both were true, the two numbers were always equal, and a reprinted slab dropped out of both, along with its QC from the Received list.

#### Decisions taken (for the owner to confirm or change)

- **Received from Recalibration is cumulative and counts each slab once.** A slab received on any attempt stays in Received after reprinting, grading, dispatch, SENT TO (Trimming / Reject) or write-off, and its row shows its Current Status now. So a slab can be in Received **and** in Ready / Sent / Rejected at the same time; only those three are mutually exclusive.
- **Available = Received slabs whose latest receipt is still waiting**: not reprinted, not sent on through SENT TO, not written off. It is one per slab, never double-counted across attempts. Available ≤ Received always.
- **Total Slabs Received (Overall)** still counts receipt *events*, repeats included.
- **On the Received list, SENT TO is offered only for slabs still back and waiting**; the other rows show "—". The row's Edit opens the slab's Recalibration page, where a reprinted slab's QC is done.
- **The Trimming board follows the same rule:** Received from Trimming is cumulative.
- **Clearing a Received Date (change 4) takes the slab out of Received**, as if it had never come back.

#### Implemented

- `src/lib/chromia/recalibration-board.ts` — `receivedSlab`, the latest receipt; `boardKpis` and `boardRows('returned' | 'available')` as above (`currentPositionOf` unchanged; SENT TO relies on it).
- `src/app/chromia/recalibrations/page.tsx` — card hints; SENT TO only for slabs still back.
- `src/lib/chromia/trimming-board.ts` — Received from Trimming cumulative.
- `src/lib/chromia/server/audit/consistency.ts` — Received = slabs ever received, each once; Received rows unique; Received ≤ Total Received; Available = Received − reprinted / sent on / written off; Available ⊆ Received; and the same checks for the Trimming Dashboard (each card = its rows, Pending = Sent − Received).
- Tests: `recalibration-board.test.ts` (the owner's example: 5 / 5, then 5 / 4; re-sent and received again → still 5 / 5 with Total Received 8), `recalibration-sent-to.test.ts`, `trimming-board.test.ts`.
- `scripts/workflow/chromia-workflows.ts` — 18 steps' expected movements updated for the cumulative Received, and **the owner's example run on real records**: 2 slabs back after their 2nd trip and 3 after their 1st → Received +5, Available +5; one reprinted → Received unchanged, Available −1, the slab still in the Received list reading "1st Recalibration Completed — QC Awaiting"; its QC done from there, A → Stock → still in Received, reading "In Stock"; a 2nd-trip slab reprinted → Available −1 again, reading "2nd Recalibration Completed — QC Awaiting".

#### Database

None.

#### Verified

- **Browser (test database):** 3 demo slabs back from their 1st trip, one of them reprinted, plus a baseline slab received twice and now in stock gave Received from Recalibration **4** and Available **2**. The reprinted slab stayed in the Received list with its Edit, and SENT TO showed "—" for it and for the stock slab.
- **Workflow:** 143 steps, the full audit (every KPI = its drill-down rows; the new Received / Available checks) after each.
- **Tests:** as change 6.

#### Main ERP notes

- Port the files above. After the port, the Recalibration Dashboard's Received will be **higher** than before for any slab already reprinted: it now keeps every slab ever received. That is the requested behaviour, not a data change.
