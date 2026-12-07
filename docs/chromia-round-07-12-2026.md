# Chromia ERP — change round of 07 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `f35e17d` (the 02 Dec round's change 5, `main`), on branch `chromia-round-07-12-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Recalibration and Trimming: Current Status in the Received and Available drill-downs ("— Reprinting Awaiting" / "— QC Awaiting"); Available Slabs after Trimming = Received − reprinted (23 → 11 on the live data) | Done |
| 2 | Orders: PI/Reference Number first (searchable, reusable), automatic S.No. per PI, ORDERS grouped Customer → PI → designs, Total Completed / Pending Orders counted per Customer + PI | Done |
| Fix | Trimming: a slab first trimmed without design printing and later sent to Trimming again is counted in the Downloads Trimming Slabs KPI, and leaves the Current Status cards when its QC is corrected away | Done |
| 2 · note | Orders: S.No. in ORDERS numbers the customers — once, on the customer's row, not on every design; the Excel the same | Done |
| 3 | Orders: **Arrange Orders (PI-wise)** — the existing orders given their Customer → PI/Reference Number → S.No. many at once (bulk Customer, bulk PI, Remove PI, S.No. typed or numbered 1, 2, 3 …), checked, saved in one go; ORDERS and the PI KPIs follow | Done |
| 4 | Orders: the ORDERS table ruled like a spreadsheet — every row and column bordered, grey header, tinted Customer and PI rows, striped designs, borders kept while scrolling sideways | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Recalibration & Trimming — Current Status and Available Slabs KPI

#### Requirement (as given)

> Please correct the Current Status values and Available Slabs KPI calculations for both Recalibration and Trimming.
>
> **1. Correct Current Status values.** The existing receipt-related statuses, such as `Received from Trimming (3cm → 2cm)` and `Received from Nth Time Recalibration`, are already correct. Do not change these existing workflow statuses or other working logic. Only correct the Current Status values in the following two KPI drill-downs. **Available Slabs:** slabs received but not yet reprinted must display `Received from Trimming – Reprinting Awaiting` / `Received from Nth Time Recalibration – Reprinting Awaiting`. **Received Slabs:** slabs already reprinted but whose QC Report is not yet completed must display `Received from Trimming – QC Awaiting` / `Received from Nth Time Recalibration – QC Awaiting`.
>
> **2. Correct the Available Slabs after Trimming calculation.** The KPI shows 23; the correct value is 11. Total received slabs: 23; already reprinted: 12 (awaiting QC, not awaiting reprinting); actually available for reprinting: 11. `Available Slabs = Total Received Slabs − slabs already reprinted`. The 12 reprinted slabs must remain in Received from Trimming with `QC Awaiting`, but be excluded from Available Slabs after Trimming. Apply the same calculation and status logic to Recalibration.
>
> Do not remove reprinted slabs awaiting QC from the Received KPI. Only slabs awaiting reprinting go in Available Slabs. Once QC is completed, move slabs to their next workflow and update the KPI counts. Correct the existing records and drill-down data, not just the labels. Verify both Recalibration and Trimming KPIs, counts, Current Status values and drill-down tables. Preserve all existing correct workflow logic.

#### What was there (analysed first, on the code and read-only on the live site)

- **Recalibration** already counted correctly. Received = back and QC not done, reprinted or not. Available = the latest receipt not yet restarted (reprinted). Live: Received 265 = Available 265, none reprinted.
  - The labels were wrong for one case. A slab back and **reprinted** (its new pass started), QC not done, read "1st Recalibration Completed — QC Awaiting" instead of "Received from the 1st Time Recalibration — QC Awaiting".
  - A slab back and **not** reprinted already read "Received from the Nth Time Recalibration — Reprinting Awaiting".
- **Trimming** had no record of a reprint at all. Available was defined as equal to Received ("reprinted and graded in one QC save"). Every received slab read "Received from Trimming (…) — QC Awaiting".
- **The live 23 explained exactly:** the 23 slabs in Received from Trimming are **12 from the production line** (graded C → Trimming; they carry their design print) plus **11 trimmed without design printing** (entered on the Trimming page; no print until reprinted). So 12 reprinted, QC Awaiting; 11 awaiting reprinting.

#### Decisions taken (for the owner to confirm or change)

