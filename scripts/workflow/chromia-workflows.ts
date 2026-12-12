/**
 * THE CHROMIA WORKFLOW CHECK (28 Oct 2026, change 10) — every workflow move,
 * driven through the very server actions the pages call, with the
 * consistency audit (src/lib/chromia/server/audit/consistency.ts) and the
 * expected KPI movement checked after each step.
 *
 *   npm run test:workflows       (against a *_test database only)
 *
 * It creates its own slabs (numbers starting WF), walks them through Slab
 * Entry and QC, the Stockyard's outcomes and corrections, five recalibration
 * attempts and a write-off, an edit, and a re-entered 14567-A style slab —
 * then deletes them, and checks the database is back where it started.
 */
import { prisma } from '@/lib/chromia/db';
import { latestCompletedFirst, printingShownOf, printingStatusLabel } from '@/lib/chromia/orders';
import { toPlantDateInput } from '@/lib/chromia/plant-time';
import { stageOf, statusLabel } from '@/lib/chromia/recalibration-flow';
import { parseBoardFilters } from '@/lib/chromia/recalibration-board';
import { auditConsistency } from '@/lib/chromia/server/audit/consistency';
import { saveSlabEntryAction } from '@/lib/chromia/server/actions/operator';
import { updateRecalibrationSlabAction } from '@/lib/chromia/server/actions/recalibration-flow';
import { deleteSlabRecordAction } from '@/lib/chromia/server/actions/slab-record';
import { sendFromStockAction } from '@/lib/chromia/server/actions/stockyard';
import { alterFromDispatchedAction } from '@/lib/chromia/server/actions/dispatched-alter';
import { addTrimmingWithoutPrintingAction, deleteTrimmingAction, updateTrimmingSlabAction } from '@/lib/chromia/server/actions/trimming';
import { countOrders, listOrders, listOrdersInView } from '@/lib/chromia/server/repositories/order-repository';
import { checkSlabNoAction } from '@/lib/chromia/server/actions/slab-record';
import { sendOnFromRecalibrationAction } from '@/lib/chromia/server/actions/recalibration-sent-to';
import { loadTrimmingBoard, loadTrimmingRecord, trimmingPlaceSlabIds } from '@/lib/chromia/server/repositories/trimming-repository';
import { parseTrimFilters, type TrimBoardKpis } from '@/lib/chromia/trimming-board';
import { TRIM_OTHER, trimChoiceOf } from '@/lib/chromia/trimming';
import { listSentFromStock } from '@/lib/chromia/server/repositories/stockyard-repository';
import { updateStockyardSlabAction } from '@/lib/chromia/server/actions/stockyard-edit';
import { loadProductionDashboard } from '@/lib/chromia/server/repositories/dashboard-repository';
import { loadRecalibrationBoard, loadSlabTrips } from '@/lib/chromia/server/repositories/recalibration-flow-repository';
import { loadSlabRecord } from '@/lib/chromia/server/repositories/slab-record-repository';
import { toDateInput, toTimeInput } from '@/lib/chromia/operator-register';
import { deleteOrderAction, saveOrderAction } from '@/lib/chromia/server/actions/orders';
import { arrangeOrdersAction } from '@/lib/chromia/server/actions/order-arrange';

const TODAY = toPlantDateInput(new Date());
const RUN = String(Date.now() % 1_000_000).padStart(6, '0');
const BATCH = 'WF-BATCH';
const MATERIAL = 'Astral Mist';
const DESIGN = 'AlmondMist1';

let failures = 0;
let steps = 0;
const created: { id: string; slabNo: string }[] = [];

