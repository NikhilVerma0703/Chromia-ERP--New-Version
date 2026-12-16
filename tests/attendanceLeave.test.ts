/**
 * Attendance — leave in Daily Attendance, and leave for part of a day
 * (16 Dec 2026). ONE file, the same in Robo ERP and Chromia ERP, because the
 * rules it checks are the one shared module both registers run on.
 *
 * The owner's cases: Jagadeesh V on Uninformed Leave for the whole of
 * 14/12/2026 shows that leave on his line instead of a row of dashes; on
 * Informed Leave 06:00–10:00 he marks in at 10:15 from the operator tablet,
 * cannot mark in during the leave, and his working hours are In to Out only.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LEAVE_NEUTRAL_HUE,
  LEAVE_TYPE_HUES,
  isFullDayLeave,
  leaveConflictError,
  leaveHue,
  leaveMinutes,
  leaveName,
  leaveTimeError,
  leaveWindow,
  previousDayState,
  shiftLeaveClash,
  workedLabel,
} from "../src/lib/attendance/attendance.ts";

const MON = "2026-12-14";
const TUE = "2026-12-15";
const WED = "2026-12-16";

const informed = (fromTime = "", toTime = "") => ({ leaveType: "INFORMED", fromTime, toTime });
const uninformed = (fromTime = "", toTime = "") => ({ leaveType: "UNINFORMED", fromTime, toTime });

/* ── What a leave covers ───────────────────────────────────────────── */

test("a leave with no hours is the whole date; with hours, just those", () => {
  assert.equal(isFullDayLeave(uninformed()), true);
  assert.equal(isFullDayLeave({ fromTime: null, toTime: null }), true);
  assert.equal(isFullDayLeave(informed("06:00", "10:00")), false);
  assert.deepEqual(leaveWindow(uninformed()), { start: 0, end: 1440, fullDay: true });
  assert.deepEqual(leaveWindow(informed("06:00", "10:00")), { start: 360, end: 600, fullDay: false });
  // A To earlier than the From is the next morning, as a shift's Out is.
  assert.deepEqual(leaveWindow(informed("22:00", "02:00")), { start: 1320, end: 1560, fullDay: false });
  // One time alone (allowed before 16 Dec 2026) still reads: to the end of the date, or from its start.
  assert.deepEqual(leaveWindow(informed("14:00", "")), { start: 840, end: 1440, fullDay: false });
  assert.deepEqual(leaveWindow(informed("", "09:00")), { start: 0, end: 540, fullDay: false });
  assert.equal(leaveWindow(informed("06:00", "06:00")), null);
});

test("the time away is counted for part of a day, and is not working hours", () => {
  assert.equal(leaveMinutes(informed("06:00", "10:00")), 240);
  assert.equal(leaveMinutes(informed("06:00", "09:00")), 180);
  assert.equal(leaveMinutes(informed("22:00", "02:00")), 240);
  assert.equal(leaveMinutes(uninformed()), null, "a full day is said in words, not hours");
  // In 10:15 after a 06:00–10:00 leave, Out 18:00: the hours are In to Out, nothing else.
  assert.equal(workedLabel("10:15", "18:00"), "7h 45m");
});

test("part of a day needs both hours; neither is the full day", () => {
  assert.equal(leaveTimeError("", ""), null);
  assert.equal(leaveTimeError(null, null), null);
  assert.equal(leaveTimeError("06:00", "10:00"), null);
  assert.equal(leaveTimeError("22:00", "02:00"), null, "a leave may run past midnight");
  assert.match(String(leaveTimeError("06:00", "")), /both leave times/);
  assert.match(String(leaveTimeError("", "10:00")), /both leave times/);
  assert.match(String(leaveTimeError("06:00", "06:00")), /different/);
  assert.match(String(leaveTimeError("25:00", "26:00")), /not a valid time/);
});

test("the register names the leave and colours it; an old row reads as plain Leave", () => {
  assert.equal(leaveName("UNINFORMED"), "Uninformed Leave");
  assert.equal(leaveName("INFORMED"), "Informed Leave");
  assert.equal(leaveName(""), "Leave");
  assert.equal(leaveHue("UNINFORMED"), LEAVE_TYPE_HUES.UNINFORMED);
  assert.equal(leaveHue("INFORMED"), LEAVE_TYPE_HUES.INFORMED);
  // Neither of the two meanings: a grey that reads as leave and claims neither.
  assert.equal(leaveHue(""), LEAVE_NEUTRAL_HUE);
  assert.ok(!Object.values(LEAVE_TYPE_HUES).includes(LEAVE_NEUTRAL_HUE));
});

