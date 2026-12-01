/**
 * TEMPORARY (1 Dec 2026, change 6) — counts the queries and time each save
 * takes. Test database only. Not committed.
 */
import { PrismaClient } from '@prisma/client';

const g = globalThis as unknown as { prisma?: PrismaClient };
const client = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
let queries = 0;
let queryMs = 0;
const seen: string[] = [];
client.$on('query', (e) => {
  queries += 1;
  queryMs += e.duration;
  if (process.env.PERF_SQL) seen.push(`${e.duration}ms ${e.query.slice(0, 140)}`);
});
g.prisma = client;

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!url.pathname.replace(/^\//, '').endsWith('_test')) throw new Error('Refusing: not a *_test database.');

  const { toPlantDateInput } = await import('@/lib/chromia/plant-time');
  const { toDateInput, toTimeInput } = await import('@/lib/chromia/operator-register');
  const { stageOf } = await import('@/lib/chromia/recalibration-flow');
  const { saveSlabEntryAction } = await import('@/lib/chromia/server/actions/operator');
  const { updateRecalibrationSlabAction } = await import('@/lib/chromia/server/actions/recalibration-flow');
  const { deleteSlabRecordAction } = await import('@/lib/chromia/server/actions/slab-record');
  const { loadSlabTrips, loadRecalibrationBoard } = await import('@/lib/chromia/server/repositories/recalibration-flow-repository');
  const { loadSlabRecord } = await import('@/lib/chromia/server/repositories/slab-record-repository');
  const { parseBoardFilters } = await import('@/lib/chromia/recalibration-board');
  const { loadProductionDashboard } = await import('@/lib/chromia/server/repositories/dashboard-repository');
  const { updateStockyardSlabAction } = await import('@/lib/chromia/server/actions/stockyard-edit');

  const TODAY = toPlantDateInput(new Date());
  const slabNo = `PERF${Date.now() % 100000}`;

  async function measure(name: string, run: () => Promise<unknown>) {
    queries = 0;
    queryMs = 0;
    seen.length = 0;
    const t = performance.now();
    const result = (await run()) as { error?: string; fieldErrors?: unknown } | undefined;
    const ms = performance.now() - t;
    const bad = result && (result.error || result.fieldErrors) ? `  REFUSED ${JSON.stringify(result.error ?? result.fieldErrors)}` : '';
    console.log(`${name.padEnd(48)} ${String(queries).padStart(4)} queries  ${ms.toFixed(0).padStart(5)} ms  (db ${queryMs} ms)${bad}`);
    if (process.env.PERF_SQL) for (const q of seen) console.log('     ', q);
  }

  async function recalForm(patch: Record<string, string>) {
    const id = (await client.chromiaSlab.findUniqueOrThrow({ where: { slabNo }, select: { id: true } })).id;
    const [record, trips] = await Promise.all([loadSlabRecord(id), loadSlabTrips(id)]);
    const stage = stageOf({ disposition: record!.currentDisposition, writtenOff: false, trips });
    const current = stage === 'AWAITING_SEND' || stage === 'OUT' ? (trips.find((t) => t.sentDate && !t.receivedDate) ?? trips.find((t) => !t.sentDate)) : undefined;
    const day = (d: Date | null) => (d ? toDateInput(d) : '');
    const details = {
      productionDate: toDateInput(record!.receivedDate), batchNo: record!.batchNo, slabNo: record!.slabNo, baseMaterial: record!.baseMaterial,
      fileName: record!.designFileName, thicknessCm: record!.thicknessCm === null ? '' : String(record!.thicknessCm),
      inTime: stage === 'RETURNED' || !record!.inTime ? '' : toTimeInput(record!.inTime),
    };
    const canGrade = stage === 'RETURNED' || stage === 'IN_PRODUCTION';
    const values: Record<string, string> = {
      slabId: id, initialSentDate: day(current?.sentDate ?? null), initialReceivedDate: day(current?.receivedDate ?? null),
      sentDate: day(current?.sentDate ?? null), receivedDate: day(current?.receivedDate ?? null),
      initialGrade: canGrade ? '' : (record!.currentGrade ?? ''), initialReason: '', recalibrationReason: '', initialRemarks: '', slabRemarks: '', grade: '',
      ...Object.fromEntries(Object.entries(details).flatMap(([k, v]) => [[k, v], [`initial_${k}`, v]])),
    };
    for (const trip of trips) {
      if (trip.sentDate && trip.receivedDate) {
        values[`trip_${trip.attemptNumber}_sent`] = values[`initial_trip_${trip.attemptNumber}_sent`] = day(trip.sentDate);
        values[`trip_${trip.attemptNumber}_received`] = values[`initial_trip_${trip.attemptNumber}_received`] = day(trip.receivedDate);
      }
    }
    return { id, run: () => updateRecalibrationSlabAction({}, form({ ...values, ...patch })) };
  }

  // Warm the client and the module graph.
  await client.chromiaSlab.count();

  await measure('Slab Entry: new slab + QC C → Recalibration', () => saveSlabEntryAction({}, form({
    qcMode: 'grade', entryDate: TODAY, inTime: '09:30', batchNo: 'PERF-01DEC', slabNo, baseMaterial: 'Astral Mist', fileName: 'AlmondMist1',
    thicknessCm: '2', slabRemarks: '', grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes',
  })));
  const id = (await client.chromiaSlab.findUniqueOrThrow({ where: { slabNo }, select: { id: true } })).id;
  await measure('Slab Entry Edit: remark only (QC unchanged)', () => saveSlabEntryAction({}, form({
    qcMode: 'correct', slabId: id, entryDate: TODAY, receivedDate: TODAY, inTime: '09:30', batchNo: 'PERF-01DEC', slabNo, baseMaterial: 'Astral Mist',
    fileName: 'AlmondMist1', thicknessCm: '2', slabRemarks: 'checked', grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes',
    initialGrade: 'C', initialDisposition: 'RECALIBRATION', initialReason: 'Pinholes',
  })));
  let f = await recalForm({ sentDate: TODAY });
  await measure('Recalibration: Update Slab — sent', f.run);
  f = await recalForm({ receivedDate: TODAY });
  await measure('Recalibration: Update Slab — received', f.run);
  f = await recalForm({ inTime: '11:00' });
  await measure('Recalibration: Update Slab — reprinted', f.run);
  f = await recalForm({ grade: 'A' });
  await measure('Recalibration: Update Slab — graded A → Stock', f.run);
  f = await recalForm({ slabRemarks: 'nothing else' });
  await measure('Recalibration: Update Slab — remark only', f.run);

  await measure('Page data: Recalibration board (all)', () => loadRecalibrationBoard(parseBoardFilters({}), { page: 1, pageSize: 50 }));
  await measure('Page data: Production dashboard', () => loadProductionDashboard(null));

  await measure('Delete the perf slab', () => deleteSlabRecordAction({}, form({ slabId: id, slabNo })));
  void updateStockyardSlabAction;
  await client.chromiaBatch.deleteMany({ where: { batchNo: 'PERF-01DEC', slabs: { none: {} } } });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => client.$disconnect());
