import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * FINISHED GOODS FOR THE CHROMIA INCHARGE (owner, 29 Dec 2026).
 *
 * "Provide Gibin with the same Finished Good experience that the Main ERP Admin
 * currently has", and "Chromia Operators must NOT have access to this section":
 * not its row in the sidebar, its page, an API of it or a slab photo. Every route
 * is called for real here, with the database replaced by one that fails the test
 * if anything touches it. (Later the same day the operator was given a page of
 * its own, six filters and a slab's bay: operator-finished-goods.test.ts.)
 */
const h = vi.hoisted(() => ({ user: null as null | Record<string, unknown>, touched: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({
  prisma: new Proxy({}, { get: (_t, key) => { h.touched.push(String(key)); throw new Error(`the database was asked for ${String(key)}`); } }),
}));
vi.mock('@/lib/rbac', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  currentUser: async () => h.user,
  currentRole: async () => String(h.user?.role ?? ''),
}));

import * as rules from '@/lib/inventory/accessRules';
import { chromiaCanManage, chromiaTierOf, isChromiaLineOperator } from '@/lib/chromia/tier';
import { chromiaNav } from '@/lib/navModel';
import { CHROMIA_INCHARGE, plantTierOf } from '@/lib/plantAccess';
import { CAPPED_MODULE_ROLES, ROLE_RANK } from '@/lib/roles';

const BRANCHES = ['SHOP_FLOOR', 'OFFICE', 'FABRICATION', 'INTERNATIONAL_SALES', 'CHROMIA'];
const VERBS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const API = 'src/app/api/inventory';
const ROUTES = (readdirSync(API, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('route.ts')).sort();
const operator = (branch = 'SHOP_FLOOR') => ({ id: 'op', email: 'operator@local', name: 'Operator', role: 'CHROMIA', branch, altRole: null, altBranch: null });

beforeEach(() => { h.user = null; h.touched.length = 0; });

describe('who has Finished Goods', () => {
  it('gives an admin’s Finished Goods to ADMIN and the Chromia Incharge, and to no other role on any branch', () => {
    expect([...rules.FINISHED_GOODS_INCHARGE_ROLES]).toEqual([CHROMIA_INCHARGE]);
    for (const role of [...Object.keys(ROLE_RANK), '', 'chromia_incharge']) for (const branch of BRANCHES) {
      expect(rules.isFinishedGoodsAdmin({ role, branch }), `${role}@${branch}`).toBe(role === 'ADMIN' || role === CHROMIA_INCHARGE);
    }
    const incharge = { role: CHROMIA_INCHARGE, branch: 'SHOP_FLOOR' };
    for (const f of [rules.canSeeInventoryModule, rules.canReadInventory, rules.canWriteInventory, rules.mayExportSlabs]) expect(f(incharge), f.name).toBe(true);
  });

  it('gives the Chromia operator nothing of it on any branch', () => {
    for (const branch of BRANCHES) for (const f of [rules.isFinishedGoodsAdmin, rules.canSeeInventoryModule, rules.canReadInventory, rules.canWriteInventory, rules.mayExportSlabs]) {
      expect(f(operator(branch)), `${f.name} @ ${branch}`).toBe(false);
    }
  });

  it('knows the Chromia Incharge as the In-Charge of this module, and still not an ERP admin', () => {
    expect(plantTierOf(CHROMIA_INCHARGE, 'SHOP_FLOOR')).toBe('INCHARGE');
    expect(chromiaCanManage({ role: CHROMIA_INCHARGE, branch: 'SHOP_FLOOR' })).toBe(true);
    expect(isChromiaLineOperator({ role: CHROMIA_INCHARGE, branch: 'SHOP_FLOOR' })).toBe(false);
    expect(chromiaTierOf({ role: 'CHROMIA', branch: 'SHOP_FLOOR' })).toBe('OPERATOR');
    expect(ROLE_RANK[CHROMIA_INCHARGE]).toBeLessThan(ROLE_RANK.ADMIN);
    expect([...CAPPED_MODULE_ROLES]).toContain(CHROMIA_INCHARGE);
  });
});

describe('the sidebar', () => {
  const rows = (user: Record<string, unknown> | null) => JSON.stringify(chromiaNav({ inventory: rules.canSeeInventoryModule(user) }));
  it('has Inventory, Finished Goods for the Incharge and no such row for the operator', () => {
    expect(rows({ role: CHROMIA_INCHARGE, branch: 'SHOP_FLOOR' })).toContain('"href":"/inventory"');
    expect(rows(operator())).not.toContain('/inventory');
    expect(rows(null)).not.toContain('/inventory');
    expect(JSON.stringify(chromiaNav()), 'a caller that says nothing hides it').not.toContain('/inventory');
  });
  it('is asked with the login itself in Shell', () => {
    expect(readFileSync('src/components/Shell.tsx', 'utf8')).toContain('chromiaNav({ inventory: canSeeInventoryModule(user), ');
  });
});

describe('every Finished Goods API', () => {
  it('covers the sixteen routes the section came with', () => expect(ROUTES).toHaveLength(16));

  for (const file of ROUTES) {
    it(`${file} refuses the operator and a caller with no login, before the database is asked`, async () => {
      const mod = (await import(/* @vite-ignore */ `../../${API}/${file}`)) as Record<string, (r: Request) => Promise<Response>>;
      const verbs = VERBS.filter((v) => typeof mod[v] === 'function');
      expect(verbs.length).toBeGreaterThan(0);
      for (const verb of verbs) for (const user of [...BRANCHES.map(operator), null]) {
        h.user = user;
        const url = `http://localhost/${API}?number=1&slab=1&id=x&variant=x&design=x&thickness=x&from=2026-12-01&to=2026-12-02`;
        const res = await mod[verb](new Request(url, { method: verb, ...(verb === 'GET' ? {} : { body: '{}', headers: { 'content-type': 'application/json' } }) }));
        expect([401, 403], `${verb} ${file} as ${user ? `CHROMIA@${user.branch}` : 'nobody'}`).toContain(res.status);
      }
      expect(h.touched).toEqual([]);
    });
  }
});

describe('beside the APIs', () => {
  it('the page asks first and sends everyone else away', () => {
    const page = readFileSync('src/app/inventory/page.tsx', 'utf8');
    expect(page).toMatch(/export default async function InventoryPage\(\) \{\s*(\/\/[^\n]*\s*)*if \(!\(await canAccessInventory\(\)\)\) redirect\("\/"\);/);
  });
  it('a slab photo is only for a login that may see the slab', () => {
    const src = readFileSync('src/app/api/photo/route.ts', 'utf8');
    expect(src).toContain('hasInventoryAccess(me)');
    expect(src).toContain('if (r.model !== "FinishedSlab" || !mayLook)');
  });
  it('offers no link to a page this app does not have', () => {
    expect(existsSync(join('src/app', 'slab'))).toBe(false);
    expect(existsSync(join('src/app', 'tables'))).toBe(false);
    expect(readFileSync('src/components/inventory/InventoryDashboard.tsx', 'utf8')).toContain('const SLAB_TIMELINE = false;');
    expect(readFileSync('src/app/inventory/page.tsx', 'utf8')).toContain('const qcRecords = false;');
  });
});