/* ── Attendance and leave on the same date ─────────────────────────── */

test("the owner's case: on leave 06:00–10:00, marked in at 10:15", () => {
  const leaves = [informed("06:00", "10:00")];
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "10:15" }, leaves, isNew: true }), null);
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "10:15", outTime: "18:00" }, leaves }), null);
  // The moment the leave ends is the first moment back.
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "10:00" }, leaves, isNew: true }), null);
});

test("no In-Time inside the leave, and the operator is told when it ends", () => {
  const leaves = [informed("06:00", "10:00")];
  for (const inTime of ["06:00", "08:00", "09:59"]) {
    const clash = shiftLeaveClash({ date: WED, shift: { inTime }, leaves, isNew: true });
    assert.equal(clash?.field, "in", inTime);
    assert.match(String(clash?.message), /^Invalid entry\/time\. On Informed Leave 06:00–10:00 on 16\/12\/2026/);
    assert.match(String(clash?.message), /It can be 10:00 or later\./);
  }
});

test("a full-day leave takes no attendance on its date — not even a line with no times", () => {
  const leaves = [uninformed()];
  const clash = shiftLeaveClash({ date: MON, shift: {}, leaves, isNew: true });
  assert.equal(clash?.field, "in");
  assert.match(String(clash?.message), /On Uninformed Leave for the whole of 14\/12\/2026/);
  assert.match(String(clash?.message), /Plant In-Charge can change the leave/);
  assert.ok(shiftLeaveClash({ date: MON, shift: { inTime: "08:00" }, leaves, isNew: true }));
  // A row already there with no times (written before these rules) is left alone.
  assert.equal(shiftLeaveClash({ date: MON, shift: {}, leaves }), null);
});

test("a shift before a leave is fine up to the moment it starts; not past it", () => {
  const leaves = [informed("10:00", "14:00")];
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "06:00", outTime: "10:00" }, leaves }), null);
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "06:00" }, leaves }), null, "still in: its Out is not known yet");
  const late = shiftLeaveClash({ date: WED, shift: { inTime: "06:00", outTime: "10:30" }, leaves });
  assert.equal(late?.field, "out");
  assert.match(String(late?.message), /Out-Time cannot be later than 10:00/);
  // A shift that would run straight through the leave is refused at its Out.
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "06:00", outTime: "18:00" }, leaves })?.field, "out");
  // After it: another shift, from the leave's end.
  assert.equal(shiftLeaveClash({ date: WED, shift: { shiftNo: 2, inTime: "14:05" }, leaves, isNew: true }), null);
  assert.equal(shiftLeaveClash({ date: WED, shift: { shiftNo: 2, inTime: "13:00" }, leaves, isNew: true })?.field, "in");
});

test("two leaves on one date are both kept to", () => {
  const leaves = [informed("06:00", "08:00"), uninformed("12:00", "13:00")];
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "08:00", outTime: "12:00" }, leaves }), null);
  const lunch = shiftLeaveClash({ date: WED, shift: { inTime: "08:00", outTime: "12:30" }, leaves });
  assert.match(String(lunch?.message), /On Uninformed Leave from 12:00/);
});

test("overnight: a night shift's Out may not run into the next morning's leave", () => {
  const night = { inTime: "18:00", outTime: "06:00", outDate: WED };
  const next = [informed("06:00", "10:00")];
  assert.equal(shiftLeaveClash({ date: TUE, shift: night, leaves: [], nextDayLeaves: next }), null);
  const late = shiftLeaveClash({ date: TUE, shift: { ...night, outTime: "06:30" }, leaves: [], nextDayLeaves: next });
  assert.equal(late?.field, "out");
  assert.match(String(late?.message), /06:00–10:00 on 16\/12\/2026/);
  // A full-day leave is the next DATE's attendance: last night's shift is not touched by it.
  assert.equal(shiftLeaveClash({ date: TUE, shift: { ...night, outTime: "07:30" }, leaves: [], nextDayLeaves: [uninformed()] }), null);
});

