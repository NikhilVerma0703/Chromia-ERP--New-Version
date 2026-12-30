import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

import { describe, expect, it } from 'vitest';

import { filterParams } from '@/lib/inventory/filterValues';
import { INVENTORY_PAGE, listTotal, nextPageFrom } from '@/lib/inventory/listPage';

/*
 * "SHOW THE NEXT" AFTER A SEARCH THAT FAILED (30 Dec 2026).
 *
 * The list that was there stays on the screen under the red bar "Stock list not refreshed". Its next page used to be
 * asked for with the filters of the search that had failed: the slabs of two searches then stood in one list, with no
 * red bar. Any login could meet it. The table's own search and next page are run here, as the file has them, over a
 * made-up stock.
 */
const dash = readFileSync('src/components/inventory/InventoryDashboard.tsx', 'utf8').replace(/\r\n/g, '\n');
const OWN = stripTypeScriptTypes(dash.slice(dash.indexOf('  const lastRun = useRef('), dash.indexOf('  useEffect(() => { run(EMPTY); }, []);')));
const FAILED = 'the server answered 500';

type Row = { slabNumber: number; bayNumber: string };
/** The table, its server, and the person: each press comes back when its answer is on the screen. */
function table() {
  const stock = Array.from({ length: 9000 }, (_, i) => ({ slabNumber: 909_000 - i, design: i % 2 ? 'Nova' : 'Onyx', bay: i % 3 ? 'Bay 1' : 'Bay 2', approved: i % 5 > 0 }));
  /** One search's slabs, newest on top; those awaiting approval only when it asks for them. */
  const find = (q: string | URLSearchParams) => { const p = new URLSearchParams(q); return stock.filter((s) => (s.approved || p.has('pending')) && (['design', 'bay'] as const).every((k) => !p.has(k) || p.get(k) === s[k])); };
  const slabs = (q: string) => find(q).map((s) => s.slabNumber);
  let down = false, settled = () => {};
  const page = {
    rows: [] as Row[], total: null as number | null, bar: null as string | null, loadingMore: false,
    EMPTY: {}, LoadFailed: class extends Error {}, runSeq: { current: 0 }, showPendingRef: { current: false },
    useRef: (current: unknown) => ({ current }), filterParams, listTotal, nextPageFrom,
    setRows: (to: Row[] | ((cur: Row[]) => Row[])) => { page.rows = typeof to === 'function' ? to(page.rows) : to; },
    setTotal: (n: number | null) => { page.total = n; }, setLoadError: (why: string | null) => { page.bar = why; },
    setLoading: (on: boolean) => { if (!on) settled(); }, setLoadingMore: (on: boolean) => { if (!on) settled(); },
    setWithheld() {}, setSel() {}, applyKpiFilters() {}, loadKpi() {},
    fetch: async (url: string) => {
      if (down) return new Response(null, { status: 500 });
      const p = new URL(url, 'http://localhost').searchParams, all = find(p), at = Number(p.get('offset'));
      return Response.json(all.slice(at, at + INVENTORY_PAGE).map((s) => ({ slabNumber: s.slabNumber, bayNumber: s.bay })), { headers: { 'X-Total-Count': String(all.length) } });
    },
  };
  const own = new Function('page', `with (page) {\n${OWN}\nreturn { run, loadMore, lastRun, pickedBays }; }`)(page) as {
    run: (filters: Record<string, string>) => void; loadMore: () => void; lastRun: { current: Record<string, string> }; pickedBays: { current: Map<number, { bay: string; at: number }> };
  };
  const press = (what: () => void, fails = false) => new Promise<void>((done) => { down = fails; settled = done; what(); });
  return {
    slabs, shows: () => ({ slabs: page.rows.map((r) => r.slabNumber), total: page.total, bar: page.bar }),
    search: (filters: Record<string, string>, fails?: boolean) => press(() => own.run(filters), fails),
    tickUnapproved: (fails?: boolean) => { page.showPendingRef.current = true; return press(() => own.run({}), fails); },
    next: (fails?: boolean) => press(own.loadMore, fails),
    retry: () => press(() => own.run(own.lastRun.current)),
    pickBay2: (slab: number) => { stock.find((s) => s.slabNumber === slab)!.bay = 'Bay 2'; own.pickedBays.current.set(slab, { bay: 'Bay 2', at: Date.now() }); },
  };
}

describe('Show the next, after a search that failed', () => {
  it('goes on with the list on screen, under the red bar, until a search has succeeded', async () => {
    const t = table(), nova = t.slabs('design=Nova'), onyx = t.slabs('design=Onyx');
    await t.search({ design: 'Nova' });
    await t.search({ design: 'Onyx' }, true);
    expect(t.shows()).toEqual({ slabs: nova.slice(0, 1000), total: nova.length, bar: FAILED });
    await t.next();
    expect(t.shows()).toEqual({ slabs: nova.slice(0, 2000), total: nova.length, bar: FAILED });
    await t.next();
    expect(t.shows()).toEqual({ slabs: nova.slice(0, 3000), total: nova.length, bar: FAILED });
    await t.retry(); // the search that failed
    expect(t.shows()).toEqual({ slabs: onyx.slice(0, 1000), total: onyx.length, bar: null });
    expect(dash.split('<button onClick={() => run(lastRun.current)} disabled={loading}'), 'Retry').toHaveLength(2);
  });
  it('does so when Show unapproved stock was ticked and that search failed', async () => {
    const t = table(), approved = t.slabs(''), all = t.slabs('pending=1');
    await t.search({});
    await t.tickUnapproved(true);
    await t.next();
    expect(t.shows()).toEqual({ slabs: approved.slice(0, 2000), total: approved.length, bar: FAILED });
    await t.retry();
    expect(t.shows()).toEqual({ slabs: all.slice(0, 1000), total: all.length, bar: null });
  });
  it('passes over no slab of a list searched by bay after a pick, though the search that failed had no bay', async () => {
    const t = table(), bay1 = t.slabs('bay=Bay 1');
    await t.search({ bay: 'Bay 1' });
    await t.search({ design: 'Onyx' }, true);
    t.pickBay2(bay1[3]);
    await t.next();
    expect(t.shows()).toEqual({ slabs: bay1.slice(0, 2000), total: bay1.length, bar: FAILED });
  });
  it('is as it was when no search has failed: a page that did not come has the red bar, and the press that brings it takes it away', async () => {
    const t = table(), nova = t.slabs('design=Nova');
    await t.search({ design: 'Nova' });
    await t.next(true);
    expect(t.shows()).toEqual({ slabs: nova.slice(0, 1000), total: nova.length, bar: FAILED });
    await t.next();
    expect(t.shows()).toEqual({ slabs: nova.slice(0, 2000), total: nova.length, bar: null });
  });
});
