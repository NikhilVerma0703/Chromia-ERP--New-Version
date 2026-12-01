/**
 * TEMPORARY (1 Dec 2026, change 3 verification) — demo slabs for checking
 * SENT TO and Rejected Slabs in the browser. Test database only. Not committed.
 */
import { prisma } from '@/lib/chromia/db';
import { toDateInput, toTimeInput } from '@/lib/chromia/operator-register';
import { toPlantDateInput } from '@/lib/chromia/plant-time';
import { stageOf } from '@/lib/chromia/recalibration-flow';
import { saveSlabEntryAction } from '@/lib/chromia/server/actions/operator';
import { updateRecalibrationSlabAction } from '@/lib/chromia/server/actions/recalibration-flow';
import { loadSlabTrips } from '@/lib/chromia/server/repositories/recalibration-flow-repository';
import { loadSlabRecord } from '@/lib/chromia/server/repositories/slab-record-repository';

const TODAY = toPlantDateInput(new Date());

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

function must(what: string, result: { error?: string; fieldErrors?: unknown }) {
  if (result.error || result.fieldErrors) throw new Error(`${what}: ${JSON.stringify(result.error ?? result.fieldErrors)}`);
}

async function enter(slabNo: string) {
  must(`enter ${slabNo}`, await saveSlabEntryAction({}, form({
    qcMode: 'grade', entryDate: TODAY, inTime: '09:30', batchNo: 'DEMO-01DEC', slabNo, baseMaterial: 'Astral Mist', fileName: 'AlmondMist1',
    thicknessCm: '2', slabRemarks: '', grade: 'C', disposition: 'RECALIBRATION', recalibrationReason: 'Pinholes',
  })));
}

async function sendAndReceive(slabNo: string) {
  const id = (await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo }, select: { id: true } })).id;
  const [record, trips] = await Promise.all([loadSlabRecord(id), loadSlabTrips(id)]);
  if (!record) throw new Error(`no slab ${slabNo}`);
  const stage = stageOf({ disposition: record.currentDisposition, writtenOff: false, trips });
  const details = {
    productionDate: toDateInput(record.receivedDate), batchNo: record.batchNo, slabNo: record.slabNo, baseMaterial: record.baseMaterial,
    fileName: record.designFileName, thicknessCm: record.thicknessCm === null ? '' : String(record.thicknessCm),
    inTime: stage === 'RETURNED' || !record.inTime ? '' : toTimeInput(record.inTime),
  };
  must(`trip ${slabNo}`, await updateRecalibrationSlabAction({}, form({
    slabId: id, initialSentDate: '', initialReceivedDate: '', sentDate: TODAY, receivedDate: TODAY,
    initialGrade: record.currentGrade ?? '', initialReason: '', recalibrationReason: '', initialRemarks: '', slabRemarks: '', grade: '',
    ...Object.fromEntries(Object.entries(details).flatMap(([k, v]) => [[k, v], [`initial_${k}`, v]])),
  })));
}

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!url.pathname.replace(/^\//, '').endsWith('_test')) throw new Error(`Refusing: ${url.pathname.slice(1)} is not a *_test database.`);
  for (const no of ['751001', '751002', '751003']) await enter(no);
  for (const no of ['752001', '752002', '752003']) {
    await enter(no);
    await sendAndReceive(no);
  }
  // Changes 5 and 7 check: 752001 reprinted (QC Awaiting) — stays in Received, leaves Available.
  {
    const id = (await prisma.chromiaSlab.findUniqueOrThrow({ where: { slabNo: '752001' }, select: { id: true } })).id;
    const record = (await loadSlabRecord(id))!;
    const details = { productionDate: toDateInput(record.receivedDate), batchNo: record.batchNo, slabNo: record.slabNo, baseMaterial: record.baseMaterial,
      fileName: record.designFileName, thicknessCm: record.thicknessCm === null ? '' : String(record.thicknessCm), inTime: '' };
    must('reprint 752001', await updateRecalibrationSlabAction({}, form({
      slabId: id, initialSentDate: '', initialReceivedDate: '', sentDate: '', receivedDate: '', initialGrade: '', initialReason: '', recalibrationReason: '',
      initialRemarks: '', slabRemarks: '', grade: '', ...Object.fromEntries(Object.entries(details).flatMap(([k, v]) => [[k, v], [`initial_${k}`, v]])), inTime: '11:00',
    })));
  }
  console.log('demo made:', await prisma.chromiaSlab.count({ where: { batch: { batchNo: 'DEMO-01DEC' } } }), 'slabs');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