test("overnight: a leave that ran past midnight covers the early hours of the next date", () => {
  const previousDayLeaves = [informed("22:00", "02:00")];
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "01:00" }, leaves: [], previousDayLeaves, isNew: true })?.field, "in");
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "02:00" }, leaves: [], previousDayLeaves, isNew: true }), null);
  // The day before's full-day leave does not reach across.
  assert.equal(shiftLeaveClash({ date: WED, shift: { inTime: "01:00" }, leaves: [], previousDayLeaves: [uninformed()], isNew: true }), null);
});

/* ── Recording a leave over attendance already entered ─────────────── */

test("a full-day leave cannot be put over attendance already on that date", () => {
  const msg = leaveConflictError({ date: MON, operatorName: "Jagadeesh V", leave: uninformed(), dayRows: [{ inTime: "06:00", outTime: "14:00" }] });
  assert.match(String(msg), /^Jagadeesh V has attendance on 14\/12\/2026 \(In 06:00, Out 14:00\), so a full-day leave cannot be recorded/);
  assert.equal(leaveConflictError({ date: MON, operatorName: "Jagadeesh V", leave: uninformed(), dayRows: [] }), null);
  assert.equal(leaveConflictError({ date: MON, operatorName: "Jagadeesh V", leave: uninformed(), dayRows: [{ lines: "CHROMIA" }] }), null,
    "a line with no times holds no attendance");
});

test("a part-day leave may sit before or after a shift, never across one", () => {
  const dayRows = [{ inTime: "10:15", outTime: "18:00" }];
  assert.equal(leaveConflictError({ date: WED, operatorName: "J", leave: informed("06:00", "10:00"), dayRows }), null);
  assert.equal(leaveConflictError({ date: WED, operatorName: "J", leave: informed("06:00", "10:15"), dayRows }), null);
  assert.match(String(leaveConflictError({ date: WED, operatorName: "J", leave: informed("06:00", "11:00"), dayRows })), /J is marked present on 16\/12\/2026 \(In 10:15, Out 18:00\)/);
  // A shift still running (no Out) is its In: a leave later that day is allowed — its Out is then checked.
  assert.equal(leaveConflictError({ date: WED, operatorName: "J", leave: informed("14:00", "18:00"), dayRows: [{ inTime: "06:00" }] }), null);
  assert.ok(leaveConflictError({ date: WED, operatorName: "J", leave: informed("05:00", "07:00"), dayRows: [{ inTime: "06:00" }] }));
});

test("one leave at a time: no leave over another of the same operator", () => {
  const otherLeaves = [informed("06:00", "10:00")];
  assert.match(String(leaveConflictError({ date: WED, operatorName: "J", leave: uninformed("09:00", "12:00"), dayRows: [], otherLeaves })), /already has Informed Leave \(06:00–10:00\)/);
  assert.ok(leaveConflictError({ date: WED, operatorName: "J", leave: uninformed(), dayRows: [], otherLeaves }), "a full day covers every hour");
  assert.equal(leaveConflictError({ date: WED, operatorName: "J", leave: uninformed("10:00", "12:00"), dayRows: [], otherLeaves }), null);
});

test("a morning leave after last night's shift: from the moment it ended", () => {
  const previousDayRows = [{ inTime: "18:00", outTime: "06:30", outDate: WED }];
  assert.match(String(leaveConflictError({ date: WED, operatorName: "J", leave: informed("06:00", "10:00"), dayRows: [], previousDayRows })), /marked present on 15\/12\/2026/);
  assert.equal(leaveConflictError({ date: WED, operatorName: "J", leave: informed("06:30", "10:00"), dayRows: [], previousDayRows }), null);
  // A full day is this date's attendance alone.
  assert.equal(leaveConflictError({ date: WED, operatorName: "J", leave: uninformed(), dayRows: [], previousDayRows }), null);
});

/* ── The day before ────────────────────────────────────────────────── */

test("a shift after a part-day leave is finished like any other; a full day's leave clears", () => {
  const at = { isToday: true, now: "07:00" };
  const open = [{ shiftNo: 1, inTime: "10:15", outTime: "" }];
  // The server passes onLeave for a FULL-DAY leave only (previousDayStates):
  // after a morning's leave, last night's shift is still offered for its Out.
  assert.equal(previousDayState(open, false, at).kind, "overnight");
  assert.equal(previousDayState(open, true, at).kind, "clear");
});

