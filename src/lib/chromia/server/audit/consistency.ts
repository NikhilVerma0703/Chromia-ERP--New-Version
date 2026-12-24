import { ChromiaSlabStatus as SlabStatus, ChromiaStockOutcome as StockOutcome } from '@prisma/client';

import { prisma } from '@/lib/chromia/db';
import { PRODUCTION_PLACES } from '@/lib/chromia/constants/production-places';
import { parseApprovedFilters } from '@/lib/chromia/approved-filters';
import { parseDispatchedFilters } from '@/lib/chromia/dispatched-filters';
import { BOARD_VIEWS, boardRows, CURRENT_VIEWS, parseBoardFilters } from '@/lib/chromia/recalibration-board';
import { currentStatusOf, trimmingStateOf } from '@/lib/chromia/current-status';
import { TRIM_BOARD_VIEWS, trimBoardKpis, trimBoardRows, countedAttempts, movedOn } from '@/lib/chromia/trimming-board';
import { stageOf } from '@/lib/chromia/recalibration-flow';
import { buildTrackingKpis } from '@/lib/chromia/recalibration-kpis';
import { parseSlabFilters } from '@/lib/chromia/slab-filters';
import { parseStockyardFilters } from '@/lib/chromia/stockyard-filters';
import { approvedKpi, listApprovedSlabs } from '@/lib/chromia/server/repositories/approved-repository';
import { loadProductionDashboard } from '@/lib/chromia/server/repositories/dashboard-repository';
import { dispatchedKpis, listDispatchedSlabs } from '@/lib/chromia/server/repositories/dispatch-repository';
import {
  loadRecalibrationBoard,
  searchRecalibrationStates,
} from '@/lib/chromia/server/repositories/recalibration-flow-repository';
import { searchSlabs } from '@/lib/chromia/server/repositories/slab-repository';
import { loadReportCharts } from '@/lib/chromia/server/repositories/report-repository';
import { parseTrendRange, topDesignsWithOthers } from '@/lib/chromia/reports-charts';
import { loadDownloadReport } from '@/lib/chromia/server/repositories/export-repository';
import { plantDayRange } from '@/lib/chromia/plant-time';
import {
  listSentFromStock,
  listStockedSlabs,
  listStockOutcomeRecords,
  stockyardKpis,
} from '@/lib/chromia/server/repositories/stockyard-repository';
import { physicalSlabWhere } from '@/lib/chromia/server/repositories/physical-slabs';
import { listTrimmingRecords, trimmingPlaceSlabIds } from '@/lib/chromia/server/repositories/trimming-repository';
import { countOrders, listOrders, listOrdersInView } from '@/lib/chromia/server/repositories/order-repository';
import { countOrderUnits, orderUnitKey, printingKpiOf, quantityTotal, referenceKey, unitStatusOf } from '@/lib/chromia/orders';

/**
 * THE CHROMIA CONSISTENCY AUDIT (28 Oct 2026, change 10).
 *
 * Reads the database through the very functions the pages render from — the
 * dashboard, Slab Records, Stockyard, Dispatched, Approved Slabs, Recalibration
 * and Recalibration Tracking — and checks that every KPI equals the number of
 * unique slabs in the list it stands for, that the pages agree with each
 * other, and that every slab's status agrees with the records behind it (a
 * dispatched slab has its dispatch, a slab in stock its open stock entry…).
 *
 * Read-only: it writes nothing, so it can be run against any database
 * (scripts/chromia-audit.ts), and the workflow test runs it after every step.
 */

export interface AuditCheck {
  check: string;
  expected: number | string;
  actual: number | string;
  ok: boolean;
}

