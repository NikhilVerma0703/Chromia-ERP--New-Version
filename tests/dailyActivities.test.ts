// Daily Activities (19 Dec 2026): the timeline rules the screen and the API
// share. The SAME file in Robo and Chromia, as lib/daily-activities is.
//
//   node --experimental-strip-types --disable-warning=ExperimentalWarning --test tests/dailyActivities.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  BEFORE_MIDNIGHT, afterMidnightProblem, lineNames, maskClock, midnightLock, nightShiftsInto, problemSentence, readClock, readTimeline,
  shiftsOnPage, toEdit, toStore, withTimeTo,
  type ActivityItem, type AttendanceShift, type ShiftFrame,
} from "../src/lib/daily-activities/activities.ts";
import {
  ACTIVITY_COLUMNS, ACTIVITY_PERIODS, ACTIVITY_PERIOD_LABELS, TILL_OUT, activityBounds, activityFileName, describeActivityFilter,
  readActivityFilter, recordLines, sheetRows, type ActivityFilter,
} from "../src/lib/daily-activities/downloads.ts";

const DAY = "2026-12-19";
/** The owner's example: In 06:15, Out 18:54. */
const shift: ShiftFrame = { date: DAY, inTime: "06:15", outTime: "18:54", outDate: DAY };
const open: ShiftFrame = { date: DAY, inTime: "06:15", outTime: "" };
const night: ShiftFrame = { date: DAY, inTime: "22:00", outTime: "06:00", outDate: "2026-12-20" };
const a = (description: string, toTime = "", fromTime = ""): ActivityItem => ({ description, fromTime, toTime });
const times = (s: ShiftFrame, items: ActivityItem[]) => readTimeline(s, items).entries.map((e) => `${e.from} - ${e.to}`);
const problem = (s: ShiftFrame, items: ActivityItem[]) => {
  const p = readTimeline(s, items).problem;
  return p ? problemSentence(p) : null;
};

test("the Line column names the lines marked in Attendance", () => {
  assert.equal(lineNames("ROBO"), "Robo");
  assert.equal(lineNames("CHROMIA"), "Chromia");
  assert.equal(lineNames("CHROMIA,ROBO"), "Robo + Chromia");
  assert.equal(lineNames(""), "-");
  assert.equal(lineNames(null), "-");
});

test("the owner's example: three activities from In-Time to Out-Time", () => {
  const items = [a("Chromia Line Primer Room", "10:45"), a("Next Activity", "14:00"), a("Next Activity")];
  assert.deepEqual(times(shift, items), ["06:15 - 10:45", "10:45 - 14:00", "14:00 - 18:54"]);
  assert.equal(problem(shift, items), null);
  const { entries, uncovered } = readTimeline(shift, items);
  assert.deepEqual(entries.map((e) => [e.fromAuto, e.toAuto]), [[true, false], [true, false], [true, true]]);
  assert.equal(uncovered, null);
});

test("a single activity runs from the In-Time to the Out-Time by itself", () => {
  assert.deepEqual(times(shift, [a("Robo line")]), ["06:15 - 18:54"]);
});

