# Chromia ERP — change round of 19 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `4cedebb` (the 16 Dec round's change 1, `main`), on branch `chromia-round-19-12-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Daily Activities, a new section shared with Robo ERP: what each operator worked on in their shift, with times held to Attendance (the operator's side only) | Done |
| 2 | Daily Activities table redesigned (ruled, tinted header, alternate rows), and Attendance's Downloads results to match | Done |
| 3 | Daily Activities: the ERP column is now Line, and + Add Operator for the Incharge and above. Attendance: S.No. The current 12 operators | Done |
| 4 | Daily Activities checked again against its specification, which was given a second time, and corrected where it did not hold | Done |
| 5 | Daily Activities: a Date field, earlier dates for the In-Charge and above, and a Downloads subsection for them | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Daily Activities — a new section shared with Robo ERP

#### Requirement (as given, condensed)

> A new section **Daily Activities**, interconnected between Chromia ERP and Robo ERP exactly like Attendance: an entry or update in either shows in the other. The same 12 operators, names and sequence as Attendance. For now from the **operator's point of view only**; Incharge and higher-level features come in the next task. Columns: S.No., Operator Name, ERP, In-Time, Out-Time, Today's Activities, Remarks / Notes, Action. ERP, In-Time and Out-Time come from Attendance and cannot be entered or edited here. Today's Activities divides the shift into its main activities, not an hourly log: Add Activity (description, Time From, Time To) and + Add Next Activity. The first Time From is the In-Time, each later one is suggested from the previous Time To, and the last Time To is the Out-Time. Operators may enter later in the day; never use the current time as an activity's end. Attendance is the boundary: refuse invalid, overlapping or out-of-shift times. Move the suggested Time From when the previous Time To changes. Remarks / Notes is a column of its own. Edit changes earlier activities, times and remarks under the same rules. Clean, ruled, tablet-friendly table; one record per operator and date, no duplicates; the shared database and the approach Attendance uses; Attendance itself undisturbed.

#### What was there

- Nothing for activities. Attendance was the only section the two ERPs share: the same files in both repos, one API function behind each ERP's own gate, one set of tables.

#### Decisions taken (for the owner to confirm or change)

- **Today only, for everybody.** The page shows today, with no date picker. A saved day stays in the database but has no screen yet; looking back belongs with the Incharge features to come. (Since change 5 the Plant In-Charge and above may pick an earlier date; the tablet still has today only.)
- **Who may enter.** As in Attendance, the line's tablet enters for any operator on the list. Nobody is refused by name.
- **Attendance is never copied.** ERP, In-Time and Out-Time are read from Attendance each time. "Starts at the In-Time" and "ends at the Out-Time" are stored as just that, so a later correction in Attendance carries through.
  - A saved time that no longer fits a corrected Attendance stays as it was, with a note asking for Edit.
- **No Out-Time yet.** The last activity may be left open ("till Out-Time") and takes the Out-Time when it is marked. The clock is never used.
- **Breaks.** A later Time From may be moved on from the previous Time To, so a break can be left out. Part of the shift with nothing entered is a quiet reminder, not a refusal.
- **Not marked in, or on leave all day.** The row says so, and there is nothing to enter.
- **Night shift.** A shift that started yesterday and ended today (or is still open) stays on today's page on the date it started, so it can be filled in the next morning. Times after midnight say so. Since change 4, so does a shift that ended late yesterday evening.
- **Two shifts in a day** sit in the operator's one row, each with its own activities. Remarks are one per date.
- **Two people at once.** A screen opened before somebody else's save is refused, and offers the latest. Neither overwrites the other.
- **Times are on the 24-hour clock**, shown and typed as in Attendance: 12:00, 13:00, 22:00, 00:00 (owner, later the same day: "Remove the AM & PM option"). Typing is digits only; 1845 becomes 18:45, and 22 on its own is 22:00.
  - A time is taken as typed: 0200 is 02:00, never 14:00. On a morning's shift it is refused, with what to type for the afternoon (since change 4, also before the Out-Time is marked).
