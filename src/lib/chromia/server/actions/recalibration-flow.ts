'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { APP_ROUTES } from '@/lib/chromia/constants/app';
import { returnAfterSave } from '@/lib/chromia/return-to';
import { allowedDispositions, DISPOSITION_LABELS } from '@/lib/chromia/constants/process-stages';
import { prisma } from '@/lib/chromia/db';
import { combineDateAndTime } from '@/lib/chromia/operator-register';
import { openTrip, stageOf } from '@/lib/chromia/recalibration-flow';
import { slabRecordEditSchema } from '@/lib/chromia/validation/slab-record';
import { intakeQcSchema } from '@/lib/chromia/validation/slab';
import { completeSlabAction } from '@/lib/chromia/server/actions/slab';
import { resolveRecalibrationReasonId } from '@/lib/chromia/server/services/reference-service';
import { updateSlabRecord } from '@/lib/chromia/server/services/slab-record-service';
import { requireActingUser } from '@/lib/chromia/current-user';
import { isAppError } from '@/lib/chromia/errors';
import {
  combineDayAndTime,
  recalibrationTripSchema,
  restartAfterRecalibrationSchema,
} from '@/lib/chromia/validation/recalibration-flow';
import { clearTripDates, correctTripDates, restartProduction, saveTrip, setTripReason } from '@/lib/chromia/server/services/recalibration-flow-service';
import { toPlantDateInput } from '@/lib/chromia/plant-time';
import { ordinal } from '@/lib/chromia/recalibration-flow';

