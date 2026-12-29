import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { amendsSavedRow, clearsShift, closeUpShifts, shiftChangedSince } from "../src/lib/attendance/attendance.ts";
import { PLANT_RIGHTS, plantRightsOfUser } from "../src/lib/plantAccess.ts";

// CR-031 (29 Dec 2026), Attendance → Daily Attendance, the SAME screen and the
// same server in Robo ERP and Chromia ERP: a Clear inside the Edit of a saved
// shift, the Plant In-Charge's (and every login above). Clear empties the row
// and Save takes that shift off the date; the operator's later shifts close up
// behind it, so the one shift left is shift 1, drawn with no "Shift" label.
// The Action column and its Edit are as they were.

const src = (p: string) => readFileSync(join(fileURLToPath(new URL("..", import.meta.url)), p), "utf8").replace(/\r\n/g, "\n");
const slice = (s: string, from: string, to: string) => {
  const at = s.indexOf(from);
  assert.ok(at >= 0, `anchor not found: ${from}`);
  return s.slice(at, s.indexOf(to, at));
};

test("a shift saved back with no Line, no In and no Out is a cleared shift; anything on it is not", () => {
  assert.equal(clearsShift({ lines: "", inTime: "", outTime: "" }), true);
  assert.equal(clearsShift({ lines: "", inTime: null, outTime: undefined }), true);
  assert.equal(clearsShift({ lines: " ", inTime: "  ", outTime: "" }), true);
  assert.equal(clearsShift({ lines: "ROBO", inTime: "", outTime: "" }), false);
  assert.equal(clearsShift({ lines: "", inTime: "06:00", outTime: "" }), false);
  assert.equal(clearsShift({ lines: "", inTime: "", outTime: "19:20" }), false);
  // The tablet never sends one for a saved row; were one sent, emptying what is
  // written is an amendment, the same refusal as any other change to a saved row.
  assert.equal(amendsSavedRow({ lines: "ROBO", inTime: "06:00", outTime: "08:30" }, { lines: "", inTime: "", outTime: "" }), true);
});

test("the shifts after a cleared one close up: the one left is shift 1, and no number is held twice on the way", () => {
  // Saravanan .L on 7 Dec: Shift 1 06:00–08:30 cleared, Shift 2 08:30–19:20 left.
  assert.deepEqual(closeUpShifts([2]), [{ from: 2, to: 1 }]);
  assert.deepEqual(closeUpShifts([]), [], "the only shift cleared: nothing to move");
  assert.deepEqual(closeUpShifts([1]), [], "the last shift cleared: shift 1 stays shift 1");
  assert.deepEqual(closeUpShifts([3, 2]), [{ from: 2, to: 1 }, { from: 3, to: 2 }], "lowest first, each onto a free number");
  assert.deepEqual(closeUpShifts([1, 3]), [{ from: 3, to: 2 }], "a middle shift cleared");
  for (const left of [[2], [2, 3], [1, 3], [3, 4, 5]]) {
    const moves = closeUpShifts(left);
    const held = new Set(left);
    for (const m of moves) {
      assert.ok(!held.has(m.to), `${m.from} → ${m.to} lands on a free number`);
      held.delete(m.from);
      held.add(m.to);
    }
    assert.deepEqual([...held].sort(), left.map((_, i) => i + 1), "1..n afterwards");
  }
});

test("who: the Plant In-Charge's tier and everyone above it; never an operator login", () => {
  assert.equal(PLANT_RIGHTS.INCHARGE.amendSaved, true);
  assert.equal(PLANT_RIGHTS.OPERATOR.amendSaved, false);
  assert.equal(plantRightsOfUser({ role: "PLANT_INCHARGE" }).amendSaved, true);
  assert.equal(plantRightsOfUser({ role: "ADMIN" }).amendSaved, true);
  assert.equal(plantRightsOfUser({ role: "ROBO" }).amendSaved, false);
  assert.equal(plantRightsOfUser({ role: "CHROMIA" }).amendSaved, false);
  assert.equal(plantRightsOfUser(null).amendSaved, false, "no session is the narrowest tier");
});

