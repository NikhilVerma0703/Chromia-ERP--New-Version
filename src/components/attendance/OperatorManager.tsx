"use client";
/**
 * + Add Operator: the panel behind the button of that name, in Attendance and
 * (19 Dec 2026) in Daily Activities. One panel over one list, through
 * Attendance's own API from both, so a name added on either page is on both,
 * in both ERPs, on their next read. This file is the SAME in Robo and Chromia.
 *
 * It is drawn only for a login that may keep the list (rights.roster: the Plant
 * In-Charge and above). The API asks again (lib/attendance/server.ts).
 */
import { useState } from "react";
import { btnDanger, btnGhost, btnPrimary, inp } from "@/components/commercial/invoices/ui";

export interface Operator { id: string; name: string; isActive: boolean }

/** Add, rename and remove operators. */
export function OperatorManager(props: {
  operators: Operator[]; failed: boolean;
  call: (path: string, init?: RequestInit) => Promise<unknown>;
  setError: (m: string) => void;
  onChanged: (message: string, note: boolean) => void | Promise<void>;
}) {
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState("");

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    props.setError("");
    try {
      const out = await fn();
      const d = out as { deactivated?: boolean; name?: string };
      if (d?.deactivated) {
        await props.onChanged(`${d.name} has attendance or leave on record, so they have been taken off the roster rather than deleted — their history is kept.`, true);
      } else {
        await props.onChanged(message, false);
      }
    } catch (e) {
      props.setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-5 rounded-xl border border-gray-200 bg-white p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Operators</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="New operator's name"
          className={`${inp} sm:max-w-xs`} />
        <button type="button" className={btnPrimary} disabled={busy || !adding.trim()}
          onClick={() => run(async () => {
            const r = await props.call("operators", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: adding }),
            });
            setAdding("");
            return r;
          }, `${adding.trim()} added.`)}>Add</button>
      </div>
      {props.failed && <p className="mb-2 text-xs font-medium text-red-600">The operator list could not be read. Reload the page to try again.</p>}
      <ul className="space-y-1.5">
        {props.operators.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-2 text-sm">
            {renaming === o.id ? (
              <>
                <input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} aria-label={`New name for ${o.name}`} className={`${inp} sm:max-w-xs`} />
                <button type="button" className={btnPrimary} disabled={busy}
                  onClick={() => run(async () => {
                    const r = await props.call(`operators/${o.id}`, {
                      method: "PATCH", headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: renameTo }),
                    });
                    setRenaming(null);
                    return r;
                  }, "Name changed.")}>Save</button>
                <button type="button" className={btnGhost} onClick={() => setRenaming(null)}>Cancel</button>
              </>
            ) : (
              <>
                <span className={`flex-1 ${o.isActive ? "text-gray-800" : "text-gray-400"}`}>
                  {o.name}{!o.isActive && " (off the roster)"}
                </span>
                <button type="button" className={btnGhost} onClick={() => { setRenaming(o.id); setRenameTo(o.name); }}>Rename</button>
                {o.isActive ? (
                  <button type="button" className={btnDanger} disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`Remove ${o.name}? Someone with attendance or leave on record is taken off the roster instead, and their history is kept.`)) return;
                      void run(() => props.call(`operators/${o.id}`, { method: "DELETE" }), `${o.name} removed.`);
                    }}>Remove</button>
                ) : (
                  <button type="button" className={btnGhost} disabled={busy}
                    onClick={() => run(() => props.call(`operators/${o.id}`, {
                      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: true }),
                    }), `${o.name} is back on the roster.`)}>Restore</button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
