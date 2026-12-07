import { MAX_RECALIBRATION_ATTEMPTS, RECALIBRATION_OVERDUE_DAYS } from '@/lib/chromia/constants/process-stages';

/**
 * The recalibration journey, as the plant actually runs it.
 *
 * QC marking a slab Grade C does **not** send it anywhere. The slab is put
 * down inside the plant and stays there — two days, a week, a month — until
 * the in-charge decides to gather a load and send it out. That waiting period
 * is a real state with real ageing, and it is the one the old screen had no
 * concept of, which is why the attempt counter used to jump the moment QC
 * saved.
 *
 * So the count of attempts is the count of times a slab has physically left,
 * never the number of times it has been condemned. Everything in this file is
 * pure, because these are the rules worth being certain about.
 */

export const MAX_ATTEMPTS = MAX_RECALIBRATION_ATTEMPTS;

/** One physical trip out of the plant, or one still being waited on. */
export interface Trip {
  attemptNumber: number;
  sentDate: Date | null;
  receivedDate: Date | null;
  restartedAt: Date | null;
  /**
   * SENT TO (1 Dec 2026): set when the slab left Recalibration on this trip
   * for Trimming, as base material or to Rejected — the trip is closed by it,
   * so it is no longer waiting, back or available. Every query that reads
   * trips for a status selects it.
   */
  sentTo?: string | null;
}

export type RecalStage =
  /** Condemned by QC, sitting in the plant, not yet sent. */
  | 'AWAITING_SEND'
  /** Physically away at the recalibration department. */
  | 'OUT'
  /** Back in the plant, production not restarted yet. */
  | 'RETURNED'
  /** Running the line again, waiting for QC. */
  | 'IN_PRODUCTION'
  /** QC passed it — the recalibration journey is over. */
  | 'CLEARED'
  /** Five attempts used and condemned again. */
  | 'WRITTEN_OFF'
  /** Rejected from Received from Recalibration (SENT TO → Reject, 1 Dec 2026). */
  | 'REJECTED';

export interface SlabRecalState {
  /** `currentDisposition` on the slab. */
  disposition: string | null;
  /** True once the slab has been written off. */
  writtenOff: boolean;
  trips: readonly Trip[];
}

const PASSED_OUTCOMES = ['DISPATCH', 'STOCK', 'SAMPLE_CUTTING'];

/** Newest trip first — the one every decision is made against. */
function latestTrip(trips: readonly Trip[]): Trip | undefined {
  return [...trips].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
}

/**
 * Attempts used.
 *
 * A trip counts only once the slab has left, which is the rule the whole
 * screen turns on: a slab condemned four times but sent twice has used two of
 * its five attempts.
 */
export function attemptsUsed(trips: readonly Trip[]): number {
  return trips.filter((trip) => trip.sentDate !== null).length;
}

export function openTrip(trips: readonly Trip[]): Trip | undefined {
  return trips.find((trip) => trip.sentDate !== null && trip.receivedDate === null);
}

