'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';

import { field } from '@/components/chromia/ui/form';
import { SLAB_SEARCH_PARAM } from '@/lib/chromia/kpi-slab-search';

/** How long after the last key the list narrows. */
const DEBOUNCE_MS = 300;

const clearButton =
  'border-line surface hover:border-line-strong inline-flex h-11 shrink-0 items-center justify-center rounded-lg border px-5 text-sm font-medium transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-[var(--line)] disabled:hover:bg-transparent';

/**
 * Search by Slab Number — the band at the top of a Current Status card's list
 * on the Recalibration and Trimming Dashboards (30 Nov 2026).
 *
 * The list narrows as the slab number is typed (a moment after the last key,
 * or at once on Enter): the search rides in the URL beside the card (`view`)
 * and the page's other filters, and the server narrows that card's rows —
 * every page of them — so nothing outside the card is ever shown. Clear Search
 * empties it and shows the card's whole list again. A GET form underneath, so
 * Enter still searches without JavaScript.
 *
 * Keyed on the card by the page, so another card starts unsearched.
 */
export function KpiSlabSearch({
  action,
  query,
  value,
  cardLabel,
  shown,
  total,
}: {
  /** The page's route (APP_ROUTES.recalibrations / .trimming). */
  action: string;
  /** The page's query without the search — the card and Find a Slab's fields, kept. */
  query: string;
  /** The search the page was drawn with. */
  value: string;
  /** The card's name, e.g. "Received from Trimming". */
  cardLabel: string;
  /** Rows the search found (every page of them). */
  shown: number;
  /** Rows in the card before the search. */
  total: number;
}) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [text, setText] = useState(value);
  const [pending, startTransition] = useTransition();

  // A search changed from elsewhere (Find a Slab, Back) shows here — but never
  // over what the operator is typing.
  useEffect(() => {
    if (document.activeElement !== input.current) setText(value);
  }, [value]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (next: string) => {
    clearTimeout(timer.current);
    const params = new URLSearchParams(query);
    const wanted = next.trim();
    if (wanted) params.set(SLAB_SEARCH_PARAM, wanted);
    const qs = params.toString();
    startTransition(() => router.replace(`${action}${qs ? `?${qs}` : ''}`, { scroll: false }));
  };

  const clear = () => {
    setText('');
    search('');
    input.current?.focus();
  };

  const searching = Boolean(value);
  const slabs = (n: number) => `${n} ${n === 1 ? 'slab' : 'slabs'}`;

  return (
    <form
      role="search"
      aria-label={`Search ${cardLabel} by Slab Number`}
      method="get"
      action={`${action}#records`}
      onSubmit={(event) => {
        event.preventDefault();
        search(text);
      }}
      className="border-line flex flex-wrap items-end gap-3 border-b py-4 pr-6 pl-7"
      data-kpi-search
    >
      {[...new URLSearchParams(query)].map(([name, kept]) => (
        <input key={name} type="hidden" name={name} value={kept} />
      ))}

      <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-80">
        <label htmlFor={id} className="text-sm font-medium">
          Search by Slab Number
        </label>
        <div className="relative">
          <svg
            aria-hidden
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            className="text-muted pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
          >
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m13 13 4 4" />
          </svg>
          <input
            ref={input}
            id={id}
            name={SLAB_SEARCH_PARAM}
            type="search"
            value={text}
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => search(next), DEBOUNCE_MS);
            }}
            placeholder="Full or part of a slab number"
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${id}-result`}
            className={`${field} pl-10 font-mono [&::-webkit-search-cancel-button]:hidden`}
          />
        </div>
      </div>

      <button type="button" onClick={clear} disabled={!text && !searching} className={clearButton}>
        Clear Search
      </button>

      <p id={`${id}-result`} role="status" aria-live="polite" className="text-muted w-full text-sm sm:w-auto sm:flex-1 sm:py-3">
        {pending ? (
          'Searching…'
        ) : searching ? (
          <>
            <span className="font-semibold text-[var(--fg)] tabular-nums">{shown}</span> of {slabs(total)} in {cardLabel}{' '}
            {shown === 1 ? 'matches' : 'match'} “<span className="font-mono text-[var(--fg)]">{value}</span>”
          </>
        ) : (
          <>
            {slabs(total)} in {cardLabel} — the list narrows as you type.
          </>
        )}
      </p>
    </form>
  );
}
