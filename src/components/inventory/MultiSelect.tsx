"use client";

// A PICK-LIST THAT TAKES SEVERAL VALUES (owner, 17 Nov 2026: "make these filters
// multiple select"), for the eight filter boxes of the Finished Goods slab table.
//
// It LOOKS like the select it replaces (the caller hands it the same classes)
// and holds its picks as ONE string (lib/inventory/filterValues MULTI_SEP), so
// the screen's filter state keeps its shape and anything that sets a single
// value (a KPI card, Stock by Design) still shows as picked here.
//
// THE PICKS APPLY WHEN THE LIST CLOSES, not on every tick: each change re-reads
// the table, the cards and the count, so four ticks would be four searches.
// It closes, and applies, on Done, on a click outside, and when the keyboard's
// focus leaves the box (Tab), so a list is never left open with ticks nobody
// applied, and two lists are never open at once. Escape closes without
// applying. Clear empties the box and applies. It closes ONCE (review of
// 17 Nov 2026).
//
// A CLICK OUTSIDE APPLIES WHEN THE BUTTON IS RELEASED, NOT WHEN IT IS PRESSED.
// Applying re-runs the search, and the screen above the boxes can change height
// with it (the sentence over the cards comes and goes). Done at the press, that
// moved the thing being clicked out from under the pointer before the release:
// measured on the local copy, a click on a second box, or on Search, did
// nothing at all. At the release the browser has already settled what was
// clicked, and the screen has the new picks before that control's own handler
// runs (a KPI card, Clear and Search each still have the last word).
import { useEffect, useRef, useState } from "react";
import { joinMulti, splitMulti } from "@/lib/inventory/filterValues";

export type MultiOption = { value: string; label: string };

export function MultiSelect({ value, onChange, options, anyLabel, countWord, className, title }: {
  /** The box's picks, joined by MULTI_SEP; "" is "any". */
  value: string;
  onChange: (next: string) => void;
  options: readonly MultiOption[];
  /** What the box reads with nothing picked: "Any grade". */
  anyLabel: string;
  /** The plural for a long selection: "3 grades". */
  countWord: string;
  className: string;
  title?: string;
}) {
  const picked = splitMulti(value);
  // A value something else picked that this list does not offer stays shown and ticked, or the box would read
  // "any" over a table that IS filtered (the guard each of the old selects carried, here once for all of them).
  const all: MultiOption[] = [...options, ...picked.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: v }))];
  const labelOf = (v: string) => all.find((o) => o.value === v)?.label ?? v;

  const [open, setOpen] = useState(false);
  // The same fact as `open`, readable at once: `open` is only false after the next render, and both ways of
  // leaving the box can fire before it.
  const isOpen = useRef(false);
  const [draft, setDraft] = useState<string[]>(picked);
  const box = useRef<HTMLDivElement>(null);
  // A press that began outside the open box: it is applied at the release, and the loss of focus that the
  // same press causes must not apply it early.
  const pressedOutside = useRef(false);

  // In the list's own order, so the same picks always make the same string.
  const ordered = (list: readonly string[]) => joinMulti(all.map((o) => o.value).filter((v) => list.includes(v)));
  const close = (apply: boolean, list: readonly string[] = draft) => {
    if (!isOpen.current) return;
    isOpen.current = false;
    setOpen(false);
    if (!apply) return;
    const next = ordered(list);
    if (next !== ordered(picked)) onChange(next);
  };
  const toggle = () => {
    if (isOpen.current) close(true);
    else { isOpen.current = true; setDraft(picked); setOpen(true); }
  };

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { pressedOutside.current = !!box.current && !box.current.contains(e.target as Node); };
    const up = () => { if (pressedOutside.current) { pressedOutside.current = false; close(true); } };
    // Capture, so they run before anything the press lands on.
    document.addEventListener("mousedown", down, true);
    document.addEventListener("mouseup", up, true);
    return () => { document.removeEventListener("mousedown", down, true); document.removeEventListener("mouseup", up, true); };
    // `draft` is a dependency on purpose: the listener must apply the picks as they stand now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft, value]);

  const names = picked.map(labelOf);
  const text = picked.length === 0 ? anyLabel
    : names.join(", ").length <= 24 ? names.join(", ")
    : `${picked.length} ${countWord}`;

  return (
    <div ref={box} className="relative" title={title}
      // Focus gone to something outside the box by the KEYBOARD (Tab): close and apply. A press of the mouse
      // outside also takes the focus away, but that one waits for the release (above).
      onBlur={(e) => { if (!pressedOutside.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) close(true); }}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "Escape") { e.stopPropagation(); close(false); }
        // Enter on a tick box applies the picks; it must not submit the search form with the old ones.
        // Enter on a button is that button's own press (Clear clears, Done applies, the box closes).
        if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") { e.preventDefault(); close(true); }
      }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={toggle}
        className={`${className} flex items-center justify-between gap-2 bg-white text-left`}>
        <span className="truncate">{text}</span>
        <span aria-hidden className="shrink-0 text-[10px] text-gray-500">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        // tabIndex -1: a click on the list's own padding keeps the focus inside the box, so it is not read as leaving it.
        <div role="listbox" aria-multiselectable tabIndex={-1} className="absolute left-0 z-30 mt-1 w-full min-w-[14rem] rounded-lg border border-gray-200 bg-white shadow-lg outline-none">
          <div className="max-h-64 overflow-auto p-1">
            {all.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-800 hover:bg-gray-50">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-[#0f4c5c]" checked={draft.includes(o.value)}
                  onChange={() => setDraft((d) => (d.includes(o.value) ? d.filter((x) => x !== o.value) : [...d, o.value]))} />
                <span className="min-w-0 break-words">{o.label}</span>
              </label>
            ))}
            {all.length === 0 && <p className="px-2 py-1.5 text-sm text-gray-500">Nothing to pick.</p>}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-2 py-1.5">
            <button type="button" className="text-xs text-gray-600 underline" onClick={() => close(true, [])}>Clear</button>
            <span className="text-[11px] text-gray-400">{draft.length ? `${draft.length} picked` : "any"}</span>
            <button type="button" className="rounded-md bg-brand px-3 py-1 text-xs font-medium text-white hover:bg-brand-dark" onClick={() => close(true)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
