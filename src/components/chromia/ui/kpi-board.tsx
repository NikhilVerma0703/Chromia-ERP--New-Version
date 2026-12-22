import { cn } from '@/lib/chromia/utils/cn';

import type { Tone } from '.';

/**
 * The KPI section of Stockyard, Dispatched, Approved Slabs, Trimming,
 * Recalibration, Recalibration Tracking and Orders (22 Dec 2026, the owner's
 * pick of the design samples: KPI sections C).
 *
 * Presentation only. Every page keeps its own KPIs, figures, hints, links and
 * click lines; this file holds the tile's anatomy, so the seven sections stay
 * one design: a coloured top edge, the icon chip and the name, the figure, the
 * hint and, on a tile that opens its rows, a click line. A tile spans one row
 * of its grid per part (CSS subgrid), so across a row every figure, hint and
 * click line sits level however many lines a long name takes. The deck around
 * them is form.tsx's `SectionCard variant="board"`; how many tiles stand in a
 * row on each screen is globals.css's `.kpi-grid`.
 */

/** A KPI's colour: the status palette the rest of Chromia uses. */
export const BOARD_DOT: Record<Tone, string> = {
  neutral: 'bg-status-pending',
  active: 'bg-status-active',
  hold: 'bg-status-hold',
  done: 'bg-status-done',
  recalibration: 'bg-status-recalibration',
  waste: 'bg-status-waste',
  stock: 'bg-status-stock',
  approved: 'bg-status-approved',
  processing: 'bg-status-processing',
  trimming: 'bg-status-trimming',
  rejected: 'bg-status-rejected',
};

/** The same colours for text (Orders' figures, as before the band). */
export const BOARD_TEXT: Record<Tone, string> = {
  neutral: 'text-muted',
  active: 'text-status-active',
  hold: 'text-status-hold',
  done: 'text-status-done',
  recalibration: 'text-status-recalibration',
  waste: 'text-status-waste',
  stock: 'text-status-stock',
  approved: 'text-status-approved',
  processing: 'text-status-processing',
  trimming: 'text-status-trimming',
  rejected: 'text-status-rejected',
};

/** The icon chip: the status colour's ink, on a tint of it. */
export const BOARD_CHIP: Record<Tone, string> = {
  neutral: 'text-[#475467] bg-[#f2f4f7]',
  active: 'text-[#155e6f] bg-[#e8f3f5]',
  hold: 'text-[#b45309] bg-[#fdf3e4]',
  done: 'text-[#15803d] bg-[#e9f7ee]',
  recalibration: 'text-[#7e22ce] bg-[#f4ecfd]',
  waste: 'text-[#b91c1c] bg-[#fdecec]',
  stock: 'text-[#1d4ed8] bg-[#ebf2ff]',
  approved: 'text-[#0e7490] bg-[#e6f6fa]',
  processing: 'text-[#475569] bg-[#eff2f6]',
  trimming: 'text-[#be185d] bg-[#fcebf3]',
  rejected: 'text-[#7c2d12] bg-[#f6ece7]',
};

/** Figures grouped to be read at a glance: 1,807. */
const count = new Intl.NumberFormat('en-IN');
export const boardCount = (n: number) => count.format(n);

/**
 * A small heading in capitals over a part of a page: OVERALL STATUS, CURRENT
 * STATUS, OVERALL PRODUCTION, a deck's DASHBOARD, a form's sub-heading. Bold and
 * 13px, as the owner asked (22 Dec 2026); each place sets its own colour.
 */
export const sectionLabel = 'text-[13px] leading-snug font-bold tracking-[0.1em] uppercase';

/** OVERALL STATUS / CURRENT STATUS: the heading and what it counts on one line, over their tiles. */
export const boardGroup = '[&+&]:mt-[22px]';
export const boardGroupHead = 'mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1';
export const boardGroupHeading = `m-0 shrink-0 text-[#475467] ${sectionLabel}`;
export const boardGroupAbout = 'text-muted m-0 min-w-0 flex-[1_1_20rem] text-[12.5px] leading-normal';

/** A tile's face: white, a hairline edge, clipped so its coloured top edge follows the corners. */
export const boardTileFace =
  'relative overflow-hidden rounded-xl bg-white shadow-[inset_0_0_0_1px_#e4e7ec,0_1px_2px_rgba(16,24,40,0.04)]';
/** The 3px edge along the top of a tile, in the KPI's colour. */
export const boardEdge = 'absolute inset-x-0 top-0 h-[3px]';
/** One grid row per part (`row-span-N` with the parent's rows), the gaps inside set by the parts' own margins. */
const tile = 'grid grid-rows-subgrid gap-y-0';
/** A tile that counts and nothing more: name, figure, hint. */
export const boardTile = cn(boardTileFace, tile, 'row-span-3 px-4 pt-[18px] pb-4');
/** Recalibration Tracking's row of six: a smaller tile. */
export const boardTileCompact = cn(boardTileFace, tile, 'row-span-3 px-3.5 pt-4 pb-3.5');
/** A tile that opens (and closes) its own rows: name, figure, hint and its click line; marked while its rows are shown. */
export const boardTileLink = (active: boolean) =>
  cn(
    'relative overflow-hidden rounded-xl bg-white',
    tile,
    'row-span-4 px-4 pt-[18px] pb-4 transition-shadow outline-none',
    active
      ? 'shadow-[inset_0_0_0_1.5px_#1f6d80,0_1px_2px_rgba(16,24,40,0.04)]'
      : 'shadow-[inset_0_0_0_1px_#e4e7ec,0_1px_2px_rgba(16,24,40,0.04)] hover:shadow-[inset_0_0_0_1px_#7fb3bf,0_8px_18px_-10px_rgba(15,76,92,0.35)]',
  );

