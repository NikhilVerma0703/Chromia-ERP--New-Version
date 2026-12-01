import { ChromiaCycleStatus as CycleStatus, ChromiaDisposition as Disposition, ChromiaLocationType as LocationType, ChromiaMovementReason as MovementReason, ChromiaRecalibrationStatus as RecalibrationStatus, ChromiaSlabEventType as SlabEventType, ChromiaSlabStatus as SlabStatus } from '@prisma/client';
import { prisma, withTransaction, type ChromiaDb, type ChromiaTx } from '@/lib/chromia/db';
import { BusinessRuleViolationError, ConflictError, NotFoundError } from '@/lib/chromia/errors';
import { markSlabsChromia, unmarkSlabsChromia } from '@/lib/chromia/inventory-bridge';
import { createLogger } from '@/lib/chromia/logger';
import { DUPLICATE_SLAB_NO_MESSAGE } from '@/lib/chromia/slab-record';
import { attemptsUsed, isWriteOff, MAX_ATTEMPTS, ordinal } from '@/lib/chromia/recalibration-flow';
import { daysBetween } from '@/lib/chromia/utils/dates';
import type { RestartAfterRecalibrationInput } from '@/lib/chromia/validation/recalibration-flow';
import { resolveBaseMaterialId, resolveDesignId } from '@/lib/chromia/server/services/reference-service';

const log = createLogger('recalibration-flow');

/**
 * The recalibration journey, written the way the plant runs it.
 *
 * The old service treated "graded C" and "sent away" as one event. They are
 * weeks apart: QC condemns the slab, the slab is put down inside the plant,
 * and only when there is a load worth moving does the in-charge send it. Every
 * function here is one of those physical events, and nothing overwrites what
 * came before — each trip is its own row, each pass down the line its own
 * cycle.
 */

/** Trips are read in attempt order everywhere, so the newest is last. */
const TRIP_FIELDS = {
  id: true,
  attemptNumber: true,
  sentDate: true,
  receivedDate: true,
  restartedAt: true,
  // SENT TO (1 Dec 2026): a trip closed by it is not waiting, out or back.
  sentTo: true,
} as const;

async function loadSlab(slabId: string, db: ChromiaDb = prisma) {
  const slab = await db.chromiaSlab.findFirst({
    where: { id: slabId, deletedAt: null },
    select: {
      id: true,
      slabNo: true,
      status: true,
      currentDisposition: true,
      currentCycleNumber: true,
      currentThicknessMm: true,
      currentLocationId: true,
      plannedDesignId: true,
      recalibrationCount: true,
      recalibrations: { orderBy: { attemptNumber: 'asc' }, select: TRIP_FIELDS },
    },
  });

  if (!slab) throw new NotFoundError('Slab');
  return slab;
}

// ------------------------------------------------- condemned by QC ---

/**
 * QC has failed the slab. It goes nowhere yet.
 *
 * This opens the waiting record — the row that makes the slab appear on the
 * Recalibration page with an attempt count that has deliberately not moved.
 * The reason travels with it, because the in-charge sending a load out next
 * week needs to know why each slab is in it.
 *
 * Called from the QC save. It never touches the grade, the outcome or the
 * cycle: those are QC's, and they are already written by the time we get here
 * — in the same transaction, which the QC save passes as `inTx` (the code
 * review of 20 Oct 2026, CHR-5), so a grade with no waiting record can no
 * longer be committed. The stockyard calls it with none, on its own, as before.
 */
