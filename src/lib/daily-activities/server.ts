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
 *   GET day   today's page: the Attendance roster in its own order, each
 *             operator with their shifts and the activities entered on them.
 *   PUT day   one operator's activities and remarks for one date.
 *
 * ATTENDANCE IS READ, NEVER WRITTEN. The ERP, In-Time and Out-Time come from
 * attendance_day every time the page is drawn, and nothing sent here can
 * change them: a save that names them is not refused, they are simply not
 * read. The activities are checked against the same rows (readTimeline).
 *
 * Writes run inside unlessViewing() and leave a trail in the same transaction,
 * as Attendance's do: the two tablets are shared logins, so what a row said
 * before has to be answerable from the record.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logActionTx } from "@/lib/actionLog";
import { unlessViewing, viewAsBlocked } from "@/lib/viewAsServer";
import { toPlantDateInput } from "@/lib/chromia/plant-time";
import { isFullDayLeave, outDate, shiftDate } from "@/lib/attendance/attendance";
import {
  ACTIVITIES_MAX, CHANGED_ELSEWHERE, NOTHING_TO_SAVE, NO_IN_TIME, REMARKS_MAX, TODAY_ONLY,
  erpLabel, problemSentence, readTimeline, shiftsOnPage, toStore, type ActivityItem,
} from "./activities.ts";

/** Today on the plant's clock: the host runs in UTC. */
const todayPlant = () => toPlantDateInput(new Date());

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const bad = (message: string, status = 400) => json({ error: message }, status);

const text = (v: unknown) => String(v ?? "").trim();
const isDate = (v: unknown): v is string => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ""));
const dmy = (date: string) => date.split("-").reverse().join("/");

/* ── The page ──────────────────────────────────────────────────────── */

const SHIFT = { date: true, operatorId: true, shiftNo: true, lines: true, inTime: true, outTime: true, outDate: true } as const;
const ENTRY = { shiftNo: true, position: true, description: true, fromTime: true, toTime: true } as const;

/**
 * The attendance rows that may be on today's page (shiftsOnPage picks): the
 * last two dates, and any longer shift that ended today — Attendance allows a
 * shift of a day and more.
 */
function attendanceFor(today: string, operatorId?: string) {
  return prisma.attendanceDay.findMany({
    where: {
      ...(operatorId ? { operatorId } : {}),
      OR: [
        { date: { in: [today, shiftDate(today, -1)] } },
        { date: { gte: shiftDate(today, -14), lt: today }, outDate: today },
      ],
    },
    select: SHIFT,
  });
}

