import { cn } from '@/lib/chromia/utils/cn';
import { label as labelClass } from '@/lib/chromia/ui';
import { ClearButton } from './clear-button';
import {
  BoardIcon,
  BoardKpiHead,
  boardCount,
  boardEdge,
  boardHint,
  boardTile,
  boardTileCompact,
  boardTileFace,
  boardValue,
  BOARD_CHIP,
  BOARD_DOT,
  type BoardIconName,
} from './kpi-board';

/**
 * Small presentational primitives shared by every screen.
 *
 * Deliberately not a component library — just the handful of shapes this
 * module repeats, so spacing and borders stay identical everywhere.
 */

// ------------------------------------------------------------ page header ---

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  size = 'md',
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: string;
  /** `lg` for a landing screen, where the title is the page's whole identity. */
  size?: 'md' | 'lg';
}) {
  return (
    <header className="mb-5 flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-brand-600 m-0 mb-1 text-[11px] font-semibold tracking-[0.14em] uppercase">{eyebrow}</p>
        ) : null}
        <h1
          className={cn(
            'm-0 leading-[1.2] font-semibold tracking-[-0.02em] break-words text-[#101828]',
            size === 'lg' ? 'text-[26px] sm:text-[30px]' : 'text-[22px] sm:text-[26px]',
          )}
        >
          {title}
        </h1>
        {description ? <p className="text-muted m-0 mt-1 text-sm">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

// ------------------------------------------------------------------- card ---

export function Card({
  children,
  className,
  padded = true,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div className={cn('border-line surface rounded-lg border', padded && 'p-5', className)}>
      {children}
    </div>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('mb-8', className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
          {description ? <p className="text-muted mt-0.5 text-xs">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ badge ---

/**
 * `stock`, `approved` and `processing` complete the six production places
 * (lib/chromia/constants/production-places.ts): Current Stock, Dispatched
 * (`done`), Approved, Sample Cutting (`hold`), Recalibration and In-Processing
 * each wear one colour across the ERP.
 */
export type Tone =
  | 'neutral'
  | 'active'
  | 'hold'
  | 'done'
  | 'recalibration'
  | 'waste'
  | 'stock'
  | 'approved'
  | 'processing'
  // Graded C → Trimming (7 Nov 2026).
  | 'trimming'
  // Rejected from Received from Recalibration (1 Dec 2026).
  | 'rejected';

/** Each tone's ink on its own tint, dark enough to read at 12px. */
const TONE_CLASS: Record<Tone, string> = {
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

const TONE_DOT: Record<Tone, string> = {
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

/** A status pill. Always carries its own text — never colour alone. */
export function Badge({
  children,
  tone = 'neutral',
  dot = true,
}: {
  children: React.ReactNode;
  tone?: Tone;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        'tone-pill',
        TONE_CLASS[tone],
      )}
    >
      {dot ? <span className={cn('inline-block size-1.5 rounded-full', TONE_DOT[tone])} /> : null}
      {children}
    </span>
  );
}

// -------------------------------------------------------------- stat tile ---

export function Stat({
  label,
  value,
  hint,
  tone = 'neutral',
  board = false,
  icon,
  compact = false,
  wide = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: Tone;
  /**
   * In a page's Dashboard (`SectionCard variant="board"`, 21 Dec 2026): the
   * same label, figure and hint as a KPI tile. The rest are for those tiles only.
   */
  board?: boolean;
  /** The tile's icon chip, in its colour, before the name. */
  icon?: BoardIconName;
  /** For Recalibration Tracking's row of six: a smaller tile with no icon. */
  compact?: boolean;
  /** A page's only KPI (Approved Slabs): one wide tile, icon and name on the left, the figure on the right. */
  wide?: boolean;
}) {
  if (board) {
    const shown = typeof value === 'number' ? boardCount(value) : value;
    if (wide) {
      return (
        <div className={cn(boardTileFace, 'flex flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-5 pb-[18px] sm:px-5')}>
          <span aria-hidden className={cn(boardEdge, BOARD_DOT[tone])} />
          {icon ? (
            <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-xl', BOARD_CHIP[tone])}>
              <BoardIcon name={icon} className="size-[22px]" />
            </span>
          ) : null}
          <div className="min-w-0 flex-[1_1_12rem]">
            <p className="m-0 text-sm font-semibold text-[#475467]">{label}</p>
            {hint ? <p className={cn(boardHint, 'mt-0.5')}>{hint}</p> : null}
          </div>
          <p className={cn(boardValue(value === 0), 'mt-0 text-[38px]')}>{shown}</p>
        </div>
      );
    }
    return (
      <div className={compact ? boardTileCompact : boardTile}>
        <BoardKpiHead label={label} tone={tone} icon={icon} compact={compact} />
        <p className={boardValue(value === 0, compact)}>{shown}</p>
        {hint ? <p className={boardHint}>{hint}</p> : null}
      </div>
    );
  }

  return (
    <div className="border-line surface h-full rounded-xl border p-5 shadow-[0_1px_3px_rgba(16,24,40,0.06),0_1px_2px_rgba(16,24,40,0.04)]">
      {/*
       * The label wraps rather than truncating. "Total Sample Cutting Slabs"
       * cut to "Total Sample Cutting Sla…" is a tile whose own name has to be
       * guessed, and the grid equalises the row height anyway, so a second
       * line costs nothing.
       */}
      <div className="flex items-start gap-2">
        <span
          className={cn('mt-[6px] inline-block size-1.5 shrink-0 rounded-full', TONE_DOT[tone])}
        />
        <span className="text-muted text-[11px] leading-[1.35] font-semibold tracking-[0.1em] uppercase">
          {label}
        </span>
      </div>
      <p className="mt-3 text-[30px] leading-none font-semibold tracking-tight tabular-nums">
        {value}
      </p>
      {hint ? <p className="text-muted mt-2 text-xs">{hint}</p> : null}
    </div>
  );
}

// ------------------------------------------------------------ empty state ---

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-muted rounded-xl border border-dashed border-[var(--line-strong)] bg-[#fafbfc] px-6 py-10 text-center text-sm">
      {children}
    </div>
  );
}

// ------------------------------------------------------------- form field ---

/**
 * Renders a label, colouring a trailing asterisk red.
 *
 * Labels are written as plain strings ("Batch Number *") so they stay easy to
 * read in the form source; the required marker is styled here rather than at
 * every call site.
 */
function RequiredLabel({ label }: { label: string }) {
  const trimmed = label.trimEnd();
  if (!trimmed.endsWith('*')) return <>{label}</>;

  return (
    <>
      {trimmed.slice(0, -1)}
      <span className="text-status-waste" aria-hidden>
        *
      </span>
      <span className="sr-only">required</span>
    </>
  );
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  badge,
  clearable = false,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  /** Optional pill shown beside the label — e.g. the chosen grade or outcome. */
  badge?: React.ReactNode;
  /**
   * A Clear button beside the control (`htmlFor`), on the Edit forms
   * (change 4, 1 Dec 2026): one tap empties it, and the save stores it empty —
   * or, for a required field, says so.
   */
  clearable?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex min-h-5 items-center gap-2">
        <label htmlFor={htmlFor} className={labelClass}>
          <RequiredLabel label={label} />
        </label>
        {badge}
        {/* In the label row, so the control keeps its full width on a tablet's
            three-column grid; a 44 px tall target that does not grow the row. */}
        {clearable && htmlFor ? <ClearButton target={htmlFor} label={label.replace(/\s*\*$/, '')} className="-my-3 ml-auto" /> : null}
      </div>
      {children}
      {hint && !error ? <p className="text-muted text-xs">{hint}</p> : null}
      {error ? <p className="text-status-waste text-xs">{error}</p> : null}
    </div>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="text-status-waste rounded-md bg-[color-mix(in_srgb,var(--color-status-waste)_8%,transparent)] px-3 py-2 text-sm"
    >
      {message}
    </p>
  );
}
