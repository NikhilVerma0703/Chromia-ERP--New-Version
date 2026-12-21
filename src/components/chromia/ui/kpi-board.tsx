import { cn } from '@/lib/chromia/utils/cn';

import type { Tone } from '.';

/**
 * The dark KPI band (the owner's pick, 21 Dec 2026 — sample B of the page KPI
 * samples): the Dashboard section of Stockyard, Dispatched, Approved Slabs,
 * Trimming, Recalibration, Recalibration Tracking and Orders in the look of
 * the Production dashboard's board.
 *
 * Presentation only. Every page keeps its own KPIs, figures, hints, links and
 * click lines; this file holds the colours, the icons and the card shapes, so
 * the seven bands stay one design. `SectionCard variant="board"` draws the band,
 * `Stat board` a counting tile, and the pages' clickable cards use the class
 * strings below.
 */

/** A KPI's colour on the band: the status colour, lifted so it still shows on the dark. */
export const BOARD_DOT: Record<Tone, string> = {
  neutral: 'bg-[#94a3b8]',
  active: 'bg-[#5ec4d6]',
  hold: 'bg-[#fbbf24]',
  done: 'bg-[#4ade80]',
  recalibration: 'bg-[#c084fc]',
  waste: 'bg-[#f87171]',
  stock: 'bg-[#60a5fa]',
  approved: 'bg-[#22d3ee]',
  processing: 'bg-[#94a3b8]',
  trimming: 'bg-[#f472b6]',
  rejected: 'bg-[#e07a4a]',
};

/** The same colours for text and icons. */
export const BOARD_TEXT: Record<Tone, string> = {
  neutral: 'text-[#94a3b8]',
  active: 'text-[#5ec4d6]',
  hold: 'text-[#fbbf24]',
  done: 'text-[#4ade80]',
  recalibration: 'text-[#c084fc]',
  waste: 'text-[#f87171]',
  stock: 'text-[#60a5fa]',
  approved: 'text-[#22d3ee]',
  processing: 'text-[#94a3b8]',
  trimming: 'text-[#f472b6]',
  rejected: 'text-[#e07a4a]',
};

/** Figures as on the Production dashboard: 1,807 — the same number, grouped to be read at a glance. */
const count = new Intl.NumberFormat('en-IN');
export const boardCount = (n: number) => count.format(n);

/** OVERALL STATUS / CURRENT STATUS: a panel of its own inside the band. */
export const boardGroup = 'rounded-2xl border border-[#1e3a44] bg-[#11272f] p-4 sm:p-[18px]';
export const boardGroupHead = 'mb-3.5 flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5';
export const boardGroupHeading = 'm-0 text-xs font-bold tracking-[0.14em] whitespace-nowrap text-white';
export const boardGroupAbout = 'm-0 flex-[1_1_22rem] text-[13px] leading-normal text-[#9fb3bb]';

const tile = 'flex h-full flex-col rounded-[14px] border p-[18px] text-[#f1f5f9]';
/** A tile that counts and nothing more. */
export const boardTile = `${tile} border-[#1e3a44] bg-[#0d2128]`;
/** The rows of five or six: a little less padding, so the names keep their room on a laptop. */
export const boardTileCompact = 'p-3.5';
/** A tile that opens (and closes) its own rows: a brighter edge, and lit while its rows are shown. */
export const boardTileLink = (active: boolean, compact = false) =>
  cn(
    tile,
    compact && boardTileCompact,
    'transition-colors hover:border-[#5ec4d6] hover:bg-[#10303a]',
    active ? 'border-[#5ec4d6] bg-[#10303a] ring-2 ring-[#5ec4d6]/35' : 'border-[#2f6b7a] bg-[#0d2128]',
  );

/** The figure: white, or a quieter grey at zero, as on the Production dashboard. */
export const boardValue = (zero: boolean) =>
  cn('m-0 mt-3.5 text-[38px] leading-none font-extrabold tracking-tight tabular-nums', zero ? 'text-[#8aa1aa]' : 'text-white');
/** The line under the figure saying what it counts. */
export const boardHint = 'm-0 mt-2 text-[12.5px] leading-[1.45] text-[#9fb3bb]';
/** A second figure line (Orders: "3 PIs · 7 orders"). */
export const boardSub = 'm-0 mt-2 text-[12.5px] leading-[1.45] font-medium text-[#c8d6db] tabular-nums';
/** "Click to View Slabs →", at the foot of a clickable tile. */
export const boardCta = 'm-0 mt-auto pt-3 text-[13px] font-semibold text-[#5ec4d6]';

/** Orders' search on the band. */
export const boardField =
  'h-11 w-full rounded-lg border border-[#2f6b7a] bg-[#0d2128] pr-3.5 pl-10 text-[15px] text-[#f1f5f9] outline-none transition-[border-color,box-shadow] placeholder:text-[#8aa1aa] hover:border-[#5ec4d6] focus:border-[#5ec4d6] focus:ring-2 focus:ring-[#5ec4d6]/30';
export const boardButton =
  'inline-flex h-11 items-center justify-center rounded-lg bg-[#5ec4d6] px-6 text-sm font-bold text-[#0a1c22] transition-colors hover:bg-[#86d5e2]';
export const boardLabel = 'text-[13px] font-medium text-[#c8d6db]';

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
 * A tile's top line: the colour dot, the KPI's name in capitals and, on a
 * full-size tile, its icon. The name wraps rather than truncating, as on every
 * Chromia tile. `compact` is for the rows of five or six: no icon, the name a
 * size smaller and the dot set in its first line, so a long word such as
 * RECALIBRATION has the tile's whole width on the next line even on a laptop.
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
  if (compact) {
    return (
      <div className="min-w-0 text-[10px] leading-[1.4] font-semibold tracking-[0.03em] break-words text-[#c8d6db] uppercase">
        <span aria-hidden className={cn('mr-1.5 inline-block size-2 rounded-full align-[0.5px]', BOARD_DOT[tone])} />
        {label}
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <span className={cn('mt-1 inline-block size-[9px] shrink-0 rounded-full', BOARD_DOT[tone])} />
      <span className="min-w-0 text-xs leading-[1.35] font-semibold tracking-[0.08em] break-words text-[#c8d6db] uppercase">{label}</span>
      {icon ? <BoardIcon name={icon} className={cn('ml-auto size-[18px] opacity-90', BOARD_TEXT[tone])} /> : null}
    </div>
  );
}
