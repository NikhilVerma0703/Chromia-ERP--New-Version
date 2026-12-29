import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * FINISHED GOODS FOR THE CHROMIA OPERATOR (owner, 29 Dec 2026).
 *
 * Six search boxes and the table they answer, over the slabs entered or corrected
 * by hand and nothing from QC or the bulk upload; and one thing to change, a
 * slab's bay. "Everything else must remain read-only", and it is to hold "through
 * direct API requests, URLs, or other methods", so the route is asked for real
 * here, over a stand-in database that applies the clauses it is sent.
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const h = vi.hoisted(() => {
  const state = {
    user: null as null | Record<string, unknown>,
    slabs: [] as Row[], events: [] as Row[], aliases: [] as Row[], approved: [] as Row[], hidden: [] as Row[],
    prints: [] as Row[],
    approvalFails: false,
    asked: 0,
    written: [] as Row[],
  };
  /** Prisma's `where`, as far as this page's clauses go. An operator not listed fails the test rather than pass unread. */
  const holds = (row: Row, where: Row): boolean => Object.entries(where).every(([key, want]) => {
    if (key === 'AND') return [want].flat().every((w) => holds(row, w));
    if (key === 'OR') return want.some((w: Row) => holds(row, w));
    const has = row[key];
    if (want === null || typeof want !== 'object') return has === want;
    const fold = (v: unknown) => (want.mode === 'insensitive' ? String(v).toLowerCase() : v);
    return Object.entries(want as Row).every(([op, v]) => {
      switch (op) {
        case 'mode': return true;
        case 'not': return has !== v;
        case 'in': return has !== null && v.some((x: unknown) => fold(x) === fold(has));
        case 'notIn': return has !== null && !v.some((x: unknown) => fold(x) === fold(has));
        case 'contains': return has !== null && String(fold(has)).includes(String(fold(v)));
        case 'lt': return has < v;
        case 'gte': return has >= v;
        case 'some': return state.events.some((e) => e.slabNumber === row.slabNumber && holds(e, v));
        default: throw new Error(`the stand-in database does not know ${key}.${op}`);
      }
    });
  });
  const pickOut = (row: Row, select?: Row) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : { ...row });
  const finishedSlab = {
    count: async ({ where = {} }: Row) => { state.asked++; return state.slabs.filter((s) => holds(s, where)).length; },
    findMany: async ({ where = {}, orderBy, skip = 0, take = Infinity, select }: Row) => {
      state.asked++;
      const rows = state.slabs.filter((s) => holds(s, where));
      if (orderBy) rows.sort((a, b) => (orderBy.slabNumber === 'desc' ? b.slabNumber - a.slabNumber : a.slabNumber - b.slabNumber));
      return rows.slice(skip, skip + take).map((r) => pickOut(r, select));
    },
    findFirst: async () => ({}),
    findUnique: async ({ where, select }: Row) => { const s = state.slabs.find((x) => holds(x, where)); return s ? pickOut(s, select) : null; },
    groupBy: async ({ by, where = {} }: Row) => {
      const values = new Set(state.slabs.filter((s) => holds(s, where)).map((s) => s[by[0]]));
      return [...values].map((v) => ({ [by[0]]: v }));
    },
    update: async ({ where, data }: Row) => { state.written.push({ where, data }); Object.assign(state.slabs.find((x) => holds(x, where))!, data); },
  };
  const prisma = {
    finishedSlab,
    slabEvent: { create: async ({ data }: Row) => { state.events.push(data); } },
    designAlias: { findMany: async () => state.aliases },
    commercialDesignCode: { findMany: async () => [] },
    chromiaDesign: { findMany: async () => [] },
    chromiaSlab: {
      groupBy: async () => [],
      findMany: async ({ where }: Row) => state.prints.filter((p) => holds(p, { ...where, plannedDesignId: undefined }) || !where.slabNo),
    },
    $queryRaw: async (sql: TemplateStringsArray) => {
      const text = sql.join('?');
      if (state.approvalFails) throw new Error('the approval list could not be read');
      if (text.includes('FROM fg_sales_approved_batch')) return state.approved;
      if (text.includes('FROM fg_sales_hidden_design')) return state.hidden;
      if (text.includes('SELECT DISTINCT design, batch_number AS batch FROM fg_finished_slab')) {
        return [...new Map(state.slabs.map((s) => [`${s.design}|${s.batchNumber}`, { design: s.design, batch: s.batchNumber }])).values()];
      }
      throw new Error(`the stand-in database was asked: ${text}`);
    },
  };
  return { state, prisma };
});
vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ prisma: h.prisma }));
vi.mock('@/lib/rbac', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  currentUser: async () => h.state.user,
  currentRole: async () => String(h.state.user?.role ?? ''),
}));

