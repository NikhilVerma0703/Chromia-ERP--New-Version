/**
 * Daily Activities — the rules, as pure arithmetic and text (19 Dec 2026).
 *
 * Shared by Robo and Chromia exactly as Attendance is: one set of tables, one
 * API (./server.ts) and one screen, so what an operator enters in either ERP is
 * what the other shows. This file is the SAME in both repositories, and is
 * alias-free so `node --test` can reach it.
 *
 * ── THE TIMELINE HANGS ON ATTENDANCE ──────────────────────────────────────
 * An operator divides the shift into activities, in order. Attendance is the
 * frame and is never copied here:
 *
 *   • the FIRST activity's Time From is the shift's In-Time, always;
 *   • the LAST activity's Time To is the shift's Out-Time, unless the operator
 *     gives an earlier one. With no Out-Time yet it simply stays open;
 *   • the Time From of any other activity is the Time To before it, unless the
 *     operator gives a later one.
 *
 * So an automatic time is stored as "automatic" (null), not as the value it
 * had that day: when the In-Time or the Out-Time is corrected in Attendance,
 * the activity follows. A time the operator typed stays as typed, and is
 * reported when it no longer fits the corrected attendance (readTimeline).
 *
 * The tablet's clock is asked for nothing here. An activity never ends "now".
 *
 * Times are "HH:MM" on the 24-hour clock and dates yyyy-mm-dd, kept, shown and
 * typed as Attendance has them: there is no AM or PM (owner, 19 Dec 2026).
 */
import { clockMinutes } from "../attendance/clock.ts";
import { outDate, outDaysOf, overnightAwaitingOut, parseLines, shiftDate, type LineCode } from "../attendance/attendance.ts";

export const DESCRIPTION_MAX = 300;
export const REMARKS_MAX = 1000;
/** A day is a few meaningful activities, not a log: this only stops a runaway. */
export const ACTIVITIES_MAX = 20;

/* ── Sentences said by the screen and the API alike ────────────────── */

export const TODAY_ONLY = "Activities are entered for today only. This page now shows today.";
export const NO_IN_TIME = "Mark the In-Time in Attendance first.";
export const CHANGED_ELSEWHERE =
  "This operator's activities were changed on another screen while this one was open, so nothing was saved here.";
export const NOTHING_TO_SAVE = "Add an activity or a remark first.";

/* ── The Line column ───────────────────────────────────────────────── */

const LINE_NAMES: Record<LineCode, string> = { ROBO: "Robo", CHROMIA: "Chromia" };

/** "Robo", "Chromia" or "Robo + Chromia", from the Lines marked in Attendance;
 *  "-" when none is. */
export function lineNames(lines: string | null | undefined): string {
  return parseLines(lines).map((l) => LINE_NAMES[l]).join(" + ") || "-";
}

/* ── The clock, as it is shown and typed ───────────────────────────── */

const DAY = 24 * 60;
const two = (n: number) => String(n).padStart(2, "0");
const text = (v: string | null | undefined) => String(v ?? "").trim();
const isTime = (v: string | null | undefined) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text(v));

/** The digits of a time as they are typed: "1045" → "10:45", "245" → "2:45". */
export function maskClock(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 4);
  return d.length < 3 ? d : `${d.slice(0, -2)}:${d.slice(-2)}`;
}

/**
 * The time a typed entry means, "HH:MM" — or null when it is not a time of the
 * 24-hour clock. "1845" is 18:45, "945" is 09:45, and digits with no minutes
 * are an hour: "22" is 22:00, "0" is 00:00.
 */
export function readClock(typed: string): string | null {
  const d = typed.replace(/\D/g, "");
  if (!d || d.length > 4) return null;
  const time = d.length < 3 ? `${two(Number(d))}:00` : `${d.slice(0, -2).padStart(2, "0")}:${d.slice(-2)}`;
  return isTime(time) ? time : null;
}

/* ── The timeline ──────────────────────────────────────────────────── */