export async function markAwaitingRecalibration(
  slabId: string,
  reasonId: string | undefined,
  userId: string,
  inTx?: ChromiaTx,
) {
  const db = inTx ?? prisma;
  const slab = await loadSlab(slabId, db);
  const used = attemptsUsed(slab.recalibrations);

  // Five trips and condemned again: the slab is finished. The write-off lives
  // here rather than in the QC screen, because QC's job is to judge the slab,
  // not to know how many times it has already been away.
  if (isWriteOff(slab.recalibrations)) {
    await writeOff(slab.id, slab.slabNo, slab.status, userId, inTx);
    return { writtenOff: true as const, attemptsUsed: used };
  }

  const waiting = slab.recalibrations.find((trip) => trip.sentDate === null);

  if (waiting) {
    // Condemned again before the previous waiting record was ever sent —
    // update the reason rather than opening a second row for one wait. A
    // waiting record SENT TO closed (the slab went to Trimming from Ready
    // instead, 1 Dec 2026) is waited on again: the same attempt, opened again
    // — the move stays in the slab's history.
    if (reasonId || waiting.sentTo) {
      await db.chromiaRecalibrationCycle.update({
        where: { id: waiting.id },
        data: {
          ...(reasonId ? { reasonId } : {}),
          ...(waiting.sentTo ? { sentTo: null, sentToDate: null, rejectionReason: null, status: RecalibrationStatus.PENDING_DISPATCH } : {}),
        },
      });
    }
    return { writtenOff: false as const, attemptsUsed: used };
  }

  await openWaitingTrip(slab.id, slab.slabNo, used, reasonId, userId, db);

  return { writtenOff: false as const, attemptsUsed: used };
}

/**
 * The waiting record itself: the attempt it will become once the slab is
 * sent, tied to the pass that failed. Shared by the QC save (above) and by
 * saveTrip's repair of a slab that was left without one.
 */
async function openWaitingTrip(
  slabId: string,
  slabNo: string,
  used: number,
  reasonId: string | undefined,
  userId: string,
  db: ChromiaDb = prisma,
) {
  const failedCycle = await db.chromiaProcessCycle.findFirst({
    where: { slabId },
    orderBy: { cycleNumber: 'desc' },
    select: { id: true },
  });

  const trip = await db.chromiaRecalibrationCycle.create({
    data: {
      slabId,
      // The attempt this record *will* become once the slab is sent.
      attemptNumber: used + 1,
      status: RecalibrationStatus.PENDING_DISPATCH,
      failedCycleId: failedCycle?.id ?? null,
      reasonId: reasonId ?? null,
      createdById: userId,
    },
    select: TRIP_FIELDS,
  });

  log.info({ slabNo, waitingFor: used + 1 }, 'Awaiting recalibration');

  return trip;
}

async function writeOff(
  slabId: string,
  slabNo: string,
  from: SlabStatus,
  userId: string,
  inTx?: ChromiaTx,
) {
  await withTransaction(inTx, async (tx) => {
    await tx.chromiaSlab.update({
      where: { id: slabId },
      data: { status: SlabStatus.WASTE, updatedById: userId },
    });

    await tx.chromiaSlabEvent.create({
      data: {
        slabId,
        eventType: SlabEventType.DECLARED_WASTE,
        fromStatus: from,
        toStatus: SlabStatus.WASTE,
        userId,
        occurredAt: new Date(),
        note: `Written off — failed QC after all ${MAX_ATTEMPTS} recalibration attempts`,
      },
    });
  });

  log.info({ slabNo }, 'Written off after the final recalibration attempt');
}

// --------------------------------------------------------- the trip ---

/**
 * The slab leaves the plant, and later comes back.
 *
 * One screen writes both, because in-charges fill them in on two separate days
 * and there is no sense in two forms. A sent date on its own opens the trip and
 * is the only thing that moves the attempt counter. Adding the received date
 * later closes it.
 */
