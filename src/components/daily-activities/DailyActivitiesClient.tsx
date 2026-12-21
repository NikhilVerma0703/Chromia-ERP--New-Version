"use client";
/**
 * Daily Activities — the SAME screen in both ERPs (19 Dec 2026).
 *
 * One component, rendered by /robo/daily-activities and
 * /chromia/daily-activities over one set of tables, as Attendance is: what is
 * entered through one is what the other shows. This file is the SAME in both
 * repositories.
 *
 * Every operator on the Attendance roster, in its own order, for the plant's
 * today, with the shifts whose In-Time is on that date (owner, 21 Dec 2026). A
 * night shift stays on the date it began; the next day it is listed apart,
 * under the table, where the line tablet enters the hours after midnight and
 * no more. Line, In-Time and Out-Time are read from Attendance and are never
 * fields here. Each
 * operator's shift is divided into a few activities, entered whenever it suits
 * them; every time is worked out and checked by lib/daily-activities, the same
 * functions the API refuses a save with.
 *
 * THE OPERATOR LIST IS ATTENDANCE'S. The Plant In-Charge and above may keep it
 * from here too (+ Add Operator, 19 Dec 2026): the same panel as in Attendance,
 * sent to the same API, so there is one list however it is added to.
 *
 * ONE TABLE AT EVERY WIDTH (owner, 19 Dec 2026). Eight columns that are never
 * squeezed: a screen too narrow for them scrolls the table sideways, with the
 * operator's name pinned so it is always clear whose row it is. The entry
 * under a row does not scroll with it. The look is components/RegisterTable's,
 * in neutral greys, with roomy rows and the names large (owner, 21 Dec 2026).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Card } from "@/components/ui";
import { Toast } from "@/components/Toast";
import { TableFrame, band, bodyCell, headCell, recordLine, roomyCell, table } from "@/components/RegisterTable";
import { OperatorManager, type Operator } from "@/components/attendance/OperatorManager";
import { ActivityDownloads } from "@/components/daily-activities/ActivityDownloads";
import { btnGhost, btnPrimary, dmy, errorBox, inp, lbl, noteBox } from "@/components/commercial/invoices/ui";
import type { PlantRights } from "@/lib/plantAccess";
import {
  ACTIVITIES_MAX, CHANGED_ELSEWHERE, DESCRIPTION_MAX, REMARKS_MAX, TODAY_ONLY,
  afterMidnightProblem, maskClock, midnightLock, problemSentence, readClock, readTimeline, toEdit, withTimeTo,
  type ActivityField, type ActivityItem, type Timeline, type TimelineEntry,
} from "@/lib/daily-activities/activities";

/* ── What the API sends (lib/daily-activities/server.ts, page) ─────── */

interface Shift {
  date: string; today: string; shiftNo: number;
  /** "Robo", "Chromia", "Robo + Chromia" or "-". */
  line: string;
  inTime: string; outTime: string; outDate: string;
  activities: ActivityItem[];
}
interface Day { date: string; version: number; remarks: string; onLeaveAllDay: boolean; shifts: Shift[] }
interface Row { operatorId: string; operatorName: string; isActive: boolean; days: Day[] }
/** `date`: the page's date; `today`: the plant's (IST), which the In-Charge's
 *  date picker stops at. `nights`: the day before's shifts that ran past
 *  midnight into `date`, each on its own date's record. */
interface Page { date: string; today: string; rows: Row[]; nights: Row[] }

/* ── What is being typed ───────────────────────────────────────────── */

/** An empty time is the automatic one (ActivityItem). */
interface Draft { id: number; description: string; fromTime: string; toTime: string; /** withTimeTo's. */ typedFrom?: string }
interface Editing {
  operatorId: string; date: string;
  /** The save this was opened on: the API refuses a later one's overwriting. */
  version: number;
  shifts: Record<number, Draft[]>;
  remarks: string;
}

/** The open entry outlives the page, so going to Attendance to mark the Out-Time
 *  and coming back finds it as it was left. Save and Cancel end it. */
let kept: Editing | null = null;
/** Likewise the earlier date an In-Charge picked; null follows today. */
let keptDate: string | null = null;

let lastId = 0;
const blank = (): Draft => ({ id: ++lastId, description: "", fromTime: "", toTime: "" });

/* ── The table's look (components/RegisterTable has the rest) ──────── */

/* Kept in sight while the rest scrolls under them: the operator's name always,
   and where there is room (36rem, a tablet on its side) the S.No. beside it and
   the Action at the right, so Edit is always within reach. */
const pinNo = "[@container_(min-width:36rem)]:sticky left-0 z-[1]";
const pinName = "sticky left-0 z-[1] [@container_(min-width:36rem)]:left-12 group-data-[scrolled]/frame:shadow-[6px_0_8px_-6px_rgba(15,23,42,0.18)]";
const pinAction = "[@container_(min-width:36rem)]:sticky right-0 z-[1] border-l [@container_(min-width:36rem)]:group-data-[more]/frame:shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.18)]";
const centred = "!px-1.5 text-center";

/** The columns. Today's Activities has no width of its own: it takes all that
 *  the others leave. Action draws the line on its left, being pinned. */