async function page(today: string) {
  const [operators, attendance, leaves] = await Promise.all([
    /* The roster's own order, the owner's list: never re-sorted
       (listOperators in lib/attendance/server.ts). */
    prisma.attendanceOperator.findMany({
      select: { id: true, name: true, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    attendanceFor(today),
    prisma.attendanceLeave.findMany({ where: { date: today }, select: { operatorId: true, fromTime: true, toTime: true } }),
  ]);
  const shiftsOf = new Map<string, typeof attendance>();
  for (const s of attendance) shiftsOf.set(s.operatorId, [...(shiftsOf.get(s.operatorId) ?? []), s]);
  for (const [id, rows] of shiftsOf) shiftsOf.set(id, shiftsOnPage(rows, today));

  const dates = [...new Set([today, ...[...shiftsOf.values()].flat().map((s) => s.date)])];
  const records = await prisma.dailyActivityDay.findMany({
    where: { date: { in: dates } },
    include: { entries: { select: ENTRY, orderBy: [{ shiftNo: "asc" }, { position: "asc" }] } },
  });
  const recordOf = new Map(records.map((r) => [`${r.operatorId} ${r.date}`, r]));
  const away = new Set(leaves.filter(isFullDayLeave).map((l) => l.operatorId));

  const rows = operators
    /* An operator taken off the roster still shows while a shift of theirs is
       on the page, as in Attendance. */
    .filter((o) => o.isActive || (shiftsOf.get(o.id) ?? []).length > 0)
    .map((o) => {
      const shifts = shiftsOf.get(o.id) ?? [];
      /* One record per date: last night's, when its shift ran into today, and
         today's — which every operator has a place for, entered or not. */
      const on = [...new Set([...shifts.map((s) => s.date), today])].sort();
      return {
        operatorId: o.id,
        operatorName: o.name,
        isActive: o.isActive,
        days: on.map((date) => {
          const record = recordOf.get(`${o.id} ${date}`);
          return {
            date,
            /** Counts the saves: sent back with the next one, so a screen
             *  opened before somebody else's save cannot write over it. */
            version: record?.version ?? 0,
            remarks: record?.remarks ?? "",
            onLeaveAllDay: date === today && away.has(o.id),
            shifts: shifts.filter((s) => s.date === date).map((s) => {
              const frame = { date, inTime: s.inTime ?? "", outTime: s.outTime ?? "", outDate: outDate(date, s.inTime, s.outTime, s.outDate) };
              const activities = (record?.entries ?? [])
                .filter((e) => e.shiftNo === s.shiftNo)
                .map((e) => ({ description: e.description, fromTime: e.fromTime ?? "", toTime: e.toTime ?? "" }));
              return { ...frame, shiftNo: s.shiftNo, erp: erpLabel(s.lines), activities };
            }),
          };
        }),
      };
    });
  return { date: today, rows };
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

/** Raised inside the transaction, to roll it back: somebody saved first. */
class ChangedElsewhere extends Error {}

async function save(body: Record<string, unknown>): Promise<Response> {
  const { date } = body;
  if (!isDate(date)) return bad("Pick a date.");
  const operatorId = text(body.operatorId);
  if (!operatorId) return bad("Pick an operator.");
  const version = Number(body.version ?? 0);
  if (!Number.isInteger(version) || version < 0) return bad("Reload the page and try again.");
  const remarks = text(body.remarks);
  if (remarks.length > REMARKS_MAX) return bad(`Keep the remarks under ${REMARKS_MAX} characters.`);
  const shifts = readShifts(body.shifts);
  if (typeof shifts === "string") return bad(shifts);

  const today = todayPlant();
  const operator = await prisma.attendanceOperator.findUnique({ where: { id: operatorId }, select: { name: true } });
  if (!operator) return bad("That operator is not on the list any more. Reload the page.", 404);

  /* THE PAGE'S OWN SHIFTS, AND NO OTHERS: today's, and the one that ran into
     today. Read here, so a request made without the screen is held to it. */
  const onPage = shiftsOnPage(await attendanceFor(today, operatorId), today).filter((s) => s.date === date);
  if (date !== today && onPage.length === 0) return bad(TODAY_ONLY, 403);
  if (!onPage.some((s) => text(s.inTime))) return bad(NO_IN_TIME, 409);

  const entries: Prisma.DailyActivityEntryCreateManyDayInput[] = [];
  for (const { shiftNo, activities } of shifts) {
    const frame = onPage.find((s) => s.shiftNo === shiftNo);
    if (!frame) return bad("That shift is not in Attendance. Reload the page.", 409);
    if (activities.length === 0) continue;
    if (!text(frame.inTime)) return bad(NO_IN_TIME, 409);
    const { problem } = readTimeline(frame, activities);
    if (problem) return bad(problemSentence(problem));
    toStore(frame, activities).forEach((a, i) => entries.push({ ...a, shiftNo, position: i + 1 }));
  }
  if (version === 0 && entries.length === 0 && !remarks) return bad(NOTHING_TO_SAVE);

  try {
    await prisma.$transaction(async (tx) => {
      const where = { date_operatorId: { date, operatorId } };
      const read = () => tx.dailyActivityDay.findUnique({ where, include: { entries: { select: ENTRY, orderBy: [{ shiftNo: "asc" }, { position: "asc" }] } } });
      const before = await read();
      if ((before?.version ?? 0) !== version) throw new ChangedElsewhere();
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
        summary: `Daily Activities: ${operator.name}, ${dmy(date)} — ${n} ${n === 1 ? "activity" : "activities"}${remarks ? ", with remarks" : ""}`,
        payload: { action: before ? "dailyActivities.day.edit" : "dailyActivities.day.add", before, after },
      });
    });
  } catch (e) {
    // P2002: another screen made this operator's record for the date first.
    if (e instanceof ChangedElsewhere || (e as { code?: string }).code === "P2002") return bad(CHANGED_ELSEWHERE, 409);
    throw e;
  }
  return json(await page(todayPlant()));
}

/* ── The door ──────────────────────────────────────────────────────── */

/**
 * The shared handler. The module's own gate has already run: anyone who may
 * open the module may keep this page, for today. (What an In-Charge may do
 * beyond the operator is a later request, and nothing here grants it.)
 */
export async function dailyActivitiesApi(req: Request, segments: string[]): Promise<Response> {
  if (segments.length !== 1 || segments[0] !== "day") return bad("Not found.", 404);
  if (req.method === "GET") return json(await page(todayPlant()));
  if (req.method !== "PUT") return bad("Not allowed.", 405);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const done = await unlessViewing(async () => ({ res: await save(body ?? {}) }));
  return done ? done.res : bad((await viewAsBlocked()) ?? "You are viewing as another login, so nothing was saved.", 403);
}