export async function saveTrip(
  slabId: string,
  input: { sentDate?: Date; receivedDate?: Date },
  userId: string,
) {
  const slab = await loadSlab(slabId);

  // A trip SENT TO closed (1 Dec 2026) is never sent or received again.
  const found =
    slab.recalibrations.find((t) => !t.sentTo && t.sentDate !== null && t.receivedDate === null) ??
    slab.recalibrations.find((t) => !t.sentTo && t.sentDate === null);

  /*
   * A SLAB CONDEMNED WITH NO WAITING RECORD IS REPAIRED, NOT REFUSED (the code
   * review of 20 Oct 2026, CHR-5). Before the QC save became one transaction,
   * a save could commit the grade (GRADED, outcome Recalibration) and fail
   * before markAwaitingRecalibration opened the waiting record. The
   * Recalibration page lists such a slab as needing its trip — and this
   * refused it, Edit refused it as in recalibration, and a new QC as already
   * graded. The QC save can no longer leave one behind, but any already left
   * stay stuck without this: so a slab that is exactly that — condemned,
   * waiting, no open trip — gets its waiting record here, the one the QC save
   * would have opened, and the trip goes ahead on it. A slab with every
   * attempt used is not repaired — a sixth condemnation is a write-off, QC's
   * call, not a trip — and is refused below exactly as before.
   */
  const repairable =
    !found &&
    slab.status === SlabStatus.GRADED &&
    slab.currentDisposition === Disposition.RECALIBRATION &&
    !isWriteOff(slab.recalibrations);

  const trip = repairable
    ? await openWaitingTrip(slab.id, slab.slabNo, attemptsUsed(slab.recalibrations), undefined, userId)
    : found;

  if (!trip) {
    throw new BusinessRuleViolationError(
      `Slab ${slab.slabNo} is not waiting for recalibration right now`,
    );
  }

  const sentDate = input.sentDate ?? trip.sentDate;
  const receivedDate = input.receivedDate ?? trip.receivedDate;

  if (!sentDate && receivedDate) {
    throw new BusinessRuleViolationError('Enter the sent date before the received date');
  }

  if (!sentDate) {
    throw new BusinessRuleViolationError('Enter the date the slab was sent');
  }

  if (receivedDate && receivedDate < sentDate) {
    throw new BusinessRuleViolationError('The received date cannot be earlier than the sent date');
  }

  const isFirstSend = trip.sentDate === null;

  if (isFirstSend && attemptsUsed(slab.recalibrations) >= MAX_ATTEMPTS) {
    throw new BusinessRuleViolationError(
      `Slab ${slab.slabNo} has used all ${MAX_ATTEMPTS} recalibration attempts`,
    );
  }

  const returning = receivedDate !== null && receivedDate !== undefined;

  /*
   * WHERE THE SLAB IS (28 Oct 2026, change 10). A trip moved the slab out of
   * the plant and back, and its location never followed: it stayed wherever
   * QC had left it. Now sending puts it at the External Recalibration
   * Facility, receiving puts it back in the Incoming Yard, and each move is a
   * movement in its history — as dispatch, stock and sample cutting do.
   */
  const moveTo = async (type: LocationType) =>
    (await prisma.chromiaLocation.findFirst({ where: { type, isActive: true }, select: { id: true } }))?.id ?? null;
  const facilityId = isFirstSend || (returning && trip.receivedDate === null) ? await moveTo(LocationType.EXTERNAL_FACILITY) : null;
  const yardId = returning && trip.receivedDate === null ? await moveTo(LocationType.YARD) : null;
  const locationId = returning ? (trip.receivedDate === null ? yardId : undefined) : isFirstSend ? facilityId : undefined;

  await prisma.$transaction(async (tx) => {
    // Out on the first send; back on the first receive. A date correction moves nothing.
    if (isFirstSend && facilityId) {
      await tx.chromiaSlabMovement.create({
        data: {
          slabId: slab.id,
          fromLocationId: slab.currentLocationId,
          toLocationId: facilityId,
          reason: MovementReason.RECALIBRATION_OUT,
          movedById: userId,
          movedAt: sentDate,
        },
      });
    }
    if (returning && trip.receivedDate === null && yardId) {
      await tx.chromiaSlabMovement.create({
        data: {
          slabId: slab.id,
          fromLocationId: isFirstSend ? facilityId : slab.currentLocationId,
          toLocationId: yardId,
          reason: MovementReason.RECALIBRATION_IN,
          movedById: userId,
          movedAt: receivedDate,
        },
      });
    }

    await tx.chromiaRecalibrationCycle.update({
      where: { id: trip.id },
      data: {
        sentDate,
        receivedDate: receivedDate ?? null,
        status: returning ? RecalibrationStatus.RECEIVED : RecalibrationStatus.SENT,
        turnaroundDays: returning ? daysBetween(sentDate, receivedDate) : null,
        issuedById: trip.sentDate === null ? userId : undefined,
        receivedById: returning ? userId : null,
      },
    });

    await tx.chromiaSlab.update({
      where: { id: slab.id },
      data: {
        status: returning
          ? SlabStatus.RECEIVED_FROM_RECALIBRATION
          : SlabStatus.OUT_FOR_RECALIBRATION,
        isRecalibrationOut: !returning,
        ...(locationId !== undefined && locationId !== null ? { currentLocationId: locationId } : {}),
        // The counter moves here and nowhere else.
        ...(isFirstSend ? { recalibrationCount: trip.attemptNumber } : {}),
        updatedById: userId,
      },
    });

    if (isFirstSend) {
      await tx.chromiaSlabEvent.create({
        data: {
          slabId: slab.id,
          eventType: SlabEventType.RECALIBRATION_SENT,
          fromStatus: slab.status,
          toStatus: SlabStatus.OUT_FOR_RECALIBRATION,
          userId,
          occurredAt: sentDate,
          note: `Sent for recalibration — ${ordinal(trip.attemptNumber)} attempt of ${MAX_ATTEMPTS}`,
        },
      });
    }

    if (returning) {
      await tx.chromiaSlabEvent.create({
        data: {
          slabId: slab.id,
          eventType: SlabEventType.RECALIBRATION_RECEIVED,
          fromStatus: SlabStatus.OUT_FOR_RECALIBRATION,
          toStatus: SlabStatus.RECEIVED_FROM_RECALIBRATION,
          userId,
          occurredAt: receivedDate,
          note: `Received from recalibration — ${daysBetween(sentDate, receivedDate)} days out (${ordinal(
            trip.attemptNumber,
          )} attempt)`,
        },
      });
    }
  });

  log.info(
    { slabNo: slab.slabNo, attempt: trip.attemptNumber, returning },
    'Recalibration trip saved',
  );

  return { attemptNumber: trip.attemptNumber, returning };
}

