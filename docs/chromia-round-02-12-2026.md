# Chromia ERP — change round of 02 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `main` at `aa894ac` (the 30 Nov round), on branch `chromia-round-02-12-2026`; pushed straight to `main`.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Stockyard: Stock Outcome on any past date up to today (IST); Stock Date = Production Date for new and existing records, and in the In Stock Excel | Done |
| 2 | Complete editing: every outcome date (Dispatch, Approved, Sample Cutting) editable, Stock Date shown; Slab Records Edit changes any outcome of a dispatched, approved or cut slab, plus Outcome after QC | Done |
| 3 | Orders Dashboard: Total Printing Completed and Total Not Printing, counting slabs, clickable with drill-downs and Excel, for operators and higher roles | Done |
| 4 | Orders: Printing Completed? No by default (new and existing orders, migration 0015); Printing Status in green or red, on screen and in Excel; updated at once on Edit | Done |
| 5 | The 17 Recalibration and Trimming KPIs, final definitions: totals of slabs once and transactions; Ready any attempt; Received only until QC; one card per slab; corrected-away outcomes excluded | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Stockyard — Historical Stock Outcome Dates and Stock Date = Production Date

#### Requirement (as given)

> **Stock Outcome – historical date selection.** On the Stockyard, when a Stock Outcome is chosen and the slab is sent on, the operator may pick any past date up to and including today on the calendar, validated in IST; every date after today is disabled (on 02 Dec 2026, any date on or before 02 Dec 2026). Slabs produced and stored in February 2026 may have been dispatched long ago and are only being updated now.
>
> **Production Date = Stock Date (mandatory correction).** The Stock Date always defaults to the slab's Production Date — for new records, and corrected in every existing record where it differs (very important). Production Date is not shown on the Stockyard page, but the downloaded Excel's Stock Date column must show the correct Production Date. Verify across all Stockyard workflows, existing records and Excel downloads; preserve everything else.

#### What was there (analysed first)

- **The calendar already stopped at today in IST**, and the server already refused a future date (`stockOutcomeSchema`, `stockyardToday`). The cap was not the problem.
- **The calendar's earliest day was the slab's Stock Date**, a rule that a slab cannot leave the rack before it was put there. The Stockyard Edit form and both services apply the same floor.
- **The Stock Date was never the Production Date.** It was the moment the QC save happened (`recordStock`: `input.stockDate ?? new Date()`), the date in the register's outcome column on Import, or the alteration's date on Alter From Dispatched. A slab produced in February and graded or imported today got today's Stock Date, so its Stock Outcome could only be dated today. That was the real blocker.
- **Every existing stock entry was wrong:** 1 of 1 on the local database and 7 of 7 on the test database had a Stock Date different from the Production Date.
- **The In Stock download had no Stock Date column.** Its date column is Production Date. Days in Stock on the Stockyard counted from the wrong Stock Date.

#### Decisions taken (for the owner to confirm or change)

- **Stock Date = Production Date, always:**
  - on every new stock entry: graded into stock at QC, Import, and Alter From Dispatched back to In Stock;
  - when the Production Date is corrected (Slab Records, Stockyard, Recalibration or Trimming Edit), the slab's stock entries move with it.
  - The STOCKED event and the putaway movement in the slab's history keep the moment they were actually recorded.
- **The Stock Outcome calendar runs from the Production Date to today (IST).** Any past day from the day the slab was produced can be picked, so February dates work for a February slab. A day before the Production Date stays refused: a slab cannot be dispatched, approved or cut before it was made. The message now says so: "The date cannot be before slab 760210's Production Date (10 Feb 2026)". The same applies to the Stockyard Edit's Stock Outcome date.
- **Existing records corrected by migration `0014_stock_date_is_production_date`:** every stock entry, open or released, now has its slab's Production Date as Stock Date. Only the Stock Date changes; release dates, outcomes and history are untouched.
- **The In Stock Excel gets a Stock Date column** right after Production Date. It is read from the stored stock entry, not copied from the Production Date, so the file shows the corrected database value.
- **Days in Stock** on the Stockyard now counts from the Production Date (a slab produced 10 Feb read 295 days on 2 Dec).

#### Implemented

