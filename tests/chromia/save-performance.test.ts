import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { safeReturnPath } from '@/lib/chromia/return-to';
import { activeLocationId, forgetLocations } from '@/lib/chromia/server/repositories/locations';
import type { ChromiaDb } from '@/lib/chromia/db';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('Save and update performance (change 6, 1 Dec 2026)', () => {
  describe('back to the list in the save’s own round trip', () => {
    it('follows only a path inside Chromia', () => {
      for (const ok of ['/chromia/recalibrations', '/chromia/stockyard?view=stock&page=2', '/chromia/operator?slab=abc', '/chromia']) {
        expect(safeReturnPath(ok)).toBe(ok);
      }
      for (const bad of ['', 'https://example.com', '//example.com/chromia', '/chromiax', '/api/chromia/exports', '/chromia\\..\\x', '/chromia/a b', 'chromia/slabs', null, undefined, 42]) {
        expect(safeReturnPath(bad)).toBeNull();
      }
    });

    const forms: [string, RegExp][] = [
      ['src/app/chromia/recalibrations/[slabId]/slab-form.tsx', /name="returnTo" value=\{APP_ROUTES\.recalibrations\}/],
      ['src/app/chromia/stockyard/slab-edit-form.tsx', /name="returnTo" value=\{props\.returnTo\}/],
      ['src/app/chromia/trimming/[id]/trimming-form.tsx', /name="returnTo" value=\{APP_ROUTES\.trimming\}/],
      ['src/app/chromia/operator/entry-form.tsx', /\{isEditing \? <input type="hidden" name="returnTo" value=\{returnTarget\(back\)\} \/> : null\}/],
      ['src/app/chromia/orders/order-form.tsx', /\{editing \? <input type="hidden" name="returnTo" value=\{APP_ROUTES\.orders\} \/> : null\}/],
      ['src/app/chromia/approved/[slabId]/photo-capture.tsx', /fd\.set\('returnTo', APP_ROUTES\.approved\)/],
    ];
    it.each(forms)('%s sends where it returns to', (path, pattern) => {
      expect(read(path)).toMatch(pattern);
    });

    it('each action redirects only after a fully successful save — refusals keep their state', () => {
      const tails: [string, RegExp][] = [
        ['src/lib/chromia/server/actions/recalibration-flow.ts', /revalidatePath\(APP_ROUTES\.operator\);\n[^\n]*\n  returnAfterSave\(formData\);\n  return \{ savedAt: Date\.now\(\), saved \};\n\}/],
        ['src/lib/chromia/server/actions/stockyard-edit.ts', /  refresh\(\);\n[^\n]*\n  returnAfterSave\(formData\);\n  return \{ savedAt: Date\.now\(\), saved \};\n\}/],
        ['src/lib/chromia/server/actions/trimming.ts', /  refresh\(\);\n[^\n]*\n  returnAfterSave\(formData\);\n  return \{ savedAt: Date\.now\(\), saved \};\n\}/],
        ['src/lib/chromia/server/actions/approved.ts', /returnAfterSave\(formData\);\n  return \{ savedAt: Date\.now\(\) \};/],
        ['src/lib/chromia/server/actions/orders.ts', /returnAfterSave\(formData\);\n  return \{\n?\s*savedAt: Date\.now\(\),/],
      ];
      for (const [path, pattern] of tails) expect(read(path), path).toMatch(pattern);
      // Slab Entry: the three successful ends of the save; never where only the QC failed.
      const operator = read('src/lib/chromia/server/actions/operator.ts');
      expect(operator.match(/returnAfterSave\(formData\);\n\s+return \{ savedSlabNo, savedSlabId, savedAt: Date\.now\(\) \};/g)).toHaveLength(3);
      expect(operator).not.toMatch(/returnAfterSave\(formData\);\n\s+return \{[^}]*qcFailed/);
    });
  });

  describe('one submission at a time', () => {
    const guarded = [
      'src/app/chromia/dispatch/alter-from-dispatched-form.tsx',
      'src/app/chromia/import/delete-import-button.tsx',
      'src/app/chromia/import/import-form.tsx',
      'src/app/chromia/operator/entry-form.tsx',
      'src/app/chromia/orders/delete-order-button.tsx',
      'src/app/chromia/recalibrations/sent-to-form.tsx',
      'src/app/chromia/recalibrations/[slabId]/slab-form.tsx',
      'src/app/chromia/stockyard/slab-edit-form.tsx',
      'src/app/chromia/stockyard/stock-outcome-form.tsx',
      'src/app/chromia/trimming/delete-trimming-button.tsx',
      'src/app/chromia/trimming/without-printing-form.tsx',
      'src/app/chromia/trimming/[id]/trimming-form.tsx',
      'src/components/chromia/ui/delete-slab-button.tsx',
    ];
    it.each(guarded)('%s drops a second submit while the first is in flight', (path) => {
      const source = read(path);
      expect(source).toMatch(/const guard = useSubmitGuard\([^)]+\);/);
      expect(source).toMatch(/<form [^>]*onSubmit=\{guard\}/);
    });

    it('the forms that prepare a photo first are locked from the first tap', () => {
      for (const path of ['src/app/chromia/orders/order-form.tsx', 'src/app/chromia/approved/[slabId]/photo-capture.tsx']) {
        const source = read(path);
        expect(source, path).toMatch(/if \(preparingRef\.current \|\| busy\) return;\n\s+preparingRef\.current = true;/);
        expect(source, path).toMatch(/const busy = preparing \|\|/);
      }
    });

    it('Attendance saves one at a time', () => {
      const source = read('src/components/attendance/AttendanceClient.tsx');
      for (const name of ['saveRow', 'markOutRow', 'markOutLastNight']) {
        expect(source).toMatch(new RegExp(`const ${name} = oneAtATime\\(async`));
      }
    });
  });

  describe('fewer database round trips', () => {
    afterEach(() => forgetLocations());

    it('a location is asked for once, then remembered; a missing one is never remembered', async () => {
      let asked = 0;
      let rows: Record<string, { id: string } | null> = { STOCK_RACK: { id: 'rack-1' }, YARD: null };
      const db = {
        chromiaLocation: {
          findFirst: async ({ where }: { where: { type: string; isActive: boolean } }) => {
            asked += 1;
            expect(where.isActive).toBe(true);
            return rows[where.type] ?? null;
          },
        },
      } as unknown as ChromiaDb;
      expect(await activeLocationId('STOCK_RACK', db)).toBe('rack-1');
      expect(await activeLocationId('STOCK_RACK', db)).toBe('rack-1');
      expect(asked).toBe(1);
      expect(await activeLocationId('YARD', db)).toBeNull();
      rows = { ...rows, YARD: { id: 'yard-1' } };
      expect(await activeLocationId('YARD', db)).toBe('yard-1');
      expect(asked).toBe(3);
    });

    it('the save services read locations through it', () => {
      for (const path of ['src/lib/chromia/server/services/disposition-service.ts', 'src/lib/chromia/server/services/recalibration-flow-service.ts']) {
        const source = read(path);
        expect(source, path).not.toMatch(/chromiaLocation\.findFirst/);
        expect(source, path).toMatch(/activeLocationId\(/);
      }
    });

    it('the Recalibration page reads its board once when nothing is filtered', () => {
      const repo = read('src/lib/chromia/server/repositories/recalibration-flow-repository.ts');
      expect(repo).toMatch(/Object\.keys\(where\)\.length === 0\n\s+\? await boardStates\(\{\}\)\.then\(\(states\) => \[states, states\] as const\)/);
    });
  });

  it('back from recalibration, a save with the In-time box empty keeps the last pass’s In-time', () => {
    const action = read('src/lib/chromia/server/actions/recalibration-flow.ts');
    expect(action).toMatch(/const keepInTime = now\.stage === 'RETURNED' && !parsed\.data\.inTime;/);
    expect(action).toMatch(/cycles: \{ orderBy: \{ cycleNumber: 'desc' \}, take: 1, select: \{ inTime: true \} \}/);
  });
});
