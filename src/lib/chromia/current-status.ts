import type { Tone } from '@/components/chromia/ui';
import { placeOf, type ProductionPlace } from '@/lib/chromia/constants/production-places';
import { attemptsUsed, stageOf, statusLabel, type Trip } from '@/lib/chromia/recalibration-flow';
import { trimmingStatus, type TrimmingState } from '@/lib/chromia/trimming';

/**
 * A slab's CURRENT STATUS — the one rule every Current Status column reads
 * (change 5, 1 Dec 2026): Slab Records, Recalibration (every card),
 * Recal. Tracking, Trimming, the slab's Recalibration page and every Download.
 * Derived, never stored, from the slab's latest valid workflow state — its
 * status and outcome, its recalibration trips and its trimming record — so a
 * slab reads the same on every page and changes the moment anything is saved,
 * edited, cleared or moved.
 *
 * "What was last done — what is pending", latest first:
 *
 *   Written Off / Waste                                  every attempt used, condemned again
 *   Ready for Recalibration                              graded C → Recalibration, never sent
 *   Need 2nd Time Recalibration                          condemned again after attempt 1
 *   Sent for 1st Time Recalibration                      out at the facility
 *   Received from the 1st Time Recalibration — Reprinting Awaiting   back, not reprinted (Available)
 *   Received from the 1st Time Recalibration — QC Awaiting           reprinted, its new pass not yet
 *                                                                    graded (Received, 7 Dec 2026)
 *   1st Recalibration Completed — QC Awaiting            a Rejected Slab reprinted, not yet graded
 *   Rejected Slab                                        SENT TO → Reject
 *   Ready for Trimming (— 3 cm → 2 cm) · Sent for Trimming · Received from Trimming (3 cm → 2 cm) —
 *   QC Awaiting (a slab from the line comes back printed; one trimmed without design printing reads
 *   "— Reprinting Awaiting" on the Trimming page until its reprint, and has no slab record yet)
 *   In Stock · Dispatched · Approved · Sample Cutting    where QC (or later) put it
 *   In-Processing — QC Awaiting                          entered, not yet graded
 *
 * A slab's history never overrides where it is now: one cleared from
 * recalibration and later dispatched reads Dispatched, not its old
 * recalibration result; one graded A after trimming reads In Stock, not
 * "Trimmed". The Recalibration and Trimming pages' own history (attempts,
 * dates, reasons) stays in their other columns.
 */

const PLACE_STATUS: Record<ProductionPlace, string> = {
  STOCK: 'In Stock',
  DISPATCHED: 'Dispatched',
  APPROVED: 'Approved',
  SAMPLE_CUTTING: 'Sample Cutting',
  RECALIBRATION: 'Recalibration',
  TRIMMING: 'Ready for Trimming',
  REJECTED: 'Rejected Slab',
  IN_PROCESSING: 'In-Processing',
};

export const PLACE_TONE: Record<ProductionPlace, Tone> = {
  STOCK: 'stock',
  DISPATCHED: 'done',
  APPROVED: 'approved',
  SAMPLE_CUTTING: 'hold',
  RECALIBRATION: 'recalibration',
  TRIMMING: 'trimming',
  REJECTED: 'rejected',
  IN_PROCESSING: 'processing',
};

/** A slab entered (or reprinted) whose QC Report is not saved yet. */
export const QC_AWAITING = 'In-Processing — QC Awaiting';

export interface CurrentStatus {
  label: string;
  tone: Tone;
}

export interface StatusSlab {
  status: string;
  currentDisposition: string | null;
  currentGrade: string | null;
}

export function currentStatusOf(slab: StatusSlab, trips: readonly Trip[], trimming?: TrimmingState | null): CurrentStatus {
  const place = placeOf(slab);
  const state = { disposition: slab.currentDisposition, writtenOff: slab.status === 'WASTE', trips: [...trips] };
  const stage = stageOf(state);

  switch (stage) {
    case 'WRITTEN_OFF':
      return { label: statusLabel(state, slab.currentGrade), tone: 'waste' };
    case 'AWAITING_SEND':
    case 'OUT':
    case 'RETURNED':
      return { label: statusLabel(state, slab.currentGrade), tone: 'recalibration' };
    case 'REJECTED':
      return { label: statusLabel(state, slab.currentGrade), tone: 'rejected' };
    case 'IN_PRODUCTION':
      // Reprinted after a trip, its new pass not yet graded.
      if (attemptsUsed(trips) > 0 && slab.currentGrade === null) {
        return { label: statusLabel(state, slab.currentGrade), tone: 'processing' };
      }
      break;
    default:
      break;
  }

  if (place === 'TRIMMING') {
    return { label: trimming ? trimmingStatus(trimming) : PLACE_STATUS.TRIMMING, tone: 'trimming' };
  }
  if (place === 'IN_PROCESSING' && slab.currentGrade === null) return { label: QC_AWAITING, tone: 'processing' };
  return { label: PLACE_STATUS[place], tone: PLACE_TONE[place] };
}

/** The trimming record fields Current Status reads — select these wherever a slab's status is shown. */
export const STATUS_TRIMMING_FIELDS = {
  trimFromMm: true,
  trimToMm: true,
  sentDate: true,
  receivedDate: true,
  qcGrade: true,
  qcDisposition: true,
} as const;

/** A slab's trimming record as Prisma returns it (Decimal thicknesses) → the state Current Status reads. */
export function trimmingStateOf(
  trimming: { trimFromMm: unknown; trimToMm: unknown; sentDate: Date | null; receivedDate: Date | null; qcGrade: string | null; qcDisposition: string | null } | null | undefined,
): TrimmingState | null {
  if (!trimming) return null;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    trimFromMm: num(trimming.trimFromMm),
    trimToMm: num(trimming.trimToMm),
    sentDate: trimming.sentDate,
    receivedDate: trimming.receivedDate,
    qcGrade: trimming.qcGrade,
    qcDisposition: trimming.qcDisposition,
  };
}
