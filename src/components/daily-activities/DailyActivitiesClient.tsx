"use client";
/**
 * Daily Activities — the SAME screen in both ERPs (19 Dec 2026).
 *
 * One component, rendered by /robo/daily-activities and
 * /chromia/daily-activities over one set of tables, as Attendance is: what is
 * entered through one is what the other shows. This file is the SAME in both
 * repositories.
 *
 * The Attendance roster, in its own order, for the plant's today. ERP, In-Time
 * and Out-Time are read from Attendance and are never fields here. Each
 * operator's shift is divided into a few activities, entered whenever it suits
 * them; every time is worked out and checked by lib/daily-activities, the same
 * functions the API refuses a save with.
 *
 * ONE TABLE, TWO WIDTHS. Where there is room (a desktop, a tablet on its side)
 * an operator is one line of eight columns. A tablet held upright has about
 * 450px beside the sidebar, so there the same table gives each operator a
 * second line, with the activities and the remarks across it: nothing scrolls
 * sideways and the activities keep their width.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Card } from "@/components/ui";
import { Toast } from "@/components/Toast";
import { btnGhost, btnPrimary, dmy, errorBox, inp, lbl } from "@/components/commercial/invoices/ui";
import {
  ACTIVITIES_MAX, CHANGED_ELSEWHERE, DESCRIPTION_MAX, REMARKS_MAX,
  clock12, maskClock, problemSentence, readClock, readTimeline, split12, toEdit, withMeridiem, withTimeTo,
  type ActivityField, type ActivityItem, type Meridiem, type TimelineEntry,
} from "@/lib/daily-activities/activities";

/* ── What the API sends (lib/daily-activities/server.ts, page) ─────── */

interface Shift {
  date: string; shiftNo: number;
  /** "Robo", "Chromia", "Robo + Chromia" or "-". */
  erp: string;
  inTime: string; outTime: string; outDate: string;
  activities: ActivityItem[];
}
interface Day { date: string; version: number; remarks: string; onLeaveAllDay: boolean; shifts: Shift[] }
interface Row { operatorId: string; operatorName: string; isActive: boolean; days: Day[] }
interface Page { date: string; rows: Row[] }

/* ── What is being typed ───────────────────────────────────────────── */

/** An empty time is the automatic one (ActivityItem). */
interface Draft { id: number; description: string; fromTime: string; toTime: string }
interface Editing {
  operatorId: string; date: string;
  /** The save this was opened on: the API refuses a later one's overwriting. */
  version: number;
  shifts: Record<number, Draft[]>;
  remarks: string;
}

let lastId = 0;
const blank = (): Draft => ({ id: ++lastId, description: "", fromTime: "", toTime: "" });

/* ── The table's look: ruled like a sheet, one line weight ─────────── */

const ruled = "border border-gray-300 !py-2.5";
const heading = `${ruled} bg-[#f2f4f7] text-left align-middle font-semibold uppercase text-[#344054]`;
const cell = `${ruled} px-2.5 align-top text-sm text-gray-700`;
const head = `${heading} px-2.5 text-xs tracking-wide`;
/** The two-line table's: tighter, so its six columns fit an upright tablet. */
const cellTight = `${ruled} px-1.5 align-top text-[13px] text-gray-700`;
const headTight = `${heading} px-1.5 text-[11px]`;
const time = "whitespace-nowrap font-medium tabular-nums text-gray-900";
const btnSmall = "rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:border-brand hover:text-brand disabled:opacity-50";

/** The width from which an operator is one line. */
const ONE_LINE = 840;
function useOneLine(ref: RefObject<HTMLDivElement | null>): boolean {
  const [oneLine, setOneLine] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setOneLine(el.clientWidth >= ONE_LINE);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return oneLine;
}

const canEnter = (day: Day) => day.shifts.some((s) => s.inTime);
const hasEntries = (day: Day) => day.remarks !== "" || day.shifts.some((s) => s.activities.length > 0);

