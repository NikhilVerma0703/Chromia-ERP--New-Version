/**
 * SENT TO on the Recalibration Dashboard (1 Dec 2026) — where a slab can go
 * from two Current Status lists instead of (another) trip, with the day it
 * went, as the Stockyard's Stock Outcome does:
 *
 *   Ready for Recalibration      Trimming (Without Printing) — into the
 *                                Trimming section, not reprinted;
 *                                Dispatched As Base Material — out of the
 *                                Chromia records and every count (not a
 *                                Chromia dispatch, so Dispatched does not move).
 *   Received from Recalibration  Trimming (Without Printing);
 *                                Reject — into Rejected Slabs, with its reason:
 *                                Crack Slab, Bend Slab or Others.
 *
 * The choice, its date and the reason are kept on the trip it closes
 * (chromia_recalibration_cycle.sent_to …, migration 0013), so the slab's
 * recalibration history keeps every attempt.
 *
 * Pure and alias-free: the page's form, the action, the service and the
 * tests share it.
 */

export const SENT_TO = ['TRIMMING', 'BASE_MATERIAL', 'REJECTED'] as const;
export type SentTo = (typeof SENT_TO)[number];

export const SENT_TO_LABELS: Record<SentTo, string> = {
  TRIMMING: 'Trimming (Without Printing)',
  BASE_MATERIAL: 'Dispatched As Base Material',
  REJECTED: 'Reject',
};

/** The Current Status lists with a SENT TO column, and the choices each offers, in order. */
export const SENT_TO_BY_VIEW = {
  ready: ['TRIMMING', 'BASE_MATERIAL'],
  returned: ['TRIMMING', 'REJECTED'],
} as const satisfies Record<string, readonly SentTo[]>;

export type SentToView = keyof typeof SENT_TO_BY_VIEW;

export const isSentToView = (view: string | null): view is SentToView => view === 'ready' || view === 'returned';

export const REJECTION_REASONS = ['CRACK_SLAB', 'BEND_SLAB', 'OTHERS'] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const REJECTION_REASON_LABELS: Record<RejectionReason, string> = {
  CRACK_SLAB: 'Crack Slab',
  BEND_SLAB: 'Bend Slab',
  OTHERS: 'Others',
};

/** May a slab in this list go there? (`position` is the slab's Current Status card.) */
export function sentToAllowed(position: string | null, sentTo: SentTo): boolean {
  return isSentToView(position) && (SENT_TO_BY_VIEW[position] as readonly SentTo[]).includes(sentTo);
}

/**
 * Why a SENT TO date is refused, or null. Plant days, `yyyy-mm-dd`: never
 * after today, and never before the day the slab could first have gone — the
 * day QC sent it to recalibration (Ready) or the day it came back (Received).
 */
export function sentToDateError(day: string, { today, earliest }: { today: string; earliest: string | null }): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Choose the date it was sent';
  if (day > today) return 'The date cannot be later than today';
  if (earliest && day < earliest) return 'The date cannot be earlier than the slab reached this list';
  return null;
}
