# Chromia ERP — change round of 02 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `main` at `aa894ac` (the 30 Nov round), on branch `chromia-round-02-12-2026`.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Stockyard: Stock Outcome on any past date up to today (IST); Stock Date = Production Date for new and existing records, and in the In Stock Excel | Done |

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