export function DailyActivitiesClient({ api }: {
  /** This module's door: "/api/robo/daily-activities" or
   *  "/api/chromia/daily-activities". Only the gate differs; the data is one. */
  api: string;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [toast, setToast] = useState({ n: 0, text: "" });
  const say = useCallback((text: string) => setToast((t) => ({ n: t.n + 1, text })), []);

  const call = useCallback(async (init?: RequestInit): Promise<Page> => {
    const res = await fetch(`${api}/day`, { cache: "no-store", ...init });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error || (init ? "That did not save. Please try again." : "The activities could not be read. Please try again."));
    }
    return res.json();
  }, [api]);

  // The latest of each, for the timer below.
  const shown = useRef<Page | null>(null);
  const open = useRef<Editing | null>(null);
  useEffect(() => { open.current = editing; }, [editing]);

  /** Puts a page on screen. At midnight the page moves to the new day; a shift
   *  still running goes with it, and an open entry that does not is closed. */
  const show = useCallback((next: Page) => {
    const before = shown.current;
    shown.current = next;
    setPage(next);
    setLoadError("");
    if (before && before.date !== next.date) say(`A new day has started. The page now shows ${dmy(next.date)}.`);
    const o = open.current;
    if (o && !next.rows.some((r) => r.operatorId === o.operatorId && r.days.some((d) => d.date === o.date && canEnter(d)))) {
      setEditing(null);
      setSaveError("");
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
      // A page already on screen stays: the next read is seconds away.
      if (mine === reads.current && !shown.current) setLoadError((e as Error).message);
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
    const shifts: Editing["shifts"] = {};
    for (const s of day.shifts) {
      if (!s.inTime) continue;
      shifts[s.shiftNo] = toEdit(s.activities).map((a) => ({ ...a, id: ++lastId }));
      if (s.shiftNo === addTo) shifts[s.shiftNo]?.push(blank());
    }
    setEditing({ operatorId: row.operatorId, date: day.date, version: day.version, shifts, remarks: day.remarks });
    setSaveError("");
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
          shifts: Object.entries(editing.shifts).map(([shiftNo, activities]) => ({
            shiftNo: Number(shiftNo),
            activities: activities.map(({ description, fromTime, toTime }) => ({ description, fromTime, toTime })),
          })),
        }),
      });
      open.current = null;
      setEditing(null);
      show(next);
      say(`Saved for ${row.operatorName}.`);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  /** After somebody else's save: what is on record now, opened again. */
  const showLatest = async () => {
    const was = editing;
    const next = await load();
    const row = next?.rows.find((r) => r.operatorId === was?.operatorId);
    const day = row?.days.find((d) => d.date === was?.date);
    if (row && day && canEnter(day)) startEdit(row, day);
  };

  const box = useRef<HTMLDivElement>(null);
  const oneLine = useOneLine(box);
  const columns = oneLine ? 8 : 6;

  return (
    <>
      <Toast trigger={toast.n} text={toast.text} />
      <Card>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <p className="max-w-2xl text-sm text-gray-500">
            ERP, In-Time and Out-Time come from Attendance. Divide the shift into its main activities, at any time of the
            day: the first starts at the In-Time, and the last ends at the Out-Time.
          </p>
          <div className="w-full sm:w-56">
            <span className={lbl}>Date</span>
            <div className={`${inp} font-medium text-gray-900`}>
              {page ? dmy(page.date) : "…"}<span className="ml-2 text-xs font-normal text-gray-400">today</span>
            </div>
          </div>
        </div>

        <div ref={box} className="overflow-x-auto [container-type:inline-size]">
          <table className={`w-full border-collapse ${oneLine ? "" : "min-w-[23.5rem] table-fixed"}`}>
            <thead>
              {oneLine ? (
                <tr>
                  <th className={`${head} w-12 text-center`}>S.No.</th>
                  <th className={`${head} w-32`}>Operator Name</th>
                  <th className={`${head} w-[5.5rem]`}>ERP</th>
                  <th className={`${head} w-[5.75rem]`}>In-Time</th>
                  <th className={`${head} w-[5.75rem]`}>Out-Time</th>
                  <th className={head}>Today&rsquo;s Activities</th>
                  <th className={`${head} w-36`}>Remarks / Notes</th>
                  <th className={`${head} w-20 text-center`}>Action</th>
                </tr>
              ) : (
                <>
                  <tr>
                    <th rowSpan={2} className={`${headTight} w-9 !px-0.5 text-center`}>S.No.</th>
                    <th className={headTight}>Operator Name</th>
                    <th className={`${headTight} w-[3.9rem]`}>ERP</th>
                    <th className={`${headTight} w-[4.5rem]`}>In-Time</th>
                    <th className={`${headTight} w-[4.5rem]`}>Out-Time</th>
                    <th className={`${headTight} w-[3.9rem] text-center`}>Action</th>
                  </tr>
                  <tr>
                    <th colSpan={3} className={headTight}>Today&rsquo;s Activities</th>
                    <th colSpan={2} className={headTight}>Remarks / Notes</th>
                  </tr>
                </>
              )}
            </thead>
            {!page ? (
              <tbody>
                <tr>
                  <td colSpan={columns} className={`${cell} !py-10 text-center text-gray-400`}>
                    {loadError ? (
                      <span role="alert" className="inline-flex flex-wrap items-center justify-center gap-3 text-red-600">
                        {loadError}
                        <button type="button" className={btnSmall} onClick={() => void load()}>Try again</button>
                      </span>
                    ) : "Loading…"}
                  </td>
                </tr>
              </tbody>
            ) : page.rows.length === 0 ? (
              <tbody>
                <tr><td colSpan={columns} className={`${cell} !py-10 text-center text-gray-400`}>No operators on the Attendance roster yet.</td></tr>
              </tbody>
            ) : page.rows.map((row, i) => (
              <OperatorRows
                key={row.operatorId} row={row} sNo={i + 1} today={page.date} oneLine={oneLine} columns={columns}
                editing={editing?.operatorId === row.operatorId ? editing : null} busy={editing !== null}
                startEdit={(day, addTo) => startEdit(row, day, addTo)}
                editor={(day) => editing && (
                  <Editor
                    row={row} day={day} editing={editing} change={setEditing} saving={saving} error={saveError}
                    showLatest={saveError === CHANGED_ELSEWHERE ? () => void showLatest() : null}
                    cancel={() => { setEditing(null); setSaveError(""); }} save={() => void save(row)}
                  />
                )}
              />
            ))}
          </table>
        </div>
      </Card>
    </>
  );
}