import * as route from '@/app/api/chromia/finished-goods/route';
import { POST as moveToBay } from '@/app/api/inventory/location/route';
import { canSeeInventoryModule } from '@/lib/inventory/accessRules';
import { NONE } from '@/lib/inventory/filterValues';
import { BAYS } from '@/lib/inventory/intakeRules';
import { isFinishedGoodsOperator, OPERATOR_FILTERS, operatorSearch, readBayChange } from '@/lib/inventory/operatorRules';
import { OPERATOR_PAGE } from '@/lib/inventory/operatorStock';
import { buildInventoryWhere } from '@/lib/inventory/searchWhere';
import { inOrder, nextSorts, type SlabSort } from '@/lib/inventory/slabOrder';
import { ADMIN_EDIT_SOURCE, HAND_EDIT_SOURCE } from '@/lib/inventory/slabSource';
import { chromiaNav } from '@/lib/navModel';
import { ROLE_RANK } from '@/lib/roles';

const s = h.state;
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, "\n");
const login = (role: string, more: Row = {}): Row =>
  ({ id: role, name: `A ${role}`, email: 'x@local', role, branch: 'SHOP_FLOOR', altRole: null, altBranch: null, fgView: false, ...more });
const OPERATOR = login('CHROMIA');
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000 - 1000);

/** One slab as the table holds it, with what must never leave the server on it. */
const slab = (slabNumber: number, more: Row = {}): Row => ({
  slabNumber, barcode: null, design: 'Alpine White', batchNumber: 'D1500', batchKey: '1500', slabThickness: '2 cm', grade: 'A',
  slabMark: 'FULL_SLAB', qualityIssue: [], polishType: 'Polish', bayNumber: 'Bay 3', frameNumber: 'F2', lengthIn: 137, widthIn: 79,
  status: 'AVAILABLE', firstSeenAt: daysAgo(10), reservationExpiresAt: null, source: 'MANUAL_ENTRY',
  customer: 'SECRET CUSTOMER', reservedForPi: 'SECRET-PI', notes: 'SECRET NOTE', qcInspector: 'SECRET INSPECTOR', ...more,
});
const BY_HAND = [945001, 945002, 945003, 945004, 945005, 945006, 945007, 9000002, 9000001];

beforeEach(() => {
  s.user = OPERATOR; s.asked = 0; s.written.length = 0; s.approvalFails = false;
  s.aliases = [{ variant: 'Arva White Trial', canonical: 'Trial Stone' }];
  s.hidden = [{ design: 'Hidden Stone' }];
  s.prints = [];
  s.slabs = [
    slab(945001),
    slab(945002, { bayNumber: null, grade: 'B', slabThickness: '3 cm', status: 'PACKED' }),
    slab(945003, { bayNumber: 'B-3', grade: null, design: 'Taj', batchNumber: '1501', batchKey: '1501' }),
    slab(945004, { bayNumber: 'Bay 5', design: 'Taj Vein', batchNumber: '1501', batchKey: '1501', grade: 'B', slabMark: 'CTS', slabThickness: null }),
    slab(945005, { source: 'QC_AUTOLINK', barcode: 'PS-77A', design: 'Arva White Trial' }), // from QC, then corrected on the intake form
    slab(945006, { source: 'BULK_UPLOAD', bayNumber: 'Bay 1', status: 'DISPATCHED' }), // bulk upload, then the panel's Edit
    slab(945007, { status: 'RESERVED', reservationExpiresAt: daysAgo(1), slabThickness: '20 mm' }),
    slab(9000001, { barcode: 'NB1' }), slab(9000002, { barcode: 'NB2' }),
    // Not this login's, and why:
    slab(800001, { source: 'QC_AUTOLINK' }), // from QC
    slab(800002, { source: 'BULK_UPLOAD' }), // the bulk upload
    slab(800003, { source: 'QC_AUTOLINK' }), // from QC, and only moved since: a bay is not a correction
    slab(800004, { batchNumber: '1999', batchKey: '1999' }), // by hand, its batch not approved yet
    slab(800005, { design: 'Hidden Stone' }), // by hand, its design hidden from Sales
  ];
  s.events = [
    { slabNumber: 945005, kind: 'edit', source: HAND_EDIT_SOURCE },
    { slabNumber: 945006, kind: 'edit', source: ADMIN_EDIT_SOURCE },
    { slabNumber: 800003, kind: 'location', field: 'bay', source: 'Dispatch' },
    { slabNumber: 800003, kind: 'dispatch', source: ADMIN_EDIT_SOURCE },
  ];
  s.approved = ['Alpine White', 'Taj', 'Taj Vein', 'Trial Stone', 'Hidden Stone'].flatMap((design) => ['1500', '1501'].map((batch) => ({ design, batch })));
});

