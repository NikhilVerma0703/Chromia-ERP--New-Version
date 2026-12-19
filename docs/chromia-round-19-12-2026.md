# Chromia ERP — change round of 19 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `4cedebb` (the 16 Dec round's change 1, `main`), on branch `chromia-round-19-12-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Daily Activities, a new section shared with Robo ERP: what each operator worked on in their shift, with times held to Attendance (the operator's side only) | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Daily Activities — a new section shared with Robo ERP

#### Requirement (as given, condensed)

> A new section **Daily Activities**, interconnected between Chromia ERP and Robo ERP exactly like Attendance: an entry or update in either shows in the other. The same 12 operators, names and sequence as Attendance. For now from the **operator's point of view only**; Incharge and higher-level features come in the next task. Columns: S.No., Operator Name, ERP, In-Time, Out-Time, Today's Activities, Remarks / Notes, Action. ERP, In-Time and Out-Time come from Attendance and cannot be entered or edited here. Today's Activities divides the shift into its main activities, not an hourly log: Add Activity (description, Time From, Time To) and + Add Next Activity. The first Time From is the In-Time, each later one is suggested from the previous Time To, and the last Time To is the Out-Time. Operators may enter later in the day; never use the current time as an activity's end. Attendance is the boundary: refuse invalid, overlapping or out-of-shift times. Move the suggested Time From when the previous Time To changes. Remarks / Notes is a column of its own. Edit changes earlier activities, times and remarks under the same rules. Clean, ruled, tablet-friendly table; one record per operator and date, no duplicates; the shared database and the approach Attendance uses; Attendance itself undisturbed.

#### What was there

- Nothing for activities. Attendance was the only section the two ERPs share: the same files in both repos, one API function behind each ERP's own gate, one set of tables.

#### Decisions taken (for the owner to confirm or change)

- **Today only, for everybody.** The page shows today, with no date picker. A saved day stays in the database but has no screen yet; looking back belongs with the Incharge features to come.
- **Who may enter.** As in Attendance, the line's tablet enters for any operator on the list. Nobody is refused by name.
- **Attendance is never copied.** ERP, In-Time and Out-Time are read from Attendance each time. "Starts at the In-Time" and "ends at the Out-Time" are stored as just that, so a later correction in Attendance carries through.
  - A saved time that no longer fits a corrected Attendance stays as it was, with a note asking for Edit.
- **No Out-Time yet.** The last activity may be left open ("till Out-Time") and takes the Out-Time when it is marked. The clock is never used.
- **Breaks.** A later Time From may be moved on from the previous Time To, so a break can be left out. Part of the shift with nothing entered is a quiet reminder, not a refusal.
- **Not marked in, or on leave all day.** The row says so, and there is nothing to enter.
- **Night shift.** A shift that started yesterday and ended today (or is still open) stays on today's page on the date it started, so it can be filled in the next morning. Times after midnight say so.
- **Two shifts in a day** sit in the operator's one row, each with its own activities. Remarks are one per date.
- **Two people at once.** A screen opened before somebody else's save is refused, and offers the latest. Neither overwrites the other.
- **Times** are shown as 06:15 AM. Typing is digits only; AM or PM is worked out from the time before it and can be changed.
- **Keeping up to date.** The page reads again every 20 seconds while it is on screen, and when it is returned to.
- **Limits:** 300 characters for a description, 1000 for remarks, 20 activities in a shift.

#### Implemented

- `src/lib/daily-activities/activities.ts`: the rules, with no database and no clock.
- `src/lib/daily-activities/server.ts`: `dailyActivitiesApi`, the one handler. GET `day` is today's page; PUT `day` saves one operator's date and answers with the fresh page. Every save is checked again here, is one transaction, and writes the audit log.
- `src/components/daily-activities/DailyActivitiesClient.tsx`: the table and the entry under the operator's row. One line per operator where there is room; two on an upright tablet, so nothing scrolls sideways.
- `src/app/chromia/daily-activities/page.tsx` and `src/app/api/chromia/daily-activities/[...path]/route.ts`: Chromia's page and its gate.
- The sidebar and the page order: Daily Activities, directly after Attendance.
- Tests:
  - `tests/dailyActivities.test.ts` (20, node, identical in Robo);
  - `scripts/workflow/daily-activities-check.ts` (`npm run test:activities`): 39 checks through the shared API on a `*_test` database.
- The rules, the handler, the screen and the test are identical in both repos, apart from line endings. The page and route are each ERP's own.

#### Database

- Migration `0018_daily_activities`, additive: two new tables, nothing existing altered.
  - `daily_activity_day`: one per operator and date (unique), with the remarks and a version number.
  - `daily_activity_entry`: its activities, in order, each on a shift of that date.
- Applied to the local `chromia_erp` after a backup (`db-backups/chromia_erp-before-0018-2026-12-19.dump`), and to `chromia_erp_test`.

#### Verified

- **Tests:**
  - typecheck clean;
  - Vitest 779 in UTC and in IST;
  - node tests 124 (104 + 20);
  - Daily Activities check 39, attendance check 78, workflows 228 steps with the full audit after each, audit 152, all on the test database.
- **Robo ERP:** typecheck clean; `npm test` 878 (858 + 20).
- **Not run:** `npm run build`, in either repo.
- **Browser, both ERPs at once** on one throwaway database holding both ERPs' tables (dropped afterwards), as each line's tablet:
  - entered in Robo, it showed in the Chromia page already open, without a reload;
  - edited in both at once, the second save was refused and "Show the latest" brought the first;
  - Saravanan .L marked out in Attendance at 17:18: his open last activity became 10:45 AM – 05:18 PM;
  - a night shift 10:00 PM – 06:12 AM, divided at 02:30 AM;
  - a blank description was refused, with the cursor put in it.
- **Browser, Chromia** on the test database: the owner's example (06:15 AM – 10:45 AM – 02:00 PM – 06:54 PM) entered by typing only the two middle times. In Edit, moving the first Time To to 11:30 moved the next Time From with it, and 09:30 PM was refused as outside the Attendance time.
- **Sizes:** 1440, 1366 and 1024 wide, 768 × 1024, and 390 (a phone, where the table itself scrolls sideways a little).

#### Main ERP notes

- In the main ERP both doors open onto one set of tables, so that is where the two ERPs really share. In these two standalone repos each has its own database, as with Attendance.
- The port needs a numbered SQL script with the same two tables, run before the code; `lib/daily-activities/server.ts` writes inside `unlessViewing`, so it joins the list in `viewAsSource.test`.
- The operator names come from the roster in the database. The live roster has the current 12. This repo's local roster is an older one and was left as it is.
