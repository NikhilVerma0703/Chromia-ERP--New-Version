/*
 * THE ORDERS TABLE'S LOOK (the owner, 7 Dec 2026): a spreadsheet. Every cell
 * is ruled on its right and bottom, one colour and thickness throughout —
 * separate borders (border-spacing 0), not collapsed ones, so each cell keeps
 * its own lines while the table scrolls sideways under the sticky group
 * names. One padding and alignment for every column; numbers to the right.
 * The header on a clean grey, its labels plain, dark words as on every
 * Chromia table (Tables B, 22 Dec 2026), on two lines up to a laptop; a customer's row
 * tinted in the brand colour with an accent bar on its S.No.; its PI's rows a
 * lighter tint, indented; the designs white and pale grey by turns within
 * each PI. The grouping, the data and every action are as before.
 *
 * Shared by every Orders table and Arrange Orders, so they look alike.
 */
export const LINE = 'border-[var(--line-strong)]';
export const th = `${LINE} border-r border-b-2 bg-[#f2f4f7] px-3 py-2.5 text-left align-middle text-[12.5px] leading-snug font-semibold text-[#344054] 2xl:whitespace-nowrap last:border-r-0`;
export const td = `${LINE} border-r border-b px-3.5 py-2.5 align-middle last:border-r-0`;
export const tdMuted = `${td} text-muted`;
export const tdNum = `${td} text-right whitespace-nowrap tabular-nums`;
/** The S.No. column: narrow, centred. */
export const tdSno = `${td} w-16 text-center tabular-nums`;
/** A group row's title cell — the last cell of its row, spanning the rest. */
export const groupCell = `${LINE} border-b py-2.5`;
/** The Total row's cells: a double rule above, the header's grey. */
export const tf = `${LINE} border-t-2 border-r bg-[#f2f4f7] px-3.5 py-3 align-middle font-semibold last:border-r-0`;
export const CUSTOMER_ROW = 'h-12 bg-[color-mix(in_srgb,var(--color-brand-600)_10%,var(--surface))]';
export const PI_ROW = 'h-11 bg-[color-mix(in_srgb,var(--color-brand-600)_4%,var(--surface))]';
/** Design rows, white and pale grey by turns within a PI; a brand tint under the pointer. */
export const designRow = (i: number) => `${i % 2 === 0 ? 'bg-[var(--surface)]' : 'bg-[#f8f9fb]'} transition-colors hover:bg-[var(--color-brand-50)]`;
/**
 * ORDERS in two parts (the owner, 12 Dec 2026): each part's heading band —
 * the latest completed orders' in the green of Order Completed — and the gap
 * of about two inches between them.
 */
export const LATEST_BAND = 'h-11 bg-[color-mix(in_srgb,var(--color-status-done)_9%,var(--surface))]';
export const OTHERS_BAND = 'h-11 bg-[var(--surface)]';
export const bandCell = `${LINE} border-b-2 px-3.5 py-2.5`;
export const GAP_CELL = `${LINE} h-[2in] border-b-2 bg-[var(--surface-muted)] p-0`;