/* ── The wiring, in both ERPs ──────────────────────────────────────── */

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the register reads the date's leave every time it is drawn, so history and edits show", () => {
  const s = src("lib/attendance/server.ts");
  const register = s.slice(s.indexOf("async function dayRegister"), s.indexOf("async function previousDayStates"));
  assert.match(register, /prisma\.attendanceLeave\.findMany\(\{ where: \{ date \}, select: LEAVE_SPAN/);
  assert.match(register, /leaves: onLeave\.map\(\(l\) => l\.shown\)/);
  assert.match(register, /onLeaveAllDay: allDay/);
  // Nothing about leave is copied onto attendance_day.
  assert.doesNotMatch(register, /attendanceDay\.(update|upsert|create)/);
  // Only a full-day leave clears the day before.
  assert.match(s, /const onLeave = new Set\(leaves\.filter\(isFullDayLeave\)\.map\(\(l\) => l\.operatorId\)\);/);
});

test("the register shows the leave's type, hours and colour — not its reason or remarks", () => {
  const s = src("lib/attendance/server.ts");
  const shown = s.slice(s.indexOf("function leaveOnDay"), s.indexOf("async function dayRegister"));
  assert.match(shown, /leaveTypeLabel: leaveName\(l\.leaveType\)/);
  assert.match(shown, /hue: leaveHue\(l\.leaveType\)/);
  assert.doesNotMatch(shown, /reason|remarks/, "Leave Taken, which the tablet does not show, keeps those");
});

test("every attendance save is checked against the leave, on the server", () => {
  const s = src("lib/attendance/server.ts");
  assert.match(s, /leavesOn\(operatorId, \[previousDay\(date\), date, shiftDate\(date, 1\)\]\)/);
  assert.match(s, /if \(!existing \|\| inTimeChanged \|\| outChanged \|\| outDayChanged\) \{\s*\n\s*const clash = shiftLeaveClash\(\{/);
  assert.match(s, /if \(clash\) return bad\(clash\.message\);/);
});

test("every leave save is checked against the attendance, on the server", () => {
  const s = src("lib/attendance/server.ts");
  const create = s.slice(s.indexOf('if (head === "leave" && !id)'), s.indexOf('if (head === "leave" && id)'));
  assert.match(create, /const timeErr = leaveTimeError\(fromTime, toTime\);/);
  assert.match(create, /const conflict = await leaveConflict\(date, operatorId,/);
  const edit = s.slice(s.indexOf('if (head === "leave" && id)'));
  assert.match(edit, /leaveTimeError\(next\.fromTime, next\.toTime\)/);
  assert.match(edit, /await leaveConflict\(next\.date, next\.operatorId, next, id\)/);
});

test("the screen draws the leave on the line, and redraws after Leave Taken changes", () => {
  const page = src("components/attendance/AttendanceClient.tsx");
  assert.match(page, /\{r\.leaveAbove\.map\(\(l\) => <LeaveLine /);
  assert.match(page, /\{r\.leaveBelow\.map\(\(l\) => <LeaveLine /);
  // On leave all day: the leave is the line, with no Enter.
  assert.match(page, /\{!\(r\.onLeaveAllDay && !r\.saved\) && \(/);
  // Leave Taken changed: Daily Attendance is read again.
  assert.match(page, /setLeave\(next\); setLeaveFailed\(false\); done\(msg\);[\s\S]{0,300}void loadDay\(date, true\);/);
  // The time typed is checked against the leave as it is typed, by the server's own rule.
  assert.match(page, /shiftLeaveClash\(\{/);
  // The colour comes from the server's hue (the library's), and the words go with it.
  const line = page.slice(page.indexOf("function LeaveLine"), page.indexOf("function OperatorManager"));
  assert.match(line, /\{l\.leaveTypeLabel\}/);
  assert.doesNotMatch(line, /#[0-9a-f]{6}/i);
});

test("Leave Taken asks for a full day or part of it", () => {
  const page = src("components/attendance/AttendanceClient.tsx");
  assert.match(page, /\{ value: "FULL", label: "Full day" \}/);
  assert.match(page, /\{ value: "PART", label: "Part day" \}/);
  // A full day is sent with no hours, whatever the boxes held.
  assert.match(page, /span === "FULL" \? \{ \.\.\.fields, fromTime: "", toTime: "" \} : fields/);
});
