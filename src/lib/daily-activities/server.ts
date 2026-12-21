/**
 * The Daily Activities API — ONE implementation, mounted twice (19 Dec 2026).
 *
 * Built the way Attendance is (lib/attendance/server.ts says why at length):
 * one set of tables and one set of handlers, reached through each module's own
 * door — /api/robo/daily-activities/… behind roboGate and
 * /api/chromia/daily-activities/… behind chromiaGate. What is entered through
 * one door is the row the other reads, so there is nothing to keep in step.
 * This file is the SAME in both repositories.
 *
 *   GET day      today's page: the Attendance roster in its own order, each
 *                operator with the shifts whose In-Time is today and the
 *                activities entered on them; and, apart, last night's shifts
 *                that ran into today (`nights`).
 *                ?date= another date's page, for the Plant In-Charge only.
 *   PUT day      one operator's activities and remarks for one date.
 *   GET records  Downloads: the records an In-Charge filtered, as a table.
 *   GET export   the same records as a spreadsheet.
 *
 * WHO MAY DO WHAT is decided here, from the session, as Attendance decides it
 * (plantRightsOfUser): the line tablet has today's page and nothing else; the
 * Plant In-Charge and above (rights.anyDate) any date up to today, and
 * Downloads (rights.downloads). The screen hides what a login may not do, and
 * this refuses it whatever the screen sent.
 *
 * ATTENDANCE IS READ, NEVER WRITTEN. The Line, In-Time and Out-Time come from
 * attendance_day every time the page is drawn, and nothing sent here can
 * change them: a save that names them is not refused, they are simply not
 * read. The activities are checked against the same rows (readTimeline).
 *
 * Writes run inside unlessViewing() and leave a trail in the same transaction,
 * as Attendance's do: the two tablets are shared logins, so what a row said
 * before has to be answerable from the record.
 */
import * as XLSX from "xlsx-js-style";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logActionTx } from "@/lib/actionLog";
import { currentUser } from "@/lib/rbac";
import { NOT_YOURS, ONLY_TODAY, plantRightsOfUser, type PlantRights } from "@/lib/plantAccess";
import { styleRoboSheet } from "@/lib/robo/exportStyle";
import { unlessViewing, viewAsBlocked } from "@/lib/viewAsServer";
import { toPlantDateInput } from "@/lib/chromia/plant-time";
import { isFullDayLeave, outDate, shiftDate } from "@/lib/attendance/attendance";
import {
  ACTIVITIES_MAX, CHANGED_ELSEWHERE, NOTHING_TO_SAVE, NO_IN_TIME, REMARKS_MAX, TODAY_ONLY,
  afterMidnightProblem, lineNames, nightShiftsInto, problemSentence, readTimeline, shiftsOnPage, toStore, type ActivityItem,
} from "./activities.ts";
import {
  ACTIVITY_COLUMNS, ACTIVITY_WIDTHS, activityBounds, activityFileName, describeActivityFilter, readActivityFilter,
  recordLines, sheetRows, type ActivityFilter, type RecordLines,
} from "./downloads.ts";

/** Today on the plant's clock: the host runs in UTC. */
const todayPlant = () => toPlantDateInput(new Date());

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const bad = (message: string, status = 400) => json({ error: message }, status);

const text = (v: unknown) => String(v ?? "").trim();
const isDate = (v: unknown): v is string => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ""));
const dmy = (date: string) => date.split("-").reverse().join("/");
/** A date the page cannot have: activities are entered for what was done. */
export const NOT_YET = "That date is still to come. Pick today or an earlier date.";

/* ── The page ──────────────────────────────────────────────────────── */

const SHIFT = { date: true, operatorId: true, shiftNo: true, lines: true, inTime: true, outTime: true, outDate: true } as const;
const ENTRY = { shiftNo: true, position: true, description: true, fromTime: true, toTime: true } as const;

/** The attendance rows a date's page reads: the date's own (shiftsOnPage),
 *  and the day before's, for the shifts that ran into it (nightShiftsInto). */
function attendanceFor(date: string, operatorId?: string) {
  return prisma.attendanceDay.findMany({
    where: { ...(operatorId ? { operatorId } : {}), date: { in: [shiftDate(date, -1), date] } },
    select: SHIFT,
  });
}