- **What "reprinted" means for Trimming:**
  - A slab **from the production line** comes back carrying its print, so it counts as reprinted from the moment it is received. That includes one sent to "Trimming (Without Printing)" from Recalibration, because it is still a production slab.
  - A slab **trimmed without design printing** is reprinted when its print is recorded. On its Trimming page, in **C. Update Slab Details**, set the new field **Reprinted after Trimming = Yes** with the print's **Production Date** and **File Name / Planned Design**, then press Update Slab.
    - The field shows only once the slab is back.
    - It turns to Yes on its own when both details are first entered; the operator can set it back to No.
    - Yes without both details is refused, and nothing is saved.
  - Saving its **QC Report** (D) also records the reprint, because it is printed and graded in one save, as before.
- **Clearing the Received Date** (typed by mistake) clears the reprint with it. A Trimming record that is removed, or opened again for a 2nd trimming, starts unreprinted; the earlier attempt keeps its reprint in its history.
- **Wording kept** as on the pages today: the em dash and "(3 cm → 2 cm)" with spaces, e.g. "Received from Trimming (3 cm → 2 cm) — Reprinting Awaiting" and "Received from the 2nd Time Recalibration — QC Awaiting". The existing "Received from Trimming (…)" and "Received from the Nth Time Recalibration" parts are unchanged.
- **One Current Status everywhere:** the new wording shows on every page that uses the canonical status, including Slab Records, Downloads and the slab's Recalibration page. The Dashboard's In-Processing QC Status column now uses the same rule; before, it had its own copy of the old wording.
- **Existing records:**
  - Trimming slabs without printing already graded after trimming get their reprint at their QC time (migration 0016).
  - Those back and not graded stay Reprinting Awaiting: 11 on the live data.
  - Production slabs need no data change.

#### Implemented

- **Data and status rules:**
  - `prisma/schema.prisma`, `prisma/migrations/0016_trimming_reprinted_at/` add `reprinted_at` on `chromia_trimming` and `chromia_trimming_attempt`, filled for existing graded no-print rows.
  - `src/lib/chromia/trimming.ts`: "Received from Trimming (…) — Reprinting Awaiting" or "— QC Awaiting" (`awaitingReprint` in the state).
  - `src/lib/chromia/trimming-board.ts`:
    - Received = `receivedAwaitingQc` (back, QC not done).
    - Available = `awaitingReprint` (no slab from the line, not reprinted).
  - `src/lib/chromia/recalibration-flow.ts`: back and reprinted, QC not done reads "Received from the Nth Time Recalibration — QC Awaiting".
- **Saving:**
  - `src/lib/chromia/server/services/trimming-service.ts`:
    - `recordReprintAfterTrimming`, guarded so it records only once and only after receipt.
    - The QC records the reprint.
    - A cleared receipt or a delete clears the reprint.
  - `src/lib/chromia/server/services/trimming-open.ts`: a 2nd trimming archives the reprint and starts fresh.
  - `src/lib/chromia/server/actions/trimming.ts`: Reprinted after Trimming = Yes records the reprint (it needs the Production Date and File Name, and the slab back).
- **Reading:**
  - `src/lib/chromia/server/repositories/trimming-repository.ts` reads the reprint and builds each row's status.
  - `dashboard-repository.ts` and `src/app/chromia/dashboard/page.tsx` give the In-Processing QC Status the canonical status.
- **Screens:**
  - `src/app/chromia/trimming/[id]/page.tsx`, `trimming-form.tsx`: the Reprinted after Trimming field and the hints in C.
  - `src/app/chromia/trimming/page.tsx`: the Received and Available card hints.
- **Audit** (`src/lib/chromia/server/audit/consistency.ts`):
  - "Trimming Available = Received − reprinted" replaces "Available = Received".
  - New checks that every Available row reads "Reprinting Awaiting" and every reprinted Received row reads "QC Awaiting", for Recalibration and Trimming alike.
- **Tests:**
  - Vitest: the labels, plus the owner's example (23 received, 12 reprinted, 11 available; then one reprinted, then its QC).
  - `scripts/workflow/chromia-workflows.ts`: a production slab back is in Received, not Available. A no-print slab goes back → Reprinting Awaiting → refused without its print → reprinted → QC Awaiting → QC. Also covered: reprinted and graded in one save, and a cleared Received Date.

#### Database

- **Migration `0016_trimming_reprinted_at`** (two nullable columns plus a data fill), applied to the test and local databases; `prisma migrate status` reports no drift.
- **Backup taken first:** `db-backups/chromia_erp_test-before-0016-2026-12-07.dump`.
- No backup was taken of the local database. It held no Trimming rows, and the migration only adds columns there.

#### Verified

