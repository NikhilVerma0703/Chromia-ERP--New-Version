// Daily Activities (19 Dec 2026): the timeline rules the screen and the API
// share. The SAME file in Robo and Chromia, as lib/daily-activities is.
//
//   node --experimental-strip-types --disable-warning=ExperimentalWarning --test tests/dailyActivities.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clock12, erpLabel, maskClock, problemSentence, readClock, readTimeline, shiftsOnPage, split12, toEdit, toStore, withMeridiem, withTimeTo,
  type ActivityItem, type AttendanceShift, type ShiftFrame,
} from "../src/lib/daily-activities/activities.ts";

const DAY = "2026-12-19";
/** The owner's example: In 06:15 AM, Out 06:54 PM. */
const shift: ShiftFrame = { date: DAY, inTime: "06:15", outTime: "18:54", outDate: DAY };
const open: ShiftFrame = { date: DAY, inTime: "06:15", outTime: "" };
const night: ShiftFrame = { date: DAY, inTime: "22:00", outTime: "06:00", outDate: "2026-12-20" };
const a = (description: string, toTime = "", fromTime = ""): ActivityItem => ({ description, fromTime, toTime });
const times = (s: ShiftFrame, items: ActivityItem[]) => readTimeline(s, items).entries.map((e) => `${clock12(e.from)} - ${clock12(e.to)}`);
const problem = (s: ShiftFrame, items: ActivityItem[]) => {
  const p = readTimeline(s, items).problem;
  return p ? problemSentence(p) : null;
};

test("the ERP column names the lines marked in Attendance", () => {
  assert.equal(erpLabel("ROBO"), "Robo");
  assert.equal(erpLabel("CHROMIA"), "Chromia");
  assert.equal(erpLabel("CHROMIA,ROBO"), "Robo + Chromia");
  assert.equal(erpLabel(""), "-");
  assert.equal(erpLabel(null), "-");
});

test("the owner's example: three activities from In-Time to Out-Time", () => {
  const items = [a("Chromia Line Primer Room", "10:45"), a("Next Activity", "14:00"), a("Next Activity")];
  assert.deepEqual(times(shift, items), ["06:15 AM - 10:45 AM", "10:45 AM - 02:00 PM", "02:00 PM - 06:54 PM"]);
  assert.equal(problem(shift, items), null);
  const { entries, uncovered } = readTimeline(shift, items);
  assert.deepEqual(entries.map((e) => [e.fromAuto, e.toAuto]), [[true, false], [true, false], [true, true]]);
  assert.equal(uncovered, null);
});

test("a single activity runs from the In-Time to the Out-Time by itself", () => {
  assert.deepEqual(times(shift, [a("Robo line")]), ["06:15 AM - 06:54 PM"]);
});

