import { stockedOnDay, stockyardToday } from '@/lib/chromia/constants/stock-outcomes';
import { toDateInput, toTimeInput } from '@/lib/chromia/operator-register';
import { toPlantDateInput } from '@/lib/chromia/plant-time';
import { manualRemark } from '@/lib/chromia/slab-remarks';
import { loadSlabRecord } from '@/lib/chromia/server/repositories/slab-record-repository';
import {
  loadBaseMaterialNames,
  loadDesignFileNames,
  loadRecentBatchNos,
} from '@/lib/chromia/server/services/operator-service';
import { loadOutcomeDate, loadStockyardPlace } from '@/lib/chromia/server/services/stockyard-edit-service';
import { prisma } from '@/lib/chromia/db';

/**
 * Everything the Stockyard and Approved Slabs Edit forms open with: the slab
 * as it is saved, and where the Stockyard has it. Null when there is no such
 * slab.
 */
export async function loadSlabEditProps(slabId: string) {
  const [record, baseMaterials, fileNames, batchNos] = await Promise.all([
    loadSlabRecord(slabId),
    loadBaseMaterialNames(),
    loadDesignFileNames(),
    loadRecentBatchNos(),
  ]);
  if (!record) return null;
  const [{ entry, place }, outcomeDated] = await Promise.all([loadStockyardPlace(slabId), loadOutcomeDate(slabId)]);
  // The latest dispatch, while the slab is dispatched: the earliest date
  // Alter From Dispatched may carry (change 12). None once it has moved.
  const dispatch = await prisma.chromiaDispatch.findFirst({
    where: { slabId, slab: { status: 'DISPATCHED' } },
    orderBy: [{ dispatchDate: 'desc' }, { createdAt: 'desc' }],
    select: { dispatchDate: true },
  });

  return {
    record,
    props: {
      slabId: record.id,
      details: {
        productionDate: toDateInput(record.receivedDate),
        batchNo: record.batchNo,
        slabNo: record.slabNo,
        baseMaterial: record.baseMaterial,
        fileName: record.designFileName,
        thicknessCm: record.thicknessCm === null ? '' : String(record.thicknessCm),
        inTime: record.inTime ? toTimeInput(record.inTime) : '',
      },
      qc: {
        grade: record.currentGrade ?? '',
        disposition: record.currentDisposition ?? '',
        remarks: manualRemark(record.remarks, record.currentDisposition) ?? '',
      },
      editable: place !== null,
      outcome: place ?? '',
      outcomeDate: place && place !== 'IN_STOCK' && entry?.releasedAt ? toPlantDateInput(entry.releasedAt) : '',
      stockedOn: stockedOnDay(entry?.stockDate) ?? '',
      // Complete editing (2 Dec 2026): the outcome date a dispatched, approved
      // or cut slab carries — editable whether or not it went through stock.
      eventKind: outcomeDated.kind ?? '',
      eventDate: outcomeDated.date ? toPlantDateInput(outcomeDated.date) : '',
      // The Stock Date is the Production Date (2 Dec 2026): shown, changed with it.
      stockDate: entry ? toDateInput(entry.stockDate) : '',
      dispatchedOn: dispatch ? toPlantDateInput(dispatch.dispatchDate) : '',
      today: stockyardToday(),
      baseMaterials,
      fileNames,
      batchNos,
    },
  };
}
