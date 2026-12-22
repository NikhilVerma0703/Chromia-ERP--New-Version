"use client";
/**
 * Attendance — the SAME screen in both ERPs.
 *
 * One component, rendered by /robo/attendance and /chromia/attendance, talking
 * to one set of tables through whichever of the two API doors its module owns
 * (the `api` prop). That is the whole of "keep the two in step": there is no
 * second screen to keep matching and no second copy of the data to reconcile.
 * An operator's day entered on the Robo tablet is the row the Chromia tablet
 * shows, because it is the row.
 *
 * Three registers, in the order the shop floor fills them in: the day's
 * attendance, leave asked for, and the downloads that read both back.
 *
 * ── WHO SEES WHICH OF THE THREE ───────────────────────────────────────────
 * `rights` (lib/plantAccess.ts) is the whole of it, and it arrives from the
 * server render rather than being worked out here. On the line tablet two of
 * the three registers are not drawn at all, the date is today and cannot be
 * moved, the roster has no buttons, and a row that is written is finished.
 * The Plant In-Charge gets the screen entire.
 *
 * NONE OF THIS IS THE ENFORCEMENT, and it is written on the assumption that
 * it is not: every rule below is checked again in lib/attendance/server.ts
 * against the session, and the paths that are refused outright are refused at
 * the edge as well (routeCaps.plantOperatorRefused). The owner's words were
 * "hiding menu items alone is insufficient". What this layer is for is that
 * the tablet never offers a control whose answer would be no.
 */
import {
  Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode,
} from "react";
import { Card } from "@/components/ui";
import { TableFrame, bodyCell, footCell, recordLine, table } from "@/components/RegisterTable";
import { OperatorManager, type Operator } from "@/components/attendance/OperatorManager";
import { Toast } from "@/components/Toast";
import { TimeInput } from "@/components/robo/TimeInput";
import {
  inp, lbl, btnGhost, errorBox, noteBox, dmy, today,
} from "@/components/commercial/invoices/ui";
import {
  INCOMPLETE_PREVIOUS_DAY, LEAVE_TYPES, LEAVE_TYPE_HUES, LEAVE_TYPE_LABELS, LINES, LINE_LABELS,
  SUM_OF_HOURS_LABEL, dayKind, laterThanNowError, leaveMinutes, leaveTimeError, leaveTypeHue, linesLabel, minutesLabel, outDate, outDaysOf,
  overnightShiftOpen, parseLines, shiftDate, shiftLeaveClash, shiftLengthError, workedLabel,
  type LineCode,
} from "@/lib/attendance/attendance";
import { IN_TIME_GRACE_MINUTES, earliestInTime, inTimeErrorOn, inTimeUnchanged } from "@/lib/attendance/clock";
import type { PlantRights } from "@/lib/plantAccess";
// The sentence only: the rights themselves still arrive as a prop.
import { ONLY_TODAY } from "@/lib/plantAccess";
import { toPlantDateInput, toPlantTimeInput } from "@/lib/chromia/plant-time";
import {
  PERIOD_LABELS, PERIOD_MODES, RECORD_TYPES, RECORD_TYPE_LABELS,
  type PeriodMode, type RecordType,
} from "@/lib/attendance/filters";

/* The ERP's own form fields — the strings components/commercial/invoices/ui.ts
   exports for the invoice register, which the Lab and Accounts screens draw
   with too. A button is 44px tall on a touch screen without asking:
   globals.css sizes every button and rounded link under `pointer: coarse`.

   THE LOOK (owner, 21 Dec 2026, from a picture of the page they wanted). Each
   card opens with an icon and its title, and its note sits in a pale blue box
   with an "i". A register has a navy head in white capitals, ruled cells, and
   rows banded white and the palest blue, one band to an operator however many
   lines they have; the name is in strong type. A row's action is one button
   of one width, centred: outlined to Enter, navy with a pencil to Edit. Drawn
   here, not in RegisterTable.tsx, whose grey look Daily Activities keeps. */
const label = lbl;
/** The navy of a register's head; its buttons are the deeper one. */
const navyHead = "border-r border-white/15 bg-[#32405b] px-4 py-3.5 align-middle text-[13px] font-semibold tracking-wide text-white last:border-r-0";
/** A head cell, in capitals unless told otherwise; never wraps, so a narrow
 *  screen scrolls rather than stacks. */
const th = (align: "left" | "center" = "left", capitals = true) =>
  `${navyHead} whitespace-nowrap ${align === "center" ? "text-center" : "text-left"} ${capitals ? "uppercase" : ""}`;
/** A body cell, ruled on its right and above. */
const td = "border-r border-t border-slate-200 px-4 py-3 align-middle text-[15px] text-slate-700 last:border-r-0";
/** The S.No., centred, clear of the coloured edge a leave's line has. */
const serialTd = `${td} text-center font-semibold tabular-nums text-slate-800`;
/** The operator's name, in strong type and the largest of the row (22 Dec 2026). */
const nameTd = `${td} !text-[18px] !leading-snug font-semibold text-slate-900`;
const timeTd = `${td} tabular-nums`;
/** Action stays in view at the right while the register scrolls under it, so on a
 *  tablet a row's Edit is never off the screen; a phone is too narrow to pin it. */
const pinAction = "[@container_(min-width:36rem)]:sticky right-0 z-[1] [@container_(min-width:36rem)]:group-data-[more]/frame:shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.18)]";
/** The row's action, centred under its heading; it takes its row's own colour. */
const actionTd = `${td} text-center bg-inherit ${pinAction}`;
const tr = "transition-colors";
/** White or the palest blue, in turn. */
const bandOf = (n: number) => (n % 2 ? "bg-[#f4f7fc] hover:bg-[#edf2fa]" : "bg-white hover:bg-[#f8fafd]");
/** The line open for entry. */
const openRow = "bg-[#f4f9ff]";
/** A cell across the whole register: Loading, nothing yet, or a read that failed. */
const wholeRow = "border-t border-slate-200 px-4";
/** A message inside a register that scrolls sideways on a phone: held at the
 *  visible left edge and no wider than the screen (less the page's and the
 *  card's padding), so it is read whole without scrolling the table. */
const pinned = "sticky left-0 max-w-[calc(100vw-4.5rem)]";
/** One of the two lines, as a toggle chip. A <label>, not a button, so the
 *  touch-height rule in globals.css does not reach it; it asks for its own. */
const lineChip = (on: boolean) =>
  `flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition [@media_screen_and_(pointer:coarse)]:min-h-[44px] ${
    on ? "border-blue-500 bg-blue-50 font-medium text-blue-800" : "border-slate-300 bg-white text-slate-600 hover:border-blue-400"}`;
/** Navy and filled: + Add Operator, Add leave record, Show results. */
const navyBtn = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#27344f] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-slate-900/10 transition hover:bg-[#1c2540] disabled:opacity-60";
/** A row's buttons, one width. Enter, and anything else that opens a line: outlined. */
const enterBtn = "inline-flex min-w-[5.5rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-500 bg-white px-4 py-1 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 disabled:opacity-60";
/** Edit, Save and Mark out now: navy. */
const editBtn = "inline-flex min-w-[5.5rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1c2540] px-4 py-1 text-sm font-semibold text-white shadow-sm transition hover:bg-[#32405b] disabled:opacity-60";
/** Cancel and + Another shift: plain. */
const plainBtn = "inline-flex min-w-[5.5rem] items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-1 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60";
const removeBtn = "inline-flex min-w-[5.5rem] items-center justify-center whitespace-nowrap rounded-lg border border-red-300 bg-white px-4 py-1 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60";
/** The Date box beside the note. */
const dateBox = "flex min-w-[15rem] items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2 shadow-sm transition";
const dateLabel = "text-xs font-medium text-slate-500";
/** The date itself, borderless inside its box; the browser's own small
 *  calendar icon gives way to the box's (openPicker). */
const dateInput = "w-full cursor-pointer border-0 bg-transparent p-0 text-[15px] font-semibold text-slate-900 shadow-none outline-none focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60 [&::-webkit-calendar-picker-indicator]:hidden";

/** The whole Date box opens the calendar, not only the small icon a browser
 *  puts at its end. Where there is no showPicker, or it is refused (inside a
 *  frame, say), the date is typed into the box as before. */
const openPicker = (e: ReactMouseEvent<HTMLInputElement>) => {
  const input = e.currentTarget;
  if (typeof input.showPicker !== "function") return;
  try {
    input.showPicker();
  } catch {
    // Typed instead.
  }
};

/** Today on the device's own calendar — the register opens on today. */
/**
 * Today — on the PLANT's calendar, not the tablet's.
 *
 * The register opens on today and the date stays a field the supervisor can
 * change. "Today" is Asia/Kolkata because that is the day the shift belongs
 * to: a tablet left on another timezone, or one sitting a few hours either
 * side of midnight, would otherwise open yesterday's or tomorrow's page and
 * the first operator of the night shift would be marked in on the wrong day.
 * The same reading the server checks against.
 */
const todayStr = () => toPlantDateInput(new Date());
const thisMonth = () => todayStr().slice(0, 7);