/** A shift as Attendance records it: the frame the activities sit in. */
export interface ShiftFrame {
  /** yyyy-mm-dd the shift is on — the date it started. */
  date: string;
  inTime?: string | null;
  outTime?: string | null;
  /** The date the Out-Time fell on, when Attendance recorded one. */
  outDate?: string | null;
  /** The date the page is on. Until the Out-Time is marked nothing can have
   *  happened after it, so a time earlier than the In-Time is not tomorrow's. */
  today?: string;
}

/** An activity as it is typed and stored. An empty time is the automatic one:
 *  the In-Time, the Time To before it, or the Out-Time. */
export interface ActivityItem {
  description: string;
  fromTime?: string | null;
  toTime?: string | null;
}

export type ActivityField = "description" | "from" | "to";

/** One activity with its times worked out. */
export interface TimelineEntry {
  description: string;
  /** "HH:MM", or "" while it cannot be said. */
  from: string;
  /** "" while the activity is still open — its Time To is the Out-Time, and
   *  there is none yet. */
  to: string;
  /** The dates they fall on: a night shift goes past midnight. */
  fromDate: string;
  toDate: string;
  /** Taken from Attendance or from the activity before, not typed. */
  fromAuto: boolean;
  toAuto: boolean;
  errors: Partial<Record<ActivityField, string>>;
}

export interface Timeline {
  entries: TimelineEntry[];
  /** The first thing wrong, and where; null when the list can be saved. */
  problem: { index: number; field: ActivityField; message: string } | null;
  /** The end of the shift that has no activity on it, once the Out-Time is
   *  recorded: a reminder, never a refusal. */
  uncovered: { from: string; to: string } | null;
}

/** The shift's In and Out in minutes from midnight of its own date. */
function bounds(shift: ShiftFrame): { start: number | null; end: number | null } {
  const start = clockMinutes(shift.inTime);
  const out = clockMinutes(shift.outTime);
  if (out === null) return { start, end: null };
  const on = outDate(shift.date, shift.inTime, shift.outTime, shift.outDate);
  return { start, end: (outDaysOf(shift.date, on) ?? 0) * DAY + out };
}

/**
 * The activities of one shift read against its Attendance: every time worked
 * out, and every rule checked. The screen shows it as the operator types and
 * the API refuses the save by it, so the two cannot disagree.
 *
 * A typed time is placed inside the shift — after midnight on a night shift it
 * is the next date's — and one with no place in it is outside the attendance.
 * Until the Out-Time is recorded the shift is read as the 24 hours from the
 * In-Time, as far as the page's own date.
 */