/** The figure: the page's ink, a quieter grey at zero. */
export const boardValue = (zero: boolean, compact = false) =>
  cn(
    'm-0 leading-none font-semibold tracking-[-0.02em] tabular-nums',
    compact ? 'mt-2.5 text-[24px]' : 'mt-3.5 text-[30px]',
    zero ? 'text-[#858e9d]' : 'text-[#101828]',
  );
/** The line under the figure saying what it counts. */
export const boardHint = 'text-muted m-0 mt-1.5 text-[12.5px] leading-[1.45]';
/** A second figure line (Orders: "3 PIs · 7 orders"). */
export const boardSub = 'm-0 mt-1.5 text-[12.5px] leading-[1.45] font-medium text-[#475467] tabular-nums';
/** "Click to View Slabs →", the tile's click line: a pill, level across the row; solid while its rows are shown. */
export const boardCta = (active: boolean) =>
  cn(
    'm-0 mt-3.5 inline-flex min-h-[26px] items-center gap-1 self-end justify-self-start px-2.5 text-xs leading-[1.35] font-semibold',
    active ? 'bg-brand-600 rounded-[10px] py-[5px] text-white [text-wrap:balance]' : 'bg-brand-50 text-brand-600 rounded-full py-1',
  );

/** Orders' search: the page's own field and button. */
export const boardField =
  'border-line surface h-11 w-full rounded-lg border pr-3.5 pl-10 text-[15px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[border-color,box-shadow] outline-none placeholder:text-muted hover:border-line-strong focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
export const boardButton =
  'bg-brand-600 hover:bg-brand-700 inline-flex h-11 items-center justify-center rounded-lg px-6 text-sm font-semibold text-white shadow-[0_1px_2px_rgba(16,24,40,0.12)] transition-colors';
export const boardLabel = 'text-[13px] font-medium text-[#344054]';

// ----------------------------------------------------------------- icons ---

const ICONS = {
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  stack: (
    <>
      <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </>
  ),
  truck: (
    <>
      <path d="M2.5 6.5h11v9h-11zM13.5 9.5h4l3 3v3h-7" />
      <circle cx="6.5" cy="17.5" r="1.8" />
      <circle cx="16.5" cy="17.5" r="1.8" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.2 2.7 2.7L16.2 9.4" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M8.6 7.5 20 18M8.6 16.5 20 6" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4M8 14h3" />
    </>
  ),
  calendarPrev: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="m12.5 13-2 2 2 2" />
    </>
  ),
  crop: (
    <>
      <path d="M6 2.5v13.5a2 2 0 0 0 2 2h13.5" />
      <path d="M18 21.5V8a2 2 0 0 0-2-2H2.5" />
    </>
  ),
  recal: (
    <>
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" />
      <path d="M4 3.5V8h4.5" />
      <path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" />
      <path d="M20 20.5V16h-4.5" />
    </>
  ),
  send: (
    <>
      <path d="M7 17 17 7" />
      <path d="M8.5 7H17v8.5" />
    </>
  ),
  receive: (
    <>
      <path d="M17 7 7 17" />
      <path d="M15.5 17H7V8.5" />
    </>
  ),
  hourglass: <path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" />,
  clipboard: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13h5l1.5 3h5l1.5-3h5" />
      <path d="M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6Z" />
    </>
  ),
  package: (
    <>
      <path d="M12 3 3.5 7.5v9L12 21l8.5-4.5v-9L12 3Z" />
      <path d="m8.5 12 2.5 2.5 4.5-4.5" />
    </>
  ),
  xCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6M15 9l-6 6" />
    </>
  ),
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  clipboardCheck: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V3h6v1" />
      <path d="m9 13 2 2 4-4" />
    </>
  ),
  printer: (
    <>
      <path d="M7 9V3.5h10V9" />
      <rect x="3" y="9" width="18" height="8" rx="2" />
      <path d="M7 14h10v6.5H7z" />
    </>
  ),
  printerOff: (
    <>
      <path d="M7 9V3.5h10V9" />
      <path d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
      <path d="M3 3l18 18" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
} as const;

export type BoardIconName = keyof typeof ICONS;

/** A line icon, drawn in the current text colour. */
export function BoardIcon({ name, className }: { name: BoardIconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      {ICONS[name]}
    </svg>
  );
}

/**
 * A tile's top line: the coloured edge, the icon chip in the status colour (a
 * dot where the tile has no icon) and the KPI's name, as written. The name
 * wraps rather than truncating, as on every Chromia tile. `compact` is
 * Recalibration Tracking's row of six: the name alone, a size smaller.
 */
export function BoardKpiHead({
  label,
  tone,
  icon,
  compact = false,
}: {
  label: React.ReactNode;
  tone: Tone;
  icon?: BoardIconName;
  compact?: boolean;
}) {
  return (
    <div className={cn('flex gap-2.5', compact ? 'items-start' : 'items-center')}>
      <span aria-hidden className={cn(boardEdge, BOARD_DOT[tone])} />
      {icon && !compact ? (
        <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-[10px]', BOARD_CHIP[tone])}>
          <BoardIcon name={icon} className="size-[18px]" />
        </span>
      ) : null}
      <p className={cn('m-0 min-w-0 flex-1 leading-[1.35] font-semibold break-words text-[#475467]', compact ? 'text-xs' : 'text-[12.5px]')}>{label}</p>
    </div>
  );
}
