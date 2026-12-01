'use client';

import { useCallback, useEffect, useRef, type FormEvent } from 'react';

/**
 * One submission at a time (change 6, 1 Dec 2026).
 *
 * Every Save / Update / Delete button is already disabled while its action
 * runs — but "disabled" arrives with React's next render, and a quick double
 * tap on a tablet can land a second submit before it does. React then QUEUES
 * the second one and runs it after the first: the same save sent twice. The
 * server refuses most repeats (a slab is claimed, a number is unique), but not
 * all — a new order, say — and a refused repeat still costs a round trip and
 * shows a needless error.
 *
 * This guard is the form's onSubmit: the first submit marks the form in
 * flight, synchronously, and any further submit is dropped (preventDefault,
 * which React honours by not running the action) until the form is idle
 * again. If React never takes a submit up, the mark lifts by itself after a
 * second, so a form can never be left stuck.
 */
export function useSubmitGuard(busy: boolean) {
  const inFlight = useRef(false);
  const started = useRef(false);

  useEffect(() => {
    if (busy) {
      started.current = true;
    } else {
      inFlight.current = false;
      started.current = false;
    }
  }, [busy]);

  return useCallback((event: FormEvent<HTMLFormElement>) => {
    if (inFlight.current) {
      event.preventDefault();
      return;
    }
    inFlight.current = true;
    window.setTimeout(() => {
      if (!started.current) inFlight.current = false;
    }, 1000);
  }, []);
}
