"use client";

import { useEffect, useRef, useState } from "react";
import { bayKeyOpens, bayKeyStopped, bayPickChoices, bayPickNote } from "@/lib/inventory/bayPick";

/**
 * A slab's bay in the Finished Goods table, for the login that may change it
 * there (accessRules.mayPickBay; owner, 29 Dec 2026): press the bay, pick
 * another, and it is saved. No Edit, no Save, no editing mode.
 *
 * The bay is drawn as the plain cell draws it, with the browser's own list laid
 * over it unseen, so one press opens the list on a mouse and on a tablet alike.
 */
export function BayCell({ slab, bay, onPick }: {
  slab: number;
  bay: string | null;
  /** Saves it. Resolves to null when saved, or to what went wrong. */
  onPick: (slab: number, bay: string | null) => Promise<string | null>;
}) {
  // The bay just picked, shown from the moment it is picked until the row itself carries it.
  const [picked, setPicked] = useState<{ bay: string | null } | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [failed, setFailed] = useState<string | null>(null);
  const tick = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (tick.current) clearTimeout(tick.current); }, []);

  const shown = picked ? picked.bay : bay;

  const pick = async (value: string) => {
    if (state === "saving") return;
    const next = value === "" ? null : value;
    if (tick.current) clearTimeout(tick.current);
    setPicked({ bay: next }); setState("saving"); setFailed(null);
    const why = await onPick(slab, next);
    setPicked(null);
    setFailed(why);
    setState(why ? "idle" : "saved");
    if (!why) tick.current = setTimeout(() => setState("idle"), 2000);
  };

  return (
    <span className="relative -mx-3 -my-2 block px-3 py-2 hover:text-brand has-[:focus-visible]:rounded has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand">
      <span className={`whitespace-nowrap underline decoration-gray-300 decoration-dotted underline-offset-4 ${state === "saving" ? "text-gray-400" : ""}`}>{shown ?? "—"}</span>
      {state !== "idle" && (
        <span aria-hidden className="absolute right-0 top-2 text-xs">
          {state === "saving"
            ? <span className="mt-1 block h-2.5 w-2.5 animate-spin rounded-full border-2 border-gray-300 border-t-brand" />
            : <span className="font-bold text-emerald-600">✓</span>}
        </span>
      )}
      {failed && <span className="block text-[11px] leading-tight text-red-600" title={failed}>{bayPickNote(failed)}</span>}
      <span role="status" className="sr-only">{state === "saving" ? "Saving" : state === "saved" ? `Saved: ${shown ?? "no bay"}` : failed ? `${bayPickNote(failed)}: ${failed}` : ""}</span>
      <select
        aria-label={`Bay of slab ${slab}`}
        title="Click to change the bay"
        className="absolute inset-0 h-full min-h-0 w-full cursor-pointer appearance-none opacity-0 disabled:cursor-wait"
        value={shown ?? ""}
        disabled={state === "saving"}
        onChange={(e) => { e.currentTarget.blur(); void pick(e.target.value); }}
        onKeyDown={(e) => {
          // A closed list changes its value on an arrow, which here would save a bay nobody chose: open it instead.
          if (!bayKeyOpens(e)) return;
          // Safari cannot be told to open it: Space and Enter are left to it, and the other keys then do nothing.
          if (typeof e.currentTarget.showPicker !== "function" && /^( |Enter)$/.test(e.key)) return;
          e.preventDefault();
          try { e.currentTarget.showPicker(); } catch { /* the browser will not open it from here; nothing has changed */ }
        }}
        // A typed character is stopped where it arrives: one typed as an Alt code comes without a key press of its own.
        onKeyPress={(e) => { if (bayKeyStopped(e)) e.preventDefault(); }}
      >
        {bayPickChoices(shown).map((c) => <option key={c.value} value={c.value} hidden={c.hidden} disabled={c.hidden}>{c.label}</option>)}
      </select>
    </span>
  );
}