/* ── One operator ──────────────────────────────────────────────────── */

/**
 * An operator's row — one for nearly everyone. It has a part per shift: an
 * operator called back the same day has two, and the morning after a night
 * shift last night's comes first, on the date it started, as in Attendance.
 * They share the S.No., and each date has one Remarks and one Edit.
 */
function OperatorRows({ row, sNo, today, oneLine, columns, editing, busy, startEdit, editor }: {
  row: Row; sNo: number; today: string; oneLine: boolean; columns: number;
  editing: Editing | null;
  /** An entry is open somewhere on the page: no second one is started. */
  busy: boolean;
  startEdit: (day: Day, addTo?: number) => void;
  editor: (day: Day) => ReactNode;
}) {
  const parts = row.days.flatMap((day) =>
    (day.shifts.length ? day.shifts : [null]).map((shift, n) => ({ day, shift, firstOfDay: n === 0, ofDay: Math.max(day.shifts.length, 1) })));
  const td = oneLine ? cell : cellTight;
  const lines = parts.length * (oneLine ? 1 : 2);
  const open = editing ? row.days.find((d) => d.date === editing.date) : undefined;

  return (
    <tbody className={`border-t-2 border-gray-400 ${open ? "bg-brand/[0.03]" : ""}`}>
      {parts.map(({ day, shift, firstOfDay, ofDay }, p) => {
        const key = `${day.date}:${shift?.shiftNo ?? 0}`;
        const isOpen = open?.date === day.date;
        const about = day.date !== today ? `Night shift from ${dmy(day.date)}`
          : ofDay > 1 ? `Shift ${shift?.shiftNo}`
            : parts.length > 1 ? "Today" : "";
        const name = (
          <td className={`${td} font-medium text-gray-900`}>
            {p === 0 && row.operatorName}
            {p === 0 && !row.isActive && <span className="block text-xs font-normal text-gray-400">(off the roster)</span>}
            {about && <span className={`block text-xs font-medium ${day.date !== today ? "text-amber-700" : "text-gray-500"}`}>{about}</span>}
          </td>
        );
        const fromAttendance = (
          <>
            <td className={td}>{shift?.erp ?? "-"}</td>
            <td className={td}><span className={time}>{clock12(shift?.inTime) || "-"}</span></td>
            <td className={td}>
              <span className={time}>{clock12(shift?.outTime) || "-"}</span>
              {shift?.outTime && shift.outDate !== day.date && (
                <span className="block text-xs font-medium text-amber-700">{dmy(shift.outDate)}</span>
              )}
            </td>
          </>
        );
        const activities = (
          <Activities day={day} shift={shift} isOpen={isOpen} busy={busy} add={() => startEdit(day, shift?.shiftNo)} />
        );
        const remarks = day.remarks
          ? <span className="whitespace-pre-wrap break-words">{day.remarks}</span>
          : <span className="text-gray-400">-</span>;
        const action = canEnter(day) && hasEntries(day) && !isOpen
          ? <button type="button" className={`${btnSmall} ${oneLine ? "" : "!px-2.5"}`} onClick={() => startEdit(day)} disabled={busy} aria-label={`Edit ${row.operatorName}'s activities`}>Edit</button>
          : <span className="text-gray-400">{isOpen ? "Editing" : "-"}</span>;
        const number = p === 0 && (
          <td rowSpan={lines} className={`${td} text-center tabular-nums ${oneLine ? "" : "!px-0.5"}`}>{sNo}</td>
        );

        if (oneLine) {
          return (
            <tr key={key}>
              {number}{name}{fromAttendance}
              <td className={td}>{activities}</td>
              {firstOfDay && <td rowSpan={ofDay} className={td}>{remarks}</td>}
              {firstOfDay && <td rowSpan={ofDay} className={`${td} text-center`}>{action}</td>}
            </tr>
          );
        }
        return [
          <tr key={key}>
            {number}{name}{fromAttendance}
            <td className={`${td} !px-1 text-center`}>{firstOfDay && action}</td>
          </tr>,
          <tr key={`${key}:activities`}>
            <td colSpan={firstOfDay ? 3 : 5} className={td}>{activities}</td>
            {firstOfDay && <td colSpan={2} className={td}>{remarks}</td>}
          </tr>,
        ];
      })}
      {open && (
        <tr><td colSpan={columns} className="border border-gray-300 p-0 !py-0">{editor(open)}</td></tr>
      )}
    </tbody>
  );
}

