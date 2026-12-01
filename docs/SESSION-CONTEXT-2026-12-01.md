# Chromia ERP: session context (1 Dec 2026)

A full hand-over of the Claude Code session of 1 Dec 2026, written so a new session (or a person) can pick up exactly where this one stopped. It covers:

- the project itself;
- how this project is worked on;
- every change request in the round (verbatim where useful);
- what was done, decided and verified for each;
- the exact state of the working tree and databases;
- what is left, with concrete next steps.

---

## 1. Where things stand right now (read this first)

| Item | State |
|---|---|
| Repository | `C:\Users\User\Desktop\Chromia ERP- New Version`, git, branch **`chromia-round-30-11-2026`** |
| Last commit | `35d2fba` "Chromia change 3 (30 Nov round): Recalibration SENT TO and Rejected Slabs" (made in this session, on the user's instruction) |
| Committed this round | Changes **1** (`1dc40c7`), **2** (`e274246`), **3** (`35d2fba`) |
| Uncommitted in the working tree | Change **4** (done, verified, documented), change **5** (logic and unit tests done; browser and workflow checks pending; not documented), change **7** (logic, unit tests and audit done; **18 workflow steps need their expectations updated**; not documented) |
| Not started | Change **6** (save/update performance) |
| Snapshot for a separate change-4 commit | git tree object **`65ce93f62d63d3ad0e3acd3483f5e14958354a76`** = HEAD + change 4 only (no change 5/7, no `_demo-sent-to.ts`). It was written with a temporary index, so the real index was never touched. |
| Untracked and never to be committed | `scripts/workflow/_demo-sent-to.ts` (temporary demo-data script, marked "Not committed") |
| Pushed? | Nothing has ever been pushed in this session. |
| Commit policy | Commit **only when the user asks**. The user asked once ("Commit the working tree changes with a sensible message") and change 3 was committed. Changes 4/5/7 have **not** been approved for commit yet. |

### Immediate next steps, in order

1. **Change 7, finish:** update the 18 failing workflow expectations (section 7.4), re-run `npm run test:workflows` until "All N steps pass", and run the audit on both databases.
2. **Changes 5 and 7, verify in the browser** on the test database with demo data (section 9), then remove the demo data.
3. **Document changes 5 and 7** in `docs/chromia-round-30-11-2026.md`: add Status table rows 5 and 7 and full sections with the same headings as the others.
4. **Change 6** (performance): investigate, implement, verify and document (section 8).
5. **Offer commits:** one commit per change, ideally 4, 5, 7, 6 (or 4, then the rest). Ask the user first. How to commit change 4 alone from the snapshot is in section 10.

---

## 2. The project

### 2.1 What it is
- **Chromia ERP (standalone):** the Chromia production line's slice of the "Pacific ERP" main repository, extracted on 27 Oct 2026 so it can be developed on its own (`README.md`, `docs/EXTRACTION-REPORT.md`).
- **The workflow it covers:** slab intake → processing → QC → grading → recalibration loop (up to 5 attempts) → stockyard / dispatch.
- **Other sections:** Trimming, Approved Slabs, Orders, Dashboard, Reports, Downloads, Import (register), Attendance and Slab Intake (finished goods).
- **Users:** shop-floor operators on **tablets**, plus in-charges and managers.

### 2.2 Tech stack
- **Framework:** Next.js 15 (App Router, Server Actions, `useActionState`), React 19, TypeScript 5.7.
- **Database:** Prisma 6 on PostgreSQL (local, developed against 16). The database is `chromia_erp`; the test database is **`chromia_erp_test`**.
- **Styling:** Tailwind 3. The brand colour is Pacific teal `#0f4c5c` (`brand-50…900`), plus a reserved **status palette**:
  - pending `#94a3b8`, active `#1f6d80`, done `#16a34a`, hold `#d97706`
  - approved `#0891b2`, processing `#64748b`, trimming `#db2777`, rejected `#7c2d12`
  - recalibration (violet `#9333ea`) and waste (red) are also in the palette
  - The status colours are also defined as CSS vars `--color-status-*` in `src/app/globals.css`.
- **Validation:** zod. **Excel export:** xlsx / xlsx-js-style.
- **Tests:** Vitest (`tests/chromia/*.test.ts`) and `node --test` (`tests/*.test.ts`).
- **Runtime:** Node ≥ 22.13 (Node 24 is installed). **The app runs on UTC** (`cross-env TZ=UTC` in the npm scripts); screens show plant time, Asia/Kolkata.
- **Sign-in:** none. `src/lib/rbac.ts` runs every request as one local **ADMIN**. For testing as another login, set environment variables:
  - `CHROMIA_LOCAL_ROLE=CHROMIA` for the Chromia Operator (chromia@)
  - `CHROMIA_LOCAL_ROLE=CHROMIA CHROMIA_LOCAL_ALT_ROLE=CHROMIA` for Gibin, the Fab & Chromia Head (gibin@thepacific.group), in his Chromia job
  - `PLANT_INCHARGE`, or `LINE_MANAGER` with `CHROMIA_LOCAL_BRANCH=CHROMIA`
  - In the workflow script, `runAs({...})` sets these.
- **Access helpers:** `src/lib/chromia/tier.ts` and `access.ts`: `chromiaGate`, `chromiaCanManage`, `chromiaCanDeleteSlab` (the operator cannot delete), `chromiaHasFullOrderAccess` (every Chromia login but the operator), `isChromiaLineOperator`.

### 2.3 Architecture and conventions
Each feature is layered as:

- `src/app/chromia/<screen>/…`: pages (server components) and client forms (`'use client'`, `useActionState`).
- `src/lib/chromia/server/actions/*.ts`: `'use server'` actions. They parse form data, check everything before writing anything, call services and `revalidatePath(...)`.
- `src/lib/chromia/server/services/*.ts`: business rules and transactions (`prisma.$transaction`).
  - `claimSlab` / `updateMany` guards protect against concurrent edits ("recorded by someone else a moment ago").
  - Changes are appended to history as events (`chromia_slab_event`), movements and audit rows. History is never erased.
- `src/lib/chromia/server/repositories/*.ts`: Prisma reads.
- `src/lib/chromia/*.ts`: **pure** rule modules, unit-tested (for example `recalibration-flow.ts`, `recalibration-board.ts`, `trimming-board.ts`, `current-status.ts`, `production-places.ts`, `slab-section.ts`).
- `src/lib/chromia/validation/*.ts`: zod schemas.
- UI kit:
  - `src/components/chromia/ui/`: `index.tsx` (Field, PageHeader, Badge, FormError…), `form.tsx` (field and select classes, SectionCard, FieldGrid, dataTable), `combo.tsx` (ComboInput, pick-or-type, portal list), `time-input.tsx`, `status.tsx`, `delete-slab-button.tsx` (SlabActions), `kpi-slab-search.tsx`, `clear-button.tsx` (new in change 4).
  - Navigation is data: `src/lib/chromia/config/navigation.ts`.
- **Database:** about 47 tables (`chromia_*`, `attendance_*`, `fg_*`, `entry_photo`, …). Schema changes are **Prisma migrations only** (`prisma/migrations/0001…0013`). Before each migration a backup goes to `db-backups/` (e.g. `chromia_erp-before-0013-2026-12-01.dump`). The old SQL in `docs/history/sql` is history only and must never be run.
- **Code style:** comments are dated, explain the *why*, and reference the change ("change 4, 1 Dec 2026").

### 2.4 How a change is done in this project (the established process)
Each change request in a "round" gets:

1. **Analysis first** of how the current code works.
2. **Implementation**, keeping existing behaviour, architecture and design.
3. **Tests**:
   - Vitest unit/source tests (many tests assert source text with regexes; files are read with CRLF normalised in some tests but not all).
   - Workflow steps in `scripts/workflow/chromia-workflows.ts`: real server actions against the `*_test` database. Each step declares the KPI movements it expects and the full consistency audit runs after every step.
   - New audit checks in `src/lib/chromia/server/audit/consistency.ts` when useful.
4. **Browser verification** on the test database with demo data entered through the app's own actions, removed afterwards.
5. **A write-up** in the round notes (`docs/chromia-round-30-11-2026.md`) with the headings: Requirement (as given), What was there / analysed first, Decisions taken (for the owner to confirm or change), Implemented, Database, Verified, Main ERP notes.
6. **One commit per change.** Message format: `Chromia change N (30 Nov round): <title>`, with a short body and the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### 2.5 Commands
| Command | Notes |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npx vitest run` | Run with `TZ=UTC` **and** `TZ=Asia/Kolkata`; both must pass. Count at the stop point: **684 tests in 51 files, all passing**. |
| `npm run test:node` | 81 node tests, all passing |
| `npm run test:workflows` | Refuses to run unless `DATABASE_URL` points at a `*_test` database |
| `npm run test:attendance` | 40 checks (test database) |
| `npm run audit:chromia` | The consistency audit; run it on the test **and** the local database |
| `npm run build` | **Not run this session** (see the port-3002 note in 2.6) |

**Pointing a command at the test database without printing the password** (Git Bash). Node's `--env-file` does not override an already-set variable, so exporting works:
```bash
export DATABASE_URL="$(grep '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '"' | sed 's#/chromia_erp\([?]\|$\)#/chromia_erp_test\1#')"
```
Do not `cat .env`: the auto-mode classifier blocks it as sensitive.

### 2.6 Environment gotchas met in this session
- **Line endings:** working files are CRLF (`.gitattributes` has `* text=auto`; the repository stores LF). Source-text tests that use `\n` in a regex fail against CRLF files unless the test normalises them; use `\r?\n`.
- **Busy ports:**
  - **3001** runs the user's **Robo ERP** dev server (`C:\Users\User\Desktop\Robo-ERP-New Version`). Never stop it.
  - **3002** runs an unknown **Chromia** Next server from this folder (PID 2000 when checked; probably from an earlier session; its database is unknown). Leave it alone. **A production build (`next build`) would overwrite the `.next` folder that server uses**, which is why the build was skipped.
- **Test server used in this session:** port **3003**, started by `node "C:/Users/User/AppData/Local/Temp/claude/87949dac672dcc6a/8a375d58-222d-46ab-9162-b14f27d80e7f/scratchpad/dev-test.cjs"` (run in the background). That script reads `.env`, appends `_test` to the database name and runs `npm run dev -- -p 3003`.
  - `preview_start` could not be used: it still looked at the old scratch folder for `.claude/launch.json`. So the server was run through Bash in the background and opened with the browser's `navigate`.
  - `.claude/launch.json`'s `chromia-test` entry points at a dead old scratch worktree. It was left unchanged.
  - The port-3003 server was **stopped** after the change-3 verification and **started again** for change 4 (task `bg7ojn4mz`). It may still be running.
- **Demo data:** `scripts/workflow/_demo-sent-to.ts` (run with `TZ=UTC npx tsx --env-file=.env --require ./scripts/workflow/stub-next.cjs scripts/workflow/_demo-sent-to.ts` against the test database) creates batch `DEMO-01DEC`: slabs 751001-751003 (Grade C → Recalibration, Ready) and 752001-752003 (sent and received the same day).
  - **Cleanup** is a one-off tsx script that deletes the `DEMO-01DEC` slabs, their slab audit rows and the batch. It is guarded so it only runs on a `_test` database. Write it to `scripts/workflow/_cleanup.ts`, run it, delete it.
  - **Test database baseline:** **8 live slabs, 2 trips, 0 trimming records, 2 orders**; the audit passes. It is currently at that baseline: the demo data was removed after change 4, and the workflow cleans up its own WF slabs.
- **Shell quirks:** in Bash heredocs, a here-doc body with certain characters failed (`unexpected EOF`). For long text, write a file with the Write tool and append it with `cat`. Python one-off edits through `python - <<'PY'` worked well.

### 2.7 Folders
- `docs/chromia-round-17-11-2026.md`, `-19-11-`, `-21-11-`, `-30-11-` are the round notes (the current round is 30-11).
- The `*.mbox` files in the project root are earlier rounds' e-mails.
- `docs/change-requests/README.md` is a placeholder.
- `CHROMIA-CHANGES-2026-10-27.md`, `PR-DESCRIPTION.md` and `CHROMIA-EXTRACTION-PLAN.md` hold earlier history.

---

## 3. Domain glossary (needed to reason about the changes)

- **Slab statuses** (`ChromiaSlabStatus`): RECEIVED, IN_PROCESS, UNDER_INSPECTION, GRADED, OUT_FOR_RECALIBRATION, RECEIVED_FROM_RECALIBRATION, IN_STOCK, SAMPLE_CUT, DISPATCHED, WASTE, ON_HOLD, APPROVED.
- **QC outcome** (`currentDisposition`, `ChromiaDisposition`): DISPATCH, STOCK, SAMPLE_CUTTING, RECALIBRATION, WASTE, TRIMMING, REJECTED (REJECTED is new in change 3 and is never a QC choice).
- **Grades:** A → Stock; B → Stock or Sample Cutting; C → Recalibration or Trimming (after trimming, C → Recalibration only).
- **Recalibration trips** (`chromia_recalibration_cycle`): one row per attempt (1st-5th). A trip is:
  - created waiting when QC gives C → Recalibration (**Ready**);
  - `sentDate` → **out** (status OUT_FOR_RECALIBRATION, location External Facility, `recalibrationCount` = attempt);
  - `receivedDate` → **back** (RECEIVED_FROM_RECALIBRATION, location Yard);
  - `restartedAt` → **reprinted**: `restartProduction` opens a new process cycle and sets status IN_PROCESS with the grade and outcome null; then the new pass is graded;
  - **sixth condemnation:** written off (WASTE).
  - Change 3 added `sentTo` / `sentToDate` / `rejectionReason`, which close a trip via SENT TO.
- **Stages** (`stageOf` in `recalibration-flow.ts`): WRITTEN_OFF, OUT, REJECTED, RETURNED (back, not reprinted, not sent on), AWAITING_SEND, CLEARED (STOCK, SAMPLE_CUTTING, DISPATCH or TRIMMING outcome), IN_PRODUCTION.
- **Places** (`placeOf` in `production-places.ts`; drives the Dashboard colour bar and Reports): STOCK, DISPATCHED, APPROVED, SAMPLE_CUTTING, RECALIBRATION (GRADED+RECAL, OUT, RECEIVED, WASTE), TRIMMING, REJECTED (new in change 3, right after Trimming), IN_PROCESSING.
- **Trimming** (`chromia_trimming`, one record per slab, plus `chromia_trimming_attempt` for earlier attempts): source PRODUCTION (graded C → Trimming) or WITHOUT_PRINTING (entered on the Trimming page).
  - Fields: `trimFromMm` / `trimToMm` (presets 30→20 and 20→12, or Others), `sentDate`, `receivedDate`, and the QC after trimming (`qcGrade`, `qcDisposition`, `qcAt`).
  - Receiving sets the slab's thickness to the To value.
- **"One physical slab":** 14567 and 14567-A are the same slab, re-entered, and are counted once (`physical-slabs.ts`, `sameSlabNo`).
- **The 17 KPIs:**
  - Recalibration Dashboard **Overall** (events): Total Recalibrated, Sent, Received, Pending (= Sent − Received).
  - Recalibration **Current**: Ready (first send only), Sent (out now), Received, Available, Rejected Slabs (5th card, change 3).
  - Trimming Dashboard **Overall**: Total Trimmed, Sent, Received, Pending.
  - Trimming **Current**: Ready, Sent, Received, Available.
  - That is 9 + 8 = 17. Every card's number equals its drill-down's rows (the same function builds both).

---

## 4. The round of 30 Nov 2026: changes 1-3 (committed)

### Change 1: Slab Number search in the 8 Current Status KPI drill-downs (Recalibration and Trimming). Committed `1dc40c7`.
- A "Search by Slab Number" band appears in the opened Current card only.
- It searches the server-side card rows before paging, live as you type (0.3 s debounce), with Clear Search.
- URL parameter: `slabSearch`.
- Files: `src/lib/chromia/kpi-slab-search.ts`, `src/components/chromia/ui/kpi-slab-search.tsx`, the board libraries and repositories, and both pages.
- Already done before this session; confirmed in this session (tests pass).

### Change 2: Orders role-based access. Committed `e274246`.
- The operator sees the Dashboard with both KPIs and Search by Design Name, with no customer data.
- There is no Order Entry for the operator. Their Edit is "Update Delivery Status" only: Printing Completed? (now the first field in DELIVERY STATUS), Actual Delivery Date, Person In-Charge, Remarks and the Reference Photo.
- The server writes only those fields for the operator.
- "Recent Orders" became **ORDERS**: all orders, with Search by Design Name.
- The operator gets the Excel without Customer Name and Order Initiated By (13 columns).
- Gibin and higher roles keep full access, Delete included.
- Decision (the owner, 30 Nov): operators cannot create orders.
- Already done before this session.

### Change 3: Recalibration SENT TO and Rejected Slabs. Committed `35d2fba` in this session.
- **SENT TO column** (dropdown plus date) on the Ready and Received drill-downs:
  - **Ready:** Trimming (Without Printing), or Dispatched As Base Material. Base material soft-deletes the slab and its earlier entries; it leaves every count; Dispatched does not move.
  - **Received:** Trimming, or Reject with a reason: Crack Slab / Bend Slab / Others.
- **Fifth Current card, Rejected Slabs:** a 13-column table (the Slab No. opens Slab Entry pre-filled for a reprint or a new QC), Search by Slab Number, "Rejected Slab" Current Status, and the Dashboard legend gets "Rejected" after Trimming.
- **Duplicate detection** adds "This slab is already present in the REJECTED SLABS."
- **Migration `0013_recalibration_sent_to`:** the `REJECTED` disposition, the enums `chromia_recalibration_sent_to` and `chromia_rejection_reason`, and three nullable columns on the trip. It has been applied to the local and test databases.
- **Key files:** `recalibration-sent-to.ts`, its validation, action and service, `sent-to-form.tsx`, `rejected-table.tsx`, plus edits across the board, flow, places, status and audit files.
- **What this session did:** fixed a CRLF-sensitive test regex, verified everything in the browser (counts in the round notes), wrote the round-notes section and committed it.

---

## 5. Change 4: Editing and field-clearing (done, verified, documented; NOT committed)

### 5.1 Requirement (verbatim summary)
"Improve Editing and Field-Clearing Options for Chromia Operators as well as upper level accesses":
- a clear option on **every date field**;
- clearing **any field** (text, dropdowns, Remarks, Design Name, Printing File Name…);
- a cleared value is **saved empty / null** and shows so everywhere;
- **tablet-friendly**;
- within **existing operator permissions**;
- through the existing Edit;
- preserve validations and integrity.

The example: a slab sent but not received, with a Received Date typed by mistake, must be cleared through Edit.

### 5.2 Analysis: every Edit button leads to one of five save paths
1. **Slab Entry:** `saveSlabEntryAction` (`server/actions/operator.ts`) calls `updateSlabRecordAction`, then `editSlabQcAction` / `completeSlabAction`. Used by Slab Records, Recent Slabs and Rejected Edit.
2. **Recalibration:** `updateRecalibrationSlabAction` (`server/actions/recalibration-flow.ts`).
3. **Stockyard / Dispatched / Approved:** `updateStockyardSlabAction` (`server/actions/stockyard-edit.ts`).
4. **Trimming:** `updateTrimmingSlabAction` (`server/actions/trimming.ts`).
5. **Orders:** `saveOrderAction` (`server/actions/orders.ts`).

What already worked: optional slab fields (thickness, in-time, remarks) saved null through `updateSlabRecord`; every order field except Customer Name; Trimming's own details and dates. **But there was no Clear control.**

Gaps found:
- **Recalibration:** clearing a received trip's date was refused ("needs both dates"); clearing the Sent Date of the trip out was ignored silently.
- **QC Grade** could not be set back to "Not graded yet" on the Edit path.
- **Trimming From → To:** an empty value was ignored, and clearing the Received Date did not give back the thickness that receiving had set.
- **Order photo:** could only be replaced, never removed.

### 5.3 Decisions
- **A Clear button** (`ClearButton` / `clearControl`, `src/components/chromia/ui/clear-button.tsx`):
  - in **every Field's label row, aligned right**, so the input keeps its full width on a tablet's three-column grid;
  - a **44 px tap target**, `-my-3` so it does not grow the row;
  - **a boxed × below 1024 px** and "× Clear" from `lg` up;
  - `aria-label`/`title` "Clear <label>";
  - a compact 36 px × beside the trip-table dates;
  - it empties the control with the native value setter plus bubbling `input` and `change` events, so React-controlled inputs (ComboInput, TimeInput, selects held in state) update their state.
  - **Shown via the new `Field` prop `clearable`.**
- **Fields marked clearable:**
  - entry-form: date, batch, slab no., base material, file name, thickness, in-time, slab remarks;
  - qc-section: grade, disposition, recalibration reason, slab remarks;
  - Recalibration slab-form: sent, received, every detail, reason, remarks, plus each trip-table date;
  - stockyard slab-edit-form: details, remarks, `alterDate`, `outcomeDate` (not Grade, not Outcome, not Destination);
  - trimming-form: `trimChoice`, `trimFrom`, `trimTo`, sent, received, details, remarks (not Unit);
  - order-form: all 13 fields, plus **Remove Saved Photo** / Keep Saved Photo.
- **Optional fields** are saved null. **Required fields** can be cleared on the form, but the **save refuses them** with the field's message and writes nothing:
  - Production Date, Batch No., Slab No., Base Material, File Name, an order's Customer Name, the Stock Outcome date, Stockyard's Grade.
  - Reason: database integrity (NOT NULL; a slab must have a number).
- **Recalibration `clearTripDates(slabId, attempt, {sent, received}, userId)`** (in `recalibration-flow-service.ts`):
  - Allowed on the **latest trip only**, and only while it is not restarted, not sent on (`sentTo`), and the slab is not WASTE.
  - **Clearing Received:** the trip goes back to SENT (no receipt, `turnaroundDays` null) and the slab to OUT_FOR_RECALIBRATION at the facility.
  - **Clearing Sent (and Received):** the trip goes back to PENDING_DISPATCH and the slab to GRADED + RECALIBRATION; `recalibrationCount` = attempt − 1; `isRecalibrationOut` false; the location goes back to the RECALIBRATION_OUT movement's `fromLocationId` (**null if it had none**, which was a bug fixed during verification).
  - It records a CORRECTION movement and a CORRECTION event ("… cleared — entered by mistake"), and claims the slab with `updateMany`.
  - **In the action:**
    - an emptied Sent Date with no Received Date on an OUT slab clears the send;
    - an emptied Received Date in the trip table clears the receipt, and if the Sent Date was also changed it then corrects it through `saveTrip`;
    - both emptied clears both;
    - an emptied Sent Date alone (Received kept) is refused with "clear its Received Date too to undo the send";
    - more than one trip cleared is refused;
    - `back` is false while a receipt is being cleared (so no restart is triggered).
- **Clearing the QC Grade on the Slab Entry Edit path:**
  - `qcClearRefusal` / `clearSlabQc` in `intake-outcome-service.ts` call `resetSlabQcForCorrection` in a transaction: the slab becomes IN_PROCESS (QC awaiting), and the stock entry, sample cut or not-yet-back trip that the QC opened goes with it.
  - **Refused** (checked *before* anything is written, and returned as `fieldErrors.grade`) for slabs RECEIVED_FROM_RECALIBRATION, TRIMMING, REJECTED, and the existing `qcCorrectionRefusal` cases (dispatched, written off…).
  - entry-form now passes `optional={qc.mode === 'grade' || qc.mode === 'correct'}`, and qc-section shows the hint "Cleared — saving removes this QC Report…".
- **Trimming:**
  - `setTrim` accepts null/null (clearing), refused once received ("clear its Received Date first, then From → To").
  - `setTrimmingDates`: clearing a receipt restores the From thickness (if the current thickness equals To), and is refused once the QC after trimming (`qcAt`) is saved. The event notes say what was cleared.
  - The action treats `trimChoice === ''` with a saved initial value as a clear.
- **Orders:** `removePhoto=1` with no new photo deletes the `entry_photo` rows and nulls `photoOriginalId` / `photoEditedId`; the audit gets `photoRemoved`. The operator can do it too (it is part of Delivery Status).
- **Database:** no change (every column involved was already nullable).

### 5.4 Files (change 4)
- **New:** `src/components/chromia/ui/clear-button.tsx`, `tests/chromia/field-clearing.test.ts` (12 tests).
- **Modified:**
  - `src/components/chromia/ui/index.tsx` (Field `clearable`);
  - `src/app/chromia/operator/entry-form.tsx`, `slabs/new/qc-section.tsx`, `recalibrations/[slabId]/slab-form.tsx`, `stockyard/slab-edit-form.tsx`, `trimming/[id]/trimming-form.tsx`, `orders/order-form.tsx`;
  - `src/lib/chromia/server/services/recalibration-flow-service.ts` (`clearTripDates`), `server/actions/recalibration-flow.ts`;
  - `server/services/intake-outcome-service.ts` (`qcClearRefusal`, `clearSlabQc`), `server/actions/operator.ts`;
  - `server/services/trimming-service.ts`, `server/actions/trimming.ts`;
  - `server/actions/orders.ts`;
  - tests `orders`, `recalibration-board`, `slab-section` (the source patterns now allow `<Field clearable`);
  - `scripts/workflow/chromia-workflows.ts`: 22 "Clear:" steps (section header "Clearing a value entered by mistake (change 4, 1 Dec 2026)", inserted before "Clean up"), slab suffixes `n('80')`-`n('83')` and order "Design C". The Trimming helper `trimForm` now pre-fills `trimChoice` from the saved trim (`trimChoiceOf`), because an empty choice now means "clear".
- **Round notes:** a "Change #4" section and Status row 4 were appended to `docs/chromia-round-30-11-2026.md`.

### 5.5 Verified (change 4)
- **Browser, tablet 768×1024, test database, demo slabs (removed afterwards):**
  - 752001 (sent and received by mistake): × on the trip's Received Date, then Update Slab. Result: Received 3 → 2, Sent 0 → 1, and "Sent for 1st Time Recalibration" on the board and in Slab Records.
  - Slab Entry Edit of 751003: × Thickness worked. × Decide Grade set "Not graded yet", reset the outcome and showed the hint; Save gave Slab Records "In-Processing", Ready 3 → 2 and Dashboard In Processing +1.
  - The Orders form shows every × correctly. No real console errors (only the dev server's hot-reload 404s).
- **First layout problem (fixed):** a "× Clear" button beside the input crushed it in three-column grids. Clear moved into the label row as a boxed × on tablets.
- **Workflow:** 136 steps passed. Typecheck clean; Vitest 677 (both time zones) at that point; node 81; attendance 40; audit 91 checks passed on both databases.

---

## 6. Change 5: Review and correct all Current Status values (logic done; NOT fully verified; NOT documented; NOT committed)

### 6.1 Requirement (verbatim summary)
- Audit every Current Status column and value across all pages, drill-downs and records.
- Fix wrong or outdated values. Example: a slab after its 1st recalibration, received and reprinted, should show something like **"1st Recalibration Completed – QC Awaiting"**.
- Handle production, Stock, Dispatch, Recalibration 1st-5th, receipt, reprinting, QC awaiting, Trimming, Rejected…
- Update automatically on any action, edit or clear.
- Use consistent terminology. The same slab must not show conflicting statuses on different pages.
- History must not override the latest state.
- Fix the logic, not the labels: derive the value dynamically.

### 6.2 What was found
Before the change there were several independent derivations:
- `currentStatusOf` (Slab Records, Production Download): recalibration journey via `statusLabel`, else a place label ("Dispatch", "Trimming", "In-Processing").
- `statusLabel` (Recalibration page, Recal. Tracking, the slab's Recalibration page header, Recalibration Download): for cleared slabs it said "Cleared — Grade A: Stock" even after the slab was later dispatched or approved (stale); "Moved to Trimming — Grade C"; "In Processing — After Attempt 1".
- `trimmingStatus` (Trimming page, Trimming Download): "Trimmed — Grade A: Stock" even after the slab moved on; "Received from Trimming — Awaiting QC".
- `slabStatusView` (StatusBadge on the Dashboard's In-Processing tables): "In Processing", "Pending Recalibration"…
- The Dashboard's `qcStatus`: "Awaiting QC — after 1st recalibration" / "Awaiting QC Report".

The same slab could therefore read "Trimming" on Slab Records, "Moved to Trimming — Grade C" on Recalibration and "Ready for Trimming" on Trimming.

### 6.3 What was implemented
- **`src/lib/chromia/current-status.ts` (rewritten)** is the canonical `currentStatusOf(slab, trips, trimming?)` plus `QC_AWAITING = 'In-Processing — QC Awaiting'`, `STATUS_TRIMMING_FIELDS` (the Prisma select) and `trimmingStateOf()` (Decimal to number). Its rules:
  - WRITTEN_OFF gives "Written Off / Waste" (tone waste).
  - AWAITING_SEND / OUT / RETURNED give `statusLabel` (tone recalibration).
  - REJECTED gives "Rejected Slab".
  - IN_PRODUCTION with a used attempt and no grade gives `statusLabel` → "**Nth Recalibration Completed — QC Awaiting**".
  - Otherwise by place:
    - TRIMMING uses `trimmingStatus(record)`, or "Ready for Trimming" if the slab has no record;
    - IN_PROCESSING without a grade gives `QC_AWAITING`;
    - "In Stock", "**Dispatched**" (was "Dispatch"), "Approved", "Sample Cutting", "In-Processing".
- **`recalibration-flow.ts` `statusLabel`:**
  - RETURNED now reads "Received from the Nth Time Recalibration **— Reprinting Awaiting**".
  - IN_PRODUCTION now reads "**Nth Recalibration Completed — QC Awaiting**" (N = the latest *sent* trip), or "In-Processing — QC Awaiting" with no trips. It was "In Processing — After Attempt N".
- **`trimming.ts` `trimmingStatus` RECEIVED:** "Received from Trimming (…) **— QC Awaiting**" (was "— Awaiting QC").
- **`constants/process-stages.ts`:** `SLAB_STATUS_LABELS.IN_PROCESS` is now 'In-Processing' (was 'In Processing'). `download-reports.ts` fallback is now 'In-Processing'.
- **Every Current Status consumer now uses the canonical function:**
  - `slabs/page.tsx` → `currentStatusOf(slab, slab.recalibrations, trimmingStateOf(slab.trimming))`; `slab-repository.ts` `searchSlabs` selects `trimming: { select: STATUS_TRIMMING_FIELDS }`.
  - `recalibration-flow-repository.ts`: `SLAB_FIELDS` adds `trimming`; `BoardRecord` gains `current: CurrentStatus`; `shape()` (Recal. Tracking / search) adds `current`. `recalibrations/page.tsx` shows `{row.current.label}` and `recalibration-tracking/page.tsx` shows `{record.current.label}` (unused `statusLabel` imports removed).
  - `recalibrations/[slabId]/page.tsx` header: `currentStatusOf(record, state.trips, record.trimming).label`. `slab-record-repository.ts` `loadSlabRecord` now returns `trimming` (state). The per-trip `tripStatus` wording is aligned: attempt 1 unsent reads "Ready for Recalibration"; received reads "… — Reprinting Awaiting"; restarted reads "Nth Recalibration Completed — reprinted".
  - `trimming-repository.ts`: `SLAB_FIELDS` adds `recalibrations`. A row's `status` is `slab ? currentStatusOf(slab, slab.recalibrations, state).label : trimmingStatus(state)`. `rowForAttempt` keeps the slab's status for earlier-attempt rows (one slab, one status). The header comment is updated.
  - `export-repository.ts`: one `currentStatus: currentStatusOf(slab, trips, trimmingStateOf(slab.trimming)).label` for **all** report kinds. The separate Trimming and Recalibration overrides and their imports were removed.
  - `dashboard/page.tsx` `qcStatus`: "Nth Recalibration Completed — QC Awaiting" or `QC_AWAITING` ("QC recorded — not yet placed" is kept for GRADED / ON_HOLD).
- **Audit (`consistency.ts`), added in this session alongside change 7:** "Recalibration rows say the Slab Records Current Status", "Trimming rows say the Slab Records Current Status", and "Downloads <KIND>: Current Status = Slab Records" (compared by Slab No. and the 'Current Status' column).
- **Tests:**
  - new `tests/chromia/current-status-everywhere.test.ts` (6 tests: a scenario matrix plus "every page reads currentStatusOf");
  - updated wording in `recalibration-board`, `recalibration-flow`, `slab-records-status` (Dispatched, QC Awaiting, the `trimmingStateOf` call), `trimming`, `slab-status-label` ('In-Processing');
  - updated workflow expectations (Received "— Reprinting Awaiting", "Nth Recalibration Completed — QC Awaiting", "— QC Awaiting").

### 6.4 Still to do for change 5
- Workflow steps 55 and 80 (section 7.4) concern change-5 wording on Trimming rows.
- Browser check across Slab Records, Recalibration (each card), Recal. Tracking, Trimming, the slab page header, the Dashboard In-Processing lists and the Downloads preview, using demo slabs in many states.
- Round-notes section "Change #5" and Status row 5.
- Possible **decision for the owner**: the Recalibration page used to show the recalibration result ("Cleared — Grade A: Stock") for cleared slabs; it now shows where the slab is now ("In Stock", "Dispatched"…), consistent with every other page. Earlier-attempt Trimming rows now show the slab's current status, not "Trimmed — Grade A: Stock".

---

## 7. Change 7: Recheck and correct the 17 Recalibration and Trimming KPIs (logic and unit tests done; workflow expectations pending; NOT documented; NOT committed)

### 7.1 Requirement (verbatim summary)
In the Recalibration Dashboard's Current Status, **Received from Recalibration** and **Available Slabs after Recalibration** always showed the same count.

- **Received from Recalibration** must count **all slabs received back**, whether or not reprinted since. **Once received, a slab stays** in the KPI, and its Current Status updates as it goes through reprinting and QC. The reprinted slab must stay reachable from the Received drill-down, since its QC is completed from there.
- **Available** = Total Slabs Received − Received Slabs already reprinted. It falls as slabs are reprinted while Received stays.
- **Example:** 5 received (2 after their 2nd attempt, 3 after their 1st), none reprinted, gives Received 5 / Available 5. After 1 reprint: Received 5 / Available 4.
- Recheck all 17 KPIs: cumulative versus current, attempts 1st-5th, no double counting across attempts, synchronised drill-downs, Current Status and database.
- Fix the queries and logic, not the displayed numbers.

### 7.2 Cause
`currentPositionOf` puts a slab in 'returned' only while its stage is RETURNED (back and not reprinted), and `availableTrip` counts receipts not reprinted. For any slab back and waiting, both are true, so the two counts were always identical. A reprinted slab dropped out of both.

### 7.3 Implemented
- **`src/lib/chromia/recalibration-board.ts`:**
  - New `receivedSlab(slab)`: any trip with sent and received dates.
  - New private `latestReceipt(slab)`.
  - `boardKpis`: Received (`kpis.returned`) counts `receivedSlab` slabs (**cumulative, once per slab**). Positional cards (ready / out / rejected) use `currentPositionOf`, skipping 'returned'. **Available** counts the slab's *latest* receipt if `availableTrip` (not restarted, no `sentTo`, not written off): one per slab, never double-counted.
  - `boardRows('returned')` gives every received slab on its latest receipt; `boardRows('available')` gives the latest receipt if available.
  - The doc comment is rewritten ("Received cumulative; Available a part of it, Available ≤ Received").
  - `currentPositionOf` is **unchanged** and still returns 'returned' for stage RETURNED; the SENT TO service relies on it.
- **`src/app/chromia/recalibrations/page.tsx`:**
  - Card hints: Received reads "every slab received back, any attempt — it stays after reprinting"; Available reads "received slabs not yet reprinted".
  - The SENT TO cell on the Received / Ready lists shows "—" unless `currentPositionOf(row.state) === sentToView`, because Received now lists slabs that have moved on. `currentPositionOf` was imported.
  - The row's Edit link stays `/chromia/recalibrations/<id>`, where the QC of a reprinted slab is done.
- **`src/lib/chromia/trimming-board.ts`:** the same principle. `inCurrentView('returned')` is any attempt received (cumulative). `trimBoardRows('returned')` is one row per record on its latest received attempt. The doc comment is updated. Available is unchanged (a receipt with no `qcAt`; only the latest can be one).
- **`src/lib/chromia/server/audit/consistency.ts`:**
  - "counts each slab once" now excludes 'returned' and 'available'.
  - New checks: "Received = slabs ever received, each once", "Received rows are unique slabs", "Received (slabs) ≤ Total Received (receipts)", "Available = Received − received slabs reprinted" (judged on the latest receipt: restarted, `sentTo` or written off), "Available slabs are all in Received" (replaces the old "Received slabs are all in Available").
  - "No Trimming slab is in a Recalibration Current card" now excludes 'returned'.
  - **New Trimming Dashboard checks:** each card = its rows, Pending = Sent − Received, Received rows unique, Available ⊆ Received, Received ≤ Total Received.
  - The change-5 cross-page checks were added at the same spot.
  - New imports: `currentStatusOf`, `trimmingStateOf`, `TRIM_BOARD_VIEWS`, `trimBoardKpis`, `trimBoardRows`.
- **Tests:**
  - `recalibration-board.test.ts`: returned 5 for the shared fixture; the owner example gives [3,2,1,2,1]; the no-duplicates check excludes returned; and a **new test for the user's example** (5/5, then 5/4 after one reprint; the reprinted slab stays in Received and leaves Available; graded C, re-sent and received again gives Received 5, Available 5, Total Received 8). Its title uses a typographic apostrophe ("owner’s"), because a plain `'` broke the string.
  - `recalibration-sent-to.test.ts`: after Reject, Received stays at 1; the page regex is updated.
  - `trimming-board.test.ts`: returned 3.
  - **Vitest: 684 tests in 51 files, all pass.** Typecheck clean.

### 7.4 Pending: workflow expectations (the last run: 18 failures in 136 steps, all caused by the intended behaviour change)
From `npm run test:workflows` on the test database (step numbers from that run):

| Step | Failure | What to do |
|---|---|---|
| 17, 21, 25, 29, 33 "Attempt N: back on the line" | expected `returned: -1`, got 0 | Remove `returned: -1`: a reprinted slab stays in Received. |
| 20, 24, 28, 32 "Attempt N: received" (N ≥ 2) | expected `returned: +1`, got 0 | Remove `returned: +1` for attempts 2-5: already counted once since its 1st receipt. Attempt 1 keeps +1. |
| 37 "…its new pass, graded A → Stock" | `returned: -1` expected | Remove. |
| 50 "Recalibration re-grade after the 1st attempt: Grade C → Trimming" | expected 0, got +1 | The step sends and receives inside itself, so the slab becomes received: add `returned: 1`. |
| 55 "Trimming: QC Grade A → Stock" | expected row status "Trimmed — Grade A: Stock", got "In Stock" | A change-5 decision: expect "In Stock". |
| 71 "Edit once it is back: Recalibration → Stock" | `returned: -1` | Remove. |
| 79 "Edit: Stock → Trimming again" | Trimming Dashboard expected `returned: -1` | Remove (Trimming Received is cumulative now). |
| 80 "…2nd trimming sent" | earlier-attempt row status expected "Trimmed — Grade A: Stock", got "Sent for Trimming (2 cm → 1.2 cm)" | A change-5 decision (one slab, one status): update the expectation, or reconsider if the owner prefers attempt history there. |
| 90 "SENT TO from Received: Trimming", 93 "…Reject" | `returned: -1` | Remove (Received is cumulative). |
| 122 "Clear: once the slab is reprinted…" | `returned: -1` | Remove. |

After fixing:
- re-run until "All N steps pass";
- then run `npm run test:attendance` and `npm run audit:chromia` (test database, then local with `unset DATABASE_URL`);
- Vitest in both time zones, node tests, typecheck.

Also consider adding workflow steps for the user's exact example (multiple slabs, attempts 1 and 2, one reprint: Received stays, Available −1) and a cross-page status check (`searchSlabs` vs board rows vs trimming rows vs downloads; already in the audit).

### 7.5 Decisions to record in the round notes (for the owner to confirm)
- Received is cumulative **for good**. A slab received once stays in Received after reprinting, grading, dispatch, SENT TO Trimming / Reject or write-off. Its Current Status says where it is now. So a slab can be in Received **and** in Ready / Sent / Rejected at the same time. Only Ready / Sent / Rejected are mutually exclusive.
- Available excludes a receipt that was reprinted, **sent on through SENT TO (Trimming / Reject)** or written off. These have left recalibration, so they are not "available".
- Received counts slabs (once); "Total Slabs Received" (Overall) still counts receipt events (repeats included).
- On the Received list, SENT TO is offered only for slabs still back and waiting; other rows show "—".
- The Trimming board follows the same principle (Received from Trimming is cumulative).
- Clearing a Received Date (change 4) takes the slab out of Received again, as if it had never been received.

---

## 8. Change 6: Save and update performance (NOT started)

### 8.1 Requirement (verbatim summary)
Noticeable delay on Save / Update Slab and other save actions everywhere. The work:
- find the real causes (slow queries, unnecessary API calls, repeated fetching, inefficient server logic, frontend rendering);
- optimise the APIs, database operations and frontend;
- avoid unnecessary re-fetching or re-rendering after a save;
- give clear loading indicators and button states;
- **prevent duplicate submissions**;
- keep validations, integrity and workflows;
- apply it across all pages, especially on tablets.

### 8.2 Leads already observed (to investigate, not yet measured)
- **Many `revalidatePath` calls after each action** (e.g. `saveSlabEntryAction` / `completeSlabAction` revalidate 7-8 routes; the SENT TO action 7). Each forces those pages to re-render on the next visit, and the current page's RSC payload is re-fetched after the action. A heavy page such as `/chromia/recalibrations` loads the *whole* board twice (`boardStates({})` and `boardStates(filtered)`) on every render.
- **Recalibration form save:** `updateRecalibrationSlabAction` calls `stageNow` (a query), then up to several services, each re-loading the slab (`loadSlab`), then `completeSlabAction` (its own transaction), then `revalidatePath` × N.
- **Slab Entry:** `saveSlabEntryAction` is `updateSlabRecordAction` + `editSlabQcAction` (`restartForQcCorrection` + reset + grade, in separate transactions) and several re-reads. New in change 4, `qcClearRefusal` runs its own query.
- **The consistency audit** must never run on a request (check it is only used by scripts).
- **After saving, forms navigate** (`router.push`) to list pages that do full reloads, e.g. Recalibration → `router.push(APP_ROUTES.recalibrations)`. Consider `router.replace`, avoiding double navigation, or `refresh()` only.
- **Duplicate submissions:** forms use `useActionState`'s `isPending` to disable the button. Check every form (SentToForm, StockOutcomeForm, trimming, orders, entry form, alter form, delete dialogs, attendance) and guard on the server where it matters (e.g. the `claimSlab` / `updateMany` claims already make a repeat refuse rather than double-write).
- **Database indexes:** check the `schema.prisma` `@@index`es on hot filters (`slabNo` insensitive startsWith, status / currentDisposition, `chromia_recalibration_cycle(slabId, attemptNumber)`, `chromia_trimming.slabId` is unique). Consider measuring with Prisma query logging (`log: ['query']`) or timing around actions.
- **Measure on the local or test database first** (timings before and after), then document them in the round notes with the usual headings.

---

## 9. Browser verification recipe (for changes 5 and 7)
1. Make sure the test database is at its baseline (8 slabs). Create the demo data (`_demo-sent-to.ts`) or build richer scenarios through the actions: 2 slabs received after their 2nd attempt, 3 after their 1st, then reprint one and grade one.
2. Start the port-3003 server (`dev-test.cjs`, in the background) and use the built-in browser's `navigate` to `http://localhost:3003/...`. Use `resize_window` with preset `tablet` to check tablet layout, and reset it to `desktop` afterwards.
3. Check:
   - **Recalibration:** the Received and Available numbers and drill-downs (the reprinted slab is still in Received, shows "1st Recalibration Completed — QC Awaiting", its Edit opens the QC, and SENT TO shows "—" for it).
   - **The same slab's status** on Slab Records, Recal. Tracking, the slab page header, the Dashboard In-Processing list (QC Status) and Downloads (Complete Production / Recalibration preview).
   - **Trimming:** Received cumulative; rows of slabs that moved on show their current status.
4. Remove the demo data (the cleanup script) and run the audit on both databases.

---

## 10. Committing (when the user approves)
- The user asked for commits per change in this round's style. **Ask before committing** (one question with buttons; "commit" is an available app action).
- **Change 4 alone**, from the snapshot tree `65ce93f62d63d3ad0e3acd3483f5e14958354a76`, without disturbing the working tree:
  ```bash
  C4=$(git commit-tree 65ce93f62d63d3ad0e3acd3483f5e14958354a76 -p HEAD -F msg4.txt)   # msg4.txt: "Chromia change 4 (30 Nov round): Clear on every editable field …" + body + Co-Authored-By line
  git update-ref refs/heads/chromia-round-30-11-2026 "$C4"     # branch now has change 4; working tree still has 4+5+7(+6)
  git add -A -- . ':!scripts/workflow/_demo-sent-to.ts'       # the remaining diff = changes 5/7(/6)
  git commit -F msg57.txt
  ```
  Caution:
  - Before `update-ref`, check that HEAD is still `35d2fba`, and use `git diff --stat HEAD 65ce93f` to confirm the snapshot holds 21 files.
  - Do **not** commit `scripts/workflow/_demo-sent-to.ts`.
  - Do not commit `.env`.
  - If the change-4 files were edited again later (e.g. `recalibration-flow.ts` and the workflow script are shared with 5 and 7), the later edits simply land in the next commit, which is fine.
  - Splitting 5 from 7 is harder, because they share files (`recalibration-board.test.ts`, `consistency.ts`, the workflow script). Committing "changes 5 and 7" together is acceptable if the user agrees; otherwise split by path and explain.
- Commit message footer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## 11. Conversation timeline (for reference)
1. The user asked for a thorough analysis of the project before any changes. The session moved to the project folder and analysed it (stack, layering, schema, round process); it found change 3's work uncommitted with one CRLF-related failing test.
2. The user re-sent changes 1 and 2. Both were already implemented and committed; the session confirmed this (tests pass) and noted the "operators cannot create orders" decision.
3. The user sent change 3. The work on disk was reviewed against the requirement, the test fixed, the full checks and browser verification run, the round notes written. The user then said "Commit the working tree changes with a sensible message" → commit `35d2fba`.
4. The user sent changes 4 and 5. Change 4 was implemented and verified as above. Change 5 was implemented up to its unit tests.
5. Mid-turn, the user said "START WORKING ON CHANGES NUMBER 6 & 7". The plan became: finish 5's tests, do 7 (it depends on 5's Current Status), then 6. Change 7 was implemented up to the unit tests and audit; the workflow run showed the 18 expected-behaviour failures listed in section 7.4.
6. The user asked for this context file.

## 12. Verbatim user preferences and instructions seen in this session
- "Preserve the existing functionality, architecture, and design consistency, and avoid unnecessary modifications."
- Every change must be implemented on both the frontend and the backend, use real database records, preserve history, and be tested with both operator and higher-level accounts where roles matter.
- "Do not simply change the displayed labels or hardcode status values" (change 5); "Do not simply adjust the displayed KPI numbers" (change 7); "Do not compromise data consistency or remove necessary validations to improve speed" (change 6).
- Tablet use is primary for operators.
