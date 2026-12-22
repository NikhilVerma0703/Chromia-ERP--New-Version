'use client';

import { useEffect, useRef } from 'react';

/**
 * Brings a table the dashboard has just opened into view (21 Dec 2026).
 *
 * The three clickable KPIs open their table under the deck and its two cards,
 * taller than most screens, so without this a click would seem to do nothing.
 * Mount it with the view as its key: each table opened scrolls once, smoothly
 * unless the device asks for reduced motion.
 */
export function ShowOnOpen({ children }: { children: React.ReactNode }) {
  const here = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    here.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  }, []);

  return (
    <div ref={here} className="scroll-mt-4">
      {children}
    </div>
  );
}