- `src/lib/chromia/server/services/disposition-service.ts` — `recordStock` writes `slab.receivedDate` as the Stock Date; event and movement keep the recorded moment.
- `src/lib/chromia/server/services/dispatched-alter-service.ts`, `import-service.ts` — the same rule.
- `src/lib/chromia/server/services/slab-record-service.ts` — a corrected Production Date moves the slab's Stock Dates.
- `src/lib/chromia/server/services/stockyard-service.ts`, `stockyard-edit-service.ts`, `server/actions/stockyard-edit.ts` — the date floor message names the Production Date.
- `src/app/chromia/stockyard/stock-outcome-form.tsx`, `src/lib/chromia/constants/stock-outcomes.ts` — comments (the calendar code itself was already right: `max={today}`, `min={stockedOn}`).
- `src/lib/chromia/download-reports.ts`, `server/repositories/export-repository.ts` — the In Stock report's Stock Date column (the Approved report's date is read the same way as before).
- `src/lib/chromia/server/audit/consistency.ts` — new checks: every Stock Date is its slab's Production Date, and the In Stock download's Stock Date equals its Production Date. The In Stock Current Status check now finds its column by name.
- `prisma/migrations/0014_stock_date_is_production_date/migration.sql` — the correction of existing records.
- Tests: `tests/chromia/stock-date.test.ts` (new, 9 tests); `download-reports` and `dispatched-alter` tests updated. Workflow: a slab produced 10 Feb 2026 graded A → Stock (Stock Date 10 Feb); a Stock Outcome before its Production Date or after today refused; dispatched with the date 15 Feb 2026; another slab's Production Date corrected 12 → 11 Feb, and its Stock Date followed.

#### Database

- **Migration `0014_stock_date_is_production_date`** (data only, no schema change), applied to the local database (1 row corrected) and the test database (7 rows).
- **Backups taken first:**
  - `db-backups/chromia_erp-before-0014-2026-12-02.dump`
  - `db-backups/chromia_erp_test-before-0014-2026-12-02.dump`
- One test-database slab was already released before its Production Date (old test data); the migration leaves its release date as recorded.

#### Verified

- **Browser (test database, tablet 768 × 1024, demo slab removed afterwards):**
  - Stockyard, slab 760210 produced 10 Feb 2026: the Stock Outcome calendar ran from 2026-02-10 to 2026-12-02. 3 Dec 2026 failed the form's own check and 20 Feb 2026 passed. Days in Stock read 295.
  - Dispatch on 20 Feb 2026 → Dispatched shows Dispatch Date 20 Feb 2026, Production Date 10 Feb 2026.
  - In Stock Excel (downloaded): columns S.No., Production Date, **Stock Date**, Batch No. …; every row's Stock Date equal to its Production Date, including the two older test slabs the migration corrected from 27 Oct to 28 Oct 2026.
- **Tests:** typecheck clean; Vitest 720 (UTC and IST); node tests 81; workflows 148 steps, the full audit after each; attendance 40; audit 114 checks (test and local databases).

#### Main ERP notes

- Port the files above and **run migration 0014 on the production database (backup first)**. It corrects every stock entry there.
- After the port, on the Stockyard, a slab produced months ago must offer every day from its Production Date to today, and the In Stock Excel's Stock Date must equal Production Date on every row.

---

### Change #2: Complete Editing Across Stockyard and Slab Records

#### Requirement (as given)

> **Complete date editing in Stockyard outcomes.** Edit on slabs under Stock, Dispatched, Sample Cutting, Approved Slabs, etc. must offer every corresponding date — Stock Date, Dispatched Date, Sample Cutting Date, Approved Date and the other outcome dates. Example: dispatched on 1 March 2026 but recorded as 7 March 2026 — the operator corrects it.
>
> **Complete outcome editing in Slab Records.** Edit from Slab Records must change the slab's whole workflow outcome, not just basic details — e.g. a slab now Dispatched (after Stock) changed to Stock, Recalibration, Trimming (Grade C) or any other valid outcome.
>
> Every field, date, dropdown and outcome; corrections write the real records and synchronise across Stockyard, Slab Records, dashboards, KPIs, reports and Excel; counts and Current Status recalculated; full history and integrity preserved; for authorised operators and tablet-friendly. **Edit must mean complete editing** — audit the existing Edit and add what is missing without breaking workflows or permissions.

#### What was there (audited first)