- **Keeping up to date.** The page reads again every 20 seconds while it is on screen, and when it is returned to.
- **Limits:** 300 characters for a description, 1000 for remarks, 20 activities in a shift.

#### Implemented

- `src/lib/daily-activities/activities.ts`: the rules, with no database and no clock.
- `src/lib/daily-activities/server.ts`: `dailyActivitiesApi`, the one handler. GET `day` is today's page; PUT `day` saves one operator's date and answers with the fresh page. Every save is checked again here, is one transaction, and writes the audit log.
- `src/components/daily-activities/DailyActivitiesClient.tsx`: the table and the entry under the operator's row. (Its layout was redone in change 2.)
- `src/app/chromia/daily-activities/page.tsx` and `src/app/api/chromia/daily-activities/[...path]/route.ts`: Chromia's page and its gate.
- The sidebar and the page order: Daily Activities, directly after Attendance.
- Tests:
  - `tests/dailyActivities.test.ts` (21, node, identical in Robo);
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
  - node tests 125 (104 + 21);
  - Daily Activities check 39, attendance check 78, workflows 228 steps with the full audit after each, audit 152, all on the test database.
- **Robo ERP:** typecheck clean; `npm test` 879 (858 + 21).
- **Not run:** `npm run build`, in either repo.
- **Browser, both ERPs at once** on one throwaway database holding both ERPs' tables (dropped afterwards), as each line's tablet:
  - entered in Robo, it showed in the Chromia page already open, without a reload;
  - edited in both at once, the second save was refused and "Show the latest" brought the first;
  - Saravanan .L marked out in Attendance at 17:18: his open last activity became 10:45 – 17:18;
  - a night shift 22:00 – 06:12, divided at 02:30;
  - a blank description was refused, with the cursor put in it.
- **Browser, Chromia** on the test database: the owner's example (06:15 – 10:45 – 14:00 – 18:54) entered by typing only the two middle times. In Edit, moving the first Time To to 11:30 moved the next Time From with it, and 21:30 was refused as outside the Attendance time.
- **Browser, after the change to 24-hour times** (Chromia, test database; Robo has the same screen file and was checked by its tests): the owner's example saved as 06:15 – 10:45 – 14:00 – 18:54; 02:00 was refused as outside 06:15 to 18:54, and with no Out-Time yet it showed the past-midnight note; 24:60 was refused.
- **Sizes:** 1440, 1366 and 1024 wide, 768 × 1024, and 390 (a phone, where the table itself scrolls sideways a little).

#### Main ERP notes

- In the main ERP both doors open onto one set of tables, so that is where the two ERPs really share. In these two standalone repos each has its own database, as with Attendance.
- The port needs a numbered SQL script with the same two tables, run before the code; `lib/daily-activities/server.ts` writes inside `unlessViewing`, so it joins the list in `viewAsSource.test`.
- The operator names come from the roster in the database. The live roster has the current 12. This repo's local roster was an older one, brought up to date in change 3.

---

### Change #2: Daily Activities — a ruled, professional table, and the Downloads results to match

#### Requirement (as given, condensed)

> Redesign the Daily Activities table to the look of a modern enterprise ERP: consistent alignment, column widths, padding and row heights; subtle vertical lines between every column and horizontal ones between rows; a slightly darker header; subtle alternating row shades; a professional palette for headers, body, borders, hover and action buttons; a Today's Activities column wide enough and neatly arranged; Edit buttons aligned and visually distinct; consistent typography with more prominent headings; responsive, especially on tablets, with horizontal scrolling where necessary rather than squeezed columns. The whole table, its operator rows and activity details included, and the Downloads results table wherever applicable. UI only: no change to functionality, database, business logic, permissions, validations or workflows.

#### What was there

- Change 1's table: thin grey lines, and on an upright tablet two lines per operator in place of columns.
- Attendance → Downloads → Show results: a plain list with no vertical lines.