// ------------------------------------------------ restart production ---

/**
 * The slab starts the whole Chromia process again.
 *
 * A brand-new `ProcessCycle`, exactly as if the operator had entered it on the
 * register — because that is what has happened. The previous cycle keeps its
 * own in-time, out-time, grade and QC record for ever; this is the next one,
 * not a correction of the last.
 *
 * The register fields are editable on the way through: after a trip to the
 * recalibration department the thickness has genuinely changed, and the design
 * is sometimes reassigned.
 */
export async function restartProduction(input: RestartAfterRecalibrationInput, userId: string) {
  const slab = await loadSlab(input.slabId);

  // Back and not reprinted. A trip SENT TO closed (1 Dec 2026) is not, except
  // Reject: a rejected slab may be reprinted later — the reprint starts here.
  const trip = [...slab.recalibrations]
    .reverse()
    .find((t) => t.receivedDate !== null && t.restartedAt === null && (!t.sentTo || t.sentTo === 'REJECTED'));

  if (!trip) {
    throw new BusinessRuleViolationError(
      `Slab ${slab.slabNo} has no completed recalibration trip waiting to restart`,
    );
  }

  if (input.slabNo !== slab.slabNo) {
    const clash = await prisma.chromiaSlab.findUnique({
      where: { slabNo: input.slabNo },
      select: { id: true },
    });
    if (clash && clash.id !== slab.id) {
      throw new ConflictError(DUPLICATE_SLAB_NO_MESSAGE);
    }
  }

  const baseMaterialId = await resolveBaseMaterialId(input.baseMaterial);
  const designId = await resolveDesignId(input.fileName);
  const thicknessMm = input.thicknessCm === undefined ? null : input.thicknessCm * 10;

  const nextCycleNumber = slab.currentCycleNumber + 1;

  await prisma.$transaction(async (tx) => {
    let batch = await tx.chromiaBatch.findUnique({ where: { batchNo: input.batchNo } });

    if (!batch) {
      batch = await tx.chromiaBatch.create({
        data: {
          batchNo: input.batchNo,
          baseMaterialId,
          receivedDate: input.receivedDate,
          createdById: userId,
        },
      });
    }

    // Close the failed pass for good before opening the next one.
    await tx.chromiaProcessCycle.updateMany({
      where: { slabId: slab.id, cycleNumber: slab.currentCycleNumber },
      data: { status: CycleStatus.COMPLETED },
    });

    const cycle = await tx.chromiaProcessCycle.create({
      data: {
        slabId: slab.id,
        cycleNumber: nextCycleNumber,
        designId,
        inTime: input.inTime,
        createdById: userId,
      },
    });

    await tx.chromiaRecalibrationCycle.update({
      where: { id: trip.id },
      data: {
        status: RecalibrationStatus.RESTARTED,
        restartedAt: input.inTime,
        restartedCycleId: cycle.id,
        thicknessAfterMm: thicknessMm ?? undefined,
      },
    });

    await tx.chromiaSlab.update({
      where: { id: slab.id },
      data: {
        slabNo: input.slabNo,
        batchId: batch.id,
        baseMaterialId,
        plannedDesignId: designId,
        ...(thicknessMm === null ? {} : { currentThicknessMm: thicknessMm }),
        receivedDate: input.receivedDate,
        status: SlabStatus.IN_PROCESS,
        currentCycleNumber: nextCycleNumber,
        // The next pass earns its own grade and outcome.
        currentGrade: null,
        currentDisposition: null,
        isRecalibrationOut: false,
        updatedById: userId,
      },
    });

    await tx.chromiaSlabEvent.create({
      data: {
        slabId: slab.id,
        cycleId: cycle.id,
        eventType: SlabEventType.RECALIBRATION_RESTARTED,
        fromStatus: slab.status,
        toStatus: SlabStatus.IN_PROCESS,
        userId,
        occurredAt: input.inTime,
        note: `Production restarted — cycle ${nextCycleNumber}, after recalibration attempt ${trip.attemptNumber}`,
      },
    });
  });

  // THE MARK FOLLOWS THE RECORD (the code review of 20 Oct 2026, CHR-9). The
  // restart form can correct the slab number (154321 → 154312), and the record
  // above is renamed — but finished goods kept 154321 at CHROMIA and never
  // marked 154312, the slab actually back on the line. The same two calls the
  // Slab Records correction makes (updateSlabRecord): unmark the old number —
  // guarded, it moves only a slab that IS CHROMIA — and mark the new one, which
  // is IN_PROCESS at Chromia from this moment. After the transaction, and the
  // bridge never throws, so neither can fail the restart.
  if (input.slabNo !== slab.slabNo) {
    await unmarkSlabsChromia([slab.slabNo], null);
    await markSlabsChromia([input.slabNo], null);
  }

  log.info(
    { slabNo: input.slabNo, cycle: nextCycleNumber, attempt: trip.attemptNumber },
    'Production restarted after recalibration',
  );

  return { attemptNumber: trip.attemptNumber };
}