type Shift = Awaited<ReturnType<typeof attendanceFor>>[number];
type StoredDay = { version: number; remarks: string; entries: { shiftNo: number; description: string; fromTime: string | null; toTime: string | null }[] };

/** One operator's record for one date, with the shifts shown for it. `today`:
 *  the page's date, which a shift still running is read up to. */
function dayOf(date: string, today: string, shifts: readonly Shift[], record: StoredDay | undefined, onLeaveAllDay: boolean) {
  return {
    date,
    /** Counts the saves: sent back with the next one, so a screen
     *  opened before somebody else's save cannot write over it. */
    version: record?.version ?? 0,
    remarks: record?.remarks ?? "",
    onLeaveAllDay,
    shifts: shifts.map((s) => {
      const frame = { date, today, inTime: s.inTime ?? "", outTime: s.outTime ?? "", outDate: outDate(date, s.inTime, s.outTime, s.outDate) };
      const activities = (record?.entries ?? [])
        .filter((e) => e.shiftNo === s.shiftNo)
        .map((e) => ({ description: e.description, fromTime: e.fromTime ?? "", toTime: e.toTime ?? "" }));
      return { ...frame, shiftNo: s.shiftNo, line: lineNames(s.lines), activities };
    }),
  };
}

/** The page for `today` — the plant's today, or the earlier date an In-Charge
 *  picked — as the tablet saw it that day. */