| Where | Could edit | Missing |
|---|---|---|
| Stockyard → Edit (In Stock, Sent From Stock) | Entry fields, Grade A/B, Stock Outcome and its date | Only while the slab left **through its own stock entry**; otherwise "no longer the Stockyard's" |
| Dispatched → Edit | Entry fields, Alter From Dispatched (In Stock / Recalibration + date) | **No Dispatch Date at all** — the owner's example could not be corrected |
| Approved Slabs → Edit | Entry fields, grade | **No Approved Date** |
| Slab cut for samples at QC (B → Sample Cutting) | — | **Its Sample Cutting Date nowhere** |
| Slab Records → Edit | Entry fields; QC grade and outcome of a slab still where its QC put it | **Refused** for a dispatched slab ("it has left the plant") and a slab cut from the rack (CHR-1, 20 Oct) |
| Stock Date | — | Is the Production Date since change 1 of this round; not shown on Edit |

#### Decisions taken (for the owner to confirm or change)

- **Every outcome date is editable**, whether or not the slab left through stock:
  - Dispatched → Edit: **Dispatch Date**;
  - Approved Slabs → Edit: **Approved Date**;
  - Slab Records → Edit: **Sample Cutting Date** (and the others).
  - The date is moved on every record that carries it: the dispatch or cut, and the stock release.
  - It must be **from the Production Date to today (IST)**; empty is refused.
  - The slab's history gets "Dispatch Date corrected from 07 Mar 2026 to 01 Mar 2026".