const URL_ = 'http://localhost/api/chromia/finished-goods';
const get = (query = '') => route.GET(new Request(`${URL_}${query}`));
const found = async (query = '') => {
  const res = await get(query);
  expect(res.status, query).toBe(200);
  const body = (await res.json()) as { total: number; slabs: Row[] };
  expect(body.total, query).toBe(body.slabs.length);
  return body.slabs.map((r) => r.slabNumber as number);
};
const post = (body: unknown) => route.POST(new Request(URL_, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body),
}));

describe('who has it', () => {
  it('is the Chromia operator, and no other login', () => {
    for (const role of [...Object.keys(ROLE_RANK), '', 'chromia']) for (const branch of ['SHOP_FLOOR', 'OFFICE', 'FABRICATION', 'INTERNATIONAL_SALES', 'CHROMIA']) {
      const user = login(role, { branch });
      expect(isFinishedGoodsOperator(user), `${role}@${branch}`).toBe(role === 'CHROMIA');
      expect(isFinishedGoodsOperator(user) && canSeeInventoryModule(user), 'never both screens').toBe(false);
    }
    for (const nobody of [null, undefined, {}]) expect(isFinishedGoodsOperator(nobody)).toBe(false);
  });

  it('is not a manager working in Chromia as a second job, nor a login with the view-only grant', () => {
    expect(isFinishedGoodsOperator(login('CHROMIA', { altRole: 'CHROMIA', altBranch: 'SHOP_FLOOR' }))).toBe(false);
    expect(isFinishedGoodsOperator(login('CHROMIA', { fgView: true }))).toBe(false);
  });

  it('the address refuses everyone else, reading or writing, before the database is asked', async () => {
    const others = [...Object.keys(ROLE_RANK).filter((r) => r !== 'CHROMIA').map((r) => login(r)),
      login('CHROMIA', { altRole: 'CHROMIA', altBranch: 'SHOP_FLOOR', fgView: true }), null];
    for (const user of others) {
      s.user = user;
      const want = user ? 403 : 401;
      expect((await get()).status, `GET as ${user?.role}`).toBe(want);
      expect((await post({ slab: 945001, bay: 'Bay 4' })).status, `POST as ${user?.role}`).toBe(want);
    }
    expect([s.asked, s.written]).toEqual([0, []]);
  });

  it('the address answers two verbs, a read and the bay', () => {
    expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k)).sort()).toEqual(['GET', 'POST']);
  });

  it('the main section still refuses the operator', async () => {
    const res = await moveToBay(new Request('http://localhost/api/inventory/location', { method: 'POST', body: JSON.stringify({ slabs: [945001], bay: 'Bay 4' }) }));
    expect(res.status).toBe(403);
    expect(s.written).toEqual([]);
  });
});