function expect(what: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures += 1;
    console.log(`  FAIL  ${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

/** What the KPIs say now — the numbers each step expects to move. */
async function snapshot() {
  const [{ overall, todays }, board] = await Promise.all([
    loadProductionDashboard(null),
    loadRecalibrationBoard(parseBoardFilters({}), { page: 1, pageSize: 100_000 }),
  ]);
  return {
    produced: overall.produced,
    inProcessing: overall.inProcessing,
    stock: overall.currentStock,
    dispatched: overall.dispatched,
    approved: overall.approved,
    sampleCutting: overall.sampleCutting,
    recalibration: overall.places.RECALIBRATION,
    trimming: overall.places.TRIMMING,
    // Recalibration Dashboard, OVERALL STATUS (events) …
    recalibrated: board.kpis.recalibrated,
    sent: board.kpis.sent,
    received: board.kpis.received,
    pending: board.kpis.pending,
    // … and CURRENT STATUS (slabs, each once).
    ready: board.kpis.ready,
    out: board.kpis.out,
    returned: board.kpis.returned,
    available: board.kpis.available,
    // Rejected Slabs (1 Dec 2026): the Recalibration card and the Dashboard place.
    rejected: board.kpis.rejected,
    rejectedPlace: overall.places.REJECTED,
    todayProduced: todays.produced,
  };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;

/** Run one step, then the full audit, then the KPI movement it should cause. */
async function step(name: string, run: () => Promise<unknown>, moves: Partial<Snapshot> = {}) {
  steps += 1;
  const before = await snapshot();
  const result = (await run()) as { error?: string; fieldErrors?: unknown } | undefined;
  console.log(`${String(steps).padStart(2)}. ${name}`);
  if (result && (result.error || result.fieldErrors)) {
    failures += 1;
    console.log(`  FAIL  the action refused: ${JSON.stringify(result.error ?? result.fieldErrors)}`);
  }
  const after = await snapshot();
  for (const key of Object.keys(before) as (keyof Snapshot)[]) {
    expect(`${key} moves by ${moves[key] ?? 0}`, after[key] - before[key], moves[key] ?? 0);
  }
  for (const check of await auditConsistency()) {
    if (!check.ok) {
      failures += 1;
      console.log(`  FAIL  audit — ${check.check}: expected ${check.expected}, got ${check.actual}`);
    }
  }
}

async function slabId(slabNo: string) {
  const slab = await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo }, select: { id: true } });
  return slab.id;
}

/** A Slab Entry save — entry and QC Report together, as the operator screen sends it. */
async function enter(slabNo: string, qc: { grade?: string; disposition?: string; reason?: string } = {}) {
  const result = await saveSlabEntryAction(
    {},
    form({
      qcMode: 'grade',
      entryDate: TODAY,
      inTime: '09:30',
      batchNo: BATCH,
      slabNo,
      baseMaterial: MATERIAL,
      fileName: DESIGN,
      thicknessCm: '2',
      slabRemarks: '',
      grade: qc.grade ?? '',
      disposition: qc.disposition ?? '',
      recalibrationReason: qc.reason ?? '',
    }),
  );
  if (result.savedSlabId) created.push({ id: result.savedSlabId, slabNo });
  return result;
}

/** The Recalibration form, filled as its page fills it, with `patch` typed over it. */
async function recalibrationForm(slabNo: string, patch: Record<string, string>) {
  const id = await slabId(slabNo);
  const [record, trips] = await Promise.all([loadSlabRecord(id), loadSlabTrips(id)]);
  if (!record) throw new Error(`no slab ${slabNo}`);
  const state = { disposition: record.currentDisposition, writtenOff: record.status === 'WASTE', trips };
  const stage = stageOf(state);
  const current =
    stage === 'AWAITING_SEND' || stage === 'OUT' ? (trips.find((t) => t.sentDate && !t.receivedDate) ?? trips.find((t) => !t.sentDate)) : undefined;
  const day = (date: Date | null) => (date ? toDateInput(date) : '');
  const details = {
    productionDate: toDateInput(record.receivedDate),
    batchNo: record.batchNo,
    slabNo: record.slabNo,
    baseMaterial: record.baseMaterial,
    fileName: record.designFileName,
    thicknessCm: record.thicknessCm === null ? '' : String(record.thicknessCm),
    // As the page fills it: back from a trip, the new pass's In-time is empty.
    inTime: stage === 'RETURNED' || !record.inTime ? '' : toTimeInput(record.inTime),
  };
  const canGrade = stage === 'RETURNED' || stage === 'IN_PRODUCTION';
  const values: Record<string, string> = {
    slabId: id,
    initialSentDate: day(current?.sentDate ?? null),
    initialReceivedDate: day(current?.receivedDate ?? null),
    sentDate: day(current?.sentDate ?? null),
    receivedDate: day(current?.receivedDate ?? null),
    initialGrade: canGrade ? '' : (record.currentGrade ?? ''),
    initialReason: '',
    recalibrationReason: '',
    initialRemarks: '',
    slabRemarks: '',
    grade: '',
    ...Object.fromEntries(Object.entries(details).flatMap(([k, v]) => [[k, v], [`initial_${k}`, v]])),
  };
  for (const trip of trips) {
    if (trip.sentDate && trip.receivedDate) {
      values[`trip_${trip.attemptNumber}_sent`] = values[`initial_trip_${trip.attemptNumber}_sent`] = day(trip.sentDate);
      values[`trip_${trip.attemptNumber}_received`] = values[`initial_trip_${trip.attemptNumber}_received`] = day(trip.receivedDate);
    }
  }
  return updateRecalibrationSlabAction({}, form({ ...values, ...patch }));
}

async function statusOf(slabNo: string) {
  const slab = await prisma.chromiaSlab.findUniqueOrThrow({
    where: { slabNo },
    select: {
      status: true,
      currentGrade: true,
      currentDisposition: true,
      currentLocation: { select: { type: true } },
      recalibrations: { orderBy: { attemptNumber: 'asc' }, select: { attemptNumber: true, sentDate: true, receivedDate: true, restartedAt: true, sentTo: true } },
    },
  });
  return {
    status: slab.status,
    location: slab.currentLocation?.type ?? null,
    label: statusLabel({ disposition: slab.currentDisposition, writtenOff: slab.status === 'WASTE', trips: slab.recalibrations }, slab.currentGrade),
  };
}

/** The Stockyard Edit form, filled as its page fills it, with `patch` typed over it. */
async function stockyardEdit(slabNo: string, patch: Record<string, string>) {
  const id = await slabId(slabNo);
  const record = await loadSlabRecord(id);
  if (!record) throw new Error(`no slab ${slabNo}`);
  const entry = await prisma.chromiaStockEntry.findFirst({ where: { slabId: id }, orderBy: { stockDate: 'desc' } });
  const place = { IN_STOCK: 'IN_STOCK', DISPATCHED: 'DISPATCH', APPROVED: 'APPROVED', SAMPLE_CUT: 'SAMPLE_CUTTING' }[record.status as string] ?? '';
  const details = {
    productionDate: toDateInput(record.receivedDate),
    batchNo: record.batchNo,
    slabNo: record.slabNo,
    baseMaterial: record.baseMaterial,
    fileName: record.designFileName,
    thicknessCm: record.thicknessCm === null ? '' : String(record.thicknessCm),
    inTime: record.inTime ? toTimeInput(record.inTime) : '',
  };
  const outcomeDate = place !== 'IN_STOCK' && entry?.releasedAt ? toPlantDateInput(entry.releasedAt) : '';
  return updateStockyardSlabAction(
    {},
    form({
      form: 'stockyard',
      slabId: id,
      ...Object.fromEntries(Object.entries(details).flatMap(([k, v]) => [[k, v], [`initial_${k}`, v]])),
      grade: record.currentGrade ?? '',
      initialGrade: record.currentGrade ?? '',
      slabRemarks: '',
      initialRemarks: '',
      outcome: place,
      initialOutcome: place,
      outcomeDate,
      initialOutcomeDate: outcomeDate,
      stockedOn: entry ? toPlantDateInput(entry.stockDate) : '',
      ...patch,
    }),
  );
}

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!url.pathname.replace(/^\//, '').endsWith('_test')) {
    throw new Error(`Refusing to run: ${url.pathname.slice(1)} is not a *_test database. The workflow check writes slabs.`);
  }
  const start = await snapshot();
  const n = (k: string) => `WF${RUN}${k}`;
  const sent = async (slabNo: string, outcome: string) =>
    sendFromStockAction({}, form({ slabId: await slabId(slabNo), outcome, date: TODAY }));

  // ── Slab Entry and QC ─────────────────────────────────────────────────
  await step('Slab Entry, no QC yet → In-Processing', () => enter(n('1')), { produced: 1, inProcessing: 1, todayProduced: 1 });
  await step('QC of that slab: Grade A → Stock', async () =>
    saveSlabEntryAction({}, form({ qcMode: 'grade', slabId: await slabId(n('1')), entryDate: TODAY, receivedDate: TODAY, inTime: '09:30', batchNo: BATCH, slabNo: n('1'), baseMaterial: MATERIAL, fileName: DESIGN, thicknessCm: '2', slabRemarks: '', grade: 'A', disposition: 'DISPATCH' })),
    { inProcessing: -1, stock: 1 });
  expect('Grade A is Stock, whatever the request said', (await statusOf(n('1'))).status, 'IN_STOCK');
  await step('Slab Entry with QC: Grade B → Stock', () => enter(n('2'), { grade: 'B', disposition: 'STOCK' }), { produced: 1, stock: 1, todayProduced: 1 });
  await step('Slab Entry with QC: Grade B → Sample Cutting', () => enter(n('3'), { grade: 'B', disposition: 'SAMPLE_CUTTING' }), { produced: 1, sampleCutting: 1, todayProduced: 1 });
  await step('Slab Entry with QC: Grade B → Stock', () => enter(n('4'), { grade: 'B', disposition: 'STOCK' }), { produced: 1, stock: 1, todayProduced: 1 });

  // ── Stock movements ───────────────────────────────────────────────────
  await step('Stockyard: Dispatch — out of Current Stock, into Dispatched', () => sent(n('1'), 'DISPATCH'), { stock: -1, dispatched: 1 });
  await step('Stockyard: Approved — out of Current Stock, into Approved', () => sent(n('2'), 'APPROVED'), { stock: -1, approved: 1 });
  await step('Stockyard: Sample Cutting — out of Current Stock, into Sample Cutting', () => sent(n('4'), 'SAMPLE_CUTTING'), { stock: -1, sampleCutting: 1 });
  await step('Stockyard: the same slab cannot be sent twice', async () => {
    const again = await sent(n('1'), 'APPROVED');
    expect('a dispatched slab is refused', Boolean(again.error), true);
  });

  // ── Stockyard corrections ─────────────────────────────────────────────
  await step('Stockyard Edit: Approved → Dispatch', () => stockyardEdit(n('2'), { outcome: 'DISPATCH', outcomeDate: TODAY }), { approved: -1, dispatched: 1 });
  await step('Stockyard Edit: Dispatch → Back in Stock', () => stockyardEdit(n('2'), { outcome: 'IN_STOCK', outcomeDate: '' }), { dispatched: -1, stock: 1 });
  await step('Stockyard Edit: Sample Cutting → Approved, grade B → A', () => stockyardEdit(n('4'), { outcome: 'APPROVED', outcomeDate: TODAY, grade: 'A' }), { sampleCutting: -1, approved: 1 });
  await step('Stockyard Edit: a date in the future is refused, nothing moves', async () => {
    const tomorrow = toPlantDateInput(new Date(Date.now() + 86_400_000));
    const refused = await stockyardEdit(n('4'), { outcome: 'DISPATCH', outcomeDate: tomorrow });
    expect('refused', Boolean(refused.fieldErrors), true);
  });

  // ── Recalibration: five attempts, then the write-off ──────────────────
  await step('QC: Grade C → Recalibration — Ready', () => enter(n('5'), { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' }), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  expect('status', (await statusOf(n('5'))).label, 'Ready for Recalibration');
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const ord = ['1st', '2nd', '3rd', '4th', '5th'][attempt - 1];
    // Ready is every attempt waiting to be sent (2 Dec 2026, change 5).
    await step(`Attempt ${attempt}: sent`, () => recalibrationForm(n('5'), { sentDate: TODAY }), { ready: -1, sent: 1, pending: 1, out: 1 });
    expect(`attempt ${attempt} out`, await statusOf(n('5')), { status: 'OUT_FOR_RECALIBRATION', location: 'EXTERNAL_FACILITY', label: `Sent for ${ord} Time Recalibration` });
    await step(`Attempt ${attempt}: received`, () => recalibrationForm(n('5'), { receivedDate: TODAY }), { received: 1, pending: -1, out: -1, returned: 1, available: 1 });
    expect(`attempt ${attempt} back`, await statusOf(n('5')), { status: 'RECEIVED_FROM_RECALIBRATION', location: 'YARD', label: `Received from the ${ord} Time Recalibration — Reprinting Awaiting` });
    // Reprinted: off "Available after Recalibration", but still in "Received"
    // until its QC (2 Dec 2026, change 5).
    await step(`Attempt ${attempt}: back on the line`, () => recalibrationForm(n('5'), { inTime: '11:00' }), { recalibration: -1, inProcessing: 1, available: -1 });
    expect(`attempt ${attempt} in processing`, (await statusOf(n('5'))).label, `Received from the ${ord} Time Recalibration — QC Awaiting`);
    if (attempt < 5) {
      await step(`Attempt ${attempt}: QC Grade C again — Need the next`, () => recalibrationForm(n('5'), { grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes' }), { recalibration: 1, inProcessing: -1, returned: -1, ready: 1 });
      expect(`after attempt ${attempt}`, (await statusOf(n('5'))).label, `Need ${['2nd', '3rd', '4th', '5th'][attempt - 1]} Time Recalibration`);
    }
  }
  await step('After the 5th: Grade C again — written off', () => recalibrationForm(n('5'), { grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes' }), { recalibration: 1, inProcessing: -1, returned: -1 });
  // The whole history of one slab, five times over: 5 records, 5 sends, 5 receipts.
  expect('Overall Status counts every attempt of …5', await (async () => {
    const t = await prisma.chromiaRecalibrationCycle.findMany({ where: { slab: { slabNo: n('5') } } });
    return [t.length, t.filter((x) => x.sentDate).length, t.filter((x) => x.receivedDate).length];
  })(), [5, 5, 5]);
  expect('written off', (await statusOf(n('5'))).label, 'Written Off / Waste');

  await step('QC: Grade C → Recalibration (a second slab)', () => enter(n('6'), { grade: 'C', disposition: 'RECALIBRATION', reason: 'Half Print' }), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('…sent and received in one save', () => recalibrationForm(n('6'), { sentDate: TODAY, receivedDate: TODAY }), { ready: -1, sent: 1, received: 1, returned: 1, available: 1 });
  await step('…its new pass, graded A → Stock: cleared into Current Stock', () => recalibrationForm(n('6'), { inTime: '12:00', grade: 'A' }), { recalibration: -1, stock: 1, returned: -1, available: -1 });
  expect('cleared', (await statusOf(n('6'))).status, 'IN_STOCK');
  await step('…and dispatched from the Stockyard', () => sent(n('6'), 'DISPATCH'), { stock: -1, dispatched: 1 });

  // ── Stockyard → Sent From Stock (change 11, 8 Nov 2026) ───────────────
  const sentFromStock = async () =>
    Object.fromEntries((await listSentFromStock(`WF${RUN}`)).map((r) => [r.slabNo, r.outcome]));
  await step('Sent From Stock: the slabs that left the rack, each once — not QC-direct, not the rack', async () => {
    expect('rows', await sentFromStock(), { [n('6')]: 'DISPATCH', [n('4')]: 'APPROVED', [n('1')]: 'DISPATCH' });
    expect('Slab Number search', Object.keys(Object.fromEntries((await listSentFromStock(n('6').toLowerCase())).map((r) => [r.slabNo, 1]))), [n('6')]);
  });
  await step('Sent From Stock Edit: Dispatched → Sample Cutting with its date', () => stockyardEdit(n('6'), { outcome: 'SAMPLE_CUTTING', outcomeDate: TODAY }), { dispatched: -1, sampleCutting: 1 });
  expect('the row shows its new outcome', (await sentFromStock())[n('6')], 'SAMPLE_CUTTING');
  expect('its dispatch record is gone, its cut recorded', [await prisma.chromiaDispatch.count({ where: { slab: { slabNo: n('6') } } }), await prisma.chromiaSampleCutting.count({ where: { slab: { slabNo: n('6') } } })], [0, 1]);

  // ── Dispatched → Alter From Dispatched (change 12, 8 Nov 2026) ────────
  const alter = async (slabNo: string, destination: string, date = TODAY) =>
    alterFromDispatchedAction({}, form({ slabId: await slabId(slabNo), destination, date }));
  await step('Alter From Dispatched: a date in the future is refused, nothing moves', async () => {
    const refused = await alter(n('1'), 'IN_STOCK', toPlantDateInput(new Date(Date.now() + 86_400_000)));
    expect('refused', Boolean(refused.error), true);
  });
  await step('Alter From Dispatched: a date before the dispatch is refused, nothing moves', async () => {
    const refused = await alter(n('1'), 'IN_STOCK', '2020-01-01');
    expect('refused', Boolean(refused.error), true);
  });
  await step('Alter From Dispatched → In Stock: out of Dispatched, into Current Stock', () => alter(n('1'), 'IN_STOCK'), { dispatched: -1, stock: 1 });
  expect('no dispatch record, a new open stock entry beside the old one', [
    await prisma.chromiaDispatch.count({ where: { slab: { slabNo: n('1') } } }),
    await prisma.chromiaStockEntry.count({ where: { slab: { slabNo: n('1') } } }),
    await prisma.chromiaStockEntry.count({ where: { slab: { slabNo: n('1') }, releasedAt: null } }),
  ], [0, 2, 1]);
  expect('the trail says where it went', Boolean(await prisma.chromiaSlabEvent.findFirst({ where: { slab: { slabNo: n('1') }, note: { startsWith: 'Altered from Dispatched' } } })), true);
  await step('Alter From Dispatched: a slab no longer dispatched cannot be moved again', async () => {
    const refused = await alter(n('1'), 'RECALIBRATION');
    expect('refused', Boolean(refused.error), true);
  });
  await step('…dispatched again from the Stockyard', () => sent(n('1'), 'DISPATCH'), { stock: -1, dispatched: 1 });
  await step('Dispatched Edit: Alter From Dispatched → Recalibration — Ready', () =>
    stockyardEdit(n('1'), { form: 'dispatched', destination: 'RECALIBRATION', alterDate: TODAY }), { dispatched: -1, recalibration: 1, recalibrated: 1, ready: 1 });
  expect('waiting for its first trip', (await statusOf(n('1'))).status, 'GRADED');

  // ── Grade C → Trimming (7 Nov 2026) ───────────────────────────────────
  await step('Slab Entry with QC: Grade C and no outcome chosen is refused, nothing saved', async () => {
    const refused = await enter(n('7'), { grade: 'C' });
    expect('asks for the outcome', Boolean(refused.fieldErrors?.disposition), true);
  });
  expect('no slab saved', await prisma.chromiaSlab.count({ where: { slabNo: n('7') } }), 0);
  await step('Slab Entry with QC: Grade C → Trimming', () => enter(n('7'), { grade: 'C', disposition: 'TRIMMING' }), { produced: 1, trimming: 1, todayProduced: 1 });
  expect('saved as Graded, outcome Trimming', await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: n('7') }, select: { status: true, currentGrade: true, currentDisposition: true } }), { status: 'GRADED', currentGrade: 'C', currentDisposition: 'TRIMMING' });
  expect('no recalibration record', await prisma.chromiaRecalibrationCycle.count({ where: { slab: { slabNo: n('7') } } }), 0);
  expect('no stock entry', await prisma.chromiaStockEntry.count({ where: { slab: { slabNo: n('7') } } }), 0);
  await step('Slab Entry Edit: Trimming corrected to Recalibration — leaves Trimming, Ready', async () =>
    saveSlabEntryAction({}, form({ qcMode: 'correct', slabId: await slabId(n('7')), entryDate: TODAY, receivedDate: TODAY, inTime: '09:30', batchNo: BATCH, slabNo: n('7'), baseMaterial: MATERIAL, fileName: DESIGN, thicknessCm: '2', slabRemarks: '', grade: 'C', disposition: 'RECALIBRATION', initialGrade: 'C', initialDisposition: 'TRIMMING', initialReason: '' })),
    { trimming: -1, recalibration: 1, recalibrated: 1, ready: 1 });
  // The QC after recalibration has the complete options (21 Nov 2026): Grade
  // C may go to Trimming, and the slab leaves the recalibration journey for it.
  await step('Recalibration re-grade after the 1st attempt: Grade C → Trimming', async () => {
    await recalibrationForm(n('7'), { sentDate: TODAY, receivedDate: TODAY });
    await recalibrationForm(n('7'), { inTime: '12:00' });
    return recalibrationForm(n('7'), { grade: 'C', disposition: 'TRIMMING' });
  }, { sent: 1, received: 1, ready: -1, recalibration: -1, trimming: 1 });
  expect('its outcome is Trimming, with a Trimming record; its trip stays in the history', [
    (await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: n('7') }, select: { currentDisposition: true } })).currentDisposition,
    await prisma.chromiaTrimming.count({ where: { slab: { slabNo: n('7') } } }),
    (await prisma.chromiaRecalibrationCycle.findMany({ where: { slab: { slabNo: n('7') } }, select: { attemptNumber: true } })).length,
  ], ['TRIMMING', 1, 1]);
  expect('the Recalibration page says where it went', await (async () => {
    const board = await loadRecalibrationBoard(parseBoardFilters({ slabNo: n('7') }), { page: 1, pageSize: 10 });
    return board.rows.map((r) => statusLabel(r.state, r.grade));
  })(), ['Moved to Trimming — Grade C']);

  // ── The Trimming section (7 Nov 2026, change 4) ───────────────────────
  const trimForm = async (slabNo: string, patch: Record<string, string>) => {
    const record = await prisma.chromiaTrimming.findFirstOrThrow({ where: { OR: [{ slab: { slabNo } }, { slabNo }] } });
    const row = await loadTrimmingRecord(record.id);
    if (!row) throw new Error(`no trimming row for ${slabNo}`);
    const day = (date: Date | null) => (date ? toDateInput(date) : '');
    const cm = (mm: number | null) => (mm === null ? '' : String(mm / 10));
    const details = {
      productionDate: day(row.productionDate),
      batchNo: row.batchNo,
      slabNo: row.slabNo,
      baseMaterial: row.baseMaterial,
      fileName: row.fileName ?? '',
      thicknessCm: cm(row.thicknessMm),
      inTime: row.inTime instanceof Date ? toTimeInput(row.inTime) : (row.inTime ?? ''),
    };
    // As the page pre-fills it (change 4: an empty choice now clears a saved From → To).
    const choice = trimChoiceOf(row.trimFromMm, row.trimToMm);
    return updateTrimmingSlabAction({}, form({
      id: row.id,
      trimChoice: choice,
      trimUnit: 'cm',
      trimFrom: choice === TRIM_OTHER ? cm(row.trimFromMm) : '',
      trimTo: choice === TRIM_OTHER ? cm(row.trimToMm) : '',
      initialTrimFromMm: row.trimFromMm === null ? '' : String(row.trimFromMm),
      initialTrimToMm: row.trimToMm === null ? '' : String(row.trimToMm),
      sentDate: day(row.sentDate),
      receivedDate: day(row.receivedDate),
      initialSentDate: day(row.sentDate),
      initialReceivedDate: day(row.receivedDate),
      ...Object.fromEntries(Object.entries(details).flatMap(([k, v]) => [[k, v], [`initial_${k}`, v]])),
      slabRemarks: '',
      initialRemarks: '',
      grade: '',
      ...patch,
    }));
  };
  const trimRow = async (slabNo: string) => {
    const record = await prisma.chromiaTrimming.findFirstOrThrow({ where: { OR: [{ slab: { slabNo } }, { slabNo }] } });
    return loadTrimmingRecord(record.id);
  };
  await step('Slab Entry: Grade C → Trimming — straight into the Trimming table', () => enter(n('8'), { grade: 'C', disposition: 'TRIMMING' }), { produced: 1, trimming: 1, todayProduced: 1 });
  expect('its record, Ready for Trimming, nothing saved yet', (await trimRow(n('8')))?.status, 'Ready for Trimming');
  await step('Trimming: only From → To (3 cm → 2 cm) saved', () => trimForm(n('8'), { trimChoice: '30-20' }));
  expect('status', (await trimRow(n('8')))?.status, 'Ready for Trimming — 3 cm → 2 cm');
  await step('Trimming: only the Sent Date saved', () => trimForm(n('8'), { sentDate: TODAY }));
  expect('status after Sent', (await trimRow(n('8')))?.status, 'Sent for Trimming (3 cm → 2 cm)');
  expect('From → To kept', [(await trimRow(n('8')))?.trimFromMm, (await trimRow(n('8')))?.trimToMm], [30, 20]);
  await step('Trimming: the Received Date later — the slab is now 2 cm', () => trimForm(n('8'), { receivedDate: TODAY }));
  expect('status after Received', (await trimRow(n('8')))?.status, 'Received from Trimming (3 cm → 2 cm) — QC Awaiting');
  expect('thickness is the To value', (await trimRow(n('8')))?.thicknessMm, 20);
  await step('Trimming: QC Grade A → Stock — out of Trimming, into Current Stock', () => trimForm(n('8'), { grade: 'A' }), { trimming: -1, stock: 1 });
  // The row stays; it says where the slab is now, as Slab Records does (change 5, 1 Dec 2026).
  expect('the row stays, the slab in stock', (await trimRow(n('8')))?.status, 'In Stock');
  expect('the slab is in stock, still one record', [(await statusOf(n('8'))).status, await prisma.chromiaSlab.count({ where: { slabNo: n('8') } })], ['IN_STOCK', 1]);

  await step('Trimming Without Design Printing: added — no production count', () =>
    addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: n('9'), baseMaterial: MATERIAL, thicknessCm: '3' })));
  expect('its row', (await trimRow(n('9')))?.status, 'Ready for Trimming');
  await step('…the same slab number again is refused', async () => {
    const again = await addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: n('9'), baseMaterial: MATERIAL, thicknessCm: '3' }));
    expect('duplicate refused', Boolean(again.fieldErrors?.slabNo), true);
  });
  await step('…Others: 30 mm → 25 mm, sent and received in one save', () => trimForm(n('9'), { trimChoice: 'OTHER', trimFrom: '30', trimTo: '25', trimUnit: 'mm', sentDate: TODAY, receivedDate: TODAY }));
  expect('its thickness is now 25 mm', (await trimRow(n('9')))?.thicknessMm, 25);
  await step('…QC Grade B → Sample Cutting: it becomes a Chromia slab', () => trimForm(n('9'), { grade: 'B', disposition: 'SAMPLE_CUTTING' }), { produced: 1, sampleCutting: 1, todayProduced: 1 });
  const madeSlab = await prisma.chromiaSlab.findUnique({ where: { slabNo: n('9') }, select: { id: true, status: true, currentThicknessMm: true } });
  expect('a sample-cut slab of 25 mm', [madeSlab?.status, Number(madeSlab?.currentThicknessMm)], ['SAMPLE_CUT', 25]);
  if (madeSlab) created.push({ id: madeSlab.id, slabNo: n('9') });
  expect('still marked as without design printing', (await trimRow(n('9')))?.source, 'WITHOUT_PRINTING');

  await step('Trimming Without Design Printing: one more, then deleted', async () => {
    await addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: n('10'), baseMaterial: MATERIAL, thicknessCm: '2' }));
    const record = await prisma.chromiaTrimming.findUniqueOrThrow({ where: { slabNo: n('10') } });
    return deleteTrimmingAction({}, form({ id: record.id }));
  });
  expect('gone', await prisma.chromiaTrimming.count({ where: { slabNo: n('10') } }), 0);

  // ── Slab Records Edit: any QC Grade and Outcome (17 Nov 2026, change 4) ──
  /** The Edit path's Save Entry with a new QC Report, the saved one as its initial values. */
  const correct = async (slabNo: string, grade: string, disposition: string, reason = '') => {
    const id = await slabId(slabNo);
    const now = await prisma.chromiaSlab.findUniqueOrThrow({ where: { id }, select: { currentGrade: true, currentDisposition: true } });
    return saveSlabEntryAction({}, form({
      qcMode: 'correct', slabId: id, entryDate: TODAY, receivedDate: TODAY, inTime: '09:30', batchNo: BATCH, slabNo, baseMaterial: MATERIAL,
      fileName: DESIGN, thicknessCm: '2', slabRemarks: '', grade, disposition, recalibrationReason: reason,
      initialGrade: now.currentGrade ?? '', initialDisposition: now.currentDisposition ?? '', initialReason: '',
    }));
  };
  const trips = (slabNo: string) => prisma.chromiaRecalibrationCycle.findMany({
    where: { slab: { slabNo } }, orderBy: { attemptNumber: 'asc' },
    select: { attemptNumber: true, sentDate: true, receivedDate: true, restartedAt: true, reason: { select: { name: true } } },
  });
  const e = n('20');
  await step('QC: Grade C → Recalibration — Ready', () => enter(e, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' }), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('Edit: Recalibration → Stock (Grade A) — off Recalibration, onto the rack', () => correct(e, 'A', 'STOCK'), { recalibration: -1, recalibrated: -1, ready: -1, stock: 1 });
  expect('its waiting trip is gone', (await trips(e)).length, 0);
  expect('in stock', (await statusOf(e)).status, 'IN_STOCK');
  await step('Edit: Stock → Recalibration (Grade C, a new reason) — off the rack, Ready', () => correct(e, 'C', 'RECALIBRATION', 'Half Print'), { stock: -1, recalibration: 1, recalibrated: 1, ready: 1 });
  expect('one waiting trip, 1st attempt, with the new reason', (await trips(e)).map((t) => [t.attemptNumber, t.sentDate, t.reason?.name]), [[1, null, 'Half Print']]);
  await step('Edit: Recalibration → Trimming (Grade C) — no trip back, so Trimming is allowed', () => correct(e, 'C', 'TRIMMING'), { recalibration: -1, recalibrated: -1, ready: -1, trimming: 1 });
  await step('Edit: Trimming → Sample Cutting (Grade B)', () => correct(e, 'B', 'SAMPLE_CUTTING'), { trimming: -1, sampleCutting: 1 });
  await step('Edit: Sample Cutting → Recalibration (Grade C)', () => correct(e, 'C', 'RECALIBRATION', 'Pinholes'), { sampleCutting: -1, recalibration: 1, recalibrated: 1, ready: 1 });
  await step('…sent for recalibration', () => recalibrationForm(e, { sentDate: TODAY }), { ready: -1, sent: 1, pending: 1, out: 1 });
  await step('Edit while it is out: Recalibration → Stock (Grade A) — the trip is undone', () => correct(e, 'A', 'STOCK'), { recalibration: -1, recalibrated: -1, sent: -1, pending: -1, out: -1, stock: 1 });
  expect('no trip, no attempt counted, not at the facility', [
    (await trips(e)).length,
    (await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: e }, select: { recalibrationCount: true, isRecalibrationOut: true } })),
    (await statusOf(e)).location !== 'EXTERNAL_FACILITY',
  ], [0, { recalibrationCount: 0, isRecalibrationOut: false }, true]);
  await step('Edit: Stock → Recalibration again', () => correct(e, 'C', 'RECALIBRATION', 'Pinholes'), { stock: -1, recalibration: 1, recalibrated: 1, ready: 1 });
  await step('…sent and received', () => recalibrationForm(e, { sentDate: TODAY, receivedDate: TODAY }), { ready: -1, sent: 1, received: 1, returned: 1, available: 1 });
  await step('Edit once it is back: Recalibration → Stock (Grade A) — its next pass, graded', () => correct(e, 'A', 'STOCK'), { recalibration: -1, stock: 1, returned: -1, available: -1 });
  expect('the trip stays, restarted; the slab is on its 2nd pass, in stock', [
    (await trips(e)).map((t) => [t.attemptNumber, Boolean(t.sentDate), Boolean(t.receivedDate), Boolean(t.restartedAt)]),
    (await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: e }, select: { currentCycleNumber: true, status: true } })),
  ], [[[1, true, true, true]], { currentCycleNumber: 2, status: 'IN_STOCK' }]);
  // Slab Records Edit: the complete QC options whatever the slab's history (21 Nov 2026).
  await step('Edit: Stock → Trimming (Grade C) for a slab that has been to recalibration', () => correct(e, 'C', 'TRIMMING'), { stock: -1, trimming: 1 });
  expect('in Trimming', [(await statusOf(e)).label, await prisma.chromiaTrimming.count({ where: { slab: { slabNo: e } } })], ['Moved to Trimming — Grade C', 1]);
  // Waiting for its 2nd send: a new record, but not "Ready" (first send only).
  await step('Edit: Trimming → Recalibration on its 2nd pass — the 2nd attempt waits', () => correct(e, 'C', 'RECALIBRATION', 'Pinholes'), { trimming: -1, recalibration: 1, ready: 1 });
  expect('2nd attempt waiting', (await trips(e)).map((t) => [t.attemptNumber, Boolean(t.sentDate)]), [[1, true], [2, false]]);
  // Complete editing (2 Dec 2026): a slab that has left can have its QC changed on purpose — what came after is undone.
  await step('Edit: a slab cut for samples from the rack — its QC changed on purpose, B → Stock: the cut undone, back in stock', () => correct(n('6'), 'B', 'STOCK'),
    { stock: 1, sampleCutting: -1 });

  // ── Trimming Dashboard: a slab trimmed twice (21 Nov 2026) ─────────────
  const trimKpis = async () => (await loadTrimmingBoard(parseTrimFilters({}))).kpis;
  /** What one step changed on the Trimming Dashboard (only the cards that moved). */
  const trimStep = async (what: string, run: () => Promise<unknown>, want: Partial<TrimBoardKpis>, overall: Record<string, number> = {}) => {
    const before = await trimKpis();
    await step(what, run, overall);
    const after = await trimKpis();
    const moved = Object.fromEntries(
      Object.entries(after).map(([k, v]) => [k, v - before[k as keyof TrimBoardKpis]]).filter(([, v]) => v !== 0),
    );
    expect(`Trimming Dashboard after "${what}"`, moved, want);
  };
  const tw = n('21');
  await trimStep('Trimming Dashboard: Grade C → Trimming — Ready', () => enter(tw, { grade: 'C', disposition: 'TRIMMING' }),
    { trimmed: 1, ready: 1 }, { produced: 1, trimming: 1, todayProduced: 1 });
  await trimStep('…3 cm → 2 cm, sent', () => trimForm(tw, { trimChoice: '30-20', sentDate: TODAY }),
    { sent: 1, pending: 1, ready: -1, out: 1 });
  // A slab from the line carries its print (7 Dec 2026): back, it is in
  // Received with QC Awaiting — not in Available, which waits for a reprint.
  await trimStep('…received — back, in Received (QC Awaiting); not Available: a slab from the line carries its print', () => trimForm(tw, { receivedDate: TODAY }),
    { received: 1, pending: -1, out: -1, returned: 1 });
  expect('…reads QC Awaiting', (await trimRow(tw))?.status, 'Received from Trimming (3 cm → 2 cm) — QC Awaiting');
  await trimStep('…QC Grade A → Stock — QC done: out of Received; the trimming stays counted', () => trimForm(tw, { grade: 'A' }),
    { returned: -1 }, { trimming: -1, stock: 1 });
  // Total Trimming counts the slab once (2 Dec 2026, change 5): a 2nd trimming does not add to it.
  await trimStep('Edit: Stock → Trimming again (Grade C) — a 2nd trimming; the 1st is kept', () => correct(tw, 'C', 'TRIMMING'),
    { ready: 1 }, { stock: -1, trimming: 1 });
  const twRow = await trimRow(tw);
  expect('the record is the 2nd trimming, cleared; the 1st kept with its dates and grade', [
    twRow?.attemptNumber,
    twRow?.status,
    twRow?.attempts.map((a) => [a.attemptNumber, Boolean(a.sentDate), Boolean(a.receivedDate), a.qcGrade]),
  ], [2, 'Ready for Trimming', [[1, true, true, 'A'], [2, false, false, null]]]);
  await trimStep('…2nd trimming sent — both sends counted', () => trimForm(tw, { trimChoice: '20-12', sentDate: TODAY }),
    { sent: 1, pending: 1, ready: -1, out: 1 });
  const found = await loadTrimmingBoard(parseTrimFilters({ slabNo: tw, batchNo: BATCH, baseMaterial: MATERIAL }));
  expect('Find a Slab: one row for the slab; Total Trimming lists the slab once, on its latest trimming', [
    found.rows.map((r) => r.slabNo),
    (await loadTrimmingBoard(parseTrimFilters({ slabNo: tw, view: 'trimmed' }))).rows.map((r) => [r.attemptNumber, r.status]),
  ], [[tw], [[2, 'Sent for Trimming (2 cm → 1.2 cm)']]]);
  expect('Find a Slab: a slab number that is not there finds nothing', (await loadTrimmingBoard(parseTrimFilters({ slabNo: `${tw}-none` }))).rows.length, 0);

  // ── Available after Trimming = Received − reprinted (the owner, 7 Dec 2026) ──
  // A slab without design printing, back from trimming: Reprinting Awaiting, in
  // Received and Available. Reprinted (its print recorded): still in Received,
  // QC Awaiting, out of Available. Its QC: out of Received.
  const trimList = async (view: string, slabNo: string) => (await loadTrimmingBoard(parseTrimFilters({ view, slabSearch: slabNo }))).rows.filter((r) => r.slabNo === slabNo);
  const np = n('23');
  await trimStep('Reprint after Trimming: a slab without design printing added — Ready', () =>
    addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: np, baseMaterial: MATERIAL, thicknessCm: '3' })), { trimmed: 1, ready: 1 });
  await trimStep('…3 cm → 2 cm, sent and received — in Received and in Available', () => trimForm(np, { trimChoice: '30-20', sentDate: TODAY, receivedDate: TODAY }),
    { sent: 1, received: 1, ready: -1, returned: 1, available: 1 });
  expect('…reads Reprinting Awaiting, in both lists', [
    (await trimRow(np))?.status,
    (await trimList('returned', np)).map((r) => r.status),
    (await trimList('available', np)).map((r) => r.status),
  ], [
    'Received from Trimming (3 cm → 2 cm) — Reprinting Awaiting',
    ['Received from Trimming (3 cm → 2 cm) — Reprinting Awaiting'],
    ['Received from Trimming (3 cm → 2 cm) — Reprinting Awaiting'],
  ]);
  await step('…Reprinted = Yes without the Production Date and File Name of its print — refused, nothing moves', async () => {
    const refused = await trimForm(np, { reprinted: 'YES' });
    expect('both asked for', [Boolean(refused.fieldErrors?.productionDate), Boolean(refused.fieldErrors?.fileName)], [true, true]);
  });
  await trimStep('…reprinted: its Production Date and File Name, Reprinted = Yes — still in Received, out of Available', () =>
    trimForm(np, { productionDate: TODAY, fileName: DESIGN, reprinted: 'YES' }), { available: -1 });
  expect('…reads QC Awaiting, in Received only', [
    (await trimRow(np))?.status,
    Boolean((await trimRow(np))?.reprintedAt),
    (await trimList('returned', np)).map((r) => r.status),
    (await trimList('available', np)).length,
  ], ['Received from Trimming (3 cm → 2 cm) — QC Awaiting', true, ['Received from Trimming (3 cm → 2 cm) — QC Awaiting'], 0]);
  await trimStep('…its QC: Grade A → Stock — out of Received; it becomes a Chromia slab', () => trimForm(np, { grade: 'A' }),
    { returned: -1 }, { produced: 1, stock: 1, todayProduced: 1 });
  const npSlab = await prisma.chromiaSlab.findUnique({ where: { slabNo: np }, select: { id: true, status: true } });
  expect('…in stock', npSlab?.status, 'IN_STOCK');
  if (npSlab) created.push({ id: npSlab.id, slabNo: np });
  // Sent to Trimming again later (7 Dec 2026): it keeps its first record — still
  // "without design printing" — and is in Trimming like any slab: the Dashboard,
  // the Downloads Trimming Slabs KPI and the Trimming page alike (the audit after
  // each step holds them together).
  await trimStep('…graded C → Trimming again on Slab Records — a 2nd trimming, Ready; in the Downloads Trimming Slabs KPI too', () => correct(np, 'C', 'TRIMMING'),
    { ready: 1 }, { stock: -1, trimming: 1 });
  expect('…its first record, still without design printing, now its 2nd trimming; in the Trimming place', [
    (await trimRow(np))?.source,
    (await trimRow(np))?.attemptNumber,
    (await trimRow(np))?.status,
    (await trimmingPlaceSlabIds()).includes(npSlab?.id ?? ''),
  ], ['WITHOUT_PRINTING', 2, 'Ready for Trimming', true]);
  await trimStep('…2 cm → 1.2 cm, sent and received — Received, QC Awaiting; not Available: it carries its print', () =>
    trimForm(np, { trimChoice: '20-12', sentDate: TODAY, receivedDate: TODAY }), { sent: 1, received: 1, ready: -1, returned: 1 });
  expect('…reads QC Awaiting', (await trimRow(np))?.status, 'Received from Trimming (2 cm → 1.2 cm) — QC Awaiting');
  await trimStep('…its QC corrected away on Slab Records (B → Stock) before the QC after trimming — in no Current card', () => correct(np, 'B', 'STOCK'),
    { returned: -1 }, { trimming: -1, stock: 1 });
  expect('…out of the Trimming place', (await trimmingPlaceSlabIds()).includes(npSlab?.id ?? ''), false);

  // Reprinted and graded in one save: the QC Report records the reprint.
  const nq = n('24');
  await trimStep('Reprint after Trimming: another without design printing, sent and received — Available', async () => {
    await addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: nq, baseMaterial: MATERIAL, thicknessCm: '2' }));
    return trimForm(nq, { trimChoice: '20-12', sentDate: TODAY, receivedDate: TODAY });
  }, { trimmed: 1, sent: 1, received: 1, returned: 1, available: 1 });
  await trimStep('…reprinted and graded in one save (QC Grade B → Sample Cutting) — out of Received and Available', () =>
    trimForm(nq, { productionDate: TODAY, fileName: DESIGN, grade: 'B', disposition: 'SAMPLE_CUTTING' }),
    { returned: -1, available: -1 }, { produced: 1, sampleCutting: 1, todayProduced: 1 });
  expect('…its reprint recorded with the QC', Boolean((await trimRow(nq))?.reprintedAt), true);
  const nqSlab = await prisma.chromiaSlab.findUnique({ where: { slabNo: nq }, select: { id: true } });
  if (nqSlab) created.push({ id: nqSlab.id, slabNo: nq });

  // The Received Date cleared (typed by mistake): out again, the reprint with it.
  const nr = n('25');
  await trimStep('Reprint after Trimming: a third, sent and received, then reprinted — Received, not Available', async () => {
    await addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: nr, baseMaterial: MATERIAL, thicknessCm: '3' }));
    await trimForm(nr, { trimChoice: '30-20', sentDate: TODAY, receivedDate: TODAY });
    return trimForm(nr, { productionDate: TODAY, fileName: DESIGN, reprinted: 'YES' });
  }, { trimmed: 1, sent: 1, received: 1, returned: 1 });
  await trimStep('…its Received Date cleared — out at trimming again, its reprint cleared too', () => trimForm(nr, { receivedDate: '' }),
    { received: -1, pending: 1, out: 1, returned: -1 });
  expect('…Sent for Trimming, no reprint', [(await trimRow(nr))?.status, (await trimRow(nr))?.reprintedAt], ['Sent for Trimming (3 cm → 2 cm)', null]);
  await trimStep('…received again — Reprinting Awaiting: Received and Available', () => trimForm(nr, { receivedDate: TODAY }),
    { received: 1, pending: -1, out: -1, returned: 1, available: 1 });
  await step('…deleted', async () => {
    const record = await prisma.chromiaTrimming.findUniqueOrThrow({ where: { slabNo: nr } });
    return deleteTrimmingAction({}, form({ id: record.id }));
  });

  // ── Search by Slab Number in a Current Status card's list (30 Nov 2026) ─
  const rs = n('31');
  await step('QC: Grade C → Recalibration — Ready (for Search by Slab Number)', () => enter(rs, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' }),
    { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('Search by Slab Number: inside the chosen card only, across its pages, the KPIs untouched', async () => {
    const recal = (params: Record<string, string>, pageSize = 100_000) => loadRecalibrationBoard(parseBoardFilters(params), { page: 1, pageSize });
    const ready = await recal({ view: 'ready' });
    // One row a page: found on page 1 whatever page it would be on unsearched.
    const hit = await recal({ view: 'ready', slabSearch: rs.toLowerCase() }, 1);
    expect('Recalibration · Ready: the slab, found by its number in any case', hit.rows.map((r) => r.slabNo), [rs]);
    expect('… out of the whole card, the KPIs as they were', [hit.inView, hit.kpis], [ready.total, ready.kpis]);
    expect('… a part of the number finds it too', (await recal({ view: 'ready', slabSearch: rs.slice(-5) })).rows.some((r) => r.slabNo === rs), true);
    expect('… never from another card: Sent for Recalibration', (await recal({ view: 'out', slabSearch: rs })).rows.length, 0);
    expect('… ignored on an Overall card', (await recal({ view: 'recalibrated', slabSearch: rs })).total, ready.kpis.recalibrated);
    expect('… Clear Search: the whole card again', (await recal({ view: 'ready', slabSearch: '' })).total, ready.kpis.ready);

    const trim = (params: Record<string, string>) => loadTrimmingBoard(parseTrimFilters(params));
    const out = await trim({ view: 'out' });
    const found = await trim({ view: 'out', slabSearch: tw });
    expect('Trimming · Sent for Trimming: the slab out on its 2nd trimming', found.rows.map((r) => r.slabNo), [tw]);
    expect('… out of the whole card, the KPIs as they were', [found.inView, found.kpis], [out.kpis.out, out.kpis]);
    expect('… never from another card: Ready for Trimming', (await trim({ view: 'ready', slabSearch: tw })).rows.length, 0);
    expect('… Clear Search: the whole card again', (await trim({ view: 'out', slabSearch: '' })).rows.length, out.kpis.out);
  });

  // ── SENT TO and Rejected Slabs (1 Dec 2026) ─────────────────────────────
  const sendOn = async (slabNo: string, sentTo: string, extra: Record<string, string> = {}) =>
    sendOnFromRecalibrationAction({}, form({ slabId: await slabId(slabNo), slabNo, sentTo, date: TODAY, ...extra }));
  const tripsOf = async (slabNo: string) =>
    (
      await prisma.chromiaRecalibrationCycle.findMany({
        where: { slab: { slabNo } },
        orderBy: { attemptNumber: 'asc' },
        select: { attemptNumber: true, status: true, sentTo: true, sentToDate: true, rejectionReason: true, restartedAt: true },
      })
    ).map((t) => [t.attemptNumber, t.status, t.sentTo, Boolean(t.sentToDate), t.rejectionReason, Boolean(t.restartedAt)]);
  const later = toPlantDateInput(new Date(Date.now() + 86_400_000));
  const condemned = { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' };
  const backOnce = async (slabNo: string) => {
    await enter(slabNo, condemned);
    return recalibrationForm(slabNo, { sentDate: TODAY, receivedDate: TODAY });
  };
  const backMoves = { produced: 1, recalibration: 1, recalibrated: 1, sent: 1, received: 1, returned: 1, available: 1, todayProduced: 1 };

  // Ready for Recalibration → Trimming (Without Printing), and back into Recalibration from Trimming.
  const readyTrim = n('41');
  await step('SENT TO: a slab graded C → Recalibration — Ready', () => enter(readyTrim, condemned), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('SENT TO from Ready: Reject is not a choice there, nor a date after today — refused, nothing moves', async () => {
    expect('Reject refused', /not a choice/.test(String((await sendOn(readyTrim, 'REJECTED', { rejectionReason: 'CRACK_SLAB' })).error)), true);
    expect('tomorrow refused', /later than today/.test(String((await sendOn(readyTrim, 'TRIMMING', { date: later })).error)), true);
  });
  await trimStep('SENT TO from Ready: Trimming (Without Printing) — Recalibration −1, Trimming +1', () => sendOn(readyTrim, 'TRIMMING'),
    { trimmed: 1, ready: 1 }, { recalibration: -1, trimming: 1, ready: -1 });
  expect('…reads Moved to Trimming; its waiting record kept, closed by SENT TO', [(await statusOf(readyTrim)).label, await tripsOf(readyTrim)],
    ['Moved to Trimming — Grade C', [[1, 'CANCELLED', 'TRIMMING', true, null, false]]]);
  await trimStep('…trimmed, back, QC after trimming Grade C → Recalibration: its waiting record is opened again — Ready', async () => {
    await trimForm(readyTrim, { trimChoice: '30-20', sentDate: TODAY, receivedDate: TODAY });
    return trimForm(readyTrim, { grade: 'C', recalibrationReason: 'Pinholes' });
  }, { sent: 1, received: 1, ready: -1 }, { trimming: -1, recalibration: 1, ready: 1 });
  expect('…the same 1st attempt, waiting again', [(await statusOf(readyTrim)).label, await tripsOf(readyTrim)],
    ['Ready for Recalibration', [[1, 'PENDING_DISPATCH', null, false, null, false]]]);

  // Ready for Recalibration → Dispatched As Base Material.
  const base = n('42');
  await step('SENT TO: another Ready slab', () => enter(base, condemned), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('SENT TO from Ready: Dispatched As Base Material — out of every count; Dispatched does not move', () => sendOn(base, 'BASE_MATERIAL'),
    { produced: -1, recalibration: -1, recalibrated: -1, ready: -1, todayProduced: -1 });
  const baseRow = await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: base }, select: { id: true, deletedAt: true } });
  expect('…its record kept, marked deleted, with the move on its trip and in the audit log', [
    Boolean(baseRow.deletedAt),
    await tripsOf(base),
    await prisma.chromiaAuditLog.count({ where: { entity: 'Slab', entityId: baseRow.id, action: 'DELETE', changes: { path: ['sentTo'], equals: 'BASE_MATERIAL' } } }),
  ], [true, [[1, 'CANCELLED', 'BASE_MATERIAL', true, null, false]], 1]);
  expect('…its number stays taken on Slab Entry, in no section', [(await checkSlabNoAction(base)).taken, (await checkSlabNoAction(base)).section], [true, null]);
  // Not a record any page shows, so clean-up removes it here for good.
  await prisma.chromiaSlab.delete({ where: { id: baseRow.id } });
  created.splice(created.findIndex((s) => s.slabNo === base), 1);

  // Received from Recalibration → Trimming (Without Printing).
  const backTrim = n('43');
  await step('SENT TO: a slab back from its 1st recalibration', () => backOnce(backTrim), backMoves);
  await trimStep('SENT TO from Received: Trimming (Without Printing) — off Received and Available, into Trimming', () => sendOn(backTrim, 'TRIMMING'),
    { trimmed: 1, ready: 1 }, { recalibration: -1, trimming: 1, returned: -1, available: -1 });
  expect('…its trip stays received, closed by SENT TO; it reads Moved to Trimming', [(await statusOf(backTrim)).label, await tripsOf(backTrim)],
    ['Moved to Trimming — Grade C', [[1, 'RECEIVED', 'TRIMMING', true, null, false]]]);

  // Received from Recalibration → Reject, then reprinted from Slab Entry.
  const rejected = n('44');
  await step('SENT TO: another slab back from its 1st recalibration', () => backOnce(rejected), backMoves);
  await step('SENT TO from Received: Reject needs its reason; base material is not a choice there — refused', async () => {
    expect('no reason refused', /reason for rejection/i.test(String((await sendOn(rejected, 'REJECTED')).error)), true);
    expect('base material refused', /not a choice/.test(String((await sendOn(rejected, 'BASE_MATERIAL')).error)), true);
  });
  await step('SENT TO from Received: Reject — Crack Slab: Recalibration −1, Rejected Slabs +1', () => sendOn(rejected, 'REJECTED', { rejectionReason: 'CRACK_SLAB' }),
    { recalibration: -1, returned: -1, available: -1, rejected: 1, rejectedPlace: 1 });
  expect('…a Rejected Slab: Graded C, outcome Rejected, the reason on its trip', [
    (await statusOf(rejected)).label,
    await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: rejected }, select: { status: true, currentGrade: true, currentDisposition: true } }),
    await tripsOf(rejected),
  ], ['Rejected Slab', { status: 'GRADED', currentGrade: 'C', currentDisposition: 'REJECTED' }, [[1, 'RECEIVED', 'REJECTED', true, 'CRACK_SLAB', false]]]);
  expect('…listed under Rejected Slabs, found by its number, with its reason', (await loadRecalibrationBoard(parseBoardFilters({ view: 'rejected', slabSearch: rejected }), { page: 1, pageSize: 10 })).rows.map((r) => [r.slabNo, r.rejectionReason]),
    [[rejected, 'CRACK_SLAB']]);
  expect('…Slab Entry names it: REJECTED SLABS (and its -A re-entry)', [(await checkSlabNoAction(rejected)).section, (await checkSlabNoAction(`${rejected}-A`)).section], ['REJECTED', 'REJECTED']);
  const rejectedEntry = async (patch: Record<string, string>) =>
    saveSlabEntryAction({}, form({
      qcMode: 'correct', slabId: await slabId(rejected), entryDate: TODAY, receivedDate: TODAY, inTime: '09:30', batchNo: BATCH, slabNo: rejected,
      baseMaterial: MATERIAL, fileName: DESIGN, thicknessCm: '1.8', slabRemarks: '', initialGrade: '', initialDisposition: '', initialReason: '', ...patch,
    }));
  await step('Rejected: its details corrected on Slab Entry with no QC Report — still a Rejected Slab', () => rejectedEntry({}));
  expect('…still rejected, its thickness corrected', [(await statusOf(rejected)).label, Number((await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: rejected } })).currentThicknessMm)], ['Rejected Slab', 18]);
  await step('Rejected: reprinted from Slab Entry — a new QC Report, Grade A → Stock: out of Rejected, into Stock', () => rejectedEntry({ grade: 'A', disposition: 'STOCK' }),
    { rejected: -1, rejectedPlace: -1, stock: 1 });
  expect('…a new pass; the rejection kept on its trip, now reprinted', [
    await prisma.chromiaProcessCycle.count({ where: { slab: { slabNo: rejected } } }),
    (await statusOf(rejected)).status,
    await tripsOf(rejected),
  ], [2, 'IN_STOCK', [[1, 'RESTARTED', 'REJECTED', true, 'CRACK_SLAB', true]]]);

  // ── Duplicate Slab Detection on Slab Entry (21 Nov 2026) ──────────────
  await step('Slab Entry: a slab number already in a section is named, from the database', async () => {
    const section = async (slabNo: string) => (await checkSlabNoAction(slabNo)).section;
    expect('waiting for its 2nd recalibration → RECALIBRATION', await section(e), 'RECALIBRATION');
    expect('the same physical slab (…-A) → RECALIBRATION', await section(`${e}-A`), 'RECALIBRATION');
    expect('out on its 2nd trimming → TRIMMING', await section(tw), 'TRIMMING');
    expect('in stock → no section, but taken', [await section(n('8')), (await checkSlabNoAction(n('8'))).taken], [null, true]);
    expect('a new number → nothing', await checkSlabNoAction(`${n('8')}0`), { taken: false, section: null });
  });
  await step('Slab Entry: a Trimming Without Design Printing number is named, and refused', async () => {
    await addTrimmingWithoutPrintingAction({}, form({ batchNo: BATCH, slabNo: n('22'), baseMaterial: MATERIAL, thicknessCm: '3' }));
    expect('TRIMMING, taken', await checkSlabNoAction(n('22')), { taken: true, section: 'TRIMMING' });
    const refused = await saveSlabEntryAction({}, form({ entryDate: TODAY, batchNo: BATCH, slabNo: n('22'), baseMaterial: MATERIAL, fileName: DESIGN, thicknessCm: '2', inTime: '09:30' }));
    expect('the save is refused under Slab No.', refused.fieldErrors?.slabNo, ['This slab is already present in the TRIMMING SECTION.']);
    expect('no slab was made', await prisma.chromiaSlab.count({ where: { slabNo: n('22') } }), 0);
    const record = await prisma.chromiaTrimming.findUniqueOrThrow({ where: { slabNo: n('22') } });
    return deleteTrimmingAction({}, form({ id: record.id }));
  });

  // ── Edits never duplicate ─────────────────────────────────────────────
  await step('Slab Records Edit: thickness corrected — the same record', async () =>
    saveSlabEntryAction({}, form({ qcMode: 'none', slabId: await slabId(n('2')), entryDate: TODAY, receivedDate: TODAY, inTime: '09:30', batchNo: BATCH, slabNo: n('2'), baseMaterial: MATERIAL, fileName: DESIGN, thicknessCm: '1.8', slabRemarks: 'corrected' })));
  expect('one record named so', await prisma.chromiaSlab.count({ where: { slabNo: n('2') } }), 1);

  // ── One physical slab: 14567 and 14567-A ──────────────────────────────
  await step('A re-entered slab (…3-A) is the same physical slab, where its latest record is', () => enter(`${n('3')}-A`), { sampleCutting: -1, inProcessing: 1 });

  // ── Who may delete (19 Nov 2026) ────────────────────────────────────────────────
  // The standalone runs as one local login; these steps run the real actions
  // as the main ERP's logins (src/lib/rbac.ts, CHROMIA_LOCAL_*).
  const runAs = (login: Record<string, string>) => {
    for (const k of ['CHROMIA_LOCAL_ROLE', 'CHROMIA_LOCAL_BRANCH', 'CHROMIA_LOCAL_ALT_ROLE', 'CHROMIA_LOCAL_ALT_BRANCH']) delete process.env[k];
    Object.assign(process.env, login);
  };
  const OPERATOR = { CHROMIA_LOCAL_ROLE: 'CHROMIA' };
  const GIBIN_IN_CHROMIA = { CHROMIA_LOCAL_ROLE: 'CHROMIA', CHROMIA_LOCAL_ALT_ROLE: 'CHROMIA' };
  runAs(OPERATOR);
  await step('Chromia Operator: Delete is refused on the server, nothing moves', async () => {
    const refused = await deleteSlabRecordAction({}, form({ slabId: await slabId(n('4')), slabNo: n('4') }));
    expect('refused, and says why', /Chromia Operator login cannot delete a slab record/.test(String(refused.error)), true);
    expect('the slab is still there', await prisma.chromiaSlab.count({ where: { slabNo: n('4'), deletedAt: null } }), 1);
  });
  await step('Chromia Operator: deleting a Trimming record is refused the same way', async () => {
    const refused = await deleteTrimmingAction({}, form({ id: 'any-trimming-record' }));
    expect('refused before anything is looked up', /Chromia Operator login cannot delete a Trimming record/.test(String(refused.error)), true);
  });
  await step('Chromia Operator: Edit still saves', async () => {
    const saved = await stockyardEdit(n('4'), { slabRemarks: 'Edited by the operator' });
    expect('saved', Boolean(saved.savedAt), true);
  });
  runAs(GIBIN_IN_CHROMIA);

  // ── Delete from any table (change 5, 7 Nov 2026) ─────────────────────
  await step('Delete (as the Fab & Chromia Head, Chromia job): a stocked slab — gone from Current Stock and every count', async () =>
    deleteSlabRecordAction({}, form({ slabId: await slabId(n('4')), slabNo: n('4') })), { produced: -1, approved: -1, todayProduced: -1 });
  expect('its record and its stock entry are gone', [await prisma.chromiaSlab.count({ where: { slabNo: n('4') } }), await prisma.chromiaStockEntry.count({ where: { slab: { slabNo: n('4') } } })], [0, 0]);
  expect('and from Sent From Stock', n('4') in (await sentFromStock()), false);
  // That delete ran as the Fab & Chromia Head in his Chromia job; the rest as the local admin.
  runAs({});
  await step('Delete: a re-entered slab (…3-A) — its earlier entry …3 goes too, so nothing reappears', async () =>
    deleteSlabRecordAction({}, form({ slabId: await slabId(`${n('3')}-A`), slabNo: `${n('3')}-A` })), { produced: -1, inProcessing: -1, todayProduced: -1 });
  expect('both entries gone', await prisma.chromiaSlab.count({ where: { slabNo: { in: [n('3'), `${n('3')}-A`] } } }), 0);
  await step('Delete: a slab in Trimming — its Trimming record goes with it', async () =>
    deleteSlabRecordAction({}, form({ slabId: await slabId(n('8')), slabNo: n('8') })), { produced: -1, stock: -1, todayProduced: -1 });
  expect('no Trimming record left for it', await prisma.chromiaTrimming.count({ where: { slab: { slabNo: n('8') } } }), 0);
  for (const gone of [n('4'), n('3'), `${n('3')}-A`, n('8')]) {
    const at = created.findIndex((s) => s.slabNo === gone);
    if (at >= 0) created.splice(at, 1);
  }

  // ── Orders: who may do what (19 Nov 2026) ─────────────────────────────
  // Orders read and write only chromia_order: no slab count moves (step()).
  const orderNamed = (designName: string) => prisma.chromiaOrder.findFirst({ where: { designName } });
  const designA = `WF${RUN} Design A`;
  const designB = `WF${RUN} Design B`;
  runAs({});
  await step('Orders (admin): a new order still needs its customer name', async () => {
    const refused = await saveOrderAction({}, form({ designName: designA, quantity: '5' }));
    expect('asks for the customer', Boolean(refused.fieldErrors?.customerName), true);
  });
  await step('Orders (admin): saved with its customer and Order Initiated By', async () => {
    const saved = await saveOrderAction({}, form({ customerName: `WF${RUN} Customer`, requestedBy: 'Sales desk', designName: designA, quantity: '5' }));
    expect('saved', Boolean(saved.savedAt), true);
  });
  await step('Orders (admin): a second order, Printing Completed? No', async () => {
    const saved = await saveOrderAction({}, form({ customerName: `WF${RUN} Customer B`, designName: designB, quantity: '11', requestedDeliveryDate: TODAY, printingCompleted: 'NO' }));
    expect('saved', Boolean(saved.savedAt), true);
  });
  // ── Orders: the Chromia Operator manages Delivery Status only (30 Nov 2026) ─
  runAs(OPERATOR);
  await step('Orders (Chromia Operator): a new order is refused on the server, nothing saved', async () => {
    const designN = `WF${RUN} Design N`;
    const refused = await saveOrderAction({}, form({ designName: designN, quantity: '1', printingCompleted: 'YES' }));
    expect('refused, and says why', /Chromia Operator login cannot enter a new order/.test(String(refused.error)), true);
    expect('no order made', await prisma.chromiaOrder.count({ where: { designName: designN } }), 0);
  });
  await step('Orders (Chromia Operator): Edit saves the Delivery Status only — every other field in the request is ignored', async () => {
    const before = await orderNamed(designA);
    const saved = await saveOrderAction({}, form({
      id: before!.id, customerName: 'Forged Customer', requestedBy: 'Forged', designName: `${designA} forged`, quantity: '99',
      thickness: '30', finishing: 'Honed', requestedDeliveryDate: TODAY,
      printingCompleted: 'YES', actualDeliveryDate: TODAY, personInCharge: 'Line in-charge', remarks: 'Delivered by the operator',
    }));
    expect('saved', Boolean(saved.savedAt), true);
    const after = await orderNamed(designA);
    expect('the order details and customer kept', [after?.customerName, after?.requestedBy, after?.designName, after?.quantity, after?.thicknessMm, after?.finishingType, after?.requestedDeliveryDate],
      [before?.customerName, before?.requestedBy, before?.designName, before?.quantity, before?.thicknessMm, before?.finishingType, before?.requestedDeliveryDate]);
    expect('the Delivery Status saved — the order is now completed', [after?.printingCompleted, Boolean(after?.actualDeliveryDate), after?.personInCharge, after?.remarks],
      [true, true, 'Line in-charge', 'Delivered by the operator']);
  });
  await step('Orders (Chromia Operator): Printing Completed? No → Yes through Edit; ORDERS lists every order and finds it by Design Name', async () => {
    const order = await orderNamed(designB);
    const edited = await saveOrderAction({}, form({ id: order!.id, printingCompleted: 'YES' }));
    const after = await orderNamed(designB);
    expect('updated to Yes; its customer and quantity kept', [Boolean(edited.savedAt), after?.printingCompleted, after?.customerName, after?.quantity], [true, true, `WF${RUN} Customer B`, 11]);
    expect('ORDERS: every order ever entered, not the latest ten', (await listOrders()).length, await prisma.chromiaOrder.count());
    expect('ORDERS shows it at once', (await listOrders()).find((r) => r.designName === designB)?.printingCompleted, true);
    expect('Search by Design Name: a part of the name, any case', (await listOrders({ design: `${designB}`.toLowerCase().slice(2) })).map((r) => r.designName), [designB]);
  });
  await step('Orders (Chromia Operator): Delete is refused on the server', async () => {
    const order = await orderNamed(designA);
    const refused = await deleteOrderAction({}, form({ id: order!.id }));
    expect('refused, and says why', /Chromia Operator login cannot delete an order/.test(String(refused.error)), true);
    expect('still there', await prisma.chromiaOrder.count({ where: { id: order!.id } }), 1);
  });
  runAs(GIBIN_IN_CHROMIA);
  await step('Orders (Fab & Chromia Head): changes every field, the customer included', async () => {
    const order = await orderNamed(designB);
    const saved = await saveOrderAction({}, form({ id: order!.id, customerName: `WF${RUN} Late Customer`, requestedBy: 'Head office', designName: designB, quantity: '12', printingCompleted: 'YES' }));
    expect('saved', Boolean(saved.savedAt), true);
    const after = await orderNamed(designB);
    expect('customer, initiator and quantity now set', [after?.customerName, after?.requestedBy, after?.quantity], [`WF${RUN} Late Customer`, 'Head office', 12]);
  });
  await step('Orders (Fab & Chromia Head): deletes both orders, for good', async () => {
    for (const design of [designA, designB]) {
      const order = await orderNamed(design);
      const done = await deleteOrderAction({}, form({ id: order!.id }));
      expect(`${design} deleted`, Boolean(done.deletedAt), true);
    }
    expect('no workflow order left', await prisma.chromiaOrder.count({ where: { designName: { startsWith: `WF${RUN}` } } }), 0);
    expect('each delete is in the audit log', await prisma.chromiaAuditLog.count({ where: { entity: 'Order', action: 'DELETE', changes: { path: ['designName'], string_starts_with: `WF${RUN}` } } }), 2);
  });
  runAs({});

  // ── Orders: Total Printing Completed and Total Not Printing, in slabs (2 Dec 2026) ──
  // Every combination of Delivery Status and Printing Completed?, then the moves between the two.
  const pk = async () => {
    const c = await countOrders();
    return { completed: c.completed, pending: c.pending, printed: c.printed, notPrinted: c.notPrinted, printedOrders: c.printedOrders, notPrintedOrders: c.notPrintedOrders };
  };
  type Pk = Awaited<ReturnType<typeof pk>>;
  const printingStep = async (what: string, run: () => Promise<unknown>, want: Partial<Pk>) => {
    const before = await pk();
    await step(what, async () => {
      const result = (await run()) as { error?: string; fieldErrors?: unknown } | undefined;
      if (result && (result.error || result.fieldErrors)) return result;
      return undefined;
    });
    const after = await pk();
    const moved = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v - before[k as keyof Pk]]).filter(([, v]) => v !== 0));
    expect(`Orders KPIs after "${what}"`, moved, want);
  };
  const combos = [
    ['C1', TODAY, 'YES', '1'],
    ['C2', TODAY, 'NO', '2'],
    ['C3', TODAY, '', '3'],
    ['C4', '', 'YES', '4'],
    ['C5', '', 'NO', '5'],
    ['C6', '', '', '6'],
  ] as const;
  const pDesign = (k: string) => `WF${RUN} Print ${k}`;
  const adminOrder = (k: string, delivered: string, printing: string, quantity: string, id?: string) =>
    saveOrderAction({}, form({ ...(id ? { id } : {}), customerName: `WF${RUN} Print Customer`, designName: pDesign(k), quantity, actualDeliveryDate: delivered, printingCompleted: printing }));
  runAs({});
  await printingStep('Orders Printing KPIs: six orders, every combination — Completed Yes/No/—, Pending Yes/No/— (1…6 slabs)', async () => {
    for (const [k, delivered, printing, quantity] of combos) await adminOrder(k, delivered, printing, quantity);
  }, { completed: 3, pending: 3, printed: 1 + 2 + 3 + 4, notPrinted: 5 + 6, printedOrders: 4, notPrintedOrders: 2 });
  const designsIn = async (view: 'printed' | 'notPrinted') =>
    (await listOrdersInView(view)).map((o) => o.designName).filter((d) => d?.startsWith(`WF${RUN} Print`)).sort();
  expect('…the drill-downs hold exactly those orders', [await designsIn('printed'), await designsIn('notPrinted')],
    [['C1', 'C2', 'C3', 'C4'].map(pDesign), ['C5', 'C6'].map(pDesign)]);
  runAs(OPERATOR);
  await printingStep('Orders (Chromia Operator): a pending order, Printing No → Yes — 5 slabs move to Printing Completed', async () =>
    saveOrderAction({}, form({ id: (await orderNamed(pDesign('C5')))!.id, printingCompleted: 'YES' })), { printed: 5, notPrinted: -5, printedOrders: 1, notPrintedOrders: -1 });
  await printingStep('Orders (Chromia Operator): a pending order, printing not chosen, gets its Actual Delivery Date — Completed, so Printing Completed', async () =>
    saveOrderAction({}, form({ id: (await orderNamed(pDesign('C6')))!.id, actualDeliveryDate: TODAY })),
    { completed: 1, pending: -1, printed: 6, notPrinted: -6, printedOrders: 1, notPrintedOrders: -1 });
  runAs({});
  await printingStep('Orders (admin): a pending order, Printing Yes → No — back to Not Printing', async () =>
    adminOrder('C4', '', 'NO', '4', (await orderNamed(pDesign('C4')))!.id), { printed: -4, notPrinted: 4, printedOrders: -1, notPrintedOrders: 1 });
  await printingStep('Orders (admin): a completed order marked Yes, its delivery date cleared — Pending, still Printing Completed', async () =>
    adminOrder('C1', '', 'YES', '1', (await orderNamed(pDesign('C1')))!.id), { completed: -1, pending: 1 });
  await printingStep('Orders (admin): a completed order marked No, its delivery date cleared — Pending and Not Printing', async () =>
    adminOrder('C2', '', 'NO', '2', (await orderNamed(pDesign('C2')))!.id), { completed: -1, pending: 1, printed: -2, notPrinted: 2, printedOrders: -1, notPrintedOrders: 1 });
  await printingStep('Orders (admin): a quantity corrected 3 → 30 on a completed order — Printing Completed +27 slabs', async () =>
    adminOrder('C3', TODAY, '', '30', (await orderNamed(pDesign('C3')))!.id), { printed: 27 });
  await printingStep('Orders (admin): the six orders deleted — every KPI back where it was', async () => {
    for (const [k] of combos) await deleteOrderAction({}, form({ id: (await orderNamed(pDesign(k)))!.id }));
  }, { completed: -2, pending: -4, printed: -(1 + 30 + 5 + 6), notPrinted: -(2 + 4), printedOrders: -4, notPrintedOrders: -2 });

  // ── Orders: Printing Status No by default, green / red (2 Dec 2026, change 4) ──
  const dDesign = `WF${RUN} Default Print`;
  const shownRow = async () => (await listOrders({ design: dDesign }))[0];
  runAs({});
  await printingStep('Orders (admin): a new order with no Printing Completed? chosen — saved as No, Printing NOT Completed', () =>
    saveOrderAction({}, form({ customerName: `WF${RUN} Default Customer`, designName: dDesign, quantity: '7' })), { pending: 1, notPrinted: 7, notPrintedOrders: 1 });
  expect('…stored No; the row reads Printing NOT Completed', [(await orderNamed(dDesign))?.printingCompleted, printingStatusLabel(printingShownOf((await shownRow())!))],
    [false, 'Printing NOT Completed']);
  runAs(OPERATOR);
  await printingStep('Orders (Chromia Operator): Edit, Printing Completed? No → Yes, Update — the row reads Printing Completed at once', async () =>
    saveOrderAction({}, form({ id: (await orderNamed(dDesign))!.id, printingCompleted: 'YES' })), { printed: 7, notPrinted: -7, printedOrders: 1, notPrintedOrders: -1 });
  expect('…stored Yes; the row reads Printing Completed', [(await orderNamed(dDesign))?.printingCompleted, printingStatusLabel(printingShownOf((await shownRow())!))],
    [true, 'Printing Completed']);
  await printingStep('Orders (Chromia Operator): and back, Yes → No — Printing NOT Completed again', async () =>
    saveOrderAction({}, form({ id: (await orderNamed(dDesign))!.id, printingCompleted: 'NO' })), { printed: -7, notPrinted: 7, printedOrders: -1, notPrintedOrders: 1 });
  runAs({});
  await printingStep('Orders (admin): that order deleted', async () =>
    deleteOrderAction({}, form({ id: (await orderNamed(dDesign))!.id })), { pending: -1, notPrinted: -7, notPrintedOrders: -1 });

  // ── Orders: Customer → PI/Reference Number → designs (7 Dec 2026, change 2) ──
  // Total Completed / Pending Orders count each Customer + PI once — Completed only
  // when every design of it is delivered; an order with no PI on its own. S.No. is
  // per PI, given in the save, never reused.
  const uk = async () => {
    const c = await countOrders();
    return { completed: c.completed, pending: c.pending, completedOrders: c.completedOrders, pendingOrders: c.pendingOrders };
  };
  type Uk = Awaited<ReturnType<typeof uk>>;
  const piStep = async (what: string, run: () => Promise<unknown>, want: Partial<Uk>) => {
    const before = await uk();
    await step(what, async () => {
      const result = (await run()) as { error?: string; fieldErrors?: unknown } | undefined;
      return result && (result.error || result.fieldErrors) ? result : undefined;
    });
    const after = await uk();
    const moved = Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v - before[k as keyof Uk]]).filter(([, v]) => v !== 0));
    expect(`Orders KPIs after "${what}"`, moved, want);
  };
  const custA = `WF${RUN} PI Customer A`;
  const custB = `WF${RUN} PI Customer B`;
  const piA = `WF${RUN}-PI-A`;
  const piB = `WF${RUN}-PI-B`;
  const piC = `WF${RUN}-PI-C`;
  const piDesign = (k: string) => `WF${RUN} PI Design ${k}`;
  const piOrder = (k: string, customerName: string, piNumber: string) =>
    saveOrderAction({}, form({ customerName, piNumber, designName: piDesign(k), quantity: '2' }));
  const piRow = (k: string) => prisma.chromiaOrder.findFirst({ where: { designName: piDesign(k) }, include: { pi: true } });
  const placeOf = async (k: string) => {
    const o = await piRow(k);
    return o ? [o.customerName, o.pi?.number ?? null, o.piSerial] : null;
  };
  // An Edit sends the whole form back: every field as it is, then the change.
  const piEdit = async (k: string, patch: Record<string, string>) => {
    const o = (await piRow(k))!;
    return saveOrderAction({}, form({
      id: o.id, customerName: o.customerName, piNumber: o.pi?.number ?? '', designName: o.designName ?? '', quantity: String(o.quantity ?? ''),
      actualDeliveryDate: o.actualDeliveryDate ? toPlantDateInput(o.actualDeliveryDate) : '', ...patch,
    }));
  };
  const piStart = await uk();
  runAs({});
  await piStep('Orders PI (admin): Customer A, a new PI/Reference Number, Design 1 — S.No. 1; one pending PI', async () => {
    const saved = await piOrder('1', custA, piA);
    expect('…the save names its PI and S.No.', [saved.savedPi, saved.savedSerial], [piA, 1]);
    return saved;
  }, { pending: 1, pendingOrders: 1 });
  await piStep('…Designs 2 and 3 under it, the PI typed in another case and spacing — S.No. 2 and 3, still one PI', async () => {
    const two = await piOrder('2', custA, `  ${piA.toLowerCase()} `);
    return two.error || two.fieldErrors ? two : piOrder('3', custA, piA);
  }, { pendingOrders: 2 });
  expect('…Customer A → PI-A → S.No. 1, 2, 3', [await placeOf('1'), await placeOf('2'), await placeOf('3')], [[custA, piA, 1], [custA, piA, 2], [custA, piA, 3]]);
  expect('…one PI saved for it, offered from now on', await prisma.chromiaOrderPi.count({ where: { customerKey: custA.toLowerCase() } }), 1);
  await piStep('…PI-B for the same customer — numbered on its own: S.No. 1', () => piOrder('4', custA, piB), { pending: 1, pendingOrders: 1 });
  await piStep('…Customer B with the same PI number — a PI of its own, S.No. 1', () => piOrder('5', custB, piA), { pending: 1, pendingOrders: 1 });
  expect('…S.No. 1 each; Customer B\'s PI-A is not Customer A\'s', [await placeOf('4'), await placeOf('5'), (await piRow('5'))?.piId === (await piRow('1'))?.piId],
    [[custA, piB, 1], [custB, piA, 1], false]);
  await piStep('…Designs 1 and 2 of PI-A delivered — the PI stays pending: Design 3 is not', async () => {
    const one = await piEdit('1', { actualDeliveryDate: TODAY });
    return one.error || one.fieldErrors ? one : piEdit('2', { actualDeliveryDate: TODAY });
  }, {});
  const piDesignsIn = async (view: 'pending' | 'completed') =>
    (await listOrdersInView(view)).map((o) => o.designName).filter((d) => d?.startsWith(`WF${RUN} PI Design`)).sort();
  expect('…Total Pending Orders lists every design of a pending PI, the delivered ones too', await piDesignsIn('pending'), ['1', '2', '3', '4', '5'].map(piDesign));
  runAs(OPERATOR);
  await piStep('Orders PI (Chromia Operator): Design 3 delivered — every design of PI-A delivered, the PI completed', async () =>
    saveOrderAction({}, form({ id: (await piRow('3'))!.id, actualDeliveryDate: TODAY, piNumber: 'FORGED', customerName: 'Forged' })),
  { completed: 1, pending: -1, completedOrders: 3, pendingOrders: -3 });
  expect('…the operator\'s request moved nothing: customer, PI and S.No. kept', await placeOf('3'), [custA, piA, 3]);
  expect('…Total Completed Orders lists PI-A\'s three designs', await piDesignsIn('completed'), ['1', '2', '3'].map(piDesign));
  runAs({});
  await piStep('Orders PI (admin): an order entered without a PI, as every order before 7 Dec — counted on its own', () =>
    saveOrderAction({}, form({ customerName: custA, designName: piDesign('6'), quantity: '1' })), { pending: 1, pendingOrders: 1 });
  expect('…no PI, no S.No.', await placeOf('6'), [custA, null, null]);
  await piStep('…edited to add PI-B — it joins PI-B as S.No. 2: one unit fewer', () => piEdit('6', { piNumber: piB }), { pending: -1 });
  expect('…in PI-B, S.No. 2', await placeOf('6'), [custA, piB, 2]);
  await piStep('…Design 4 moved to Customer B — a PI-B of Customer B, S.No. 1; Customer A\'s PI-B keeps Design 6', () => piEdit('4', { customerName: custB }), { pending: 1 });
  expect('…moved, and the other kept', [await placeOf('4'), await placeOf('6')], [[custB, piB, 1], [custA, piB, 2]]);
  const together = ['C1', 'C2', 'C3', 'C4', 'C5'];
  await piStep('…five orders saved at the same moment under one new PI — S.No. 1 to 5, none repeated', async () => {
    const all = await Promise.all(together.map((k) => piOrder(k, custA, piC)));
    return all.find((r) => r.error || r.fieldErrors);
  }, { pending: 1, pendingOrders: 5 });
  expect('…S.No. 1 to 5', (await prisma.chromiaOrder.findMany({ where: { designName: { in: together.map(piDesign) } }, select: { piSerial: true } })).map((o) => o.piSerial).sort(), [1, 2, 3, 4, 5]);
  await piStep('…S.No. 3 deleted — its number is not given again: the next order is S.No. 6', async () => {
    const third = await prisma.chromiaOrder.findFirst({ where: { designName: { in: together.map(piDesign) }, piSerial: 3 } });
    const gone = await deleteOrderAction({}, form({ id: third!.id }));
    return gone.error ? gone : piOrder('C6', custA, piC);
  }, {});
  expect('…S.No. 6', await placeOf('C6'), [custA, piC, 6]);
  await piStep('…the PI cleared on an order — it leaves PI-C and counts on its own', () => piEdit('C6', { piNumber: '' }), { pending: 1 });
  expect('…no PI, no S.No.', await placeOf('C6'), [custA, null, null]);
  expect('…each save and its PI in the audit log', await prisma.chromiaAuditLog.count({ where: { entity: 'Order', action: 'CREATE', changes: { path: ['piNumber'], equals: piA } } }), 3);
  await step('Orders PI (admin): every one of these orders deleted, and their PIs', async () => {
    for (const o of await prisma.chromiaOrder.findMany({ where: { designName: { startsWith: `WF${RUN} PI Design` } }, select: { id: true } })) {
      const gone = await deleteOrderAction({}, form({ id: o.id }));
      if (gone.error) return gone;
    }
    await prisma.chromiaOrderPi.deleteMany({ where: { customerKey: { startsWith: `wf${RUN} pi customer` } } });
    return undefined;
  });
  expect('…the Completed / Pending KPIs back where they were', await uk(), piStart);
  expect('…no workflow order or PI left', [
    await prisma.chromiaOrder.count({ where: { designName: { startsWith: `WF${RUN} PI` } } }),
    await prisma.chromiaOrderPi.count({ where: { customerKey: { startsWith: `wf${RUN}` } } }),
  ], [0, 0]);

  // ── Arrange Orders: the existing orders put in their PI places (7 Dec 2026, change 3) ──
  // Orders entered before PIs, given their Customer → PI → S.No. many at once,
  // in one save: nothing created, nothing lost, the KPIs counted again.
  const arrCustA = `WF${RUN} Arr Customer A`;
  const arrCustB = `WF${RUN} Arr Customer B`;
  const arrPiA = `WF${RUN}-ARR-A`;
  const arrPiB = `WF${RUN}-ARR-B`;
  const arrDesign = (k: string) => `WF${RUN} Arr Design ${k}`;
  const arrRow = (k: string) => prisma.chromiaOrder.findFirst({ where: { designName: arrDesign(k) }, include: { pi: true } });
  const arrPlace = async (k: string) => {
    const o = await arrRow(k);
    return o ? [o.customerName, o.pi?.number ?? null, o.piSerial] : null;
  };
  const arrCount = () => prisma.chromiaOrder.count({ where: { designName: { startsWith: `WF${RUN} Arr Design` } } });
  /** What Save sends: each changed order's new place, with the version it was read at. */
  const arrange = async (places: { k: string; customerName?: string; piNumber?: string; piSerial?: string; version?: string }[]) => {
    const changes = [];
    for (const p of places) {
      const o = (await arrRow(p.k))!;
      changes.push({
        id: o.id, version: p.version ?? o.updatedAt.toISOString(),
        customerName: p.customerName ?? o.customerName, piNumber: p.piNumber ?? o.pi?.number ?? '', piSerial: p.piSerial ?? (o.piSerial ? String(o.piSerial) : ''),
      });
    }
    return arrangeOrdersAction({}, form({ changes: JSON.stringify(changes) }));
  };
  const arrStart = await uk();
  runAs({});
  await piStep('Arrange Orders: five orders entered before PIs, one with its customer typed loosely — five on their own', async () => {
    for (const k of ['1', '2', '3', '4', '5']) {
      const saved = await saveOrderAction({}, form({ customerName: k === '2' ? ` ${arrCustA.toLowerCase()}  ` : arrCustA, designName: arrDesign(k), quantity: '3' }));
      if (saved.error || saved.fieldErrors) return saved;
    }
    return undefined;
  }, { pending: 5, pendingOrders: 5 });
  await piStep('Arrange Orders (admin): Designs 1, 2, 3 given PI-A, S.No. 1, 2, 3, Design 2\'s customer corrected — one PI, three designs', async () => {
    const done = await arrange([
      { k: '1', piNumber: arrPiA, piSerial: '1' },
      { k: '2', customerName: arrCustA, piNumber: arrPiA, piSerial: '2' },
      { k: '3', piNumber: arrPiA, piSerial: '3' },
    ]);
    expect('…three arranged, in one PI', [done.saved, done.pis], [3, 1]);
    return done;
  }, { pending: -2 });
  expect('…Customer A → PI-A → S.No. 1, 2, 3', [await arrPlace('1'), await arrPlace('2'), await arrPlace('3')], [[arrCustA, arrPiA, 1], [arrCustA, arrPiA, 2], [arrCustA, arrPiA, 3]]);
  expect('…PI-A counts on from S.No. 3; every other value of the orders kept; no order made', [
    (await prisma.chromiaOrderPi.findFirst({ where: { number: arrPiA } }))?.lastSerial,
    (await arrRow('2'))?.quantity, await arrCount(),
  ], [3, 3, 5]);
  await piStep('Arrange Orders: Designs 1 and 3 swap S.No.s in one save', () => arrange([{ k: '1', piSerial: '3' }, { k: '3', piSerial: '1' }]), {});
  expect('…Design 1 is S.No. 3, Design 3 S.No. 1', [await arrPlace('1'), await arrPlace('3')], [[arrCustA, arrPiA, 3], [arrCustA, arrPiA, 1]]);
  await piStep('Arrange Orders: Design 1 (S.No. 3) moved to a new PI-B with Design 4 — S.No. 1 and 2; still three units', () =>
    arrange([{ k: '1', piNumber: arrPiB, piSerial: '1' }, { k: '4', piNumber: arrPiB, piSerial: '2' }]), {});
  expect('…PI-B holds Designs 1 and 4; PI-A counts on from its highest S.No. now, 2', [
    await arrPlace('1'), await arrPlace('4'), (await prisma.chromiaOrderPi.findFirst({ where: { number: arrPiA } }))?.lastSerial,
  ], [[arrCustA, arrPiB, 1], [arrCustA, arrPiB, 2], 2]);
  await piStep('…a new order entered in PI-A on the form — the next S.No., 3', () =>
    saveOrderAction({}, form({ customerName: arrCustA, piNumber: arrPiA, designName: arrDesign('6'), quantity: '3' })), { pendingOrders: 1 });
  expect('…S.No. 3 in PI-A', await arrPlace('6'), [arrCustA, arrPiA, 3]);
  await step('Arrange Orders: an S.No. already held in that PI — refused, nothing saved', async () => {
    const refused = await arrange([{ k: '5', piNumber: arrPiA, piSerial: '2' }, { k: '4', piSerial: '1', piNumber: arrPiA }]);
    expect('refused, says which', /S\.No\. (1|2) of .* would be both .*Nothing was saved/.test(String(refused.error)), true);
  });
  expect('…Design 5 still without a PI; Design 4 still in PI-B', [await arrPlace('5'), await arrPlace('4')], [[arrCustA, null, null], [arrCustA, arrPiB, 2]]);
  await step('Arrange Orders: two orders given one S.No. in the same save — refused, both marked', async () => {
    const refused = await arrange([{ k: '5', piNumber: arrPiB, piSerial: '7' }, { k: '6', piNumber: arrPiB, piSerial: '7' }]);
    expect('refused, both marked', [/marked in red/.test(String(refused.error)), Object.keys(refused.problems ?? {}).length], [true, 2]);
  });
  await step('Arrange Orders: an order changed by someone else since the page was opened — refused, nothing saved', async () => {
    const refused = await arrange([{ k: '5', piNumber: arrPiB, piSerial: '3', version: new Date(0).toISOString() }]);
    expect('refused, says why', /changed by someone else/.test(String(refused.error)), true);
  });
  expect('…Design 5 still without a PI', await arrPlace('5'), [arrCustA, null, null]);
  runAs(OPERATOR);
  await step('Arrange Orders (Chromia Operator): refused on the server', async () => {
    const refused = await arrange([{ k: '5', piNumber: arrPiB, piSerial: '3' }]);
    expect('refused, says why', /Chromia Operator login cannot arrange orders/.test(String(refused.error)), true);
  });
  expect('…nothing moved', await arrPlace('5'), [arrCustA, null, null]);
  runAs({});
  await piStep('Arrange Orders: Design 5 put under Customer B, PI-A — that customer\'s own PI-A, S.No. 1', () =>
    arrange([{ k: '5', customerName: arrCustB, piNumber: arrPiA, piSerial: '1' }]), {});
  expect('…Customer B\'s PI-A is not Customer A\'s', [await arrPlace('5'), (await arrRow('5'))?.piId === (await arrRow('2'))?.piId], [[arrCustB, arrPiA, 1], false]);
  await piStep('Arrange Orders: Remove PI on Design 4 — it leaves PI-B and counts on its own', () => arrange([{ k: '4', piNumber: '', piSerial: '' }]), { pending: 1 });
  expect('…no PI, no S.No.; PI-B counts on from 1', [await arrPlace('4'), (await prisma.chromiaOrderPi.findFirst({ where: { number: arrPiB } }))?.lastSerial], [[arrCustA, null, null], 1]);
  expect('…one audit row per order arranged, with its place before and after', [
    await prisma.chromiaAuditLog.count({ where: { entity: 'Order', action: 'UPDATE', changes: { path: ['arranged'], equals: true }, AND: { changes: { path: ['designName'], string_starts_with: `WF${RUN} Arr` } } } }),
    await (async () => {
      // jsonb keeps its keys in its own order: compared value by value.
      const c = (await prisma.chromiaAuditLog.findFirst({ where: { entity: 'Order', action: 'UPDATE', entityId: (await arrRow('4'))!.id }, orderBy: { occurredAt: 'desc' }, select: { changes: true } }))?.changes as
        { arranged: boolean; designName: string; before: Record<string, unknown>; after: Record<string, unknown> } | undefined;
      const at = (p?: Record<string, unknown>) => [p?.customerName, p?.piNumber, p?.piSerial];
      return [c?.arranged, c?.designName, at(c?.before), at(c?.after)];
    })(),
  ], [9, [true, arrDesign('4'), [arrCustA, arrPiB, 2], [arrCustA, null, null]]]);
  expect('…still the same six orders', await arrCount(), 6);
  await step('Arrange Orders: these orders deleted, and their PIs', async () => {
    for (const o of await prisma.chromiaOrder.findMany({ where: { designName: { startsWith: `WF${RUN} Arr Design` } }, select: { id: true } })) {
      const gone = await deleteOrderAction({}, form({ id: o.id }));
      if (gone.error) return gone;
    }
    await prisma.chromiaOrderPi.deleteMany({ where: { customerKey: { startsWith: `wf${RUN} arr customer` } } });
    return undefined;
  });
  expect('…the Completed / Pending KPIs back where they were', await uk(), arrStart);

  // ── ORDERS: the 5 latest completed orders first, then the rest (12 Dec 2026) ──
  // ORDERS splits what it shows — every order, or a Design Name search, as here —
  // with latestCompletedFirst, on every page load. Orders move no slab count.
  const topCustomer = `WF${RUN} Top Customer`;
  const topDesign = (k: string) => `WF${RUN} Top Design ${k}`;
  const dayBefore = (n: number) => toPlantDateInput(new Date(Date.now() - n * 86_400_000));
  const topRow = (k: string) => prisma.chromiaOrder.findFirst({ where: { designName: topDesign(k) } });
  /** ORDERS searched for these orders: [the latest completed, the rest], by their letters. */
  const topShown = async () => {
    const { latest, rest } = latestCompletedFirst(await listOrders({ design: topDesign('') }));
    const letters = (list: { designName: string | null }[]) => list.map((o) => o.designName!.slice(topDesign('').length));
    return [letters(latest), letters(rest)];
  };
  // An Edit sends the whole form back: every field as it is, then the change.
  const topEdit = async (k: string, actualDeliveryDate: string) => {
    const o = (await topRow(k))!;
    return saveOrderAction({}, form({ id: o.id, customerName: o.customerName, designName: o.designName ?? '', quantity: String(o.quantity ?? ''), actualDeliveryDate }));
  };
  const topStart = await uk();
  runAs({});
  // Entered A first … H last; delivered on these days (none: pending).
  const deliveries: [string, string][] = [['A', dayBefore(6)], ['B', dayBefore(1)], ['C', ''], ['D', dayBefore(3)], ['E', TODAY], ['F', dayBefore(1)], ['G', ''], ['H', dayBefore(10)]];
  await step('ORDERS (12 Dec 2026): eight orders entered, six delivered on different days, two pending', async () => {
    for (const [k, delivered] of deliveries) {
      const saved = await saveOrderAction({}, form({ customerName: topCustomer, designName: topDesign(k), quantity: '2', actualDeliveryDate: delivered }));
      if (saved.error || saved.fieldErrors) return saved;
    }
    return undefined;
  });
  expect('…the 5 latest delivered first — today, yesterday (the later entered first), 3 and 6 days ago; then the rest, latest entry first',
    await topShown(), [['E', 'F', 'B', 'D', 'A'], ['H', 'G', 'C']]);
  await step('ORDERS: Design C delivered today — it joins the top, Design A (6 days ago) goes back among the rest', () => topEdit('C', TODAY));
  expect('…C after E (both today, E entered later); A in its entry place', await topShown(), [['E', 'C', 'F', 'B', 'D'], ['H', 'G', 'A']]);
  await step('ORDERS: Design E\'s Actual Delivery Date cleared — pending again, back among the rest', () => topEdit('E', ''));
  expect('…A back at the top; E in its entry place', await topShown(), [['C', 'F', 'B', 'D', 'A'], ['H', 'G', 'E']]);
  await step('ORDERS: a new order entered — first of the rest, the top unchanged', () =>
    saveOrderAction({}, form({ customerName: topCustomer, designName: topDesign('I'), quantity: '2' })));
  expect('…I first of the rest', await topShown(), [['C', 'F', 'B', 'D', 'A'], ['I', 'H', 'G', 'E']]);
  const everyOrder = await listOrders();
  const split = latestCompletedFirst(everyOrder);
  expect('ORDERS: every order once — the two parts together are every order, none twice', [
    split.latest.length <= 5, split.latest.length + split.rest.length, new Set([...split.latest, ...split.rest].map((o) => o.id)).size,
  ], [true, everyOrder.length, everyOrder.length]);
  await step('ORDERS: these orders deleted', async () => {
    for (const o of await prisma.chromiaOrder.findMany({ where: { designName: { startsWith: topDesign('') } }, select: { id: true } })) {
      const gone = await deleteOrderAction({}, form({ id: o.id }));
      if (gone.error) return gone;
    }
    return undefined;
  });
  expect('…the Completed / Pending KPIs back where they were', await uk(), topStart);

  // ── Clearing a value entered by mistake (change 4, 1 Dec 2026) ─────────
  // As the Chromia Operator: every step below is theirs to do.
  runAs(OPERATOR);
  const cl = n('80');
  await step('Clear: a slab graded C → Recalibration — Ready', () => enter(cl, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' }), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('Clear: the Received Date typed by mistake with the Send Date — Received', () => recalibrationForm(cl, { sentDate: TODAY, receivedDate: TODAY }), { ready: -1, sent: 1, received: 1, returned: 1, available: 1 });
  await step('Clear: Received Date cleared on Edit — out at recalibration again', () => recalibrationForm(cl, { [`trip_1_received`]: '' }), { received: -1, returned: -1, available: -1, out: 1, pending: 1 });
  expect('Sent for its 1st recalibration, at the facility, the receipt gone', [
    await statusOf(cl),
    (await prisma.chromiaRecalibrationCycle.findFirstOrThrow({ where: { slab: { slabNo: cl } }, select: { status: true, receivedDate: true, turnaroundDays: true } })),
  ], [{ status: 'OUT_FOR_RECALIBRATION', location: 'EXTERNAL_FACILITY', label: 'Sent for 1st Time Recalibration' }, { status: 'SENT', receivedDate: null, turnaroundDays: null }]);
  await step('Clear: Sent Date cleared on Edit — Ready for Recalibration again', () => recalibrationForm(cl, { sentDate: '' }), { sent: -1, pending: -1, out: -1, ready: 1 });
  expect('waiting for its 1st send, no attempt counted, not at the facility; the clears are in its history', [
    (await statusOf(cl)).status,
    (await statusOf(cl)).location !== 'EXTERNAL_FACILITY',
    (await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: cl }, select: { recalibrationCount: true, isRecalibrationOut: true } })),
    (await prisma.chromiaRecalibrationCycle.findMany({ where: { slab: { slabNo: cl } }, select: { attemptNumber: true, sentDate: true, status: true } })),
    await prisma.chromiaSlabEvent.count({ where: { slab: { slabNo: cl }, eventType: 'CORRECTION', note: { contains: 'cleared' } } }),
  ], ['GRADED', true, { recalibrationCount: 0, isRecalibrationOut: false }, [{ attemptNumber: 1, sentDate: null, status: 'PENDING_DISPATCH' }], 2]);
  await step('Clear: sent and received again', () => recalibrationForm(cl, { sentDate: TODAY, receivedDate: TODAY }), { ready: -1, sent: 1, received: 1, returned: 1, available: 1 });
  await step('Clear: both dates of the trip back cleared — Ready again', () => recalibrationForm(cl, { [`trip_1_sent`]: '', [`trip_1_received`]: '' }), { sent: -1, received: -1, returned: -1, available: -1, ready: 1 });
  await step('Clear: the Sent Date alone of a trip back is refused — nothing moves', async () => {
    await recalibrationForm(cl, { sentDate: TODAY, receivedDate: TODAY });
    const refused = await recalibrationForm(cl, { [`trip_1_sent`]: '' });
    expect('refused under the trip, says why', /clear its Received Date too/.test(JSON.stringify(refused.fieldErrors)), true);
  }, { ready: -1, sent: 1, received: 1, returned: 1, available: 1 });
  await step('Clear: once the slab is reprinted, its trip\'s dates are not cleared — refused', async () => {
    const graded = await recalibrationForm(cl, { inTime: '10:00', grade: 'A' });
    expect('reprinted and graded A', Boolean(graded.error || graded.fieldErrors), false);
    const refused = await recalibrationForm(cl, { [`trip_1_received`]: '' });
    expect('refused, says why', /moved on since this trip/.test(String(refused.error)), true);
  }, { returned: -1, available: -1, recalibration: -1, stock: 1 });

  // Slab Entry's Edit: optional fields saved empty, required ones refused, the QC cleared.
  const ce = n('81');
  const edit = async (slabNo: string, patch: Record<string, string>) => {
    const id = await slabId(slabNo);
    const now = await prisma.chromiaSlab.findUniqueOrThrow({ where: { id }, select: { currentGrade: true, currentDisposition: true } });
    return saveSlabEntryAction({}, form({
      qcMode: 'correct', slabId: id, receivedDate: TODAY, inTime: '09:30', batchNo: BATCH, slabNo, baseMaterial: MATERIAL,
      fileName: DESIGN, thicknessCm: '2', slabRemarks: 'Edge chip', grade: now.currentGrade ?? '', disposition: now.currentDisposition ?? '', recalibrationReason: '',
      initialGrade: now.currentGrade ?? '', initialDisposition: now.currentDisposition ?? '', initialReason: '', ...patch,
    }));
  };
  await step('Clear: a slab graded A → Stock', () => enter(ce, { grade: 'A', disposition: 'STOCK' }), { produced: 1, stock: 1, todayProduced: 1 });
  await step('Clear: Slab Remarks written on Edit', () => edit(ce, {}));
  await step('Clear: Thickness, In-time and Slab Remarks cleared on Edit — saved empty', () => edit(ce, { thicknessCm: '', inTime: '', slabRemarks: '' }));
  expect('null in the database', await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: ce }, select: { currentThicknessMm: true, remarks: true, cycles: { select: { inTime: true } } } }),
    { currentThicknessMm: null, remarks: null, cycles: [{ inTime: null }] });
  await step('Clear: a required field (Slab No., Production Date) cleared — refused, nothing saved', async () => {
    const refused = await edit(ce, { slabNo: '', receivedDate: '' });
    expect('both named', [Boolean(refused.fieldErrors?.slabNo), Boolean(refused.fieldErrors?.receivedDate)], [true, true]);
    expect('the slab keeps its number', await prisma.chromiaSlab.count({ where: { slabNo: ce } }), 1);
  });
  await step('Clear: the QC Grade cleared on Edit — In-Processing, QC awaiting; its stock entry goes', () => edit(ce, { grade: '', disposition: '' }), { stock: -1, inProcessing: 1 });
  expect('ungraded, no stock entry, the correction in its history', [
    await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: ce }, select: { status: true, currentGrade: true, currentDisposition: true } }),
    await prisma.chromiaStockEntry.count({ where: { slab: { slabNo: ce } } }),
  ], [{ status: 'IN_PROCESS', currentGrade: null, currentDisposition: null }, 0]);
  await step('Clear: graded again from its Edit — Grade B → Sample Cutting', () => edit(ce, { grade: 'B', disposition: 'SAMPLE_CUTTING', initialGrade: '' }), { inProcessing: -1, sampleCutting: 1 });
  await step('Clear: a slab back from recalibration keeps the grade shown — clearing it is refused', async () => {
    const back = n('83');
    await enter(back, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' });
    await recalibrationForm(back, { sentDate: TODAY, receivedDate: TODAY });
    const refused = await edit(back, { grade: '', disposition: '' });
    expect('refused under Grade', /back from recalibration/.test(String(refused.fieldErrors?.grade)), true);
  }, { produced: 1, recalibration: 1, recalibrated: 1, sent: 1, received: 1, returned: 1, available: 1, todayProduced: 1 });

  // Trimming: From → To and the Received Date cleared.
  const ct = n('82');
  await step('Clear: a slab graded C → Trimming', () => enter(ct, { grade: 'C', disposition: 'TRIMMING' }), { produced: 1, trimming: 1, todayProduced: 1 });
  await step('Clear: From → To 3 cm → 2 cm, sent and received — its thickness becomes 2 cm', () => trimForm(ct, { trimChoice: '30-20', sentDate: TODAY, receivedDate: TODAY }));
  await step('Clear: From → To cleared while the slab is back — refused, says to clear the Received Date first', async () => {
    const refused = await trimForm(ct, { trimChoice: '' });
    expect('refused', /clear its Received Date first/.test(String(refused.error)), true);
  });
  await step('Clear: Received Date cleared — out at trimming again, thickness back to 3 cm', () => trimForm(ct, { receivedDate: '' }));
  expect('no receipt, thickness 30 mm', [
    (await prisma.chromiaTrimming.findFirstOrThrow({ where: { slab: { slabNo: ct } }, select: { receivedDate: true } })).receivedDate,
    Number((await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: ct }, select: { currentThicknessMm: true } })).currentThicknessMm),
  ], [null, 30]);
  await step('Clear: Sent Date and From → To cleared — Ready for Trimming, nothing saved on it', () => trimForm(ct, { sentDate: '', trimChoice: '' }));
  expect('nothing left on its trimming', await prisma.chromiaTrimming.findFirstOrThrow({ where: { slab: { slabNo: ct } }, select: { sentDate: true, receivedDate: true, trimFromMm: true, trimToMm: true } }),
    { sentDate: null, receivedDate: null, trimFromMm: null, trimToMm: null });

  // Orders: every optional field, and the photo, saved empty.
  runAs({});
  const designC = `WF${RUN} Design C`;
  await step('Clear: an order with every field filled', async () => {
    const saved = await saveOrderAction({}, form({
      customerName: `WF${RUN} Customer C`, requestedBy: 'Sales', designName: designC, baseMaterialName: MATERIAL, printingFileName: 'file.tif',
      quantity: '4', thickness: '30', finishing: 'Honed', requestedDeliveryDate: TODAY, printingCompleted: 'YES', actualDeliveryDate: TODAY,
      personInCharge: 'Ravi', remarks: 'Urgent',
    }));
    expect('saved', Boolean(saved.savedAt), true);
  });
  await step('Clear: every optional field cleared on Edit — saved empty, the customer kept', async () => {
    const order = await orderNamed(designC);
    const saved = await saveOrderAction({}, form({ id: order!.id, customerName: `WF${RUN} Customer C`, designName: designC }));
    expect('saved', Boolean(saved.savedAt), true);
    const after = await orderNamed(designC);
    // Every optional field null — Printing Completed? No, its default since 2 Dec 2026 (change 4).
    expect('every optional field null, Printing Completed? No', [after?.requestedBy, after?.baseMaterialName, after?.printingFileName, after?.quantity, after?.thicknessMm, after?.finishingType,
      after?.requestedDeliveryDate, after?.printingCompleted, after?.actualDeliveryDate, after?.personInCharge, after?.remarks], [...Array(7).fill(null), false, null, null, null]);
    const refused = await saveOrderAction({}, form({ id: order!.id, customerName: '', designName: designC }));
    expect('the Customer Name cleared — refused', Boolean(refused.fieldErrors?.customerName), true);
    await deleteOrderAction({}, form({ id: order!.id }));
  });
  runAs({});

  // ── Received vs Available after Recalibration: the owner's example (change 7, 1 Dec 2026) ──
  // 5 slabs back: 2 after their 2nd trip, 3 after their 1st, none reprinted —
  // Received 5, Available 5. One reprinted: Received 5, Available 4; the
  // reprinted slab stays in the Received list, reads QC Awaiting, and its QC
  // is done from there.
  const twice = [n('84'), n('85')];
  const once = [n('86'), n('87'), n('88')];
  await step('Received vs Available: 2 slabs back after their 2nd trip, 3 after their 1st', async () => {
    for (const s of [...twice, ...once]) {
      await enter(s, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' });
      await recalibrationForm(s, { sentDate: TODAY, receivedDate: TODAY });
    }
    for (const s of twice) {
      await recalibrationForm(s, { inTime: '11:00' });
      await recalibrationForm(s, { grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes' });
      await recalibrationForm(s, { sentDate: TODAY, receivedDate: TODAY });
    }
  }, { produced: 5, recalibration: 5, recalibrated: 5, sent: 7, received: 7, returned: 5, available: 5, todayProduced: 5 });
  const recalView = async (view: string, slabSearch = '') =>
    (await loadRecalibrationBoard(parseBoardFilters({ view, batchNo: BATCH, ...(slabSearch ? { slabSearch } : {}) }), { page: 1, pageSize: 100_000 })).rows;
  const ownerSlabs = [...twice, ...once];
  const inList = async (view: string) => (await recalView(view)).filter((r) => ownerSlabs.includes(r.slabNo)).map((r) => r.slabNo).sort();
  expect('…the Received and Available lists each hold the 5 slabs, once', [await inList('returned'), await inList('available')], [ownerSlabs.slice().sort(), ownerSlabs.slice().sort()]);
  await step('Received vs Available: one of them reprinted — Received stays, Available −1', () => recalibrationForm(once[0], { inTime: '11:00' }),
    { recalibration: -1, inProcessing: 1, available: -1 });
  const reprinted = (await recalView('returned', once[0])).find((r) => r.slabNo === once[0]);
  expect('…still in Received, reading QC Awaiting; out of Available', [
    reprinted?.current.label,
    (await inList('returned')).length,
    (await inList('available')).includes(once[0]),
    (await statusOf(once[0])).label,
  ], ['Received from the 1st Time Recalibration — QC Awaiting', 5, false, 'Received from the 1st Time Recalibration — QC Awaiting']);
  // Its QC done, it leaves Received (2 Dec 2026, change 5): Received 4, Available 4.
  await step('Received vs Available: its QC from the Received list, Grade A → Stock — out of Received', () => recalibrationForm(once[0], { grade: 'A' }),
    { inProcessing: -1, stock: 1, returned: -1 });
  expect('…gone from Received, in stock', [(await recalView('returned', once[0])).length, (await inList('returned')).length, (await inList('available')).length, (await statusOf(once[0])).status], [0, 4, 4, 'IN_STOCK']);
  await step('Received vs Available: a 2nd-trip slab reprinted — Available 3, Received 4', () => recalibrationForm(twice[0], { inTime: '11:00' }),
    { recalibration: -1, inProcessing: 1, available: -1 });
  expect('…reads Received from the 2nd Time Recalibration — QC Awaiting, in Received', (await recalView('returned', twice[0]))[0]?.current.label, 'Received from the 2nd Time Recalibration — QC Awaiting');
  await step('Received vs Available: that slab condemned again, C → Recalibration — out of Received, into Ready for its 3rd attempt', () =>
    recalibrationForm(twice[0], { grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes' }), { recalibration: 1, inProcessing: -1, returned: -1, ready: 1 });
  expect('…Need 3rd Time Recalibration, in Ready', [(await statusOf(twice[0])).label, (await recalView('ready', twice[0])).map((r) => r.slabNo)], ['Need 3rd Time Recalibration', [twice[0]]]);
  await step('Received vs Available: another slab reprinted, then its QC C → Trimming — Received −1, into Ready for Trimming', async () => {
    await recalibrationForm(once[2], { inTime: '11:00' });
    return recalibrationForm(once[2], { grade: 'C', disposition: 'TRIMMING' });
  }, { recalibration: -1, trimming: 1, returned: -1, available: -1 });
  // Back and waiting, a remark saved alone keeps the last pass's In-time (1 Dec 2026): the empty
  // In-time box is the new pass's, not a clearing.
  await step('Back from recalibration: a remark saved alone — the last pass keeps its In-time', () => recalibrationForm(once[1], { slabRemarks: 'checked' }));
  const kept = await loadSlabRecord(await slabId(once[1]));
  expect('…remark saved, In-time kept, still waiting for reprint', [kept?.remarks, kept?.inTime ? toTimeInput(kept.inTime) : null, (await statusOf(once[1])).status],
    ['checked', '09:30', 'RECEIVED_FROM_RECALIBRATION']);
  // ── The 17 KPIs, final definitions: outcomes entered by mistake and corrected on Edit (2 Dec 2026, change 5) ──
  const mistakeR = n('95');
  await step('Change 5: a slab graded C → Recalibration by mistake — Total Recalibrated +1, Ready +1', () =>
    enter(mistakeR, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' }), { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('…corrected on Slab Records Edit to B → Stock — it no longer belongs to Recalibration: Total Recalibrated −1, Ready −1', () =>
    correct(mistakeR, 'B', 'STOCK'), { recalibration: -1, stock: 1, recalibrated: -1, ready: -1 });
  const mistakeT = n('96');
  await trimStep('Change 5: a slab graded C → Trimming by mistake — Total Trimming +1, Ready +1', () =>
    enter(mistakeT, { grade: 'C', disposition: 'TRIMMING' }), { trimmed: 1, ready: 1 }, { produced: 1, trimming: 1, todayProduced: 1 });
  await trimStep('…corrected on Slab Records Edit to A → Stock before it was sent — gone from Total Trimming and Ready', () =>
    correct(mistakeT, 'A', 'STOCK'), { trimmed: -1, ready: -1 }, { trimming: -1, stock: 1 });
  const leftT = n('97');
  await trimStep('Change 5: another slab C → Trimming, and sent for trimming', async () => {
    await enter(leftT, { grade: 'C', disposition: 'TRIMMING' });
    return trimForm(leftT, { trimChoice: '30-20', sentDate: TODAY });
  }, { trimmed: 1, sent: 1, pending: 1, out: 1 }, { produced: 1, trimming: 1, todayProduced: 1 });
  await trimStep('…its QC corrected on Slab Records Edit to A → Stock while out — the send stays in history, the slab leaves Sent for Trimming', () =>
    correct(leftT, 'A', 'STOCK'), { out: -1 }, { trimming: -1, stock: 1 });
  expect('…still a row of Trimming Records, reading where the slab is now', (await trimRow(leftT))?.status, 'In Stock');

  // A Sent Date later than today is refused by the server too, not only by the date box (1 Dec 2026).
  const future = n('89');
  await step('Future Sent Date: a slab graded C → Recalibration — Ready', () => enter(future, { grade: 'C', disposition: 'RECALIBRATION', reason: 'Pinholes' }),
    { produced: 1, recalibration: 1, recalibrated: 1, ready: 1, todayProduced: 1 });
  await step('…a Sent Date later than today — refused under the field, nothing moves', async () => {
    const refused = await recalibrationForm(future, { sentDate: '2099-01-01' });
    expect('refused, says why', /later than today/.test(JSON.stringify(refused.fieldErrors?.sentDate)), true);
  });

  // ── Stockyard: Stock Date = Production Date, past Stock Outcome dates (2 Dec 2026) ──
  const produceOn = async (slabNo: string, day: string) => {
    const result = await saveSlabEntryAction({}, form({
      qcMode: 'grade', entryDate: day, inTime: '09:30', batchNo: BATCH, slabNo, baseMaterial: MATERIAL, fileName: DESIGN,
      thicknessCm: '2', slabRemarks: '', grade: 'A', disposition: 'STOCK',
    }));
    if (result.savedSlabId) created.push({ id: result.savedSlabId, slabNo });
    return result;
  };
  const stockDayOf = async (slabNo: string) => {
    const entry = await prisma.chromiaStockEntry.findFirst({ where: { slab: { slabNo } }, orderBy: { createdAt: 'desc' }, select: { stockDate: true } });
    return entry ? toPlantDateInput(entry.stockDate) : null;
  };
  const feb = n('90');
  await step('Stock Date: a slab produced on 10 Feb 2026, graded A → Stock today', () => produceOn(feb, '2026-02-10'), { produced: 1, stock: 1 });
  expect('…its Stock Date is its Production Date, not today', await stockDayOf(feb), '2026-02-10');
  await step('Stock Outcome: before the Production Date, or after today (IST) — refused, nothing moves', async () => {
    const id = await slabId(feb);
    const before = await sendFromStockAction({}, form({ slabId: id, outcome: 'DISPATCH', date: '2026-02-09' }));
    expect('before its Production Date refused', /Production Date/.test(String(before.error)), true);
    const tomorrow = toPlantDateInput(new Date(Date.now() + 86_400_000));
    const future = await sendFromStockAction({}, form({ slabId: id, outcome: 'DISPATCH', date: tomorrow }));
    expect('tomorrow refused', /future/.test(JSON.stringify(future)), true);
  });
  await step('Stock Outcome: dispatched with its real past date, 15 Feb 2026', async () =>
    sendFromStockAction({}, form({ slabId: await slabId(feb), outcome: 'DISPATCH', date: '2026-02-15' })), { stock: -1, dispatched: 1 });
  const febDispatch = await prisma.chromiaDispatch.findFirst({ where: { slab: { slabNo: feb } }, select: { dispatchDate: true } });
  expect('…its Dispatch Date is 15 Feb 2026', febDispatch ? toPlantDateInput(febDispatch.dispatchDate) : null, '2026-02-15');
  const feb2 = n('91');
  await step('Stock Date: another slab produced on 12 Feb 2026, in stock', () => produceOn(feb2, '2026-02-12'), { produced: 1, stock: 1 });
  await step('…its Production Date corrected on Stockyard Edit to 11 Feb — the Stock Date moves with it', () => stockyardEdit(feb2, { productionDate: '2026-02-11' }));
  expect('…Stock Date 11 Feb 2026', await stockDayOf(feb2), '2026-02-11');
  // ── Complete editing: Stockyard outcome dates and Slab Records outcomes (2 Dec 2026) ──
  const produceAs = async (slabNo: string, day: string, grade: string, disposition: string) => {
    const result = await saveSlabEntryAction({}, form({
      qcMode: 'grade', entryDate: day, inTime: '09:30', batchNo: BATCH, slabNo, baseMaterial: MATERIAL, fileName: DESIGN,
      thicknessCm: '2', slabRemarks: '', grade, disposition,
    }));
    if (result.savedSlabId) created.push({ id: result.savedSlabId, slabNo });
    return result;
  };
  /** Slab Records Edit as its page fills it: the QC's own grade and outcome, unchanged, with `patch` typed over it. */
  const recordsEdit = async (slabNo: string, day: string, patch: Record<string, string>) => {
    const id = await slabId(slabNo);
    const now = await prisma.chromiaSlab.findUniqueOrThrow({
      where: { id }, select: { currentGrade: true, cycles: { orderBy: { cycleNumber: 'desc' }, take: 1, select: { disposition: true } } },
    });
    const decided = now.cycles[0]?.disposition ?? '';
    return saveSlabEntryAction({}, form({
      qcMode: 'correct', slabId: id, receivedDate: day, inTime: '09:30', batchNo: BATCH, slabNo, baseMaterial: MATERIAL, fileName: DESIGN,
      thicknessCm: '2', slabRemarks: '', grade: now.currentGrade ?? '', disposition: decided, recalibrationReason: '',
      initialGrade: now.currentGrade ?? '', initialDisposition: decided, initialReason: '',
      ...patch,
    }));
  };
  const dayOf = (date: Date | null | undefined) => (date ? toPlantDateInput(date) : null);

  // The owner's example: recorded as dispatched on 7 March, really dispatched on 1 March.
  const cd = n('92');
  await step('Complete editing: a slab produced 1 Mar 2026, A → Stock', () => produceAs(cd, '2026-03-01', 'A', 'STOCK'), { produced: 1, stock: 1 });
  await step('…dispatched from the Stockyard, recorded as 7 Mar 2026', async () =>
    sendFromStockAction({}, form({ slabId: await slabId(cd), outcome: 'DISPATCH', date: '2026-03-07' })), { stock: -1, dispatched: 1 });
  await step('Dispatched → Edit: Dispatch Date corrected 7 Mar → 1 Mar 2026 — nothing else moves', () =>
    stockyardEdit(cd, { form: 'dispatched', outcome: '', initialOutcome: '', eventDate: '2026-03-01', initialEventDate: '2026-03-07' }));
  const ceDates = async () => {
    const slab = await prisma.chromiaSlab.findUniqueOrThrow({
      where: { slabNo: cd },
      select: { dispatches: { select: { dispatchDate: true } }, stockEntries: { select: { releasedAt: true, releaseOutcome: true } } },
    });
    return [slab.dispatches.map((d) => dayOf(d.dispatchDate)), slab.stockEntries.map((e) => [dayOf(e.releasedAt), e.releaseOutcome])];
  };
  expect('…the dispatch and the stock release both read 1 Mar 2026', await ceDates(), [['2026-03-01'], [['2026-03-01', 'DISPATCH']]]);
  await step('…a Dispatch Date before the Production Date, or empty — refused, nothing moves', async () => {
    const early = await stockyardEdit(cd, { form: 'dispatched', outcome: '', initialOutcome: '', eventDate: '2026-02-28', initialEventDate: '2026-03-01' });
    expect('before production refused', /Production Date/.test(JSON.stringify(early.fieldErrors?.eventDate)), true);
    const empty = await stockyardEdit(cd, { form: 'dispatched', outcome: '', initialOutcome: '', eventDate: '', initialEventDate: '2026-03-01' });
    expect('empty refused', Boolean(empty.fieldErrors?.eventDate), true);
  });
  await step('Slab Records Edit of the dispatched slab, QC re-saved as it was with its thickness — the dispatch stays', () =>
    recordsEdit(cd, '2026-03-01', { thicknessCm: '1.8' }));
  expect('…still dispatched on 1 Mar', [(await statusOf(cd)).status, (await ceDates())[0]], ['DISPATCHED', ['2026-03-01']]);
  await step('…and an old-style saved outcome (A → Dispatch) re-saved as shown (Stock) is no change either', () =>
    recordsEdit(cd, '2026-03-01', { thicknessCm: '1.8', disposition: 'STOCK', initialDisposition: 'DISPATCH' }));
  expect('…still dispatched', (await statusOf(cd)).status, 'DISPATCHED');
  await step('Slab Records Edit: Dispatched → Trimming (Grade C) on purpose — Dispatched −1, Trimming +1', () => recordsEdit(cd, '2026-03-01', { grade: 'C', disposition: 'TRIMMING' }),
    { dispatched: -1, trimming: 1 });
  const ceEvent = await prisma.chromiaSlabEvent.findFirst({ where: { slab: { slabNo: cd }, eventType: 'CORRECTION', note: { contains: 'dispatch of' } }, select: { note: true } });
  expect('…in Trimming, the undone dispatch named in its history', [(await statusOf(cd)).status, (await ceDates())[0], /dispatch of 2026-03-01 undone/.test(ceEvent?.note ?? '')],
    ['GRADED', [], true]);

  const cs = n('93');
  await step('Complete editing: another slab, 2 Mar 2026, A → Stock, dispatched 4 Mar', async () => {
    await produceAs(cs, '2026-03-02', 'A', 'STOCK');
    return sendFromStockAction({}, form({ slabId: await slabId(cs), outcome: 'DISPATCH', date: '2026-03-04' }));
  }, { produced: 1, dispatched: 1 });
  await step('Slab Records Edit: Dispatched → Stock (Grade B) — back on the rack, Dispatched −1, Stock +1', () => recordsEdit(cs, '2026-03-02', { grade: 'B', disposition: 'STOCK' }),
    { dispatched: -1, stock: 1 });
  await step('Slab Records Edit → Outcome after QC: In Stock → Approved on 10 Mar 2026', () =>
    recordsEdit(cs, '2026-03-02', { afterMode: 'stock', initialAfterOutcome: 'IN_STOCK', initialAfterDate: '', afterOutcome: 'APPROVED', afterDate: '2026-03-10' }),
    { stock: -1, approved: 1 });
  await step('…its Approved Date corrected 10 → 9 Mar 2026', () =>
    recordsEdit(cs, '2026-03-02', { afterMode: 'stock', initialAfterOutcome: 'APPROVED', initialAfterDate: '2026-03-10', afterOutcome: 'APPROVED', afterDate: '2026-03-09' }));
  const csReleased = async () => {
    const entry = await prisma.chromiaStockEntry.findFirst({ where: { slab: { slabNo: cs } }, orderBy: { createdAt: 'desc' }, select: { releasedAt: true, releaseOutcome: true } });
    return [dayOf(entry?.releasedAt), entry?.releaseOutcome];
  };
  expect('…approved on 9 Mar', await csReleased(), ['2026-03-09', 'APPROVED']);
  await step('…QC and Outcome after QC changed in one save — refused, nothing moves', async () => {
    const both = await recordsEdit(cs, '2026-03-02', { grade: 'A', afterMode: 'stock', initialAfterOutcome: 'APPROVED', initialAfterDate: '2026-03-09', afterOutcome: 'IN_STOCK', afterDate: '' });
    expect('refused under Outcome after QC', Boolean(both.fieldErrors?.afterOutcome), true);
  });
  await step('Approved Slabs → Edit: Approved Date corrected 9 → 8 Mar 2026', () =>
    stockyardEdit(cs, { form: 'approved', outcome: '', initialOutcome: '', eventDate: '2026-03-08', initialEventDate: '2026-03-09' }));
  expect('…approved on 8 Mar', await csReleased(), ['2026-03-08', 'APPROVED']);

  // Cut for samples AT QC (never on the rack): its Sample Cutting Date, from Slab Records.
  const cc = n('94');
  await step('Complete editing: a slab, 3 Mar 2026, B → Sample Cutting at QC', () => produceAs(cc, '2026-03-03', 'B', 'SAMPLE_CUTTING'), { produced: 1, sampleCutting: 1 });
  const ccCut = async () => dayOf((await prisma.chromiaSampleCutting.findFirst({ where: { slab: { slabNo: cc } }, select: { cutDate: true } }))?.cutDate);
  const cutBefore = (await ccCut()) as string;
  await step('Slab Records Edit → Outcome after QC: its Sample Cutting Date set to 5 Mar 2026', () =>
    recordsEdit(cc, '2026-03-03', { afterMode: 'date', initialAfterOutcome: 'SAMPLE_CUTTING', afterOutcome: 'SAMPLE_CUTTING', initialAfterDate: cutBefore, afterDate: '2026-03-05' }));
  expect('…cut on 5 Mar', await ccCut(), '2026-03-05');
  await step('…a date before its Production Date — refused, nothing moves', async () => {
    const early = await recordsEdit(cc, '2026-03-03', { afterMode: 'date', initialAfterOutcome: 'SAMPLE_CUTTING', afterOutcome: 'SAMPLE_CUTTING', initialAfterDate: '2026-03-05', afterDate: '2026-03-02' });
    expect('refused', /Production Date/.test(JSON.stringify(early.fieldErrors?.afterDate)), true);
  });

  // ── Clean up: the database is back where it started ────────────────────
  for (const slab of [...created].reverse()) {
    await deleteSlabRecordAction({}, form({ slabId: slab.id, slabNo: slab.slabNo }));
  }
  const end = await snapshot();
  expect('back where it started', end, start);
  const left = await prisma.chromiaSlab.count({ where: { slabNo: { startsWith: `WF${RUN}` } } });
  expect('no workflow slab left', left, 0);

  console.log(failures === 0 ? `\nAll ${steps} steps pass, each with the full audit.` : `\n${failures} FAILURE(S) in ${steps} steps.`);
}

main()
  .catch((error) => {
    failures += 1;
    console.error(error);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(failures === 0 ? 0 : 1);
  });
