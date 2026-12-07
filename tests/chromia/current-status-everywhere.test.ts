import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { currentStatusOf, QC_AWAITING } from '@/lib/chromia/current-status';
import type { Trip } from '@/lib/chromia/recalibration-flow';
import type { TrimmingState } from '@/lib/chromia/trimming';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const d = (day: string) => new Date(`${day}T00:00:00Z`);
const trip = (n: number, sent?: string, received?: string, restarted?: string, sentTo?: string): Trip => ({
  attemptNumber: n,
  sentDate: sent ? d(sent) : null,
  receivedDate: received ? d(received) : null,
  restartedAt: restarted ? d(restarted) : null,
  sentTo: sentTo ?? null,
});
const slab = (status: string, disposition: string | null = null, grade: string | null = null) => ({ status, currentDisposition: disposition, currentGrade: grade });
const trimming = (patch: Partial<TrimmingState> = {}): TrimmingState => ({
  trimFromMm: null, trimToMm: null, sentDate: null, receivedDate: null, qcGrade: null, qcDisposition: null, ...patch,
});
const label = (...args: Parameters<typeof currentStatusOf>) => currentStatusOf(...args).label;

describe('Current Status — the slab’s latest valid workflow state (change 5, 1 Dec 2026)', () => {
  it('initial production: entered, QC awaiting; then where QC put it', () => {
    expect(label(slab('IN_PROCESS'), [])).toBe(QC_AWAITING);
    expect(label(slab('IN_STOCK', 'STOCK', 'A'), [])).toBe('In Stock');
    expect(label(slab('DISPATCHED', 'DISPATCH', 'A'), [])).toBe('Dispatched');
    expect(label(slab('APPROVED', 'STOCK', 'A'), [])).toBe('Approved');
    expect(label(slab('SAMPLE_CUT', 'SAMPLE_CUTTING', 'B'), [])).toBe('Sample Cutting');
  });

  it('recalibration, 1st to 5th attempt: ready, sent, received (reprinting awaiting), reprinted (QC awaiting), needed again', () => {
    expect(label(slab('GRADED', 'RECALIBRATION', 'C'), [trip(1)])).toBe('Ready for Recalibration');
    expect(label(slab('OUT_FOR_RECALIBRATION', 'RECALIBRATION', 'C'), [trip(1, '2026-11-01')])).toBe('Sent for 1st Time Recalibration');
    expect(label(slab('RECEIVED_FROM_RECALIBRATION', 'RECALIBRATION', 'C'), [trip(1, '2026-11-01', '2026-11-05')])).toBe(
      'Received from the 1st Time Recalibration — Reprinting Awaiting',
    );
    // The example asked for: back from the 1st, reprinted, its QC not yet given.
    expect(label(slab('IN_PROCESS'), [trip(1, '2026-11-01', '2026-11-05', '2026-11-06')])).toBe('Received from the 1st Time Recalibration — QC Awaiting');
    expect(label(slab('GRADED', 'RECALIBRATION', 'C'), [trip(1, '2026-11-01', '2026-11-05', '2026-11-06'), trip(2)])).toBe('Need 2nd Time Recalibration');
    const four = [1, 2, 3, 4].map((n) => trip(n, `2026-10-0${n}`, `2026-10-1${n}`, `2026-10-2${n}`));
    expect(label(slab('OUT_FOR_RECALIBRATION', 'RECALIBRATION', 'C'), [...four, trip(5, '2026-11-01')])).toBe('Sent for 5th Time Recalibration');
    expect(label(slab('IN_PROCESS'), [...four, trip(5, '2026-11-01', '2026-11-05', '2026-11-06')])).toBe('Received from the 5th Time Recalibration — QC Awaiting');
    expect(label(slab('WASTE', 'RECALIBRATION', 'C'), [...four, trip(5, '2026-11-01', '2026-11-05', '2026-11-06')])).toBe('Written Off / Waste');
  });

  it('history never overrides the latest state: cleared from recalibration, then stocked, dispatched or approved', () => {
    const back = [trip(1, '2026-11-01', '2026-11-05', '2026-11-06')];
    expect(label(slab('IN_STOCK', 'STOCK', 'A'), back)).toBe('In Stock');
    expect(label(slab('DISPATCHED', 'DISPATCH', 'A'), back)).toBe('Dispatched');
    expect(label(slab('APPROVED', 'STOCK', 'A'), back)).toBe('Approved');
    expect(label(slab('SAMPLE_CUT', 'SAMPLE_CUTTING', 'B'), back)).toBe('Sample Cutting');
  });

  it('Trimming: the trimming record’s own stage, whether reached from Slab Entry, after recalibration or by SENT TO', () => {
    const inTrimming = slab('GRADED', 'TRIMMING', 'C');
    expect(label(inTrimming, [], trimming())).toBe('Ready for Trimming');
    expect(label(inTrimming, [], trimming({ trimFromMm: 30, trimToMm: 20 }))).toBe('Ready for Trimming — 3 cm → 2 cm');
    expect(label(inTrimming, [], trimming({ sentDate: d('2026-11-01') }))).toBe('Sent for Trimming');
    expect(label(inTrimming, [], trimming({ sentDate: d('2026-11-01'), receivedDate: d('2026-11-02') }))).toBe('Received from Trimming — QC Awaiting');
    expect(label(inTrimming, [trip(1, '2026-11-01', '2026-11-05', '2026-11-06')], trimming())).toBe('Ready for Trimming');
    expect(label(inTrimming, [trip(1, undefined, undefined, undefined, 'TRIMMING')], trimming())).toBe('Ready for Trimming');
    // Graded after trimming: where the slab is now, not "Trimmed".
    expect(label(slab('IN_STOCK', 'STOCK', 'A'), [], trimming({ qcGrade: 'A', qcDisposition: 'STOCK' }))).toBe('In Stock');
  });

  it('Rejected Slabs', () => {
    expect(label(slab('GRADED', 'REJECTED', 'C'), [trip(1, '2026-11-01', '2026-11-05', undefined, 'REJECTED')])).toBe('Rejected Slab');
  });
});

describe('one rule, every page (change 5)', () => {
  it('every Current Status column and Download reads currentStatusOf — none keeps its own', () => {
    expect(read('src/app/chromia/slabs/page.tsx')).toContain('currentStatusOf(slab, slab.recalibrations, trimmingStateOf(slab.trimming))');
    expect(read('src/app/chromia/recalibrations/page.tsx')).toContain('{row.current.label}');
    expect(read('src/lib/chromia/server/repositories/recalibration-flow-repository.ts')).toContain(
      'current: currentStatusOf(slab, slab.recalibrations, trimmingStateOf(slab.trimming))',
    );
    expect(read('src/app/chromia/recalibration-tracking/page.tsx')).toContain('{record.current.label}');
    expect(read('src/app/chromia/recalibrations/[slabId]/page.tsx')).toContain('description={currentStatusOf(record, state.trips, record.trimming).label}');
    expect(read('src/lib/chromia/server/repositories/trimming-repository.ts')).toContain(
      'status: slab ? currentStatusOf(slab, slab.recalibrations, state).label : trimmingStatus(state)',
    );
    const exports = read('src/lib/chromia/server/repositories/export-repository.ts');
    expect(exports).toContain('currentStatus: currentStatusOf(slab, trips, trimmingStateOf(slab.trimming)).label');
    expect(exports.match(/currentStatus:/g)).toHaveLength(1);
    expect(read('src/app/chromia/dashboard/page.tsx')).toContain('return currentStatusOf(row, row.trips).label;');
  });
});