/**
 * A slab back from recalibration, corrected on Slab Entry's Edit path (17 Nov
 * 2026): its QC there is the grade of its NEXT pass, so the pass is started
 * first — restartProduction, exactly as the Recalibration page does — on the
 * details the slab holds now (the Edit form has just saved them), dated the
 * day it came back. Nothing to do for any other slab.
 *
 * A REJECTED slab (1 Dec 2026) is reprinted the same way when a new QC
 * Report is saved for it on Slab Entry: its next pass is started on the
 * details just saved — the production date as typed (it may be a new one) —
 * and the in-time typed, or now when that is not after its rejection. The
 * rejection stays on its trip (Reject, the reason and the day), which is
 * marked reprinted; the slab leaves Rejected Slabs for the pass's own QC.
 */
export async function restartForQcCorrection(slabId: string, userId: string) {
  const slab = await prisma.chromiaSlab.findFirst({
    where: { id: slabId, deletedAt: null },
    select: {
      status: true,
      currentDisposition: true,
      slabNo: true,
      receivedDate: true,
      currentThicknessMm: true,
      batch: { select: { batchNo: true } },
      baseMaterial: { select: { name: true } },
      plannedDesign: { select: { fileName: true } },
      cycles: { orderBy: { cycleNumber: 'desc' }, take: 1, select: { inTime: true } },
      recalibrations: {
        where: { receivedDate: { not: null }, restartedAt: null, OR: [{ sentTo: null }, { sentTo: 'REJECTED' }] },
        orderBy: { attemptNumber: 'desc' },
        take: 1,
        select: { receivedDate: true, sentToDate: true },
      },
    },
  });
  if (!slab) throw new NotFoundError('Slab');
  const rejected = slab.status === SlabStatus.GRADED && slab.currentDisposition === Disposition.REJECTED;
  if (slab.status !== SlabStatus.RECEIVED_FROM_RECALIBRATION && !rejected) return false;
  const back = slab.recalibrations[0]?.receivedDate;
  if (!back) return false;
  if (!slab.plannedDesign?.fileName) {
    throw new BusinessRuleViolationError(`Slab ${slab.slabNo} needs its File Name / Planned Design before its next pass can be graded`);
  }
  // The reprint of a rejected slab: the in-time on its record when that is after its rejection, else now.
  const rejectedOn = slab.recalibrations[0]?.sentToDate ?? back;
  const typedIn = slab.cycles[0]?.inTime ?? null;
  const reprintAt = typedIn && typedIn.getTime() > rejectedOn.getTime() ? typedIn : new Date();
  await restartProduction(
    {
      slabId,
      receivedDate: rejected ? slab.receivedDate : back,
      batchNo: slab.batch.batchNo,
      slabNo: slab.slabNo,
      baseMaterial: slab.baseMaterial.name,
      fileName: slab.plannedDesign.fileName,
      thicknessCm: slab.currentThicknessMm === null ? undefined : Number(slab.currentThicknessMm) / 10,
      inTime: rejected ? reprintAt : back,
    },
    userId,
  );
  return true;
}