describe('the sidebar', () => {
  const inventory = (o: Parameters<typeof chromiaNav>[0]) => {
    const m = chromiaNav(o);
    if (m.kind !== 'sections') throw new Error('the Chromia sidebar has sections');
    const i = m.blocks.findIndex((b) => b.label === 'Inventory');
    return { above: m.blocks[i - 1].label, rows: m.blocks[i].items.filter((r) => r.label === 'Finished Goods').map((r) => r.href) };
  };
  it('has Inventory, Finished Goods right below Orders for the operator, and it is the operator’s own page', () => {
    expect(inventory({ operatorStock: true })).toEqual({ above: 'Orders', rows: ['/chromia/finished-goods'] });
    expect(inventory({ inventory: true })).toEqual({ above: 'Orders', rows: ['/inventory'] });
    expect(inventory({})).toEqual({ above: 'Orders', rows: [] });
  });
  it('is asked with the login itself in Shell', () => {
    expect(read('src/components/Shell.tsx')).toContain('chromiaNav({ inventory: canSeeInventoryModule(user), operatorStock: isFinishedGoodsOperator(user) })');
  });
});

describe('the slabs', () => {
  it('are all of those entered or corrected by hand and none from QC or the bulk upload, the newest first', async () => {
    expect(await found()).toEqual([945007, 945006, 945005, 945004, 945003, 945002, 945001, 9000001, 9000002]);
    expect((await found()).sort()).toEqual([...BY_HAND].sort());
  });

  it('are read afresh each time: one entered since is in the next answer', async () => {
    s.slabs.push(slab(945100));
    expect((await found())[0]).toBe(945100);
  });

  it('carry the table’s columns and nothing else, and do not say where they come from', async () => {
    const text = await (await get()).text();
    for (const secret of ['SECRET', 'MANUAL', 'QC_AUTOLINK', 'BULK', 'source', 'customer', 'reserved', 'notes']) expect(text, secret).not.toContain(secret);
    const columns = ['ageDays', 'barcode', 'batchNumber', 'bayNumber', 'design', 'frameNumber', 'grade', 'polishType', 'qualityIssue', 'slabMark', 'slabNumber', 'slabThickness', 'sqft', 'status'];
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['designs', 'slabs', 'total']);
    for (const row of JSON.parse(text).slabs) expect(Object.keys(row).sort()).toEqual(columns);
    const [first] = JSON.parse(text).slabs.filter((r: Row) => r.slabNumber === 945001);
    expect(first).toEqual({ slabNumber: 945001, barcode: null, design: 'Alpine White', batchNumber: 'D1500', slabThickness: '2 cm', grade: 'A', slabMark: 'FULL_SLAB', qualityIssue: [], polishType: 'Polish', bayNumber: 'Bay 3', frameNumber: 'F2', sqft: 75.076, ageDays: 10, status: 'AVAILABLE' });
  });

  it('cannot be widened from the address: any key but the six is not read', async () => {
    const all = await found();
    for (const more of ['source=QC_AUTOLINK', 'source=BULK_UPLOAD', 'source=MANUAL_ENTRY&source=QC_AUTOLINK', 'source=', 'status=AVAILABLE', 'customer=SECRET%20CUSTOMER',
      'pi=SECRET-PI', 'mark=CTS', 'rw=1', 'approved=0', 'strict=false', 'AND=1', 'includeUnapproved=1', 'offset=-5', 'offset=x']) {
      expect(await found(`?${more}`), more).toEqual(all);
    }
    for (const n of [800001, 800002, 800003, 800004, 800005]) for (const more of ['', '&source=QC_AUTOLINK', '&source=BULK_UPLOAD']) {
      expect(await found(`?slab=${n}${more}`), `${n}${more}`).toEqual([]);
    }
    expect(OPERATOR_FILTERS).toEqual(['design', 'batch', 'slab', 'bay', 'grade', 'thickness']);
    expect(operatorSearch(new URLSearchParams('bay=Bay 1&bay=Bay 2&source=QC_AUTOLINK&grade=A&Bay=x')).toString()).toBe('bay=Bay+1&bay=Bay+2&grade=A');
  });

  it('are not shown when the approval list cannot be read: an error, not more slabs', async () => {
    s.approvalFails = true;
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const res = await get();
    expect([res.status, await res.json()]).toEqual([500, { error: 'Could not load the slabs' }]);
  });

  it('a hold past its date reads as available, and reading writes nothing', async () => {
    const { slabs } = (await (await get('?slab=945007')).json()) as { slabs: Row[] };
    expect(slabs[0].status).toBe('AVAILABLE');
    expect(s.written).toEqual([]);
    expect(s.slabs.find((x) => x.slabNumber === 945007)!.status).toBe('RESERVED');
  });

  it('are named as the main list names them: a merged design by its one name, a printed slab by its print', async () => {
    s.prints = [{ slabNo: '945001', status: 'GRADED', plannedDesign: { name: 'Zebra Final 2' } }];
    const { slabs } = (await (await get()).json()) as { slabs: Row[] };
    const of = (n: number) => slabs.find((r) => r.slabNumber === n)!;
    expect(of(945005).design).toBe('Trial Stone');
    expect(of(945001)).toMatchObject({ design: 'Zebra', baseDesign: 'Alpine White', chromiaName: 'Zebra Final 2' });
  });

  it('come in answers of 5,000, and the rest is there to ask for', async () => {
    s.slabs = Array.from({ length: OPERATOR_PAGE + 3 }, (_, i) => slab(100_000 + i));
    const page = async (offset: number) => (await (await get(`?offset=${offset}`)).json()) as { total: number; slabs: Row[] };
    const [first, rest] = [await page(0), await page(OPERATOR_PAGE)];
    expect([first.total, first.slabs.length, rest.total, rest.slabs.length]).toEqual([5003, 5000, 5003, 3]);
    expect(new Set([...first.slabs, ...rest.slabs].map((r) => r.slabNumber)).size).toBe(5003);
  });
});