/** The tablet's clock, read in plant time (Asia/Kolkata) — what the operator
 *  is standing in front of, and what the In-Time window is measured from on
 *  screen. The server checks the same rules against its own reading of the
 *  same clock before anything is stored; see lib/attendance/clock.ts. */
const nowPlant = () => toPlantTimeInput(new Date());

interface DayRow {
  operatorId: string;
  operatorName: string;
  isActive: boolean;
  lines: string;
  linesLabel: string;
  inTime: string;
  outTime: string;
  /** The date the Out-Time belongs to — the next one when the shift crossed
   *  midnight. "" when there is no Out-Time yet. */
  outDate: string;
  worked: string;
  saved: boolean;
  /** Their previous day is unfinished, so nothing new may be entered here
   *  until it is — and `blockedDate` is the day to go and finish. */
  blocked: boolean;
  blockedDate: string;
  /** That unfinished row. */
  blockedRow: { lines: string; inTime: string; outTime: string } | null;
  /** Which shift of the date this line is — 1 for the first (7 Nov 2026). */
  shiftNo: number;
  /** Last night's shift, still awaiting its Out-Time: not unfinished, and
   *  closed from this register (7 Nov 2026). Null when there is none. */
  overnight: { date: string; shiftNo: number; lines: string; inTime: string } | null;
  /** The operator's last shift of the date is finished: another may start. */
  canAddShift: boolean;
  /** The operator's leave on this date, from Leave Taken (16 Dec 2026): all
   *  of it (what a typed time is checked against), the leave drawn above this
   *  line, and — on their last line — below it. */
  leaves: DayLeave[];
  leaveAbove: DayLeave[];
  leaveBelow: DayLeave[];
  /** On leave the whole date: no attendance can be entered on it. */
  onLeaveAllDay: boolean;
}

/** A leave as the day's register shows it — the server's leaveOnDay. */
interface DayLeave {
  id: string;
  /** "INFORMED" / "UNINFORMED", or "" on a row written before the field existed. */
  leaveType: string;
  /** In words: "Informed Leave", "Uninformed Leave", or "Leave". */
  leaveTypeLabel: string;
  /** Its colour, from the library (leaveHue). */
  hue: string;
  fromTime: string; toTime: string;
  /** "Full day", or "06:00–10:00". */
  leaveTime: string;
  fullDay: boolean;
  /** The time away, for a part of the day ("4h"); "" for a full day. */
  away: string;
}

/** One line of the register: an operator's shift on the date. */
const rowKey = (r: { operatorId: string; shiftNo: number }) => `${r.operatorId}:${r.shiftNo}`;
/** The key the night shift's Out-Time is entered under, beside the line's own. */
const nightKey = (r: { operatorId: string }) => `${r.operatorId}:night`;
interface LeaveRow {
  id: string; date: string; serial: number; operatorId: string; operatorName: string;
  /** "INFORMED" / "UNINFORMED", or "" on a row written before the field existed. */
  leaveType: string;
  /** The same thing in words, as the server prints it. */
  leaveTypeLabel: string;
  fromTime: string; toTime: string; leaveTime: string; reason: string; remarks: string;
}

/** A draft of one attendance row, while it is being edited. */
/** `outDate` is the Plant In-Charge's Out date (17 Nov 2026): "" reads it
 *  from the times, as before — the same date, or the next morning. */
interface Draft { lines: LineCode[]; inTime: string; outTime: string; outDate: string }
const NO_DRAFT: Draft = { lines: [], inTime: "", outTime: "", outDate: "" };

/** Said in place of a register's rows when they could not be read — never the
 *  empty-register sentence, which would invite an entry that fails the same
 *  way (the first view, for one, if the attendance tables are not there yet). */
const UNREAD = "The register could not be read.";