export async function auditConsistency(now: Date = new Date()): Promise<AuditCheck[]> {
  const checks: AuditCheck[] = [];
  const same = (check: string, expected: number | string, actual: number | string) =>
    checks.push({ check, expected, actual, ok: expected === actual });
  const none = (check: string, offenders: string[]) =>
    checks.push({ check, expected: 'none', actual: offenders.length ? offenders.slice(0, 10).join(', ') : 'none', ok: offenders.length === 0 });

  const [dashboard, yard, inStock, sentDispatch, sentApproved, sentCut, dispatched, dispatchedList, approved, approvedList, records, board, tracking] =
    await Promise.all([
      loadProductionDashboard(null, now),
      stockyardKpis(),
      listStockedSlabs(),
      listStockOutcomeRecords('DISPATCH', parseStockyardFilters({ outcome: 'DISPATCH' })),
      listStockOutcomeRecords('APPROVED', parseStockyardFilters({ outcome: 'APPROVED' })),
      listStockOutcomeRecords('SAMPLE_CUTTING', parseStockyardFilters({ outcome: 'SAMPLE_CUTTING' })),
      dispatchedKpis(now),
      listDispatchedSlabs(parseDispatchedFilters({}), now),
      approvedKpi(),
      listApprovedSlabs(parseApprovedFilters({})),
      searchSlabs(parseSlabFilters({}), { wholeRange: false }),
      loadRecalibrationBoard(parseBoardFilters({}), { page: 1, pageSize: 100_000 }),
      searchRecalibrationStates({ productionDate: null, batchNo: '', slabNo: '', baseMaterial: '', fileName: '' } as never),
    ]);
  const { overall } = dashboard;
  const unique = (ids: string[]) => new Set(ids).size;

  // ── Produced ──────────────────────────────────────────────────────────
  same('Slab Records total = Dashboard Total Produced', overall.produced, records.total);
  same('Palette sums to Total Produced', overall.produced, PRODUCTION_PLACES.reduce((n, p) => n + overall.places[p], 0));

  // ── Reports (change 11) ───────────────────────────────────────────────
  const reports = await loadReportCharts(parseTrendRange({ range: '30d' }, now));
  const slice = (place: string) => reports.distribution.find((s) => s.place === place)?.count ?? -1;
  same('Reports designs add up to Total Produced', overall.produced, reports.designs.reduce((n, d) => n + d.total, 0));
  same('Reports design-wise segments add up to Total Produced', overall.produced, reports.designs.reduce((n, d) => n + PRODUCTION_PLACES.reduce((m, p) => m + d.places[p], 0), 0));
  same('Reports donut Current Stock = Dashboard', overall.currentStock, slice('STOCK'));
  same('Reports donut Dispatched = Dashboard', overall.dispatched, slice('DISPATCHED'));
  same('Reports donut Approved = Dashboard', overall.approved, slice('APPROVED'));
  same('Reports donut Sample Cutting = Dashboard', overall.sampleCutting, slice('SAMPLE_CUTTING'));
  for (const place of PRODUCTION_PLACES) {
    same(`Reports design-wise ${place} = Dashboard palette`, overall.places[place], reports.designs.reduce((n, d) => n + d.places[place], 0));
  }
  // Change 6: the Top 10 and Others are every slab once; the designs are in volume order.
  same('Reports Most Produced: Top 10 + Others = Total Produced', overall.produced, topDesignsWithOthers(reports.designs).reduce((n, b) => n + b.value, 0));
  none(
    'Reports designs are ordered by slabs produced',
    reports.designs.filter((d, i) => i > 0 && d.total > reports.designs[i - 1]!.total).map((d) => d.design),
  );

  // ── Downloads (change 12): over all time, each report is its KPI ──────
  const allTime = plantDayRange('2000-01-01', '2099-12-31');
  const [dlProduction, dlStock, dlDispatch, dlApproved, dlCut, dlRecal, dlTrim] = await Promise.all(
    (['PRODUCTION', 'STOCK', 'DISPATCH', 'APPROVED', 'SAMPLE_CUTTING', 'RECALIBRATION', 'TRIMMING'] as const).map((kind) => loadDownloadReport(kind, allTime)),
  );
  // Change 8: Trimming Slabs is the Dashboard's Trimming place, and its KPI.
  same('Downloads Trimming Slabs = Dashboard Trimming', overall.places.TRIMMING, dlTrim!.rows.length);
  same('Downloads Trimming Slabs KPI = Dashboard Trimming', overall.places.TRIMMING, (await trimmingPlaceSlabIds()).length);
  same('Downloads Complete Production = Total Produced', overall.produced, dlProduction!.rows.length);
  same('Downloads In Stock = Current Stock', overall.currentStock, dlStock!.rows.length);
  same('Downloads Dispatched = Total Dispatched', overall.dispatched, dlDispatch!.rows.length);
  same('Downloads Approved = Total Approved', overall.approved, dlApproved!.rows.length);
  same('Downloads Sample Cutting = Total Sample Cutting', overall.sampleCutting, dlCut!.rows.length);
  for (const report of [dlProduction!, dlStock!, dlDispatch!, dlApproved!, dlCut!, dlRecal!, dlTrim!]) {
    same(`Downloads ${report.kind}: S.No. runs 1…n`, report.rows.map((_, i) => i + 1).join(','), report.rows.map((r) => r[0]).join(','));
  }
  // Columns found by their label (2 Dec 2026: In Stock gained a Stock Date column, so positions moved).
  const stockCol = (label: string) => dlStock!.columns.findIndex((c) => c.label === label);
  none(
    'Downloads In Stock: every Current Status is In Stock',
    dlStock!.rows.filter((r) => r[stockCol('Current Status')] !== 'In Stock').map((r) => String(r[stockCol('Slab No.')])),
  );
  none(
    'Downloads In Stock: every Stock Date is the Production Date',
    dlStock!.rows.filter((r) => r[stockCol('Stock Date')] !== r[stockCol('Production Date')]).map((r) => String(r[stockCol('Slab No.')])),
  );

  // ── Current Stock ─────────────────────────────────────────────────────
  same('Stockyard Current Stock = In Stock Records rows', yard.currentStock, inStock.length);
  same('In Stock Records rows are unique slabs', inStock.length, unique(inStock.map((s) => s.id)));
  same('Dashboard Current Stock = Stockyard Current Stock', overall.currentStock, yard.currentStock);

  // ── Dispatched ────────────────────────────────────────────────────────
  same('Dispatched page KPI = Dispatched records', dispatched.total, dispatchedList.length);
  same('Dispatched records are unique slabs', dispatchedList.length, unique(dispatchedList.map((s) => s.slabId)));
  same('Stockyard Dispatched = Dispatched page', yard.dispatched, dispatched.total);
  same('Stockyard Dispatched = its Stock Outcome list', yard.dispatched, sentDispatch.length);
  same('Dashboard Dispatched = Dispatched page', overall.dispatched, dispatched.total);

  // ── Approved ──────────────────────────────────────────────────────────
  same('Approved Slabs KPI = Approved records', approved, approvedList.length);
  same('Approved records are unique slabs', approvedList.length, unique(approvedList.map((s) => s.slabId)));
  same('Stockyard Approved = Approved Slabs', yard.approved, approved);
  same('Stockyard Approved = its Stock Outcome list', yard.approved, sentApproved.length);
  same('Dashboard Approved = Approved Slabs', overall.approved, approved);

  // ── Sample Cutting ────────────────────────────────────────────────────
  same('Stockyard Sample Cutting = its Stock Outcome list', yard.sampleCutting, sentCut.length);
  same('Dashboard Sample Cutting = Stockyard', overall.sampleCutting, yard.sampleCutting);

  // ── Recalibration: the owner's final definitions (change 5, 2 Dec 2026) ──
  // Each card's number is its rows.
  for (const view of BOARD_VIEWS) {
    same(`Recalibration ${view} KPI = its rows`, board.kpis[view], boardRows(board.states, view).length);
  }
  // Overall: Total Recalibrated counts SLABS once; Sent / Received / Pending count TRANSACTIONS.
  const tripsOf = board.states.flatMap((slab) => slab.trips);
  same('Recalibration Total Recalibrated = slabs with a recalibration record, each once', board.kpis.recalibrated, board.states.filter((slab) => slab.trips.length > 0).length);
  same('Recalibration Total Recalibrated rows are unique slabs', board.kpis.recalibrated, unique(boardRows(board.states, 'recalibrated').map((r) => r.slabId)));
  same('Recalibration Total Sent = every Sent Date (transactions)', board.kpis.sent, tripsOf.filter((t) => t.sentDate).length);
  same('Recalibration Total Received = every Received Date (transactions)', board.kpis.received, tripsOf.filter((t) => t.sentDate && t.receivedDate).length);
  same('Recalibration Pending = Sent − Received', board.kpis.sent - board.kpis.received, board.kpis.pending);
  none('Recalibration Received ≤ Sent', board.kpis.received > board.kpis.sent ? ['more receipts than sends'] : []);
  // Current: Ready, Sent, Received and Rejected — each slab in one of them at most.
  const currentRows = CURRENT_VIEWS.filter((view) => view !== 'available').flatMap((view) => boardRows(board.states, view).map((r) => r.slabId));
  none('Recalibration Current Status counts each slab once', currentRows.filter((id, i) => currentRows.indexOf(id) !== i));
  // Ready = every slab waiting to be sent, any attempt.
  same('Recalibration Ready = slabs waiting to be sent, any attempt', board.kpis.ready, board.states.filter((st) => stageOf(st) === 'AWAITING_SEND').length);
  // Received = back and QC not done: not reprinted (RETURNED), or reprinted and not graded yet.
  const latestOf = (slab: (typeof board.states)[number]) => [...slab.trips].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
  const reprintedAwaitingQc = board.states.filter((slab) => {
    const last = latestOf(slab);
    return Boolean(last?.receivedDate && last.restartedAt) && slab.disposition === null && !slab.writtenOff;
  });
  const backNotReprinted = board.states.filter((slab) => stageOf(slab) === 'RETURNED');
  same('Recalibration Received = back and not reprinted + reprinted awaiting QC', board.kpis.returned, backNotReprinted.length + reprintedAwaitingQc.length);
  none(
    'Recalibration Received holds no slab whose QC is done',
    boardRows(board.states, 'returned').map((r) => board.states.find((s) => s.id === r.slabId)!).filter((slab) => slab.disposition !== null && stageOf(slab) !== 'RETURNED').map((slab) => slab.slabNo ?? slab.id),
  );
  // Available = Received − the received slabs already reprinted.
  same('Recalibration Available = Received − received slabs reprinted', board.kpis.available, board.kpis.returned - reprintedAwaitingQc.length);
  const receivedIds = new Set(boardRows(board.states, 'returned').map((r) => r.slabId));
  none('Recalibration Available slabs are all in Received', boardRows(board.states, 'available').map((r) => r.slabId).filter((id) => !receivedIds.has(id)));
  // Their Current Status (the owner, 7 Dec 2026): Available reads Reprinting
  // Awaiting; the rest of Received — reprinted, QC not done — QC Awaiting.
  const recalLabel = new Map(board.rows.map((r) => [r.slabId, r.current.label]));
  const recalAvailable = new Set(boardRows(board.states, 'available').map((r) => r.slabId));
  none(
    'Recalibration Available rows read Reprinting Awaiting',
    [...recalAvailable].filter((id) => !/Recalibration — Reprinting Awaiting$/.test(recalLabel.get(id) ?? '')).map((id) => `${id}: ${recalLabel.get(id)}`),
  );
  none(
    'Recalibration Received rows already reprinted read QC Awaiting',
    [...receivedIds].filter((id) => !recalAvailable.has(id) && !/Recalibration — QC Awaiting$/.test(recalLabel.get(id) ?? '')).map((id) => `${id}: ${recalLabel.get(id)}`),
  );
  // Rejected Slabs: the Dashboard's Rejected place, slab for slab.
  same('Recalibration Rejected Slabs = Dashboard Rejected place', overall.places.REJECTED, board.kpis.rejected);
  // A slab out now has exactly one attempt out: Sent for Recalibration (slabs) = Pending (sends).
  same('Recalibration Sent now (slabs) = Pending (sends)', board.kpis.out, board.kpis.pending);
  const trackingKpis = buildTrackingKpis(tracking);
  // Tracking's "waiting" is every slab waiting to be sent — Ready, since change 5.
  same('Tracking waiting = Recalibration Ready', board.kpis.ready, trackingKpis.waiting);
  same('Tracking out = Recalibration Pending', board.kpis.pending, trackingKpis.out);

  // ── Dashboard: Total Current Stock's table (7 Nov 2026) ──────────────
  const stockView = await loadProductionDashboard('stock', now);
  same('Dashboard Current Stock table rows = its KPI', overall.currentStock, stockView.stock?.length ?? -1);
  same('Dashboard Current Stock table rows are unique slabs', stockView.stock?.length ?? -1, unique((stockView.stock ?? []).map((s) => s.id)));

  // ── Trimming (7 Nov 2026) ─────────────────────────────────────────────
  // Every slab in the Dashboard's Trimming place has its Trimming record —
  // the QC save opens it — and the table lists each record once.
  const inTrimming = await trimmingPlaceSlabIds();
  same('Trimming records of slabs in Trimming = Dashboard Trimming place', overall.places.TRIMMING, inTrimming.length);
  const trimmingRows = await listTrimmingRecords();
  same('Trimming table rows are unique records', trimmingRows.length, unique(trimmingRows.map((r) => r.id)));
  const trimmingIds = new Set(inTrimming);
  // A slab moved to Trimming after recalibration keeps its trips in the
  // Recalibration history (21 Nov 2026), but is in none of its Current cards.
  none(
    'No Trimming slab is in a Recalibration Current Status card',
    CURRENT_VIEWS.flatMap((view) => boardRows(board.states, view).map((r) => r.slabId)).filter((id) => trimmingIds.has(id)),
  );
  none('No Trimming slab is in the Stockyard', inStock.filter((s) => trimmingIds.has(s.id)).map((s) => s.id));

  // ── Trimming Dashboard (change 7): each card is its rows; Received cumulative, Available a part of it ──
  const trimKpis = trimBoardKpis(trimmingRows);
  for (const view of TRIM_BOARD_VIEWS) same(`Trimming ${view} KPI = its rows`, trimKpis[view], trimBoardRows(trimmingRows, view).length);
  same('Trimming Pending = Sent − Received', trimKpis.sent - trimKpis.received, trimKpis.pending);
  same('Trimming Received rows are unique slabs', trimKpis.returned, unique(trimBoardRows(trimmingRows, 'returned').map((r) => r.recordId)));
  const trimReceived = new Set(trimBoardRows(trimmingRows, 'returned').map((r) => r.recordId));
  none('Trimming Available slabs are all in Received', trimBoardRows(trimmingRows, 'available').map((r) => r.recordId).filter((id) => !trimReceived.has(id)));
  none('Trimming Received (slabs) ≤ Total Received (receipts)', trimKpis.returned > trimKpis.received ? ['more slabs than receipts'] : []);
  // The owner's final definitions (change 5, 2 Dec 2026).
  same('Trimming Total Trimming = slabs with a counted trimming, each once', trimKpis.trimmed, trimmingRows.filter((r) => countedAttempts(r).length > 0).length);
  same('Trimming Total Sent = every Sent Date (transactions)', trimKpis.sent, trimmingRows.flatMap((r) => countedAttempts(r)).filter((a) => a.sentDate).length);
  same('Trimming Total Received = every Received Date (transactions)', trimKpis.received, trimmingRows.flatMap((r) => countedAttempts(r)).filter((a) => a.sentDate && a.receivedDate).length);
  const trimCurrent = (['ready', 'out', 'returned'] as const).flatMap((view) => trimBoardRows(trimmingRows, view).map((r) => r.recordId));
  none('Trimming Current Status counts each slab once', trimCurrent.filter((id, i) => trimCurrent.indexOf(id) !== i));
  same('Trimming Received = back and QC after trimming not done', trimKpis.returned, trimmingRows.filter((r) => !movedOn(r) && (() => { const a = r.attempts[r.attempts.length - 1]; return Boolean(a?.sentDate && a.receivedDate && !a.qcAt); })()).length);
  // Available = Received − reprinted (the owner, 7 Dec 2026): a slab from the
  // line carries its print; one without design printing once its reprint is
  // recorded (reprinted_at).
  const trimById = new Map(trimmingRows.map((r) => [r.id, r]));
  const trimReprinted = [...trimReceived].filter((id) => {
    const record = trimById.get(id)!;
    return record.slabId !== null || record.reprintedAt !== null;
  });
  same('Trimming Available = Received − reprinted', trimKpis.available, trimKpis.returned - trimReprinted.length);
  const trimAvailable = new Set(trimBoardRows(trimmingRows, 'available').map((r) => r.recordId));
  none(
    'Trimming Available rows read Reprinting Awaiting',
    [...trimAvailable].filter((id) => !/^Received from Trimming.* — Reprinting Awaiting$/.test(trimById.get(id)?.status ?? '')).map((id) => `${trimById.get(id)?.slabNo}: ${trimById.get(id)?.status}`),
  );
  none(
    'Trimming Received rows already reprinted read QC Awaiting',
    [...trimReceived].filter((id) => !trimAvailable.has(id) && !/^Received from Trimming.* — QC Awaiting$/.test(trimById.get(id)?.status ?? '')).map((id) => `${trimById.get(id)?.slabNo}: ${trimById.get(id)?.status}`),
  );
  none('No slab that left Trimming is in a Trimming Current Status card', trimCurrent.filter((id) => movedOn(trimmingRows.find((r) => r.id === id)!)));

  // ── One Current Status on every page (change 5): the same words for the same slab ──
  const statusOf = new Map(records.rows.map((s) => [s.id, currentStatusOf(s, s.recalibrations, trimmingStateOf(s.trimming)).label]));
  const bySlabNo = new Map(records.rows.map((s) => [s.slabNo, statusOf.get(s.id)]));
  none(
    'Recalibration rows say the Slab Records Current Status',
    board.rows.filter((r) => statusOf.has(r.slabId) && statusOf.get(r.slabId) !== r.current.label).map((r) => `${r.slabNo}: ${r.current.label} ≠ ${statusOf.get(r.slabId)}`),
  );
  none(
    'Trimming rows say the Slab Records Current Status',
    trimmingRows.filter((r) => r.slabId && statusOf.has(r.slabId) && statusOf.get(r.slabId) !== r.status).map((r) => `${r.slabNo}: ${r.status} ≠ ${statusOf.get(r.slabId!)}`),
  );
  for (const report of [dlProduction!, dlStock!, dlDispatch!, dlApproved!, dlCut!, dlRecal!, dlTrim!]) {
    const slabCol = report.columns.findIndex((c) => c.label === 'Slab No.');
    const statusCol = report.columns.findIndex((c) => c.label === 'Current Status');
    if (slabCol < 0 || statusCol < 0) continue;
    none(
      `Downloads ${report.kind}: Current Status = Slab Records`,
      report.rows.filter((row) => bySlabNo.has(String(row[slabCol])) && bySlabNo.get(String(row[slabCol])) !== row[statusCol]).map((row) => `${row[slabCol]}: ${row[statusCol]}`),
    );
  }

  // ── Every slab's status agrees with its records ───────────────────────
  const slabs = await prisma.chromiaSlab.findMany({
    where: await physicalSlabWhere(),
    select: {
      id: true,
      slabNo: true,
      status: true,
      currentDisposition: true,
      currentGrade: true,
      dispatches: { select: { id: true } },
      sampleCuttings: { select: { id: true } },
      stockEntries: { select: { releasedAt: true, releaseOutcome: true } },
      recalibrations: {
        orderBy: { attemptNumber: 'asc' },
        select: { sentDate: true, receivedDate: true, restartedAt: true, sentTo: true, sentToDate: true, rejectionReason: true },
      },
    },
  });
  const open = (s: (typeof slabs)[number]) => s.stockEntries.filter((e) => e.releasedAt === null).length;
  none('A slab in stock has exactly one open stock entry', slabs.filter((s) => s.status === SlabStatus.IN_STOCK && open(s) !== 1).map((s) => s.slabNo));
  none('A slab not in stock has no open stock entry', slabs.filter((s) => s.status !== SlabStatus.IN_STOCK && open(s) > 0).map((s) => s.slabNo));
  none('A dispatched slab has its dispatch record', slabs.filter((s) => s.status === SlabStatus.DISPATCHED && s.dispatches.length === 0).map((s) => s.slabNo));
  none('A slab with a dispatch record is dispatched', slabs.filter((s) => s.dispatches.length > 0 && s.status !== SlabStatus.DISPATCHED).map((s) => s.slabNo));
  none('A dispatched slab was dispatched once', slabs.filter((s) => s.dispatches.length > 1).map((s) => s.slabNo));
  none('A sample-cut slab has its cut record', slabs.filter((s) => s.status === SlabStatus.SAMPLE_CUT && s.sampleCuttings.length === 0).map((s) => s.slabNo));
  none(
    'An approved slab was approved from stock',
    slabs.filter((s) => s.status === SlabStatus.APPROVED && !s.stockEntries.some((e) => e.releaseOutcome === StockOutcome.APPROVED)).map((s) => s.slabNo),
  );
  none(
    'A stock entry released as Approved belongs to an approved slab',
    slabs.filter((s) => s.status !== SlabStatus.APPROVED && s.stockEntries.some((e) => e.releaseOutcome === StockOutcome.APPROVED)).map((s) => s.slabNo),
  );
  none(
    'A slab out at recalibration has exactly one trip out',
    slabs.filter((s) => s.status === SlabStatus.OUT_FOR_RECALIBRATION && s.recalibrations.filter((t) => t.sentDate && !t.receivedDate).length !== 1).map((s) => s.slabNo),
  );
  none(
    'A slab with a trip out is out at recalibration',
    slabs.filter((s) => s.recalibrations.some((t) => t.sentDate && !t.receivedDate) && s.status !== SlabStatus.OUT_FOR_RECALIBRATION).map((s) => s.slabNo),
  );
  none('A graded slab has a grade', slabs.filter((s) => s.currentDisposition !== null && s.currentGrade === null).map((s) => s.slabNo));
  none(
    // A slab may go to Trimming after recalibration (21 Nov 2026): no trip of it is still open.
    'A Trimming slab is Grade C, with no recalibration trip open and no stock entry',
    slabs
      .filter(
        (s) =>
          s.currentDisposition === 'TRIMMING' &&
          (s.currentGrade !== 'C' || s.recalibrations.some((t) => t.sentDate && !t.receivedDate) || open(s) > 0),
      )
      .map((s) => s.slabNo),
  );

  // SENT TO and Rejected Slabs (1 Dec 2026).
  const lastTrip = (s: (typeof slabs)[number]) => s.recalibrations[s.recalibrations.length - 1];
  none(
    'A rejected slab is Graded C, its latest trip back, rejected with a reason and a date, not reprinted',
    slabs
      .filter((s) => s.currentDisposition === 'REJECTED')
      .filter((s) => {
        const t = lastTrip(s);
        return s.status !== SlabStatus.GRADED || s.currentGrade !== 'C' || open(s) > 0 || !t || t.sentTo !== 'REJECTED' || !t.receivedDate || !t.rejectionReason || !t.sentToDate || t.restartedAt !== null;
      })
      .map((s) => s.slabNo),
  );
  none(
    'A trip SENT TO closed has its date, and only Reject has a reason',
    slabs
      .filter((s) => s.recalibrations.some((t) => (t.sentTo !== null && !t.sentToDate) || (t.rejectionReason !== null) !== (t.sentTo === 'REJECTED')))
      .map((s) => s.slabNo),
  );
  none('No trip SENT TO closed is out at recalibration', slabs.filter((s) => s.recalibrations.some((t) => t.sentTo && t.sentDate && !t.receivedDate)).map((s) => s.slabNo));
  none(
    'No slab dispatched as base material is still in the records',
    slabs.filter((s) => s.recalibrations.some((t) => t.sentTo === 'BASE_MATERIAL')).map((s) => s.slabNo),
  );

  // Sent From Stock (change 11): each slab once, every row editable from the
  // Stockyard, and no row the rack or a QC-direct slab.
  const sentFromStock = await listSentFromStock();
  none(
    'Sent From Stock lists each slab once',
    sentFromStock.map((s) => s.slabNo).filter((no, i, all) => all.indexOf(no) !== i),
  );
  const stockedNow = new Set(inStock.map((s) => s.id));
  none('Sent From Stock lists no slab on the rack', sentFromStock.filter((s) => stockedNow.has(s.id)).map((s) => s.slabNo));
  none(
    'Sent From Stock rows were released from stock by the outcome they show',
    sentFromStock
      .filter((row) => {
        const slab = slabs.find((s) => s.id === row.id);
        const outcome = { DISPATCH: StockOutcome.DISPATCH, APPROVED: StockOutcome.APPROVED, SAMPLE_CUTTING: StockOutcome.SAMPLE_CUTTING }[row.outcome];
        return !slab || !slab.stockEntries.some((e) => e.releaseOutcome === outcome);
      })
      .map((s) => s.slabNo),
  );

  // ── Orders Dashboard: the four KPIs (Printing Status added 2 Dec 2026) ──
  const [orderCounts, allOrders, pendingOrders, completedOrders, printedOrders, notPrintedOrders] = await Promise.all([
    countOrders(),
    listOrders(),
    listOrdersInView('pending'),
    listOrdersInView('completed'),
    listOrdersInView('printed'),
    listOrdersInView('notPrinted'),
  ]);
  // PI-based (the owner, 7 Dec 2026): each PI once, an order with no PI on its own.
  const unitsIn = (rows: typeof allOrders) => new Set(rows.map(orderUnitKey)).size;
  same('Orders: Completed + Pending = every PI (an order without one on its own)', unitsIn(allOrders), orderCounts.completed + orderCounts.pending);
  same('Orders: Completed / Pending = the PI rule over every order', JSON.stringify(countOrderUnits(allOrders)), JSON.stringify({ completed: orderCounts.completed, pending: orderCounts.pending }));
  same('Orders: Completed card = the PIs of its rows', orderCounts.completed, unitsIn(completedOrders));
  same('Orders: Pending card = the PIs of its rows', orderCounts.pending, unitsIn(pendingOrders));
  same('Orders: Completed + Pending lists = every order, each once', allOrders.length, completedOrders.length + pendingOrders.length);
  same('Orders: the cards’ orders without a PI = the orders without one', orderCounts.completedWithoutPi + orderCounts.pendingWithoutPi, allOrders.filter((o) => !o.piId).length);
  same('Orders: Completed card’s order count = its rows', orderCounts.completedOrders, completedOrders.length);
  same('Orders: Pending card’s order count = its rows', orderCounts.pendingOrders, pendingOrders.length);
  const unitsOf = new Map<string, typeof allOrders>();
  for (const order of allOrders) unitsOf.set(orderUnitKey(order), [...(unitsOf.get(orderUnitKey(order)) ?? []), order]);
  none('Orders: a Completed PI has every design delivered', completedOrders.filter((o) => unitStatusOf(unitsOf.get(orderUnitKey(o))!) !== 'COMPLETED').map((o) => o.id));
  none('Orders: a Pending PI has a design not delivered', pendingOrders.filter((o) => unitStatusOf(unitsOf.get(orderUnitKey(o))!) !== 'PENDING').map((o) => o.id));
  none('Orders: every row shows its PI’s status', allOrders.filter((o) => o.unitStatus !== unitStatusOf(unitsOf.get(orderUnitKey(o))!)).map((o) => o.id));
  // The PIs themselves: one S.No. per order, never shared, the counter in step, the PI's customer the order's.
  const pis = await prisma.chromiaOrderPi.findMany({ select: { id: true, customerKey: true, lastSerial: true } });
  const piById = new Map(pis.map((pi) => [pi.id, pi]));
  none('Orders: an order in a PI has its S.No.; one without a PI has none', allOrders.filter((o) => Boolean(o.piId) !== (o.piSerial !== null)).map((o) => o.id));
  none(
    'Orders: S.No. is unique within a PI',
    allOrders.filter((o, i) => o.piId && allOrders.findIndex((x) => x.piId === o.piId && x.piSerial === o.piSerial) !== i).map((o) => o.id),
  );
  none('Orders: a PI’s next S.No. is past every one it gave', allOrders.filter((o) => o.piId && (o.piSerial ?? 0) > (piById.get(o.piId)?.lastSerial ?? -1)).map((o) => o.id));
  none('Orders: an order’s PI is its customer’s', allOrders.filter((o) => o.piId && piById.get(o.piId)?.customerKey !== referenceKey(o.customerName)).map((o) => o.id));
  same('Orders: Printing Completed Slabs = the slabs of its rows', orderCounts.printed, quantityTotal(printedOrders));
  same('Orders: Printing Pending Slabs = the slabs of its rows', orderCounts.notPrinted, quantityTotal(notPrintedOrders));
  same('Orders: Printing Completed + Printing Pending = every order’s slabs', quantityTotal(allOrders), orderCounts.printed + orderCounts.notPrinted);
  same('Orders: Printing Completed + Printing Pending = every order, each once', allOrders.length, printedOrders.length + notPrintedOrders.length);
  none('Orders: Printing Completed rows are by its rule', printedOrders.filter((o) => printingKpiOf(o) !== 'printed').map((o) => o.id));
  none('Orders: Printing Pending rows are by its rule', notPrintedOrders.filter((o) => printingKpiOf(o) !== 'notPrinted').map((o) => o.id));
  none('Orders: every Completed Order is Printing Completed', completedOrders.filter((o) => printingKpiOf(o) !== 'printed').map((o) => o.id));
  // No by default (2 Dec 2026, change 4): never left unset in the database.
  none('Orders: every order has its Printing Completed? — No by default', allOrders.filter((o) => o.printingCompleted === null).map((o) => o.id));

  // Stock Date = Production Date (2 Dec 2026): every stock entry, open or released, of every slab.
  const stockDates = await prisma.chromiaStockEntry.findMany({
    select: { stockDate: true, slab: { select: { slabNo: true, receivedDate: true } } },
  });
  none(
    'Every Stock Date is its slab’s Production Date',
    stockDates.filter((e) => e.stockDate.getTime() !== e.slab.receivedDate.getTime()).map((e) => e.slab.slabNo),
  );

  return checks;
}