export function readTimeline(shift: ShiftFrame, items: readonly ActivityItem[]): Timeline {
  const { start, end } = bounds(shift);
  const clockOf = (m: number | null) => (m === null ? "" : `${two(Math.floor((m % DAY) / 60))}:${two(m % 60)}`);
  const dateOf = (m: number | null) => (m === null ? "" : shiftDate(shift.date, Math.floor(m / DAY)));
  const endOfToday = ((outDaysOf(shift.date, shift.today) ?? Infinity) + 1) * DAY - 1;
  const latest = end ?? Math.min((start ?? 0) + DAY - 1, endOfToday);

  /** Where a typed time falls in the shift: the first place that `fits`, or
   *  else the last there is (and it does not fit); null when it has none. */
  const place = (time: string, fits: (m: number) => boolean): { at: number; ok: boolean } | null => {
    const t = clockMinutes(time);
    if (t === null || start === null) return null;
    const places: number[] = [];
    for (let m = t; m <= latest; m += DAY) if (m >= start) places.push(m);
    const fit = places.find(fits);
    if (fit !== undefined) return { at: fit, ok: true };
    const last = places[places.length - 1];
    return last === undefined ? null : { at: last, ok: false };
  };
  const unplaced = (time: string) => {
    const t = clockMinutes(time);
    if (!isTime(time) || t === null) return "Enter a 24-hour time, 00:00 to 23:59, like 18:30.";
    if (end !== null) return `${text(time)} is outside the Attendance time (${clockOf(start)} to ${clockOf(end)}).`;
    const early = `${text(time)} is before the In-Time (${clockOf(start)}).`;
    if (t >= DAY / 2) return early;
    // "02:00" is either 14:00 as a 12-hour clock has it, or tonight's, not come yet.
    return t + DAY / 2 > (start ?? 0)
      ? `${early} For the afternoon or evening, type ${clockOf(t + DAY / 2)}.`
      : `${early} If you mean after midnight, enter it then.`;
  };

  const entries: TimelineEntry[] = [];
  /** The end of the activity before, and its start — the least that is known
   *  when its end is not given yet. */
  let prevEnd: number | null = start;
  let known: number | null = start;

  items.forEach((item, i) => {
    const last = i === items.length - 1;
    const errors: TimelineEntry["errors"] = {};
    const description = text(item.description);
    if (!description) errors.description = "Say what was done.";
    else if (description.length > DESCRIPTION_MAX) errors.description = `Keep it under ${DESCRIPTION_MAX} characters.`;

    // Time From
    const typedFrom = i === 0 ? "" : text(item.fromTime);
    let from: number | null = null;
    if (start === null) {
      errors.from = NO_IN_TIME;
    } else if (!typedFrom) {
      from = prevEnd;
    } else {
      const floor = prevEnd ?? known ?? start;
      const at = place(typedFrom, (m) => m >= floor);
      if (!at) errors.from = unplaced(typedFrom);
      else if (!at.ok) {
        errors.from = prevEnd === null ? `Give activity ${i} its Time To first.`
          : `Activity ${i} ends at ${clockOf(prevEnd)}. Start at that time or later.`;
      }
      else from = at.at;
    }
    if (from !== null && end !== null && from >= end) {
      errors.from = `No time is left: the Out-Time is ${clockOf(end)}.`;
      from = null;
    }

    // Time To
    const typedTo = text(item.toTime);
    const floor = from ?? known ?? start;
    let to: number | null = null;
    if (typedTo) {
      const at = floor === null ? null : place(typedTo, (m) => m > floor);
      if (start === null) { /* said once, at Time From */ }
      else if (!at) errors.to = unplaced(typedTo);
      else if (!at.ok) errors.to = `Time To must be after ${clockOf(floor)}.`;
      else to = at.at;
    } else if (last) {
      to = end;
    } else {
      errors.to = "Enter when this activity ended.";
    }

    entries.push({
      description,
      from: from === null ? (errors.from && typedFrom ? typedFrom : "") : clockOf(from),
      to: to === null ? typedTo : clockOf(to),
      fromDate: dateOf(from),
      toDate: dateOf(to),
      fromAuto: !typedFrom,
      toAuto: !typedTo,
      errors,
    });
    prevEnd = to;
    known = to ?? from ?? known;
  });

  let problem: Timeline["problem"] = null;
  for (const [index, e] of entries.entries()) {
    const field = (["description", "from", "to"] as const).find((f) => e.errors[f]);
    if (field) { problem = { index, field, message: e.errors[field] as string }; break; }
  }
  if (!problem && items.length > ACTIVITIES_MAX) {
    problem = { index: ACTIVITIES_MAX, field: "description", message: `A shift can have up to ${ACTIVITIES_MAX} activities.` };
  }
  const uncovered = !problem && entries.length > 0 && prevEnd !== null && end !== null && prevEnd < end
    ? { from: clockOf(prevEnd), to: clockOf(end) } : null;
  return { entries, problem, uncovered };
}

/** A problem as one sentence: "Activity 2: …". */
export const problemSentence = (p: { index: number; message: string }) => `Activity ${p.index + 1}: ${p.message}`;

/**
 * The list with one activity's Time To changed. The next activity starts from
 * it: one whose Time From was automatic follows by itself, and one that was
 * typed goes back to following when it would now start before this one ends, or
 * only fit on a later date. What was typed is kept as `typedFrom` and comes
 * back when it fits again: a slip in a Time To, put right, costs no break.
 */