test("a screen opened before a shift changed or went is told so, never written over", () => {
  const stored = { lines: "ROBO,CHROMIA", inTime: "08:30", outTime: "19:20" };
  assert.equal(shiftChangedSince(stored, { lines: "CHROMIA,ROBO", inTime: "08:30", outTime: "19:20" }), false, "the same set of lines");
  assert.equal(shiftChangedSince({ lines: "", inTime: null, outTime: null }, { lines: "", inTime: "", outTime: "" }), false, "empty and missing alike");
  // Screen B still shows Shift 1 06:00–08:30; A cleared it, and shift 1 is now the 08:30–19:20 shift.
  assert.equal(shiftChangedSince(stored, { lines: "ROBO,CHROMIA", inTime: "06:00", outTime: "08:30" }), true);
  assert.equal(shiftChangedSince(stored, { lines: "ROBO,CHROMIA", inTime: "08:30", outTime: "" }), true, "marked out since");
  assert.equal(shiftChangedSince(null, { lines: "ROBO", inTime: "06:00", outTime: "" }), true, "gone");
});

test("the server: a saved shift saved empty is cleared, the operator refused, before any other rule", () => {
  const s = src("src/lib/attendance/server.ts");
  const put = slice(s, `if (method === "PUT") {`, "/* leave */");
  assert.match(put, /const opened = b\.was && typeof b\.was === "object" \? \(b\.was as OpenedShift\) : null;\n\s+if \(opened && shiftChangedSince\(existing, opened\)\) return bad\(existing \? SHIFT_CHANGED : SHIFT_GONE, 409\);/);
  assert.match(put, /if \(existing && clearsShift\(\{ lines, inTime: b\.inTime, outTime: b\.outTime \}\)\) \{\n\s+if \(!rights\.amendSaved\) return bad\(ALREADY_SAVED, 403\);\n\s+return clearShift\(date, operatorId, shiftNo, opened\);\n\s+\}/);
  // Read the row first, then what the screen opened, then clear, before the tablet's date rule and the clock rules.
  assert.ok(put.indexOf("const existing = await prisma.attendanceDay.findUnique(") < put.indexOf("shiftChangedSince(existing, opened)"));
  assert.ok(put.indexOf("shiftChangedSince(existing, opened)") < put.indexOf("clearsShift("));
  assert.ok(put.indexOf("clearsShift(") < put.indexOf("const closesLastNight ="));
  assert.equal((s.match(/clearShift\(date, operatorId, shiftNo, opened\)/g) ?? []).length, 1, "one way in");
});

