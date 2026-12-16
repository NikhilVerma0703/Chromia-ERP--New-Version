# Chromia ERP — change round of 16 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `e79e8bf` (the 12 Dec round's change 1, `main`), on branch `chromia-round-16-12-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Attendance (shared with Robo ERP): leave from Leave Taken shows on the operator's line in Daily Attendance, in its type and colour; leave for part of a day, with attendance after it ends | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Attendance — leave in Daily Attendance, and part-day leave (Robo ERP and Chromia ERP)

The two requests sent together ("Display Approved Leave in Daily Attendance" and "Leave Visibility and Partial-Day Leave Support") are one change: the second contains the first.

#### Requirement (as given, condensed)

> When an authorised In-Charge records leave in Leave Taken, the operator's row in Daily Attendance for that date shows the exact leave type (e.g. Uninformed Leave) in a distinct, professional colour instead of "-". Match by operator and date; added, edited and removed leave is reflected automatically, and existing historical leave too. For a leave of some hours (e.g. 06:00–10:00), Daily Attendance shows the leave and its interval; the interval counts as leave, not absence. After it ends the operator enters their In-Time (e.g. 10:15) and later their Out-Time from their own tablet login. Do not block attendance just because a leave exists that day: refuse entries inside the leave interval, allow valid entries after it. Keep working hours accurate and separate from leave. One shared attendance module and database logic for both ERPs, the same rules; the In-Charge enters and edits full-day and time-based leave; keep shift timings, overnight shifts, multiple shifts, working-hour calculations and role permissions. Professional, tablet-friendly. Test full-day leave, part-day leave, attendance after leave ends, leave edit/removal and historical records.

#### What was there

- **Leave Taken** (In-Charge only; hidden from the line tablet since 26 Oct) stored each leave in `attendance_leave`: date, operator, type (Informed / Uninformed, since 3 Nov), From and To (both blank = full day; one time alone was accepted), reason, remarks.
- **Daily Attendance** did not read `attendance_leave` at all. An operator on leave showed "-" in every column and could be entered as present over it.
- The only use of leave in Daily Attendance was the previous-day hold: **any** leave on the previous date cleared it.
- The two ERPs' copies of the shared files had drifted:
  - Robo had the 17 Nov review fix in `server.ts` (the Out date in the log; a cleared Out date box read from the times again).
  - Chromia had the 1 Dec "one save at a time" lock in `AttendanceClient.tsx`.

#### Decisions taken (for the owner to confirm or change)

- **How leave shows.** Each leave is a line of its own on the operator's register, in time order among their shifts. A leave before the shifts goes above them; one between two shifts goes between them.
  - The line carries the type in words with its colour: Informed green, Uninformed red, the same two colours Leave Taken already uses.
  - It shows the hours, or "Full day".
  - For part of a day it shows the time away ("4h of leave · not counted in working hours") and "Mark in from 10:00".
  - A leave written before types existed reads "Leave", in grey.
- **What the tablet sees.** The tablet sees the type, hours and time away, but not the reason or remarks. Those stay in Leave Taken, which the operator login still does not see (owner, 26 Oct).
- **Full-day leave.** The leave replaces the operator's line, so there is no Enter. No attendance can be entered for that date, by the tablet or the In-Charge. To enter attendance, change the leave to part of the day or remove it.
  - The night shift from the evening before, running into the morning, belongs to the previous date and is not affected.
- **Part-day leave.** No shift may overlap the leave:
  - an In-Time inside it is refused ("It can be 10:00 or later");
  - a shift before it must be marked out by the time the leave starts;
  - a shift after it is entered as usual, by the normal tablet rules (In within 10 minutes of now, Out stamped by the clock).
  - The leave's end time itself is allowed: In at exactly 10:00 after 06:00–10:00.
  - A To earlier than the From runs into the next morning, as a shift's Out does. The checks reach across midnight both ways: last night's Out may not fall in this morning's leave.
- **Working hours.** Still In to Out only. Leave is never added to or subtracted from them, and no column, total or download changes.
- **Leave Taken form.** A **Full day / Part day** choice:
  - Part day asks for both From and To, and shows the length ("4h of leave").
  - One time alone is no longer accepted for a new leave or a change of hours. Older one-time records still show and still work.
- **Keeping the two registers in step.** A leave cannot be recorded over attendance already entered for that operator, or over another of their leaves. The error says what is in the way.
  - An edit is checked only for what it changes, so a reason or remark can always be corrected.
- **Previous-day hold.** Only a **full-day** leave on the previous date clears it now. With part-day leave, a shift worked after the leave must be finished like any other.
  - Without this, last night's shift after a morning's leave would no longer be offered for its Out.