#### Decisions taken (for the owner to confirm or change)

- **"The Downloads results table"** is the one under Attendance → Downloads → Show results, which both ERPs share. Each ERP's own Downloads section keeps its look: there the preview carries the colours of the Excel sheet it stands for.
- **One layout at every width.** The eight columns keep their widths, and a screen too narrow for them scrolls the table sideways.
  - On a tablet on its side, S.No. and the name stay in place at the left and Action at the right, so Edit is always in reach.
  - On an upright tablet only the name stays in place, to leave room for the activities.
  - The entry under a row does not scroll with the table.
- At 1280 wide and up, the whole table fits.

#### Implemented

- `src/components/RegisterTable.tsx` (new, shared with Robo): the look in one place, for both tables. Header, cells, lines, alternate rows, the total row, and the frame that scrolls.
- `src/components/daily-activities/DailyActivitiesClient.tsx`: fixed column widths; each activity is a numbered step with its times beside it; Edit is a solid button.
- `src/components/attendance/AttendanceClient.tsx`: the Downloads results only. Columns, rows, figures and the Excel are the same.

#### Database

- None.

#### Verified

- With change 3, below.

---

### Change #3: Line, the current 12 operators, + Add Operator in Daily Activities, and S.No. in Attendance

#### Requirement (as given, condensed)

> Change the 3rd column's name from "ERP" to "Line". The operators shown are not the current 12; these are, so update them: Jagadeesh V, Rajesh, Saravanan .L, Kiran, Praveen Kumar S., Venkatraj K, Ukumar.M, Aaquib Arafat, Sebul, Mani Bharathi, Piku Mandal, Sabi. At the top of the Daily Activities table, a "+ Add Operator" button for the Incharge and upper-level authorities, just like Attendance; a new operator added in Attendance should also show here. Add S.No. in the Attendance section too: (1) Jagadeesh V, (2) Rajesh…

#### What was there

- The column was headed ERP. What it shows was already the Line marked in Attendance.
- This repo's local list was the older 12. The live list and Robo's local list already had the current 12.
- Daily Activities already read Attendance's own list, but only Attendance had + Add Operator.
- The Daily Attendance register had no numbers.

#### Decisions taken (for the owner to confirm or change)

- **The heading reads "Line"**, in the same case as the other headings. Its values stay Robo, Chromia, or Robo + Chromia.
- **One panel over one list.** + Add Operator in Daily Activities opens the panel Attendance has, with Rename, Remove and Restore, and goes through Attendance's own API. So the rules, the rights (the Plant In-Charge and above) and the audit trail are the same ones. The line tablets have no button, and the API refuses them.
- **A new operator is last in the list**, at once on the page they were added from, and on the other page and the other ERP at their next read.
- **The old names were renamed, not re-created**, so each person keeps their attendance and leave: Jagadeesh → Jagadeesh V, Praveen S. → Praveen Kumar S., Venkatraj → Venkatraj K, U Kumar → Ukumar.M, Aaquib → Aaquib Arafat. Piku Mandal and Sabi are new.
- **Shiva and Yogender Reddy (now written Yougendra Reddy .J, as in the main ERP) are off the list, not deleted.** Restore puts them back.
- **S.No. counts operators, not lines.** The number stands on the operator's first line; a second shift, a leave, or last night's shift under it takes none. It is the place in the list on screen, so it never skips a number.
- **The Attendance download has no S.No.** The Downloads results and their Excel keep the columns they had.

#### Implemented

- `src/components/attendance/OperatorManager.tsx` (new, shared with Robo): Attendance's panel, moved out of its screen unchanged so that both pages draw it.
- `src/components/daily-activities/DailyActivitiesClient.tsx`: the Line heading and + Add Operator. It is handed the login's rights and Attendance's door by its page.
- `src/app/chromia/daily-activities/page.tsx`: reads the rights from the session, as Attendance's page does.
- `src/components/attendance/AttendanceClient.tsx`: S.No. on the register.
- `src/lib/daily-activities/activities.ts`, `server.ts`: the field is named after the Line.
- `prisma/seed-attendance.ts`: the current 12, the five renames and the two who left. It is now the same file as Robo's, and can be run again without harm.
- Tests: `tests/attendanceRoster.test.ts` (14, from Robo, with two new: one panel on both pages, and the numbering); one more in `tests/dailyActivities.test.ts`; four more checks in `scripts/workflow/daily-activities-check.ts`.

