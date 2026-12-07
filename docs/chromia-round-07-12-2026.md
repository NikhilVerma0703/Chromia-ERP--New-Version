# Chromia ERP — change round of 07 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `f35e17d` (the 02 Dec round's change 5, `main`), on branch `chromia-round-07-12-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Recalibration and Trimming: Current Status in the Received and Available drill-downs ("— Reprinting Awaiting" / "— QC Awaiting"); Available Slabs after Trimming = Received − reprinted (23 → 11 on the live data) | Done |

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