const of = (n: number) => s.slabs.find((x) => x.slabNumber === n)!;

describe('the six boxes', () => {
  const q = (o: Record<string, string | string[]>) => `?${new URLSearchParams(Object.entries(o).flatMap(([k, v]) => [v].flat().map((x) => [k, x])))}`;
  it('each narrows by itself', async () => {
    expect(await found(q({ design: 'taj' })), 'an exact name is exactly that design').toEqual([945003]);
    expect(await found(q({ design: 'taj v' }))).toEqual([945004]);
    expect(await found(q({ design: 'Trial Stone' }))).toEqual([945005]);
    expect(await found(q({ batch: 'd1501' }))).toEqual([945004, 945003]);
    expect(await found(q({ slab: '945002' }))).toEqual([945002]);
    expect(await found(q({ slab: 'ps-77' }))).toEqual([945005]);
    expect(await found(q({ bay: 'Bay 5' }))).toEqual([945004]);
    expect(await found(q({ bay: NONE }))).toEqual([945002]);
    expect(await found(q({ grade: 'B' }))).toEqual([945004, 945002]);
    expect(await found(q({ grade: NONE }))).toEqual([945003]);
    expect(await found(q({ thickness: '3 cm' }))).toEqual([945002]);
    expect(await found(q({ thickness: '2 cm' })), 'every spelling of one thickness').toContain(945007);
    expect(await found(q({ thickness: NONE }))).toEqual([945004]);
  });
  it('together keep only the slabs that match every one of them', async () => {
    expect(await found(q({ batch: '1501', bay: 'Bay 5' }))).toEqual([945004]);
    expect(await found(q({ batch: '1501', bay: 'Bay 3' }))).toEqual([]);
    expect(await found(q({ design: 'Taj Vein', batch: '1501', slab: '945004', bay: 'Bay 5', grade: 'B', thickness: NONE }))).toEqual([945004]);
    expect(await found(q({ design: 'Taj Vein', batch: '1501', slab: '945004', bay: 'Bay 5', grade: 'A', thickness: NONE }))).toEqual([]);
  });
  it('a list takes several picks: any of them, and still every other box', async () => {
    expect(await found(q({ bay: ['Bay 5', 'Bay 1'] }))).toEqual([945006, 945004]);
    expect(await found(q({ bay: ['Bay 5', NONE], grade: 'B' }))).toEqual([945004, 945002]);
    expect(await found(q({ bay: ['Bay 5', 'Bay 1'], batch: '1501' }))).toEqual([945004]);
  });
  it('an exact design name is looked for among this login’s slabs: one it may not see never empties the answer', async () => {
    of(945003).source = 'QC_AUTOLINK'; // "Taj" itself is now a slab from QC; "Taj Vein" is still on this list
    expect(await found(q({ design: 'taj' }))).toEqual([945004]);
    s.prints = [{ slabNo: '800001', status: 'GRADED', plannedDesign: { name: 'Alpine' } }]; // a hidden slab printed "Alpine"
    expect(await found(q({ design: 'alpine' }))).toEqual([945007, 945006, 945002, 945001, 9000001, 9000002]);
    s.prints = [{ slabNo: '945002', status: 'GRADED', plannedDesign: { name: 'Alpine' } }]; // and one of its own
    expect(await found(q({ design: 'alpine' })), 'its own exact name is still exactly that').toEqual([945002]);
  });
  it('the main section’s search, which names no stock, is the one it was', async () => {
    of(945003).source = 'QC_AUTOLINK';
    const asked = new URLSearchParams('design=taj');
    const exactly = { AND: [{ OR: [{ AND: [{ design: { in: ['Taj'] } }] }] }] };
    expect(await buildInventoryWhere(asked)).toEqual(exactly);
    expect(await buildInventoryWhere(asked, { source: 'MANUAL_ENTRY' })).not.toEqual(exactly);
  });
  it('the Colour box offers names a search answers by, each finding slabs, and all of them together every slab', async () => {
    s.aliases.push({ variant: 'Ultima White', canonical: 'Brilliant White' }); // merged; the slab below holds the other spelling
    s.approved.push(...['Ultima White', 'Brilliant White', 'Zebra', '(no design)'].map((design) => ({ design, batch: '1500' })));
    s.slabs.push(slab(945008, { design: 'Ultima  white' }), slab(945009, { design: null }), slab(940001, { design: 'ALPINE  WHITE' }));
    s.prints = [{ slabNo: '945001', status: 'GRADED', plannedDesign: { name: 'Zebra Final 2' } }];
    const { designs, slabs } = (await (await get()).json()) as { designs: string[]; slabs: Row[] };
    expect(slabs.find((r) => r.slabNumber === 945008)!.design, 'the table reads it as the main table does').toBe('Ultima White');
    expect(slabs.map((r) => r.slabNumber), 'a slab with no design is listed, and adds no name').toContain(945009);
    expect([...designs].sort()).toEqual(['Alpine White', 'Brilliant White', 'Taj', 'Taj Vein', 'Trial Stone', 'Zebra']);
    const each = await Promise.all(designs.map((design) => found(q({ design }))));
    for (const [i, slabsOf] of each.entries()) expect(slabsOf.length, designs[i]).toBeGreaterThan(0);
    expect(each.flat().sort()).toEqual((await found()).filter((n) => n !== 945009).sort());
  });
  it('left empty, each is no filter at all', async () => {
    expect(await found('?design=&batch=&slab=&bay=&grade=&thickness=')).toEqual(await found());
  });
});

