import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * THE BAY, PICKED IN THE FINISHED GOODS TABLE (owner, 29 Dec 2026).
 *
 * The Chromia Incharge presses a slab's bay, picks another or --No bay--, and it
 * is saved: no Edit, no Save. Nobody else has it, no other column has it, and the
 * bay it writes is the slab's one record, the one every screen reads.
 */
const h = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  slabs: new Map<number, { bayNumber: string | null; frameNumber: string | null; status: string }>(),
  updates: [] as { where: unknown; data: Record<string, unknown> }[],
  events: [] as Record<string, unknown>[],
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    finishedSlab: {
      findUnique: async ({ where }: { where: { slabNumber: number } }) => { const s = h.slabs.get(where.slabNumber); return s ? { ...s } : null; },
      update: async (q: { where: { slabNumber: number }; data: Record<string, unknown> }) => { h.updates.push(q); Object.assign(h.slabs.get(q.where.slabNumber)!, q.data); },
    },
    slabEvent: { create: async ({ data }: { data: Record<string, unknown> }) => { h.events.push(data); } },
  },
}));
vi.mock('@/lib/rbac', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  currentUser: async () => h.user,
  currentRole: async () => String(h.user?.role ?? ''),
}));

import { POST } from '@/app/api/inventory/location/route';
import { mayPickBay } from '@/lib/inventory/accessRules';
import { BAY_PICK_NO_ANSWER, bayPickChoices, bayPickFailure, bayPickNote, bayPickSentence } from '@/lib/inventory/bayPick';
import { ROLE_RANK } from '@/lib/roles';

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const login = (role: string) => ({ id: role, name: `A ${role}`, email: 'x@local', role, branch: 'SHOP_FLOOR', altRole: null, altBranch: null });
const pick = (slab: number, bay: string | null) => POST(new Request('http://localhost/api/inventory/location', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slabs: [slab], bay }),
}));

beforeEach(() => {
  h.user = login('CHROMIA_INCHARGE'); h.updates.length = 0; h.events.length = 0;
  h.slabs.clear(); h.slabs.set(945001, { bayNumber: 'Bay 3', frameNumber: 'F2', status: 'AVAILABLE' });
});

describe('the list', () => {
  it('offers the owner’s six choices, in the owner’s order', () => {
    for (const bay of ['Bay 1', 'Bay 3', 'Bay 5', null, undefined, '']) {
      expect(bayPickChoices(bay).map((c) => c.label)).toEqual(['Bay 1', 'Bay 2', 'Bay 3', 'Bay 4', 'Bay 5', '--No bay--']);
    }
    expect(bayPickChoices(null).at(-1)).toEqual({ value: '', label: '--No bay--' });
  });
  it('stands on an older spelling without offering it, so that picking Bay 1 is a change', () => {
    const c = bayPickChoices('B-3');
    expect(c[0]).toEqual({ value: 'B-3', label: 'B-3', hidden: true });
    expect(c.filter((x) => !x.hidden)).toHaveLength(6);
  });
});

describe('who has it', () => {
  it('is the Chromia Incharge and no other role, an admin included', () => {
    for (const role of [...Object.keys(ROLE_RANK), '']) for (const branch of ['SHOP_FLOOR', 'OFFICE', 'FABRICATION']) {
      expect(mayPickBay({ role, branch, fgView: true }), `${role}@${branch}`).toBe(role === 'CHROMIA_INCHARGE');
    }
    for (const nobody of [null, undefined, {}]) expect(mayPickBay(nobody)).toBe(false);
  });
  it('is refused to the Chromia operator by the server too, and nothing is written', async () => {
    for (const user of [login('CHROMIA'), login('ROBO'), null]) {
      h.user = user;
      expect([401, 403]).toContain((await pick(945001, 'Bay 4')).status);
    }
    expect(h.updates).toEqual([]);
    expect(h.slabs.get(945001)!.bayNumber).toBe('Bay 3');
  });
});

describe('a pick', () => {
  it('writes the bay on the slab’s own record, nothing else of it, and says so in the trail', async () => {
    const res = await pick(945001, 'Bay 4');
    expect(bayPickFailure(res.ok, await res.json())).toBeNull();
    expect(h.updates).toEqual([{ where: { slabNumber: 945001 }, data: { bayNumber: 'Bay 4' } }]);
    expect(h.slabs.get(945001)).toEqual({ bayNumber: 'Bay 4', frameNumber: 'F2', status: 'AVAILABLE' });
    expect(h.events).toHaveLength(1);
    expect(h.events[0]).toMatchObject({ slabNumber: 945001, kind: 'location', field: 'bay', oldValue: 'Bay 3', newValue: 'Bay 4', changedBy: 'A CHROMIA_INCHARGE' });
  });
  it('--No bay-- takes the bay off', async () => {
    const res = await pick(945001, null);
    expect(bayPickFailure(res.ok, await res.json())).toBeNull();
    expect(h.updates).toEqual([{ where: { slabNumber: 945001 }, data: { bayNumber: null } }]);
  });
  it('is a success when the slab already stood there, and a failure when the slab is gone', async () => {
    const same = await pick(945001, 'Bay 3');
    expect(bayPickFailure(same.ok, await same.json())).toBeNull();
    expect(h.updates).toEqual([]);
    const gone = await pick(111, 'Bay 3');
    expect(bayPickFailure(gone.ok, await gone.json())).toContain('no longer in the inventory');
  });
  it('is never called saved, or not saved, when that is not known', () => {
    expect(bayPickFailure(false, { error: 'Not authorized' })).toBe('Not authorized');
    for (const answer of [null, 'html', {}, { updated: 0, unchanged: 0, missing: [] }]) expect(bayPickFailure(true, answer)).toBeTruthy();
    expect(bayPickNote('Not authorized')).toBe('Not saved');
    expect(bayPickNote(BAY_PICK_NO_ANSWER)).toBe('Not confirmed');
    expect(bayPickSentence(945001, BAY_PICK_NO_ANSWER)).toContain('may not be saved');
  });
});

describe('the table', () => {
  const dash = read('src/components/inventory/InventoryDashboard.tsx');
  const cell = read('src/components/inventory/BayCell.tsx');
  it('has the list in the Bay cell alone, only for the login the page names', () => {
    expect(dash.match(/<BayCell /g)).toHaveLength(1);
    expect(dash).toContain('{onPickBay ? <BayCell slab={r.slabNumber} bay={r.bayNumber} onPick={onPickBay} /> : r.bayNumber ?? "—"}');
    expect(dash).toContain('const pickBay = roleMayPickBay && admin && !readOnly;');
    expect(dash).toContain('onPickBay={pickBay ? saveBay : undefined}');
    expect(read('src/app/inventory/page.tsx')).toContain('pickBay={mayPickBay(await currentUser())}');
  });
  it('has no button and no editing mode: a list that saves on its change', () => {
    expect(cell).not.toMatch(/<button|>\s*(Edit|Save)\s*</);
    expect(cell).toMatch(/onChange=\{\(e\) => \{ e\.currentTarget\.blur\(\); void pick\(e\.target\.value\); \}\}/);
  });
});