const COLUMNS: { label: string; look: string }[] = [
  { label: "S.No.", look: `w-12 ${centred} ${pinNo}` },
  { label: "Operator Name", look: `w-44 ${pinName}` },
  { label: "Line", look: "w-24" },
  { label: "In-Time", look: `w-[4.75rem] ${centred}` },
  { label: "Out-Time", look: `w-[5.5rem] ${centred}` },
  { label: "Today’s Activities", look: "" },
  { label: "Output / Productivity", look: "w-36 !border-r-0" },
  { label: "Action", look: `w-[5.5rem] ${centred} ${pinAction} border-l-slate-300` },
];
/** Never narrower than this; a screen that is scrolls. */
const atLeast = "min-w-[58rem]";

const time = "whitespace-nowrap text-[15px] font-semibold tabular-nums text-slate-900";
const none = <span className="text-slate-400">-</span>;
const button = "inline-flex items-center justify-center whitespace-nowrap rounded-lg border text-[13px] font-semibold transition disabled:opacity-40";
const btnAdd = `${button} border-dashed border-slate-300 bg-white px-3 py-1.5 text-slate-700 enabled:hover:border-slate-400 enabled:hover:bg-slate-50 enabled:hover:text-slate-900`;
const btnEdit = `${button} border-slate-300 bg-white px-4 py-1.5 text-slate-800 shadow-sm enabled:hover:border-slate-400 enabled:hover:bg-slate-50`;
const badge = "inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium";

/** There is a shift to enter on, or — its In-Time taken back in Attendance —
 *  something on record to take off. */
const canEdit = (day: Day) => day.remarks !== "" || day.shifts.some((s) => s.inTime || s.activities.length > 0);

/* Nothing typed is lost by either: the entry stays open until it is saved. */
const NO_CONNECTION = "The ERP could not be reached. Check the connection, then try again.";
const SIGNED_OUT = "Your login has ended. Sign in again in another tab, then try again here.";

/** Asks one of the two APIs, or throws the sentence to show. */
async function request(url: string, init: RequestInit | undefined, unread: string) {
  // Half a minute is a dead connection: Save must not stay at "Saving…".
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout?.(30_000), ...init }).catch(() => null);
  if (!res) throw new Error(NO_CONNECTION);
  // A login that has run out is answered with the sign-in page.
  if (res.status === 401 || res.redirected) throw new Error(SIGNED_OUT);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || (init ? "That did not save. Please try again." : unread));
  }
  return res.json();
}