describe('the bay', () => {
  it('is saved on the slab’s one record, with its line in the slab’s history, and nothing else of the slab moves', async () => {
    const before = { ...of(945001) };
    const res = await post({ slab: 945001, bay: 'Bay 4' });
    expect([res.status, await res.json()]).toEqual([200, { updated: 1, missing: [], unchanged: 0 }]);
    expect(s.written).toEqual([{ where: { slabNumber: 945001 }, data: { bayNumber: 'Bay 4' } }]);
    expect(of(945001)).toEqual({ ...before, bayNumber: 'Bay 4' });
    expect(s.events.at(-1)).toMatchObject({ slabNumber: 945001, kind: 'location', field: 'bay', oldValue: 'Bay 3', newValue: 'Bay 4', changedBy: 'A CHROMIA' });
    const { slabs } = (await (await get('?slab=945001')).json()) as { slabs: Row[] };
    expect(slabs[0].bayNumber, 'and the next search reads it').toBe('Bay 4');
  });

  it('takes each of the five, and none', async () => {
    for (const bay of ['Bay 1', 'Bay 2', 'Bay 3', 'Bay 4', 'Bay 5', null]) {
      expect((await post({ slab: 945002, bay })).status, String(bay)).toBe(200);
      expect(of(945002).bayNumber).toBe(bay);
    }
    expect(BAYS).toEqual(['Bay 1', 'Bay 2', 'Bay 3', 'Bay 4', 'Bay 5']);
  });

  it('is the only thing taken: a request that holds any other field is refused whole', async () => {
    const before = structuredClone(s.slabs);
    for (const field of ['design', 'batch', 'batchNumber', 'slabNumber', 'barcode', 'grade', 'thickness', 'slabThickness', 'frame', 'frameNumber', 'slabMark', 'polishType',
      'qualityIssue', 'status', 'source', 'customer', 'reservedForPi', 'notes', 'lengthIn', 'slabs', 'by', 'data', 'where']) {
      expect((await post({ slab: 945001, bay: 'Bay 4', [field]: 'x' })).status, field).toBe(400);
      expect((await post({ slab: 945001, [field]: 'x' })).status, `${field} without a bay`).toBe(400);
    }
    expect((await post('{"slab":945001,"bay":"Bay 4","__proto__":{"grade":"C"}}')).status, '__proto__').toBe(400);
    expect(s.slabs).toEqual(before);
    expect(s.written).toEqual([]);
  });

  it('is one of the five or none, for one slab: anything else is refused', async () => {
    for (const bay of ['Bay 6', 'bay 4', 'Bay 4 ', 'B-3', '', 4, true, undefined, ['Bay 4'], { set: 'Bay 4' }]) expect((await post({ slab: 945001, bay })).status, JSON.stringify(bay)).toBe(400);
    for (const n of ['945001', [945001], [945001, 945002], { gte: 0 }, null, undefined, 0, -1, true]) expect((await post({ slab: n, bay: 'Bay 4' })).status, JSON.stringify(n)).toBe(400);
    for (const body of ['', 'null', '[]', '"x"', '{', '5']) expect((await post(body)).status, body).toBe(400);
    expect(readBayChange({ slab: Infinity, bay: null })).toBeNull();
    expect(s.written).toEqual([]);
  });

  it('cannot be changed on a slab outside this login’s list', async () => {
    for (const n of [800001, 800002, 800003, 800004, 800005, 777777]) expect((await post({ slab: n, bay: 'Bay 4' })).status, String(n)).toBe(404);
    expect(s.written).toEqual([]);
  });

  it('of an in-between slab, 945001a, is left out as everywhere in the ERP, and the answer says why', async () => {
    s.slabs.push(slab(945001.1));
    expect(await found()).toContain(945001.1);
    const res = await post({ slab: 945001.1, bay: 'Bay 4' });
    expect([res.status, await res.json()]).toEqual([400, { error: 'a slab with a letter in its number cannot be moved here; the Chromia Incharge can change its bay' }]);
    expect(s.written).toEqual([]);
  });

  it('is not changed when the approval list cannot be read', async () => {
    s.approvalFails = true;
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    expect((await post({ slab: 945001, bay: 'Bay 4' })).status).toBe(500);
    expect(s.written).toEqual([]);
  });
});