- **Stock Date** is shown on the Edit forms, read-only, as "always the Production Date — change the Production Date to change it" (change 1's rule). Correcting the Production Date moves it.
- **Slab Records Edit changes any outcome:**
  - A dispatched, approved or cut slab's **QC grade and outcome can be changed** — Dispatched → Stock, Recalibration, Trimming (Grade C), Sample Cutting. What came after this pass's QC (the dispatch, the stock release, the cut) is undone first, and named in the slab's history ("…; dispatch of 2026-03-01 undone"). Then the slab is graded afresh, and every count, Current Status, report and Excel follows from the records.
  - **Only a written-off slab stays refused**: its end belongs to the Recalibration page, after five trips.
- **New "Outcome after QC" part on Slab Records Edit** (slabs in stock or that have left):
  - through stock: **Stock Outcome** (In Stock / Dispatched / Approved / Sample Cutting) **and its date** — the Stockyard's own correction;
  - not through stock: **its date** only. To move it elsewhere, change the QC Report.
  - **One of QC Report or Outcome after QC per save**, so the two can never contradict each other.
- **No accidental undo (CHR-1 kept closed).** A QC re-saved unchanged is never a re-grade:
  - the Edit path shows the QC's **own** outcome (e.g. Grade A → Stock) for a slab that has left, not "Dispatched";
  - an old saved outcome the grade's list cannot show (A → Dispatch) is compared as the one it does show.
  - So correcting a thickness never undoes a dispatch.
  - When the QC can be changed, the Edit page says what a change would undo ("Now Dispatched — Dispatch Date 01 Mar 2026. Changing the grade or outcome below undoes that…").
- **Permissions unchanged.** The Chromia Operator has the same Edit buttons and now the complete editing behind them. Delete stays as before (hidden for the operator).

#### Implemented

- `src/lib/chromia/server/services/stockyard-edit-service.ts` — `loadOutcomeDate`, `correctOutcomeDate`; the Stockyard's same-outcome date change now uses it.
- `src/lib/chromia/constants/stock-outcomes.ts` — `OUTCOME_DATE_LABELS`.
- `src/app/chromia/stockyard/edit-props.ts`, `slab-edit-form.tsx`, `server/actions/stockyard-edit.ts` — the outcome date (Dispatched / Approved / Stockyard) and the Stock Date display.
- `src/lib/chromia/qc-correction.ts` — only a write-off refused.
- `src/lib/chromia/server/services/intake-outcome-service.ts` — the reset undoes this pass's dispatch and names what it undid.
- `src/app/chromia/operator/page.tsx`, `entry-form.tsx`, `server/actions/operator.ts`:
  - the QC's own outcome on the Edit path, and the "Now …" note;
  - Outcome after QC;
  - no-accidental-undo comparison;
  - one change per save, checked before anything is written.
- Tests:
  - `tests/chromia/complete-editing.test.ts` (new, 7 tests);
  - `tests/chromiaQcCorrection.test.ts` updated from "refused" to the new rule;
  - `slab-claims.test.ts` (the fake database gains `findMany`).
- Workflow: 16 new or changed steps:
  - your example (7 Mar → 1 Mar, on the dispatch and the stock release);
  - before-Production-Date and empty dates refused;
  - a thickness corrected on a dispatched slab, and an old A → Dispatch re-saved as shown — the dispatch stays;
  - Dispatched → Trimming (Grade C) and Dispatched → Stock (Grade B), with the undone dispatch in the history;
  - Outcome after QC In Stock → Approved (10 Mar), then its date 10 → 9 Mar from Slab Records and 9 → 8 Mar from Approved Slabs Edit;
  - QC and outcome changed together refused;
  - a slab cut at QC: Sample Cutting Date set to 5 Mar, and an earlier date refused;
  - a slab cut from the rack: QC changed on purpose (B → Stock), the cut undone.

#### Database

None (no schema change, no migration). Corrections write the existing dispatch, sample-cutting, stock-entry, grade and event records.

#### Verified

- **Browser, tablet 768 × 1024, logged in as the Chromia Operator (test database; demo slabs removed afterwards):**
  - Dispatched → Edit of 770301 (produced 1 Mar, recorded dispatched 7 Mar): Stock Date shown 01-03-2026 (read-only); the Dispatch Date part limited to 2026-03-01 … 2026-12-02. Changed to 1 Mar → Update Slab → Dispatched shows 01 Mar 2026. No Delete in the row (operator).
  - Slab Records → Edit of 770301: "Now Dispatched — Dispatch Date 01 Mar 2026…" note; QC shown as Grade A → Stock; Outcome after QC Dispatched / 01-03-2026. Grade C → Trimming → Save Entry → Slab Records: Grade C · Trimming · "Ready for Trimming"; gone from Dispatched; on Trimming.
  - Slab Records → Edit of 770303 (cut at QC): Outcome after QC shows its Sample Cutting Date only. Set to 5 Mar → Downloads → Sample Cutting shows 05 Mar 2026.
- **Tests:** typecheck clean; Vitest 727 (UTC and IST); node tests 82; workflows 164 steps, the full audit after each; attendance 40; audit 114 checks (test and local databases).

#### Main ERP notes

- Port the files above; no migration.
- After the port, as chromia@:
  - Dispatched → Edit → correct a Dispatch Date;
  - Slab Records → Edit on a dispatched slab → Grade C → Trimming. Dispatched drops by one and Trimming rises by one.

---

### Change #3: Orders Dashboard — Total Printing Completed and Total Not Printing

#### Requirement (as given)

> Add two KPIs to the Orders Dashboard, for Chromia Operators and higher-level users alike: **Total Printing Completed** and **Total Not Printing**. **Both count the number of slabs.**
>
> - **Total Printing Completed:** every Completed Order (dispatched) counts automatically, plus every Pending Order (no Actual Delivery Date) already marked Printing Completed; no order counted twice.
> - **Total Not Printing:** every order not yet marked Printing Completed, pending orders with printing still incomplete included.
>
> Accurate and dynamic for both roles; both clickable, with drill-down tables of exactly the orders counted; in step with Printing Status and Delivery Status. Keep the existing Dashboard, permissions and the tablet UI. Verify every combination of Pending/Completed and Printing Completed/Not Completed — no wrong counts or double counting.

#### What was there (analysed first)

- Two KPIs, Total Completed Orders (an Actual Delivery Date) and Total Pending Orders (none), each counting **orders**. Each opens its orders, with a Total of Quantity of Slabs row and an Excel download.
- The Chromia Operator sees both without Customer Name and Order Initiated By.
- Printing Completed? is a stored Yes / No / not chosen, shown as the Printing Status column. Nothing tied it to the Delivery Status, so a delivered order could still read "Printing NOT Completed".

#### Decisions taken (for the owner to confirm or change)

- **The rule (`printingKpiOf`), every order in exactly one KPI:**

  | Delivery Status | Printing Completed? | KPI |
  |---|---|---|
  | Completed (Actual Delivery Date) | Yes / No / not chosen | Total Printing Completed |
  | Pending | Yes | Total Printing Completed |
  | Pending | No / not chosen | Total Not Printing |

- **Both count slabs:** the Quantity of Slabs of their orders added up. The card shows "slabs · N orders" under the number. An order with no quantity is listed but adds no slabs.
- **Drill-downs:** a click opens exactly those orders (title "Printing Completed — 19 slabs"), with the Total row equal to the card and an Excel download (`chromia-printed-orders_…`, `chromia-not-printed-orders_…`). Both roles get the same lists; the operator's still have no Customer Name or Order Initiated By, and Delete stays the higher roles'.
- **Printing Status shown in step with the KPI:** a Completed Order reads "Printing Completed" in every table and Excel, since it was dispatched. A pending order shows its own choice. The stored choice and the form are unchanged.
- **Layout:** four cards, two a row on a tablet and four from a laptop up (1280 px).

#### Implemented

- `src/lib/chromia/orders.ts` — `printed` / `notPrinted` views, `printingKpiOf`, `printingShownOf`, file names.
- `src/lib/chromia/server/repositories/order-repository.ts` — `PRINTING_WHERE` (the rule as a query); `listOrdersInView` for all four; `countOrders` adds the slab sums and order counts.
- `src/app/chromia/orders/page.tsx` — the two cards and their lists; `orders-table.tsx` and the Excel show `printingShownOf`; `api/chromia/orders-export/route.ts` takes the two views.
- `src/lib/chromia/server/audit/consistency.ts` — 10 Orders checks:
  - each card equals its rows (slabs or orders);
  - Printing Completed + Not Printing = every order's slabs, and every order once;
  - each list's rows follow the rule;
  - every Completed Order is Printing Completed.
- Tests:
  - `tests/chromia/orders-printing.test.ts` (new, 11 tests: all six combinations, no double counting, the slab sums, the shown status, the query and the page);
  - `orders.test.ts` updated: the four cards, the list title, and the audit allowed to read orders.
- Workflow, 8 steps on real orders:
  - six orders, one per combination (1…6 slabs): Printing Completed +10 slabs (4 orders), Not Printing +11 (2);
  - as the Chromia Operator: Pending No → Yes (+5 / −5), then an Actual Delivery Date on a "not chosen" order (+6 / −6, Completed +1);
  - as admin: Yes → No (−4 / +4); a completed Yes order's delivery date cleared (stays Printing Completed); a completed No order's cleared (−2 / +2); a quantity 3 → 30 (+27);
  - then all deleted, every KPI back where it was.

#### Database

None (computed from `chromia_order`).

#### Verified

- **Browser, tablet 768 × 1024, test database (3 demo orders, removed afterwards):**
  - **As the Chromia Operator:** four cards, two a row — Completed 2, Pending 3, Printing Completed **19 slabs · 3 orders**, Not Printing **5 slabs · 2 orders**.
  - The Printing Completed list held the 3 orders with Total 19, every row "Printing Completed" (the delivered order marked No included), and no customer columns.
  - The Not Printing Excel held its 2 orders, Total 5.
  - **As admin:** the same numbers, with Customer Name, Order Initiated By and Delete.
- **Tests:** typecheck clean; Vitest 738 (UTC and IST); node tests 82; workflows 172 steps, the full audit after each; attendance 40; audit 124 checks (test and local databases).

#### Main ERP notes

- Port the files above; no migration.
- After the port, as chromia@ and as an in-charge: the Orders Dashboard shows four cards, and Total Printing Completed + Total Not Printing = the Total of Quantity of Slabs of every order.

---

### Change #4: Orders — Printing Status No by Default, Green or Red

#### Requirement (as given)

> 1. **Default:** every order row shows "Printing NOT Completed" in the Printing Status column by default.
> 2. **Dynamic update:** when an operator edits an order, changes Printing Completed? from No to Yes and updates it, the row immediately shows "Printing Completed".
> 3. **Colours:** Printing NOT Completed — the entire text red; Printing Completed — the entire text green.
> 4. **Existing records:** apply this to every existing order: Yes green; No or unset "Printing NOT Completed" in red.
>
> Synchronised between the Edit form, the Orders table, the Dashboard KPIs and the database; not hard-coded; role-based permissions kept; working for operators and higher roles.

#### What was there (analysed first)

- Printing Completed? was stored as Yes (true), No (false) or **unset (null)**. The form offered "Select" for unset, and its Clear button reset it to unset.
- The column showed "Printing Completed" in plain text, or "Printing **NOT** Completed" with only NOT in red. An unset order showed "—" (blank in Excel).
- Since change 3, a Completed Order counts, and shows, as Printing Completed.

#### Decisions taken (for the owner to confirm or change)

- **No is the default, in the database too.** Printing Completed? is now always Yes or No:
  - the form opens on No (the "Select" choice is gone), for new orders and for any order opened that has no choice;
  - a save without Yes stores No;
  - the column's database default is No;
  - **migration 0015** set every existing unset order to No.
  - So "Printing NOT Completed" is what the data says, not just a label.
- **Colours:** the whole text, bold — "Printing Completed" green, "Printing NOT Completed" red (the status palette's done and waste) — in every Orders table and **in the Excel** too.
- **No Clear button on Printing Completed?** It has only Yes and No now; to undo a Yes, choose No. The other order fields keep their Clear.
- **A Completed (delivered) order stays green** ("Printing Completed"), as decided in change 3: delivered means printed, and the Printing Completed KPI counts it. Its stored Yes/No is still shown and edited on its form.
- Nothing else changed: the KPIs read the same stored value (No and unset were already "Not Printing"), and permissions are as before.

#### Implemented

- `src/lib/chromia/orders.ts` — unset reads and saves as No (`printingChoiceOf`, `printingStatusLabel`, `printingShownOf`, the form parser); `PRINTING_STATUS_COLORS`.
- `src/app/chromia/orders/orders-table.tsx` — the whole text green or red.
- `src/app/chromia/orders/order-form.tsx` — No by default, Yes / No only.
- `src/lib/chromia/server/exports/sheet.ts` (a column's text coloured by value) and `api/chromia/orders-export/route.ts` — the same colours in the Excel.
- `prisma/schema.prisma` and **migration `0015_order_printing_default_no`** — default No; existing unset orders set to No.
- `src/lib/chromia/server/audit/consistency.ts` — every order has Yes or No.
- Tests: `orders-printing.test.ts` (3 new), plus `orders` and `field-clearing` updated to the new default. Workflow:
  - a new order with nothing chosen → stored No, row "Printing NOT Completed", Not Printing +7 slabs;
  - the Chromia Operator: No → Yes → stored Yes, row "Printing Completed", the KPIs move; then Yes → No;
  - an order's optional fields emptied → Printing Completed? No.

#### Database

- **Migration `0015_order_printing_default_no`:** the default No on `printing_completed`, and every existing NULL set to No. Applied to the local and test databases; `prisma migrate diff` shows no drift.
- **Backups taken first:**
  - `db-backups/chromia_erp-before-0015-2026-12-02.dump`
  - `db-backups/chromia_erp_test-before-0015-2026-12-02.dump`

#### Verified

- **Browser, tablet 768 × 1024, as the Chromia Operator (test database):**
  - ORDERS — "Open order" (pending, had no choice) read **Printing NOT Completed** in red (rgb 220, 38, 38); "Astral Mist Veins" (completed) read **Printing Completed** in green (rgb 22, 163, 74).
  - "Open order" → Edit: Printing Completed? opened on **No** (Yes / No only). Set to Yes → Update Delivery Status → back on Orders at once with the row **Printing Completed** in green, Total Printing Completed 2 orders, Not Printing 0. Re-opened, the form showed Yes; set back to No.
  - Excel: the Printing Completed download carries the green font, and the Not Printing download "Printing NOT Completed" in the red font.
- **Tests:** typecheck clean; Vitest 741 (UTC and IST); node tests 82; workflows 176 steps, the full audit after each; attendance 40; audit 125 checks (test and local databases).

#### Main ERP notes

- Port the files above and **run migration 0015 on the production database (backup first)**. It sets every order with no Printing Completed? choice to No.
- After the port: every order reads green or red, and none reads "—".

---

### Change #5: The 17 Recalibration and Trimming KPIs — Final Definitions

#### Requirement (as given)

> The final clarification of all 17 KPIs. Audit the implementation, the recorded data, the queries and the logic; follow the definitions exactly; leave what is already correct.
>
> - **Recalibration Overall:**
>   - Total Recalibrated = each slab once, ever graded C → Recalibration, whatever became of it, except a slab corrected to another outcome on Slab Records Edit;
>   - Total Sent / Total Received = every Sent / Received Date, transactions not slabs (4 slabs sent once + 1 sent 5 times = 9);
>   - Total Pending = Sent − Received.
> - **Recalibration Current:**
>   - Ready = slabs waiting to be sent, the next attempt included ("Need 2nd Time Recalibration");
>   - Sent = out now, any attempt;
>   - **Received = received and not reprinted, or reprinted and QC awaiting — out once its QC is done**, to Stock / Trimming / Rejected / Ready;
>   - Available = Received − reprinted;
>   - Rejected = rejected slabs, in no other active card.
> - **Trimming:** the same principles; Total Trimming each slab once (a mistaken Trimming corrected away excluded); Sent / Received transactions; Pending; Ready; Sent; **Received from Trimming without slabs whose QC is done**; Available = Received − reprinted.
> - Historical counts are transactions; current cards are unique slabs in their latest stage. Audit the stored data. Edits, clears and deletes recalculate. Every attempt is supported, and all 17 KPIs, drill-downs, Current Status, Slab Records, reports and Excel stay in step.

#### What was there (audited first — the code and the stored records)

| KPI | Before | Final definition | Action |
|---|---|---|---|
| Total Recalibrated | every recalibration **record** (a slab with 5 attempts = 5) | each **slab** once | **corrected** |
| Total Sent / Received / Pending | transactions; Sent − Received | same | kept |
| Ready for Recalibration | the **first** send only; a slab waiting for its 2nd–5th send was in **no** card | any attempt | **corrected** |
| Sent for Recalibration | out now, any attempt | same | kept |
| Received from Recalibration | every slab **ever** received, kept for good (1 Dec, change 7) | back and its QC not done (reprinted or not) | **corrected** |
| Available after Recalibration | latest receipt not reprinted | same | kept |
| Rejected Slabs | rejected, not reprinted since | same — but it was **also** counted in Received | **corrected** (via Received) |
| Total Trimming (was "Total Trimmed") | every trimming **attempt** | each **slab** once, mistaken entries out | **corrected** |
| Trimming Sent / Received / Pending | transactions | same | kept |
| Ready / Sent for Trimming | by the latest attempt | same; a slab corrected out of Trimming must leave them | **corrected** |
| Received from Trimming | every slab **ever** received (1 Dec, change 7) | back and its QC after trimming not done | **corrected** |
| Available after Trimming | one row per unprocessed receipt, any attempt | received and not reprinted | **corrected** |

**The stored data**, read before any change:
- **Local database:** Received from Recalibration showed 2, but one of them, slab 567, is a Rejected Slab and was counted in Received **and** Rejected. The other, 76788, is reprinted and awaiting QC, which is correct.
- **Test database:** Received showed 1, but that slab (900501) had finished its QC and was in stock. Total Recalibrated showed 2 for a single slab sent twice.
- No Trimming records existed yet.

**Mistaken outcomes:**
- A C → Recalibration corrected on Slab Records Edit before its trip came back has no trip left (the correction removes it), so it already dropped out of the history counts.
- A C → Trimming corrected away kept its Trimming record. It was hidden only when never QC'd: a slab corrected away **while out at trimming** vanished with its real send, and one whose **2nd** trimming was corrected lost its 1st.

#### Decisions taken (for the owner to confirm or change)

- **Received from Recalibration** = the slab's latest receipt is **back and not reprinted**, or **reprinted with its QC awaiting** (`awaitingQcAfterReprint`). The QC Report takes it out:
  - A / B → Stock, Sample Cutting …;
  - C → Trimming → Ready for Trimming;
  - C → Recalibration → **Ready** for the next attempt.
  - SENT TO Trimming / Reject takes it out too.
  - A Rejected Slab later reprinted from Slab Entry is **new production**, not "Received" again.
- **Each slab in one card:** Ready, Sent, Received and Rejected never share a slab. Available is the part of Received not yet reprinted.
- **SENT TO** is offered on Ready (any attempt now) and on Received slabs **not yet reprinted**. A reprinted slab's QC decides where it goes, so its SENT TO shows "—".
- **Trimming has no reprint apart from its QC:** the QC after trimming opens the slab's next pass and grades it in one save. So a trimmed slab is never "reprinted, QC awaiting", and **Available after Trimming equals Received from Trimming**. They differ only if a separate reprint step is added to Trimming, which this change does not invent.
- **A slab corrected out of Trimming on Slab Records:**
  - a trimming **never sent** was a mistaken entry: it counts nowhere and the record stays out of the table;
  - a trimming that **was sent** happened: its send and receipt stay in Total Sent / Received, and the slab stays in Total Trimming and in Trimming Records (reading where it is now), but **in no Current card**.
- **The "Total Trimmed Slabs" card is now "Total Trimming Slabs"**, your wording.
- **No data was changed.** Every KPI is computed from the saved trips and attempts, and the excess and missing records were rules, not bad rows. Edits, clears and deletes recalculate at once.

#### Implemented

- `src/lib/chromia/recalibration-board.ts`:
  - Total Recalibrated per slab (`recalibratedSlab`); Ready any attempt;
  - Received = back or reprinted, QC awaiting (`awaitingQcAfterReprint`);
  - `sentToPositionOf`; one slab per card.
- `src/lib/chromia/server/services/recalibration-sent-to-service.ts`, `src/app/chromia/recalibrations/page.tsx` — SENT TO by `sentToPositionOf`; the card hints.
- `src/lib/chromia/trimming-board.ts`:
  - Total Trimming per slab;
  - `movedOn` / `countedAttempts` (mistaken entries out; corrected slabs out of the Current cards);
  - Received / Available = back, QC after trimming not done.
- `src/lib/chromia/server/repositories/trimming-repository.ts` — a corrected-away slab with a real trimming keeps its row. `src/app/chromia/trimming/page.tsx` — the card hints.
- `src/lib/chromia/server/audit/consistency.ts` — every definition checked against the data independently:
  - Recalibrated = slabs with a record; Sent / Received = every date;
  - Ready = every slab waiting; Received = back + reprinted awaiting QC; Available = Received − reprinted;
  - no slab in two cards; no QC-done slab in Received; Tracking waiting = Ready;
  - the Trimming equivalents, and no corrected-away slab in a Trimming Current card.
- Tests:
  - `recalibration-board.test.ts` — the final definitions, your example (5 slabs, 4 sent once and 1 sent 5 times → Recalibrated 5, Sent 9, Received 9), Received until QC then to Stock / Trimming / Ready / Rejected, all five attempts;
  - `recalibration-sent-to.test.ts`;
  - `trimming-board.test.ts` — the final definitions and the corrected-away cases.
- Workflow: every step's expected movements updated to the final definitions, plus new steps on real records:
  - a slab back after its 2nd trip reprinted, then condemned again → out of Received, into Ready as "Need 3rd Time Recalibration";
  - another reprinted, then QC C → Trimming → out of Received and Available;
  - a slab graded C → Recalibration by mistake, corrected to B → Stock → Total Recalibrated −1, Ready −1;
  - a C → Trimming by mistake corrected before sending → Total Trimming −1, Ready −1;
  - a slab corrected out of Trimming while out → its send stays counted, Sent for Trimming −1, still a Trimming row reading "In Stock".

#### Database

None (no schema change, no data change — the KPIs are computed from the saved records).

#### Verified

- **The stored data after the change:**
  - Local database: Total Recalibrated 2 slabs, Sent 2, Received 2, Pending 0; Ready 0, Sent 0, **Received 1** (76788, reprinted, QC awaiting), Available 0, **Rejected 1** (567, no longer also in Received).
  - Test database: Total Recalibrated **1** slab (sent twice: Sent 2, Received 2), Received **0** (its QC done, in stock).
- **Browser, tablet 768 × 1024, the local database:** those exact numbers on the Recalibration Dashboard. The Received list holds 76788 reading "1st Recalibration Completed — QC Awaiting", with Edit (its QC) and SENT TO "—".
- **Tests:** typecheck clean; Vitest 743 (UTC and IST); node tests 82; workflows **184 steps**, the full audit after each; attendance 40; audit **136 checks** (test and local databases).

#### Main ERP notes

- Port the files above; no migration.
- After the port, expect on the production data:
  - Total Recalibrated Slabs **lower** than before (slabs, not records);
  - Received from Recalibration **lower** (only slabs whose QC is not done);
  - Ready **higher** (repeat attempts waiting);
  - Total Trimming per slab.
- That is the requested logic, not a data change.