/** The activities of one shift, as they are read: numbered, each with its times. */
function Activities({ day, shift, isOpen, busy, add }: { day: Day; shift: Shift | null; isOpen: boolean; busy: boolean; add: () => void }) {
  if (!shift?.inTime && !shift?.activities.length) {
    return <span className="text-gray-400">{day.onLeaveAllDay ? "On leave all day" : "Not marked in yet"}</span>;
  }
  const { entries, problem, uncovered } = readTimeline(shift, shift.activities);
  return (
    <div className="space-y-2.5">
      {entries.length > 0 && (
        <ol className="divide-y divide-gray-200">
          {entries.map((e, i) => (
            <li key={i} className="flex gap-2.5 py-2 first:pt-0 last:pb-0">
              <Step n={i + 1} />
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <span className="min-w-[8rem] flex-1 break-words text-gray-900">{e.description}</span>
                <span className="whitespace-nowrap text-[13px] tabular-nums text-gray-600">
                  {clock12(e.from) || "?"} – {clock12(e.to) || "till Out-Time"}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
      {/* Attendance was corrected after these were entered. */}
      {problem && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          These times no longer match Attendance. {problemSentence(problem)}{shift.inTime ? " Press Edit to correct them." : ""}
        </p>
      )}
      {uncovered && !isOpen && (
        <p className="text-xs text-gray-500">Nothing entered yet for {clock12(uncovered.from)} – {clock12(uncovered.to)}.</p>
      )}
      {shift.inTime && !isOpen && entries.length < ACTIVITIES_MAX && (
        <button type="button" className={btnSmall} onClick={add} disabled={busy}>
          {entries.length === 0 ? "+ Add Activity" : "+ Add Next Activity"}
        </button>
      )}
      {isOpen && entries.length === 0 && <span className="text-gray-400">Entering below</span>}
    </div>
  );
}

const Step = ({ n }: { n: number }) => (
  <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold tabular-nums text-brand">{n}</span>
);

/* ── Entering and editing ──────────────────────────────────────────── */

function Editor({ row, day, editing, change, saving, error, showLatest, cancel, save }: {
  row: Row; day: Day; editing: Editing;
  change: (e: Editing) => void;
  saving: boolean; error: string;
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
  // Opened for a new activity: start typing in it.
  useEffect(() => {
    const empty = Object.values(editing.shifts).flatMap((list) => {
      const i = list.findIndex((a) => !a.description);
      return i < 0 ? [] : [firstEmpty(list, i)];
    })[0];
    if (empty) fields.current.get(empty)?.focus();
    // Once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (shiftNo: number, list: Draft[]) => change({ ...editing, shifts: { ...editing.shifts, [shiftNo]: list } });
  const shifts = day.shifts.filter((s) => s.inTime).map((shift) => {
    const list = editing.shifts[shift.shiftNo] ?? [];
    return { shift, list, timeline: readTimeline(shift, list) };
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
    /* data-no-swipe: a sideways drag here must not turn the Chromia page and
       lose what is typed (lib/chromia/swipe-nav.ts). Sticky and one container
       wide: where a phone scrolls the table sideways, the entry stays put. */
    <div data-no-swipe className="sticky left-0 max-w-[100cqw] space-y-4 border-l-4 border-brand bg-white p-3 sm:p-4">
      <p className="text-sm font-semibold text-gray-900">
        {row.operatorName} <span className="font-normal text-gray-500">· {dmy(day.date)}</span>
      </p>

      {shifts.map(({ shift, list, timeline }) => (
        <section key={shift.shiftNo} className="space-y-3">
          <p className="text-xs text-gray-500">
            {shifts.length > 1 && <span className="mr-2 font-semibold text-gray-700">Shift {shift.shiftNo}</span>}
            In-Time <span className={time}>{clock12(shift.inTime)}</span>
            <span className="mx-1.5">·</span>
            Out-Time <span className={time}>{clock12(shift.outTime) || "not marked yet"}</span>
            {shift.outTime && shift.outDate !== shift.date && <span className="ml-1 font-medium text-amber-700">{dmy(shift.outDate)}</span>}
          </p>
          {list.length > 0 && (
            <ol className="space-y-3">
              {list.map((a, i) => (
                <ActivityFields
                  key={a.id} n={i + 1} draft={a} entry={timeline.entries[i] as TimelineEntry} shift={shift}
                  isLast={i === list.length - 1} tried={tried} saving={saving} keep={(field) => keep(`${a.id}:${field}`)}
                  setDescription={(description) => set(shift.shiftNo, list.map((x) => (x.id === a.id ? { ...x, description } : x)))}
                  setFrom={(fromTime) => set(shift.shiftNo, list.map((x) => (x.id === a.id ? { ...x, fromTime } : x)))}
                  setTo={(toTime) => set(shift.shiftNo, withTimeTo(shift, list, i, toTime))}
                  remove={() => set(shift.shiftNo, list.filter((x) => x.id !== a.id))}
                />
              ))}
            </ol>
          )}
          {list.length < ACTIVITIES_MAX && (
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
        <span className={lbl}>Remarks / Notes</span>
        <textarea rows={2} maxLength={REMARKS_MAX} value={editing.remarks} disabled={saving} placeholder="Anything else worth noting"
          onChange={(e) => change({ ...editing, remarks: e.target.value })} className={inp} />
      </label>

      {error && (
        <div role="alert" className={`flex flex-wrap items-center justify-between gap-3 ${errorBox}`}>
          <span className="min-w-0 flex-1">{error}</span>
          {showLatest && <button type="button" className={btnSmall} onClick={showLatest}>Show the latest</button>}
        </div>
      )}
      <div className="flex justify-end gap-2">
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
function ActivityFields({ n, draft, entry, shift, isLast, tried, saving, keep, setDescription, setFrom, setTo, remove }: {
  n: number; draft: Draft; entry: TimelineEntry; shift: Shift; isLast: boolean; tried: boolean; saving: boolean;
  keep: (field: ActivityField) => (el: HTMLElement | null) => void;
  setDescription: (v: string) => void; setFrom: (v: string) => void; setTo: (v: string) => void;
  remove: () => void;
}) {
  const { errors } = entry;
  /** An empty field is a hint until Save is tried; a wrong time is said at once. */
  const toMissing = Boolean(errors.to) && !draft.toTime;
  const wrong = errors.from ?? (toMissing && !tried ? undefined : errors.to);
  const nextDay = [entry.fromDate, entry.toDate].find((d) => d && d !== shift.date);
  const hint = wrong ? ""
    : toMissing ? "Enter when this activity ended."
      : isLast && !draft.toTime && !shift.outTime ? "Time To fills in from the Out-Time, once it is marked."
        : nextDay ? `Past midnight: ${dmy(nextDay)}` : "";

  return (
    <li className="rounded-lg border border-gray-300 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="flex min-w-[15rem] flex-1 gap-2.5">
          <Step n={n} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={`activity-${draft.id}`} className={lbl}>Activity Description</label>
              <button type="button" onClick={remove} disabled={saving} aria-label={`Remove activity ${n}`}
                className="tap-area min-h-0 text-xs font-medium text-gray-500 transition hover:text-red-700 disabled:opacity-50">
                Remove
              </button>
            </div>
            <textarea id={`activity-${draft.id}`} ref={keep("description")} rows={2} maxLength={DESCRIPTION_MAX} value={draft.description} disabled={saving}
              placeholder="e.g. Chromia Line Primer Room" onChange={(e) => setDescription(e.target.value)}
              aria-invalid={(tried && Boolean(errors.description)) || undefined}
              className={`${inp} ${tried && errors.description ? "!border-red-400" : ""}`} />
            {tried && errors.description && <span role="alert" className="mt-1 block text-xs font-medium text-red-600">{errors.description}</span>}
          </div>
        </div>
        <div className="w-[21rem] max-w-full">
          <div className="flex flex-wrap gap-x-4 gap-y-3">
            {n === 1 ? (
              <div>
                <TimeLabel auto="In-Time">Time From</TimeLabel>
                <div className={`${inp} ${TIME_WIDTH} bg-gray-100 text-center font-medium tabular-nums text-gray-700`}>{clock12(entry.from)}</div>
              </div>
            ) : (
              <div>
                <TimeLabel auto={entry.fromAuto && entry.from ? "Suggested" : ""}>Time From</TimeLabel>
                <ClockField label={`Activity ${n} Time From`} inputRef={keep("from")} value={draft.fromTime} auto={entry.fromAuto ? entry.from : ""}
                  after={shift.inTime} onChange={setFrom} wrong={Boolean(errors.from)} disabled={saving} />
              </div>
            )}
            <div>
              <TimeLabel auto={entry.toAuto && entry.to ? "Out-Time" : ""}>Time To</TimeLabel>
              <ClockField label={`Activity ${n} Time To`} inputRef={keep("to")} value={draft.toTime} auto={entry.toAuto ? entry.to : ""}
                after={entry.from || shift.inTime} onChange={setTo} wrong={Boolean(wrong && errors.to)} disabled={saving} />
            </div>
          </div>
          {/* Always a line high, so Save does not move as a message comes or goes. */}
          <p role={wrong ? "alert" : undefined} className={`mt-1 min-h-4 text-xs ${wrong ? "font-medium text-red-600" : "text-gray-500"}`}>
            {wrong ?? hint}
          </p>
        </div>
      </div>
    </li>
  );
}

/** Every time takes the same width, so the two columns of them line up. */
const TIME_WIDTH = "!w-[10rem]";

/** A time's label, saying where the time came from when it was not typed. */
const TimeLabel = ({ auto, children }: { auto: string; children: ReactNode }) => (
  <span className={`${lbl} flex items-center gap-1.5`}>
    {children}
    {auto && <span className="rounded bg-brand/10 px-1.5 text-[11px] font-medium text-brand">{auto}</span>}
  </span>
);

/**
 * A time typed as digits with AM or PM beside it, handed back as "HH:MM".
 *
 * AM/PM is read from the shift (readClock: the next 02:00 after 10:45 AM is
 * PM), and tapping the other corrects it. `auto` is the automatic time, shown
 * in place until something is typed over it; emptying the field goes back to it.
 */
function ClockField({ label, value, auto, after, onChange, wrong, disabled, inputRef }: {
  label: string; value: string; auto: string; after: string;
  onChange: (v: string) => void; wrong: boolean; disabled: boolean;
  inputRef: (el: HTMLInputElement | null) => void;
}) {
  /** The digits while the cursor is in the field; null otherwise. */
  const [typed, setTyped] = useState<string | null>(null);
  const changed = useRef(false);
  /** AM or PM tapped before any digits. */
  const [half, setHalf] = useState<Meridiem | null>(null);
  const current = split12(value || auto);

  const commit = (raw: string) => onChange(raw.trim() ? readClock(raw, half, after) ?? raw : "");
  return (
    <div className={`flex items-stretch gap-1.5 ${TIME_WIDTH}`}>
      <input ref={inputRef} type="text" inputMode="numeric" autoComplete="off" placeholder="HH:MM" aria-label={label}
        disabled={disabled} aria-invalid={wrong || undefined}
        value={typed ?? current?.text ?? value}
        onFocus={(e) => {
          changed.current = false;
          if (current) setHalf(null);
          setTyped(current?.text ?? value);
          const el = e.currentTarget;
          // After the tap that focused it, and only while it still is: select()
          // would otherwise pull the cursor back here from the next field.
          requestAnimationFrame(() => { if (document.activeElement === el) el.select(); });
        }}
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
        className={`${inp} !w-[4.75rem] !px-2 text-center tabular-nums ${!value && auto ? "text-gray-500" : "font-medium text-gray-900"} ${wrong ? "!border-red-400 !bg-red-50" : ""}`} />
      <div role="group" aria-label={`${label}, AM or PM`} className="flex flex-1 overflow-hidden rounded-lg border border-gray-300 bg-white">
        {(["AM", "PM"] as const).map((m) => {
          const on = (current?.meridiem ?? half) === m;
          return (
            <button key={m} type="button" aria-pressed={on} disabled={disabled}
              onClick={() => { if (current) { if (!on) onChange(withMeridiem(value || auto, m)); } else setHalf(m); }}
              className={`flex-1 text-xs font-semibold transition ${on ? "bg-brand text-white" : "text-gray-500 hover:bg-gray-50"}`}>
              {m}
            </button>
          );
        })}
      </div>
    </div>
  );
}
