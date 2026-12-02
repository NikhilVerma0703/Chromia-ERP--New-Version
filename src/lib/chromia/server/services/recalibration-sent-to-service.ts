import {
  ChromiaAuditAction as AuditAction,
  ChromiaDisposition as Disposition,
  ChromiaRecalibrationStatus as RecalibrationStatus,
  ChromiaSlabEventType as SlabEventType,
  ChromiaSlabStatus as SlabStatus,
} from '@prisma/client';

import { prisma } from '@/lib/chromia/db';
import { BusinessRuleViolationError, ConflictError, NotFoundError, ValidationError } from '@/lib/chromia/errors';
import { createLogger } from '@/lib/chromia/logger';
import { registerDay } from '@/lib/chromia/operator-register';
import { toPlantDateInput } from '@/lib/chromia/plant-time';
import { earlierEntries, sameSlabNo } from '@/lib/chromia/production-overview';
import { BOARD_VIEW_LABELS, sentToPositionOf } from '@/lib/chromia/recalibration-board';
import { ordinal } from '@/lib/chromia/recalibration-flow';
import { REJECTION_REASON_LABELS, SENT_TO_LABELS, sentToAllowed, sentToDateError } from '@/lib/chromia/recalibration-sent-to';
import type { RecalibrationSentToInput } from '@/lib/chromia/validation/recalibration-sent-to';
import { claimSlab } from '@/lib/chromia/server/services/disposition-service';
import { openTrimmingRecord } from '@/lib/chromia/server/services/trimming-open';

const log = createLogger('recalibration-sent-to');

/**
 * SENT TO on the Recalibration Dashboard (1 Dec 2026) — one slab leaves
 * Recalibration from Ready for Recalibration or Received from Recalibration,
 * on the plant day chosen. One transaction. The trip it was on is closed by
 * the choice (sent_to, sent_to_date, rejection_reason, migration 0013), so
 * the recalibration history keeps every attempt and every Overall Status
 * count stays as it was — except base material, which takes the slab out of
 * the records altogether.
 *
 *   Trimming (Without Printing)  the slab is GRADED, outcome TRIMMING (Grade C),
 *                                with its Trimming record opened as a Grade C
 *                                → Trimming QC opens it: Recalibration −1,
 *                                Trimming +1; it reads "Moved to Trimming".
 *   Dispatched As Base Material  (Ready only) the slab, and any earlier entry
 *                                of the same physical slab (14567 / 14567-A),
 *                                leaves every Chromia list and count: its
 *                                record is kept, marked deleted, with this in
 *                                its history and the audit log. Not a Chromia
 *                                dispatch, so Dispatched does not move.
 *   Reject                       (Received only) the slab is GRADED, outcome
 *                                REJECTED, with the reason: Recalibration −1,
 *                                Rejected Slabs +1. It may be reprinted later
 *                                from Slab Entry (restartForQcCorrection).
 *
 * The slab is claimed as it was read (claimSlab), so a send or a QC saved on
 * another tablet a moment earlier refuses this instead of being overwritten.
 */