/**
 * Change only the Reason for Recalibration of the trip a slab is on — the
 * one waiting to be sent, or the one out (27 Oct 2026, the unified form's QC
 * Report). A trip already back keeps the reason it went with. The reason is
 * the record's, never the slab's remark.
 */
export async function setTripReason(slabId: string, reasonId: string | null, userId: string) {
  const slab = await loadSlab(slabId);
  const trip =
    slab.recalibrations.find((t) => !t.sentTo && t.sentDate !== null && t.receivedDate === null) ??
    slab.recalibrations.find((t) => !t.sentTo && t.sentDate === null);
  if (!trip) {
    throw new BusinessRuleViolationError(`Slab ${slab.slabNo} has no recalibration trip waiting or out to give a reason to`);
  }
  await prisma.chromiaRecalibrationCycle.update({ where: { id: trip.id }, data: { reasonId } });
  log.info({ slabNo: slab.slabNo, attempt: trip.attemptNumber, userId }, 'Recalibration reason changed');
}

/**
 * Correct the Sent and Received dates of a trip that is already back (28 Oct
 * 2026, the Recalibration Edit form) — the 1st, 2nd or any earlier attempt.
 * The trip waiting or out is saveTrip's, not this.
 *
 * The corrected dates must still tell the slab's journey in order: sent no
 * later than received, received no later than the slab went back on the line
 * (its restart), and no earlier than the previous trip came back. Only the
 * dates change: the attempt, its reason and the slab's stage stay as they are.
 */