export interface RecalibrationFormState {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

function text(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === 'string' ? value : undefined;
}

function toState(error: unknown): RecalibrationFormState {
  if (isAppError(error)) return { error: error.message };
  if (error instanceof Error) return { error: error.message };
  throw error;
}

function refresh() {
  revalidatePath(APP_ROUTES.recalibrations);
  revalidatePath(APP_ROUTES.slabs);
  revalidatePath(APP_ROUTES.dashboard);
}

/** Sent date, and later the received date, on one trip. */
export async function saveTripAction(
  _previousState: RecalibrationFormState,
  formData: FormData,
): Promise<RecalibrationFormState> {
  const parsed = recalibrationTripSchema.safeParse({
    slabId: text(formData, 'slabId'),
    sentDate: text(formData, 'sentDate'),
    receivedDate: text(formData, 'receivedDate'),
  });

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  try {
    const user = await requireActingUser();
    await saveTrip(
      parsed.data.slabId,
      { sentDate: parsed.data.sentDate, receivedDate: parsed.data.receivedDate },
      user.id,
    );
  } catch (error) {
    return toState(error);
  }

  refresh();
  redirect(APP_ROUTES.recalibrations);
}

/** The register entry that puts a returned slab back on the line. */
export async function restartProductionAction(
  _previousState: RecalibrationFormState,
  formData: FormData,
): Promise<RecalibrationFormState> {
  const parsed = restartAfterRecalibrationSchema.safeParse({
    slabId: text(formData, 'slabId'),
    receivedDate: text(formData, 'receivedDate'),
    batchNo: text(formData, 'batchNo'),
    slabNo: text(formData, 'slabNo'),
    baseMaterial: text(formData, 'baseMaterial'),
    fileName: text(formData, 'fileName'),
    thicknessCm: text(formData, 'thicknessCm'),
    inTime: text(formData, 'inTime'),
  });

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  try {
    const user = await requireActingUser();
    const { inTime, ...rest } = parsed.data;
    await restartProduction(
      { ...rest, inTime: combineDayAndTime(parsed.data.receivedDate, inTime) },
      user.id,
    );
  } catch (error) {
    return toState(error);
  }

  refresh();
  redirect(APP_ROUTES.recalibrations);
}

// ─────────────────────────────── The unified Recalibration form (27 Oct 2026) ───

export interface RecalibrationSlabFormState {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  /** Set once everything asked for is saved — the page returns to the list. */
  savedAt?: number;
  /** Which parts were saved, in order — said back to the user. */
  saved?: string[];
}

/** The slab-detail fields of part B, in the order they are compared. */
const DETAIL_KEYS = ['productionDate', 'batchNo', 'slabNo', 'baseMaterial', 'fileName', 'thicknessCm', 'inTime'] as const;

/** The stage a slab is at, read from its saved trips and QC outcome. */
async function stageNow(slabId: string) {
  const slab = await prisma.chromiaSlab.findFirst({
    where: { id: slabId, deletedAt: null },
    select: {
      slabNo: true,
      status: true,
      currentDisposition: true,
      recalibrations: {
        orderBy: { attemptNumber: 'asc' },
        select: { attemptNumber: true, sentDate: true, receivedDate: true, restartedAt: true, sentTo: true },
      },
      // The latest pass's In-time — kept by a save made while the slab is back (below).
      cycles: { orderBy: { cycleNumber: 'desc' }, take: 1, select: { inTime: true } },
    },
  });
  if (!slab) return null;
  const state = { disposition: slab.currentDisposition, writtenOff: slab.status === 'WASTE', trips: slab.recalibrations };
  return { slab, state, stage: stageOf(state) };
}

/**
 * The single Update Slab button of the unified form: Send and Receive, Update
 * Slab Details and QC Report, each saved only if something in it was entered
 * or changed — so no part is required, and nothing unrelated is overwritten
 * or cleared. Built on the services that already did each step, in the order
 * the slab lives them:
 *
 *   A. Send and Receive → saveTrip. A Sent Date may be saved alone and the
 *      Received Date later; earlier trips are never touched.
 *   B. Update Slab Details → once the slab is back (Received),
 *      restartProduction: its next pass, a new process cycle, "In Processing —
 *      After Attempt N". At any other stage, the ordinary correction
 *      (updateSlabRecord).
 *   C. QC Report → for a slab on its new pass, the one-transaction QC save
 *      (completeSlabAction — CHR-5/6): A → Stock and B → Stock go to the
 *      Stockyard, B → Sample Cutting to sample cutting, C → Recalibration opens
 *      the next attempt (or writes the slab off after the fifth). Otherwise the
 *      Reason for Recalibration of the current trip (setTripReason) and the
 *      Slab Remarks, on their own.
 *
 * Everything is checked BEFORE anything is written, against the stage the
 * slab will be at when each part runs (receiving it in A makes B a restart;
 * restarting it in B makes C a grade). The same slab record is updated
 * throughout — no slab is ever created here.
 */
export async function updateRecalibrationSlabAction(
  _previous: RecalibrationSlabFormState,
  formData: FormData,
): Promise<RecalibrationSlabFormState> {
  await requireActingUser();
  const get = (key: string) => (text(formData, key) ?? '').trim();
  const slabId = get('slabId');

  const now = slabId ? await stageNow(slabId) : null;
  if (!now) return { error: 'This slab could not be found. Open it again from Recalibration.' };

  const errors: Record<string, string[] | undefined> = {};
  const fail = (key: string, message: string) => {
    errors[key] = [message];
  };

  // ── A: Send and Receive ────────────────────────────────────────────────
  const sent = get('sentDate');
  const received = get('receivedDate');
  const tripChanged = (sent !== get('initialSentDate') || received !== get('initialReceivedDate')) && (sent !== '' || received !== '');
  /* Clearing (change 4, 1 Dec 2026): the Sent Date of the trip out, emptied
     with no Received Date — the send is undone (clearTripDates). */
  const clearCurrentSend = sent === '' && received === '' && get('initialSentDate') !== '' && now.stage === 'OUT';
  let clears: { attemptNumber: number; sent: boolean; received: boolean; correctSent?: Date }[] = [];
  let trip: { sentDate: Date; receivedDate?: Date } | null = null;
  if (clearCurrentSend) {
    const out = openTrip(now.state.trips);
    if (out) clears.push({ attemptNumber: out.attemptNumber, sent: true, received: false });
  } else if (tripChanged) {
    if (now.stage !== 'AWAITING_SEND' && now.stage !== 'OUT') {
      fail('sentDate', 'This slab has no trip waiting or out — its dates are already saved.');
    } else if (!sent) {
      fail('sentDate', 'Enter the Sent Date before the Received Date.');
    } else if (sent > toPlantDateInput(new Date()) || received > toPlantDateInput(new Date())) {
      /* Checked here too, not only by the date box's own limit (1 Dec 2026): a
         trip dated in the future was saved when that limit was bypassed. An
         earlier trip's dates were already refused the same way (below). */
      fail(received > toPlantDateInput(new Date()) ? 'receivedDate' : 'sentDate', 'A date cannot be later than today.');
    } else {
      const parsed = recalibrationTripSchema.safeParse({ slabId, sentDate: sent, receivedDate: received || undefined });
      if (!parsed.success) Object.assign(errors, parsed.error.flatten().fieldErrors);
      else trip = { sentDate: parsed.data.sentDate, receivedDate: parsed.data.receivedDate };
    }
  }
  // ── A: earlier trips, corrected (28 Oct 2026) ──────────────────────────
  // Every trip already back shows its Sent and Received dates as inputs
  // (trip_<n>_sent / trip_<n>_received, with their saved values beside them);
  // only those changed are checked and saved, by correctTripDates.
  const today = toPlantDateInput(new Date());
  const pastTrips: { attemptNumber: number; sentDate: Date; receivedDate: Date }[] = [];
  for (const key of formData.keys()) {
    const match = /^trip_(\d+)_sent$/.exec(key);
    if (!match) continue;
    const n = Number(match[1]);
    const tripSent = get(`trip_${n}_sent`);
    const tripReceived = get(`trip_${n}_received`);
    if (tripSent === get(`initial_trip_${n}_sent`) && tripReceived === get(`initial_trip_${n}_received`)) continue;
    const field = `trip_${n}_sent`;
    /* Clearing (change 4): the latest trip's Received Date emptied undoes the
       receipt (the Sent Date may be corrected with it); both emptied undo the
       send too. clearTripDates refuses it for an earlier trip, or once the
       slab has moved on (reprinted, SENT TO, written off). */
    if (!tripReceived) {
      if (tripSent && tripSent !== get(`initial_trip_${n}_sent`)) {
        const parsed = recalibrationTripSchema.safeParse({ slabId, sentDate: tripSent });
        if (!parsed.success || tripSent > today) {
          fail(field, `${ordinal(n)} attempt: enter a valid Sent Date, not in the future.`);
          continue;
        }
        clears.push({ attemptNumber: n, sent: false, received: true, correctSent: parsed.data.sentDate });
      } else {
        clears.push({ attemptNumber: n, sent: !tripSent, received: true });
      }
      continue;
    }
    if (!tripSent) {
      fail(field, `${ordinal(n)} attempt: a trip that is back needs its Sent Date — clear its Received Date too to undo the send.`);
      continue;
    }
    const parsed = recalibrationTripSchema.safeParse({ slabId, sentDate: tripSent, receivedDate: tripReceived });
    if (!parsed.success || !parsed.data.receivedDate) {
      fail(field, `${ordinal(n)} attempt: enter valid dates.`);
    } else if (tripSent > today || tripReceived > today) {
      fail(field, `${ordinal(n)} attempt: a date cannot be in the future.`);
    } else if (tripReceived < tripSent) {
      fail(field, `${ordinal(n)} attempt: the received date cannot be earlier than the sent date.`);
    } else {
      pastTrips.push({ attemptNumber: n, sentDate: parsed.data.sentDate, receivedDate: parsed.data.receivedDate });
    }
  }

  /** Back in the plant once A has run: already Received, or received now — unless its receipt is being cleared. */
  const clearsReceipt = clears.some((c) => c.received || c.sent);
  const back = !clearsReceipt && (now.stage === 'RETURNED' || trip?.receivedDate !== undefined);
  if (clears.length > 1) {
    fail(`trip_${clears[0]!.attemptNumber}_sent`, 'Only the latest trip’s dates can be cleared — an earlier trip’s dates can be corrected, not emptied.');
    clears = [];
  }

  // ── C: QC Report ───────────────────────────────────────────────────────
  const grade = get('grade');
  const regrade = grade !== '' && (now.stage === 'IN_PRODUCTION' || back);
  const remarks = get('slabRemarks');
  const remarksChanged = remarks !== get('initialRemarks');
  const reason = get('recalibrationReason');
  const reasonChanged = reason !== get('initialReason');

  // ── B: Update Slab Details ─────────────────────────────────────────────
  const details = Object.fromEntries(DETAIL_KEYS.map((key) => [key, get(key)])) as Record<(typeof DETAIL_KEYS)[number], string>;
  const detailsChanged = DETAIL_KEYS.some((key) => details[key] !== get(`initial_${key}`));
  const restart = back && (detailsChanged || regrade);

  let restartInput: Parameters<typeof restartProduction>[0] | null = null;
  if (restart) {
    const parsed = restartAfterRecalibrationSchema.safeParse({ slabId, ...details, receivedDate: details.productionDate });
    if (!parsed.success) {
      const fe = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      if (fe.receivedDate) fe.productionDate = fe.receivedDate;
      if (fe.inTime) fe.inTime = ['Enter the In-time of the slab’s new pass.'];
      Object.assign(errors, fe);
    } else {
      const { inTime, ...rest } = parsed.data;
      restartInput = { ...rest, inTime: combineDayAndTime(parsed.data.receivedDate, inTime) };
    }
  }

  let correction: Parameters<typeof updateSlabRecord>[0] | null = null;
  if (!restart && (detailsChanged || (remarksChanged && !regrade))) {
    const parsed = slabRecordEditSchema.safeParse({
      slabId,
      receivedDate: details.productionDate,
      inTime: details.inTime || undefined,
      batchNo: details.batchNo,
      slabNo: details.slabNo,
      baseMaterial: details.baseMaterial,
      fileName: details.fileName,
      thicknessCm: details.thicknessCm,
      remarks,
    });
    if (!parsed.success) {
      const fe = parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>;
      if (fe.receivedDate) fe.productionDate = fe.receivedDate;
      if (fe.remarks) fe.slabRemarks = fe.remarks;
      Object.assign(errors, fe);
    } else {
      /* Back from recalibration, the In-time box is the NEW pass's and starts
         empty (an In-time typed there starts the pass, above). A save of the
         remark or another detail with it still empty is not a clearing: the
         last pass keeps its In-time. It used to be wiped (1 Dec 2026). */
      const keepInTime = now.stage === 'RETURNED' && !parsed.data.inTime;
      const inTime = keepInTime
        ? (now.slab.cycles[0]?.inTime ?? null)
        : parsed.data.inTime ? combineDateAndTime(parsed.data.receivedDate, parsed.data.inTime) : null;
      if (parsed.data.inTime && !inTime) fail('inTime', 'Enter a valid in-time');
      else correction = { ...parsed.data, inTime };
    }
  }

  let qc: FormData | null = null;
  if (grade !== '' && !regrade && grade !== get('initialGrade')) {
    fail('grade', 'The QC Report is graded on the slab’s new pass — save its Received Date and its details first.');
  }
  if (regrade) {
    // The re-grade after recalibration: the complete QC options, as at Slab
    // Entry — Grade C to Recalibration or Trimming (21 Nov 2026).
    const allowed = allowedDispositions(grade, { trimming: true });
    const disposition = allowed.length === 1 ? allowed[0] : get('disposition');
    const parsed = intakeQcSchema.safeParse({
      grade,
      disposition: disposition || undefined,
      slabRemarks: remarks || undefined,
      recalibrationReason: reason || undefined,
    });
    if (!parsed.success) Object.assign(errors, parsed.error.flatten().fieldErrors);
    else if (!(allowed as readonly string[]).includes(parsed.data.disposition)) {
      fail('disposition', `Grade ${grade} cannot go to ${DISPOSITION_LABELS[parsed.data.disposition]}`);
    } else {
      qc = new FormData();
      qc.set('slabId', slabId);
      qc.set('grade', parsed.data.grade);
      qc.set('disposition', parsed.data.disposition);
      qc.set('slabRemarks', remarks);
      if (parsed.data.recalibrationReason) qc.set('recalibrationReason', parsed.data.recalibrationReason);
    }
  }

  const reasonOnly = !qc && reasonChanged && !back && (now.stage === 'AWAITING_SEND' || now.stage === 'OUT');

  if (Object.keys(errors).length) return { fieldErrors: errors };
  if (!trip && pastTrips.length === 0 && clears.length === 0 && !restartInput && !correction && !qc && !reasonOnly) {
    return { error: 'Nothing was changed — enter a date, a slab detail or a QC result, then Update Slab.' };
  }

  // ── The writes, in the order the slab lives them ───────────────────────
  const saved: string[] = [];
  const partly = (why: string): RecalibrationSlabFormState => ({
    error: saved.length ? `Saved: ${saved.join(', ')}. Not saved: ${why}` : why,
    saved,
  });

  try {
    const user = await requireActingUser();
    for (const clear of clears) {
      const { cleared } = await clearTripDates(slabId, clear.attemptNumber, clear, user.id);
      saved.push(`${ordinal(clear.attemptNumber)} trip's ${cleared} cleared`);
      if (clear.correctSent) {
        await saveTrip(slabId, { sentDate: clear.correctSent }, user.id);
        saved.push('Sent Date');
      }
    }
    for (const past of pastTrips) {
      await correctTripDates(slabId, past.attemptNumber, past, user.id);
      saved.push(`${ordinal(past.attemptNumber)} trip's dates`);
    }
    if (trip) {
      await saveTrip(slabId, trip, user.id);
      saved.push(trip.receivedDate ? 'Sent and Received dates' : 'Sent Date');
    }
    if (restartInput) {
      await restartProduction(restartInput, user.id);
      saved.push('slab details (its new pass)');
    }
    if (correction) {
      await updateSlabRecord(correction, user.id);
      saved.push(detailsChanged ? 'slab details' : 'Slab Remarks');
    }
    if (reasonOnly) {
      const reasonId = reason ? await resolveRecalibrationReasonId(reason) : null;
      await setTripReason(slabId, reasonId ?? null, user.id);
      saved.push('Reason for Recalibration');
    }
  } catch (error) {
    refresh();
    if (isAppError(error) || error instanceof Error) return partly((error as Error).message);
    throw error;
  }

  if (qc) {
    const graded = await completeSlabAction({}, qc);
    if (graded.error || graded.fieldErrors) {
      refresh();
      return partly(`the QC Report — ${graded.error ?? Object.values(graded.fieldErrors ?? {}).flat()[0] ?? 'it could not be saved'}`);
    }
    saved.push('QC Report');
  }

  refresh();
  revalidatePath(APP_ROUTES.recalibrationTracking);
  revalidatePath(APP_ROUTES.stockyard);
  revalidatePath(APP_ROUTES.operator);
  // Back to the list in this same round trip (change 6): see return-to.ts.
  returnAfterSave(formData);
  return { savedAt: Date.now(), saved };
}
