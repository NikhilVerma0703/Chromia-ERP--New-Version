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
import { BAY_PICK_NO_ANSWER, bayKeyOpens, bayKeyStopped, bayPickChoices, bayPickFailure, bayPickNote, bayPickSentence } from '@/lib/inventory/bayPick';
import { INVENTORY_PAGE, listTotal, nextPageFrom, nextPageSize, pageSplit } from '@/lib/inventory/listPage';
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

describe('a key on the closed list', () => {
  type Held = 'ctrlKey' | 'altKey' | 'metaKey' | null;
  const pressed = (key: string, held: Held) => ({ key, ctrlKey: held === 'ctrlKey', altKey: held === 'altKey', metaKey: held === 'metaKey' });
  const opens = (key: string, held: Held = null) => bayKeyOpens(pressed(key, held));
  const stopped = (key: string, held: Held = null) => bayKeyStopped(pressed(key, held));
  const MOVES = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
  it('opens the list where the browser would move it by itself', () => {
    for (const key of [...MOVES, 'PageDown', 'PageUp', ' ', 'Enter']) expect(opens(key), key).toBe(true);
    for (const key of MOVES) for (const held of ['ctrlKey', 'metaKey'] as const) expect(opens(key, held), `${held} ${key}`).toBe(true);
    expect(opens('PageDown', 'metaKey')).toBe(true); // Firefox takes no notice of the Windows key
  });
  it('does nothing when it types: it would go on to move the list just opened, and Escape would save that bay', () => {
    for (const key of ['b', 'B', '1', '-', '€']) { expect(opens(key), key).toBe(false); expect(stopped(key), key).toBe(true); }
    for (const key of [' ', 'Enter']) expect(stopped(key), key).toBe(false); // a browser may open the list on these by itself
    for (const held of ['ctrlKey', 'metaKey'] as const) for (const key of ['r', 'f']) expect(stopped(key, held), `${held} ${key}`).toBe(false);
  });
  it('is left to the browser when it is one of its own', () => {
    for (const key of ['Tab', 'Escape', 'Shift', 'CapsLock', 'F1', 'F3', 'F5', 'F11', 'F12', 'BrowserRefresh', 'AudioVolumeMute', 'ContextMenu', 'Delete']) expect(opens(key), key).toBe(false);
    for (const key of ['r', 'R', 'f', 'p', '0', 'F5', 'Control', 'PageDown']) expect(opens(key, 'ctrlKey'), `Ctrl ${key}`).toBe(false);
    for (const key of ['r', 'f', 'Meta']) expect(opens(key, 'metaKey'), `Cmd ${key}`).toBe(false);
    for (const key of ['ArrowLeft', 'ArrowRight', 'd', '4', 'Alt']) expect(opens(key, 'altKey'), `Alt ${key}`).toBe(false);
  });
});

describe('a list searched by bay, after picks in it', () => {
  it('passes over no slab, whatever became of the bays picked', () => {
    let n = 7;
    const chance = (below: number) => (n = (n * 48271) % 2147483647) % below; // the same picks each run
    for (let list = 0; list < 60; list++) {
      const real = chance(3400), old = chance(500);
      const slabs = [...Array.from({ length: real }, (_, i) => 700_000 - i), ...Array.from({ length: old }, (_, i) => 9_000_001 + i)];
      const left = new Set<number>(); // slabs the server no longer has in this search
      const answer = (offset: number) => {
        const now = slabs.filter((s) => !left.has(s)), high = now.filter((s) => s < 9_000_000), low = now.filter((s) => s >= 9_000_000);
        const { real: a, nb: b } = pageSplit(offset, INVENTORY_PAGE, high.length);
        return { total: now.length, page: [...(a ? high.slice(a.skip, a.skip + a.take) : []), ...(b ? low.slice(b.skip, b.skip + b.take) : [])] };
      };
      const first = answer(0), shown = [...first.page], picked = new Set<number>(); // rows whose bay was picked since the list was read
      const pick = () => {
        const slab = shown[chance(shown.length)];
        picked.add(slab);
        if (chance(2)) left.add(slab); // out of the search, whether the answer came or was lost
        else left.delete(slab); // still in it: put back, refused, not saved yet
      };
      let total = first.total;
      while (nextPageSize(shown.length, total) > 0) {
        for (let k = chance(40); k > 0; k--) pick();
        const room = chance(2) * 20, from = nextPageFrom(shown.length, picked.size + room);
        for (let k = chance(room + 1); k > 0; k--) pick(); // while the page is on its way
        const { total: count, page } = answer(from), have = new Set(shown);
        const fresh = page.filter((s) => !have.has(s));
        total = listTotal(count, shown.length - from, page.length - fresh.length);
        shown.push(...fresh);
        const missing = slabs.filter((s) => !left.has(s)).length - shown.filter((s) => !left.has(s)).length;
        expect(nextPageSize(shown.length, total)).toBe(Math.min(INVENTORY_PAGE, missing));
      }
      expect(new Set(shown)).toEqual(new Set(slabs));
      expect(shown).toHaveLength(slabs.length);
    }
  });
  it('is what the table asks for, and only a pick made there changes it', () => {
    const dash = read('src/components/inventory/InventoryDashboard.tsx');
    for (const line of [
      'const mayHaveLeft = (r: Slab): boolean => shownRun.current.p.has("bay")\n    && (bayPicks.current.open.has(r.slabNumber) || (pickedBays.current.get(r.slabNumber)?.at ?? -1) >= listAskedAt.current);',
      'const from = nextPageFrom(rows.length, rows.filter(mayHaveLeft).length + room);',
      'p.set("offset", String(from));',
      'if (p.has("bay") && bayPicks.current.sent - sent > room) return next(20);',
      'next(0)\n      .catch(',
      'setTotal(listTotal(t, rows.length - from, more.filter((r) => shown.has(r.slabNumber)).length));',
      'return [...cur, ...more.filter((r) => !seen.has(r.slabNumber))];',
      'listAskedAt.current = askedAt;\n        setRows(list);',
      'const nth = ++bayPicks.current.sent;',
      'bayPicks.current.open.set(slab, nth);\n    const save = fetch("/api/inventory/location", {',
      'bayPicks.current.saves = bayPicks.current.saves.then(() => save);',
      '(filters.bay && bayPicks.current.open.size > 0 ? Promise.race([bayPicks.current.saves, new Promise((r) => setTimeout(r, 3000))]).then(ask) : ask())',
      'return why; }\n    if (bayPicks.current.open.get(slab) === nth) bayPicks.current.open.delete(slab);',
      'pickedBays.current.set(slab, { bay, at: Date.now() });',
    ]) expect(dash.split(line), line).toHaveLength(2);
    expect(dash.match(/listAskedAt\.current = /g)).toHaveLength(1); // a page added below is not the list anew
    expect(nextPageFrom(1000, 0)).toBe(1000);
    expect(listTotal(3000, 0, 0)).toBe(3000);
    expect(listTotal(3005, 0, 5)).toBe(3005); // slabs somebody added meanwhile: counted as before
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
    // Each key asks the rule, and where the browser cannot be told to open the list no key changes the bay either.
    expect(cell).toContain('if (!bayKeyOpens(e)) return;\n');
    expect(cell).toContain('if (typeof e.currentTarget.showPicker !== "function" && /^( |Enter)$/.test(e.key)) return;\n          e.preventDefault();\n          try { e.currentTarget.showPicker(); }');
    expect(cell).toContain('onKeyPress={(e) => { if (bayKeyStopped(e)) e.preventDefault(); }}');
  });
});
