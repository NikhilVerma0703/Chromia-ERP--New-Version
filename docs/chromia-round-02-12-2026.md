# Chromia ERP — change round of 02 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `main` at `aa894ac` (the 30 Nov round), on branch `chromia-round-02-12-2026`; pushed straight to `main`.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Stockyard: Stock Outcome on any past date up to today (IST); Stock Date = Production Date for new and existing records, and in the In Stock Excel | Done |
| 2 | Complete editing: every outcome date (Dispatch, Approved, Sample Cutting) editable, Stock Date shown; Slab Records Edit changes any outcome of a dispatched, approved or cut slab, plus Outcome after QC | Done |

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
