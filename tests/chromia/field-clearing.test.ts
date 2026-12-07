import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseOrderForm } from '@/lib/chromia/orders';
import { stageOf, statusLabel } from '@/lib/chromia/recalibration-flow';
import { tripDatesError } from '@/lib/chromia/trimming';
import { slabRecordEditSchema } from '@/lib/chromia/validation/slab-record';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Every `<Field … htmlFor="x"` that carries `clearable`, by its control id. */
const clearableIds = (source: string) =>
  [...source.matchAll(/<Field clearable\b[\s\S]{0,300}?htmlFor=(?:"([^"]+)"|\{([^}]+)\})/g)].map((m) => m[1] ?? m[2]);

describe('Clear on every editable field of the Edit forms (change 4, 1 Dec 2026)', () => {
  it('Slab Entry (also Slab Records / Rejected Edit): every entry field and Slab Remarks', () => {
    expect(clearableIds(read('src/app/chromia/operator/entry-form.tsx'))).toEqual([
      'dateFieldName', 'batchNo', 'slabNo', 'baseMaterial', 'fileName', 'thicknessCm', 'inTime', 'slabRemarks',
    ]);
    expect(clearableIds(read('src/app/chromia/slabs/new/qc-section.tsx'))).toEqual(['grade', 'disposition', 'recalibrationReason', 'slabRemarks']);
  });

  it('Recalibration: the Send / Receive dates, every detail, the reason and remarks — and each date of a trip already back', () => {
    const form = read('src/app/chromia/recalibrations/[slabId]/slab-form.tsx');
    expect(clearableIds(form)).toEqual([
      'sentDate', 'receivedDate', 'productionDate', 'batchNo', 'slabNo', 'baseMaterial', 'fileName', 'thicknessCm', 'inTime', 'recalibrationReason', 'slabRemarks',
    ]);
    expect(form).toContain('<ClearButton compact target={`trip_${trip.attemptNumber}_sent`}');
    expect(form).toContain('<ClearButton compact target={`trip_${trip.attemptNumber}_received`}');
  });

  it('Stockyard / Dispatched / Approved, Trimming and Orders', () => {
    expect(clearableIds(read('src/app/chromia/stockyard/slab-edit-form.tsx'))).toEqual([
      'productionDate', 'batchNo', 'slabNo', 'baseMaterial', 'fileName', 'thicknessCm', 'inTime', 'slabRemarks', 'alterDate', 'outcomeDate',
    ]);
    expect(clearableIds(read('src/app/chromia/trimming/[id]/trimming-form.tsx'))).toEqual([
      'trimChoice', 'trimFrom', 'trimTo', 'sentDate', 'receivedDate', 'productionDate', 'batchNo', 'slabNo', 'baseMaterial', 'fileName', 'thicknessCm', 'inTime', 'slabRemarks',
    ]);
    expect(clearableIds(read('src/app/chromia/orders/order-form.tsx'))).toEqual([
      // Customer Name, then PI/Reference Number (7 Dec 2026, change 2); its S.No. is given, not typed — no Clear.
      'customerName', 'piNumber', 'requestedBy', 'designName', 'baseMaterialName', 'printingFileName', 'quantity', 'thickness', 'finishing',
      // Printing Completed? is Yes or No, No by default (2 Dec 2026, change 4): no Clear — choose No.
      'requestedDeliveryDate', 'actualDeliveryDate', 'personInCharge', 'remarks',
    ]);
    expect(read('src/app/chromia/orders/order-form.tsx')).toContain('Remove Saved Photo');
  });

  it('the button: a 44 px touch target (36 px beside a table row’s date), emptying the control as typing would', () => {
    const button = read('src/components/chromia/ui/clear-button.tsx');
    expect(button).toContain("compact ? 'border-line surface hover:border-status-waste h-9 min-w-9 border' : 'h-11 min-w-11 px-2 max-lg:p-0'");
    expect(button).toContain('touch-manipulation');
    expect(button).toContain("element.dispatchEvent(new Event('input', { bubbles: true }))");
    expect(button).toContain("element.dispatchEvent(new Event('change', { bubbles: true }))");
    expect(read('src/components/chromia/ui/index.tsx')).toContain('{clearable && htmlFor ? <ClearButton target={htmlFor}');
  });
});

describe('an emptied field is saved empty — or, if required, refused', () => {
  const base = { slabId: '00000000-0000-4000-8000-000000000000', receivedDate: '2026-12-01', batchNo: 'B1', slabNo: '1', baseMaterial: 'M', fileName: 'F' };

  it('Slab details: Thickness, In-time and Slab Remarks empty → nothing (null); the five required fields refused empty', () => {
    const parsed = slabRecordEditSchema.parse({ ...base, thicknessCm: '', inTime: '', remarks: '' });
    expect([parsed.thicknessCm, parsed.inTime, parsed.remarks]).toEqual([undefined, undefined, undefined]);
    for (const key of ['receivedDate', 'batchNo', 'slabNo', 'baseMaterial', 'fileName'] as const) {
      expect(slabRecordEditSchema.safeParse({ ...base, [key]: '' }).success).toBe(false);
    }
    expect(read('src/lib/chromia/server/services/slab-record-service.ts')).toContain('remarks: input.remarks ?? null');
  });

  it('Orders: every field but the Customer Name may be emptied, each stored as null — Printing Completed? as No', () => {
    const parsed = parseOrderForm({ customerName: 'C' });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const { customerName, printingCompleted, ...rest } = parsed.values;
      expect(customerName).toBe('C');
      // No by default (2 Dec 2026, change 4).
      expect(printingCompleted).toBe(false);
      expect(Object.values(rest).every((v) => v === null)).toBe(true);
    }
    expect(parseOrderForm({ customerName: '' }).ok).toBe(false);
  });

  it('Trimming: both dates empty is allowed; the Received Date alone is not', () => {
    expect(tripDatesError('', '', '2026-12-01')).toBeNull();
    expect(tripDatesError('2026-11-30', '', '2026-12-01')).toBeNull();
    expect(tripDatesError('', '2026-11-30', '2026-12-01')).toMatch(/Sent Date before/);
  });
});