#### Database

- No migration. `npm run db:seed:attendance` was run on the local `chromia_erp`, after a backup (`db-backups/chromia_erp-before-operators-2026-12-19.dump`), and on `chromia_erp_test`.
- In `chromia_erp` the attendance and leave rows are unchanged, and its active list is the same as Robo's local one, in the same order.

#### Verified (changes 2 and 3 together)

- **Tests:**
  - typecheck clean; the production build passes;
  - Vitest 779 in UTC and in IST;
  - node tests 140 (125 + 15);
  - Daily Activities check 43, attendance check 78, workflows 228 steps with the full audit after each, audit 152, all on the test database.
- **Robo ERP:** typecheck clean; the production build passes; `npm test` 882 (879 + 3). The 12 shared files are identical in both repos, apart from line endings.
- **Browser, as the Incharge** (Chromia on its test database, Robo on a throwaway one):
  - an operator added in Daily Activities was number 13 in Attendance, and one added in Attendance was number 14 in Daily Activities;
  - a name already on the list was refused;
  - both were removed again;
  - the register numbered 1 to 12 past a night shift, a second shift and two leaves.
- **Browser, as the line's tablet** (Robo): no + Add Operator on either page.
- **Sizes:** 1440, 1366, 1280, 1024 × 768, 768 × 1024 and 390. No cell is cut off and the page itself never scrolls sideways. Every field of the entry and its Save button stay on screen however far the table is scrolled. S.No. makes no row of the register taller on a tablet, and the register scrolls no further than it did.

#### Main ERP notes

- Nothing to run on the live database: its roster already has the current 12, and neither change has a migration.
- Both of its Daily Activities pages need the `attendance` and `rights` props, as here and in Robo.

---

### Change #4: Daily Activities — checked again against its specification

#### Requirement (as given)

> The specification of change 1, given a second time, word for word.

#### What was there

- The section, built in change 1 and redesigned in changes 2 and 3. So it was not built again: every point was checked against it, and what did not hold was corrected.

#### Decisions taken (for the owner to confirm or change)

- **What the owner decided after the specification stands:** 24-hour times, the column headed Line, the current 12 operators, + Add Operator, and the ruled table.
- **Before the Out-Time is marked, a time earlier than the In-Time is refused.** It used to be taken as the next day's, so 05:30 on a shift from 06:15, or 02:00 typed for 14:00, was saved. The message names the time to type instead.
  - This goes by the date of the page, never by the clock. A night shift still running takes 02:00 once it is past midnight.
- **Edit is on every row that is marked in**, so a remark can be written with no activity entered.
- **After the In-Time is taken back in Attendance**, what was entered can still be removed, and nothing more can be added.
- **An open entry is kept** while its operator goes to another section, for instance to mark the Out-Time in Attendance. Save and Cancel end it.
- **A shift that ended late in the evening is entered the next day.** Asked as the closing question of this change; the owner answered "Yes, next morning too". A shift that ended at 20:00 or later stays on the next day's page too, all day, as one that ended after midnight does
  - "Late" is from 20:00 (`LATE_EVENING` in `activities.ts`), so the 14:00 – 22:00 shift is in and a day shift ending at 18:54 is not, which keeps yesterday's day shifts off the morning's page.
  - It stays all day, not only the morning, as a shift ending at 00:10 already did: 23:50 and 00:10 are treated alike.
  - Its record is still the date it started on, and its times are held to its own In-Time and Out-Time.

#### Implemented