test("with no Out-Time yet the last activity stays open, and is never ended by the clock", () => {
  const items = [a("Primer room", "10:45"), a("Printing")];
  assert.deepEqual(times(open, items), ["06:15 AM - 10:45 AM", "10:45 AM - "]);
  assert.equal(problem(open, items), null);
  const src = readFileSync("src/lib/daily-activities/activities.ts", "utf8");
  assert.ok(!/new Date\(|Date\.now/.test(src), "the rules never read a clock");
});

test("marking the Out-Time later fills in the last activity, and a correction moves it", () => {
  const stored = toStore(open, [a("Primer room", "10:45"), a("Printing")]);
  assert.deepEqual(stored.map((s) => [s.fromTime, s.toTime]), [[null, "10:45"], ["10:45", null]]);
  assert.deepEqual(times(shift, stored), ["06:15 AM - 10:45 AM", "10:45 AM - 06:54 PM"]);
  assert.deepEqual(times({ ...shift, inTime: "06:00", outTime: "19:30" }, stored), ["06:00 AM - 10:45 AM", "10:45 AM - 07:30 PM"]);
});

test("typing the Out-Time itself is the same as leaving it automatic", () => {
  assert.equal(toStore(shift, [a("Robo line", "18:54")])[0]?.toTime, null);
  assert.equal(toStore(shift, [a("Robo line", "18:00")])[0]?.toTime, "18:00");
});

test("the first Time From is the In-Time whatever is sent", () => {
  const items = [a("Robo line", "10:00", "09:00")];
  assert.deepEqual(times(shift, items), ["06:15 AM - 10:00 AM"]);
  assert.equal(toStore(shift, items)[0]?.fromTime, null);
});

test("no activity starts before the In-Time or ends after the Out-Time", () => {
  const outside = /outside the Attendance time \(06:15 AM to 06:54 PM\)/;
  assert.match(problem(shift, [a("x", "05:30")]) ?? "", outside);
  assert.match(problem(shift, [a("x", "18:55")]) ?? "", outside);
  assert.match(problem(shift, [a("x", "10:00"), a("y", "19:30")]) ?? "", /^Activity 2: 07:30 PM is outside/);
  assert.match(problem(shift, [a("x", "10:00"), a("y", "", "05:00")]) ?? "", /^Activity 2: 05:00 AM is outside/);
  assert.equal(problem(shift, [a("x", "18:54")]), null, "the Out-Time itself is inside");
});

test("activities are in order and do not overlap", () => {
  assert.equal(problem(shift, [a("x", "10:45"), a("y", "", "10:00")]), "Activity 2: Activity 1 ends at 10:45 AM. Start at that time or later.");
  assert.equal(problem(shift, [a("x", "10:45"), a("y", "09:00")]), "Activity 2: Time To must be after 10:45 AM.");
  assert.equal(problem(shift, [a("x", "06:15")]), "Activity 1: Time To must be after 06:15 AM.");
  assert.equal(problem(shift, [a("x", "18:54"), a("y")]), "Activity 2: No time is left: the Out-Time is 06:54 PM.");
});

test("a later Time From is allowed: a break between two activities", () => {
  const items = [a("x", "10:45"), a("y", "", "11:30")];
  assert.equal(problem(shift, items), null);
  assert.deepEqual(times(shift, items), ["06:15 AM - 10:45 AM", "11:30 AM - 06:54 PM"]);
});

test("only the last activity may be left without a Time To, and every one says what was done", () => {
  assert.equal(problem(shift, [a("x"), a("y")]), "Activity 1: Enter when this activity ended.");
  assert.equal(problem(shift, [a("  ", "10:00")]), "Activity 1: Say what was done.");
  assert.match(problem(shift, [a("x".repeat(301))]) ?? "", /under 300/);
  assert.match(problem(shift, [a("x", "1:0")]) ?? "", /hours and minutes/);
  assert.match(problem(shift, [a("x", "25:00")]) ?? "", /hours and minutes/);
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
  assert.match(problem({ ...shift, inTime: "09:00" }, stored) ?? "", /^Activity 1: 08:00 AM is outside the Attendance time \(09:00 AM to 06:54 PM\)/);
  assert.match(problem({ ...shift, outTime: "16:00" }, stored) ?? "", /^Activity 2: 05:00 PM is outside/);
});

test("a night shift runs past midnight, each time on its own date", () => {
  const items = [a("x", "23:30"), a("y", "02:00"), a("z")];
  assert.equal(problem(night, items), null);
  assert.deepEqual(readTimeline(night, items).entries.map((e) => [e.fromDate.slice(-2), e.from, e.toDate.slice(-2), e.to]),
    [["19", "22:00", "19", "23:30"], ["19", "23:30", "20", "02:00"], ["20", "02:00", "20", "06:00"]]);
  assert.match(problem(night, [a("x", "07:00")]) ?? "", /outside the Attendance time \(10:00 PM to 06:00 AM\)/);
  assert.match(problem(night, [a("x", "02:00"), a("y", "", "23:00")]) ?? "", /Activity 1 ends at 02:00 AM/);
});

test("a shift of more than a day is read from its recorded Out date", () => {
  const long: ShiftFrame = { date: DAY, inTime: "08:00", outTime: "19:00", outDate: "2026-12-20" };
  const items = [a("x", "20:00"), a("y", "06:00"), a("z")];
  assert.equal(problem(long, items), null);
  assert.deepEqual(readTimeline(long, items).entries.map((e) => e.toDate.slice(-2)), ["19", "20", "20"]);
});

test("changing a Time To moves the suggested Time From of the next", () => {
  const items = [a("x", "10:45"), a("y", "14:00"), a("z")];
  assert.deepEqual(times(shift, withTimeTo(shift, items, 0, "11:30")), ["06:15 AM - 11:30 AM", "11:30 AM - 02:00 PM", "02:00 PM - 06:54 PM"]);
  // A typed start is kept while it still fits, and follows when it does not.
  const typed = [a("x", "10:45"), a("y", "14:00", "11:00"), a("z")];
  assert.equal(withTimeTo(shift, typed, 0, "10:50")[1]?.fromTime, "11:00");
  assert.equal(withTimeTo(shift, typed, 0, "12:00")[1]?.fromTime, "");
  assert.equal(typed[1]?.fromTime, "11:00", "the list given is not changed");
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

test("the 12-hour clock: shown, typed, and AM/PM read from the activity before", () => {
  assert.equal(clock12("06:15"), "06:15 AM");
  assert.equal(clock12("18:54"), "06:54 PM");
  assert.equal(clock12("00:05"), "12:05 AM");
  assert.equal(clock12("12:30"), "12:30 PM");
  assert.equal(clock12(""), "");
  assert.deepEqual(split12("18:54"), { text: "06:54", meridiem: "PM" });
  assert.equal(maskClock("1045"), "10:45");
  assert.equal(maskClock("245"), "2:45");
  assert.equal(maskClock("10"), "10");
  assert.equal(readClock("10:45", null, "06:15"), "10:45");
  assert.equal(readClock("0200", null, "10:45"), "14:00");
  assert.equal(readClock("12:30", null, "10:45"), "12:30");
  assert.equal(readClock("2:00", null, "22:00"), "02:00");
  assert.equal(readClock("6:30", null, "06:15"), "06:30");
  assert.equal(readClock("6:30", "PM", "06:15"), "18:30");
  assert.equal(readClock("1400", null, "06:15"), "14:00", "24-hour entry, as Attendance is typed");
  assert.equal(readClock("7", null, "06:15"), "07:00");
  assert.equal(readClock("1275", null, "06:15"), null);
  assert.equal(readClock("", null), null);
  assert.equal(withMeridiem("06:30", "PM"), "18:30");
  assert.equal(withMeridiem("12:30", "AM"), "00:30");
  assert.equal(withMeridiem("18:30", "PM"), "18:30");
});

test("today's page has today's shifts, and last night's before them", () => {
  const row = (date: string, shiftNo: number, inTime: string, outTime = "", out: string | null = null): AttendanceShift =>
    ({ date, shiftNo, inTime, outTime, outDate: out });
  const on = (rows: AttendanceShift[]) => shiftsOnPage(rows, DAY).map((r) => `${r.date.slice(-2)}#${r.shiftNo}`);
  assert.deepEqual(on([row(DAY, 2, "16:00"), row(DAY, 1, "06:00", "14:00")]), ["19#1", "19#2"]);
  // Yesterday's day shift is finished with; the night shift that ended this morning is not.
  assert.deepEqual(on([row("2026-12-18", 1, "06:00", "14:00", "2026-12-18"), row("2026-12-18", 2, "22:00", "06:10", "2026-12-19")]), ["18#2"]);
  assert.deepEqual(on([row("2026-12-18", 1, "22:00", "06:10"), row(DAY, 1, "18:00")]), ["18#1", "19#1"], "read from the times when no Out date is recorded");
  // Still running: its Out-Time is not marked yet.
  assert.deepEqual(on([row("2026-12-18", 1, "22:00")]), ["18#1"]);
  // An earlier day left open is Attendance's to put right, not this page's.
  assert.deepEqual(on([row("2026-12-17", 1, "22:00")]), []);
  assert.deepEqual(on([row("2026-12-17", 1, "14:00", "01:00", DAY)]), ["17#1"], "a shift of a day and more that ended today");
});