describe('sorting', () => {
  const row = (slabNumber: number, bayNumber: string | null, more: Row = {}) =>
    ({ design: null, batchNumber: null, slabThickness: null, grade: null, polishType: null, frameNumber: null, sqft: 0, ageDays: null, status: 'AVAILABLE', ...more, slabNumber, bayNumber });
  const order = (sorts: SlabSort[], rows: ReturnType<typeof row>[]) => inOrder(rows, sorts).map((r) => r.slabNumber);
  it('a heading goes up, down, then back; Shift adds a level', () => {
    const up = nextSorts([], 'bayNumber', false);
    expect(up).toEqual([{ k: 'bayNumber', d: 1 }]);
    expect(nextSorts(up, 'bayNumber', false)).toEqual([{ k: 'bayNumber', d: -1 }]);
    expect(nextSorts([{ k: 'bayNumber', d: -1 }], 'bayNumber', false)).toEqual([]);
    expect(nextSorts(up, 'grade', false)).toEqual([{ k: 'grade', d: 1 }]);
    const two = nextSorts(up, 'grade', true);
    expect(two).toEqual([{ k: 'bayNumber', d: 1 }, { k: 'grade', d: 1 }]);
    expect(nextSorts(two, 'bayNumber', true)).toEqual([{ k: 'bayNumber', d: -1 }, { k: 'grade', d: 1 }]);
    expect(nextSorts(two, 'bayNumber', false)).toEqual([{ k: 'bayNumber', d: 1 }]);
  });
  it('puts a blank last either way, numbers inside words by their size, and equals in the list’s own order', () => {
    const rows = [row(1, 'Bay 10'), row(2, null), row(3, 'Bay 2'), row(4, 'Bay 2'), row(9000001, 'Bay 2')];
    expect(order([{ k: 'bayNumber', d: 1 }], rows)).toEqual([4, 3, 9000001, 1, 2]);
    expect(order([{ k: 'bayNumber', d: -1 }], rows)).toEqual([1, 4, 3, 9000001, 2]);
    expect(order([], rows)).toEqual([4, 3, 2, 1, 9000001]);
  });
});