describe('the clears the server undoes (change 4)', () => {
  const service = read('src/lib/chromia/server/services/recalibration-flow-service.ts');
  const action = read('src/lib/chromia/server/actions/recalibration-flow.ts');

  it('a trip date cleared puts the slab back where it was: Received → out again; Sent → Ready, the attempt given back', () => {
    // The board reads the result as it reads any trip.
    const out = { disposition: 'RECALIBRATION', writtenOff: false, trips: [{ attemptNumber: 1, sentDate: new Date('2026-11-20'), receivedDate: null, restartedAt: null }] };
    expect([stageOf(out), statusLabel(out)]).toEqual(['OUT', 'Sent for 1st Time Recalibration']);
    const waiting = { ...out, trips: [{ attemptNumber: 1, sentDate: null, receivedDate: null, restartedAt: null }] };
    expect(stageOf(waiting)).toBe('AWAITING_SEND');
    expect(service).toMatch(/clear\.sent\s+\? \{ sentDate: null, receivedDate: null, status: RecalibrationStatus\.PENDING_DISPATCH/);
    expect(service).toContain('recalibrationCount: attemptNumber - 1');
    expect(service).toContain(': { receivedDate: null, status: RecalibrationStatus.SENT, turnaroundDays: null, receivedById: null }');
  });

  it('only the latest trip, and only while the slab has not moved on; a CORRECTION event says what was cleared', () => {
    expect(service).toContain('only the latest trip\'s dates can be cleared');
    expect(service).toContain('if (trip.restartedAt || trip.sentTo || slab.status === SlabStatus.WASTE)');
    expect(service).toMatch(/eventType: SlabEventType\.CORRECTION,[\s\S]{0,200}cleared — entered by mistake/);
    expect(action).toContain('clear its Received Date too to undo the send');
    expect(action).toContain("const clearCurrentSend = sent === '' && received === '' && get('initialSentDate') !== '' && now.stage === 'OUT';");
  });

  it('a QC Grade cleared on the Edit path undoes the QC (In-Processing), refused where the grade is not this pass’s own', () => {
    const operator = read('src/lib/chromia/server/actions/operator.ts');
    expect(operator).toContain("const clearQc = qcMode === 'correct' && slabId !== '' && grade === '' && text(formData, 'initialGrade') !== '';");
    expect(operator).toMatch(/if \(refusal\) return \{ fieldErrors: \{ grade: \[refusal\] \} \};/);
    const qc = read('src/lib/chromia/server/services/intake-outcome-service.ts');
    expect(qc).toContain('withTransaction(undefined, (tx) => resetSlabQcForCorrection(slabId, userId, tx))');
    for (const refusal of ['back from recalibration', 'is in Trimming', 'is a Rejected Slab']) expect(qc).toContain(refusal);
    expect(read('src/app/chromia/operator/entry-form.tsx')).toContain("optional={qc.mode === 'grade' || qc.mode === 'correct'}");
  });

  it('Trimming: a Received Date cleared gives back the thickness it set; not once graded; From → To only before the receipt', () => {
    const trimming = read('src/lib/chromia/server/services/trimming-service.ts');
    expect(trimming).toContain('if (receiptCleared && record.qcAt)');
    expect(trimming).toContain('currentThicknessMm: fromMm');
    expect(trimming).toContain('clear its Received Date first, then From → To');
  });

  it('Orders: Remove Saved Photo deletes the photo and saves the order without one — the operator’s Delivery Status included', () => {
    const orders = read('src/lib/chromia/server/actions/orders.ts');
    expect(orders).toContain("const removing = !pair && text('removePhoto') === '1'");
    expect(orders).toContain('photoRemoved = { photoOriginalId: null, photoEditedId: null };');
  });
});
