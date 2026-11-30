# Chromia ERP — change round of 30 Nov 2026

The running record of this round's changes, in the order they were asked for.
Built on `main` at `62da6da` (the 21 Nov round), on branch `chromia-round-30-11-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Recalibration and Trimming Dashboards: Search by Slab Number in the 8 Current Status KPI drill-downs | Done |
| 2 | Orders: the Dashboard for the Chromia Operator, Delivery Status only for operators, ORDERS (every order) with Search by Design Name | Done |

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