- `src/lib/daily-activities/activities.ts`:
  - a shift carries the page's date (`today`), which bounds an open shift;
  - clearer sentences for a time before the In-Time;
  - `withTimeTo` keeps a typed start that gave way to a slip (`typedFrom`), and gives it back when the slip is put right.
- `src/lib/daily-activities/server.ts`:
  - sends and checks with the page's date;
  - allows removal with no In-Time;
  - recognises the same save sent twice;
  - an operator taken off the list on a day of leave stays in the day's list, as in Attendance, so the S.No. agree.
- `src/components/daily-activities/DailyActivitiesClient.tsx`:
  - an activity's times stand under its description where the table is narrow, so they are in view on a tablet held sideways;
  - a second tap on a time selects all of it again;
  - no connection, an ended login and an out-of-date page are said in plain words;
  - a swipe on the table does not turn the page while an entry is open (`data-no-swipe`);
  - the second tap of a double tap on Save does nothing;
  - the saved row is brought into view;
  - names for screen readers.
- `src/components/Toast.tsx`: drawn on the body. Inside Chromia's page, which the swipe moves with a transform, it sat at the top of the page, out of sight once scrolled.
- `src/components/attendance/OperatorManager.tsx`: a name for the Rename box.
- Tests: three more in `tests/dailyActivities.test.ts`, and five more checks in `scripts/workflow/daily-activities-check.ts`.

#### Database

- None.

#### Verified

- **Tests:**
  - typecheck clean; the production build passes;
  - Vitest 779 in UTC and in IST;
  - node tests 143 (140 + 3);
  - Daily Activities check 48, attendance check 78, workflows 228 steps with the full audit after each, audit 152, all on the test database.
- **Robo ERP:** typecheck clean; the production build passes; `npm test` 885 (882 + 3). The shared files are identical in both repos, apart from line endings.
- **Browser, both ERPs at once** on one throwaway database holding both ERPs' tables (dropped afterwards), with touches:
  - the owner's example, entered in Chromia, showed in Robo's open page about 15 seconds later without a reload. The Out-Time, once marked, ended the last activity. An edit in Robo showed in Chromia;
  - every correction above was tried in the way it had failed;
  - as before: two tablets on one operator, a night shift, two shifts, a leave, breaks, and removing the first, middle and last activity.
- **Sizes:** ten, from 390 to 1920 wide. The times are in view from 1024 wide up. On an upright tablet or a phone the table is scrolled sideways to reach them.

#### Main ERP notes

- No migration.
- `Toast.tsx` is used by other sections there too: compare before replacing it.
- `today` is a new field on each shift of the page's answer, so the handler and the screen go together.

---

### Change #5: Daily Activities — Date field, earlier dates for the In-Charge, and Downloads

#### Requirement (as given, condensed)

> 1. A Date field on Daily Activities, with Attendance's date handling. For operators it is filled in by itself on Indian Standard Time; they cannot pick or reach an earlier date, and add and edit only on the current IST date.
> 2. Operators: view, add and edit their activities for the current IST date only; no earlier dates, no changing earlier records. Incharges and upper-level authorities: pick earlier dates, view any operator's activities, and edit any operator's activities, earlier records included; restricted to those roles.
> 3. Verify with the Robo Operator, Robo Incharge (Gibin), Chromia Operator and Chromia Incharge (Gibin) accounts that the permissions are right and the shared data stays in step between the two ERPs.
> 4. A Downloads subsection at the bottom of the page, for Incharges and above only, never shown to operators: Operator Name (the 12 operators), Period (Today, Yesterday, Any Single Date, Last Week, Last Month, Custom Date Range, All Records, with the date fields each needs), Show Results (a structured table) and Download Excel (the same records, well formatted).
> 5. Rights enforced in the screen and in the API; IST dates and boundaries throughout; real records from the shared database; the Excel exactly the operator and period chosen; nothing else changed.
>
> In the same message the owner also pasted the table redesign of change 2 again, word for word. That table was already in place, so nothing was redone; the new Downloads table uses the same ruled look (`RegisterTable.tsx`), as it asked.

