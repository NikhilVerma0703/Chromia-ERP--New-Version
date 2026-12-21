/**
 * Daily Activities → Downloads (21 Dec 2026): which records an In-Charge reads
 * on screen and then takes as a spreadsheet. The SAME functions decide both,
 * so the sheet is the table that was just on screen, as in Attendance's
 * Downloads (lib/attendance/filters.ts, whose day arithmetic this reuses).
 *
 * Pure and alias-free so `node --test` can reach it. Every date is a
 * yyyy-mm-dd on the plant's calendar; `today` is handed in by the server,
 * which reads it on the plant's clock (IST), so no host timezone moves a day.
 */
import { dateFromDayNum, dayNum } from "../attendance/filters.ts";
import { outDate } from "../attendance/attendance.ts";
import { lineNames, readTimeline } from "./activities.ts";

/** The Period choices, in the order the owner listed them. */
export const ACTIVITY_PERIODS = ["TODAY", "YESTERDAY", "DATE", "LAST_WEEK", "LAST_MONTH", "RANGE", "ALL"] as const;
export type ActivityPeriod = (typeof ACTIVITY_PERIODS)[number];

export const ACTIVITY_PERIOD_LABELS: Record<ActivityPeriod, string> = {
  TODAY: "Today",
  YESTERDAY: "Yesterday",
  DATE: "Any Single Date",
  LAST_WEEK: "Last Week",
  LAST_MONTH: "Last Month",
  RANGE: "Custom Date Range",
  ALL: "All Records",
};

/** Last Week and Last Month count back from today, today included, as
 *  Attendance's Last week does: the last 7 and the last 30 days. */
export const LAST_WEEK_DAYS = 7;
export const LAST_MONTH_DAYS = 30;

export interface ActivityFilter {
  /** One operator's id, or "" for every operator. */
  operatorId: string;
  period: ActivityPeriod;
  /** Period DATE. */
  date?: string;
  /** Period RANGE. Either end may be left empty, which leaves it open. */
  from?: string;
  to?: string;
}

const isDay = (d: string | undefined) => dayNum(d) !== null;

/** The filter a query string asks for. Anything unreadable is Today. */
export function readActivityFilter(p: URLSearchParams): ActivityFilter {
  const period = (ACTIVITY_PERIODS as readonly string[]).includes(String(p.get("period"))) ? (p.get("period") as ActivityPeriod) : "TODAY";
  return {
    operatorId: p.get("operatorId") ?? "",
    period,
    date: p.get("date") ?? undefined,
    from: p.get("from") ?? undefined,
    to: p.get("to") ?? undefined,
  };
}

/** The inclusive bounds the filter covers; null is open. */
export function activityBounds(f: ActivityFilter, today: string): { from: string | null; to: string | null } {
  const t = dayNum(today);
  const back = (days: number) => (t === null ? { from: null, to: null } : { from: dateFromDayNum(t - (days - 1)), to: today });
  switch (f.period) {
    case "TODAY": return { from: today, to: today };
    case "YESTERDAY": {
      const y = t === null ? null : dateFromDayNum(t - 1);
      return { from: y, to: y };
    }
    case "DATE": {
      // An unreadable date matches nothing, rather than every date.
      const d = isDay(f.date) ? (f.date as string) : "0000-00-00";
      return { from: d, to: d };
    }
    case "LAST_WEEK": return back(LAST_WEEK_DAYS);
    case "LAST_MONTH": return back(LAST_MONTH_DAYS);
    case "RANGE": {
      const a = isDay(f.from) ? (f.from as string) : null;
      const b = isDay(f.to) ? (f.to as string) : null;
      // Typed the wrong way round reads as the range that was meant.
      return a !== null && b !== null && a > b ? { from: b, to: a } : { from: a, to: b };
    }
    default: return { from: null, to: null };
  }
}

const onScreen = (d: string) => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

/** The filter in words, over the results: "Rajesh · 15/12/2026 → 21/12/2026". */
export function describeActivityFilter(f: ActivityFilter, today: string, operatorName: string): string {
  const who = f.operatorId ? operatorName || "Operator" : "All operators";
  const { from, to } = activityBounds(f, today);
  const when = from === null && to === null ? "All dates"
    : from === "0000-00-00" ? "Pick a date"
      : from === to ? onScreen(String(from))
        : to === null ? `from ${onScreen(String(from))}`
          : from === null ? `up to ${onScreen(to)}`
            : `${onScreen(from)} → ${onScreen(to)}`;
  return `${who} · ${when}`;
}

