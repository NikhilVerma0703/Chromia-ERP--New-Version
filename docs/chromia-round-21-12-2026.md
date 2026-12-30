# Chromia ERP — change round of 21 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `30a3bbd` (the 19 Dec round, `main`), on branch `chromia-round-21-12-2026`.
Shared with Robo ERP: changes 1 and 2 are its CR-019, changes 3 and 4 its CR-020, change 5 its CR-021, change 8's Attendance rows its CR-023, change 11 its CR-026, change 12 its CR-031 (`docs/change-requests/` in that repo).

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Daily Activities lists only the operators whose In-Time is on the page's date; a shift stays with the date it began | Done |
| 2 | The Daily Activities table in neutral greys, with taller rows and larger operator names | Done |
| 3 | Every operator listed again; last night's shifts in a block under the table, where the line tablet enters the hours after midnight only | Done |
| 4 | The column Remarks / Notes is now Output / Productivity | Done |
| 5 | Attendance in the look of the owner's picture: navy table head, banded rows, Enter and Edit buttons, a Date box and a blue note | Done |
| 6 | The Production dashboard as design sample H: a dark board with the ring of places on the left and the same twelve KPIs, larger, on the right | Done |
| 7 | The Dashboard (KPI section) of seven pages as design sample B, a dark band like the Production dashboard's; "Recal. Tracking" renamed "Recalibration Tracking" | Done |
| 8 | Dashboard A, KPI sections C and Tables B on every page; full width; layouts for tablets and laptops; larger names in Attendance | Done |
| 9 | Stockyard: In Stock Records and Sent From Stock are two tabs beside the heading, one table at a time | Done |
| 10 | Orders: Printing Completed Slabs and Printing Pending Slabs (new names); Slabs by Design over the table each KPI opens | Done |
| 11 | Attendance: the three pale blue notes taken off (Daily Attendance, Leave Taken, Downloads) | Done |
| 12 | Attendance: Clear inside a shift's Edit, for the In-Charge; the shift leaves the date and the later shifts close up, so one shift left is a plain single-shift day | Done |
| 13 | Inventory → Finished Goods for the Chromia Incharge, as the main ERP's admin has it; closed to the Chromia operator | Done; in the main ERP from its first release of 30 Dec 2026 |
| 14 | Finished Goods: the Chromia Incharge picks a slab's bay in the table, saved as it is picked | Done; in the main ERP from its first release of 30 Dec 2026 |
| 15 | Inventory → Finished Goods for the Chromia operator: a page of its own with six search boxes, the slabs entered or corrected by hand, and a slab's bay as the one thing it can change | Done; in the main ERP from its first release of 30 Dec 2026 |
| 16 | Finished Goods, two faults of the bay list put right: "Show the next 1,000" after bays were picked, and the browser's own keys on a closed list | Done; in the main ERP from its eleventh release of 30 Dec 2026 |
| 17 | Finished Goods: after a search that failed, "Show the next 1,000" goes on with the list on the screen, and the red bar stays until a search has succeeded | Done |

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

---

### Change #3: Daily Activities — every operator, and last night's shift the morning after

#### Requirement (as given, condensed)

> If someone's In-Time was on 20 December (16:00) and the Out-Time on 21 December (07:00), the whole shift's activities show
> on 20 December, but operators should be able to enter the 7 hours of 21 December. And show all the operators in the Daily
> Activities table.