export async function correctTripDates(
  slabId: string,
  attemptNumber: number,
  input: { sentDate: Date; receivedDate: Date },
  userId: string,
) {
  const slab = await loadSlab(slabId);
  const index = slab.recalibrations.findIndex((t) => t.attemptNumber === attemptNumber);
  const trip = slab.recalibrations[index];
  if (!trip || trip.sentDate === null || trip.receivedDate === null) {
    throw new BusinessRuleViolationError(
      `The ${ordinal(attemptNumber)} trip of slab ${slab.slabNo} is not back yet — save its dates in Send and Receive`,
    );
  }

  const day = (date: Date) => date.toISOString().slice(0, 10);
  const { sentDate, receivedDate } = input;
  if (receivedDate < sentDate) {
    throw new BusinessRuleViolationError(`${ordinal(attemptNumber)} attempt: the received date cannot be earlier than the sent date`);
  }
  if (trip.restartedAt && day(receivedDate) > day(trip.restartedAt)) {
    throw new BusinessRuleViolationError(
      `${ordinal(attemptNumber)} attempt: the received date cannot be after the slab went back on the line (${day(trip.restartedAt)})`,
    );
  }
  const previous = slab.recalibrations[index - 1];
  if (previous?.receivedDate && sentDate < previous.receivedDate) {
    throw new BusinessRuleViolationError(
      `${ordinal(attemptNumber)} attempt: the sent date cannot be before the ${ordinal(previous.attemptNumber)} trip came back`,
    );
  }
  const next = slab.recalibrations[index + 1];
  if (next?.sentDate && next.sentDate < receivedDate) {
    throw new BusinessRuleViolationError(
      `${ordinal(attemptNumber)} attempt: the received date cannot be after the ${ordinal(next.attemptNumber)} trip was sent`,
    );
  }

  await prisma.chromiaRecalibrationCycle.update({
    where: { id: trip.id },
    data: { sentDate, receivedDate, turnaroundDays: daysBetween(sentDate, receivedDate) },
  });
  log.info({ slabNo: slab.slabNo, attempt: attemptNumber, userId }, 'Recalibration trip dates corrected');
}

/**
 * CLEARING A TRIP DATE ENTERED BY MISTAKE (change 4, 1 Dec 2026).
 *
 * A Received Date typed while recording the Send Date — or a Sent Date typed
 * for a slab that never left — is cleared on the Edit form, and the slab goes
 * back to exactly where it was before that date was saved:
 *
 *   clear Received        the trip is out again (SENT, no receipt); the slab
 *                         is Sent for its Nth Recalibration, at the facility.
 *   clear Sent (+ Recd.)  the trip is waiting again (never sent); the slab is
 *                         Ready for Recalibration, back where it was sent from,
 *                         and the attempt it counted is given back.
 *
 * Only the slab's LATEST trip, and only while nothing has happened since: not
 * after the slab was reprinted (restart), SENT TO Trimming / Rejected, or
 * written off — those later events were built on the date and stay. Earlier
 * trips are corrected (correctTripDates), never emptied. Nothing is deleted:
 * the trip row stays, its movements and events stay, and a CORRECTION event
 * says what was cleared. The slab is claimed as it was read, so a receive
 * saved on another tablet a moment earlier refuses this instead.
 */