export function DailyActivitiesClient({ api, attendance, rights }: {
  /** This module's door: "/api/robo/daily-activities" or
   *  "/api/chromia/daily-activities". Only the gate differs; the data is one. */
  api: string;
  /** The same module's Attendance door: the operator list is kept through it. */
  attendance: string;
  /** What this login may do, read on the server from the session and handed
   *  down, as for Attendance. */
  rights: PlantRights;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<Editing | null>(() => kept);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  /** Why an open entry was closed. Stays until the next one is opened. */
  const [notice, setNotice] = useState("");
  /** The operator list is open, behind + Add Operator. */
  const [managing, setManaging] = useState(false);
  const [toast, setToast] = useState({ n: 0, text: "" });
  const say = useCallback((text: string) => setToast((t) => ({ n: t.n + 1, text })), []);
  /* THE DATE. The tablet has today and no other day: it is never sent a date,
     and the server refuses one (ONLY_TODAY), as in Attendance. The Plant
     In-Charge and above (rights.anyDate) may pick any date up to today. */
  const [chosen, setChosen] = useState<string | null>(() => (rights.anyDate ? keptDate : null));
  const chosenRef = useRef(chosen);
  useEffect(() => { chosenRef.current = keptDate = chosen; }, [chosen]);
  /** The plant's today, kept while a page for another date is on its way. */
  const [plantToday, setPlantToday] = useState("");

  const call = useCallback((init?: RequestInit): Promise<Page> =>
    request(`${api}/day${!init && chosenRef.current ? `?date=${chosenRef.current}` : ""}`, init, "The activities could not be read. Please try again."), [api]);

  // The latest of each, for the timer below.
  const shown = useRef<Page | null>(null);
  const open = useRef<Editing | null>(null);
  useEffect(() => { open.current = kept = editing; }, [editing]);
  /** When Save or Cancel last closed an entry (startEdit). */
  const closedAt = useRef(-Infinity);

  /** Puts a page on screen. At midnight the page moves to the new day; a shift
   *  still running goes with it, and an open entry that does not is closed. */
  const show = useCallback((next: Page) => {
    const before = shown.current;
    shown.current = next;
    setPage(next);
    setPlantToday(next.today);
    setLoadError("");
    if (before && before.date !== next.date && !chosenRef.current) say(`A new day has started. The page now shows ${dmy(next.date)}.`);
    const o = open.current;
    if (o && ![...next.rows, ...next.nights].some((r) => r.operatorId === o.operatorId && r.days.some((d) => d.date === o.date && canEdit(d)))) {
      setEditing(null);
      setSaveError("");
      setNotice("The open entry was closed without saving: its shift is no longer on this page.");
    }
  }, [say]);

  /* Only the latest read lands: one that was already on its way when a save
     answered must not put the page back to before it. */
  const reads = useRef(0);
  const load = useCallback(async () => {
    const mine = ++reads.current;
    try {
      const next = await call();
      if (mine === reads.current) show(next);
      return next;
    } catch (e) {
      // A page already on screen stays, and says it may be out of date.
      if (mine === reads.current) setLoadError((e as Error).message);
      return null;
    }
  }, [call, show]);

  /* KEPT FRESH, so an In-Time marked in Attendance, or an activity entered on
     the other ERP, is here without a reload: every 20 seconds while the page
     is being looked at, and at once when it comes back into view. What is
     being typed is never touched by it. */
  useEffect(() => {
    void load();
    const look = () => { if (document.visibilityState === "visible") void load(); };
    const t = setInterval(look, 20_000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [load]);

  /** Opens an operator's date. `addTo`: the shift a new activity is added to. */
  const startEdit = (row: Row, day: Day, addTo?: number) => {
    /* The second tap of a double tap on Save or Cancel: by then the entry has
       closed and some row's Edit is under the finger. */
    if (performance.now() - closedAt.current < 500) return;
    const shifts: Editing["shifts"] = {};
    for (const s of day.shifts) {
      if (!s.inTime && s.activities.length === 0) continue;
      shifts[s.shiftNo] = toEdit(s.activities).map((a) => ({ ...a, id: ++lastId }));
      if (s.shiftNo === addTo) shifts[s.shiftNo]?.push(blank());
    }
    setEditing({ operatorId: row.operatorId, date: day.date, version: day.version, shifts, remarks: day.remarks });
    setSaveError("");
    setNotice("");
  };

  /* One save at a time: "saving" disables the buttons only from the next
     render, so a quick double tap could otherwise send it twice. */
  const saveLock = useRef(false);
  const save = async (row: Row) => {
    if (!editing || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError("");
    try {
      reads.current += 1; // a read already on its way is older than this save
      const next = await call({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operatorId: editing.operatorId, date: editing.date, version: editing.version, remarks: editing.remarks,
          // The page it was saved from, to be answered with: an In-Charge's earlier date.
          page: chosenRef.current ?? undefined,
          shifts: Object.entries(editing.shifts).map(([shiftNo, activities]) => ({
            shiftNo: Number(shiftNo),
            activities: activities.map(({ description, fromTime, toTime }) => ({ description, fromTime, toTime })),
          })),
        }),
      });
      reads.current += 1; // and so is one that began while it was being saved
      open.current = kept = null;
      closedAt.current = performance.now();
      setEditing(null);
      show(next);
      say(`Saved for ${row.operatorName}.`);
    } catch (e) {
      const { message } = e as Error;
      setSaveError(message);
      if (message === TODAY_ONLY) void load(); // midnight has passed
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  /** The In-Charge's date picker. Today goes back to following the calendar. */
  const pick = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || editing || (plantToday && value > plantToday)) return;
    const next = value === plantToday ? null : value;
    if (next === chosenRef.current) return;
    chosenRef.current = next;
    setChosen(next);
    shown.current = null; // a date picked is not "a new day has started"
    setPage(null);
    setLoadError("");
    setNotice("");
    void load();
  };
  const earlier = rights.anyDate && chosen !== null;

  /** After somebody else's save: what is on record now, opened again. */
  const showLatest = async () => {
    const was = editing;
    const next = await load();
    if (!next) say("The latest could not be read. Please try again.");
    const row = [...(next?.rows ?? []), ...(next?.nights ?? [])].find((r) => r.operatorId === was?.operatorId && r.days.some((d) => d.date === was?.date));
    const day = row?.days.find((d) => d.date === was?.date);
    if (row && day && canEdit(day)) startEdit(row, day);
  };

  /** The column headings. Today's Activities is just Activities on another
   *  date's page and on last night's shifts. */
  const head = (other: boolean) => (
    <thead>
      <tr>
        {COLUMNS.map((c) => (
          <th key={c.label} scope="col" className={`${headCell} ${c.look}`}>
            {c.label === "Today’s Activities" && other ? "Activities" : c.label}
          </th>
        ))}
      </tr>
    </thead>
  );

  /** The operators' rows. `night`: last night's shifts, which the line tablet
   *  may enter after midnight only (afterMidnightProblem). */
  const operatorRows = (list: readonly Row[], night: boolean) => list.map((row, i) => (
    <OperatorRows
      key={row.operatorId} row={row} sNo={i + 1} today={page?.date ?? ""}
      editing={editing?.operatorId === row.operatorId ? editing : null} busy={editing !== null}
      startEdit={(day, addTo) => startEdit(row, day, addTo)}
      editor={(day) => editing && (
        <Editor
          row={row} day={day} editing={editing} change={setEditing} saving={saving} error={saveError}
          afterMidnight={night && !rights.anyDate}
          showLatest={saveError === CHANGED_ELSEWHERE ? () => void showLatest() : null}
          cancel={() => { closedAt.current = performance.now(); setEditing(null); setSaveError(""); }} save={() => void save(row)}
        />
      )}
    />
  ));

  return (
    /* data-no-swipe while an entry is open: a sideways drag anywhere on the
       table must not turn the Chromia page (lib/chromia/swipe-nav.ts). */
    <div data-no-swipe={editing ? "" : undefined} className="space-y-6">
      <Toast trigger={toast.n} text={toast.text} />
      <Card>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <p className="max-w-2xl text-sm text-gray-500 xl:flex-1">
            Line, In-Time and Out-Time come from Attendance; a shift belongs to the date of its In-Time. Divide the shift
            into its main activities, at any time of the day: the first starts at the In-Time, and the last ends at the
            Out-Time.
          </p>
          <div className="flex w-full flex-wrap items-end justify-between gap-3 xl:w-auto">
            <div className="w-full sm:w-56">
              {/* THE TABLET SHOWS TODAY AND ONLY TODAY, so it shows the date
                  rather than offering it, as Attendance does. The In-Charge has
                  the picker, held while an entry is open: what is typed is for
                  the date it was opened on. */}
              {rights.anyDate ? (
                <>
                  <label htmlFor="activities-date" className={lbl}>Date</label>
                  <input
                    id="activities-date" type="date" value={chosen ?? page?.date ?? ""} max={plantToday || undefined}
                    onChange={(e) => pick(e.target.value)} disabled={editing !== null || saving} className={inp}
                    title={editing ? "Save or cancel the open entry first." : undefined}
                  />
                  {earlier && (
                    <button type="button" onClick={() => pick(plantToday)} disabled={editing !== null}
                      className="tap-area mt-1 min-h-0 text-xs font-semibold text-brand hover:underline disabled:opacity-40">
                      Back to today
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span className={lbl}>Date</span>
                  <div className={`${inp} font-medium text-gray-900`}>
                    {page ? dmy(page.date) : "…"}<span className="ml-2 text-xs font-normal text-gray-400">today</span>
                  </div>
                </>
              )}
            </div>
            {rights.roster && (
              <button type="button" onClick={() => setManaging((v) => !v)} className={btnGhost}>
                {managing ? "Done" : "+ Add Operator"}
              </button>
            )}
          </div>
        </div>

        {rights.roster && managing && <Operators attendance={attendance} say={say} reload={load} />}

        {earlier && page && (
          <p className={`mb-4 ${noteBox}`}>
            {dmy(page.date)}, an earlier date. Activities and the Output / Productivity can be added and corrected here, under the same rules;
            the Line and the times still come from Attendance.
          </p>
        )}
        {notice && <p role="alert" className={`mb-4 ${noteBox}`}>{notice}</p>}
        {page && loadError && <p role="status" className={`mb-4 ${noteBox}`}>This page may be out of date. {loadError}</p>}
        <TableFrame edge="[@container_(min-width:36rem)]:hidden">
          <table className={`${table} table-fixed ${atLeast}`}>
            {head(page !== null && page.date !== page.today)}
            {!page ? (
              <tbody>
                <tr>
                  <td colSpan={COLUMNS.length} className={`${bodyCell} !py-10 text-center text-gray-500`}>
                    {loadError ? (
                      <span role="alert" className="inline-flex flex-wrap items-center justify-center gap-3 text-red-600">
                        {loadError}
                        <button type="button" className={btnAdd} onClick={() => void load()}>Try again</button>
                      </span>
                    ) : "Loading…"}
                  </td>
                </tr>
              </tbody>
            ) : page.rows.length === 0 ? (
              <tbody>
                <tr><td colSpan={COLUMNS.length} className={`${bodyCell} !py-10 text-center text-gray-500`}>
                  {rights.roster
                    ? "No operators yet — add one with + Add Operator."
                    : "No operators on the roster yet. Ask the Plant In-Charge to add them."}
                </td></tr>
              </tbody>
            ) : operatorRows(page.rows, false)}
          </table>
        </TableFrame>

        {/* LAST NIGHT'S SHIFTS (owner, 21 Dec 2026): begun the day before and
            run past midnight. Not in the table above, which is this date's; on
            the record of the date they began, where they are shown in full. */}
        {page && page.nights.length > 0 && (
          <section className="mt-6 space-y-3" aria-labelledby="night-shifts">
            <div>
              <h3 id="night-shifts" className="text-base font-semibold text-slate-900">
                Night shifts from {dmy(page.nights[0]?.days[0]?.date ?? "")}
              </h3>
              <p className="mt-0.5 text-sm text-gray-500">
                Begun on {dmy(page.nights[0]?.days[0]?.date ?? "")} and run past midnight; they stay on that date&rsquo;s record.
                {rights.anyDate ? "" : " Enter the hours after midnight here."}
              </p>
            </div>
            <TableFrame edge="[@container_(min-width:36rem)]:hidden">
              <table className={`${table} table-fixed ${atLeast}`}>
                {head(true)}
                {operatorRows(page.nights, true)}
              </table>
            </TableFrame>
          </section>
        )}
      </Card>
      {/* The Plant In-Charge's and above only; the API refuses the tablet. */}
      {rights.downloads && plantToday && <ActivityDownloads api={api} attendance={attendance} today={plantToday} />}
    </div>
  );
}

/* ── The operator list ─────────────────────────────────────────────── */

/** + Add Operator, as Attendance has it. The table is read again after every
 *  change, so a new operator is its last row at once. */
function Operators({ attendance, say, reload }: { attendance: string; say: (text: string) => void; reload: () => Promise<unknown> }) {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  /** A sentence to be read, not glanced at: it stays until the next change. */
  const [notice, setNotice] = useState("");
  const call = useCallback((path: string, init?: RequestInit) =>
    request(`${attendance}/${path}`, init, "The operator list could not be read."), [attendance]);
  const list = useCallback(async () => {
    try { setOperators(await call("operators")); setFailed(false); }
    catch { setFailed(true); }
  }, [call]);
  useEffect(() => { void list(); }, [list]);
  return (
    <>
      {error && <p role="alert" className={`mb-4 ${errorBox}`}>{error}</p>}
      {notice && <p className={`mb-4 ${noteBox}`}>{notice}</p>}
      <OperatorManager
        operators={operators} failed={failed} call={call} setError={setError}
        onChanged={async (message, note) => {
          setNotice(note ? message : "");
          if (!note) say(message);
          await Promise.all([list(), reload()]);
        }}
      />
    </>
  );
}

/* ── One operator ──────────────────────────────────────────────────── */

/**
 * An operator's row — one for nearly everyone. It has a part per shift: an
 * operator called back the same day has two. They share the S.No., the one
 * Output / Productivity and the one Edit of the date's record.
 */
function OperatorRows({ row, sNo, today, editing, busy, startEdit, editor }: {
  row: Row; sNo: number; today: string;
  editing: Editing | null;
  /** An entry is open somewhere on the page: no second one is started. */
  busy: boolean;
  startEdit: (day: Day, addTo?: number) => void;
  editor: (day: Day) => ReactNode;
}) {
  const parts = row.days.flatMap((day) =>
    (day.shifts.length ? day.shifts : [null]).map((shift, n) => ({ day, shift, firstOfDay: n === 0, ofDay: Math.max(day.shifts.length, 1) })));
  const open = editing ? row.days.find((d) => d.date === editing.date) : undefined;

  /* The entry is taller than its row: once it closes, the row it was for is
     brought back into view. */
  const rows = useRef<HTMLTableSectionElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) rows.current?.scrollIntoView({ block: "nearest" });
    wasOpen.current = Boolean(open);
  }, [open]);

  return (
    <tbody ref={rows} className={open ? "bg-slate-100" : band(sNo - 1)}>
      {parts.map(({ day, shift, firstOfDay, ofDay }, p) => {
        const isOpen = open?.date === day.date;
        const about = ofDay > 1 ? `Shift ${shift?.shiftNo}` : "";
        const whose = `${row.operatorName}${day.date !== today ? `, ${dmy(day.date)}` : ""}`;
        const td = `${roomyCell} ${p === 0 ? recordLine : ""}`;
        return (
          <tr key={`${day.date}:${shift?.shiftNo ?? 0}`} className="bg-inherit">
            {p === 0 && <td rowSpan={parts.length} className={`${td} ${centred} ${pinNo} font-medium tabular-nums text-gray-500`}>{sNo}</td>}
            <td className={`${td} ${pinName} break-words text-base font-semibold leading-snug text-slate-900`}>
              {p === 0 && row.operatorName}
              {p === 0 && !row.isActive && <span className="block text-xs font-normal text-slate-500">(off the roster)</span>}
              {about && <span className="mt-0.5 block text-xs font-medium text-slate-500">{about}</span>}
            </td>
            <td className={td}>{shift && shift.line !== "-" ? shift.line : none}</td>
            <td className={`${td} ${centred}`}>{shift?.inTime ? <span className={time}>{shift.inTime}</span> : none}</td>
            <td className={`${td} ${centred}`}>
              {shift?.outTime ? <span className={time}>{shift.outTime}</span> : none}
              {shift?.outTime && shift.outDate !== day.date && (
                <span className="block text-xs font-medium text-amber-700">{dmy(shift.outDate)}</span>
              )}
            </td>
            {/* !border-r: a second shift's row ends here, its Output / Productivity and Action
                being the first one's, and still needs the line. */}
            <td className={`${td} !border-r`}>
              <Activities day={day} shift={shift} whose={whose} isOpen={isOpen} busy={busy} add={() => startEdit(day, shift?.shiftNo)} />
            </td>
            {firstOfDay && (
              <td rowSpan={ofDay} className={`${td} !border-r-0`}>
                {day.remarks ? <span className="whitespace-pre-wrap break-words">{day.remarks}</span> : none}
              </td>
            )}
            {firstOfDay && (
              <td rowSpan={ofDay} className={`${td} ${centred} ${pinAction}`}>
                {canEdit(day) && !isOpen ? (
                  <button type="button" className={btnEdit} onClick={() => startEdit(day)} disabled={busy} aria-label={`Edit activities: ${whose}`}>Edit</button>
                ) : isOpen ? <span className="text-[13px] font-semibold text-slate-600">Editing</span> : none}
              </td>
            )}
          </tr>
        );
      })}
      {open && (
        <tr><td colSpan={COLUMNS.length} className="border-t border-slate-300 bg-white p-0 !py-0">{editor(open)}</td></tr>
      )}
    </tbody>
  );
}

/** The activities of one shift, as they are read: numbered, each with its
 *  times — beside it where the column is wide, and under it on a tablet, where
 *  at the right they would be behind the pinned Action. */
function Activities({ day, shift, whose, isOpen, busy, add }: {
  day: Day; shift: Shift | null; whose: string; isOpen: boolean; busy: boolean; add: () => void;
}) {
  if (!shift?.inTime && !shift?.activities.length) {
    return day.onLeaveAllDay
      ? <span className={`${badge} border-amber-200 bg-amber-50 text-amber-800`}>On leave all day</span>
      : <span className={`${badge} border-gray-200 bg-gray-50 text-gray-500`}>Not marked in yet</span>;
  }
  const { entries, problem, uncovered } = readTimeline(shift, shift.activities);
  const addLabel = entries.length === 0 ? "+ Add Activity" : "+ Add Next Activity";
  return (
    <div className="space-y-2.5">
      {entries.length > 0 && (
        <ol className="divide-y divide-slate-200">
          {entries.map((e, i) => (
            <li key={i} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1 py-2 first:pt-0.5 last:pb-0.5 [@container_(min-width:60rem)]:grid-cols-[1.25rem_minmax(0,1fr)_auto]">
              <Step n={i + 1} />
              <span className="whitespace-pre-wrap break-words leading-5 text-gray-900">{e.description}</span>
              <span className="col-start-2 w-fit min-w-[6.25rem] whitespace-nowrap rounded-md bg-slate-100 px-2 text-center text-[13px] font-semibold leading-5 tabular-nums text-slate-700 ring-1 ring-inset ring-slate-200 [@container_(min-width:60rem)]:col-start-auto">
                {e.from || "?"} – {e.to || "till Out-Time"}
              </span>
            </li>
          ))}
        </ol>
      )}
      {/* Attendance was corrected after these were entered. */}
      {problem && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          These times no longer match Attendance. {problemSentence(problem)} Press Edit to correct them.
        </p>
      )}
      {uncovered && !isOpen && (
        <p className="text-xs text-gray-500">Nothing entered yet for {uncovered.from} – {uncovered.to}.</p>
      )}
      {shift.inTime && !isOpen && entries.length < ACTIVITIES_MAX && (
        <button type="button" className={btnAdd} onClick={add} disabled={busy} aria-label={`${addLabel}: ${whose}`}>{addLabel}</button>
      )}
      {isOpen && entries.length === 0 && <span className="text-[13px] font-medium text-slate-500">Entering below</span>}
    </div>
  );
}