Asked before building, and answered by the owner:
- **Where** the tablet enters those hours: in a block under the table (not back in today's table).
- **What** it may change after midnight: only the hours after midnight.

#### Implemented

- **Every operator on the roster** is in the table again, in Attendance's order. Each row has only the shifts whose In-Time
  is on the date. An operator not marked in shows "Not marked in yet"; one on leave all day says so. Someone taken off the
  roster still shows while they have a shift, a leave or a record on the date, as before 21 Dec.
- **Last night's shifts, in a block under the table:** "Night shifts from dd/mm/yyyy" (`nightShiftsInto`). It lists the
  shifts begun the day before that ran past midnight: marked out that morning, or still running.
  - A shift that ended before midnight (14:00 to 23:50) is not listed: nothing after midnight is left to enter.
  - The record stays on the date the shift began, and that date's page and Downloads show the whole shift.
- **The line tablet, after midnight, enters only the time after midnight** (`afterMidnightProblem`; the screen and the API
  ask the same):
  - an activity that had ended by 24:00 stays as it was entered, and cannot be changed or taken off;
  - the activity running at midnight keeps its Time From; its Time To and its name can be given;
  - whatever is added ends after midnight, and starts where the activities before it ended, or after midnight;
  - if nothing was entered before midnight, the first activity starts at the In-Time as every first activity does, and has
    to end after midnight;
  - the Output / Productivity of the record can be written;
  - in the entry form the locked activities are shown greyed, "Ended by midnight", with no Remove.
- The In-Charge and above see the same block and may change anything in it, as on that date's own page.
- The tablet still has no other earlier record: yesterday's shift that ended before midnight, or anything older, is
  refused (`TODAY_ONLY`).

#### Files

`activities.ts` (`nightShiftsInto`, `midnightLock`, `afterMidnightProblem`, `BEFORE_MIDNIGHT`), `server.ts` (the roster,
`nights`, the tablet's save), `DailyActivitiesClient.tsx` (the block, the locked activities), the unit tests and the API
check.

#### Verified

- `npm run test:activities` on `chromia_erp_test`: 83 / 83, including:
  - every operator listed, in Attendance's order;
  - a night shift begun at 22:00 listed apart at 02:00 (still running) and after its Out at 06:10;
  - the tablet ending the activity running at midnight and entering the rest;
  - the tablet refused a change to what ended by midnight, its removal, a new Time From for the activity at midnight, and a
    new activity ending before midnight;
  - the In-Charge changing the evening;
  - the late-evening shift not listed;
  - Saturday's page with the whole shift.
- `tests/dailyActivities.test.ts` 31 / 31 (the owner's 16:00 to 07:00 example among them). The Attendance tests pass, and
  `tsc` is clean.
- In the browser (local, In-Charge): 12 operators in the table, and "Night shifts from 20/12/2026" under it with a shift
  from 15:00 to 08:00 on 21/12/2026.

---

### Change #4: Output / Productivity

#### Requirement (as given)

> Rename the column from "Remarks / Notes" to "output/Productivity".

#### Implemented

- Written **Output / Productivity**, in the same style as the other headings.
- Renamed in the Daily Activities table, the entry form (with the placeholder "Output or productivity for the shift"),
  the Downloads table and its Excel column, and the sentences that named it.
- It is the same field: what was entered as remarks shows under the new name. No database change.

---

### Change #5: Attendance — the look of the owner's picture

#### Requirement (as given)

> Change the UI/UX of the "Attendance" section similar to this attached image in both ROBO AND CHROMIA ERP.

The picture showed Daily Attendance:
- a calendar icon beside the title;
- the explanation in a pale blue box with an "i";
- a Date box with its own calendar icon and a ▾, beside a navy **+ Add Operator**;
- a table with a navy head in white capitals, ruled cells, rows banded white and pale blue, and operator names in bold;
- an outlined **Enter** or a navy **Edit** with a pencil in the Action column.

#### Implemented

- **Daily Attendance** as in the picture, measured from it (head `#32405b`, buttons `#1c2540` / `#27344f`, note `#edf2fc`):
  - icon heading, and the explanation in the blue note box;
  - the Date in a box that opens the calendar wherever it is pressed (the tablet's box shows today, as before);
  - the navy + Add Operator button;
  - the navy head (S.No. in its own case, the rest in capitals), ruled cells, one band colour per operator, names in bold at 16 px, rows about 46 px tall;
  - Enter outlined in blue and Edit navy with a pencil, one width, centred. Save and Mark out now are navy, Cancel and + Another shift plain.
- **Leave Taken and Downloads** in the same look, so the page reads as one:
  - icon headings and blue notes;
  - navy table heads and banded rows;
  - navy Add leave record and Show results buttons;
  - Edit navy with a pencil, Remove outlined in red.
- **Only the look changed.** Rights, the clock rules, saving, the night shift's line and the leave lines work as before. Daily Activities keeps its grey table (`RegisterTable.tsx` is untouched; the navy is drawn in the Attendance screen itself).
- No icon library was added: the six small icons are drawn in the file.

#### Files

- `src/components/attendance/AttendanceClient.tsx`
- `tests/attendanceRoster.test.ts`: the + Add Operator check accepts the button's new style (it pinned the old class name).

#### Verified

- `tsc --noEmit` clean. Node tests 149 / 149; `tests/chromia/save-performance.test.ts` 27 / 27.
- Robo ERP, with the same two files: `npm test` 891 / 891, `tsc --noEmit` clean.
- In the browser (both ERPs, local, In-Charge, 1368 px wide, as the picture): every part as above; an open row shows its time boxes with Cancel and a navy Save; the Date box opens the calendar; no errors in the console or the server log.

#### Main ERP notes

- Pacific-ERP's copy of `tests/attendanceRoster.test.ts` pins `className={btnGhost}` on + Add Operator. Port this test file with the screen.

---

### Change #6: Production dashboard — design sample H

#### Requirement (as given)

> Build this Sample H and Slightly increase the size of each 12 KPIs

Sample H came from the second set of design samples (E to I). The owner's limits for that set:
- keep exactly the twelve KPIs (none added, none removed);
- add no line or bar chart;
- keep the look close to sample D (dark) with a little of sample A (cards).

#### Implemented

- **A dark board** in place of the light page, laid out as in the sample:
  - a header: a cube icon, "Chromia · Production", the title, a green **Live** pill and a clock (IST, 24-hour, with the weekday and date);
  - **Where every slab is**: a ring of the eight places in the ERP's own place colours, the total in the middle, and a key giving each place's count and share to one decimal. It replaces the coloured strip;
  - **Overall Production** and **Today's Production** as two panels of six KPIs, three to a row. Today's has its date in a chip, and a line on how far today's slabs have got.
- **The same twelve KPIs, larger.** The figures went from 30 px to 46 px and the labels from 11 px to 13 px, with roomier cards. Each card has one line saying what it counts (e.g. "19.6% of produced", "Dispatched today, made any day"). Zeros are shown dimmer.
- **The three clickable KPIs** work as before (Total In Processing, Total Current Stock, Today In-Processing). The tables are unchanged and open under the board, which now scrolls them into view.
- **Layout by width:**
  - on a wide screen (2xl, 1536 px and up) the ring stands on the left and the panels on the right, as in the sample;
  - narrower, the three stack: Overall, the ring (with its key beside it), then Today;
  - on a phone, one card to a row.
- **Wider page.** The dashboard alone uses the ERP's wide page (1600 px, as Shell's `wide` gives). Every other page keeps its width. This is a rule in `globals.css`.
- **"Live" is real.** While the tab is in view, the page reads its figures again once a minute (`router.refresh`); a hidden tab waits until it is shown.
- **Nothing counted differently:** `production-overview.ts` and `dashboard-repository.ts` are unchanged.

#### Files

- `src/app/chromia/dashboard/page.tsx`
- `src/components/chromia/charts/place-donut.tsx` (new): the ring and its key.
- `src/components/chromia/dashboard/live-clock.tsx` (new): the clock and the minute refresh.
- `src/components/chromia/dashboard/show-on-open.tsx` (new): scrolls an opened table into view.
- `src/app/globals.css`: the dashboard's wide page.

`place-palette.tsx` is no longer used by the dashboard; it is kept.

#### Verified

- `tsc --noEmit` clean. Vitest 779 / 779 and node tests 149 / 149. The dashboard test's checks (two section headings, the twelve labels in order, the three KpiLinks) hold unchanged.
- In the browser (local, Chromia):
  - at 1920 px: the sample H layout;
  - at about 1270 px: the stacked layout, with the key in two columns;
  - at 375 px: one column, nothing wider than the screen;
  - each clickable KPI opens and closes its table;
  - one background refresh after a minute;
  - no errors in the console or the server log.

#### Main ERP notes

- Port all five files. The `globals.css` rules name `.shell-main`, which Pacific-ERP's Shell carries as well.

### Change #7: Page KPI sections — design sample B

#### Requirement (as given, condensed)

> Redesign the top Dashboard/KPI subsection of Stockyard, Dispatched, Approved Slabs, Trimming, Recalibration, Recalibration Tracking and Orders — more professional, modern and polished. Rename the existing label "Recal. Tracking" to "Recalibration Tracking".

The owner's limits, as given:
- keep the exact KPIs of every page: no KPI added or removed, and no name, value, calculation, data source or description changed;
- keep every click, drill-down, navigation and workflow working exactly as now;
- add no new feature;
- touch only the KPI section, not the rest of the page.

Samples came first: 17 of them (A, B and C for Trimming, Recalibration and Recalibration Tracking; A and B for the others), on a design canvas. The owner chose **B**: "Build B".

#### Implemented

- **One dark band on all seven pages**, in the look of the Production dashboard's board (change 6):
  - `SectionCard variant="board"`: the band itself (#0a1c22), headed by an icon and "Dashboard";
  - `Stat board`: a dark counting tile;
  - `kpi-board.tsx` (new): the colours, the line icons and the tile classes, so the seven bands stay one design.
- **The tiles:** a colour dot, the KPI's name in capitals and its icon, then the figure (38 px, white; a zero dimmer), then the same hint as before. Clickable tiles have a brighter edge and the same click line with an arrow ("Click to View Slabs →"). The open tile lights up and reads "Shown below · click to show all" (Orders: "… click to close"), as before.
- **Trimming and Recalibration:** OVERALL STATUS and CURRENT STATUS each become a panel inside the band, with the same headings and descriptions. Recalibration's Current Status stays five in one row; those tiles have no icon and slightly smaller names, and their dot sits in the name's first line, so a long word such as RECALIBRATION keeps the tile's full width on a laptop.
- **Approved Slabs:** its one KPI is one wide tile: icon, name and hint on the left, the figure on the right.
- **Recalibration Tracking:**
  - renamed in the sidebar (`navModel.ts`, `navigation.ts`) and in the page title (was "Recalibration tracking");
  - its KPIs, which had no heading, are now in the band under "Dashboard" like the other pages;
  - the six attempt / waste tiles are the compact kind.
- **Orders:** the same search (dark input with a search icon, a cyan Search button, "Clear search") and the same four KPIs. Each figure is in its KPI's own colour (green, red, cyan, amber), with its PI and order line under it.
- **Figures are grouped** (1,807), as on the Production dashboard; the numbers themselves are unchanged.
- **Unchanged:**
  - every label, hint, link and query string;
  - the tables the cards open, the slab search, and Find a Slab;
  - every count and repository.

#### Files

- `src/components/chromia/ui/kpi-board.tsx` (new)
- `src/components/chromia/ui/form.tsx`: `SectionCard`'s `variant="board"`.
- `src/components/chromia/ui/index.tsx`: `Stat`'s `board`, `icon`, `compact` and `wide`.
- `src/app/chromia/{stockyard,dispatch,approved,trimming,recalibrations,recalibration-tracking,orders}/page.tsx`
- `src/lib/navModel.ts`, `src/lib/chromia/config/navigation.ts`: the rename.
- `tests/chromia/swipe-nav.test.ts`, `tests/chromia/trimming.test.ts`: expect "Recalibration Tracking".

#### Verified

- `tsc --noEmit` clean. Vitest 779 / 779 and node tests 149 / 149. The page tests' checks (section order, the Stat labels, the card links, the five-a-row grid, Orders' structure) hold unchanged.
- In the browser (local, Chromia):
  - all seven bands carry each KPI's exact name, hint and click line, with the same link targets as before;
  - at 1024, 1280 and 1440 px no text runs out of a tile;
  - at 375 px nothing is wider than the screen;
  - a Recalibration card opens its rows and lights up;
  - an Orders card opens its list, and a search keeps the open card and shows Clear search;
  - "Recalibration Tracking" fits the sidebar on one line;
  - no errors in the console or the server log.

#### Main ERP notes

- Port `kpi-board.tsx`, the two UI files, the seven pages, the two nav files and the two tests.
- Pacific-ERP's own nav labels, if separate, need the same rename.

### Change #8: Dashboard A, KPI sections C, Tables B; full width; tablets first (22 Dec 2026)

#### Requirement (as given, condensed)

> Dashboard A, KPI section C, Tables B. Start building according to these, and take full width of page. Ensure the entire ERP is fully responsive across all screen sizes, with dedicated layouts for laptops and tablets (tablet responsiveness is the highest priority). Do not compromise or remove any existing functionality.

> In the Attendance section (both ERPs), increase the font size of the operators' names and also a little the width of each row.

#### Implemented

- **Full width:** every Chromia page takes the whole width beside the sidebar.
- **Sidebar:** 768 to 1279 px a slim rail, icon over name; 1280 to 1535 px a 14rem sidebar; from 1536 px as before; under 768 px the menu button as before. All in CSS scoped to Chromia (globals.css); the shared Nav and CollapsibleSidebar are untouched.
- **Production dashboard (A):** one white deck with the title, the clock and Overall Production's six KPIs; under it the ring and Today's six KPIs in two equal cards. Six, three or two KPIs a row by the room there is.
- **KPI sections (C)** on the seven pages: the page's title and its KPIs in one deck; same KPIs, hints and links.
- **Small headings in capitals** (OVERALL STATUS, CURRENT STATUS, OVERALL PRODUCTION, DASHBOARD, the Downloads form's and the forms' sub-headings): 13 px bold, from 11 px semi-bold, one token (`sectionLabel`, kpi-board.tsx).
- **Tables (B):** ruled grid, plain headings, soft stripes, number chips and coloured status dots. The slab number and Action stay in view while a table scrolls sideways. Edit and Delete are icon buttons with the same names for a screen reader and a tooltip.
- **Forms:** two fields a row on a tablet held upright, more on a laptop. A slab's recalibration trips show Status on its own line on a tablet.
- **Touch:** buttons and fields 44 px high.
- **Lighter lists:** what every row repeats (lines, stripes, pills, chips, icons) is styled once in globals.css, not on each row. The Stockyard page with 2,664 rows went from 23.2 MB to about 13 MB. `inline-flex` and the `rounded-*` classes stay on the chips and buttons, because the touch rules read them.
- **Attendance (shared file, the same in Robo):** the operator's name 18 px (was 16), rows 8 px taller, and Action kept in view on a tablet.

#### Unchanged

Every KPI, count, column, field, button, link, permission, action and repository.

#### Verified

- `tsc --noEmit` clean; Vitest 779 / 779; node tests 149 / 149. Three checks that pinned the old layout were updated (production-dashboard, recalibration-sent-to, chromiaSlabEntry); no figure's check changed.
- With 3,318 dummy slabs in a throwaway local database: 28 page views measured at up to nine sizes (390 to 1920 px); no page scrolls sideways and no KPI text is cut.

#### Main ERP notes

- Port globals.css's Chromia section, `action-icons.tsx`, the UI files, the pages, the tests and AttendanceClient.tsx.
- Pacific-ERP's own Shell (its user card has Sign out) must be checked against the slim rail.

### Change #9: Stockyard, two tabs for its two tables (24 Dec 2026)

#### Requirement (as given, condensed)

> Place two selectable tab-style buttons beside the Stockyard heading: In Stock Records and Sent From Stock. Show only the chosen table, never both. In Stock Records is always selected when the page is opened. Highlight the selected tab clearly. Keep both tables' columns, rows, data, filters, buttons, actions and workflows exactly unchanged. Strictly a UI/layout change; tablet-friendly.

#### Implemented

- **Two tabs beside the heading,** drawn as one segmented control. The open tab is filled in the sidebar's teal; the other is plain grey. On a phone they stand under the heading.
- **One table at a time.** The page opens on In Stock Records. Only the open table is read and sent, so the page opens lighter than before.
- **The tab is in the address** (`?view=sent`), so Sent From Stock's Slab Number search, its Clear, and Update Slab or Back to Stockyard from its Edit form return to Sent From Stock. A refresh and the browser's Back keep the tab; the sidebar's Stockyard link opens In Stock Records.
- **Find a Slab** narrows In Stock Records, as before, so a search from either tab opens that one. Changing tabs keeps its filters.
- A tapped tab is marked at once, with a turning ring until its table has come. The page does not scroll.

#### Files

- `src/lib/chromia/stockyard-view.ts` (new): the tab in the address.
- `src/app/chromia/stockyard/view-tabs.tsx` (new): the two tabs.
- `src/app/chromia/stockyard/page.tsx`, `src/app/chromia/stockyard/[slabId]/edit/page.tsx` (the way back).
- `tests/chromia/stockyard-page.test.ts`: five checks added; none changed.

#### Unchanged

Both tables, their searches, Edit, Delete and the Stock Outcome form; the KPIs; every query, API, right and rule. No migration.

#### Verified

- `tsc --noEmit` clean; Vitest 784 / 784; node tests 149 / 149.
- With dummy data on localhost: both tabs at eight sizes from 390 to 1920 px, nothing wider than the screen; each route above clicked through, Update Slab included.

#### Main ERP notes

- Port the two new files, the two pages and the test. Nothing in globals.css changed.

### Change #10: Orders, two KPIs renamed and Slabs by Design (24 Dec 2026)

#### Requirement (as given, condensed)

> Rename Total Printing Completed to Printing Completed Slabs and Total Not Printing to Printing Pending Slabs. When any of the four KPIs is clicked, show a small dashboard above its table with a card per unique design and its number of slabs, never orders or PIs, added up across every PI and order in that KPI's records. Example: PI 1 has Tajvein Leather 5 and Polish 5, PI 2 has Tajvein Leather 10; the dashboard shows Tajvein, 20 slabs. The main KPIs' counting, the table, its filters and drill-downs stay as they are.

#### Implemented

- **Names:** Printing Completed Slabs and Printing Pending Slabs. The second one's list (and its Excel sheet) is headed Printing Pending, before Not Printing. The view names in the address and the Excel file names are unchanged.
- **Slabs by Design** stands over the table of the KPI that is open: a small tile per design in the KPI's colour, the most slabs first, and all of them together beside the title.
- **Counted from the table's own rows** (`slabsByDesign` over `listOrdersInView`), with no query of its own, so the tiles always add up to the table's Total. Finish, customer and PI do not split a design.
- **One design, however it is typed:** Design Name is free text, so names are matched by the ERP's own rule for designs (`designKey`: capitals, spaces and signs aside). "Taj Vein" and "TAJVEIN" are one, shown as the latest order spells it. "Astral Mist 1" and "Astral Mist 2" stay two.
- Orders with no Design Name are one tile, "Design name not entered", at the end. An order with no quantity adds none.
- Over 24 designs, the ones with the fewest slabs are behind "Show the other designs", so the table stays near.
- **Download Excel on a phone:** on the list a KPI opens, the count and the button go under a long title when they do not fit beside it. They ran off the right edge at 360 to 430 px.
- Total Pending Orders lists every order of a pending PI, delivered designs too (7 Dec 2026), so its tiles count those as well, as its Total does.

#### Files

- `src/app/chromia/orders/design-slabs.tsx` (new), `src/app/chromia/orders/page.tsx`, `src/lib/chromia/orders.ts`.
- `src/components/chromia/ui/form.tsx`: `SectionCard` takes `actionsWrap` (off by default), used by the KPI list alone.
- Names in words only: `orders-export/route.ts`, `order-repository.ts`, `consistency.ts`.
- `tests/chromia/orders-printing.test.ts`: the two names updated, five checks added.

#### Unchanged

How the four KPIs count, their lists, the table, its Total, the searches, the Excel's rows and columns, order data, rights. No migration.

#### Verified

- `tsc --noEmit` clean; Vitest 789 / 789; node tests 149 / 149.
- With dummy data on localhost: each KPI's tiles equal a separate SQL count by design, and the Total under its table; the owner's example reads Tajvein, 20 slabs; also with 52 designs, with none, and with a missing name or quantity. Eight sizes from 390 to 1920 px.

#### Main ERP notes

- Port the new file, the page, `orders.ts`, `form.tsx` and the test; `lib/designList/rules` is already there. Nothing in globals.css changed.

### Change #11: Attendance, the three notes taken off (25 Dec 2026)

#### Requirement (as given, condensed)

> Remove these lines from the Attendance section/page: "One line per operator per shift. … Neither may be later than now." and "The leave an operator took, and whether they told anyone first. Shared with the other line's register." and "Filter the register, read it here, then take the same rows as a spreadsheet." In both ERPs, Robo and Chromia.

#### Implemented

- The pale blue note with its "i" is gone from each of the three registers: Daily Attendance, Leave Taken and Downloads. These were the notes change 5 added from the owner's picture.
- Daily Attendance's note ended differently for the In-Charge's today (the one quoted), the line tablet's today ("Mark in as you arrive…") and an earlier day. It was one box, so all three versions went. The Date box and + Add Operator now sit straight under the title.
- Words only: the rules the notes described are enforced by the server and the page, not the notes, and hold as before (one line per operator per shift, the 10-minute In-Time window, the stamped Out-Time, no time later than now, the leave lines). The page's subtitle under "Attendance" stays.
- `InfoNote` and its icon, used by nothing else, are removed.

#### Files

- `src/components/attendance/AttendanceClient.tsx`, identical to Robo ERP's copy (its CR-026).

#### Unchanged

Saving, rights, the clock rules, leave, the registers' tables and the downloads. No migration.

#### Verified

- `tsc --noEmit` clean; Vitest 789 / 789; node tests 149 / 149.
- Robo ERP, with the same file: `npm test` 916 / 916, `tsc --noEmit` clean, and in the browser (local, a throwaway copy of its database, In-Charge view): none of the three notes is on the page.

#### Main ERP notes

- Pacific ERP's `AttendanceClient.tsx` is the same as before this change: copy the file. No test there pins the notes.

---

### Change #12: Attendance, Clear a shift in its Edit (29 Dec 2026)

#### Requirement (as given, condensed)

> Add a CLEAR button to the Attendance Edit, in both Robo ERP and Chromia ERP. It appears only after an authorized user clicks the existing Edit; the Action column and its Edit stay as they are. Authorized: the Robo, Chromia and combined Incharges and the roles above them; never an operator, on the server as well as the screen. CLEAR empties that shift's row completely, each shift on its own, saved for good. Main case: Saravanan .L on 7 December, Shift 1 06:00–08:30 and Shift 2 08:30–19:20. CLEAR Shift 1, change the other's In to 06:00 and save: one single shift, 06:00–19:20, with no empty Shift 1 and no Shift labels. Display, hours and summaries follow; no wrong counts and no duplicate shifts; the existing Edit and save reused.

#### Implemented

- **The button.** In the In-Charge's Edit of a saved shift, the row's buttons are Cancel · Clear · Save. Clear has the register's red outline, the same as Remove.
  - It empties the row: no line, In and Out blank, the Out date blank.
  - Save stores it; Cancel puts the row back. The Action column is unchanged.
- **What Save does with it.** A saved shift sent back with nothing on it is taken off the date, not kept empty.
  - The operator's later shifts close up behind it: Shift 2 becomes Shift 1.
  - One shift left is therefore drawn as a plain single-shift day, with no label.
  - The only shift cleared leaves the line empty, with Enter.
- **The main case** takes two saves, because the editor opens one shift at a time as before:
  1. Edit Shift 1 → Clear → Save.
  2. Edit the remaining row → In 06:00 → Save.
- **A stuck record.** An empty Shift 1 left above a Shift 2 is put right the same way: Edit, Clear, Save.
- **The server.**
  - The clear is done in the shared handler: one transaction, and one audit row. That row records the cleared shift and which shifts moved.
  - The operator tier is refused with 403, "This row is already saved. Ask the Plant In-Charge to change it."
  - A shift already gone gives 409.
- **Daily Activities move with the shift**, in the same transaction.
  - The cleared shift's activities go with it, and the audit row keeps them.
  - The later shifts' activities follow their new numbers.
  - The day's version moves on, so an older Daily Activities screen reloads.
- **A screen opened before is refused.** Every save of a saved shift sends the row it opened. One that has changed since (a second Save after a lost answer, a second tab, Robo's screen) gets 409, "This shift was changed on another screen. Reload the page.", and nothing is written.
- **No empty row, even for a moment.** After a clear, the register is read again before the row closes.
- **Who has it.** Who has it follows `amendSaved` in `src/lib/plantAccess.ts`, the In-Charge tier.
  - In the main ERP that is the Robo Incharge, the Chromia Incharge, the Plant In-Charge and every admin rank.
  - This standalone copy has no Chromia Incharge role (it came to the main ERP later, with its scripts/0215). Here the tier is the Plant In-Charge, a second job's In-Charge rights, and the admins.

#### Files

- `src/components/attendance/AttendanceClient.tsx`, `src/lib/attendance/server.ts` and `src/lib/attendance/attendance.ts`: identical to Robo ERP's copies (its CR-031).
- `tests/cr031AttendanceClearShift.test.ts` (new, 8 tests; the same file as Robo ERP's).

#### Unchanged

- Editing and saving a shift that is not cleared, the clock rules, the overlap rule, the previous-day hold, night shifts, leave, the line tablet, Downloads and the database schema.
- In the audit log, the clear is recorded as UPDATE: `lib/actionLog.ts` names only `.add`, `.create` and `.delete` otherwise.

#### Verified

- `tsc --noEmit` clean. Vitest: 789 of 789. Node tests: 157 of 157 (149 before, plus 8 new). The production build succeeded (before the review fixes below; `tsc` was run again after them).
- **In the browser,** on a throwaway copy of the local database, dropped afterwards.
  - **As the Plant In-Charge:**
    - Saravanan .L's Shift 1 was cleared, then the remaining shift's In set to 06:00. That left one unlabelled row, 06:00–19:20, 13h 20m, still there after a reload.
    - Jagadeesh V's middle shift of three cleared: two rows were left, labelled Shift 1 and Shift 2.
    - Rajesh's only shift cleared: his line was empty, with Enter.
    - Kiran's empty Shift 1 above a Shift 2 was put right.
  - **As the Chromia Operator:**
    - There was no Edit or Clear on a saved row.
    - Clears sent by hand were refused with 403, and nothing changed.
- **After the review fixes,** on a fresh throwaway copy, through `/api/chromia/attendance` as the Plant In-Charge.
  - Saravanan .L had "Setup" on Shift 1, and "Polishing" and "Packing" on Shift 2.
  - Clearing Shift 1 and then setting In 06:00 left one shift, 06:00–19:20, 13h 20m, with Polishing and Packing on it. The remarks were kept, and the version was 2.
  - The same Save sent again, as after a lost answer, was refused with 409, and so was an edit from the older screen.
  - The audit log held the clear, then the edit.
- **Robo ERP, with the same files:** `npm test` 954 of 954, `tsc` clean, and the same browser checks passed as the Robo Incharge and the Robo Operator.
- **Review.** A separate review found three problems, all fixed before the commit:
  1. the Daily Activities did not move;
  2. an older screen could hit the next shift;
  3. an empty row showed for a moment.

#### Main ERP notes

- Pacific ERP's three attendance files are the ones these replace: copy them. Its `tests/attendance.test.ts` needs the same trail-count change as Robo ERP's (`deleteMany` and `updateMany` in the write pattern, writes 10, transactions 8, trail rows 9, and `attendance.day.clear` among the removals that keep the whole row).
- No migration.

### Change #13: Finished Goods for the Chromia Incharge (29 Dec 2026)

#### Requirement (as given, condensed)

> Make the main ERP's Shop Floor → Inventory → Finished Good section available to the Chromia Incharge (Gibin), on both of
> that role's logins. The same section the main ERP's admin has: layout, tables, filters, functions, data. No redesign, no
> simplification, no new features. Chromia operators must not have it at all: not in the sidebar, by address or by API.
> Reuse what exists; disturb nothing else in either ERP.

#### Implemented

- **The rule.** `src/lib/inventory/accessRules.ts` has one new answer, `isFinishedGoodsAdmin`: a real admin, or the role
  `CHROMIA_INCHARGE`. Every Finished Goods page and API asks it. The ERP-wide `isAdmin` is unchanged, so the role is an admin
  of this section and of nothing else.
- **The section**, copied from the main ERP (`fe130772`): the page `/inventory`, its 16 API routes, its components and rules.
- **The sidebar.** Inventory → Finished Goods, above Slab Intake, only for a login the rule admits.
- **The Chromia operator** is sent from `/inventory` to the dashboard, gets 403 from every route, and gets 403 for a slab
  photo (`/api/photo` used to serve one to any login here).
- **The role itself.** `CHROMIA_INCHARGE` is known here now: In-Charge tier, the whole Chromia module, no door into Robo.
  Try it with `CHROMIA_LOCAL_ROLE=CHROMIA_INCHARGE`.

#### Different from the main ERP here (each marked STANDALONE)

- "Full production timeline" and "Open QC record" are not shown: they lead to main ERP pages this app does not have.
- An attached invoice is kept in the database, never in R2.
- There is no Commercial module, so no packing list ever holds a slab, and a hold is matched on the PI as typed.

#### Database

- `prisma/migrations/0019_finished_goods`: two new tables (`fg_dispatch_invoice`, `polish_entry`) and the slab status
  `NOT_FOUND`. Nothing existing is altered or deleted.
- This app's own database has no finished slabs, so the section opens empty here.

#### Files

- New: `src/app/inventory/`, `src/app/api/inventory/`, `src/components/inventory/`, `src/components/fab/SlabChips.tsx`,
  `src/lib/commercial/`, `src/lib/fab/`, `src/lib/fileStore/`, `src/lib/dailyReport.ts`, `src/lib/slabLabel.ts`,
  `src/lib/chromia/printed*.ts`, eleven files in `src/lib/inventory/`, `tests/chromia/finished-goods.test.ts`.
- The main ERP's later version, in place of ours: `approvalKey`, `finishedSlab`, `grading`, `intakeRules` and `slabSource` in
  `src/lib/inventory/`. In Slab Intake this means a slab any intake save touched reads "Corrected by hand".
- Changed: `navModel.ts`, `Shell.tsx`, `rbac.ts`, `roles.ts`, `plantAccess.ts`, `chromia/tier.ts`, `viewAsServer.ts`,
  `api/photo/route.ts`, `schema.prisma`.

#### Verified

- Types clean, the production build succeeded, Vitest 814 of 814 (25 new), node tests 157 of 157.
- The new tests call every verb of all 16 routes as the operator on five branches and with no login: refused each time,
  before the database is asked.
- **Running, on a throwaway database with 72 made-up slabs** (dropped afterwards), as three logins:
  - Chromia Incharge: the page and 19 reads gave the same answers as the admin's, byte for byte. Reserve, release, pack,
    cut to size, move bay, edit, approve, merge a design, dispatch with an invoice and return all worked.
  - Chromia operator: all of the same refused, and no row in the sidebar.
  - Checked at 1440 and 768 px wide: no sideways scroll, no console errors.
- This app's own database: backed up (`db-backups/chromia_erp-2026-12-29-before-0019.dump`), then 0019 applied. Every
  existing row count is unchanged.

#### Main ERP notes

- The live ERP needs the permission half only, since it has the section. That is written and tested on `fe130772`, and
  goes out with the main ERP's first release of 30 Dec 2026: `accessRules.ts`, `access.ts`, the inventory routes, the page, `routeCaps.ts`, `middleware.ts`,
  `/slab` (Commercial's basic form), Read Inventory kept shut, and `tests/chromiaInchargeFinishedGoods.test.ts`.
- No database change and no change to either login there. `gibin.incharge@` has two jobs and sees the section while working
  as Chromia Incharge.

### Change #14: the bay, picked in the Finished Goods table (29 Dec 2026)

#### Requirement (as given, condensed)

> In Inventory → Finished Good, the Chromia Incharge (Gibin, both logins) clicks a slab's Bay and picks Bay 1 to Bay 5 or
> --No bay--. It saves at once: no Edit button, no Save button, no editing mode, no page refresh. It is the same bay the main
> ERP's admin sees, never a separate value. Chromia operators cannot. No other column becomes editable.

#### Implemented

- **The cell.** `src/components/inventory/BayCell.tsx`: the bay reads as before, with a dotted line under it, and the
  browser's own list lies over it. One press opens the list. A pick saves, with a small spinner and then a tick for two seconds.
- **Who has it.** `mayPickBay` in `accessRules.ts`: the role `CHROMIA_INCHARGE` and no other, an admin included. Everyone
  else sees the plain cell. It is off in a "View as" preview.
- **The save.** `POST /api/inventory/location` with the one slab, the address "Move to bay" already used. It writes
  `fg_finished_slab.bay_number` and a line in the slab's activity (old bay, new bay, who). No new table, column or route.
- **If it fails,** the old bay comes back with "Not saved" and the reason. If no answer comes, it says "Not confirmed",
  because the change may have landed.
- **By keyboard,** an arrow or a letter on the closed list opens it (a letter no longer does since change 16). The browser would
  otherwise change the bay, and here save it.
- A slab that leaves the bay being filtered on stays in the table until the next search.

"Move to bay" and the slab panel's Edit are as they were, for the logins that had them.

#### Files

- New: `src/components/inventory/BayCell.tsx`, `src/lib/inventory/bayPick.ts`, `tests/chromia/bay-pick.test.ts`.
- Changed: `InventoryDashboard.tsx`, `src/app/inventory/page.tsx`, `accessRules.ts`, `access.ts`.
- No migration.

#### Verified

- Types clean, the production build succeeded, Vitest 824 of 824 (10 new), node tests 157 of 157.
- In a real browser with real clicks and keys, on throwaway databases with made-up slabs, in this app and in the main ERP:
  a pick, --No bay--, a slab with no bay, an older spelling (B-3), a refusal, a lost connection, and a second try.
- In the main ERP copy the admin and both incharge logins read the same bay after every change, whoever made it. The Chromia
  operator (also with a forged role cookie), the Robo operator, the Head Operator and the two-job login working as Robo
  Incharge got 403.
- Not tried with the real logins. This app's own database is separate from the company's, so a bay picked in it stays in it.

### Change #15: Finished Goods for the Chromia operator, to look and to set the bay (29 Dec 2026)

#### Requirement (as given, condensed)

> The Chromia operator gets Inventory → Finished Goods, below Orders, strictly limited. Six filters only: Colour/Design,
> Batch, Slab #/Barcode, Bay, Grade, Thickness, with Search and Clear. No Source filter, no Excel, none of the other five
> boxes. The table lists every slab whose Source is Entered or Corrected By Hand (about 3,983 in the main ERP), read live,
> without saying so; nothing From QC or from Bulk Upload. The operator changes only a slab's bay, by the Incharge's list in
> the table, saved at once, and it is the main ERP's own bay. Everything else is read-only, by direct request too. Full
> width, as every page. The Incharge's and the admin's sections stay as they are.

This replaces change 13's rule that the operator has nothing here. The whole section stays closed to it.

#### Implemented

- **A page and an address of its own:** `/chromia/finished-goods` and `/api/chromia/finished-goods`. `/inventory` and every
  route under `/api/inventory` refuse the operator as before, so nothing of the section can be reached by address.
- **Who has it.** `isFinishedGoodsOperator` in `operatorRules.ts`: a Chromia operator login that does not have the section
  itself. A login that has the section is sent to `/inventory`; its request to the new address gets 403.
- **Which slabs.** The main ERP's own rule for its Source filter, and its rule that only approved stock is shown to a login
  that is not an admin. The server adds both to every search and every change. A `source`, or any other key but the six
  boxes and the page's own `offset`, is not read from the address, and an answer carries the table's columns only: no
  source, customer, PI or note.
- **The search** is the main section's. One difference: a full design name counts as an exact match only when a slab of the
  operator's own stock carries it. Otherwise a slab the operator may not see could empty the answer.
- **The bay.** The Incharge's cell and the Incharge's save: the slab's one record and a line in its activity. The request
  holds one slab and one of the five bays or none. Anything more in it, and it is refused whole. A second pick on a slab is
  saved after the first, and a search waits for a bay still being saved. A slab with a letter in its number (84a) is refused
  with the reason: the ERP's bay moves leave those out, and the Incharge changes them with Edit.
- **The table.** The twelve columns, colours and sorting of the main table. Every slab found is listed, drawn fifty rows at a
  time as the screen comes near them. All of it fits a screen from 1024 px on; an upright tablet shows it as far as the bay,
  and the slab number stays in view when it is moved sideways. Quality issues are written out in full, because this login
  has no slab panel to read them in.
- **Clear** empties the boxes and the sorting: the list is again as the page opened.
- **When something fails, it says so:** no network, a login that has ended, a bay not saved or not confirmed. Each such slab
  has its own line, which stays until the slab is saved or searched again.
- **Full width.** The page has it from the Chromia layout. `/inventory`, which stands outside that layout, now has it too.

#### Files

- New: `src/app/chromia/finished-goods/`, `src/app/api/chromia/finished-goods/route.ts`, `operatorRules.ts`,
  `operatorStock.ts` and `slabOrder.ts` in `src/lib/inventory/`, `tests/chromia/operator-finished-goods.test.ts`.
- Changed: `navModel.ts`, `Shell.tsx`, `src/app/inventory/page.tsx` (width), a comment in `accessRules.ts`, and
  `tests/chromia/finished-goods.test.ts`. In `src/lib/inventory/`: `searchWhere.ts` takes the login's own stock as a second
  argument, which only this page gives, and `bayPick.ts` takes a slab's name as well as its number.
- No migration.

#### Verified

- Types clean, the production build succeeded, Vitest 863 of 863 (39 new), node tests 157 of 157.
- In a real browser with real clicks and keys, on throwaway databases with about 25,000 made-up slabs, in this app and in the
  main ERP: the sidebar row, the six boxes, Search, Enter and Clear, every choice of the bay list, sorting, the last of 3,986
  rows, a refused save, a lost answer, a lost connection, an ended login, and nine screen sizes from 768 to 1920 px.
- 288 bays picked one after another in the main ERP copy: every one was saved, and each slab ended on its last pick. On the
  real page over a stand-in server, 2,000 random orders of picking, sorting, searching, refusals and lost answers (6,542
  picks): no row came to rest on a wrong bay.
- In the main ERP copy the operator's list was the administrator's list for that Source, slab by slab, and 44 searches gave
  the two logins the same slabs. The administrator and the Incharge read each new bay at once. Any other login that types the
  operator's address is sent to its own Finished Goods or turned away, and the section's own addresses refuse the operator.
- Made-up requests that try to get round the limits: 1,041 searches and 1,800 saves on the running main ERP copy, 6,000 and
  2,880 more on the server's code alone. No search showed a slab outside the operator's stock. Only the correct saves were
  taken, and in the whole slab table nothing but the bay of those slabs was different afterwards.
- Not tried with the real login. This app's own database is separate from the company's, so a bay picked in it stays in it.

---

### Change #16: the bay list, two faults put right (30 Dec 2026)

#### Requirement (as given, condensed)

Both were found in the last review before the main ERP's release of 30 Dec and told to the owner, who answered "Fix them":

> In a list filtered by bay with more than 1,000 slabs, "Show the next 1,000" can skip some slabs after the Incharge has
> changed bays. If the bay list is closed with Escape, F5 opens the list again instead of refreshing the page.

#### Implemented

- **"Show the next 1,000".** In a search by bay, a slab given another bay in the table leaves the server's list while its row
  still stands on the screen. The next page was asked for by the number of rows, so it passed over one slab for each. Now a
  row whose bay was picked since the list was read is not counted (`nextPageFrom`), and the line under the table keeps it in
  its total (`listTotal`).
- **Bays not certain.** Such a slab may also still be in the search: the pick was put back, refused, not saved yet, or its
  answer was lost. The page then brings its row a second time, which is dropped as before: a press may bring a few less than
  the button says, and the count stays right.
- **Bays picked while the page is on its way.** It is asked for once more, 20 rows earlier, so that it also holds for the next
  20 picks.
- **A search by bay right after a pick.** The new list was read before the bay was saved, so it did not have that slab. It now
  waits for the save, three seconds at most, as the operator's page has done since change 15.
- **Keys** (`bayKeyOpens`). F5, Ctrl+R, Ctrl+F and the browser's other keys do their own work on the closed list. The arrows, Home,
  End, Page Up, Page Down, Space and Enter open it. So does Ctrl with an arrow, Home or End, because Firefox takes that as a
  change of bay. The Incharge's table and the operator's page share the cell, so both have it.
- **A letter, a number or a sign does nothing there.** It opened the list and then moved it: after B or the minus sign, Escape
  saved another bay, or none. Found in this change's own review, with the key and its letter sent one after the other, as
  Windows does. It is stopped where the character arrives (`bayKeyStopped`), so one typed as an Alt code is stopped too.
- **Safari** cannot be told to open the list, and a letter saved a bay there at once. Now the letters and the arrows do nothing;
  Space and Enter are left to the browser.
- With no bay picked in the table nothing is different, so every other login's list is as it was.

#### Files

- `bayPick.ts` and `listPage.ts` in `src/lib/inventory/`, `InventoryDashboard.tsx` and `BayCell.tsx` in
  `src/components/inventory/`, `tests/chromia/bay-pick.test.ts`. No migration.

#### Verified

- Type check without errors; 868 of 868 tests in the Chromia set and 157 of 157 in the other. Twenty-six faults put back into
  the code one at a time were each caught.
- In a real browser on a throwaway database with about 25,000 made-up slabs: fifteen ways of picking bays and reading on. The
  version before left slabs out in twelve of them, this one in none. Thirty-five keys in Chrome and in Edge, each followed
  by Escape, and ten in a browser without the means to open the list. The earlier browser tests of changes 14 and 15 ran
  again without a difference.
- The table's own search, next page and save were run 5,000 times against a made-up server (about 79,000 picks; saves slow,
  lost and refused). One slab was left out in all: its save took longer than the three seconds a search waits.
- **Known then, and left as it was, because it was in every login's list:** after a search that failed, "Show the next" added
  the new search's slabs below the old list and took the red warning away. "Retry" was right. Put right by change 17.

### Change #17: "Show the next" after a search that failed (30 Dec 2026)

#### Requirement (as given, condensed)

The older fault named at the end of change 16, asked for as a fix of its own:

> After a failed search, "Show the next" goes on with the list on the screen, with its own filters and its own count, and the
> red bar stays until a search has succeeded. Retry still repeats the failed search. The same for "Show unapproved stock". No
> new button, no new wording. With no failed search, every request, row, count and message is what it was, for every login.

#### What was there

- When a search fails, the old list stays on the screen under the red bar "Stock list not refreshed", with Retry. That is
  right. "Show the next 1,000" then asked for the next page of the search that had failed: its slabs came under the old list,
  the count became the failed search's, and the red bar was gone.

#### Implemented

- **The search whose list is on the screen is kept by itself** (`shownRun`), when its answer has arrived. "Show the next" takes
  its request from there: the filters, and whether unapproved stock was asked for. `lastRun` stays what it was, the last
  search asked for, and is Retry's alone.
- **The red bar of a failed search stays** until a search has succeeded. A page that did not come has its own red bar, as
  before, and the press that brings it takes that bar away.
- **Bays picked in the table.** Change 16's rule for a list searched by bay goes by the list on the screen too, so it passes
  over no slab when a search without a bay has failed after it.

#### Files

- `src/components/inventory/InventoryDashboard.tsx`, `tests/chromia/next-after-failed-search.test.ts` (new) and
  `tests/chromia/bay-pick.test.ts` (two lines it names). No migration.

#### Verified

- Type check without errors; 872 of 872 tests in the Chromia set and 157 of 157 in the other. The fault put back in eight ways
  was caught each time.
- In a real browser on production builds of both versions, over a throwaway database with about 25,000 made-up slabs, with
  requests made to fail (network lost, server error): a search, Clear, Retry, "Show unapproved stock" ticked and taken off, and
  a list searched by bay with bays picked. The version before lost the red bar every time, and mixed the two lists or passed
  over slabs. This one never did.
- With nothing failing, a walk of 31 steps over the page (filters, Clear, sorting, "Show unapproved stock", "View as", "Show the
  next" after each) gave the same requests and the same screen in both versions, as administrator and as Incharge. The bay
  tests of change 16 ran again without a fault.
- The table's own search and next page were also run against a made-up server: 4,800 sessions with no search failing, the same
  at every step in both versions, and 5,000 with searches failing, without a fault. Both counts are for the two apps together.