describe('the screen', () => {
  const screen = read('src/app/chromia/finished-goods/slab-search.tsx');
  const drawn = screen.replace(/\{?\/\*[\s\S]*?\*\/\}?|(^|\s)\/\/.*$/gm, '');
  it('has the six boxes, Search and Clear, and no other control', () => {
    expect([...drawn.matchAll(/<(input|MultiSelect|select|textarea|button|a|Link)\b/g)].map((m) => m[1])).toEqual(['input', 'input', 'input', 'MultiSelect', 'MultiSelect', 'MultiSelect', 'button', 'button']);
    expect([...drawn.matchAll(/(?:placeholder|anyLabel)="([^"]+)"/g)].map((m) => m[1])).toEqual(['Colour / design', 'Batch', 'Slab # / barcode', 'Any bay', 'Any grade', 'Any thickness']);
    expect(drawn).not.toMatch(/download|excel|source|customer|\bPI\b|by hand/i);
  });
  it('offers the five bays and no bay in the Bay cell alone, and asks no address but its own', () => {
    expect(drawn.match(/<BayCell /g)).toHaveLength(1);
    expect([...drawn.matchAll(/\bfetch\(([^,)]+)/g)].map((m) => m[1])).toEqual(['`${API}?${params}`', 'API']);
    expect(drawn).toContain("const API = '/api/chromia/finished-goods';");
  });
  it('the Colour box is filled with the names the server says a search answers by', () => {
    expect(drawn).toContain('designs: add(have.designs, designs, ');
    expect(drawn).toContain('setValues((have) => addValues(have, page))');
  });
  it('Clear goes back to the list as the page opened, and a search takes the old warnings off', () => {
    expect(drawn).toMatch(/const clear = \(\) => \{\n {4}setBoxes\(EMPTY\);\n {4}sortsNow\.current = \[\];\n {4}setSorts\(\[\]\);\n {4}void run\(EMPTY\);/);
    expect(drawn).toMatch(/onClick=\{clear\}/);
    expect(drawn).toContain('setNotes((all) => all.filter((n) => n.at > asked));');
  });
  it('on a bad line: a slab in doubt keeps its own warning, a search waits for a bay being saved, the lists stay full', () => {
    expect(drawn).toContain('const told = why && p.lostAt ? BAY_PICK_NO_ANSWER : why;');
    expect(drawn).toContain('setNotes((all) => [...all.filter((n) => n.slab !== slab), ...line]);');
    expect(drawn).toMatch(/await Promise\.race\(\[Promise\.all\(saving\), [^\n]+\n {6}if \(mine !== turn\.current\) return;\n {6}const asked = Date\.now\(\);/);
    expect(drawn).toContain('if (whole && !opened.current) setValues(withUsual);');
  });
  it('a login that has ended is said to have ended, not taken for a lost network', () => {
    expect(drawn).toContain('answer.status === 401 || answer.redirected');
    expect(drawn.match(/loginEnded\(/g), 'asked of a search and of a bay').toHaveLength(2);
  });
  it('the page asks who it is before it draws, and sends anyone else away', () => {
    expect(read('src/app/chromia/finished-goods/page.tsx')).toMatch(/const user = await requirePageUser\(\);\n {2}if \(!isFinishedGoodsOperator\(user\)\) redirect\(canSeeInventoryModule\(user\) \? '\/inventory' : '\/'\);/);
  });
  it('is as wide as every page of Chromia, and so is the In-Charge’s', () => {
    expect(read('src/app/chromia/layout.tsx')).toContain('className="chromia-root"');
    expect(read('src/app/inventory/page.tsx')).toContain('<div className="chromia-root" hidden />');
    expect(read('src/app/globals.css')).toContain('.shell-main:has(.chromia-root)');
  });
});
