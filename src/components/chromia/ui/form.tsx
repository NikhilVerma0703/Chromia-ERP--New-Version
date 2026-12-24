import { cn } from '@/lib/chromia/utils/cn';

import { sectionLabel } from './kpi-board';

/**
 * Data-entry presentation kit.
 *
 * The long shop-floor forms (Slab Intake, Operator Entry) share this richer
 * treatment: taller controls, sectioned cards and a step rail. It sits beside
 * the leaner tokens in `lib/ui.ts`, which stay right for filter bars and
 * tables. Everything here is presentational — no field names, values or
 * handlers live in this file.
 *
 * 22 Dec 2026: the owner's picks of the design samples — KPI sections C (the
 * page's title and its KPIs as one deck) and Tables B (a ruled register). How
 * each adapts to a tablet, a laptop and a desktop is in globals.css, "Chromia:
 * full width, and a layout for each screen".
 */

/** Input, select and date control. Taller and softer than the shared token. */
export const field =
  'border-line surface h-11 w-full rounded-lg border px-3.5 text-[15px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[border-color,box-shadow] outline-none placeholder:text-muted hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-[var(--line)]';

/** Same, for a `select` — reserves room for the native chevron. */
export const selectField = `${field} pr-9`;

/**
 * The controls inside a table's row (Stock Outcome, Sent To, Alter From
 * Dispatched): 32px beside the text they sit with, 44px where the pointer is a
 * finger (globals.css), so a row's form stays on one line.
 */
export const rowField = 'row-field';
/** `inline-flex` and `rounded-lg` stay here, as on `slabChip`: one of these is a link. */
export const rowButton = 'row-button inline-flex rounded-lg';

/** A band under a table's title that searches it: the label, the field and its buttons on one line. */
export const searchBand = 'border-line flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b px-4 py-3';
export const bandLabel = 'text-[13px] font-semibold text-[#344054]';
export const bandButton =
  'inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line-strong)] bg-white px-3 text-[13px] font-medium text-[#344054] transition-colors hover:border-[#98a2b3] hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-[var(--line-strong)] disabled:hover:bg-white';

/** A slab number that opens something: a chip, so it reads as the row's way in. */
/** `inline-flex` and `rounded-md` stay here: the touch rules in globals.css read them. */
export const slabChip = 'slab-chip inline-flex rounded-md';

/** Previous / Next under a list. */
export const pageNav = 'border-line surface-muted flex items-center justify-between gap-3 border-t px-4 py-3 text-[13px]';

/** The count beside a table's title: "6 slabs on the racks". */
export const countPill =
  'inline-block rounded-full bg-white px-3 py-1 text-[12.5px] leading-[18px] font-medium text-[#475467] shadow-[inset_0_0_0_1px_var(--line)]';

export type Accent = 'brand' | 'grade' | 'active';

const ACCENT_STEP: Record<Accent, string> = {
  brand: 'bg-brand-50 text-brand-700',
  grade:
    'bg-[color-mix(in_srgb,var(--color-status-recalibration)_12%,transparent)] text-status-recalibration',
  active: 'bg-[color-mix(in_srgb,var(--color-status-active)_12%,transparent)] text-status-active',
};

const CARD_SHADOW = 'shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(15,76,92,0.18)]';

/**
 * A titled panel. The title and what belongs to it (a table's count) stand
 * together on the left; a button among the `actions` keeps to the right with
 * its own `ml-auto`. The step number, where there is one, sits in its own chip.
 */