#### What was there

- The page showed today only, for everybody, with the date as a box, not a field. The API had no rights of its own: anyone the module's gate let in could save on today's page.
- Attendance already draws exactly this line: `rights.anyDate` and `rights.downloads` (`lib/plantAccess.ts`) are true for the Plant In-Charge and above, false for the line tablets; its API refuses the tablet another date with `ONLY_TODAY` and Downloads with `NOT_YOURS`.

#### Decisions taken (for the owner to confirm or change)

- **The same rights as Attendance, read from the same place.** `anyDate` opens earlier dates; `downloads` opens Downloads. So the Plant In-Charge, the Robo and Chromia In-Charge logins, Gibin's Chromia job and admins have them; the two line tablets do not. The refusals are Attendance's own sentences.
- **The tablet's date is not a field.** It shows today's date on IST, as Attendance's tablet does, and is never sent a date: the server uses its own IST today.
- **The tablet's "today" still includes last night's shift and yesterday evening's late one**, on the date each started. That is how the operator fills in a shift that ended after they left (changes 1 and 4). Nothing else from an earlier date can be opened or changed.
- **The In-Charge's picker stops at today.** A date still to come is refused by the API too. An earlier date shows that day's page as the tablet saw it, and can be corrected under the same rules: times held to Attendance, in order, no overlaps. The picker is held while an entry is open. "Back to today" returns to following the calendar.
- **Downloads lists one row per activity** with the Line, In-Time and Out-Time of its shift and the times as the page shows them. On screen, a record's date, operator and remarks are written once beside its activities; in the Excel every row is complete, so it sorts and filters. A record with only a remark is one row.
- **Operator Name** lists the 12 on the roster, with "All operators" first as in Attendance's Downloads; anyone taken off the roster is listed under "Off the roster".
- **Last Week is the last 7 days and Last Month the last 30**, today included, counted back from today as Attendance's Last week is. The exact dates are written over the results.
- **Testing with the four accounts:** they exist on the live main ERP only. These two local copies have no sign-in page; each runs as a login chosen by a setting. So each account's exact role was used instead: the ROBO tablet, `ROBO_INCHARGE`, the CHROMIA tablet, and CHROMIA held as a second job (Gibin's Chromia job). The passwords were not used anywhere.

#### Implemented

- `src/lib/daily-activities/server.ts`:
  - reads the login's rights (`plantRightsOfUser(await currentUser())`);
  - `GET day?date=` for the In-Charge, refused to the tablet (`ONLY_TODAY`), and a date still to come refused to everybody (`NOT_YET`);
  - the In-Charge saves any date up to today, held to all that date's shifts in Attendance;
  - `GET records` and `GET export` (the spreadsheet, `xlsx-js-style`, styled as Attendance's), refused to the tablet (`NOT_YOURS`, 403).
- `src/lib/daily-activities/downloads.ts` (new): the periods, their dates, the words over the results, the file name, and the records as the table and the sheet show them. Pure, so the node tests reach it.
- `src/components/daily-activities/ActivityDownloads.tsx` (new): the subsection.
- `src/components/daily-activities/DailyActivitiesClient.tsx`: the picker and "Back to today" for `rights.anyDate`, a note on an earlier date, the column reads "Activities" there, and Downloads for `rights.downloads`.
- `src/lib/daily-activities/activities.ts`: `LATE_EVENING` and the late-evening shift on the next day's page (change 4's closing question).
- Tests: four more in `tests/dailyActivities.test.ts`; twenty more checks in `scripts/workflow/daily-activities-check.ts`. They cover the earlier dates for each role, Downloads refused to the tablets, each period on the plant's calendar at ten past and five to midnight, and the spreadsheet holding exactly the rows on screen.

#### Database

- None.

#### Verified