test("with no Out-Time yet the last activity stays open, and is never ended by the clock", () => {
  const items = [a("Primer room", "10:45"), a("Printing")];
  assert.deepEqual(times(open, items), ["06:15 - 10:45", "10:45 - "]);
  assert.equal(problem(open, items), null);
  const src = readFileSync("src/lib/daily-activities/activities.ts", "utf8");
  assert.ok(!/new Date\(|Date\.now/.test(src), "the rules never read a clock");
});

test("marking the Out-Time later fills in the last activity, and a correction moves it", () => {
  const stored = toStore(open, [a("Primer room", "10:45"), a("Printing")]);
  assert.deepEqual(stored.map((s) => [s.fromTime, s.toTime]), [[null, "10:45"], ["10:45", null]]);
  assert.deepEqual(times(shift, stored), ["06:15 - 10:45", "10:45 - 18:54"]);
  assert.deepEqual(times({ ...shift, inTime: "06:00", outTime: "19:30" }, stored), ["06:00 - 10:45", "10:45 - 19:30"]);
});

test("typing the Out-Time itself is the same as leaving it automatic", () => {
  assert.equal(toStore(shift, [a("Robo line", "18:54")])[0]?.toTime, null);
  assert.equal(toStore(shift, [a("Robo line", "18:00")])[0]?.toTime, "18:00");
});

test("the first Time From is the In-Time whatever is sent", () => {
  const items = [a("Robo line", "10:00", "09:00")];
  assert.deepEqual(times(shift, items), ["06:15 - 10:00"]);
  assert.equal(toStore(shift, items)[0]?.fromTime, null);
});

test("no activity starts before the In-Time or ends after the Out-Time", () => {
  const outside = /outside the Attendance time \(06:15 to 18:54\)/;
  assert.match(problem(shift, [a("x", "05:30")]) ?? "", outside);
  assert.match(problem(shift, [a("x", "18:55")]) ?? "", outside);
  assert.match(problem(shift, [a("x", "10:00"), a("y", "19:30")]) ?? "", /^Activity 2: 19:30 is outside/);
  assert.match(problem(shift, [a("x", "10:00"), a("y", "", "05:00")]) ?? "", /^Activity 2: 05:00 is outside/);
  assert.equal(problem(shift, [a("x", "18:54")]), null, "the Out-Time itself is inside");
});

test("before the Out-Time is marked, a time earlier than the In-Time is refused, not read as tomorrow's", () => {
  const now: ShiftFrame = { ...open, today: DAY };
  assert.equal(problem(now, [a("x", "05:30")]), "Activity 1: 05:30 is before the In-Time (06:15). For the afternoon or evening, type 17:30.");
  assert.equal(problem(now, [a("x", "10:45"), a("y", "02:00")]), "Activity 2: 02:00 is before the In-Time (06:15). For the afternoon or evening, type 14:00.");
  assert.match(problem(now, [a("x", "10:45"), a("y", "", "05:30")]) ?? "", /^Activity 2: 05:30 is before the In-Time/);
  assert.equal(problem(now, [a("x", "10:45"), a("y", "08:00")]), "Activity 2: Time To must be after 10:45.");
  assert.equal(problem({ ...now, inTime: "14:00" }, [a("x", "13:00")]), "Activity 1: 13:00 is before the In-Time (14:00).");
  assert.equal(problem(now, [a("x", "10:45"), a("y", "23:59")]), null);
});

test("a night shift still running takes a time after midnight once it is past midnight", () => {
  const running: ShiftFrame = { date: DAY, inTime: "22:00", outTime: "" };
  const items = [a("x", "02:00"), a("y")];
  assert.equal(problem({ ...running, today: DAY }, items), "Activity 1: 02:00 is before the In-Time (22:00). If you mean after midnight, enter it then.");
  assert.equal(problem({ ...running, today: "2026-12-20" }, items), null);
  assert.match(problem({ ...running, today: "2026-12-20" }, [a("x", "02:00"), a("y", "", "23:00")]) ?? "", /Activity 1 ends at 02:00/, "still 24 hours at most");
});

test("activities are in order and do not overlap", () => {
  assert.equal(problem(shift, [a("x", "10:45"), a("y", "", "10:00")]), "Activity 2: Activity 1 ends at 10:45. Start at that time or later.");
  assert.equal(problem(shift, [a("x", "10:45"), a("y", "09:00")]), "Activity 2: Time To must be after 10:45.");
  assert.equal(problem(shift, [a("x", "06:15")]), "Activity 1: Time To must be after 06:15.");
  assert.equal(problem(shift, [a("x", "18:54"), a("y")]), "Activity 2: No time is left: the Out-Time is 18:54.");
  // An activity with no end yet is not said to have one.
  assert.equal(readTimeline(shift, [a("x", "10:00"), a("y"), a("z", "", "09:00")]).entries[2]?.errors.from, "Give activity 2 its Time To first.");
});

test("a later Time From is allowed: a break between two activities", () => {
  const items = [a("x", "10:45"), a("y", "", "11:30")];
  assert.equal(problem(shift, items), null);
  assert.deepEqual(times(shift, items), ["06:15 - 10:45", "11:30 - 18:54"]);
});

test("only the last activity may be left without a Time To, and every one says what was done", () => {
  assert.equal(problem(shift, [a("x"), a("y")]), "Activity 1: Enter when this activity ended.");
  assert.equal(problem(shift, [a("  ", "10:00")]), "Activity 1: Say what was done.");
  assert.match(problem(shift, [a("x".repeat(301))]) ?? "", /under 300/);
  assert.match(problem(shift, [a("x", "1:0")]) ?? "", /24-hour time/);
  assert.match(problem(shift, [a("x", "25:00")]) ?? "", /24-hour time/);
});

test("without an In-Time in Attendance nothing can be entered", () => {
  assert.equal(problem({ date: DAY }, [a("x")]), "Activity 1: Mark the In-Time in Attendance first.");
});

test("what is left at the end of the shift is pointed out, not refused", () => {
  const t = readTimeline(shift, [a("x", "14:00")]);
  assert.equal(t.problem, null);
  assert.deepEqual(t.uncovered, { from: "14:00", to: "18:54" });
  assert.equal(readTimeline(open, [a("x", "14:00")]).uncovered, null, "not before the Out-Time is marked");
});

test("attendance corrected afterwards is reported on the activities it breaks", () => {
  const stored = toStore(shift, [a("x", "08:00"), a("y", "17:00"), a("z")]);
  assert.match(problem({ ...shift, inTime: "09:00" }, stored) ?? "", /^Activity 1: 08:00 is outside the Attendance time \(09:00 to 18:54\)/);
  assert.match(problem({ ...shift, outTime: "16:00" }, stored) ?? "", /^Activity 2: 17:00 is outside/);
});

test("a night shift runs past midnight, each time on its own date", () => {
  const items = [a("x", "23:30"), a("y", "02:00"), a("z")];
  assert.equal(problem(night, items), null);
  assert.deepEqual(readTimeline(night, items).entries.map((e) => [e.fromDate.slice(-2), e.from, e.toDate.slice(-2), e.to]),
    [["19", "22:00", "19", "23:30"], ["19", "23:30", "20", "02:00"], ["20", "02:00", "20", "06:00"]]);
  assert.match(problem(night, [a("x", "07:00")]) ?? "", /outside the Attendance time \(22:00 to 06:00\)/);
  assert.match(problem(night, [a("x", "02:00"), a("y", "", "23:00")]) ?? "", /Activity 1 ends at 02:00/);
});

test("a shift of more than a day is read from its recorded Out date", () => {
  const long: ShiftFrame = { date: DAY, inTime: "08:00", outTime: "19:00", outDate: "2026-12-20" };
  const items = [a("x", "20:00"), a("y", "06:00"), a("z")];
  assert.equal(problem(long, items), null);
  assert.deepEqual(readTimeline(long, items).entries.map((e) => e.toDate.slice(-2)), ["19", "20", "20"]);
});

test("changing a Time To moves the suggested Time From of the next", () => {
  const items = [a("x", "10:45"), a("y", "14:00"), a("z")];
  assert.deepEqual(times(shift, withTimeTo(shift, items, 0, "11:30")), ["06:15 - 11:30", "11:30 - 14:00", "14:00 - 18:54"]);
  // A typed start is kept while it still fits, and follows when it does not.
  const typed = [a("x", "10:45"), a("y", "14:00", "11:00"), a("z")];
  assert.equal(withTimeTo(shift, typed, 0, "10:50")[1]?.fromTime, "11:00");
  assert.equal(withTimeTo(shift, typed, 0, "12:00")[1]?.fromTime, "");
  assert.equal(typed[1]?.fromTime, "11:00", "the list given is not changed");
});

test("a slip in a Time To, put right, gives the next activity its typed start back", () => {
  const items = [a("x", "10:45"), a("y", "14:00", "11:30"), a("z")];
  const slip = withTimeTo(shift, items, 0, "11:45");
  assert.deepEqual(times(shift, slip), ["06:15 - 11:45", "11:45 - 14:00", "14:00 - 18:54"]);
  assert.deepEqual(times(shift, withTimeTo(shift, slip, 0, "10:50")), ["06:15 - 10:50", "11:30 - 14:00", "14:00 - 18:54"]);
  // On a shift of more than a day it follows, and does not jump to the next date.
  const long: ShiftFrame = { date: DAY, inTime: "08:00", outTime: "19:00", outDate: "2026-12-20" };
  const moved = withTimeTo(long, [a("x", "10:45"), a("y", "14:00", "11:00"), a("z")], 0, "11:30");
  assert.deepEqual(readTimeline(long, moved).entries.map((e) => `${e.fromDate.slice(-2)} ${e.from}`), ["19 08:00", "19 11:30", "19 14:00"]);
});

test("stored activities open for editing as they were entered", () => {
  const stored = toStore(shift, [a("x", "10:45"), a("y", "14:00"), a("z", "", "14:30")]);
  assert.deepEqual(stored.map((s) => s.fromTime), [null, "10:45", "14:30"]);
  assert.deepEqual(toEdit(stored), [
    { description: "x", fromTime: "", toTime: "10:45" },
    { description: "y", fromTime: "", toTime: "14:00" },
    { description: "z", fromTime: "14:30", toTime: "" },
  ]);
});

test("the 24-hour clock: typed as digits, and nothing else is a time", () => {
  assert.equal(maskClock("1045"), "10:45");
  assert.equal(maskClock("245"), "2:45");
  assert.equal(maskClock("10"), "10");
  const read = (typed: string) => readClock(typed);
  assert.deepEqual(["1045", "18:54", "945", "0030", "0000", "2359"].map(read), ["10:45", "18:54", "09:45", "00:30", "00:00", "23:59"]);
  assert.deepEqual(["7", "12", "13", "22", "23", "00"].map(read), ["07:00", "12:00", "13:00", "22:00", "23:00", "00:00"], "an hour on its own");
  assert.deepEqual(["2400", "24", "1275", ""].map(read), [null, null, null, null]);
  assert.equal(readClock("0200"), "02:00", "never turned into the afternoon");
});

test("no time is shown or typed with AM or PM", () => {
  for (const f of ["src/lib/daily-activities/activities.ts", "src/lib/daily-activities/server.ts", "src/components/daily-activities/DailyActivitiesClient.tsx",
    "src/lib/daily-activities/downloads.ts", "src/components/daily-activities/ActivityDownloads.tsx"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /["'`>]\s*(AM|PM)\b|meridiem|clock12/i, f);
  }
});

test("a date's page has the shifts whose In-Time is on that date, and no others", () => {
  const row = (date: string, shiftNo: number, inTime: string, outTime = "", out: string | null = null): AttendanceShift =>
    ({ date, shiftNo, inTime, outTime, outDate: out });
  const on = (rows: AttendanceShift[]) => shiftsOnPage(rows, DAY).map((r) => `${r.date.slice(-2)}#${r.shiftNo}`);
  assert.deepEqual(on([row(DAY, 2, "16:00"), row(DAY, 1, "06:00", "14:00")]), ["19#1", "19#2"]);
  // The owner's example (21 Dec 2026): In 14:15 yesterday, Out 06:03 this
  // morning. The shift is yesterday's, and stays on yesterday's page.
  assert.deepEqual(on([row("2026-12-18", 1, "14:15", "06:03", DAY)]), []);
  assert.deepEqual(on([row("2026-12-18", 1, "22:00", "06:10"), row(DAY, 1, "18:00")]), ["19#1"], "read from the date, not the times");
  assert.deepEqual(on([row("2026-12-18", 1, "22:00")]), [], "still running, but begun yesterday");
  assert.deepEqual(on([row("2026-12-18", 1, "14:00", "23:50", "2026-12-18")]), [], "ended late yesterday evening");
  assert.deepEqual(on([row("2026-12-17", 1, "14:00", "01:00", DAY)]), [], "a shift of a day and more that ended today");
  // And on yesterday's own page it is there, with every shift of that date.
  assert.deepEqual(shiftsOnPage([row("2026-12-18", 2, "22:00", "06:03", DAY), row("2026-12-18", 1, "06:00", "14:00"), row(DAY, 1, "07:43")], "2026-12-18")
    .map((r) => `${r.date.slice(-2)}#${r.shiftNo}`), ["18#1", "18#2"]);
  assert.doesNotMatch(readFileSync("src/lib/daily-activities/activities.ts", "utf8"), /LATE_EVENING|Night shift from|Evening shift of/);
  assert.doesNotMatch(readFileSync("src/components/daily-activities/DailyActivitiesClient.tsx", "utf8"), /LATE_EVENING|Night shift from|Evening shift of/);
});

test("every operator on the roster is listed, with the date's own shifts", () => {
  const server = readFileSync("src/lib/daily-activities/server.ts", "utf8");
  assert.match(server, /\.filter\(\(o\) => o\.isActive \|\| shiftsOnPage\(attendanceOf\.get\(o\.id\) \?\? \[\], today\)\.length > 0/);
  assert.match(server, /days: \[dayOf\(today, today, shiftsOnPage\(/);
  assert.doesNotMatch(server, /isOnPage/);
  const client = readFileSync("src/components/daily-activities/DailyActivitiesClient.tsx", "utf8");
  assert.match(client, /Not marked in yet/);
  assert.match(client, /On leave all day/);
});

test("last night's shift is listed apart the next day: marked out that morning, or still running", () => {
  const row = (date: string, shiftNo: number, inTime: string, outTime = "", out: string | null = null): AttendanceShift =>
    ({ date, shiftNo, inTime, outTime, outDate: out });
  const Y = "2026-12-18";
  const into = (rows: AttendanceShift[]) => nightShiftsInto(rows, DAY).map((r) => `${r.date.slice(-2)}#${r.shiftNo}`);
  // The owner's example (21 Dec 2026): In 16:00, Out 07:00 the next morning.
  assert.deepEqual(into([row(Y, 1, "16:00", "07:00", DAY)]), ["18#1"]);
  assert.deepEqual(into([row(Y, 1, "16:00", "07:00")]), ["18#1"], "an Out date read from the times");
  assert.deepEqual(into([row(Y, 1, "22:00")]), ["18#1"], "still running");
  assert.deepEqual(into([row(Y, 1, "22:00"), row(DAY, 1, "15:00")]), [], "an In-Time today: yesterday's is left unfinished, not running");
  assert.deepEqual(into([row(Y, 1, "14:00", "23:50", Y)]), [], "ended before midnight: nothing after midnight to enter");
  assert.deepEqual(into([row(Y, 1, "06:00", "14:00", Y), row(Y, 2, "22:00", "06:10", DAY)]), ["18#2"], "only the shift that ran past midnight");
  assert.deepEqual(into([row("2026-12-17", 1, "22:00", "06:00", Y)]), [], "two days back");
  assert.deepEqual(into([row(Y, 1, "", "")]), [], "no In-Time");
  // They are not in the date's own rows.
  assert.deepEqual(shiftsOnPage([row(Y, 1, "16:00", "07:00", DAY)], DAY), []);
});

test("after midnight the tablet enters only the time after midnight on last night's shift", () => {
  const night: ShiftFrame = { date: "2026-12-18", inTime: "16:00", outTime: "07:00", outDate: DAY, today: DAY };
  const a = (description: string, toTime = "", fromTime = ""): ActivityItem => ({ description, fromTime, toTime });
  const evening = [a("Robo line", "20:00"), a("Cleaning", "23:00"), a("Packing")];
  assert.deepEqual(midnightLock(night, evening), { locked: 2, keptFrom: "23:00" });
  const held = (sent: ActivityItem[], stored = evening) => afterMidnightProblem(night, stored, sent);

  // Packing ran from 23:00 to the Out-Time: give it its end, and go on.
  assert.equal(held([a("Robo line", "20:00"), a("Cleaning", "23:00"), a("Packing", "02:00"), a("Chromia line")]), null);
  assert.equal(held([a("Robo line", "20:00"), a("Cleaning", "23:00"), a("Packing, with labels", "02:00"), a("Primer", "05:00", "02:30"), a("Loading")]), null,
    "its name can be put right, and a break after midnight left");
  // What ended by midnight stays as it was.
  assert.deepEqual(held([a("Robo line", "21:00"), a("Cleaning", "23:00"), a("Packing")]), { index: 0, field: "to", message: BEFORE_MIDNIGHT });
  assert.deepEqual(held([a("Robo", "20:00"), a("Cleaning", "23:00"), a("Packing")]), { index: 0, field: "description", message: BEFORE_MIDNIGHT });
  assert.deepEqual(held([a("Robo line", "20:00"), a("Packing")]), { index: 1, field: "description", message: BEFORE_MIDNIGHT }, "one taken off");
  // The one running at midnight keeps its Time From; nothing new ends before midnight.
  assert.deepEqual(held([a("Robo line", "20:00"), a("Cleaning", "23:00"), a("Packing", "", "23:30")]), { index: 2, field: "from", message: BEFORE_MIDNIGHT });
  assert.deepEqual(held([a("Robo line", "20:00"), a("Cleaning", "23:00"), a("Packing", "23:40"), a("Tea")]), { index: 2, field: "to", message: BEFORE_MIDNIGHT });
  assert.deepEqual(held([a("Robo line", "20:00"), a("Cleaning", "23:00"), a("Packing", "00:00"), a("Tea")]), { index: 2, field: "to", message: BEFORE_MIDNIGHT },
    "ending at 00:00 is ending by midnight");

  // Everything entered before midnight ended by it: the next starts where it ended, or after midnight.
  const ended = [a("Robo line", "20:00"), a("Cleaning", "23:00")];
  assert.deepEqual(midnightLock(night, ended), { locked: 2, keptFrom: null });
  assert.equal(held([...ended, a("Packing")], ended), null, "from 23:00, where Cleaning ended");
  assert.equal(held([...ended, a("Packing", "", "00:30")], ended), null, "from 00:30, after a break");
  assert.deepEqual(held([...ended, a("Packing", "", "23:30")], ended), { index: 2, field: "from", message: BEFORE_MIDNIGHT }, "no new break before midnight");

  // Nothing entered before midnight: the first activity starts at the In-Time, as always, and ends after midnight.
  assert.deepEqual(midnightLock(night, []), { locked: 0, keptFrom: null });
  assert.equal(held([a("Robo line", "02:00"), a("Cleaning")], []), null);
  assert.deepEqual(held([a("Robo line", "22:00"), a("Cleaning")], []), { index: 0, field: "to", message: BEFORE_MIDNIGHT });

  // The shift still running: the open last activity is the one at midnight.
  const running: ShiftFrame = { date: "2026-12-18", inTime: "22:00", outTime: "", outDate: null, today: DAY };
  assert.deepEqual(midnightLock(running, [a("Robo line")]), { locked: 0, keptFrom: "22:00" });
  assert.equal(afterMidnightProblem(running, [a("Robo line")], [a("Robo line", "02:30"), a("Cleaning")]), null);

  // The API asks the same, for the tablet only.
  const server = readFileSync("src/lib/daily-activities/server.ts", "utf8");
  assert.match(server, /const night = !rights\.anyDate && date === shiftDate\(today, -1\);/);
  assert.match(server, /const held = afterMidnightProblem\(\{ \.\.\.frame, today \}, stored, activities\);/);
});

/* ── Downloads, and who may see earlier dates ───────────────────────── */

test("Downloads: each Period, counted on the plant's calendar", () => {
  const T = "2026-12-21";
  const on = (f: Partial<ActivityFilter>, today = T) => activityBounds({ operatorId: "", period: "ALL", ...f }, today);
  assert.deepEqual(ACTIVITY_PERIODS.map((p) => ACTIVITY_PERIOD_LABELS[p]),
    ["Today", "Yesterday", "Any Single Date", "Last Week", "Last Month", "Custom Date Range", "All Records"]);
  assert.deepEqual(on({ period: "TODAY" }), { from: T, to: T });
  assert.deepEqual(on({ period: "YESTERDAY" }), { from: "2026-12-20", to: "2026-12-20" });
  assert.deepEqual(on({ period: "DATE", date: "2026-12-02" }), { from: "2026-12-02", to: "2026-12-02" });
  assert.deepEqual(on({ period: "DATE", date: "" }), { from: "0000-00-00", to: "0000-00-00" }, "no date picked matches nothing, not everything");
  assert.deepEqual(on({ period: "LAST_WEEK" }), { from: "2026-12-15", to: T });
  assert.deepEqual(on({ period: "LAST_MONTH" }), { from: "2026-11-22", to: T });
  assert.deepEqual(on({ period: "RANGE", from: "2026-12-10", to: "2026-12-01" }), { from: "2026-12-01", to: "2026-12-10" }, "the wrong way round");
  assert.deepEqual(on({ period: "RANGE", from: "2026-12-10", to: "" }), { from: "2026-12-10", to: null });
  assert.deepEqual(on({ period: "ALL" }), { from: null, to: null });
  // Across the turn of the year, by whole days.
  assert.deepEqual(on({ period: "YESTERDAY" }, "2027-01-01"), { from: "2026-12-31", to: "2026-12-31" });
  assert.deepEqual(on({ period: "LAST_WEEK" }, "2027-01-03"), { from: "2026-12-28", to: "2027-01-03" });
  // Read from the query the screen sends; anything else is Today.
  assert.deepEqual(readActivityFilter(new URLSearchParams("period=RANGE&operatorId=x&from=2026-12-01&to=2026-12-05")),
    { operatorId: "x", period: "RANGE", date: undefined, from: "2026-12-01", to: "2026-12-05" });
  assert.equal(readActivityFilter(new URLSearchParams("period=EVERYTHING")).period, "TODAY");
  assert.equal(describeActivityFilter({ operatorId: "x", period: "LAST_WEEK" }, T, "Rajesh"), "Rajesh · 15/12/2026 → 21/12/2026");
  assert.equal(describeActivityFilter({ operatorId: "", period: "ALL" }, T, ""), "All operators · All dates");
  assert.equal(activityFileName({ operatorId: "x", period: "TODAY" }, T, "Saravanan .L"), "Daily-Activities_Saravanan-L_2026-12-21.xlsx");
});

test("Downloads: a record is shown with the times the page shows, and the sheet has one row per activity", () => {
  const entries = [
    { shiftNo: 1, position: 1, description: "Chromia Line Primer Room", fromTime: null, toTime: "10:45" },
    { shiftNo: 1, position: 2, description: "Printing", fromTime: "10:45", toTime: null },
  ];
  const day = { shiftNo: 1, lines: "ROBO,CHROMIA", inTime: "06:15", outTime: "18:54", outDate: DAY };
  const r = recordLines({ date: DAY, operatorName: "Rajesh", remarks: "Primer drum changed", entries }, [day], DAY);
  assert.deepEqual(r?.shifts.map((s) => [s.line, s.inTime, s.outTime, s.activities.map((x) => `${x.no} ${x.description} ${x.from}-${x.to}`)]),
    [["Robo + Chromia", "06:15", "18:54", ["1 Chromia Line Primer Room 06:15-10:45", "2 Printing 10:45-18:54"]]]);
  // Still running: the last is open; a night shift's Out-Time carries its date.
  assert.equal(recordLines({ date: DAY, operatorName: "R", remarks: "", entries }, [{ ...day, outTime: null, outDate: null }], DAY)?.shifts[0]?.activities[1]?.to, TILL_OUT);
  const night = recordLines({ date: DAY, operatorName: "V", remarks: "", entries: [{ ...entries[0]!, toTime: "01:30" }] },
    [{ shiftNo: 1, lines: "ROBO", inTime: "22:00", outTime: "06:12", outDate: "2026-12-20" }], DAY);
  assert.deepEqual([night?.shifts[0]?.outTime, night?.shifts[0]?.activities[0]?.from], ["06:12 (20/12/2026)", "22:00"]);
  // A remark alone is one row; a record left empty is not shown.
  const note = recordLines({ date: DAY, operatorName: "Sabi", remarks: "Training day", entries: [] }, [], DAY);
  assert.equal(recordLines({ date: DAY, operatorName: "Sabi", remarks: " ", entries: [] }, [], DAY), null);
  const rows = sheetRows([r!, note!]);
  assert.deepEqual(rows.map((x) => Object.keys(x)), rows.map(() => [...ACTIVITY_COLUMNS]), "every column, in the table's order");
  assert.deepEqual(rows.map((x) => [x["Date"], x["Operator Name"], x["No."], x["Activity"], x["Time From"], x["Time To"], x["Output / Productivity"]]), [
    [DAY, "Rajesh", 1, "Chromia Line Primer Room", "06:15", "10:45", "Primer drum changed"],
    [DAY, "Rajesh", 2, "Printing", "10:45", "18:54", "Primer drum changed"],
    [DAY, "Sabi", "", "", "", "", "Training day"],
  ]);
});

test("the date picker and Downloads are drawn only for the rights that allow them", () => {
  const page = readFileSync("src/components/daily-activities/DailyActivitiesClient.tsx", "utf8");
  assert.match(page, /\{rights\.anyDate \? \(/, "the picker, for rights.anyDate");
  assert.match(page, /\{rights\.downloads && plantToday && <ActivityDownloads /, "Downloads, for rights.downloads");
  const server = readFileSync("src/lib/daily-activities/server.ts", "utf8");
  assert.match(server, /if \(!rights\.downloads\) return bad\(NOT_YOURS, 403\)/, "and refused by the API");
  assert.match(server, /if \(date !== today && !rights\.anyDate\) return bad\(ONLY_TODAY, 403\)/);
  assert.ok(!/new Date\(|Date\.now/.test(readFileSync("src/lib/daily-activities/downloads.ts", "utf8")), "the periods are counted from the server's today, never a clock");
});

test("the operator list is kept through Attendance's door, by the rights the server read", () => {
  const doors = ["robo", "chromia"].filter((m) => existsSync(`src/app/${m}/daily-activities/page.tsx`));
  assert.ok(doors.length > 0);
  for (const m of doors) {
    const page = readFileSync(`src/app/${m}/daily-activities/page.tsx`, "utf8");
    assert.match(page, /const rights = plantRightsOfUser\(/, m);
    assert.ok(page.includes(`<DailyActivitiesClient api="/api/${m}/daily-activities" attendance="/api/${m}/attendance" rights={rights} />`), m);
  }
  // One list, one set of rules: nothing in this module writes it.
  assert.doesNotMatch(readFileSync("src/lib/daily-activities/server.ts", "utf8"), /attendance\w+\.(create|update|upsert|delete)/);
});