export async function clearTripDates(
  slabId: string,
  attemptNumber: number,
  clear: { sent: boolean; received: boolean },
  userId: string,
) {
  const slab = await loadSlab(slabId);
  const trip = slab.recalibrations[slab.recalibrations.length - 1];
  const label = `${ordinal(attemptNumber)} attempt`;
  if (!trip || trip.attemptNumber !== attemptNumber) {
    throw new BusinessRuleViolationError(`${label}: only the latest trip's dates can be cleared — an earlier trip's dates can be corrected, not emptied.`);
  }
  if (trip.restartedAt || trip.sentTo || slab.status === SlabStatus.WASTE) {
    throw new BusinessRuleViolationError(
      `${label}: the slab has moved on since this trip (reprinted, sent on or written off), so its dates can be corrected but not cleared.`,
    );
  }
  const clearReceived = clear.received || clear.sent;
  if (clear.sent && !trip.sentDate) throw new BusinessRuleViolationError(`${label}: there is no Sent Date to clear.`);
  if (!clear.sent && clearReceived && !trip.receivedDate) throw new BusinessRuleViolationError(`${label}: there is no Received Date to clear.`);

  const facility = async () =>
    (await prisma.chromiaLocation.findFirst({ where: { type: LocationType.EXTERNAL_FACILITY, isActive: true }, select: { id: true } }))?.id ?? null;
  // Where the slab was sent from — the send's own movement says.
  const sentFrom = clear.sent
    ? (
        await prisma.chromiaSlabMovement.findFirst({
          where: { slabId: slab.id, reason: MovementReason.RECALIBRATION_OUT },
          orderBy: { movedAt: 'desc' },
          select: { fromLocationId: true },
        })
      )?.fromLocationId ?? null
    : null;
  const toLocationId = clear.sent ? sentFrom : trip.receivedDate ? await facility() : null;

  const toStatus = clear.sent ? SlabStatus.GRADED : SlabStatus.OUT_FOR_RECALIBRATION;
  const cleared = clear.sent ? (trip.receivedDate ? 'Sent and Received Dates' : 'Sent Date') : 'Received Date';

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.chromiaSlab.updateMany({
      where: { id: slab.id, status: slab.status, currentDisposition: slab.currentDisposition, deletedAt: null },
      data: {
        status: toStatus,
        isRecalibrationOut: !clear.sent,
        ...(clear.sent ? { recalibrationCount: attemptNumber - 1, currentDisposition: Disposition.RECALIBRATION } : {}),
        // Undoing the send puts it back where it was sent from — none, if it had none.
        ...(clear.sent ? { currentLocationId: sentFrom } : toLocationId ? { currentLocationId: toLocationId } : {}),
        updatedById: userId,
      },
    });
    if (claimed.count === 0) {
      throw new BusinessRuleViolationError(`Slab ${slab.slabNo} was recorded by someone else a moment ago. Reload the page to see where it is now.`);
    }

    await tx.chromiaRecalibrationCycle.update({
      where: { id: trip.id },
      data: clear.sent
        ? { sentDate: null, receivedDate: null, status: RecalibrationStatus.PENDING_DISPATCH, turnaroundDays: null, issuedById: null, receivedById: null }
        : { receivedDate: null, status: RecalibrationStatus.SENT, turnaroundDays: null, receivedById: null },
    });

    if (toLocationId && toLocationId !== slab.currentLocationId) {
      await tx.chromiaSlabMovement.create({
        data: {
          slabId: slab.id,
          fromLocationId: slab.currentLocationId,
          toLocationId,
          reason: MovementReason.CORRECTION,
          movedById: userId,
          movedAt: new Date(),
        },
      });
    }

    await tx.chromiaSlabEvent.create({
      data: {
        slabId: slab.id,
        eventType: SlabEventType.CORRECTION,
        fromStatus: slab.status,
        toStatus,
        userId,
        occurredAt: new Date(),
        note: `${cleared} of the ${label} cleared — entered by mistake`,
      },
    });
  });

  log.info({ slabNo: slab.slabNo, attempt: attemptNumber, cleared, userId }, 'Recalibration trip dates cleared');
  return { cleared };
}