- **Tests:**
  - typecheck clean; the production build passes;
  - Vitest 779 in UTC and in IST;
  - node tests 147 (143 + 4);
  - Daily Activities check 68, attendance check 78, workflows 228 steps with the full audit after each, audit 152, all on the test database.
- **Robo ERP:** typecheck clean; the production build passes; `npm test` 889 (885 + 4). The shared files are identical in both repos, apart from line endings.
- **Browser, both ERPs at once** on one throwaway database (dropped afterwards), with touches, in two pairings:
  - **Chromia In-Charge with the Robo tablet:**
    - the In-Charge opened yesterday, corrected Rajesh's remark, and stayed on that date;
    - the tablet had no picker, no Downloads and no + Add Operator. Asked directly, the API refused it yesterday's page, the records, the spreadsheet and a save on yesterday;
    - the tablet entered Saravanan .L's 14:00 – 23:50 shift of the evening before, on its own date;
    - each side's entries showed on the other without a reload;
    - Downloads for Rajesh, Last Week: 2 records and 4 activities, and the Excel held the same 4 rows.
  - **Robo In-Charge with the Chromia tablet:**
    - the In-Charge corrected a record from three days back;
    - a date still to come was refused;
    - the tablet was refused the same four things through its own door;
    - All Records: 8 rows on screen and 8 in the Excel, in the same order.
- **Sizes:** 1180 × 820 and 768 × 1024. The fields stay at touch height, the page never scrolls sideways, and the results table scrolls in its own frame.

#### The whole section in both ERPs (owner, 21 Dec 2026)

> "Since this section is for both (Robo and Chromia ERPs), it should be interconnected, so all the codebases related to this complete Daily Activities section should contain in both the ERPs."

- **Already the same file in both:** the module (`lib/daily-activities/activities.ts`, `downloads.ts`, `server.ts`; `components/daily-activities/DailyActivitiesClient.tsx`, `ActivityDownloads.tsx`), what it is drawn and fed with (`RegisterTable.tsx`, `Toast.tsx`, `ui.tsx`, `attendance/OperatorManager.tsx`, `lib/attendance/*`, `lib/robo/exportStyle.ts`, `prisma/seed-attendance.ts`), and its tests.
- **Was in Chromia ERP alone, now in both:** the API check, `scripts/workflow/daily-activities-check.ts`, with the four small helpers it loads (`attendance-stub.cjs`, `attendance-user-stub.cjs`, `stub-next.cjs`, `next-cache-stub.cjs`), and `npm run test:activities` in Robo's `package.json`. The check read Chromia's audit table by name; it now reads whichever table the ERP keeps (Robo ERP's `action_log`, Chromia ERP's `chromia_audit_log`), so one file serves both. The two stubs' opening comments now name both checks that load them.
- **Each ERP's own, by necessity:** the page and the API route (`/chromia/…` here and `/robo/…` there, each behind its own module's gate, about 30 lines that only hand over to the shared files), the sidebar row, and the migration, numbered in each ERP's own history (`0018_daily_activities` here, `0008_daily_activities` in Robo), with the same SQL word for word. `lib/plantAccess.ts` also stays each ERP's own: Robo's adds its Robo and Chromia In-Charge logins and the Cleaning and Master Lists rights, which Chromia ERP does not have; the rights Daily Activities reads (`anyDate`, `downloads`) are the same in both.
- **Checked:** `npm run test:activities` 68 / 68 in Chromia ERP (on `chromia_erp_test`) and 68 / 68 in Robo ERP (on a throwaway database built from Robo's own migrations, dropped afterwards); typecheck clean in both; Robo's `npm test` 889 / 889. The 24 shared files compared equal, apart from line endings.

#### Main ERP notes

- No migration.
- `lib/daily-activities/server.ts` now imports `currentUser` (`@/lib/rbac`) and the rights from `@/lib/plantAccess`, as Attendance's server does. Both exist there.
- `routeCaps.plantOperatorRefused` in the main ERP should list `/api/robo/daily-activities/records|export` and the Chromia twins with Attendance's Downloads, so the edge refuses them too.