export async function sendOnFromRecalibration(input: RecalibrationSentToInput, userId: string) {
  const slab = await prisma.chromiaSlab.findFirst({
    where: { id: input.slabId, deletedAt: null },
    select: {
      id: true,
      slabNo: true,
      status: true,
      currentDisposition: true,
      batchId: true,
      recalibrations: {
        orderBy: { attemptNumber: 'asc' },
        select: { id: true, attemptNumber: true, sentDate: true, receivedDate: true, restartedAt: true, sentTo: true, createdAt: true },
      },
    },
  });
  if (!slab) throw new NotFoundError('Slab');
  // The row may have been on screen a while; if it now holds another slab, do nothing.
  if (slab.slabNo !== input.slabNo) {
    throw new ConflictError(`This row is no longer slab ${input.slabNo}. Reload the page and try again.`);
  }

  // Ready (any attempt), or Received still back and not reprinted (2 Dec 2026, change 5).
  const position = sentToPositionOf({
    id: slab.id,
    disposition: slab.currentDisposition,
    writtenOff: slab.status === SlabStatus.WASTE,
    trips: slab.recalibrations,
  });
  if (!sentToAllowed(position, input.sentTo)) {
    throw new BusinessRuleViolationError(
      position === 'ready' || position === 'returned'
        ? `${SENT_TO_LABELS[input.sentTo]} is not a choice for a slab in ${BOARD_VIEW_LABELS[position]}.`
        : `Slab ${slab.slabNo} is not in Ready for Recalibration or Received from Recalibration any more. Reload the page to see where it is now.`,
    );
  }

  // The trip it leaves on: the one waiting for its first send (Ready), or the one just back (Received).
  const trip =
    position === 'ready'
      ? slab.recalibrations.find((t) => !t.sentTo && t.sentDate === null)
      : [...slab.recalibrations].reverse().find((t) => !t.sentTo && t.receivedDate !== null && t.restartedAt === null);
  if (!trip) {
    throw new BusinessRuleViolationError(`Slab ${slab.slabNo} has no recalibration record to send it on from. Reload the page.`);
  }

  const earliest = toPlantDateInput(position === 'ready' ? trip.createdAt : (trip.receivedDate as Date));
  const why = sentToDateError(input.date, { today: toPlantDateInput(new Date()), earliest });
  if (why) throw new ValidationError(why);
  const day = registerDay(input.date);
  if (!day) throw new ValidationError('Choose the date it was sent');

  const from = position === 'ready' ? 'Ready for Recalibration' : `Received from the ${ordinal(trip.attemptNumber)} Time Recalibration`;
  const reason = input.sentTo === 'REJECTED' && input.rejectionReason ? REJECTION_REASON_LABELS[input.rejectionReason] : null;

  // Base material: the slab's earlier entries go with it, or they would come back onto every page.
  const earlier =
    input.sentTo === 'BASE_MATERIAL'
      ? await (async () => {
          const base = sameSlabNo(slab.slabNo);
          const candidates = await prisma.chromiaSlab.findMany({
            where: { deletedAt: null, slabNo: { startsWith: base, mode: 'insensitive' } },
            select: { id: true, slabNo: true, createdAt: true, batchId: true },
          });
          return [...earlierEntries(candidates.filter((s) => sameSlabNo(s.slabNo) === base)).entries()]
            .filter(([, entry]) => entry.latestId === slab.id)
            .map(([id]) => candidates.find((s) => s.id === id)!);
        })()
      : [];

  await prisma.$transaction(
    async (tx) => {
      await tx.chromiaRecalibrationCycle.update({
        where: { id: trip.id },
        data: {
          sentTo: input.sentTo,
          sentToDate: day,
          rejectionReason: input.sentTo === 'REJECTED' ? (input.rejectionReason ?? null) : null,
          // A trip never sent was cancelled by it; one back keeps RECEIVED.
          ...(trip.sentDate === null ? { status: RecalibrationStatus.CANCELLED } : {}),
        },
      });

      if (input.sentTo === 'BASE_MATERIAL') {
        const gone = new Date();
        await claimSlab(tx, slab, { deletedAt: gone, isRecalibrationOut: false, updatedById: userId });
        for (const entry of earlier) {
          await tx.chromiaSlab.update({ where: { id: entry.id }, data: { deletedAt: gone, updatedById: userId } });
        }
        for (const removed of [{ id: slab.id, slabNo: slab.slabNo, batchId: slab.batchId }, ...earlier]) {
          await tx.chromiaBatch.update({ where: { id: removed.batchId }, data: { totalSlabs: { decrement: 1 } } });
          await tx.chromiaAuditLog.create({
            data: {
              entity: 'Slab',
              entityId: removed.id,
              action: AuditAction.DELETE,
              userId,
              changes:
                removed.id === slab.id
                  ? { slabNo: slab.slabNo, sentTo: input.sentTo, date: input.date, from, keptAsDeleted: true }
                  : { slabNo: removed.slabNo, earlierEntryOf: slab.slabNo, sentTo: input.sentTo, keptAsDeleted: true },
            },
          });
        }
      } else {
        await claimSlab(tx, slab, {
          status: SlabStatus.GRADED,
          currentDisposition: input.sentTo === 'TRIMMING' ? Disposition.TRIMMING : Disposition.REJECTED,
          currentGrade: 'C',
          isRecalibrationOut: false,
          updatedById: userId,
        });
        if (input.sentTo === 'TRIMMING') await openTrimmingRecord(tx, slab.id, userId);
      }

      await tx.chromiaSlabEvent.create({
        data: {
          slabId: slab.id,
          eventType: SlabEventType.STATUS_CHANGED,
          fromStatus: slab.status,
          toStatus: input.sentTo === 'BASE_MATERIAL' ? slab.status : SlabStatus.GRADED,
          userId,
          occurredAt: day,
          note:
            input.sentTo === 'TRIMMING'
              ? `Sent to Trimming (Without Printing) from ${from}, on ${input.date}`
              : input.sentTo === 'REJECTED'
                ? `Rejected — ${reason} — from ${from}, on ${input.date}`
                : `Dispatched as base material from ${from}, on ${input.date} — removed from the Chromia records`,
        },
      });
    },
    { maxWait: 10_000, timeout: 20_000 },
  );

  log.info({ slabNo: slab.slabNo, sentTo: input.sentTo, from: position, attempt: trip.attemptNumber, reason }, 'Sent on from Recalibration');
  return { slabNo: slab.slabNo, sentTo: input.sentTo };
}