export function withTimeTo<T extends ActivityItem & { typedFrom?: string }>(shift: ShiftFrame, items: readonly T[], index: number, toTime: string): T[] {
  const next = items.map((item, i) => (i === index ? { ...item, toTime } : item));
  const after = next[index + 1];
  const typed = text(after?.fromTime) || text(after?.typedFrom);
  if (!after || !typed || !isTime(toTime)) return next;
  const startOf = (list: readonly T[]) => readTimeline(shift, list).entries[index + 1];
  next[index + 1] = { ...after, fromTime: typed, typedFrom: "" };
  const before = startOf(items);
  const now = startOf(next);
  if (now?.errors.from || (before?.fromDate && now && now.fromDate > before.fromDate)) {
    next[index + 1] = { ...after, fromTime: "", typedFrom: typed };
  }
  return next;
}

/**
 * The activities as they are stored, once readTimeline has passed them. Only
 * what the operator gave is kept as a time: the first Time From is the
 * In-Time, and a last Time To equal to the Out-Time is the Out-Time, so both
 * stay automatic (null) and follow a correction made in Attendance.
 */
export function toStore(shift: ShiftFrame, items: readonly ActivityItem[]): { description: string; fromTime: string | null; toTime: string | null }[] {
  const { entries } = readTimeline(shift, items);
  const out = text(shift.outTime);
  const outOn = outDate(shift.date, shift.inTime, shift.outTime, shift.outDate);
  return entries.map((e, i) => {
    const ends = i === entries.length - 1 && (e.toAuto || (e.to === out && e.toDate === outOn));
    return { description: e.description, fromTime: i === 0 ? null : e.from, toTime: ends ? null : e.to };
  });
}

/** Stored activities opened for editing: a Time From that is simply the Time
 *  To before it goes back to following it. */
export function toEdit(items: readonly ActivityItem[]): { description: string; fromTime: string; toTime: string }[] {
  return items.map((item, i) => {
    const from = text(item.fromTime);
    return {
      description: item.description,
      fromTime: i === 0 || from === text(items[i - 1]?.toTime) ? "" : from,
      toTime: text(item.toTime),
    };
  });
}

/* ── Which shifts are on today's page ──────────────────────────────── */

/** A shift that ended at this time or later is still on the page the next
 *  day, as one that ran past midnight is: there was no time left to enter it
 *  in (owner, 19 Dec 2026: "Yes, next morning too"). */
export const LATE_EVENING = "20:00";

/** An attendance row as the page reads it. */
export interface AttendanceShift extends ShiftFrame { shiftNo: number; lines?: string | null }

/**
 * One operator's shifts on the page for `today`: today's, and before them the
 * shift that ran into today — last night's, marked out this morning or still
 * awaiting its Out-Time — and one that ended late yesterday evening
 * (LATE_EVENING). Its record is the date it started on, as in Attendance, and
 * this is where its activities are entered: the morning after, "today" is
 * already the next date.
 */
export function shiftsOnPage<S extends AttendanceShift>(rows: readonly S[], today: string): S[] {
  const ordered = [...rows].sort((a, b) => (a.date === b.date ? a.shiftNo - b.shiftNo : a.date < b.date ? -1 : 1));
  const own = ordered.filter((r) => r.date === today);
  const yesterday = shiftDate(today, -1);
  const lastOfYesterday = ordered.filter((r) => r.date === yesterday).pop();
  const endedLate = (r: S) => r.date === yesterday && (clockMinutes(r.outTime) ?? -1) >= (clockMinutes(LATE_EVENING) ?? 0);
  const ranIn = ordered.filter((r) => r.date < today && text(r.inTime) !== "" && (
    text(r.outTime) !== ""
      ? [today, endedLate(r) ? yesterday : null].includes(outDate(r.date, r.inTime, r.outTime, r.outDate))
      : own.length === 0 && r === lastOfYesterday && overnightAwaitingOut(r, { isToday: false, now: "00:00" })
  ));
  return [...ranIn, ...own];
}