/** The spreadsheet's file name: the filter, so two downloads never collide. */
export function activityFileName(f: ActivityFilter, today: string, operatorName: string): string {
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "operator";
  const { from, to } = activityBounds(f, today);
  const span = from === null && to === null ? "all" : from === to ? String(from) : `${from ?? "start"}_${to ?? today}`;
  return `Daily-Activities_${f.operatorId ? safe(operatorName) : "all-operators"}_${span}.xlsx`;
}

/* ── The records ───────────────────────────────────────────────────── */

/** The columns of the table and of the sheet, in this order. */
export const ACTIVITY_COLUMNS = [
  "Date", "Operator Name", "Line", "In-Time", "Out-Time", "No.", "Activity", "Time From", "Time To", "Output / Productivity",
] as const;
export const ACTIVITY_WIDTHS = [12, 22, 16, 9, 18, 6, 46, 10, 14, 40];

/** As read from the database. */
export interface StoredRecord {
  date: string;
  operatorName: string;
  remarks: string;
  entries: { shiftNo: number; position: number; description: string; fromTime: string | null; toTime: string | null }[];
}
export interface StoredShift { shiftNo: number; lines: string | null; inTime: string | null; outTime: string | null; outDate: string | null }

export interface ActivityLine { no: number; description: string; from: string; to: string }
export interface ShiftLines { shiftNo: number; line: string; inTime: string; outTime: string; activities: ActivityLine[] }
export interface RecordLines { date: string; operatorName: string; remarks: string; shifts: ShiftLines[] }

/** An open last activity, as the table on the page says it. */
export const TILL_OUT = "till Out-Time";

/**
 * One record as the table and the sheet show it: each shift that has
 * activities, with the Line, In-Time and Out-Time read from its Attendance row
 * and every activity's times worked out as the page shows them — the first from
 * the In-Time, a following one from the previous Time To, the last to the
 * Out-Time. Null for a record left with nothing in it.
 */
export function recordLines(record: StoredRecord, shifts: readonly StoredShift[], today: string): RecordLines | null {
  const out: ShiftLines[] = [];
  for (const shiftNo of [...new Set(record.entries.map((e) => e.shiftNo))].sort((a, b) => a - b)) {
    const entries = record.entries.filter((e) => e.shiftNo === shiftNo).sort((a, b) => a.position - b.position);
    const s = shifts.find((x) => x.shiftNo === shiftNo);
    const ended = outDate(record.date, s?.inTime, s?.outTime, s?.outDate);
    const frame = { date: record.date, today, inTime: s?.inTime ?? "", outTime: s?.outTime ?? "", outDate: ended };
    const { entries: timed } = readTimeline(frame, entries.map((e) => ({ description: e.description, fromTime: e.fromTime ?? "", toTime: e.toTime ?? "" })));
    out.push({
      shiftNo,
      line: lineNames(s?.lines),
      inTime: s?.inTime || "-",
      outTime: s?.outTime ? `${s.outTime}${ended && ended !== record.date ? ` (${onScreen(ended)})` : ""}` : "-",
      activities: entries.map((e, i) => ({
        no: i + 1,
        description: e.description,
        from: timed[i]?.from || e.fromTime || "-",
        to: timed[i]?.to || e.toTime || (i === entries.length - 1 ? TILL_OUT : "-"),
      })),
    });
  }
  if (out.length === 0 && !record.remarks.trim()) return null;
  return { date: record.date, operatorName: record.operatorName, remarks: record.remarks, shifts: out };
}

/** The sheet's rows: one per activity, every column filled so the sheet sorts
 *  and filters; a record with only a remark is one row. */
export function sheetRows(records: readonly RecordLines[]): Record<string, string | number>[] {
  return records.flatMap((r): Record<string, string | number>[] => {
    const base = { "Date": r.date, "Operator Name": r.operatorName };
    if (r.shifts.length === 0) {
      return [{ ...base, "Line": "-", "In-Time": "-", "Out-Time": "-", "No.": "", "Activity": "", "Time From": "", "Time To": "", "Output / Productivity": r.remarks }];
    }
    return r.shifts.flatMap((s) => s.activities.map((a) => ({
      ...base, "Line": s.line, "In-Time": s.inTime, "Out-Time": s.outTime,
      "No.": a.no, "Activity": a.description, "Time From": a.from, "Time To": a.to, "Output / Productivity": r.remarks,
    })));
  });
}
