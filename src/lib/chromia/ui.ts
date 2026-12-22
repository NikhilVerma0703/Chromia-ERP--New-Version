/**
 * Shared UI class tokens.
 *
 * One definition per control type, so every form and table in the module looks
 * the same without a component library. Compose with `cn()` when a caller needs
 * to add layout classes.
 */

export const control =
  'border-line surface w-full rounded-md border px-3 py-2 text-sm transition-colors placeholder:text-muted';

export const label = 'text-muted text-xs font-medium';

export const button = {
  primary:
    'bg-brand-600 hover:bg-brand-700 inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-55',
  secondary:
    'border-line surface hover:border-line-strong inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55',
  success:
    'bg-status-done inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55',
  danger:
    'bg-status-waste inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55',
  recalibration:
    'bg-status-recalibration inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55',
  ghost:
    'text-muted hover:text-foreground inline-flex items-center justify-center rounded-md px-3 py-2 text-sm transition-colors',
} as const;

export const table = {
  // Tables B (22 Dec 2026), as `dataTable` in components/chromia/ui/form.tsx.
  wrapper: 'border-line surface overflow-x-auto rounded-2xl border shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(15,76,92,0.18)]',
  root: 'data-table w-full border-separate border-spacing-0 text-left text-[13px] text-[#101828]',
  head: '',
  th: 'border-r border-b-2 border-r-[#e4e7ec] border-b-[#d0d5dd] bg-[#f2f4f7] px-3 py-2.5 align-middle text-[12.5px] leading-snug font-semibold text-[#344054] last:border-r-0 2xl:whitespace-nowrap',
  row: '',
  td: '',
  tdMuted: 'text-[#475467]',
  tdNum: 'tabular-nums',
  foot: 'border-line-strong surface-muted border-t font-semibold',
} as const;

export const link = 'text-brand-600 hover:text-brand-700 font-medium transition-colors';
