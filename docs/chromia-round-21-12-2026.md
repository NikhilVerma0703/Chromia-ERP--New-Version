# Chromia ERP — change round of 21 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `30a3bbd` (the 19 Dec round, `main`), on branch `chromia-round-21-12-2026`.
Shared with Robo ERP: the same work there is CR-019 (`docs/change-requests/CR-019-daily-activities-in-time-date-and-look-2026-12-21.md` in that repo).

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Daily Activities lists only the operators whose In-Time is on the page's date; a shift stays with the date it began | Done |
| 2 | The Daily Activities table in neutral greys, with taller rows and larger operator names | Done |

---

### Change #1: Daily Activities — operators by the date of their In-Time

#### Requirement (as given, condensed)

> Today's Daily Activities shows only the operators whose Attendance In-Time was recorded today, on IST. An operator whose
> In-Time was yesterday or earlier is not shown, even if the Out-Time was today. The owner's example: Saravanan .L, In 14:15
> on 20/12/2026, Out 06:03 on 21/12/2026, must not appear on 21/12; his record stays with 20/12/2026. The same for every
> operator and every date, in both ERPs. The In-Time date decides, never the Out-Time. Overnight calculations, Attendance
> and everything else unchanged.

Asked before building: should operators with no In-Time that day still be listed? The owner chose **only the operators
marked in that day**.

#### What was there

- Every operator on the roster was listed, with "Not marked in yet" or "On leave all day" when there was no In-Time.
- Today's page also carried two shifts over from yesterday, on the date each began: a shift that ran past midnight ("Night
  shift from …") and one that ended at 20:00 or later ("Evening shift of …", the `LATE_EVENING` rule of 19 Dec, change 4).

#### Implemented

- **A date's page has the shifts whose In-Time is on that date, and no others** (`shiftsOnPage`). A shift that began the day
  before stays on that date's page, however late its Out-Time. Both carry-overs and `LATE_EVENING` are gone.
- **Only the operators marked in on the date are listed** (`isOnPage`), in the roster's own order. Operators not yet marked in,
  and those on leave all day, are not listed. Each appears as soon as their In-Time is entered in Attendance. The S.No.
  counts the rows shown.
- One exception: an operator whose In-Time was later taken back in Attendance stays listed while activities or remarks
  entered on it are still on record, so they can be taken off. Once nothing is left, they drop off.
- An empty page says so: "Nobody is marked in today yet." (or "on dd/mm/yyyy" for an earlier date).
- **The line tablet** saves today's records only. The API already allowed only the shifts on the tablet's page, and that
  page is now today's shifts, so a save to yesterday's record is refused with `TODAY_ONLY`. A night shift's activities are
  therefore entered on its own date: by the tablet before midnight, or afterwards by the In-Charge and above, who open
  that date (unchanged).
- Unchanged: the overnight timeline (a time after midnight belongs to the next date), Attendance, the records and their
  dates, the rights, Downloads.

#### Files

- `src/lib/daily-activities/activities.ts`: `shiftsOnPage` by date only, `isOnPage`; `LATE_EVENING` removed.
- `src/lib/daily-activities/server.ts`: reads only the date's attendance; lists by `isOnPage`.
- `src/components/daily-activities/DailyActivitiesClient.tsx`: the carried-over labels removed, the empty-page sentence,
  the page's opening line.
- `tests/dailyActivities.test.ts` and `scripts/workflow/daily-activities-check.ts`: the old carry-over cases replaced with the
  new rule's.

#### Verified

- `npm run test:activities` on `chromia_erp_test`: 72 / 72, including:
  - nobody listed before they are marked in;
  - a night shift begun at 22:00 on its own date, gone from the next day's page after midnight and after its Out-Time;
  - the tablet refused it the next morning, and the In-Charge entering it on its date;
  - a late-evening shift entered before midnight;
  - a new operator listed once marked in;
  - the page matching Attendance's marked-in operators in order.
- `tests/dailyActivities.test.ts` 29 / 29 (the owner's example among them); `attendanceLeave` and `attendanceRoster` pass;
  `tsc` clean.
- In the browser: today's page lists only the operator marked in today. 20/12 opened by the In-Charge shows its own date's
  operators, with the empty-page sentence where there are none.

#### Main ERP notes

The same files as in Pacific-ERP. No database change.

---

### Change #2: Daily Activities — the table's look

#### Requirement (as given)

> Improve the UI of the table: the dark blue/cyan colour looks unprofessional. The rows should be wider, and the operators'
> names larger.

#### Implemented

- **Neutral slate greys** in `src/components/RegisterTable.tsx`: a light grey header, white and near-white rows, a grey row
  under the pointer, a quiet grid, and a white frame with a light shadow. The file is shared, so Attendance's Downloads
  results and Daily Activities' Downloads results take the same greys and stay one design.
- **The Daily Activities table:**
  - taller rows (`roomyCell`, 16 px top and bottom);
  - operator names at 16 px, In-Time and Out-Time at 15 px;
  - wider Operator Name, Line, In-Time, Out-Time, Remarks and Action columns. It still fits a laptop screen with the
    sidebar open without scrolling sideways, and scrolls on a tablet held upright, as before;
  - **Edit** is a white button with a grey border, and **+ Add Activity** has a dashed grey border;
  - the activity times, step numbers and the open entry are in the same greys.
- The ERP's primary buttons (Save, Show Results) and the sidebar keep the ERP's own colour.

#### Verified

At 1257 px wide with the sidebar the table fits without scrolling. The header is `rgb(241, 245, 249)`, the names 16 px, and
a row with two activities is 138 px tall.