const Step = ({ n }: { n: number }) => (
  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold tabular-nums text-slate-700">{n}</span>
);

/* ── Entering and editing ──────────────────────────────────────────── */

function Editor({ row, day, editing, change, saving, error, afterMidnight, showLatest, cancel, save }: {
  row: Row; day: Day; editing: Editing;
  change: (e: Editing) => void;
  saving: boolean; error: string;
  /** The line tablet on last night's shift: what ended by midnight stays as
   *  entered (afterMidnightProblem, which the API asks too). */
  afterMidnight: boolean;
  /** Offered when somebody else saved first. */
  showLatest: (() => void) | null;
  cancel: () => void; save: () => void;
}) {
  /** Save has been pressed with something missing: what is empty is now said
   *  in red. Before that it is only a hint, because it is still being typed. */
  const [tried, setTried] = useState(false);
  const fields = useRef(new Map<string, HTMLElement>());
  /** Where the cursor goes after the next render: a new activity's first
   *  empty field, or what stopped the save. */
  const focusOn = useRef<string | null>(null);
  const keep = (key: string) => (el: HTMLElement | null) => { if (el) fields.current.set(key, el); else fields.current.delete(key); };
  useEffect(() => {
    const el = focusOn.current ? fields.current.get(focusOn.current) : null;
    if (!el) return;
    focusOn.current = null;
    el.focus();
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  const box = useRef<HTMLDivElement>(null);
  // Opened for a new activity: start typing in it. Otherwise, bring it into view.
  useEffect(() => {
    const empty = Object.values(editing.shifts).flatMap((list) => {
      const i = list.findIndex((a) => !a.description);
      return i < 0 ? [] : [firstEmpty(list, i)];
    })[0];
    if (empty) fields.current.get(empty)?.focus();
    else box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    // Once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (shiftNo: number, list: Draft[]) => change({ ...editing, shifts: { ...editing.shifts, [shiftNo]: list } });
  const shifts = day.shifts.filter((s) => s.inTime || editing.shifts[s.shiftNo]?.length).map((shift) => {
    const list = editing.shifts[shift.shiftNo] ?? [];
    const timeline = readTimeline(shift, list);
    if (!afterMidnight) return { shift, list, timeline, lock: null };
    // Held to what is on record: the activities shown on the page.
    const lock = midnightLock(shift, shift.activities);
    const held = timeline.problem ? null : afterMidnightProblem(shift, shift.activities, list);
    if (!held) return { shift, list, timeline, lock };
    const entries = timeline.entries.map((e, i) => (i === held.index ? { ...e, errors: { ...e.errors, [held.field]: held.message } } : e));
    return { shift, list, timeline: { ...timeline, entries, problem: held } satisfies Timeline, lock };
  });

  const trySave = () => {
    for (const { list, timeline } of shifts) {
      if (!timeline.problem) continue;
      const { index, field } = timeline.problem;
      setTried(true);
      focusOn.current = `${list[index]?.id}:${field}`;
      change({ ...editing }); // renders, so the cursor moves there
      return;
    }
    save();
  };

  return (
    /* Sticky and one container wide: where the table scrolls sideways, the
       entry stays put. */
    <div ref={box} className="sticky left-0 max-w-[100cqw] space-y-4 border-l-4 border-slate-400 bg-white p-3 sm:p-4">
      <p className="text-base font-bold text-slate-900">
        {row.operatorName} <span className="text-sm font-medium text-gray-500">· {dmy(day.date)}</span>
      </p>
      {afterMidnight && (
        <p className={noteBox}>
          Last night&rsquo;s shift, on the record of {dmy(day.date)}. Enter the time after midnight here; what ended by midnight
          stays as it was entered.
        </p>
      )}

      {shifts.map(({ shift, list, timeline, lock }) => (
        <section key={shift.shiftNo} className="space-y-3">
          <p className="w-fit rounded-md bg-slate-100 px-2.5 py-1 text-[13px] text-slate-600">
            {shifts.length > 1 && <span className="mr-2 font-semibold text-gray-700">Shift {shift.shiftNo}</span>}
            In-Time <span className={time}>{shift.inTime || "not marked"}</span>
            <span className="mx-1.5">·</span>
            Out-Time <span className={time}>{shift.outTime || "not marked yet"}</span>
            {shift.outTime && shift.outDate !== shift.date && <span className="ml-1 font-medium text-amber-700">{dmy(shift.outDate)}</span>}
          </p>
          {list.length > 0 && (
            <ol className="space-y-3">
              {list.map((a, i) => (
                <ActivityFields
                  key={a.id} n={i + 1} draft={a} entry={timeline.entries[i] as TimelineEntry} shift={shift}
                  locked={lock !== null && i < lock.locked} fromKept={lock?.keptFrom != null && i === lock.locked}
                  isLast={i === list.length - 1} tried={tried} saving={saving} keep={(field) => keep(`${a.id}:${field}`)}
                  setDescription={(description) => set(shift.shiftNo, list.map((x) => (x.id === a.id ? { ...x, description } : x)))}
                  setFrom={(fromTime) => set(shift.shiftNo, list.map((x) => (x.id === a.id ? { ...x, fromTime, typedFrom: "" } : x)))}
                  setTo={(toTime) => set(shift.shiftNo, withTimeTo(shift, list, i, toTime))}
                  remove={() => set(shift.shiftNo, list.filter((x) => x.id !== a.id))}
                />
              ))}
            </ol>
          )}
          {shift.inTime && list.length < ACTIVITIES_MAX && (
            <button type="button" className={btnGhost} disabled={saving} onClick={() => {
              const next = [...list, blank()];
              focusOn.current = firstEmpty(next, next.length - 1);
              set(shift.shiftNo, next);
            }}>
              {list.length === 0 ? "+ Add Activity" : "+ Add Next Activity"}
            </button>
          )}
        </section>
      ))}

      <label className="block">
        <span className={lbl}>Output / Productivity</span>
        <textarea rows={2} maxLength={REMARKS_MAX} value={editing.remarks} disabled={saving} placeholder="Output or productivity for the shift"
          onChange={(e) => change({ ...editing, remarks: e.target.value })} className={inp} />
      </label>

      {error && (
        <div role="alert" className={`flex flex-wrap items-center justify-between gap-3 ${errorBox}`}>
          <span className="min-w-0 flex-1">{error}</span>
          {showLatest && <button type="button" className={btnAdd} onClick={showLatest}>Show the latest</button>}
        </div>
      )}
      <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
        <button type="button" className={btnGhost} onClick={cancel} disabled={saving}>Cancel</button>
        <button type="button" className={btnPrimary} onClick={trySave} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

/** The field to type in next for activity `i`: the Time To of the one before
 *  it while that is missing — its end is this one's start — and otherwise the
 *  description. */
const firstEmpty = (list: readonly Draft[], i: number): string => {
  const before = list[i - 1];
  return before && !before.toTime ? `${before.id}:to` : `${list[i]?.id}:description`;
};

/** One activity being typed: what was done, and its Time From and Time To. */
function ActivityFields({ n, draft, entry, shift, locked, fromKept, isLast, tried, saving, keep, setDescription, setFrom, setTo, remove }: {
  n: number; draft: Draft; entry: TimelineEntry; shift: Shift;
  /** Ended by midnight, on the tablet after it: shown, not changed. */
  locked: boolean;
  /** Running at midnight, on the tablet after it: its Time From stays. */
  fromKept: boolean;
  isLast: boolean; tried: boolean; saving: boolean;
  keep: (field: ActivityField) => (el: HTMLElement | null) => void;
  setDescription: (v: string) => void; setFrom: (v: string) => void; setTo: (v: string) => void;
  remove: () => void;
}) {
  const { errors } = entry;
  /** An empty field is a hint until Save is tried; a wrong time is said at once. */
  const toMissing = Boolean(errors.to) && !draft.toTime;
  const wrong = errors.from ?? (toMissing && !tried ? undefined : errors.to);
  const nextDay = [entry.fromDate, entry.toDate].find((d) => d && d !== shift.date);
  /** "02:00" typed for 14:00 is a time tomorrow while a morning's shift has no
   *  Out-Time to refuse it by: say what the afternoon would be. */
  const afternoon = !shift.outTime && shift.inTime < "12:00" && entry.toDate > entry.fromDate && draft.toTime < "12:00"
    ? `${Number(draft.toTime.slice(0, 2)) + 12}${draft.toTime.slice(2)}` : "";
  const hint = wrong ? ""
    : toMissing ? "Enter when this activity ended."
      : isLast && !draft.toTime && !shift.outTime && !(draft.fromTime && nextDay) ? "Time To fills in from the Out-Time, once it is marked."
        : nextDay ? `Past midnight: ${dmy(nextDay)}${afternoon ? `. For the afternoon, type ${afternoon}` : ""}` : "";

  const said = `activity-${draft.id}-times`;

  if (locked) {
    return (
      <li className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-100/70 p-3">
        <Step n={n} />
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-gray-700">{entry.description}</span>
        <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-slate-600">{entry.from} – {entry.to}</span>
        <span className="w-full pl-[1.875rem] text-xs text-gray-500 sm:w-auto sm:pl-0">Ended by midnight</span>
      </li>
    );
  }

  return (
    <li className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="flex min-w-[15rem] flex-1 gap-2.5">
          <Step n={n} />
          <div className="relative min-w-0 flex-1">
            <label htmlFor={`activity-${draft.id}`} className={lbl}>Activity Description</label>
            <textarea id={`activity-${draft.id}`} ref={keep("description")} rows={2} maxLength={DESCRIPTION_MAX} value={draft.description} disabled={saving}
              placeholder="e.g. Chromia Line Primer Room" onChange={(e) => setDescription(e.target.value)}
              aria-invalid={(tried && Boolean(errors.description)) || undefined}
              className={`${inp} ${tried && errors.description ? "!border-red-400" : ""}`} />
            {tried && errors.description && <span role="alert" className="mt-1 block text-xs font-medium text-red-600">{errors.description}</span>}
            {/* Above the box but after it in order, so Tab goes from a time to the
                next description; and its touch area stops short of the box. */}
            {!fromKept && <span className="absolute right-0 top-0 flex">
              <button type="button" onClick={remove} disabled={saving} aria-label={`Remove activity ${n}`}
                className="tap-area min-h-0 text-xs font-medium text-gray-500 transition before:!-bottom-1 hover:text-red-700 disabled:opacity-50">
                Remove
              </button>
            </span>}
          </div>
        </div>
        <div className="w-[19.5rem] max-w-full">
          <div className="flex flex-wrap gap-x-4 gap-y-3">
            {n === 1 || fromKept ? (
              <div>
                <TimeLabel auto={n === 1 ? "In-Time" : "Before midnight"}>Time From</TimeLabel>
                <div className={`${inp} ${TIME_WIDTH} bg-gray-100 text-center [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:text-base font-medium tabular-nums text-gray-700`}>{entry.from}</div>
              </div>
            ) : (
              <div>
                <TimeLabel auto={entry.fromAuto && entry.from ? "Suggested" : ""}>Time From</TimeLabel>
                <ClockField label={`Activity ${n} Time From`} describedBy={said} inputRef={keep("from")} value={draft.fromTime} auto={entry.fromAuto ? entry.from : ""}
                  onChange={setFrom} wrong={Boolean(errors.from)} disabled={saving} />
              </div>
            )}
            <div>
              <TimeLabel auto={entry.toAuto && entry.to ? "Out-Time" : ""}>Time To</TimeLabel>
              <ClockField label={`Activity ${n} Time To`} describedBy={said} inputRef={keep("to")} value={draft.toTime} auto={entry.toAuto ? entry.to : ""}
                onChange={setTo} wrong={Boolean(wrong && errors.to)} disabled={saving} />
            </div>
          </div>
          {/* Always a line high, so Save does not move as a message comes or goes. */}
          <p id={said} role={wrong ? "alert" : undefined} className={`mt-1 min-h-4 text-xs ${wrong ? "font-medium text-red-600" : "text-gray-500"}`}>
            {wrong ?? hint}
          </p>
        </div>
      </div>
    </li>
  );
}

/** Every time takes the same width, so the two columns of them line up. */
const TIME_WIDTH = "!w-[8.5rem]";

/** A time's label, saying where the time came from when it was not typed. */
const TimeLabel = ({ auto, children }: { auto: string; children: ReactNode }) => (
  <span className={`${lbl} flex items-center gap-1.5`}>
    {children}
    {auto && <span className="rounded bg-slate-200/70 px-1.5 text-[11px] font-medium text-slate-600">{auto}</span>}
  </span>
);

/**
 * A 24-hour time typed as digits, handed back as "HH:MM". `auto` is the
 * automatic time, shown in place until something is typed over it; emptying
 * the field goes back to it.
 */
function ClockField({ label, describedBy, value, auto, onChange, wrong, disabled, inputRef }: {
  label: string; describedBy: string; value: string; auto: string;
  onChange: (v: string) => void; wrong: boolean; disabled: boolean;
  inputRef: (el: HTMLInputElement | null) => void;
}) {
  /** The digits while the cursor is in the field; null otherwise. */
  const [typed, setTyped] = useState<string | null>(null);
  const changed = useRef(false);

  const commit = (raw: string) => onChange(raw.trim() ? readClock(raw) ?? raw : "");
  return (
    <input ref={inputRef} type="text" inputMode="numeric" autoComplete="off" placeholder="HH:MM" aria-label={label}
      aria-describedby={describedBy} disabled={disabled} aria-invalid={wrong || undefined}
      value={typed ?? (value || auto)}
      onFocus={(e) => {
        changed.current = false;
        setTyped(value || auto);
        const el = e.currentTarget;
        // After the tap that focused it, and only while it still is: select()
        // would otherwise pull the cursor back here from the next field.
        requestAnimationFrame(() => { if (document.activeElement === el) el.select(); });
      }}
      // Every tap, not only the first: typing over a time just typed must
      // replace it, not mix the new digits with the old.
      onClick={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const next = maskClock(e.target.value);
        changed.current = true;
        setTyped(next);
        // Four digits are a whole time: what follows from it moves at once.
        if (next.length === 5) commit(next);
      }}
      onBlur={() => {
        if (changed.current) commit(typed ?? "");
        setTyped(null);
      }}
      className={`${inp} ${TIME_WIDTH} text-center tabular-nums ${!value && auto ? "text-gray-500" : "font-medium text-gray-900"} ${wrong ? "!border-red-400 !bg-red-50" : ""}`} />
  );
}