export function SectionCard({
  step,
  title,
  accent = 'brand',
  size = 'md',
  actions,
  actionsWrap = false,
  padded = true,
  variant = 'card',
  heading,
  children,
}: {
  /** Optional step chip — omit for a plain titled card. */
  step?: string;
  title: string;
  accent?: Accent;
  /**
   * `lg` for a card that heads a whole section of a page rather than one block
   * inside a form — a bigger chip and title so the numbered sections read as
   * the page's structure and not as another panel.
   */
  size?: 'md' | 'lg';
  actions?: React.ReactNode;
  /** The actions take their own line when they do not fit beside a long title, instead of being squeezed there. */
  actionsWrap?: boolean;
  /** Off when the body is a full-bleed table. */
  padded?: boolean;
  /**
   * `board` is a page's Dashboard, the KPI section (22 Dec 2026, design C):
   * one deck holding the page's own title (`heading`) over its KPI tiles
   * (kpi-board.tsx), under the plant's teal edge.
   */
  variant?: 'card' | 'board';
  /** For `board`: the page's `PageHeader`, drawn at the top of the deck. */
  heading?: React.ReactNode;
  children: React.ReactNode;
}) {
  const large = size === 'lg';

  if (variant === 'board') {
    return (
      <section data-kpi-board="" className="relative overflow-hidden rounded-[20px] bg-white shadow-[0_0_0_1px_#edf0f3,0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(15,76,92,0.18)]">
        <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-[linear-gradient(90deg,#1f6d80,#2dd4bf,#7fb3bf)]" />
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 pt-6 pb-5 sm:px-6 xl:px-7 [&>header]:mb-0">
          {heading}
          <h2 className={`text-muted m-0 ${sectionLabel}`}>{title}</h2>
        </div>
        <div className="border-t border-[#eef0f3] bg-[linear-gradient(160deg,#f3f8f9_0%,#f8fafb_60%)] px-4 pt-5 pb-6 sm:px-6 xl:px-7">
          <div className="kpi-room">{children}</div>
        </div>
      </section>
    );
  }

  return (
    <section className={cn('border-line surface relative overflow-hidden rounded-2xl border', CARD_SHADOW)}>
      <header
        className={cn(
          'border-line flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4',
          large ? 'py-5 sm:px-6' : padded ? 'py-4 sm:px-6' : 'py-3',
        )}
      >
        {step ? (
          <span
            className={cn(
              'grid shrink-0 place-items-center rounded-md font-semibold tracking-wide tabular-nums',
              large ? 'size-9 rounded-lg text-[14px]' : 'size-7 text-[11px]',
              ACCENT_STEP[accent],
            )}
          >
            {step}
          </span>
        ) : null}
        <h2 className={cn('font-semibold tracking-tight', large ? 'text-[19px]' : 'text-[15px]')}>
          {title}
        </h2>
        {actions ? <div className={cn('flex min-w-0 flex-wrap items-center gap-2', actionsWrap ? 'flex-auto' : 'flex-1')}>{actions}</div> : null}
      </header>

      <div className={cn(padded && 'px-4 py-5 sm:px-6')}>{children}</div>
    </section>
  );
}

/** Two-column field grid with the generous gutters an ERP form wants. */
export function FieldGrid({
  children,
  columns = 2,
}: {
  children: React.ReactNode;
  columns?: 1 | 2 | 3 | 4;
}) {
  return (
    <div
      className={cn(
        'grid gap-x-6 gap-y-5',
        columns === 2 && 'sm:grid-cols-2',
        // Two a row on a tablet held upright, so no label wraps and the boxes stay level.
        columns === 3 && 'sm:grid-cols-2 lg:grid-cols-3',
        columns === 4 && 'sm:grid-cols-2 lg:grid-cols-4',
      )}
    >
      {children}
    </div>
  );
}

/** Sub-panel for the fields a chosen outcome pulls in. */
export function OutcomePanel({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="border-line surface-muted rounded-lg border p-5">
      <div className="mb-4 flex items-center gap-2.5">
        <h3 className={`text-muted ${sectionLabel}`}>
          {title}
        </h3>
        {badge}
      </div>
      {children}
    </div>
  );
}

/**
 * Table styling for the data screens (22 Dec 2026, the owner's pick, Tables B):
 * a ruled register. A grey header in plain, dark words over a firm rule, thin
 * lines between the columns, every second row faintly striped, and the row
 * under the pointer tinted.
 *
 * Full-bleed inside a `SectionCard`, so it carries no border or radius of its
 * own. Up to a laptop the headings may take two lines, so a column is only as
 * wide as what it holds; `data-pin` on the table keeps the slab number and the
 * Action column in view while the rest scrolls (globals.css).
 *
 * A row's and a cell's lines, stripes and padding are globals.css's too, not
 * classes here: the Stockyard sends thousands of rows, and a class list on
 * every cell would double the page.
 */
export const dataTable = {
  root: 'data-table w-full border-separate border-spacing-0 text-left text-[13px] text-[#101828]',
  head: '',
  th: 'border-r border-b-2 border-r-[#e4e7ec] border-b-[#d0d5dd] bg-[#f2f4f7] px-3 py-2.5 align-middle text-[12.5px] leading-snug font-semibold text-[#344054] last:border-r-0 2xl:whitespace-nowrap',
  row: '',
  td: '',
  tdMuted: 'text-[#475467]',
  tdNum: 'tabular-nums',
} as const;