test("the server: the row goes, the later shifts close up, and their Daily Activities follow, in one transaction", () => {
  const s = src("src/lib/attendance/server.ts");
  const fn = slice(s, "async function clearShift(", "\n}\n");
  assert.match(fn, /done = await prisma\.\$transaction\(async \(tx\) => \{/);
  assert.match(fn, /where: \{ date_operatorId_shiftNo: \{ date, operatorId, shiftNo \} \}/);
  assert.match(fn, /if \(opened && shiftChangedSince\(before, opened\)\) throw new ShiftsMoved\(\);/, "checked again inside the transaction");
  assert.match(fn, /const gone = await tx\.attendanceDay\.deleteMany\(\{ where: \{ id: before\.id \} \}\);\n\s+if \(gone\.count === 0\) return false;/);
  assert.match(fn, /const moves = closeUpShifts\(rest\.map\(\(r\) => r\.shiftNo\)\);/);
  assert.match(fn, /await tx\.attendanceDay\.updateMany\(\{ where: \{ id: row\.id, shiftNo: m\.from \}, data: \{ shiftNo: m\.to \} \}\);\n\s+if \(moved\.count === 0\) throw new ShiftsMoved\(\);/);
  // Daily Activities hang on the shift's number: the cleared shift's go, the later ones follow, the day's version moves on.
  assert.match(fn, /tx\.dailyActivityDay\.findFirst\(\{\n\s+where: \{ date, operatorId \},/);
  assert.match(fn, /tx\.dailyActivityEntry\.deleteMany\(\{ where: \{ dayId: record\.id, shiftNo \} \}\)/);
  assert.match(fn, /for \(const m of moves\) \{\n\s+touched \+= \(await tx\.dailyActivityEntry\.updateMany\(\{ where: \{ dayId: record\.id, shiftNo: m\.from \}, data: \{ shiftNo: m\.to \} \}\)\)\.count;/);
  assert.match(fn, /if \(touched > 0\) await tx\.dailyActivityDay\.update\(\{ where: \{ id: record\.id \}, data: \{ version: \{ increment: 1 \} \} \}\);/);
  assert.ok(fn.indexOf("tx.dailyActivityEntry.deleteMany(") < fn.indexOf("tx.dailyActivityEntry.updateMany("), "the cleared shift's activities go before the others move onto its number");
  assert.match(fn, /await trail\(tx, "AttendanceDay",[\s\S]*?\{ action: "attendance\.day\.clear", before: \{[^}]*\}, renumbered: moves, activities \}\);/);
  assert.match(fn, /if \(e instanceof ShiftsMoved\) return bad\(SHIFT_CHANGED, 409\);/);
  assert.match(fn, /if \(!done\) return bad\(SHIFT_GONE, 409\);/);
  // Nothing else is touched: the operator, leave, the day's remarks.
  assert.doesNotMatch(fn, /attendanceOperator\.|attendanceLeave\.|remarks:/);
  assert.match(fn, /saved: false,\n\s+cleared: true,/);
});

test("the screen: Clear only inside the open Edit of a saved shift, for the Plant In-Charge; the Action column as it was", () => {
  const s = src("src/components/attendance/AttendanceClient.tsx");
  const cell = slice(s, "<td className={actionTd}>\n                      {isEditing ? (", "\n                  {failed && (");
  const editing = slice(cell, "{isEditing ? (", ") : r.blocked && !r.saved ? (");
  assert.match(editing, /onClick=\{props\.cancel\} disabled=\{saving\}>Cancel<\/button>\n[\s\S]*?\{rights\.amendSaved && r\.saved && \(\n\s+<button type="button" className=\{removeBtn\} onClick=\{\(\) => props\.setDraft\(\(\) => NO_DRAFT\)\} disabled=\{saving\}>Clear<\/button>\n\s+\)\}\n\s+<button type="button" className=\{editBtn\} onClick=\{\(\) => props\.saveRow\(key\)\}/);
  // Not in the Action column itself: the closed row keeps its Edit, Enter and + Another shift.
  const closed = cell.slice(cell.indexOf(") : r.blocked && !r.saved ? ("));
  assert.doesNotMatch(closed, />Clear</);
  assert.match(closed, /\{r\.saved && <PencilIcon \/>\}\n\s+\{r\.saved \? "Edit" : "Enter"\}/);
  assert.match(closed, /\) : rights\.amendSaved \|\| !r\.saved \? \(/);
  // Clear empties everything the row holds: the Lines, the In, the Out and its date.
  assert.match(s, /const NO_DRAFT: Draft = \{ lines: \[\], inTime: "", outTime: "", outDate: "" \};/);
  // And the Save is the ordinary one: the same request to the same endpoint.
  assert.equal((s.match(/>Clear<\/button>/g) ?? []).length, 2, "this, and the tablet's own Clear of its stamped Out-Time");
});

test("one shift left is drawn as a single-shift day: no Shift label", () => {
  const s = src("src/components/attendance/AttendanceClient.tsx");
  assert.match(s, /const manyShifts = \(operatorId: string\) => rows\.some\(\(o\) => o\.operatorId === operatorId && o\.shiftNo > 1\);/);
  assert.match(s, /\{\(r\.shiftNo > 1 \|\| manyShifts\(r\.operatorId\)\) && \(\n\s+<span className="block text-xs font-normal text-slate-500">Shift \{r\.shiftNo\}<\/span>/);
  // After the save the register is read again, so the shifts it shows are the server's;
  // after a clear, before the row closes, and the cleared reply is never merged into a row.
  const save = slice(s, "const saveRow = oneAtATime(", "  /* ANOTHER SHIFT THE SAME DAY");
  assert.match(save, /\.\.\.\(r\.saved \? \{ was: \{ lines: r\.lines, inTime: r\.inTime, outTime: r\.outTime \} \} : \{\}\)/);
  assert.match(save, /\} else if \(cleared\) \{\n\s+await loadDay\(date, true\);\n\s+\} else \{\n\s+setRows\(/);
  assert.match(save, /setEditing\(null\);\n\s+if \(!cleared\) void loadDay\(date, true\);/);
});