export function stageOf({ disposition, writtenOff, trips }: SlabRecalState): RecalStage {
  if (writtenOff) return 'WRITTEN_OFF';
  if (openTrip(trips)) return 'OUT';
  // Rejected from Received from Recalibration (1 Dec 2026) — until it is reprinted.
  if (disposition === 'REJECTED') return 'REJECTED';

  const last = latestTrip(trips);
  // Back and not reprinted — unless SENT TO took it on from there (1 Dec 2026).
  if (last?.receivedDate && !last.restartedAt && !last.sentTo) return 'RETURNED';

  if (disposition === 'RECALIBRATION') return 'AWAITING_SEND';
  if (disposition && PASSED_OUTCOMES.includes(disposition)) return 'CLEARED';
  // Graded C → Trimming after recalibration (21 Nov 2026): it has left the
  // recalibration journey for the Trimming page.
  if (disposition === 'TRIMMING') return 'CLEARED';

  return 'IN_PRODUCTION';
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

export function ordinal(n: number): string {
  return ORDINALS[n - 1] ?? `${n}th`;
}

/** How a cleared slab's outcome reads in its status. */
const CLEARED_OUTCOME: Record<string, string> = {
  STOCK: 'Stock',
  SAMPLE_CUTTING: 'Sample Cutting',
  DISPATCH: 'Dispatch',
};

/**
 * The Current Status column — derived from the saved trips and the slab's QC
 * result, never stored (extended 27 Oct 2026; same stages, clearer words):
 *
 *   Ready for Recalibration                     graded C → Recalibration, never sent
 *   Need 2nd Time Recalibration                 condemned again after attempt 1, not yet sent
 *   Sent for 1st Time Recalibration             attempt 1 sent, not received
 *   Received from the 1st Time Recalibration — Reprinting Awaiting
 *                                               attempt 1 received, not yet reprinted
 *                                               (Available Slabs after Recalibration)
 *   Received from the 1st Time Recalibration — QC Awaiting
 *                                               reprinted after that receipt (details
 *                                               updated), waiting for QC — still in
 *                                               Received from Recalibration (7 Dec 2026)
 *   1st Recalibration Completed — QC Awaiting   reprinted, waiting for QC, after a trip it
 *                                               left on (a Rejected Slab reprinted later)
 *   Cleared — Grade A: Stock                    QC passed it (B: Stock / B: Sample Cutting …)
 *   Written Off / Waste                         every attempt used and condemned again
 *
 * The ordinal is the attempt's own number, so each pass reads 2nd, 3rd … in
 * turn. "Need 2nd Time Recalibration" on a slab whose Attempt still reads 1 is
 * the sentence the in-charge is looking for: out once, failed again, waiting.
 */
export function statusLabel(state: SlabRecalState, grade?: string | null): string {
  const stage = stageOf(state);
  const used = attemptsUsed(state.trips);

  switch (stage) {
    case 'WRITTEN_OFF':
      return 'Written Off / Waste';
    case 'REJECTED':
      return 'Rejected Slab';
    case 'OUT':
      return `Sent for ${ordinal(openTrip(state.trips)?.attemptNumber ?? used)} Time Recalibration`;
    case 'RETURNED':
      return `Received from the ${ordinal(latestTrip(state.trips)?.attemptNumber ?? used)} Time Recalibration — Reprinting Awaiting`;
    case 'IN_PRODUCTION': {
      // Reprinted after its latest receipt, the new pass not yet graded: still
      // Received from Recalibration, waiting for its QC (the owner, 7 Dec 2026).
      const last = latestTrip(state.trips);
      if (last?.sentDate && last.receivedDate && last.restartedAt && !last.sentTo) {
        return `Received from the ${ordinal(last.attemptNumber)} Time Recalibration — QC Awaiting`;
      }
      // Reprinted after a trip it left on (a Rejected Slab reprinted, change 5, 1 Dec 2026).
      return used > 0
        ? `${ordinal(latestTrip(state.trips.filter((t) => t.sentDate !== null))?.attemptNumber ?? used)} Recalibration Completed — QC Awaiting`
        : 'In-Processing — QC Awaiting';
    }
    case 'CLEARED': {
      if (state.disposition === 'TRIMMING') return `Moved to Trimming${grade ? ` — Grade ${grade}` : ''}`;
      const outcome = state.disposition ? CLEARED_OUTCOME[state.disposition] : undefined;
      if (grade && outcome) return `Cleared — Grade ${grade}: ${outcome}`;
      return `Cleared${grade ? ` — Grade ${grade}` : ''}`;
    }
    case 'AWAITING_SEND':
    default:
      return used === 0 ? 'Ready for Recalibration' : `Need ${ordinal(used + 1)} Time Recalibration`;
  }
}

/** No sixth trip: the fifth failure ends the slab. */
export function canSend(state: SlabRecalState): boolean {
  return stageOf(state) === 'AWAITING_SEND' && attemptsUsed(state.trips) < MAX_ATTEMPTS;
}

/** A slab condemned again with every attempt spent is finished. */
export function isWriteOff(trips: readonly Trip[]): boolean {
  return attemptsUsed(trips) >= MAX_ATTEMPTS;
}

/**
 * Which screen the slab number opens.
 *
 * One link, four destinations, decided by where the slab actually is — the
 * in-charge taps the same number every time and always gets the next thing
 * that needs doing.
 */
export type RecalAction = 'TRIP' | 'RESTART' | 'QC' | 'NONE';

export function actionFor(state: SlabRecalState): RecalAction {
  switch (stageOf(state)) {
    case 'AWAITING_SEND':
      return attemptsUsed(state.trips) < MAX_ATTEMPTS ? 'TRIP' : 'NONE';
    case 'OUT':
      return 'TRIP';
    case 'RETURNED':
      return 'RESTART';
    case 'IN_PRODUCTION':
      return 'QC';
    default:
      return 'NONE';
  }
}

const MS_PER_DAY = 86_400_000;

function wholeDays(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY));
}

/**
 * Days out.
 *
 * The clock starts the day QC condemned the slab, not the day it was sent —
 * time spent lying in the plant is exactly the delay this module exists to
 * make visible. Once it is away, the count is time at the facility; once it is
 * back, the trip's own turnaround.
 */
export function daysOut(
  state: SlabRecalState,
  condemnedAt: Date | null,
  now: Date,
): { days: number; overdue: boolean } {
  const stage = stageOf(state);
  const last = latestTrip(state.trips);

  let days = 0;

  if (stage === 'AWAITING_SEND' || stage === 'WRITTEN_OFF') {
    days = condemnedAt ? wholeDays(condemnedAt, now) : 0;
  } else if (stage === 'OUT') {
    const sent = openTrip(state.trips)?.sentDate;
    days = sent ? wholeDays(sent, now) : 0;
  } else if (last?.sentDate && last.receivedDate) {
    days = wholeDays(last.sentDate, last.receivedDate);
  }

  return { days, overdue: days > RECALIBRATION_OVERDUE_DAYS };
}

export function formatDaysOut({ days, overdue }: { days: number; overdue: boolean }): string {
  return `${days} day${days === 1 ? '' : 's'}${overdue ? ' · overdue' : ''}`;
}