- **Old records.** Leave is read live whenever the register is drawn, so every leave recorded before this change shows on its date.
  - An operator since taken off the roster still appears on a date they have leave on.
- **Refreshing.** Adding, changing or removing a leave re-reads Daily Attendance on that screen at once. Another open screen (e.g. the tablet) shows it at its next read: opening the page, after a save, or when the day changes. The server applies the rules on every save either way.
- **One module, the same rules.** The four shared files are now identical in both repos, apart from line endings:
  - `attendance.ts`
  - `server.ts`
  - `AttendanceClient.tsx`
  - the new test file

  This brings Robo's 17 Nov fix into Chromia and Chromia's one-save-at-a-time lock into Robo.

#### Implemented

- `src/lib/attendance/attendance.ts`, the rules, with no database access:
  - `leaveWindow`, `isFullDayLeave`, `leaveMinutes`, `leaveTimeError`;
  - `leaveName` / `leaveHue` / `LEAVE_NEUTRAL_HUE`;
  - `shiftLeaveClash`, which says whether a shift falls in the operator's leave and whether its In or its Out is the time at fault;
  - `leaveConflictError`, which says whether a leave would cover attendance or another leave.
- `src/lib/attendance/server.ts`:
  - `dayRegister` reads the date's leave and returns per line `leaves`, `leaveAbove`, `leaveBelow` and `onLeaveAllDay`.
  - `previousDayStates` counts full-day leave only.
  - The day PUT checks `shiftLeaveClash` against the operator's leave on the date and the dates on either side.
  - Leave POST and PATCH check `leaveTimeError` and `leaveConflict`.
  - Robo's 17 Nov fix is added.
- `src/components/attendance/AttendanceClient.tsx`:
  - `LeaveLine`;
  - no Enter on a full-day leave;
  - the same leave check under the In-Time / Out-Time while typing;
  - Daily Attendance re-read after any Leave Taken change;
  - the Full day / Part day choice;
  - the inline time errors given a readable width.
- Tests:
  - `tests/attendanceLeave.test.ts` (22, node, identical in Robo);
  - `scripts/workflow/attendance-check.ts` gains 38 checks through the shared API on the test database, as the tablet and the In-Charge on a simulated clock: full day, part day, In after the leave, an In or Out inside it refused, edit / remove, a leave between two shifts, overnight both ways, the hold after a part-day leave, an old untyped leave for an operator off the roster, and the tablet still refused Leave Taken.

#### Database

- None. `attendance_leave` already holds the type and hours; nothing is copied onto `attendance_day`.

#### Verified

- **Tests:**
  - typecheck clean;
  - Vitest 779 in UTC and in IST;
  - node tests 104 (82 + 22);
  - attendance check **78** (40 + 38) on the test database, run twice;
  - workflows 228 steps with the full audit after each;
  - audit 152 checks on the test database and 152 on the local one.
- **Robo ERP:** typecheck clean; `npm test` **797** (775 + 22).
- **Browser, Chromia** (test database, port 3003, tablet 768 × 1024; rows removed afterwards):
  - **As Gibin's Chromia job**, through Leave Taken:
    - Jagadeesh, Uninformed, Full day: his line became the red leave line, "No attendance on this date.", with no Enter.
    - Rajesh, 06:00–08:00, and Saravanan .L, 06:00–10:00: green leave lines with "2h / 4h of leave", each followed by the line to Enter.
    - Your screenshot's case, Jagadeesh 14/12/2026 Uninformed 06:00–18:00, shows "12h of leave" on that date. Enter with In 13:55 was refused under the In-Time ("It can be 18:00 or later") and Save was disabled.
    - Saravanan's leave edited to 06:00–16:00: the register showed the new hours at once.
  - **As the operator tablet:**
    - the date is fixed to today, with no Leave Taken or Downloads;
    - the same leave lines show;
    - Saravanan's Enter was refused at 13:56 with Save disabled, and a direct API save was refused too;
    - Jagadeesh had no Enter (API refused: "whole of 16/12/2026");
    - Rajesh marked in at 13:56 on Chromia Line ("Mark out now" offered).
- **Browser, Robo ERP** (a throwaway database `robo_erp_cr010_test`, port 3004, dropped afterwards; your `robo_erp` was not touched): the same three leaves showed the same way as admin and as the ROBO tablet; Saravanan was refused, Jagadeesh had no Enter, and Rajesh marked in at 13:58 on Robo Line.

#### Main ERP notes

- Port the four files (three source, one test). No migration.
- In the main ERP the `attendance_*` tables are one set behind both doors, so a leave recorded from either ERP shows on both registers.
