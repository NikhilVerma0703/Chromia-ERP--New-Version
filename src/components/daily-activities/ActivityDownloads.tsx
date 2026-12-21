"use client";

/**
 * Daily Activities → Downloads (21 Dec 2026): for the Plant In-Charge and
 * above only. Pick an operator and a period, read the records here, then take
 * the same rows as a spreadsheet — the way Attendance's Downloads works, and
 * in the same ruled table (components/RegisterTable).
 *
 * Drawn only for a login with rights.downloads; the API refuses everybody else
 * whatever is sent (lib/daily-activities/server.ts). This file is the SAME in
 * both repositories.
 */
import { Fragment, useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui";
import { TableFrame, band, bodyCell, headCell, recordLine, table } from "@/components/RegisterTable";
import type { Operator } from "@/components/attendance/OperatorManager";
import { btnGhost, btnPrimary, dmy, errorBox, inp, lbl } from "@/components/commercial/invoices/ui";
import {
  ACTIVITY_COLUMNS, ACTIVITY_PERIODS, ACTIVITY_PERIOD_LABELS, type ActivityPeriod, type RecordLines,
} from "@/lib/daily-activities/downloads";

/** How each column is set out: short figures centred, the operator in strong
 *  text, the two text columns given room. */
const look: Record<(typeof ACTIVITY_COLUMNS)[number], string> = {
  "Date": "w-[6.5rem] whitespace-nowrap",
  "Operator Name": "w-[9rem] font-semibold text-gray-900",
  "Line": "w-[7rem]",
  "In-Time": "w-[4.5rem] text-center tabular-nums",
  "Out-Time": "w-[6.5rem] text-center tabular-nums",
  "No.": "w-[3rem] text-center tabular-nums",
  "Activity": "min-w-[14rem] whitespace-pre-wrap break-words",
  "Time From": "w-[5rem] text-center tabular-nums",
  "Time To": "w-[6rem] text-center tabular-nums",
  "Output / Productivity": "min-w-[12rem] whitespace-pre-wrap break-words",
};
const head = (c: (typeof ACTIVITY_COLUMNS)[number]) => `${headCell} whitespace-nowrap ${look[c].includes("text-center") ? "text-center" : ""}`;
const cell = (c: (typeof ACTIVITY_COLUMNS)[number]) => `${bodyCell} align-top ${look[c]}`;

export function ActivityDownloads({ api, attendance, today }: {
  /** This module's door, as the page has it. */
  api: string;
  /** Attendance's door: the operator list is Attendance's. */
  attendance: string;
  /** The plant's today (IST), as the server read it. */
  today: string;
}) {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [operatorsFailed, setOperatorsFailed] = useState(false);
  const [operatorId, setOperatorId] = useState("");
  const [period, setPeriod] = useState<ActivityPeriod>("TODAY");
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [result, setResult] = useState<{ records: RecordLines[]; description: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    fetch(`${attendance}/operators`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((list: Operator[]) => { if (live) { setOperators(list); setOperatorsFailed(false); } })
      .catch(() => { if (live) setOperatorsFailed(true); });
    return () => { live = false; };
  }, [attendance]);

  /* The filters, as the one query string the table and the sheet are asked
     for: the download is exactly the table on screen. */
  const query = useMemo(() => {
    const q = new URLSearchParams({ period });
    if (operatorId) q.set("operatorId", operatorId);
    if (period === "DATE") q.set("date", date);
    if (period === "RANGE") { q.set("from", from); q.set("to", to); }
    return q.toString();
  }, [operatorId, period, date, from, to]);
  // A table read for other filters is not left looking like the answer.
  useEffect(() => { setResult(null); setError(""); }, [query]);

  const show = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${api}/records?${query}`, { cache: "no-store" }).catch(() => null);
      if (!res) throw new Error("The ERP could not be reached. Check the connection, then try again.");
      if (res.status === 401 || res.redirected) throw new Error("Your login has ended. Sign in again in another tab, then try again here.");
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error || "Could not read those records.");
      setResult(await res.json());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const active = operators.filter((o) => o.isActive);
  const off = operators.filter((o) => !o.isActive);
  const activities = result?.records.reduce((n, r) => n + r.shifts.reduce((m, s) => m + s.activities.length, 0), 0) ?? 0;

  return (
    <section aria-labelledby="activity-downloads">
      <Card>
        <div className="mb-4">
          <h2 id="activity-downloads" className="text-base font-semibold text-gray-900">Downloads</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-gray-500">
            Pick an operator and a period, read their activities here, then take the same rows as a spreadsheet.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="downloads-operator" className={lbl}>Operator Name</label>
            <select id="downloads-operator" value={operatorId} onChange={(e) => setOperatorId(e.target.value)} className={inp}>
              <option value="">All operators</option>
              {active.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              {off.length > 0 && (
                <optgroup label="Off the roster">
                  {off.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </optgroup>
              )}
            </select>
            {operatorsFailed && <p className="mt-1 text-xs font-medium text-red-600">The operator list could not be read; All operators still works.</p>}
          </div>
          <div>
            <label htmlFor="downloads-period" className={lbl}>Period</label>
            <select id="downloads-period" value={period} onChange={(e) => setPeriod(e.target.value as ActivityPeriod)} className={inp}>
              {ACTIVITY_PERIODS.map((m) => <option key={m} value={m}>{ACTIVITY_PERIOD_LABELS[m]}</option>)}
            </select>
          </div>
          {period === "DATE" && (
            <div>
              <label htmlFor="downloads-date" className={lbl}>Date</label>
              <input id="downloads-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={inp} />
            </div>
          )}
          {period === "RANGE" && (
            <>
              <div>
                <label htmlFor="downloads-from" className={lbl}>From</label>
                <input id="downloads-from" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className={inp} />
              </div>
              <div>
                <label htmlFor="downloads-to" className={lbl}>To</label>
                <input id="downloads-to" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className={inp} />
              </div>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} onClick={() => void show()} disabled={busy}>
            {busy ? "Reading…" : "Show Results"}
          </button>
          <a href={`${api}/export?${query}`} className={`inline-flex items-center ${btnGhost}`}>Download Excel</a>
        </div>
        {error && <p role="alert" className={`mt-3 ${errorBox}`}>{error}</p>}

        {result && (
          <div className="mt-6">
            <p className="mb-2 text-sm text-gray-500" role="status">
              <span className="font-medium text-gray-800">{result.records.length}</span>
              {result.records.length === 1 ? " record" : " records"}, {activities} {activities === 1 ? "activity" : "activities"} · {result.description}
            </p>
            <TableFrame>
              <table className={`${table} min-w-[64rem]`}>
                <thead>
                  <tr>{ACTIVITY_COLUMNS.map((c) => <th key={c} scope="col" className={head(c)}>{c}</th>)}</tr>
                </thead>
                {result.records.length === 0 ? (
                  <tbody>
                    <tr><td colSpan={ACTIVITY_COLUMNS.length} className={`${bodyCell} !py-10 text-center text-gray-500`}>Nothing matches those filters.</td></tr>
                  </tbody>
                ) : result.records.map((r, i) => {
                  /* One record: its date, operator and remarks once, beside every
                     activity of every shift, each shift's Line and times once. */
                  const span = Math.max(1, r.shifts.reduce((n, s) => n + s.activities.length, 0));
                  const shifts = r.shifts.length ? r.shifts : [null];
                  return (
                    <tbody key={`${r.date} ${r.operatorName}`} className={band(i)}>
                      {shifts.map((s, si) => {
                        const lines = s ? s.activities : [null];
                        return (
                          <Fragment key={s?.shiftNo ?? 0}>
                            {lines.map((a, ai) => {
                              const first = si === 0 && ai === 0;
                              const line = first ? recordLine : "";
                              return (
                                <tr key={ai} className="bg-inherit">
                                  {first && <td rowSpan={span} className={`${cell("Date")} ${line}`}>{dmy(r.date)}</td>}
                                  {first && <td rowSpan={span} className={`${cell("Operator Name")} ${line}`}>{r.operatorName}</td>}
                                  {ai === 0 && (
                                    <>
                                      <td rowSpan={lines.length} className={`${cell("Line")} ${line}`}>{s?.line ?? "-"}</td>
                                      <td rowSpan={lines.length} className={`${cell("In-Time")} ${line}`}>{s?.inTime ?? "-"}</td>
                                      <td rowSpan={lines.length} className={`${cell("Out-Time")} ${line}`}>{s?.outTime ?? "-"}</td>
                                    </>
                                  )}
                                  <td className={`${cell("No.")} ${line}`}>{a?.no ?? "-"}</td>
                                  <td className={`${cell("Activity")} ${line}`}>{a?.description ?? "-"}</td>
                                  <td className={`${cell("Time From")} ${line}`}>{a?.from ?? "-"}</td>
                                  <td className={`${cell("Time To")} ${line}`}>{a?.to ?? "-"}</td>
                                  {first && <td rowSpan={span} className={`${cell("Output / Productivity")} ${line}`}>{r.remarks || "-"}</td>}
                                </tr>
                              );
                            })}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            </TableFrame>
          </div>
        )}
      </Card>
    </section>
  );
}