- **Browser (test database, port 3003, tablet 768 × 1024; demo slabs removed afterwards, audit clean again):**
  - **Recalibration:**
    - Received from Recalibration 2: R2 reads "Received from the 1st Time Recalibration — QC Awaiting" (reprinted), R1 reads "… — Reprinting Awaiting".
    - Available 1: R1 only, Reprinting Awaiting.
    - The Dashboard's In-Processing QC Status for R2 reads the same as Recalibration.
  - **Trimming, before:**
    - Received from Trimming 3: T1 (from the line) and T3 (no-print, reprinted) read "Received from Trimming (3 cm → 2 cm) — QC Awaiting"; T2 (no-print) reads "— Reprinting Awaiting".
    - Available 1: T2.
  - **Trimming, reprinting T2 on its page:** C showed Reprinted after Trimming = No. Entering the Production Date and File Name turned it to Yes. After Update Slab, Available was 0 and Received stayed 3, all QC Awaiting. The page then read "Reprinted after trimming — QC Awaiting: save its QC Report in D."
- **Tests:**
  - Typecheck clean.
  - Vitest 744 in UTC and in IST; node tests 82.
  - Workflows: 195 steps, with the full audit after each.
  - Attendance: 40 checks.
  - Audit: 140 checks, on the test and local databases.

#### Main ERP notes

- Port the files above and **run migration 0016 on the production database (backup first)**.
- After the port, on the live data:
  - **Available Slabs after Trimming = 11** (the 11 slabs trimmed without design printing), each reading "Received from Trimming (…) — Reprinting Awaiting".
  - **Received from Trimming stays 23**, the 12 from the line reading "— QC Awaiting".
  - Recalibration stays 265 / 265. A slab reads "Received from the Nth Time Recalibration — QC Awaiting" once it is reprinted.
- `npm run audit:chromia` on production should pass every check.

---

### Change #2: Orders — Customer, PI/Reference Number, S.No. and PI-based KPIs

#### Requirement (as given, condensed)

> **1. Order Entry layout.** Replace Customer Name with **PI/Reference Number** as the first field; move Customer Name to the middle/top; keep every other field in its order. Both are searchable dropdowns: a new value can be typed and is saved for reuse, earlier values are offered, and one Customer + PI can hold several design orders (Customer A → PI-A → Design 1, 2, 3).
>
> **2. Automatic S.No.** immediately after the PI field: 1 for a new PI, then 2, 3 … for each further design under it. Independent per PI, even for the same customer. Never resets. Reliable when orders are entered at the same moment.
>
> **3. ORDERS grouped:** (1) Customer → (i) PI → (a) one row per design, with all its columns. The customer and the PI are shown once. Several PIs per customer, several designs per PI. Sorting, searching, editing and filtering keep working.
>
> **4. Total Completed / Total Pending Orders** count **unique Customer + PI combinations**. Completed only when every design of the PI has its Actual Delivery Date; Pending while any design has none.
>
> **5. Existing orders:** apply to all of them. The owner will enter their PIs on the main site after deployment, so an existing order must be editable to add its PI and join the right group, with the KPIs recalculating at once. No data lost, overwritten or duplicated.
>
> Review the schema for proper Customer → PI → design relationships; keep Printing Status, Delivery Status, the operator's and higher roles' permissions, the Excel downloads and the tablet layout. Test several customers, PIs and designs, pending/completed combinations and historical updates.
>
> **Later note (same day):** "Customer Name *" at the top middle, then from the next line (1) PI/Reference Number (2) S.No. (3) Order Initiated By …; "Order Initiated By" should also be a dropdown of previous entries.

#### What was there

- One flat table `chromia_order`: one row per order (design), `customer_name` free text, no PI or reference field. The form's first field was Customer Name; ORDERS was a flat list, latest first, with a descending S.No. (10, 9 … 1) and a Customer Name column.
- Total Completed / Pending Orders counted **orders** (rows) by their own Actual Delivery Date.
- Live: 35 orders (8 completed, 27 pending); none has a PI yet.

#### Decisions taken (for the owner to confirm or change)

- **A PI belongs to one customer.** It is found again in any case or spacing ("PI-A", "pi-a ", "PI-A" are one PI of that customer); the same PI number under another customer is a different PI with its own S.No. 1, 2, 3.
- **PI is optional**, like every field but the customer — so an order can still be saved before its PI is known, and the existing orders stay valid. An order **without a PI counts on its own** in Completed / Pending (exactly as today). So the live KPIs stay 8 / 27 after deployment and move as the owner adds PIs.
- **The cards say what they count:** "3 PIs", or while some orders have no PI yet, "2 PIs + 1 order without a PI · 4 orders". On the live data, right after deployment: "8 orders without a PI" / "27 orders without a PI".
- **S.No.** is given by the save, never typed:
  - the next number of that PI — one database statement in the save's own transaction, so orders saved at the same moment get 1, 2, 3 …, never the same number (a unique index refuses a repeat anyway);
  - never reused or reset: deleting S.No. 3 leaves a gap, the next order is 4;
  - an order moved to another PI (or its customer changed) takes the next S.No. there; one whose PI is cleared leaves its PI.
  - The form shows the S.No. the save will give as soon as a PI is typed or picked (1 for a new PI).
