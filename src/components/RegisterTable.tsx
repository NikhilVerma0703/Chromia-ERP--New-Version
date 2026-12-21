"use client";
/**
 * The look of a register read as a table (owner, 19 Dec 2026): Daily Activities
 * and Attendance's Downloads results, drawn from the same strings so the two
 * stay one design. This file is the SAME in Robo and Chromia.
 *
 * The colours are the ERP's Pacific teal at four strengths: the header, the
 * hovered row, the alternate row and the grid. Every cell has a line on its
 * right and above it, and the frame draws the outside. The lines belong to the
 * cells (border-separate), because a collapsed border does not move with a
 * pinned column.
 *
 * `!py`: globals.css gives Chromia's cells its own padding on a touch screen,
 * and these tables are the same in both ERPs.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

export const table = "w-full border-separate border-spacing-0 text-left text-sm text-gray-700";
/** A column heading. Add `text-center` over a centred column. */
export const headCell = "border-r border-[#bccdd4] bg-[#d9e5e9] px-3 !py-3 align-middle text-[13px] font-bold text-brand-dark last:border-r-0";
/** A cell. Its background is its row's, so a pinned cell hides what passes under it. */
export const bodyCell = "border-r border-t border-[#d5dfe3] bg-inherit px-3 !py-2.5 align-middle last:border-r-0";
/** The line between two records, over the lines inside one. */
export const recordLine = "!border-t-[#b3c5cd]";
/** A record's background: plain and tinted by turns, and stronger under the pointer. */
export const band = (n: number) => `${n % 2 ? "bg-[#f3f7f8]" : "bg-white"} transition-colors hover:bg-[#e4eff2]`;
/** The total under a table. */
export const footCell = "border-r border-t-2 border-[#bccdd4] border-t-brand-light bg-[#e6eef1] px-3 !py-3 font-bold text-brand-dark last:border-r-0";

/**
 * The frame: rounded, ruled round the outside, and scrolling sideways where the
 * table is wider than the screen. A tablet shows no scrollbar, so the edge with
 * more behind it is shaded. It is the container its table's `@container` widths
 * are read from, and it says what has gone out of sight, so a pinned column can
 * cast a shadow over it: `group-data-[scrolled]/frame:` on the left,
 * `group-data-[more]/frame:` on the right.
 */
export function TableFrame({ children, edge = "" }: {
  children: ReactNode;
  /** Classes for the shaded edge. A table that pins its last column hides it. */
  edge?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    read();
    el.addEventListener("scroll", read, { passive: true });
    const watch = new ResizeObserver(read);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => { el.removeEventListener("scroll", read); watch.disconnect(); };
  }, []);
  return (
    <div
      data-scrolled={more.left || undefined} data-more={more.right || undefined}
      className="group/frame relative overflow-hidden rounded-xl border border-[#b3c5cd] [container-type:inline-size]"
    >
      <div ref={box} className="overflow-x-auto">{children}</div>
      {more.right && <div aria-hidden className={`pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-brand-dark/15 to-transparent ${edge}`} />}
    </div>
  );
}
