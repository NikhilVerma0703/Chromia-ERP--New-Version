'use client';

/**
 * CLEAR — one tap empties a field (change 4, 1 Dec 2026).
 *
 * A date picked by mistake cannot be emptied from a tablet's calendar, a
 * select has no "nothing" to tap back to once a value is chosen, and holding
 * Backspace in a pick-or-type list reopens the list on every key. So every
 * editable field on the Edit forms has its own Clear button beside it: a
 * 44 px target (the touch minimum), always in the same place.
 *
 * It empties the control it names the way typing would — through the
 * element's own value setter and a bubbling `input` / `change` event — so a
 * React-controlled field (ComboInput, TimeInput, a select held in state)
 * updates its state exactly as if the operator had deleted the text, and an
 * uncontrolled date input simply submits empty. What an empty field then
 * means is the save's to decide: an optional field is saved empty (null), a
 * required one is refused with its own message, never silently kept.
 */

const SETTERS = {
  INPUT: Object.getOwnPropertyDescriptor(globalThis.HTMLInputElement?.prototype ?? {}, 'value')?.set,
  SELECT: Object.getOwnPropertyDescriptor(globalThis.HTMLSelectElement?.prototype ?? {}, 'value')?.set,
  TEXTAREA: Object.getOwnPropertyDescriptor(globalThis.HTMLTextAreaElement?.prototype ?? {}, 'value')?.set,
} as const;

/** Empty one control as typing would, so React state follows. */
export function clearControl(element: HTMLElement | null): boolean {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)) return false;
  if (element.disabled || ('readOnly' in element && element.readOnly)) return false;
  const setter = SETTERS[element.tagName as keyof typeof SETTERS];
  if (setter) setter.call(element, '');
  else element.value = '';
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

export function ClearButton({
  target,
  label,
  className = '',
  compact = false,
}: {
  /** The id of the input, select or textarea to empty. */
  target: string;
  /** The field's name, for screen readers: "Clear Received Date". */
  label: string;
  className?: string;
  /** A 36 px button for the 36 px inputs of a table row. */
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      data-clear-for={target}
      aria-label={`Clear ${label}`}
      title={`Clear ${label}`}
      onClick={() => clearControl(document.getElementById(target))}
      className={`text-muted hover:text-status-waste inline-flex shrink-0 touch-manipulation items-center justify-center gap-1 rounded-lg text-xs font-semibold tracking-wide uppercase transition-colors select-none active:scale-[0.97] ${
        compact ? 'border-line surface hover:border-status-waste h-9 min-w-9 border' : 'h-11 min-w-11 px-2 max-lg:p-0'
      } ${className}`}
    >
      {/* Beside a table row's date, and in a narrow tablet column, a boxed ×
          (still a 44 px target, named for screen readers); wider, the word too. */}
      <span className={compact ? 'contents' : 'border-line surface grid size-7 place-items-center rounded-md border lg:contents'}>
        <svg aria-hidden viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <path d="M5 5l10 10M15 5L5 15" />
        </svg>
      </span>
      {compact ? null : <span className="max-lg:hidden">Clear</span>}
    </button>
  );
}