async function page(today: string) {
  const yesterday = shiftDate(today, -1);
  const [operators, attendance, leaves, records] = await Promise.all([
    /* The roster's own order, the owner's list: never re-sorted
       (listOperators in lib/attendance/server.ts). */
    prisma.attendanceOperator.findMany({
      select: { id: true, name: true, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    attendanceFor(today),
    prisma.attendanceLeave.findMany({ where: { date: today }, select: { operatorId: true, fromTime: true, toTime: true } }),
    prisma.dailyActivityDay.findMany({
      where: { date: { in: [yesterday, today] } },
      include: { entries: { select: ENTRY, orderBy: [{ shiftNo: "asc" }, { position: "asc" }] } },
    }),
  ]);
  const attendanceOf = new Map<string, Shift[]>();
  for (const s of attendance) attendanceOf.set(s.operatorId, [...(attendanceOf.get(s.operatorId) ?? []), s]);
  const recordOf = new Map(records.map((r) => [`${r.operatorId} ${r.date}`, r]));
  const away = new Set(leaves.filter(isFullDayLeave).map((l) => l.operatorId));
  const onRecord = (r?: StoredDay) => Boolean(r && (r.remarks !== "" || r.entries.length > 0));

  /* EVERY OPERATOR ON THE ROSTER (owner, 21 Dec 2026), in its own order, with
     the shifts whose In-Time is on the date: one not marked in yet, or on leave
     all day, says so. One taken off the roster still shows while a shift, a
     leave or a record of theirs is on the date, as in Attendance: the S.No. of
     everybody after them is the same on both. */
  const rows = operators
    .filter((o) => o.isActive || shiftsOnPage(attendanceOf.get(o.id) ?? [], today).length > 0
      || leaves.some((l) => l.operatorId === o.id) || onRecord(recordOf.get(`${o.id} ${today}`)))
    .map((o) => ({
      operatorId: o.id,
      operatorName: o.name,
      isActive: o.isActive,
      days: [dayOf(today, today, shiftsOnPage(attendanceOf.get(o.id) ?? [], today), recordOf.get(`${o.id} ${today}`), away.has(o.id))],
    }));
  /* LAST NIGHT'S SHIFTS, apart (owner, 21 Dec 2026): begun the day before and
     run past midnight. Each stays on its own date's record; listed here, the
     line tablet can enter the hours after midnight (afterMidnightProblem). */
  const nights = operators.flatMap((o) => {
    const shifts = nightShiftsInto(attendanceOf.get(o.id) ?? [], today);
    return shifts.length === 0 ? [] : [{
      operatorId: o.id,
      operatorName: o.name,
      isActive: o.isActive,
      days: [dayOf(yesterday, today, shifts, recordOf.get(`${o.id} ${yesterday}`), false)],
    }];
  });
  return { date: today, today: todayPlant(), rows, nights };
}

/* ── Saving ────────────────────────────────────────────────────────── */

/** What was sent for one shift, or a sentence saying why it cannot be read. */
function readShifts(sent: unknown): { shiftNo: number; activities: ActivityItem[] }[] | string {
  if (!Array.isArray(sent) || sent.length > 9) return "Nothing was sent to save.";
  const shifts: { shiftNo: number; activities: ActivityItem[] }[] = [];
  for (const s of sent as { shiftNo?: unknown; activities?: unknown }[]) {
    const shiftNo = Number(s?.shiftNo);
    if (!Number.isInteger(shiftNo) || shiftNo < 1 || shiftNo > 9 || shifts.some((x) => x.shiftNo === shiftNo)) return "Pick a shift.";
    if (!Array.isArray(s.activities)) return "Nothing was sent to save.";
    if (s.activities.length > ACTIVITIES_MAX) return `A shift can have up to ${ACTIVITIES_MAX} activities.`;
    shifts.push({
      shiftNo,
      activities: (s.activities as Record<string, unknown>[]).map((a) => ({
        description: text(a?.description), fromTime: text(a?.fromTime), toTime: text(a?.toTime),
      })),
    });
  }
  return shifts;
}

type Entry = Pick<Prisma.DailyActivityEntryCreateManyDayInput, "shiftNo" | "position" | "description" | "fromTime" | "toTime">;
const sameEntries = (a: readonly Entry[], b: readonly Entry[]) => {
  const plain = (list: readonly Entry[]) => JSON.stringify(list.map((e) => [e.shiftNo, e.position, e.description, e.fromTime, e.toTime]).sort());
  return plain(a) === plain(b);
};

/** Raised inside the transaction, to roll it back: somebody saved first. */
class ChangedElsewhere extends Error {}

async function save(body: Record<string, unknown>, rights: PlantRights): Promise<Response> {
  const { date } = body;
  if (!isDate(date)) return bad("Pick a date.");
  const operatorId = text(body.operatorId);
  if (!operatorId) return bad("Pick an operator.");
  const version = Number(body.version ?? 0);
  if (!Number.isInteger(version) || version < 0) return bad("Reload the page and try again.");
  const remarks = text(body.remarks);
  if (remarks.length > REMARKS_MAX) return bad(`Keep the Output / Productivity under ${REMARKS_MAX} characters.`);
  const shifts = readShifts(body.shifts);
  if (typeof shifts === "string") return bad(shifts);

  const today = todayPlant();
  const operator = await prisma.attendanceOperator.findUnique({ where: { id: operatorId }, select: { name: true } });
  if (!operator) return bad("That operator is not on the list any more. Reload the page.", 404);

  /* THE TABLET: THE PAGE'S OWN SHIFTS, AND NO OTHERS — today's, those whose
     In-Time is today; and on yesterday's record, last night's shifts that ran
     into today, for the hours after midnight only. Read here, so a request
     made without the screen is held to it. The In-Charge may put right any
     date up to today: every shift of that date. */
  if (date > today) return bad(NOT_YET);
  const night = !rights.anyDate && date === shiftDate(today, -1);
  const onPage = rights.anyDate
    ? (await prisma.attendanceDay.findMany({ where: { operatorId, date }, select: SHIFT, orderBy: { shiftNo: "asc" } }))
    : date === today ? shiftsOnPage(await attendanceFor(today, operatorId), today)
      : night ? nightShiftsInto(await attendanceFor(today, operatorId), today) : [];
  if (!rights.anyDate && date !== today && onPage.length === 0) return bad(TODAY_ONLY, 403);
  /* What is on record, for the tablet's after-midnight rule — read as the
     screen read it. A record saved since is refused below (CHANGED_ELSEWHERE). */
  const record = night ? await prisma.dailyActivityDay.findUnique({
    where: { date_operatorId: { date, operatorId } },
    include: { entries: { select: ENTRY, orderBy: [{ shiftNo: "asc" }, { position: "asc" }] } },
  }) : null;
  const holdToMidnight = night && (record?.version ?? 0) === version;
  /* With the In-Time taken back in Attendance nothing more is entered, but what
     was entered on it can still be taken off. */
  const onlyTakesOff = version > 0 && shifts.every((s) => s.activities.length === 0);
  if (!onlyTakesOff && !onPage.some((s) => text(s.inTime))) return bad(NO_IN_TIME, 409);

  const entries: Prisma.DailyActivityEntryCreateManyDayInput[] = [];
  for (const { shiftNo, activities } of shifts) {
    const frame = onPage.find((s) => s.shiftNo === shiftNo);
    // On yesterday's record the tablet has last night's shifts and no others.
    if (!frame) return night ? bad(TODAY_ONLY, 403) : bad("That shift is not in Attendance. Reload the page.", 409);
    if (holdToMidnight) {
      const stored = (record?.entries ?? []).filter((e) => e.shiftNo === shiftNo)
        .map((e) => ({ description: e.description, fromTime: e.fromTime ?? "", toTime: e.toTime ?? "" }));
      const held = afterMidnightProblem({ ...frame, today }, stored, activities);
      if (held) return bad(problemSentence(held), 403);
    }
    if (activities.length === 0) continue;
    if (!text(frame.inTime)) return bad(NO_IN_TIME, 409);
    const { problem } = readTimeline({ ...frame, today }, activities);
    if (problem) return bad(problemSentence(problem));
    toStore(frame, activities).forEach((a, i) => entries.push({ ...a, shiftNo, position: i + 1 }));
  }
  if (version === 0 && entries.length === 0 && !remarks) return bad(NOTHING_TO_SAVE);

  try {
    await prisma.$transaction(async (tx) => {
      const where = { date_operatorId: { date, operatorId } };
      const read = () => tx.dailyActivityDay.findUnique({ where, include: { entries: { select: ENTRY, orderBy: [{ shiftNo: "asc" }, { position: "asc" }] } } });
      const before = await read();
      if ((before?.version ?? 0) !== version) {
        // Sent again because the answer to the first never arrived: it is on
        // record already, and nobody else changed anything.
        if (before?.version === version + 1 && before.remarks === remarks && sameEntries(before.entries, entries)) return;
        throw new ChangedElsewhere();
      }
      if (before) {
        // Only while it is still the version read above: two saves at once
        // cannot both pass.
        const claimed = await tx.dailyActivityDay.updateMany({ where: { id: before.id, version }, data: { remarks, version: { increment: 1 } } });
        if (claimed.count === 0) throw new ChangedElsewhere();
        await tx.dailyActivityEntry.deleteMany({ where: { dayId: before.id, shiftNo: { in: shifts.map((s) => s.shiftNo) } } });
      }
      const dayId = before?.id ?? (await tx.dailyActivityDay.create({ data: { date, operatorId, remarks }, select: { id: true } })).id;
      if (entries.length > 0) await tx.dailyActivityEntry.createMany({ data: entries.map((e) => ({ ...e, dayId })) });
      const after = await read();
      const n = after?.entries.length ?? 0;
      await logActionTx(tx, {
        kind: "edit",
        model: "DailyActivityDay",
        summary: `Daily Activities: ${operator.name}, ${dmy(date)} — ${n} ${n === 1 ? "activity" : "activities"}${remarks ? ", with Output / Productivity" : ""}`,
        payload: { action: before ? "dailyActivities.day.edit" : "dailyActivities.day.add", before, after },
      });
    });
  } catch (e) {
    // P2002: another screen made this operator's record for the date first.
    if (e instanceof ChangedElsewhere || (e as { code?: string }).code === "P2002") return bad(CHANGED_ELSEWHERE, 409);
    throw e;
  }
  // The page the save was made from: an In-Charge's earlier date, or today.
  const from = rights.anyDate && isDate(body.page) && body.page <= today ? body.page : todayPlant();
  return json(await page(from));
}

/* ── Downloads ─────────────────────────────────────────────────────── */

/** The records a filter selects, shaped once for the table and the sheet. */
async function filtered(f: ActivityFilter, today: string): Promise<RecordLines[]> {
  const { from, to } = activityBounds(f, today);
  const date = from === null && to === null ? undefined : { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  const records = await prisma.dailyActivityDay.findMany({
    where: { ...(f.operatorId ? { operatorId: f.operatorId } : {}), ...(date ? { date } : {}) },
    include: {
      operator: { select: { name: true } },
      entries: { select: ENTRY, orderBy: [{ shiftNo: "asc" }, { position: "asc" }] },
    },
    // Date first, then the roster's own order, as Attendance's Downloads reads.
    orderBy: [{ date: "asc" }, { operator: { sortOrder: "asc" } }, { operatorId: "asc" }],
  });
  if (records.length === 0) return [];
  const shifts = await prisma.attendanceDay.findMany({
    where: { operatorId: { in: [...new Set(records.map((r) => r.operatorId))] }, date: { in: [...new Set(records.map((r) => r.date))] } },
    select: SHIFT,
  });
  return records.flatMap((r) => {
    const lines = recordLines(
      { date: r.date, operatorName: r.operator.name, remarks: r.remarks, entries: r.entries },
      shifts.filter((s) => s.operatorId === r.operatorId && s.date === r.date),
      today,
    );
    return lines ? [lines] : [];
  });
}

async function nameOf(operatorId: string) {
  if (!operatorId) return "";
  return (await prisma.attendanceOperator.findUnique({ where: { id: operatorId }, select: { name: true } }))?.name ?? "";
}

async function records(p: URLSearchParams): Promise<Response> {
  const f = readActivityFilter(p);
  const today = todayPlant();
  const list = await filtered(f, today);
  return json({ columns: ACTIVITY_COLUMNS, records: list, description: describeActivityFilter(f, today, await nameOf(f.operatorId)) });
}

/** Body cells: ruled, at the top, and the two text columns wrapped. */
function styleBody(ws: XLSX.WorkSheet, rowCount: number) {
  const border = { style: "thin", color: { rgb: "BCCDD4" } };
  const centred = new Set(["In-Time", "Out-Time", "No.", "Time From", "Time To"]);
  const wrapped = new Set(["Activity", "Output / Productivity"]);
  ACTIVITY_COLUMNS.forEach((c, col) => {
    for (let row = 1; row <= rowCount; row += 1) {
      const cell = ws[XLSX.utils.encode_cell({ r: row, c: col })] as XLSX.CellObject | undefined;
      if (!cell) continue;
      cell.s = {
        border: { top: border, bottom: border, left: border, right: border },
        alignment: { vertical: "top", horizontal: centred.has(c) ? "center" : "left", wrapText: wrapped.has(c) },
      };
    }
  });
}

async function exported(p: URLSearchParams): Promise<Response> {
  const f = readActivityFilter(p);
  const today = todayPlant();
  const rows = sheetRows(await filtered(f, today));
  const ws = XLSX.utils.json_to_sheet(rows, { header: [...ACTIVITY_COLUMNS] });
  ws["!cols"] = ACTIVITY_WIDTHS.map((wch) => ({ wch }));
  styleRoboSheet(ws, { columnCount: ACTIVITY_COLUMNS.length });
  styleBody(ws, rows.length);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Daily Activities");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return new Response(buf, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${activityFileName(f, today, await nameOf(f.operatorId))}"`,
      "Cache-Control": "no-store",
    },
  });
}

/* ── The door ──────────────────────────────────────────────────────── */

/**
 * The shared handler. The module's own gate has already run: anyone who may
 * open the module may keep today's page. What an In-Charge may do beyond the
 * operator is read here from the session: earlier dates and Downloads. Keeping
 * the operator list is Attendance's: the page sends + Add Operator to that API,
 * and nothing here grants it.
 */
export async function dailyActivitiesApi(req: Request, segments: string[]): Promise<Response> {
  const [head] = segments;
  if (segments.length !== 1 || !["day", "records", "export"].includes(String(head))) return bad("Not found.", 404);
  const rights = plantRightsOfUser(await currentUser());
  const p = new URL(req.url).searchParams;
  if (head !== "day") {
    // 403, not 404: the endpoint is there and the answer is no, in the words
    // Attendance's Downloads uses.
    if (!rights.downloads) return bad(NOT_YOURS, 403);
    if (req.method !== "GET") return bad("Not allowed.", 405);
    return head === "records" ? records(p) : exported(p);
  }
  if (req.method === "GET") {
    const today = todayPlant();
    const date = isDate(p.get("date")) ? (p.get("date") as string) : today;
    if (date > today) return bad(NOT_YET);
    // The tablet reads today and no other day, as in Attendance.
    if (date !== today && !rights.anyDate) return bad(ONLY_TODAY, 403);
    return json(await page(date));
  }
  if (req.method !== "PUT") return bad("Not allowed.", 405);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const done = await unlessViewing(async () => ({ res: await save(body ?? {}, rights) }));
  return done ? done.res : bad((await viewAsBlocked()) ?? "You are viewing as another login, so nothing was saved.", 403);
}
