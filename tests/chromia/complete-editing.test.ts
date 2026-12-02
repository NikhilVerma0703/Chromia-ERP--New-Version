import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { OUTCOME_DATE_LABELS } from '@/lib/chromia/constants/stock-outcomes';
import { qcCorrectionRefusal } from '@/lib/chromia/qc-correction';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('Complete editing — outcome dates (change 2, 2 Dec 2026)', () => {
  it('names each outcome’s date', () => {
    expect(OUTCOME_DATE_LABELS).toEqual({ DISPATCH: 'Dispatch Date', APPROVED: 'Approved Date', SAMPLE_CUTTING: 'Sample Cutting Date' });
  });

  it('a date is moved on every record that carries it, through stock or not, between Production Date and today', () => {
    const service = read('src/lib/chromia/server/services/stockyard-edit-service.ts');
    const fn = service.slice(service.indexOf('export async function correctOutcomeDate('));
    expect(fn).toMatch(/tx\.chromiaDispatch\.update\(\{ where: \{ id: slab\.dispatches\[0\]\.id \}, data: \{ dispatchDate: input\.date \} \}\)/);
    expect(fn).toMatch(/tx\.chromiaSampleCutting\.update\(\{ where: \{ id: slab\.sampleCuttings\[0\]\.id \}, data: \{ cutDate: input\.date \} \}\)/);
    expect(fn).toMatch(/if \(released\) await tx\.chromiaStockEntry\.update\(\{ where: \{ id: released\.id \}, data: \{ releasedAt: input\.date \} \}\)/);
    expect(fn).toMatch(/if \(on < producedOn\)/);
    expect(fn).toMatch(/if \(on > toPlantDateInput\(new Date\(\)\)\)/);
    expect(fn).toMatch(/eventType: SlabEventType\.CORRECTION/);
    // The Stockyard's same-outcome date change is the same correction.
    expect(service).toMatch(/return correctOutcomeDate\(\{ slabId: slab\.id, date: input\.date as Date \}, userId\);/);
  });

  it('the Dispatched, Approved and Stockyard Edit forms offer the outcome date; the Stock Date is shown with its rule', () => {
    const form = read('src/app/chromia/stockyard/slab-edit-form.tsx');
    expect(form).toMatch(/\{props\.eventKind && !\(props\.form === 'stockyard' && props\.editable\) \? \(/);
    expect(form).toMatch(/name="eventDate"\n\s+type="date"\n\s+required\n\s+min=\{d\.productionDate \|\| undefined\}\n\s+max=\{props\.today\}/);
    expect(form).toMatch(/label="Stock Date" htmlFor="shown-stockDate" hint="Always the Production Date/);
    const action = read('src/lib/chromia/server/actions/stockyard-edit.ts');
    expect(action).toMatch(/const eventChanged = formData\.has\('eventDate'\) && eventDay !== get\('initialEventDate'\);/);
    expect(action).toMatch(/await correctOutcomeDate\(\{ slabId, date: eventDate \}, user\.id\);/);
  });
});

describe('Complete editing — Slab Records outcomes (change 2, 2 Dec 2026)', () => {
  const base = { slabNo: '1', currentDisposition: 'DISPATCH', decidedDisposition: 'STOCK', hasDispatch: true };

  it('a dispatched, approved or cut slab’s QC may be changed; only a write-off stays refused', () => {
    for (const status of ['DISPATCHED', 'APPROVED', 'SAMPLE_CUT', 'IN_STOCK', 'GRADED']) {
      expect(qcCorrectionRefusal({ ...base, status }), status).toBeNull();
    }
    expect(qcCorrectionRefusal({ ...base, status: 'WASTE' })?.reason).toBe('WRITTEN_OFF');
  });

  it('a change undoes this pass’s dispatch and cut, and names them in the history', () => {
    const service = read('src/lib/chromia/server/services/intake-outcome-service.ts');
    expect(service).toMatch(/await tx\.chromiaDispatch\.deleteMany\(\{ where: thisPass \}\);/);
    expect(service).toMatch(/; dispatch of \$\{toPlantDateInput\(d\.dispatchDate\)\} undone/);
    expect(service).toMatch(/; sample cutting of \$\{toPlantDateInput\(c\.cutDate\)\} undone/);
  });

  it('the Edit page shows the QC’s own outcome, what a change would undo, and the Outcome after QC', () => {
    const page = read('src/app/chromia/operator/page.tsx');
    expect(page).toMatch(/const movedOn = selected !== null && \['DISPATCHED', 'APPROVED', 'SAMPLE_CUT'\]\.includes\(selected\.status\);/);
    expect(page).toMatch(/Changing the grade or outcome below undoes that and records the new outcome/);
    expect(page).toMatch(/afterQc=\{afterQc \? \{ \.\.\.afterQc, today: stockyardToday\(\) \} : undefined\}/);
    const form = read('src/app/chromia/operator/entry-form.tsx');
    expect(form).toMatch(/<SectionCard title="Outcome after QC" accent="brand">/);
    expect(form).toMatch(/name="afterDate"\n\s+type="date"\n\s+min=\{productionDate \|\| undefined\}\n\s+max=\{afterQc\.today\}/);
  });

  it('the save checks everything first: one of QC or Outcome after QC per save, dates within Production Date and today', () => {
    const action = read('src/lib/chromia/server/actions/operator.ts');
    const before = action.slice(0, action.indexOf('// ── 2. The entry'));
    expect(before).toMatch(/if \(qc \|\| clearQc\) \{\n\s+return \{ fieldErrors: \{ afterOutcome: \['Change the QC Report or the Outcome after QC/);
    expect(before).toMatch(/if \(afterDay > stockyardToday\(\)\) return \{ fieldErrors: \{ afterDate: \['The date cannot be in the future'\] \} \};/);
    expect(before).toMatch(/afterDay < productionDay\) return \{ fieldErrors: \{ afterDate: \['The date cannot be before the slab’s Production Date'\] \} \};/);
    expect(action).toMatch(/await correctStockOutcome\(\{ slabId, outcome: afterOutcome as StockyardPlace, date: afterDate \}, user\.id\);/);
    expect(action).toMatch(/await correctOutcomeDate\(\{ slabId, date: afterDate as Date \}, user\.id\);/);
  });
});