export function AttendanceClient({ api, rights }: {
  /** This module's door onto the shared register: "/api/robo/attendance" or
   *  "/api/chromia/attendance". Only the gate differs; the data is one. */
  api: string;
  /** What this login may do here — read on the server from the session and
   *  handed down, so the screen and the API cannot hold different opinions.
   *  See the note at the head of this file. */
  rights: PlantRights;
}) {
  const [date, setDate] = useState(todayStr);
  const [rows, setRows] = useState<DayRow[]>([]);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [leave, setLeave] = useState<LeaveRow[]>([]);
  const [loading, setLoading] = useState(true);
  /* Each register says its own failure where it is drawn: a read that failed
     is a row in its own table, a save that failed sits under the row or the
     form that sent it. Nothing is said only at the top of the page, which on a
     tablet is off screen by the time anyone presses Save. */
  /** The day's register could not be read (its message, or ""). */
  const [dayError, setDayError] = useState("");
  /** A failure of the Daily Attendance card's own controls (the operator list). */
  const [error, setError] = useState("");
  /** A row's save failed: said under that row. */
  const [rowError, setRowError] = useState<{ operatorId: string; message: string } | null>(null);
  const [operatorsFailed, setOperatorsFailed] = useState(false);
  const [leaveFailed, setLeaveFailed] = useState(false);
  /* A note that has to be read, not glanced at (an operator taken off the
     roster rather than deleted): it stays until the next change. A plain
     "done" is the ERP's Toast, gone after a moment. */
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState({ n: 0, text: "" });
  const done = useCallback((text: string) => setToast((t) => ({ n: t.n + 1, text })), []);

  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(NO_DRAFT);
  const [saving, setSaving] = useState(false);
  /* One save at a time (change 6, 1 Dec 2026): "saving" disables the buttons
     only from the next render, so a quick double tap could send the same
     In-Time or Out-Time twice. This lock is taken at once and released when
     that save has finished, whichever way it went. */
  const savingLock = useRef(false);
  const oneAtATime = <A extends unknown[]>(work: (...args: A) => Promise<void>) => async (...args: A) => {
    if (savingLock.current) return;
    savingLock.current = true;
    try {
      await work(...args);
    } finally {
      savingLock.current = false;
    }
  };
  /* The clock, kept fresh: the earliest In-Time it allows moves with it, and a
     row left open for a few minutes must not go on offering the window it had
     when it was opened. Every minute otherwise, for last night's "Mark out
     now", which is offered only while that shift could still be running. */
  const [now, setNow] = useState(nowPlant);
  useEffect(() => {
    const t = setInterval(() => setNow(nowPlant()), editing ? 15_000 : 60_000);
    return () => clearInterval(t);
  }, [editing]);

  const call = useCallback(async (path: string, init?: RequestInit) => {
    const res = await fetch(`${api}/${path}`, { cache: "no-store", ...init });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const read = !init?.method || init.method === "GET";
      throw new Error((body as { error?: string })?.error
        || (read ? "The register could not be read. Please try again." : "That did not save. Please try again."));
    }
    return res.json();
  }, [api]);

  /* Only the latest read of the day lands: pick 19/10 then 20/10 quickly and
     a slow answer for 19/10 must not fill the register under 20/10. */
  const dayRead = useRef(0);
  /** `quiet`: read again after a save without blanking the register — a new
   *  shift, or a night shift marked out, changes the lines around the row. */
  const loadDay = useCallback(async (d: string, quiet = false) => {
    const mine = ++dayRead.current;
    if (!quiet) setLoading(true);
    setDayError("");
    try {
      const data = await call(`day?date=${encodeURIComponent(d)}`);
      if (mine === dayRead.current) setRows((data as { rows: DayRow[] }).rows ?? []);
    } catch (e) {
      if (mine !== dayRead.current) return;
      // Nothing read for another date stays on screen under this one.
      setRows([]);
      setDayError((e as Error).message || UNREAD);
      if ((e as Error).message === ONLY_TODAY) followTodayRef.current();
    } finally {
      if (mine === dayRead.current) setLoading(false);
    }
  }, [call]);

  const loadOperators = useCallback(async () => {
    try { setOperators(await call("operators")); setOperatorsFailed(false); }
    catch { setOperatorsFailed(true); }
  }, [call]);
  const loadLeave = useCallback(async () => {
    /* Not asked for at all where the card is not drawn. The endpoint would
       answer 403 and the screen would show a failure for a register it is not
       showing — and the edge refuses the path before the route does, so the
       failure would not even say why. */
    if (!rights.leave) return;
    try { setLeave(await call("leave")); setLeaveFailed(false); }
    catch { setLeave([]); setLeaveFailed(true); }
  }, [call, rights.leave]);

  useEffect(() => { void loadDay(date); }, [date, loadDay]);
  useEffect(() => { void loadOperators(); void loadLeave(); }, [loadOperators, loadLeave]);

  /* A new date closes whatever row was open. The half-typed In and Out belong
     to the date they were typed on; carried across, Save would write them over
     the new date's real row. The old date's rows go too, before the new read. */
  const changeDate = (d: string) => {
    if (d === date) return;
    setEditing(null);
    setDraft(NO_DRAFT);
    setRowError(null);
    setRows([]);
    setLoading(true); // "Loading…", not the empty-roster sentence, until the read lands
    setDate(d);
  };

  /* THE TABLET FOLLOWS THE CALENDAR. It has no date field and is never
     signed out, so a page opened yesterday would go on sending yesterday's
     date, and every save would be refused as another day. Checked every
     minute, whenever the page comes back into view, and whenever the server
     says "today only" — then the register moves to today and says so.
     Returns whether it moved. */
  const followToday = (): boolean => {
    if (rights.anyDate) return false;
    const t = todayStr();
    if (t === date) return false;
    changeDate(t);
    done(`A new day has started. The register now shows ${dmy(t)}.`);
    return true;
  };
  // The latest one, for the read above and the timers below.
  const followTodayRef = useRef(followToday);
  useEffect(() => { followTodayRef.current = followToday; });
  useEffect(() => {
    if (rights.anyDate) return;
    const check = () => { followTodayRef.current(); };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    const t = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [rights.anyDate]);

  const startEdit = (r: DayRow) => {
    setEditing(rowKey(r));
    /* A row with no In-Time yet opens ON THE CLOCK, which is the time the
       operator is marking: the ten minutes are there for the walk to the
       tablet, not as a field to fill in from memory. One already entered is
       left exactly as it was. */
    const clock = nowPlant();
    setNow(clock);
    /* A recorded Out date the times would not give (a shift of a day or
       more) is shown in its box; any other is left to be read from the times,
       so changing the Out-Time moves it as it always did. */
    const recorded = r.outDate && r.outDate !== outDate(date, r.inTime, r.outTime) ? r.outDate : "";
    setDraft({ lines: parseLines(r.lines), inTime: r.inTime || clock, outTime: r.outTime, outDate: recorded });
    setRowError(null);
  };

  const toggleLine = (code: LineCode) =>
    setDraft((d) => ({ ...d, lines: d.lines.includes(code) ? d.lines.filter((l) => l !== code) : [...d.lines, code] }));

  /* Saves the line open in the editor — `key` is rowKey (a shift of this
     date) or nightKey (last night's shift, whose Out-Time is entered here and
     stored on the row of the date it started, 7 Nov 2026). The register is
     read again quietly afterwards, because a save can open or close the way
     to another shift. */
  const saveRow = oneAtATime(async (key: string) => {
    const r = rows.find((row) => rowKey(row) === key || nightKey(row) === key);
    if (!r) return;
    const night = key === nightKey(r) && r.overnight;
    setSaving(true);
    setRowError(null);
    try {
      const saved = await call("day", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(night
          ? { date: night.date, operatorId: r.operatorId, shiftNo: night.shiftNo, lines: parseLines(night.lines), inTime: night.inTime, outTime: draft.outTime, outDate: date }
          : { date, operatorId: r.operatorId, shiftNo: r.shiftNo, ...draft }),
      });
      if (night) {
        done(`${r.operatorName} marked out for ${dmy(night.date)}.`);
      } else {
        setRows((rs) => rs.map((row) => (rowKey(row) === key ? { ...row, ...(saved as Partial<DayRow>) } : row)));
      }
      setEditing(null);
      void loadDay(date, true);
    } catch (e) {
      if ((e as Error).message === ONLY_TODAY && followToday()) return;
      setRowError({ operatorId: key, message: (e as Error).message });
    } finally {
      setSaving(false);
    }
  });

  /* ANOTHER SHIFT THE SAME DAY (7 Nov 2026). Offered on an operator's last
     shift of the date once it is finished (canAddShift, decided by the
     server): a new, empty line for the next shift opens under it, in the
     editor. Cancelled before it is saved, it goes again. */
  const addShift = (r: DayRow) => {
    const next: DayRow = {
      ...r, shiftNo: r.shiftNo + 1, lines: r.lines, linesLabel: r.linesLabel, inTime: "", outTime: "",
      outDate: "", worked: "-", saved: false, canAddShift: false, blocked: false, blockedDate: "", blockedRow: null, overnight: null,
      leaveAbove: [], leaveBelow: [],
    };
    setRows((rs) => {
      const at = rs.findIndex((row) => rowKey(row) === rowKey(r));
      return [...rs.slice(0, at + 1), next, ...rs.slice(at + 1)];
    });
    startEdit(next);
  };

  /* Cancel: a new shift line that was never saved is taken away again. */
  const cancelEdit = () => {
    setRows((rs) => rs.filter((row) => !(rowKey(row) === editing && !row.saved && row.shiftNo > 1)));
    setEditing(null);
    setRowError(null);
  };

  /* LAST NIGHT'S OUT-TIME, typed by the Plant In-Charge from this date's
     register (7 Nov 2026). The night shift's row is dated the day it started;
     its Out is entered here, on the morning it ended, and stored on that row.
     The tablet has its one-tap "Mark out now" instead (markOutLastNight). */
  const startNightOut = (r: DayRow) => {
    if (!r.overnight) return;
    setEditing(nightKey(r));
    setNow(nowPlant());
    setDraft({ lines: parseLines(r.overnight.lines), inTime: r.overnight.inTime, outTime: "", outDate: date });
    setRowError(null);
  };

  /* MARKING OUT, IN ONE TAP — the tablet's whole evening.
     A row the tablet has already written cannot be opened for editing
     (rights.amendSaved), and it does not need to be: the only thing left to
     do to it is stamp the Out-Time, which is not an edit but the other half
     of marking attendance. So the row offers one button instead of an
     editor, and sends back exactly what is already stored plus the clock.
     The server stamps the Out-Time again from its own clock and refuses the
     save outright if anything else differs. */
  const markOutRow = oneAtATime(async (r: DayRow) => {
    setSaving(true);
    setRowError(null);
    try {
      const saved = await call("day", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, operatorId: r.operatorId, shiftNo: r.shiftNo, lines: parseLines(r.lines), inTime: r.inTime, outTime: nowPlant() }),
      });
      setRows((rs) => rs.map((row) => (rowKey(row) === rowKey(r) ? { ...row, ...(saved as Partial<DayRow>) } : row)));
      void loadDay(date, true);
    } catch (e) {
      if ((e as Error).message === ONLY_TODAY && followToday()) return;
      setRowError({ operatorId: rowKey(r), message: (e as Error).message });
    } finally {
      setSaving(false);
    }
  });

  /* LAST NIGHT'S OUT, IN ONE TAP. The night shift went in at 22:00 on the
     date before, and its row is dated then; at 06:00 the register is on the
     new date and that operator is held by the open row. The one thing the
     tablet may do to the day before is stamp that Out-Time (the server checks
     it is only that, and stamps its own clock), and doing it lifts the hold. */
  const markOutLastNight = oneAtATime(async (r: DayRow) => {
    const night = r.overnight;
    if (!night || rights.anyDate) return; // the tablet's (lastNightOpen)
    setSaving(true);
    setRowError(null);
    try {
      await call("day", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: night.date, operatorId: r.operatorId, shiftNo: night.shiftNo,
          lines: parseLines(night.lines), inTime: night.inTime, outTime: nowPlant(),
        }),
      });
      setRows((rs) => rs.map((row) => (row.operatorId === r.operatorId ? { ...row, overnight: null } : row)));
      done(`${r.operatorName} marked out for ${dmy(night.date)}.`);
      void loadDay(date, true);
    } catch (e) {
      if ((e as Error).message === ONLY_TODAY && followToday()) return;
      setRowError({ operatorId: rowKey(r), message: (e as Error).message });
    } finally {
      setSaving(false);
    }
  });

  /* Why the drafted In-Time cannot be used, or null. The SAME function the
     server will use, and on the same terms:
       • empty is not an error — a row may be saved for its Line alone;
       • an UNCHANGED one is not an error either, however old. Opening this
         morning's row in the evening to tick the other line sends its 06:00
         back; judging that would make the row uncorrectable for the rest of
         the day, and the rule is about entering a time, not carrying one. */
  const editingRow = editing ? rows.find((r) => rowKey(r) === editing) : undefined;
  /** Last night's shift, when its Out-Time is what is open (nightKey). */
  const editingNight = editing ? (rows.find((r) => nightKey(r) === editing)?.overnight ?? null) : null;
  /* The date the drafted Out falls on, and how many dates after the shift's
     own (17 Nov 2026): last night's Out is on this register's date; another
     is the In-Charge's Out date, or read from the times. */
  const draftShiftDate = editingNight ? editingNight.date : date;
  const draftOutDay = draft.outTime.trim() ? (draft.outDate || outDate(draftShiftDate, draft.inTime, draft.outTime)) : "";
  const draftOutDays = draftOutDay ? outDaysOf(draftShiftDate, draftOutDay) : undefined;
  /* Worked hours as the operator types the Out — the same figure the server
     will store, from the same function, so the row never changes on save. */
  const draftWorked = useMemo(() => workedLabel(draft.inTime, draft.outTime, draftOutDays), [draft.inTime, draft.outTime, draftOutDays]);
  const originalIn = editingNight ? editingNight.inTime : (editingRow?.inTime ?? "");
  const originalOut = editingNight ? "" : (editingRow?.outTime ?? "");
  /* The clock rules are for marking attendance AS IT HAPPENS — the tablet, on
     today's page. An earlier date is being put right after the fact, which
     the register now requires (a new entry is held until the previous day is
     finished), so the times there are typed; and so are the Plant
     In-Charge's on today, short of a time that has not happened yet. The
     server decides this the same way, from its own reading of the plant date. */
  const isToday = dayKind(date, todayStr()) === "today";
  const clockRules = isToday && !rights.amendSaved;
  const inError = useMemo(
    () => (draft.inTime.trim() && !inTimeUnchanged(draft.inTime, originalIn)
      ? inTimeErrorOn(clockRules, draft.inTime, now) ?? (isToday && !clockRules ? laterThanNowError(draft.inTime, now) : null)
      : null),
    [draft.inTime, originalIn, now, isToday, clockRules],
  );
  /* The In-Charge's typed Out-Time on today, by the same rule as the server:
     judged whenever either time changes, because moving the In past an Out
     already there makes that Out tomorrow's. */
  const outError = useMemo(
    () => {
      /* Last night's Out, typed here: it is a time on THIS date (the morning
         the shift ended), so on today it may not be later than now. */
      if (editingNight) {
        if (!draft.outTime.trim()) return null;
        return shiftLengthError(draft.inTime, draft.outTime, draftOutDays) ?? (isToday ? laterThanNowError(draft.outTime, now) : null);
      }
      if (clockRules || !draft.outTime.trim()) return null;
      /* A typed Out, as the server judges it: after the In, on or after the
         shift's own date, and never later than now. */
      const plantToday = todayStr();
      if (draftOutDay && draftOutDay < date) return "The Out date cannot be before the shift's own date.";
      if (draftOutDay > plantToday) return `It cannot be later than now (${now}).`;
      const length = shiftLengthError(draft.inTime, draft.outTime, draftOutDays);
      if (length) return length;
      return draftOutDay === plantToday
        && (draft.outTime.trim() !== originalOut.trim() || !inTimeUnchanged(draft.inTime, originalIn) || Boolean(draft.outDate))
        ? laterThanNowError(draft.outTime, now) : null;
    },
    [draft.outTime, draft.inTime, draft.outDate, draftOutDay, draftOutDays, date, originalOut, originalIn, now, clockRules, editingNight],
  );
  /* NOT DURING LEAVE (16 Dec 2026): the drafted shift against the operator's
     leave on this date, by the same rule the server applies (shiftLeaveClash)
     — said under the time to blame, so an In-Time inside the leave is caught
     as it is entered and the operator is told when it ends. Asked only of a
     new line or a time being changed, as the server asks it. The server also
     reads the dates either side, for a night shift. */
  const leaveClash = useMemo(() => {
    if (!editingRow || editingNight || editingRow.leaves.length === 0) return null;
    const changed = !editingRow.saved || !inTimeUnchanged(draft.inTime, originalIn)
      || draft.outTime.trim() !== originalOut.trim() || Boolean(draft.outDate);
    if (!changed) return null;
    return shiftLeaveClash({
      date,
      shift: { inTime: draft.inTime, outTime: draft.outTime, outDate: draftOutDay || null },
      leaves: editingRow.leaves,
      isNew: !editingRow.saved,
    });
  }, [editingRow, editingNight, draft.inTime, draft.outTime, draft.outDate, draftOutDay, originalIn, originalOut, date]);
  const inProblem = inError ?? (leaveClash?.field === "in" ? leaveClash.message : null);
  const outProblem = outError ?? (leaveClash?.field === "out" ? leaveClash.message : null);

  return (
    <div className="space-y-6">
      <Toast trigger={toast.n} text={toast.text} />

      <DailyAttendance
        date={date} setDate={changeDate} rows={rows} loading={loading}
        dayError={dayError} retry={() => void loadDay(date)} error={error} notice={notice} rowError={rowError}
        editing={editing} draft={draft} draftWorked={draftWorked} saving={saving}
        now={now} inError={inProblem} outError={outProblem} isToday={isToday} clockRules={clockRules}
        markOut={() => { const t = nowPlant(); setNow(t); setDraft((d) => ({ ...d, outTime: t })); }}
        clearOut={() => setDraft((d) => ({ ...d, outTime: "" }))}
        startEdit={startEdit} cancel={cancelEdit} toggleLine={toggleLine}
        setDraft={setDraft} saveRow={saveRow} markOutRow={markOutRow} markOutLastNight={markOutLastNight} rights={rights}
        addShift={addShift} startNightOut={startNightOut}
        operators={operators} operatorsFailed={operatorsFailed}
        onOperatorsChanged={async (msg, note) => {
          if (note) setNotice(msg);
          else { setNotice(""); done(msg); }
          await loadOperators();
          await loadDay(date);
        }}
        call={call} setError={setError}
      />

      {/* The two registers the line tablet does not keep. Owner, 26 Oct 2026:
          "Hide and restrict Downloads and LEAVE TAKEN completely from
          operators." Not drawn, not fetched, and refused by the route and the
          edge besides. */}
      {rights.leave && (
        <LeaveTaken
          rows={leave} failed={leaveFailed} retry={() => void loadLeave()}
          operators={operators} operatorsFailed={operatorsFailed} call={call}
          onChanged={(next, msg) => {
            setLeave(next); setLeaveFailed(false); done(msg);
            /* Daily Attendance shows the leave (16 Dec 2026): read it again,
               quietly, so an added, changed or removed leave is on the
               register at once. */
            void loadDay(date, true);
          }}
        />
      )}

      {rights.downloads && <Downloads api={api} operators={operators} operatorsFailed={operatorsFailed} />}
    </div>
  );
}