- **Picking a PI with the customer empty fills the customer in** (when that PI number belongs to one customer). With a customer chosen, the PI dropdown offers that customer's PIs.
- **ORDERS and every KPI list are grouped:** customers in the order of their latest order (the newest first), (1), (2) …; their PIs the same way, (i), (ii) …, each with **PI Completed / PI Pending**; designs by S.No., (a), (b) …. A customer's orders without a PI come last under "PI/Reference Number not entered". Each design row keeps its own Status (Order Completed / Pending).
- **Total Pending Orders lists every design of a pending PI** — the delivered ones too — so the list shows why the PI is pending. Its Total of Quantity of Slabs is those rows'.
- **The Chromia Operator** sees PI and S.No. (they name no customer) but still no Customer Name or Order Initiated By. The operator's table is grouped by PI alone, (1), (2) …. The operator's save still writes the Delivery Status only — never the PI or S.No.
- **Searches:** the Dashboard search also finds a PI number (Customer Name or PI; the operator: Design Name or PI).
- **Excel:** the grouped table flattened — Customer Name, PI/Reference Number, S.No., then the table's columns, Status, and **PI Status**; Total in the first column. The operator's Excel without Customer Name and Order Initiated By, as before.
- **Form layout (the owner's later note):** Customer Name alone on the first line, in the middle; the next line PI/Reference Number, S.No., Order Initiated By; then Design Name and the rest as before. On a tablet (two columns) Customer Name is centred alone on top, PI and S.No. share the next line, and Order Initiated By starts the one after.
- **Order Initiated By** is a pick-or-type dropdown too: every name already entered, once each in any case or spacing; a new name is saved with the order and offered from then on. Not on the operator's form, as before.

#### Implemented

- **Schema** (`prisma/schema.prisma`, migration `0017_order_pi_reference`):
  - new table `chromia_order_pi` — customer name and number as first entered, their match keys (lower case, spaces collapsed), `last_serial`; unique (customer, number);
  - `chromia_order.pi_id` (→ `chromia_order_pi`, ON DELETE RESTRICT) and `pi_serial`, unique (pi_id, pi_serial). Existing rows untouched.
- **Rules** (`src/lib/chromia/orders.ts`): `referenceKey`, `orderUnitKey`, `unitStatusOf`, `countOrderUnits`, `unitsLabel`, `groupOrders` / `groupedOrder`, outline numbering, `serialPreview`; the form field `piNumber` (first in `ORDER_FORM_FIELDS`, not in the operator's `ORDER_DELIVERY_FIELDS`); the Excel columns and matrix.
- **Repository** (`order-repository.ts`): `loadInitiatorNames` (the Order Initiated By dropdown); every row read with its PI number and its PI's status; `unitWhere` (the Completed / Pending condition, the same for the cards, the lists and the Excel); `countOrders` per Customer + PI; `searchOrders` (customer or design, or PI); `loadPiReferences`; `allocatePiSerial` (`INSERT … ON CONFLICT DO UPDATE last_serial + 1 RETURNING`).
- **Save** (`actions/orders.ts`): finds or creates the PI and gives the S.No. inside the save's transaction; keeps an order's S.No. while it stays in its PI; full access only. The audit log records the PI and S.No.
- **Screens:** `order-form.tsx` (Customer Name top middle; PI, S.No., Order Initiated By next — Customer, PI and Order Initiated By pick-or-type dropdowns), `form-values.ts`, `orders-table.tsx` (grouped), `page.tsx` (cards, lists, header, search labels), `[id]/page.tsx` (PI · S.No. in the order's heading), `api/chromia/orders-export/route.ts`.
- **Audit** (`consistency.ts`): Completed + Pending = every Customer + PI (an order without a PI on its own); the cards = the PIs of their lists; a Completed PI has every design delivered, a Pending one has one not; every row shows its PI's status; an order in a PI has an S.No., unique in the PI and within the PI's counter; an order's PI is its customer's.
- **Tests:** Vitest for every rule above (the owner's example: Customer A → PI-A → Designs 1–3, pending until all three are delivered; PI-B independent; Customer B's PI-A separate; orders without a PI), the grouped Excel, the form order and the operator's limits. Workflow: 13 new steps (below).

#### Database

- **Migration `0017_order_pi_reference`** — adds a table and two nullable columns; copies, moves or deletes nothing. Applied to the test and local databases; no drift.
- **Backups taken first:** `db-backups/chromia_erp-before-0017-2026-12-07.dump`, `db-backups/chromia_erp_test-before-0017-2026-12-07.dump`.

#### Verified

- **Workflow** (test database, the full audit after every step): Customer A, a new PI → S.No. 1; Designs 2 and 3 under it, the PI typed in another case and spacing → S.No. 2, 3, one PI; PI-B → its own S.No. 1; Customer B with the same PI number → its own PI, S.No. 1; Designs 1 and 2 delivered → PI-A still pending (and listed whole under Pending); the operator delivers Design 3 → PI-A completed (+1 Completed, −1 Pending), the operator's forged PI and customer ignored; an order without a PI counted on its own, then edited to add PI-B → joins as S.No. 2, one unit fewer; Design 4 moved to Customer B → a new PI there, S.No. 1; **five orders saved at the same moment under one new PI → S.No. 1–5, none repeated**; S.No. 3 deleted → the next is 6; a PI cleared → the order counts on its own; everything deleted → the KPIs back where they were.
- **Browser** (test database, port 3003, tablet 768 × 1024; demo orders removed afterwards):
  - ORDERS grouped (1) Demo Bharat Stone → (i) BS/77, PI Completed → (a) Onyx 1, (b) Slate 2; (ii) PI/Reference Number not entered → Marble Grey; (2) Demo Tiles → PI-2026-102 PI Completed, PI-2026-101 PI Pending → (a)–(c).
  - Cards "3 — 2 PIs + 1 order without a PI · 4 orders" / "3 — 1 PI + 2 orders without a PI · 5 orders"; the Pending list titled and counted the same.
  - Order Entry: typing "pi-2026" offered both PIs; picking PI-2026-101 filled in Demo Tiles Pvt Ltd and showed S.No. 4; Save Order → "saved — PI-2026-101, S.No. 4", row (d) under it, the form cleared.
  - Edit an order without a PI: its customer's dropdown offered BS/77 only, S.No. 3 shown; Update Order → (c) under BS/77, BS/77 turned PI Pending, Total Completed 3 → 2.
  - Pending Orders Excel: Customer, PI, S.No. on every row in the table's order, PI Status, Total 30.
  - After the later note: on a laptop Customer Name alone in the middle of the first line, then PI, S.No., Order Initiated By on the second, Design Name starting the third; on a tablet Customer Name centred on top, PI + S.No., then Order Initiated By + Design Name. Order Initiated By offered "Rahul Mehta" (entered on an earlier order); a test order saved with it stored "Rahul Mehta" and the form cleared (test order deleted).
- **Tests:** typecheck clean; Vitest 754 in UTC and in IST; node tests 82; workflows 208 steps; attendance 40 checks; audit 152 checks on the test database.
- **Noticed, not part of this change:** on the local database the audit's two Trimming checks failed for one slab entered while testing today (56789). Fixed separately — see "Fix: Trimming" below. Every Orders check passes there.

#### Main ERP notes

- Port the files above and **run migration 0017 on the production database (backup first)**.
- Right after the port nothing moves: the 35 live orders have no PI, so the cards read **8 — "8 orders without a PI"** and **27 — "27 orders without a PI"**, and each customer's orders sit under "PI/Reference Number not entered".
- The owner then opens each order (Edit), types or picks its PI/Reference Number and presses Update Order: the order joins its PI with the next S.No., and the cards recount at once.
- `npm run audit:chromia` on production should pass every check.

---

### Change #2, later note: S.No. stands for the customer

#### Requirement (as given)

> S.No. from the "ORDERS" table indicate the Customer Name so. should not show every design and s.no.

#### What was there

- Change 2 put each order's number within its PI (1, 2, 3 …) in the S.No. column of every design row, and numbered the customers (1), (2) … in their heading rows. The Excel had S.No. on every row, after Customer Name and PI.

#### Decisions taken (for the owner to confirm or change)

- **S.No. numbers the customers:** 1, 2, 3 … in the S.No. column, once, on the customer's own row (the row with its name, "N PIs · M orders"). PI rows and design rows have an empty S.No. The "(1)" before the customer's name is gone — the number is in S.No. now.
- **PIs and designs keep their outline marks:** (i), (ii) … for a customer's PIs; (a), (b) … for the designs of a PI, in the order they were entered under it.
- **The order's number within its PI is still kept** (nothing in the database changes): it orders the designs, the Order Entry form shows it next to the PI as before, and the order's own page shows "PI · S.No. n". It is no longer shown in the ORDERS table or the Excel.
- **The Chromia Operator** has no customer level, so S.No. numbers the PIs in the operator's table — 1, 2 … on each PI's row (the orders without a PI as one group, last); designs have none. The "(1)" before the PI is gone the same way.
- **Excel:** S.No. is the first column — the customer's number, on its first row only, as the table shows it once; Customer Name and PI/Reference Number stay on every row, so the sheet can still be filtered by them. The operator's Excel: the PI's number on its first row. Total stays in the first column.
- Same in every Orders table: ORDERS, the four KPI lists and the Dashboard search's results.

#### Implemented

- `src/app/chromia/orders/orders-table.tsx` — the customer's row: S.No. cell (`data-order-sno`) then its name across the other columns; the PI's row: an empty S.No. cell (the operator's: the PI's number); a design's row: an empty S.No. cell.
- `src/lib/chromia/orders.ts` — `serialBlocks` (the rows in the table's order, one block per S.No.: a customer, or the operator's PI) replaces `groupedOrder`; `ORDER_EXPORT_COLUMNS` starts with S.No.; `orderExportMatrix` writes the number on each block's first row; `outlineNumber` removed (unused).
- `src/app/api/chromia/orders-export/route.ts` — the column bands in the new order; S.No. narrow.
- Tests (`tests/chromia/orders.test.ts`): S.No. on the customer's row and the operator's PI row, never a design's; the blocks for both shapes; the Excel for both shapes (1, '', 2).

#### Database

- None.

#### Verified

- **Browser** (test database, port 3003, tablet 768 × 1024; demo orders removed afterwards): ORDERS showed S.No. **1** Demo Tiles Pvt Ltd (2 PIs · 4 orders), **2** Demo Bharat Stone, **3** Bharat Granites, **4** Acme Tiles — each once on the customer's row; the PI rows ((i) PI-2026-102, (ii) PI-2026-101 …) and every design row ((a), (b), (c)) with an empty S.No. Scrolled sideways, the customer and PI names stay in view.
- **Excel** (from the same server): Completed Orders — S.No. 1, 2, '', 3, then Total; Pending Orders — 1, '', '' (PI-2026-101's three designs), 2, 3, then Total; Customer Name and PI on every row.
- **Tests:** typecheck clean; Vitest 757 in UTC and in IST; node tests 82; workflows 211 steps with the full audit after each; attendance 40 checks; audit 152 checks on the test database and 152 on the local one.

#### Main ERP notes

- Port the three files; no migration. Nothing to do on the data.

---

### Fix: Trimming — a slab first trimmed without design printing, sent to Trimming again

#### What was wrong (found by the audit on the local database, 7 Dec 2026)

- Slab 56789, entered while testing: added on the Trimming page **without design printing**, trimmed, graded (it became a Chromia slab), later dispatched, altered, recalibrated, and finally graded **C → Trimming** again.
- A slab has one Trimming record; a 2nd trimming reuses it (`openTrimmingRecord`, 21 Nov 2026), so this record stays marked "without design printing".
- **Downloads → Trimming Slabs KPI** (`trimmingPlaceSlabIds`, since 8 Nov) counted only records marked "production": the Dashboard showed **Trimming 1**, the Downloads KPI **0**.
- **The Trimming page's Current Status cards** had the same blind spot (`movedOn`): had such a slab's QC been corrected away from Trimming on Slab Records before its QC after trimming, it would have stayed in a Current card (e.g. Received from Trimming) while In Stock.
- Everything else already went by whether the record has a slab, not by how it was first entered: back from its 2nd trimming the slab carries its print (Received, QC Awaiting, not Available), and its QC opens its next pass like any slab.

#### Fixed

- `src/lib/chromia/server/repositories/trimming-repository.ts` — `trimmingPlaceSlabIds`: every record whose slab is in the Dashboard's Trimming place, whatever its source (a record with no slab yet is never there).
- `src/lib/chromia/trimming-board.ts` — `movedOn`: any record with a slab whose place is known, not only production ones.
- Tests: `tests/chromia/trimming-board.test.ts` (the slab's whole path on the board: out, back — Received not Available — corrected away, in no Current card; its 1st trimming still Reprinting Awaiting; the KPI query has no source filter). Workflow: 3 steps after the "Reprint after Trimming" slab is graded A → Stock — graded C → Trimming again (Ready, in the Downloads KPI), sent and received (Received, QC Awaiting, not Available), corrected to B → Stock (out of every Current card and the Trimming place).
- **Checked against the old code:** those steps fail there (the Downloads KPI 2 instead of 3; the slab left in Received after its correction), and pass with the fix.

#### Verified

- Local database: the audit's two Trimming checks now pass (Downloads Trimming Slabs KPI 1 = Dashboard Trimming 1) — **152 of 152**. No data was changed; slab 56789 is simply counted.
- Typecheck clean; Vitest 755 in UTC and in IST; node tests 82; workflows 211 steps with the full audit after each; attendance 40 checks; audit 152 checks on the test database.

#### Main ERP notes

- Port the two files; no migration. On production, `npm run audit:chromia` should pass; any slab in the same situation is counted in Downloads → Trimming Slabs from then on.

---

### Change #3: Arrange Orders — the existing orders put in their PI places, many at once

#### Requirement (as given, condensed)

> About 30+ existing design-wise orders belonging to 10–12 PIs. A proper editing option to update them to the Customer → PI/Reference Number → S.No. → Design structure and the latest Order Entry form logic: edit existing records, assign/correct Customer Names and PI/Reference Numbers, update S.No. values, rearrange designs under their PIs — without duplicate orders or lost data. All changes reflected in the grouped ORDERS table and the PI-based KPIs. Preserve all existing order details and functionality.

#### What was there

- Every order entered before change 2 has no PI. Its Edit (the Order Entry form, one order at a time) could add a PI — the order then took that PI's next S.No. — but S.No. itself could not be set, two orders could not swap numbers, and 30 orders meant 30 forms.
- Customer Names typed loosely (case, spaces) were already one customer in ORDERS (change 2), but stayed stored as typed.

#### Decisions taken (for the owner to confirm or change)

- **A screen of its own, "Arrange Orders (PI-wise)"** — a button on the ORDERS card (In-Charge and admins; only when there are orders). Every order in one list: Design Name (quantity · due date), Customer Name, PI/Reference Number, S.No., Status — the last three editable on the row, with the stored customers and PIs offered as you type.
- **Many at once:** tick orders, then set one **Customer Name** for all (each keeps its PI number, in the new customer's PI), one **PI/Reference Number** for all (those not in it yet take its next S.No.s in the list's order; those already in it keep theirs), or **Remove PI** (no PI, no S.No. — counted on its own again). Find by design, customer or PI; show "Orders that had no PI" (as they were when the page was opened) or "Orders changed here"; "Sort as ORDERS will show".
- **S.No. is typed** (a whole number 1–9999) or set with **"Number 1, 2, 3 …"** on a PI whose numbers have gaps or repeats (in its present order). A changed customer or PI gives the next free number there; a typed number is kept as typed.
- **Checked before saving, and again on the server:** a customer name is required; an order in a PI needs its S.No.; one S.No. twice in one PI is marked in red on both rows and Save stays off until fixed. Two orders can swap numbers in one save.
- **"How ORDERS will look"** — a preview of the grouping (Customer → PI → designs) as you arrange, before saving.
- **Saved in one transaction, or nothing:** only the changed orders are sent. If any of them was changed by someone else since the page was opened (or deleted), or a number is meanwhile held by another order of that PI, nothing is saved and it says which — reload and arrange again.
- **Only the place changes** — Customer Name, PI, S.No. Every other value of an order (design, quantity, dates, delivery, printing, remarks, photos) is untouched; no order is created or removed.
- **A PI's stored spelling** becomes the one typed here (the PI is still matched by customer + number in any case or spacing). **A PI counts on from its highest S.No.** after arranging — so after moving its last design away, the next order entered in it takes that number again (unlike a delete on the form, whose number is never given again).
- **Audit log:** one UPDATE row per order arranged, with its place before and after (`arranged: true`).
- **The Chromia Operator cannot arrange** — no button, the page says so, and the server refuses a request sent without the screen.
- ORDERS, the Completed / Pending KPIs (per Customer + PI) and their lists count the new places as soon as it is saved; a warning if the page is left with unsaved changes.

#### Implemented

- `src/lib/chromia/order-arrange.ts` (new) — the rules, shared by the screen and the server: what a PI is (`piKeyOf`), next S.No., one order's or many orders' new place, Remove PI, "Number 1, 2, 3 …", what stops a save (`arrangeProblems`), what is stored, the request's shape.
- `src/lib/chromia/server/repositories/order-repository.ts` — `applyArrangement`: locks the orders, refuses changed or deleted ones, creates or re-spells the PIs, checks every PI's S.No.s with the database's orders, clears the moving orders' places first (so numbers can swap), writes the new places, sets each touched PI's counter to its highest S.No. `OrderRow` carries `updatedAt` (the version).
- `src/lib/chromia/server/actions/order-arrange.ts` (new) — `arrangeOrdersAction`: the access check, the request read and checked, the transaction with its audit rows, ORDERS refreshed.
- `src/app/chromia/orders/arrange/page.tsx`, `arrange-orders.tsx` (new) — the screen. `src/app/chromia/orders/page.tsx` — the button. `src/lib/chromia/constants/app.ts` — the route.
- Tests: `tests/chromia/order-arrange.test.ts` (14: the rules; the operator refused by save and page; one transaction with audit rows; version check, locks, swaps, counter; only changed orders sent). `tests/chromia/orders.test.ts` — the new files counted as Orders code (they touch only orders, their PIs and the audit log). Workflow: 12 steps on the test database — five orders without a PI, three given PI-A with S.No. 1–3 and a customer corrected (KPIs −2), a swap, a move to a new PI-B, a form order in PI-A taking the next number, a held S.No. refused, a repeat in one save refused, a stale order refused, the operator refused, a customer move making that customer's own PI, Remove PI (KPIs +1), 9 audit rows, still six orders, cleaned up.

#### Database

- None — the PI table and the order's PI and S.No. from change 2.

#### Verified

- **Browser** (test database, port 3003, tablet 768 × 1024; demo orders removed afterwards): bulk PI "BS/78" gave three Demo Bharat Stone orders S.No. 1, 2, 3; bulk Customer corrected "demo tiles pvt ltd " to Demo Tiles Pvt Ltd; two orders added to PI-2026-101 took 4 and 5; swapping Calacatta Gold 1 ↔ 5 showed the repeat on both rows in between and kept Save off until both were changed. "Save 6 changes" → "Saved — 6 orders arranged, now in 2 PIs." The database: BS/78 counter 3, PI-2026-101 holding 1–5, 6 audit rows. ORDERS grouped them; Completed 3 / Pending 3.
- **Tests:** typecheck clean; Vitest 772 in UTC and in IST; node tests 82; workflows 223 steps with the full audit after each; attendance 40 checks; audit 152 checks on the test database (also with the arranged demo data) and 152 on the local one.

#### Main ERP notes

- Port the new files and the three changed ones (`order-repository.ts`, `orders/page.tsx`, `constants/app.ts`); no migration. On production: Orders → **Arrange Orders (PI-wise)** → tick a PI's designs → PI/Reference Number for the selected → check the S.No.s and the preview → Save; repeat per PI, or arrange all and save once.

---

### Change #4: ORDERS table — a professional, bordered layout

#### Requirement (as given, condensed)

> Make the ORDERS table professional and readable: visible borders between every row and column, a spreadsheet-like layout; consistent border colour, thickness, padding and alignment; Customer and PI grouping rows clearly distinct from design rows; a clean header with clear column separation; consistent row heights; subtle alternate row backgrounds; smooth horizontal scrolling with the column borders visible while scrolling. Keep the grouping, search, data, editing and tablet layout. Do not change business logic or data structure.

#### What was there

- The shared `dataTable` look: horizontal lines only, no column lines, a light header; Customer and PI rows told apart mostly by text weight.

#### Decisions taken (for the owner to confirm or change)

- **Every cell ruled** on its right and bottom in one grey (`--line-strong`), 1 px; the header 2 px below, the Total row 2 px above. Separate borders, not collapsed, so the lines stay with their cells while the table scrolls sideways under the sticky Customer and PI names.
- **Header:** light grey, dark uppercase labels, one line each. Numbers (S.No., Quantity of Slabs, Thickness) right-aligned or centred, header and cells alike.
- **Customer row:** brand tint, taller, a brand bar beside its S.No.; **PI row:** a lighter tint, indented; **designs:** white and pale grey by turns within each PI, a highlight on hover.
- One padding for every cell; Remarks wraps within a set width, so rows keep one height.
- The styles live in one file, used by ORDERS, the KPI lists and Arrange Orders alike. Nothing else changes: same columns, rows, grouping, search, Edit / Delete, Excel.

#### Implemented

- `src/app/chromia/orders/table-style.ts` (new) — the cell, header, Total and row styles.
- `src/app/chromia/orders/orders-table.tsx` — uses them; the table `border-separate border-spacing-0`, its scroller `overscroll-x-contain`.
- Tests (`tests/chromia/orders.test.ts`): every cell drawn with the shared styles (none left unruled), the group and design rows' looks, numbers to the right.

#### Database

- None.

#### Verified

- **Browser** (test database, tablet 768 × 1024 and 1280 px): every row and column bordered; scrolled sideways, the column lines move with their cells and the Customer / PI names stay in view; header grey, groups tinted, designs striped, Total row ruled above; Edit and Delete as before.
- **Tests:** as change 3 (run together).

#### Main ERP notes

- Port the two files; no migration.