/* ── 1. Daily Attendance ───────────────────────────────────────────── */

function DailyAttendance(props: {
  date: string; setDate: (d: string) => void; rows: DayRow[]; loading: boolean;
  dayError: string; retry: () => void; error: string; notice: string;
  rowError: { operatorId: string; message: string } | null;
  editing: string | null; draft: Draft; draftWorked: string; saving: boolean;
  /** The plant clock, and why the drafted In-Time or the In-Charge's typed
   *  Out-Time cannot be used (null when it can). */
  now: string; inError: string | null; outError: string | null;
  /** Is the page showing the plant's today? */
  isToday: boolean;
  /** Do the clock rules apply — the tablet, on today? Anywhere else the
   *  times are typed. */
  clockRules: boolean;
  /** Stamp the Out-Time with the clock, or take it off again. It is never typed. */
  markOut: () => void; clearOut: () => void;
  startEdit: (r: DayRow) => void; cancel: () => void; toggleLine: (c: LineCode) => void;
  setDraft: (f: (d: Draft) => Draft) => void; saveRow: (id: string) => void;
  /** Stamp the Out-Time straight onto a written row, without opening it. */
  markOutRow: (r: DayRow) => void;
  /** Stamp the Out-Time onto the night shift's open row from the day before. */
  markOutLastNight: (r: DayRow) => void;
  /** Open a new line for the operator's next shift of this date. */
  addShift: (r: DayRow) => void;
  /** The Plant In-Charge types last night's Out-Time from this register. */
  startNightOut: (r: DayRow) => void;
  /** What this login may do here — see the head of this file. */
  rights: PlantRights;
  operators: Operator[]; operatorsFailed: boolean;
  onOperatorsChanged: (message: string, note: boolean) => void | Promise<void>;
  call: (path: string, init?: RequestInit) => Promise<unknown>;
  setError: (m: string) => void;
}) {
  const { date, setDate, rows, loading, dayError, rowError, editing, draft, draftWorked, saving, now, inError, outError, isToday, clockRules, rights } = props;
  /** Last night's open row, while that shift could still be running: the
   *  tablet may stamp its Out-Time, and nothing else on that day. The
   *  TABLET's only — the server stamps last night's Out only for a login held
   *  to today (closesLastNight); the Plant In-Charge and admins would send it
   *  as an ordinary past-day save, storing this browser's clock as a typed
   *  Out. They open that day with the date field and type it there. */
  const lastNightOpen = (r: DayRow) => !rights.anyDate && isToday && Boolean(r.overnight?.inTime)
    && overnightShiftOpen(r.overnight?.inTime, now);
  /** Does this operator have more than one shift on the register's date? */
  const manyShifts = (operatorId: string) => rows.some((o) => o.operatorId === operatorId && o.shiftNo > 1);
  /** The date the drafted Out-Time belongs to, when it is not this one. */
  const draftOutDate = (() => {
    const d = draft.outTime.trim() ? (draft.outDate || outDate(date, draft.inTime, draft.outTime)) : "";
    return d && d !== date ? d : "";
  })();
  /** S.No. (19 Dec 2026): the operator's place in the list. One number each, on
   *  the first of their lines: a second shift, a leave or last night's shift
   *  is the same person's, and takes no number of its own. */
  const numbered = new Set<string>();
  const serialNo = (r: DayRow) => (numbered.has(r.operatorId) ? "" : numbered.add(r.operatorId).size);
  /** Each operator's band, white or the palest blue in turn: a second shift
   *  of theirs is in the same one. */
  const bands = new Map<string, string>();
  for (const r of rows) if (!bands.has(r.operatorId)) bands.set(r.operatorId, bandOf(bands.size));
  const [managing, setManaging] = useState(false);
  /* A failed save is said under its own row, and brought into view: the row
     can be far down a long roster, below the fold on a tablet. */
  const rowErrorRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (rowError) rowErrorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [rowError]);

  return (
    <section>
      <Card className="sm:p-6">
        <SectionHead title="Daily Attendance" icon={<CalendarIcon />} />
        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-center">
          <InfoNote className="lg:flex-1">
            {`One line per operator per shift. An operator on both lines in a shift has one In and one Out; one called back later the same day gets another shift. ` +
            `Leave recorded by the Plant In-Charge shows on the operator's line in its own colour; after leave for part of the day, mark in once it has ended. ` +
            (clockRules
              ? `Mark in as you arrive: an In-Time may be up to ${IN_TIME_GRACE_MINUTES} minutes old, and the Out-Time is stamped with the clock.`
              : isToday
                ? `You are putting today right, so both times are typed. Neither may be later than now.`
                : `This is an earlier day, so its times are filled in rather than marked — a shift that ended after midnight shows the date it ended on.`)}
          </InfoNote>
          <div className="flex flex-wrap items-center gap-3">
            {/* THE TABLET SHOWS TODAY AND ONLY TODAY, so it shows the date
                rather than offering it: a date field that cannot be changed
                reads as a broken field, and a disabled one invites the tap
                anyway. The register the supervisor keeps has the picker,
                opened by pressing anywhere on the box. */}
            {rights.anyDate ? (
              <label className={`${dateBox} cursor-pointer hover:border-slate-300 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100`}>
                <CalendarIcon className="h-6 w-6 shrink-0 text-slate-700" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={dateLabel}>Date</span>
                  {/* Held while a row saves: the save is for the date it was typed on. */}
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={saving}
                    onClick={openPicker} className={dateInput} />
                </span>
                <ChevronIcon />
              </label>
            ) : (
              <div className={dateBox}>
                <CalendarIcon className="h-6 w-6 shrink-0 text-slate-700" />
                <span className="flex flex-col">
                  <span className={dateLabel}>Date</span>
                  <span className="text-[15px] font-semibold text-slate-900">{dmy(date)}<span className="ml-2 text-xs font-normal text-slate-400">today</span></span>
                </span>
              </div>
            )}
            {/* The roster is the Plant In-Charge's. A tablet reads the list to
                draw the register and does not add to, rename or remove from
                it. */}
            {rights.roster && (
              <button type="button" onClick={() => setManaging((v) => !v)} className={navyBtn}>
                {managing ? "Done" : "+ Add Operator"}
              </button>
            )}
          </div>
        </div>

        {props.error && <p role="alert" className={`mb-4 ${errorBox}`}>{props.error}</p>}
        {props.notice && <p className={`mb-4 ${noteBox}`}>{props.notice}</p>}

        {rights.roster && managing && (
          <OperatorManager
            operators={props.operators} failed={props.operatorsFailed} call={props.call} setError={props.setError}
            onChanged={props.onOperatorsChanged}
          />
        )}

        <TableFrame>
          <table className={`${table} min-w-[52rem]`}>
            <thead>
              <tr>
                {["S.No.", "Operator Name", "Line", "In-Time", "Out-Time", "Total Working Hours", "Action"].map((h, i, a) => (
                  <th key={h} scope="col"
                    className={i === 0 ? `w-20 ${th("center", false)}` : i === a.length - 1 ? `${th("center")} ${pinAction}` : th()}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={7} className={`${wholeRow} py-10 text-center text-slate-400`}>Loading…</td></tr>
              )}
              {!loading && dayError && <UnreadRow cols={7} message={dayError} retry={props.retry} />}
              {!loading && !dayError && rows.length === 0 && (
                <tr><td colSpan={7} className={`${wholeRow} py-10 text-center text-slate-400`}>
                  {rights.roster
                    ? "No operators yet — add one with + Add Operator."
                    : "No operators on the roster yet. Ask the Plant In-Charge to add them."}
                </td></tr>
              )}
              {!loading && rows.map((r) => {
                const key = rowKey(r);
                const isEditing = editing === key;
                /* Not `isEditing && …` any more: the tablet's one-tap Mark
                   out never opens the row, and a refusal nobody can see is a
                   button that silently does nothing. Both paths clear this
                   before they try again. */
                const failed = rowError?.operatorId === key ? rowError.message : "";
                /* LAST NIGHT'S SHIFT, STILL AWAITING ITS OUT (7 Nov 2026): a
                   line of its own above the operator's line for this date. It
                   is the shift running, not unfinished attendance. */
                const night = !r.saved ? r.overnight : null;
                const nightEditing = editing === nightKey(r);
                const nightFailed = rowError?.operatorId === nightKey(r) ? rowError.message : "";
                /* The operator's band; the line open for entry has a shade of its own. */
                const band = isEditing ? openRow : (bands.get(r.operatorId) ?? "");
                const nightBand = nightEditing ? openRow : "bg-[#fffdf3]";
                return (
                  <Fragment key={key}>
                  {night && (
                    <>
                    <tr className={`${tr} ${nightBand}`}>
                      <td className={serialTd}>{serialNo(r)}</td>
                      <td className={nameTd}>
                        {r.operatorName}
                        <span className="block text-xs font-medium text-amber-700">Night shift from {dmy(night.date)}</span>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{linesLabel(night.lines)}</td>
                      <td className={timeTd}>
                        <span className="whitespace-nowrap">
                          {night.inTime}
                          <span className="ml-1.5 text-xs font-medium text-amber-700">{dmy(night.date)}</span>
                        </span>
                      </td>
                      <td className={timeTd}>
                        {nightEditing ? (
                          <div className="min-w-[8rem]">
                            <TimeInput value={draft.outTime} onChange={(v) => props.setDraft((d) => ({ ...d, outTime: v }))}
                              className={`${inp} w-24 ${outError ? "border-red-400 focus:border-red-400 focus:ring-red-100" : ""}`} />
                            {outError
                              ? <p role="alert" className="mt-1 text-xs font-medium text-red-600">{outError}</p>
                              : <p className="mt-1 text-xs text-gray-400">Out on {dmy(date)}{isToday ? `, up to ${now}` : ""}</p>}
                          </div>
                        ) : "-"}
                      </td>
                      <td className={`${td} font-medium tabular-nums text-slate-900`}>{nightEditing ? draftWorked : "-"}</td>
                      <td className={actionTd}>
                        {nightEditing ? (
                          <div className="flex justify-center gap-2 whitespace-nowrap">
                            <button type="button" className={plainBtn} onClick={props.cancel} disabled={saving}>Cancel</button>
                            <button type="button" className={editBtn} onClick={() => props.saveRow(nightKey(r))}
                              disabled={saving || !draft.outTime.trim() || Boolean(outError)}>
                              {saving ? "Saving…" : "Save"}
                            </button>
                          </div>
                        ) : lastNightOpen(r) ? (
                          /* The tablet: the Out-Time is stamped with the clock. */
                          <button type="button" className={editBtn} onClick={() => props.markOutLastNight(r)} disabled={saving}>
                            {saving ? "Saving…" : "Mark out now"}
                          </button>
                        ) : rights.anyDate ? (
                          /* The Plant In-Charge types it. */
                          <button type="button" className={enterBtn} onClick={() => props.startNightOut(r)} disabled={editing !== null}>
                            Enter Out-Time
                          </button>
                        ) : null}
                      </td>
                    </tr>
                    {nightFailed && (
                      <tr ref={rowErrorRef} className={nightBand}>
                        <td colSpan={7} className="px-4 pb-3">
                          <p role="alert" className={`${pinned} ${errorBox}`}>{nightFailed}</p>
                        </td>
                      </tr>
                    )}
                    </>
                  )}
                  {/* LEAVE (16 Dec 2026): each leave on the date is a line of
                      its own, in time order among the operator's shifts. */}
                  {r.leaveAbove.map((l) => <LeaveLine key={l.id} sNo={serialNo(r)} operatorName={r.operatorName} leave={l} />)}
                  {/* On leave all day and nothing entered: the leave is the
                      operator's whole line — no Enter, because the date takes
                      no attendance (the server refuses it too). */}
                  {!(r.onLeaveAllDay && !r.saved) && (
                  <>
                  <tr className={`${tr} ${band}`}>
                    <td className={serialTd}>{serialNo(r)}</td>
                    <td className={nameTd}>
                      {r.operatorName}
                      {!r.isActive && <span className="ml-2 text-xs font-normal text-slate-400">(off the roster)</span>}
                      {(r.shiftNo > 1 || manyShifts(r.operatorId)) && (
                        <span className="block text-xs font-normal text-slate-500">Shift {r.shiftNo}</span>
                      )}
                    </td>
                    <td className={`${td} ${isEditing ? "" : "whitespace-nowrap"}`}>
                      {isEditing ? (
                        <div className="flex flex-wrap gap-2">
                          {LINES.map((code) => (
                            <label key={code} className={lineChip(draft.lines.includes(code))}>
                              <input type="checkbox" checked={draft.lines.includes(code)}
                                onChange={() => props.toggleLine(code)} className="h-4 w-4 rounded border-gray-300" />
                              {LINE_LABELS[code]}
                            </label>
                          ))}
                        </div>
                      ) : linesLabel(r.lines)}
                    </td>
                    <td className={timeTd}>
                      {isEditing ? (
                        <div className="min-w-[7rem]">
                          <TimeInput value={draft.inTime} onChange={(v) => props.setDraft((d) => ({ ...d, inTime: v }))}
                            className={`${inp} w-24 ${inError ? "border-red-400 focus:border-red-400 focus:ring-red-100" : ""}`} />
                          {inError
                            ? <p role="alert" className="mt-1 min-w-[13rem] text-xs font-medium text-red-600">{inError}</p>
                            : clockRules
                              ? <p className="mt-1 text-xs text-gray-400">{earliestInTime(now)} or later</p>
                              : isToday
                                ? <p className="mt-1 text-xs text-gray-400">Up to {now}</p>
                                : <p className="mt-1 text-xs text-gray-400">Filling in {dmy(date)}</p>}
                        </div>
                      ) : (r.inTime || "-")}
                    </td>
                    {/* The Out-Time is stamped, never typed: it is the moment
                        the operator pressed it, so it cannot be back-dated and
                        cannot be set ahead. The server stamps it again from its
                        own clock, so this button is the convenience, not the
                        rule. The Plant In-Charge, and any earlier day, types
                        it instead — and the server refuses one still to come. */}
                    <td className={timeTd}>
                      {isEditing ? (
                        <div className="min-w-[8rem]">
                          {clockRules ? (
                            <>
                              <div className={`${inp} w-24 ${draft.outTime ? "font-medium text-gray-900" : "text-gray-400"}`}>
                                {draft.outTime || "—"}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-1.5">
                                <button type="button" className={btnGhost} onClick={props.markOut}>
                                  {draft.outTime ? "Update to now" : "Mark out now"}
                                </button>
                                {draft.outTime && (
                                  <button type="button" className={btnGhost} onClick={props.clearOut}>Clear</button>
                                )}
                              </div>
                              {outError && <p role="alert" className="mt-1 min-w-[13rem] text-xs font-medium text-red-600">{outError}</p>}
                            </>
                          ) : (
                            <>
                              <TimeInput value={draft.outTime} onChange={(v) => props.setDraft((d) => ({ ...d, outTime: v }))}
                                className={`${inp} w-24 ${outError ? "border-red-400 focus:border-red-400 focus:ring-red-100" : ""}`} />
                              {/* Out date (17 Nov 2026): only for a shift that ran
                                  on past the next morning — left empty, the date is
                                  read from the times, as before. */}
                              <label className="mt-1 block text-xs text-gray-500">
                                Out date
                                <input type="date" value={draft.outDate} min={date} max={todayStr()}
                                  onChange={(e) => props.setDraft((d) => ({ ...d, outDate: e.target.value }))}
                                  aria-label="Out date" className={`${inp} mt-0.5 w-36 py-1 text-xs`} />
                              </label>
                              {outError && <p role="alert" className="mt-1 min-w-[13rem] text-xs font-medium text-red-600">{outError}</p>}
                            </>
                          )}
                          {draftOutDate && (
                            <p className="mt-1 text-xs font-medium text-amber-700">
                              {dmy(draftOutDate)}{draftOutDate === shiftDate(date, 1) ? " (next day)" : ""}
                            </p>
                          )}
                        </div>
                      ) : r.outTime ? (
                        <span className="whitespace-nowrap">
                          {r.outTime}
                          {/* A shift that crossed midnight came out on the NEXT
                              date, and the hours already count it that way. */}
                          {r.outDate && r.outDate !== date && (
                            <span className="ml-1.5 text-xs font-medium text-amber-700">{dmy(r.outDate)}</span>
                          )}
                        </span>
                      ) : "-"}
                    </td>
                    <td className={`${td} font-medium tabular-nums text-slate-900`}>{isEditing ? draftWorked : r.worked}</td>
                    <td className={actionTd}>
                      {isEditing ? (
                        <div className="flex justify-center gap-2 whitespace-nowrap">
                          <button type="button" className={plainBtn} onClick={props.cancel} disabled={saving}>Cancel</button>
                          <button type="button" className={editBtn} onClick={() => props.saveRow(key)} disabled={saving || Boolean(inError) || Boolean(outError)}>
                            {saving ? "Saving…" : "Save"}
                          </button>
                        </div>
                      ) : r.blocked && !r.saved ? (
                        /* Yesterday is genuinely unfinished for this operator.
                           Nothing new may be entered for them until it is, and
                           the message says which day to go to — the date field
                           above is how to get there. */
                        <span role="alert" className="inline-block max-w-[16rem] text-center text-xs font-medium text-red-600">
                          {INCOMPLETE_PREVIOUS_DAY}
                          {r.blockedDate && <span className="block font-normal text-gray-500">({dmy(r.blockedDate)})</span>}
                        </span>
                      ) : night ? (
                        /* Still on last night's shift: its Out comes first. */
                        <span className="inline-block max-w-[14rem] text-center text-xs text-slate-500">Mark last night&rsquo;s shift out first.</span>
                      ) : rights.amendSaved || !r.saved ? (
                        <div className="flex flex-wrap justify-center gap-2">
                          <button type="button" className={r.saved ? editBtn : enterBtn} onClick={() => props.startEdit(r)}>
                            {r.saved && <PencilIcon />}
                            {r.saved ? "Edit" : "Enter"}
                          </button>
                          {r.canAddShift && (
                            <button type="button" className={plainBtn} onClick={() => props.addShift(r)} disabled={editing !== null}
                              title="The operator was called back: enter another shift on this date">
                              + Another shift
                            </button>
                          )}
                        </div>
                      ) : r.outTime ? (
                        /* Written, and marked out: the tablet's day with this
                           operator is over — unless they are called back for
                           another shift (7 Nov 2026). A correction is the
                           Plant In-Charge's, so there is no edit control. */
                        r.canAddShift ? (
                          <button type="button" className={plainBtn} onClick={() => props.addShift(r)} disabled={editing !== null}>
                            + Another shift
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Done</span>
                        )
                      ) : (
                        /* Written, not yet out. ONE TAP, no editor: stamping
                           the Out-Time is the other half of marking
                           attendance, not an edit of what is already there. */
                        <button type="button" className={editBtn} onClick={() => props.markOutRow(r)} disabled={saving}>
                          {saving ? "Saving…" : "Mark out now"}
                        </button>
                      )}
                    </td>
                  </tr>
                  {failed && (
                    <tr ref={rowErrorRef} className={band}>
                      <td colSpan={7} className="px-4 pb-3">
                        <p role="alert" className={`${pinned} ${errorBox}`}>{failed}</p>
                      </td>
                    </tr>
                  )}
                  </>
                  )}
                  {r.leaveBelow.map((l) => <LeaveLine key={l.id} sNo={serialNo(r)} operatorName={r.operatorName} leave={l} />)}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      </Card>
    </section>
  );
}

/**
 * A leave on the day's register (16 Dec 2026): who, the leave TYPE in words
 * and in its colour (the colour is never the only thing that says which), and
 * the hours — or "Full day" — with the time away, set apart from the Total
 * Working Hours column, which only ever counts In to Out. The reason and the
 * remarks stay in Leave Taken, which the line tablet does not show.
 */
function LeaveLine({ sNo, operatorName, leave: l }: { sNo: number | string; operatorName: string; leave: DayLeave }) {
  return (
    <tr className={tr} style={{ backgroundColor: `color-mix(in srgb, ${l.hue} 5%, white)` }}>
      <td className={serialTd} style={{ boxShadow: `inset 3px 0 0 ${l.hue}` }}>{sNo}</td>
      <td className={nameTd}>
        {operatorName}
        <span className="block text-xs font-medium" style={{ color: l.hue }}>{l.fullDay ? "On leave all day" : "On leave"}</span>
      </td>
      <td className={td} colSpan={4}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-sm font-semibold"
            style={{ color: l.hue, borderColor: `${l.hue}59`, backgroundColor: `${l.hue}14` }}>
            <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: l.hue }} />
            {l.leaveTypeLabel}
          </span>
          <span className="whitespace-nowrap font-semibold text-gray-900">{l.leaveTime.replace("–", " – ")}</span>
          {l.away && (
            <span className="whitespace-nowrap text-xs text-gray-500">{l.away} of leave · not counted in working hours</span>
          )}
        </div>
      </td>
      <td className={actionTd}>
        {l.fullDay
          ? <span className="inline-block max-w-[14rem] text-center text-xs text-gray-500">No attendance on this date.</span>
          : l.fromTime && l.toTime > l.fromTime && <span className="whitespace-nowrap text-xs text-gray-500">Mark in from {l.toTime}</span>}
      </td>
    </tr>
  );
}

/* ── 2. Leave Taken ────────────────────────────────────────────────── */

const emptyLeave = () => ({
  date: todayStr(), operatorId: "", leaveType: "", fromTime: "", toTime: "", reason: "", remarks: "",
  /** A full day, or part of it with its hours (16 Dec 2026). */
  span: "FULL" as LeaveSpanChoice,
});
type LeaveSpanChoice = "FULL" | "PART";
const LEAVE_SPANS: { value: LeaveSpanChoice; label: string }[] = [
  { value: "FULL", label: "Full day" },
  { value: "PART", label: "Part day" },
];

function LeaveTaken(props: {
  rows: LeaveRow[]; failed: boolean; retry: () => void;
  operators: Operator[]; operatorsFailed: boolean;
  call: (path: string, init?: RequestInit) => Promise<unknown>;
  onChanged: (rows: LeaveRow[], message: string) => void;
}) {
  const [form, setForm] = useState(emptyLeave);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* This card's own failures, said under its own buttons (as Downloads says
     its own), where the person who pressed Save or Remove is looking. */
  const [error, setError] = useState("");
  const active = props.operators.filter((o) => o.isActive || o.id === form.operatorId);
  const formRef = useRef<HTMLDivElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [error]);

  /* Edit fills the form above the register, which on a phone or a long list
     is out of sight: take the reader to it and put the cursor in it. */
  const edit = (r: LeaveRow) => {
    setEditingId(r.id);
    setForm({
      date: r.date, operatorId: r.operatorId, leaveType: r.leaveType, fromTime: r.fromTime, toTime: r.toTime, reason: r.reason, remarks: r.remarks,
      span: r.fromTime || r.toTime ? "PART" : "FULL",
    });
    setError("");
    formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    firstField.current?.focus({ preventScroll: true });
  };

  /* A part of the day needs both hours: the server's own rule
     (leaveTimeError), said here as they are typed. Empty boxes are asked for,
     not called wrong. */
  const part = form.span === "PART";
  const timesMissing = part && (!form.fromTime.trim() || !form.toTime.trim());
  const timeProblem = part && !timesMissing ? leaveTimeError(form.fromTime, form.toTime) : null;
  const away = part && !timesMissing && !timeProblem ? leaveMinutes({ fromTime: form.fromTime, toTime: form.toTime }) : null;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const { span, ...fields } = form;
      const next = await props.call(editingId ? `leave/${editingId}` : "leave", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        // A full day is sent as no hours at all, whatever the boxes held.
        body: JSON.stringify(span === "FULL" ? { ...fields, fromTime: "", toTime: "" } : fields),
      });
      props.onChanged(next as LeaveRow[], editingId ? "Leave record saved." : "Leave record added.");
      setForm(emptyLeave());
      setEditingId(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: LeaveRow) => {
    if (!window.confirm(`Remove ${r.operatorName}'s leave on ${dmy(r.date)}? It cannot be brought back.`)) return;
    setBusy(true);
    setError("");
    try {
      props.onChanged(await props.call(`leave/${r.id}`, { method: "DELETE" }) as LeaveRow[], "Leave record removed.");
      // The row open in the form is gone: nothing is left there to save.
      if (editingId === r.id) { setEditingId(null); setForm(emptyLeave()); }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <section>
      <Card className="sm:p-6">
        <SectionHead title="Leave Taken" icon={<LeaveIcon />} />
        <InfoNote className="mb-5">The leave an operator took, and whether they told anyone first. Shared with the other line&rsquo;s register.</InfoNote>
        {/* Three across on a wide screen (two on a tablet held upright): the
            Leave Time needs room for its choice and its two hours. */}
        <div ref={formRef} className="mb-5 grid scroll-mt-20 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <span className={label}>Date</span>
            <input ref={firstField} type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inp} />
          </div>
          <div>
            <span className={label}>Operator Name</span>
            <select value={form.operatorId} onChange={(e) => setForm({ ...form, operatorId: e.target.value })} className={inp}>
              <option value="">Select operator</option>
              {active.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {props.operatorsFailed && <p className="mt-1 text-xs font-medium text-red-600">The operator list could not be read. Reload the page to try again.</p>}
          </div>
          {/* Immediately after the operator, which is where it reads in the
              table below. Each option wears its own colour, and so does the
              closed box once one is picked: a browser that ignores styling on
              an <option> (Safari does) still shows the choice in its colour,
              and the WORDS say which it is either way. */}
          <div>
            <span className={label}>Leave Type</span>
            <select value={form.leaveType} onChange={(e) => setForm({ ...form, leaveType: e.target.value })}
              className={`${inp} ${form.leaveType ? "font-semibold" : ""}`}
              style={{ color: leaveTypeHue(form.leaveType) }}>
              <option value="" style={{ color: "#374151", fontWeight: 400 }}>Select leave type</option>
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t} style={{ color: LEAVE_TYPE_HUES[t], fontWeight: 600 }}>
                  {LEAVE_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          {/* A FULL DAY OR PART OF IT (16 Dec 2026). Part of the day takes
              its hours, From and To; the operator marks in once it has ended,
              and Daily Attendance shows the leave on their line either way. */}
          <div>
            <span className={label}>Leave Time</span>
            {/* One choice of two, as one segmented control: it fits beside
                the other fields on a tablet, and each half is a full-height
                touch target (globals.css sizes buttons under pointer: coarse). */}
            <div role="radiogroup" aria-label="Leave Time" className="flex w-full rounded-lg border border-gray-200 bg-white p-0.5">
              {LEAVE_SPANS.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={form.span === o.value}
                  onClick={() => setForm({ ...form, span: o.value })}
                  className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition ${
                    form.span === o.value ? "bg-[#27344f] font-medium text-white shadow-sm" : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"}`}>
                  {o.label}
                </button>
              ))}
            </div>
            {part && (
              <div className="mt-2 flex items-center gap-1.5">
                <TimeInput value={form.fromTime} onChange={(v) => setForm({ ...form, fromTime: v })}
                  aria-label="Leave from" className={`${inp} px-2 ${timeProblem ? "border-red-400" : ""}`} />
                <span className="text-sm text-gray-400">to</span>
                <TimeInput value={form.toTime} onChange={(v) => setForm({ ...form, toTime: v })}
                  aria-label="Leave to" className={`${inp} px-2 ${timeProblem ? "border-red-400" : ""}`} />
              </div>
            )}
            {timeProblem
              ? <p role="alert" className="mt-1 text-xs font-medium text-red-600">{timeProblem}</p>
              : <p className="mt-1 text-xs text-gray-400">
                  {!part
                    ? "No attendance can be entered for this date."
                    : away !== null
                      ? `${minutesLabel(away)} of leave${form.toTime < form.fromTime ? ", ending the next morning" : ""}. The operator marks in after it ends.`
                      : "From and To, e.g. 06:00 to 10:00. The operator marks in after it ends."}
                </p>}
          </div>
          <div>
            <span className={label}>Leave Reason</span>
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={inp} />
          </div>
          <div>
            <span className={label}>Remarks</span>
            <input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} className={inp} />
          </div>
        </div>
        <div className="mb-5">
          <div className="flex gap-2">
            {/* The type is as required as the operator: an absence is either
                excused or it is not, and the server refuses a record that
                cannot say which. */}
            <button type="button" className={navyBtn} disabled={busy || !form.operatorId || !form.leaveType || timesMissing || Boolean(timeProblem)} onClick={submit}>
              {editingId ? "Save changes" : "Add leave record"}
            </button>
            {editingId && (
              <button type="button" className={btnGhost} onClick={() => { setEditingId(null); setForm(emptyLeave()); setError(""); }}>Cancel</button>
            )}
          </div>
          {error && <p ref={errorRef} role="alert" className={`mt-3 ${errorBox}`}>{error}</p>}
        </div>

        <TableFrame>
          <table className={`${table} min-w-[52rem]`}>
            <thead>
              <tr>
                {["Date", "S.No.", "Operator Name", "Leave Type", "Leave Time", "Leave Reason", "Remarks", "Action"].map((h, i, a) => (
                  <th key={h} scope="col"
                    className={h === "S.No." ? th("center", false) : i === a.length - 1 ? `${th("center")} ${pinAction}` : th()}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.failed ? (
                <UnreadRow cols={8} message={UNREAD} retry={props.retry} />
              ) : props.rows.length === 0 ? (
                <tr><td colSpan={8} className={`${wholeRow} py-10 text-center text-slate-400`}>No leave records yet.</td></tr>
              ) : props.rows.map((r, i) => (
                <tr key={r.id} className={`${tr} ${bandOf(i)}`}>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>{dmy(r.date)}</td>
                  <td className={serialTd}>{r.serial}</td>
                  <td className={nameTd}>{r.operatorName}</td>
                  {/* In its own colour, and in words — a reader with no colour
                      vision loses nothing. */}
                  <td className={`${td} whitespace-nowrap`}>
                    {r.leaveTypeLabel
                      ? <span className="font-semibold" style={{ color: leaveTypeHue(r.leaveType) }}>{r.leaveTypeLabel}</span>
                      : "-"}
                  </td>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>{r.leaveTime}</td>
                  <td className={td}>{r.reason || "-"}</td>
                  <td className={td}>{r.remarks || "-"}</td>
                  <td className={actionTd}>
                    <div className="flex justify-center gap-2 whitespace-nowrap">
                      <button type="button" className={editBtn} onClick={() => edit(r)}><PencilIcon />Edit</button>
                      <button type="button" className={removeBtn} disabled={busy} onClick={() => void remove(r)}>Remove</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </Card>
    </section>
  );
}

/* ── 3. Downloads ──────────────────────────────────────────────────── */

/** How a column of the results is set out: short figures centred, the operator
 *  in strong text, and the two free-text columns given room to be read. Every
 *  other column is plain and stays on one line. */
const resultCell = (column: string): string =>
  ["S.No.", "In-Time", "Out-Time", "Total Working Hours"].includes(column) ? "whitespace-nowrap text-center tabular-nums"
    : column === "Operator Name" ? "whitespace-nowrap font-semibold text-gray-900"
      : column === "Leave Reason" || column === "Remarks" ? "min-w-[12rem] break-words"
        : column === "Leave Type" ? "whitespace-nowrap font-semibold" : "whitespace-nowrap";
/** Its heading, navy as the registers above: over the column as the column is
 *  set, in capitals but the S.No., on one line but for the long one, which may
 *  take two so that a tablet on its side shows them all. */
const resultHead = (column: string): string =>
  `${navyHead} ${resultCell(column).includes("text-center") ? "text-center" : "text-left"} ${column === "S.No." ? "" : "uppercase"} ${column === "Total Working Hours" ? "" : "whitespace-nowrap"}`;

function Downloads({ api, operators, operatorsFailed }: { api: string; operators: Operator[]; operatorsFailed: boolean }) {
  const [type, setType] = useState<RecordType>("ATTENDANCE");
  const [operatorId, setOperatorId] = useState("");
  const [period, setPeriod] = useState<PeriodMode>("DATE");
  const [date, setDate] = useState(todayStr);
  const [from, setFrom] = useState(todayStr);
  const [to, setTo] = useState(todayStr);
  const [month, setMonth] = useState(thisMonth);
  const [result, setResult] = useState<{
    columns: string[];
    rows: Record<string, string | number>[];
    description: string;
    /** Set for one operator's attendance: the Sum of Total Working Hours. */
    sumOfHours?: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /* The filters, as the query string both the table and the sheet are asked
     for. One function, so the download is exactly the table on screen. */
  const query = useMemo(() => {
    const q = new URLSearchParams({ type, period });
    if (operatorId) q.set("operatorId", operatorId);
    if (period === "DATE") q.set("date", date);
    if (period === "RANGE") { q.set("from", from); q.set("to", to); }
    if (period === "MONTH") q.set("month", month);
    return q.toString();
  }, [type, operatorId, period, date, from, to, month]);

  const show = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${api}/records?${query}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Could not read those records.");
      setResult(await res.json());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <Card className="sm:p-6">
        <SectionHead title="Downloads" icon={<DownloadIcon />} />
        <InfoNote className="mb-5">Filter the register, read it here, then take the same rows as a spreadsheet.</InfoNote>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className={label}>Record Type</span>
            <select value={type} onChange={(e) => setType(e.target.value as RecordType)} className={inp}>
              {RECORD_TYPES.map((t) => <option key={t} value={t}>{RECORD_TYPE_LABELS[t]}</option>)}
            </select>
          </div>
          <div>
            <span className={label}>Operator Name</span>
            <select value={operatorId} onChange={(e) => setOperatorId(e.target.value)} className={inp}>
              <option value="">All operators</option>
              {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {operatorsFailed && <p className="mt-1 text-xs font-medium text-red-600">The operator list could not be read; All operators still works.</p>}
          </div>
          <div>
            <span className={label}>Period</span>
            <select value={period} onChange={(e) => setPeriod(e.target.value as PeriodMode)} className={inp}>
              {PERIOD_MODES.map((m) => <option key={m} value={m}>{PERIOD_LABELS[m]}</option>)}
            </select>
          </div>
          {period === "DATE" && (
            <div><span className={label}>Date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inp} /></div>
          )}
          {period === "MONTH" && (
            <div><span className={label}>Month</span>
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inp} /></div>
          )}
          {period === "RANGE" && (
            <>
              <div><span className={label}>From</span>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inp} /></div>
              <div><span className={label}>To</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inp} /></div>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={navyBtn} onClick={show} disabled={busy}>
            {busy ? "Reading…" : "Show results"}
          </button>
          <a href={`${api}/export?${query}`} className={`inline-flex items-center ${btnGhost}`}>Download Excel</a>
        </div>
        {error && <p className={`mt-3 ${errorBox}`}>{error}</p>}

        {result && (
          <div className="mt-6">
            <p className="mb-2 text-sm text-gray-500">
              <span className="font-medium text-gray-800">{result.rows.length}</span>
              {result.rows.length === 1 ? " record" : " records"} · {result.description}
            </p>
            <TableFrame>
              <table className={`${table} min-w-[42rem]`}>
                <thead>
                  <tr>{result.columns.map((c) => <th key={c} scope="col" className={resultHead(c)}>{c}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.length === 0 ? (
                    <tr><td colSpan={result.columns.length} className={`${bodyCell} !py-10 text-center text-gray-500`}>
                      Nothing matches those filters.
                    </td></tr>
                  ) : result.rows.map((r, i) => (
                    <tr key={i} className={`${tr} ${bandOf(i)}`}>
                      {/* Dates read dd/mm/yyyy on screen, as everywhere in the
                          ERP (dmy); the sheet keeps the sortable yyyy-mm-dd. */}
                      {/* The one column that carries a colour carries it here
                          too — the same green and red as the register above. */}
                      {result.columns.map((c) => (
                        <td key={c}
                          className={`${bodyCell} ${recordLine} ${resultCell(c)}`}
                          style={c === "Leave Type" ? { color: leaveTypeHue(r[c]) } : undefined}>
                          {c === "Date" ? dmy(String(r[c] ?? "")) : String(r[c] ?? "") || "-"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {/* One operator's attendance: the Sum of Total Working Hours of
                    every record shown, under the table — the same line the
                    downloaded sheet ends with (7 Nov 2026). */}
                {result.sumOfHours != null && (
                  <tfoot>
                    <tr>
                      <td colSpan={result.columns.length - 1} className={footCell}>{SUM_OF_HOURS_LABEL}</td>
                      <td className={`${footCell} text-center tabular-nums`} data-sum-of-hours>{result.sumOfHours}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </TableFrame>
          </div>
        )}
      </Card>
    </section>
  );
}

/** A register's row when its read failed: what went wrong, and a way to ask
 *  again — never the empty-register sentence. */
function UnreadRow({ cols, message, retry }: { cols: number; message: string; retry: () => void }) {
  return (
    <tr>
      <td colSpan={cols} className={`${wholeRow} py-8`}>
        <div className={`${pinned} text-center`}>
          <p role="alert" className="text-sm text-red-700">{message}</p>
          <button type="button" className={`mt-3 ${btnGhost}`} onClick={retry}>Try again</button>
        </div>
      </td>
    </tr>
  );
}

/** A register's title and its icon, at the head of its card — the page's <h1>
 *  is the module page's own (app/robo/attendance, app/chromia/attendance). */
function SectionHead({ title, icon }: { title: string; icon: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3 text-[#1c2540]">
      {icon}
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
    </div>
  );
}

/** A card's note — what the register is and how it is kept — in a pale blue
 *  box with an "i". */
function InfoNote({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-start gap-3 rounded-xl border border-blue-100 bg-[#edf2fc] px-4 py-3 ${className}`}>
      <InfoIcon />
      <p className="max-w-3xl text-[13px] leading-relaxed text-slate-700">{children}</p>
    </div>
  );
}

/* ── The page's icons ─────────────────────────────────────────────────
   Drawn here: the ERP carries no icon library, and six small shapes do not
   need one. Each is decoration (aria-hidden); the words beside it say what
   it is. */
const outline = { "aria-hidden": true, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6 } as const;

function CalendarIcon({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg {...outline} className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
    </svg>
  );
}

function LeaveIcon() {
  return (
    <svg {...outline} className="h-7 w-7">
      <path strokeLinecap="round" strokeLinejoin="round" d="M22 10.5h-6m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM4 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 10.374 21c-2.331 0-4.512-.645-6.374-1.766Z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg {...outline} className="h-7 w-7">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-5 w-5 shrink-0 text-blue-600">
      <circle cx="10" cy="10" r="9" fill="currentColor" />
      <circle cx="10" cy="6.2" r="1.2" fill="white" />
      <rect x="9.1" y="8.6" width="1.8" height="6" rx="0.9" fill="white" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 shrink-0">
      <path d="M2.695 14.763l-1.262 3.154a.5.5 0 00.65.65l3.155-1.262a4 4 0 001.343-.885L17.5 5.5a2.121 2.121 0 00-3-3L3.58 13.42a4 4 0 00-.885 1.343z" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="pointer-events-none h-5 w-5 shrink-0 text-slate-500">
      <path fillRule="evenodd" clipRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" />
    </svg>
  );
}
