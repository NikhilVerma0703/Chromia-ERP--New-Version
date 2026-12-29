'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { MarkChip } from '@/components/fab/SlabChips';
import { BayCell } from '@/components/inventory/BayCell';
import { MultiSelect } from '@/components/inventory/MultiSelect';
import { displayBatch } from '@/lib/batchDisplay';
import { slabMarkOf } from '@/lib/fab/slabMark';
import { BAY_PICK_NO_ANSWER, bayPickFailure, bayPickSentence } from '@/lib/inventory/bayPick';
import { filterParams, NONE } from '@/lib/inventory/filterValues';
import { bayChoices, GRADE_OPTIONS } from '@/lib/inventory/intakeRules';
import { shownLine } from '@/lib/inventory/listPage';
import type { OperatorList, OperatorSlab } from '@/lib/inventory/operatorStock';
import { inOrder, nextSorts, type SlabSort, type SlabSortKey } from '@/lib/inventory/slabOrder';
import { displaySlab } from '@/lib/slabLabel';
import { canonThickness, THICKNESS_OPTS } from '@/lib/thickness';

const API = '/api/chromia/finished-goods';
const EMPTY = { design: '', batch: '', slab: '', bay: '', grade: '', thickness: '' };
type Search = typeof EMPTY;
type PickBay = (slab: OperatorSlab, bay: string | null) => Promise<string | null>;

const inputCls =
  'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

/** What the boxes offer: every value met in the slabs read so far. The page
 *  opens on all of this login's stock, so that is every value there is. */
interface Values { designs: string[]; bays: string[]; grades: string[]; thicknesses: string[] }
const NO_VALUES: Values = { designs: [], bays: [], grades: [], thicknesses: [] };
/** When the opening list is lost on the way: the ERP's own words too, as the main screen falls back to its own. */
const withUsual = (have: Values): Values => ({
  ...have,
  grades: [...new Set([...GRADE_OPTIONS, ...have.grades])],
  thicknesses: [...new Set([...THICKNESS_OPTS, ...have.thicknesses])],
});

function addValues(have: Values, { slabs, designs }: OperatorList): Values {
  const add = (cur: string[], more: (string | null)[], key = (v: string) => v) => {
    const all = new Map(cur.map((v) => [key(v), v]));
    for (const v of more) if (v?.trim() && !all.has(key(v))) all.set(key(v), v);
    return all.size === cur.length ? cur : [...all.values()].sort((a, b) => a.localeCompare(b));
  };
  return {
    // A colour is searched whatever its capitals and spaces, so it is offered once.
    designs: add(have.designs, designs, (v) => v.trim().replace(/\s+/g, ' ').toLowerCase()),
    bays: add(have.bays, slabs.map((s) => s.bayNumber)),
    grades: add(have.grades, slabs.map((s) => s.grade)),
    thicknesses: add(have.thicknesses, slabs.map((s) => canonThickness(s.slabThickness) || s.slabThickness)),
  };
}

/** A search that failed is not an empty shelf: it says so, and the last list stays. */
class LoadFailed extends Error {}
/** A login left idle for hours has ended, and what comes back is then the sign-in page. */
const LOGIN_ENDED = 'your login has ended';
const loginEnded = (answer: Response) => answer.status === 401 || answer.redirected;

/** Every slab that matches, not the first page of them: the server sends 5,000 at a time. */
async function* pagesOf(search: Search): AsyncGenerator<OperatorList> {
  for (let offset = 0, more = true; more; ) {
    const params = filterParams(search);
    if (offset > 0) params.set('offset', String(offset));
    const answer = await fetch(`${API}?${params}`);
    if (loginEnded(answer)) throw new LoadFailed(LOGIN_ENDED);
    if (!answer.ok) throw new LoadFailed(`the server answered ${answer.status}`);
    const page = (await answer.json()) as OperatorList;
    yield page;
    offset += page.slabs.length;
    more = page.slabs.length > 0 && offset < page.total;
  }
}

/** Saves one bay. Resolves to null when it is saved, or to what went wrong. */
async function saveBay(slab: number, bay: string | null): Promise<string | null> {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slab, bay }) });
    if (loginEnded(r)) return `${LOGIN_ENDED}. Reload this page to sign in again`;
    return bayPickFailure(r.ok, await r.json().catch(() => null));
  } catch {
    return BAY_PICK_NO_ANSWER;
  }
}

/** A slab whose bay was picked here. */
interface Picked {
  bay: string | null; // the last one picked: the row shows it from the press on
  kept: string | null; // the one the server holds, as far as is known: shown again when a save fails
  savedAt: number;
  lostAt: number; // when an answer was lost, so that the server may hold that pick; 0 once a save or a later list has told
  saving: number; // picks still being saved, one after the other
  last: Promise<unknown>;
}

/** A slab as a list has it, or with the bay picked here while that is being saved or was saved after the list was asked for. */
function withPick(s: OperatorSlab, p: Picked | undefined, asked: number): OperatorSlab {
  if (!p) return s;
  if (p.lostAt < asked) p.lostAt = 0;
  if (p.savedAt < asked) {
    if (!p.saving) return s;
    p.kept = s.bayNumber;
  }
  return { ...s, bayNumber: p.bay };
}

/**
 * The Chromia operator's Finished Goods: the six search boxes and the table they
 * answer (the owner, 29 Dec 2026). Boxes, table, sorting and row colours are
 * those of the main ERP's Slabs table; its other boxes, its buttons and the
 * slab's own panel are not here. The Bay cell is the Chromia Incharge's
 * (components/inventory/BayCell): press it, pick a bay, and it is saved.
 */
export function SlabSearch() {
  const [boxes, setBoxes] = useState<Search>(EMPTY);
  const [values, setValues] = useState<Values>(NO_VALUES);
  const [list, setList] = useState<{ id: number; slabs: OperatorSlab[] }>({ id: 0, slabs: [] });
  const [total, setTotal] = useState<number | null>(null);
  const [sorts, setSorts] = useState<SlabSort[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [notes, setNotes] = useState<{ slab: number; says: string; at: number }[]>([]); // bays that were not saved, or may not be

  const turn = useRef(0); // the search on screen; an answer to an earlier one is dropped
  const sortsNow = useRef<SlabSort[]>([]);
  const picks = useRef(new Map<number, Picked>());
  const opened = useRef(false); // all of this login's stock has been read once

  const run = useCallback(async (search: Search) => {
    const mine = ++turn.current;
    const whole = String(filterParams(search)) === '';
    const slabs = new Map<number, OperatorSlab>();
    setLoading(true);
    try {
      // A bay still being saved goes first, so that this list knows it: for three seconds at most.
      const saving = [...picks.current.values()].filter((p) => p.saving > 0).map((p) => p.last);
      if (saving.length > 0) await Promise.race([Promise.all(saving), new Promise((r) => setTimeout(r, 3000))]);
      if (mine !== turn.current) return;
      const asked = Date.now();
      let first = true;
      for await (const page of pagesOf(search)) {
        setValues((have) => addValues(have, page));
        if (mine !== turn.current) {
          if (whole) continue; // read to its end for what the boxes offer
          return;
        }
        for (const s of page.slabs) if (!slabs.has(s.slabNumber)) slabs.set(s.slabNumber, s);
        const rows = inOrder([...slabs.values()].map((s) => withPick(s, picks.current.get(s.slabNumber), asked)), sortsNow.current);
        const drawnAnew = first ? 1 : 0; // a later page is added to the rows that stand
        setList((cur) => ({ id: cur.id + drawnAnew, slabs: rows }));
        setTotal(page.total);
        setFailed(null);
        setNotes((all) => all.filter((n) => n.at > asked)); // "Search again to check it": this list is that check
        setLoading(false);
        first = false;
      }
      if (whole) opened.current = true;
    } catch (e) {
      if (whole && !opened.current) setValues(withUsual);
      if (mine === turn.current) {
        setFailed(e instanceof LoadFailed ? e.message : 'no answer came, so this device may have lost the network');
      }
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void run(EMPTY); }, [run]);

  const sortBy = useCallback((k: SlabSortKey, add: boolean) => {
    const next = nextSorts(sortsNow.current, k, add);
    sortsNow.current = next;
    setSorts(next);
    setList((cur) => ({ id: cur.id + 1, slabs: inOrder(cur.slabs, next) }));
  }, []);

  const pickBay = useCallback<PickBay>(async ({ slabNumber: slab, barcode, bayNumber }, bay) => {
    const name = displaySlab(slab, barcode);
    const p = picks.current.get(slab) ?? { bay, kept: bayNumber, savedAt: 0, lostAt: 0, saving: 0, last: Promise.resolve() };
    // The row takes its new bay where it stands, even in a table sorted by bay: it must not jump from under the finger.
    const show = (b: string | null) => setList((cur) => ({ ...cur, slabs: cur.slabs.map((s) => (s.slabNumber === slab ? { ...s, bayNumber: b } : s)) }));
    if (!p.saving) p.kept = bayNumber;
    p.bay = bay;
    p.saving++;
    picks.current.set(slab, p);
    show(bay); // from the press on, so that a table sorted before the answer still shows it
    // One after the other: a second pick on this slab is saved after the first, and so it is the one that stays.
    const save = p.last.then(() => saveBay(slab, bay));
    p.last = save;
    const why = await save;
    p.saving--;
    if (!why) { p.kept = bay; p.savedAt = Date.now(); p.lostAt = 0; }
    if (why === BAY_PICK_NO_ANSWER) p.lostAt = Date.now();
    if (!p.saving && p.bay !== p.kept) { p.bay = p.kept; show(p.kept); }
    // After a lost answer the server may hold that pick, so a refusal that follows does not say that nothing was changed.
    const told = why && p.lostAt ? BAY_PICK_NO_ANSWER : why;
    // A line for each slab it went wrong with, until that slab is saved.
    const line = told ? [{ slab, says: bayPickSentence(name, told), at: Date.now() }] : [];
    setNotes((all) => [...all.filter((n) => n.slab !== slab), ...line]);
    return told;
  }, []);

  /** Back to the list as the page opened: no box filled, no heading pressed. */
  const clear = () => {
    setBoxes(EMPTY);
    sortsNow.current = [];
    setSorts([]);
    void run(EMPTY);
  };

  /** A box that is typed in waits for Search; a list applies when it closes. Both as in the main ERP. */
  const typed = (key: keyof Search) => ({
    className: inputCls,
    value: boxes[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setBoxes({ ...boxes, [key]: e.target.value }),
  });
  const listed = (key: keyof Search, offered: readonly string[], none: string) => ({
    className: inputCls,
    value: boxes[key],
    onChange: (v: string) => {
      const next = { ...boxes, [key]: v };
      setBoxes(next);
      void run(next);
    },
    options: [...offered.map((v) => ({ value: v, label: v })), { value: NONE, label: none }],
  });

  return (
    <div className="space-y-4">
      <form
        className="rounded-xl border border-gray-200 bg-white p-4"
        onSubmit={(e) => { e.preventDefault(); void run(boxes); }}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <input {...typed('design')} placeholder="Colour / design" aria-label="Colour or design" list="fg-designs" />
          <datalist id="fg-designs">{values.designs.map((d) => <option key={d} value={d} />)}</datalist>
          <input {...typed('batch')} placeholder="Batch" aria-label="Batch" />
          <input {...typed('slab')} placeholder="Slab # / barcode" aria-label="Slab number or barcode" />
          <MultiSelect {...listed('bay', bayChoices(values.bays), '— no bay —')} anyLabel="Any bay" countWord="bays" />
          <MultiSelect {...listed('grade', values.grades, '— not graded —')} anyLabel="Any grade" countWord="grades" />
          <MultiSelect {...listed('thickness', values.thicknesses, '— not set —')} anyLabel="Any thickness" countWord="thicknesses" />
        </div>
        <div className="mt-3 flex gap-2">
          <button type="submit" className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-dark">Search</button>
          <button
            type="button"
            onClick={clear}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50"
          >
            Clear
          </button>
        </div>
      </form>

      {failed && (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <b>Stock list not refreshed</b>: {failed}.{' '}
          {list.slabs.length > 0 && 'What is shown below is the last list that loaded and may be out of date. '}
          {failed === LOGIN_ENDED ? 'Reload this page to sign in again.' : 'Press Search to try again.'}
        </p>
      )}
      {notes.length > 0 && (
        <div className="space-y-1 text-sm text-red-700">{notes.map((n) => <p key={n.slab} role="alert">{n.says}</p>)}</div>
      )}

      {/* Over the table, not under it: with every slab listed, the foot is thousands of rows down. */}
      {!loading && list.slabs.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
          <span>{shownLine(list.slabs.length, total)}</span>
          {TINTS.map(([status, label]) => (
            <span key={status} className="inline-flex items-center gap-1.5">
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[status]}`} />{label}
            </span>
          ))}
        </p>
      )}
      <SlabTable list={list} sorts={sorts} onSort={sortBy} onPick={pickBay} loading={loading} failed={failed !== null} />
    </div>
  );
}

/** The row colours of the main ERP's table (InventoryDashboard STATUS_TINT), made
 *  solid, so that the pinned slab number covers what scrolls under it. */
const TINT: Record<string, string> = {
  RESERVED: 'bg-[#fffcf1] hover:bg-amber-50',
  PACKED: 'bg-[#fff9f2] hover:bg-orange-50',
  DISPATCHED: 'bg-[#fefacf] hover:bg-yellow-100',
  RETURNED: 'bg-[#f4fef9] hover:bg-emerald-50',
  CTS: 'bg-[#f5fbff] hover:bg-sky-50',
  CHROMIA: 'bg-[#f8f7ff] hover:bg-violet-50',
  NOT_FOUND: 'bg-[#fff5f6] hover:bg-rose-50',
};
const TINTS: [string, string][] = [
  ['RESERVED', 'Reserved'], ['PACKED', 'Packed'], ['DISPATCHED', 'Dispatched'],
  ['RETURNED', 'Returned'], ['CTS', 'Cut to size'], ['CHROMIA', 'At Chromia'],
];
const DOT: Record<string, string> = {
  RESERVED: 'bg-amber-100', PACKED: 'bg-orange-100', DISPATCHED: 'bg-yellow-200',
  RETURNED: 'bg-emerald-100', CTS: 'bg-sky-100', CHROMIA: 'bg-violet-100',
};

/** The columns, in the main ERP's order, each with the least width it needs: on a
 *  tablet, where the whole table fits a screen of 1024 px and an upright one shows
 *  it as far as the bay; and from 1140 px, where names stay on one line. What is
 *  left over is shared out. Fixed, so that they stay still while rows are drawn.
 *  Quality Issue is not sorted, there or here. */
const COLUMNS: { head: string; width: string; sort?: SlabSortKey; right?: true }[] = [
  { head: 'Slab #', width: 'w-[74px] min-[1140px]:w-[80px]', sort: 'slabNumber' },
  { head: 'Design', width: 'w-[106px] min-[1140px]:w-[148px]', sort: 'design' },
  { head: 'Batch', width: 'w-[60px] min-[1140px]:w-[70px]', sort: 'batchNumber' },
  { head: 'Thk', width: 'w-[60px] min-[1140px]:w-[64px]', sort: 'slabThickness' },
  { head: 'Grade', width: 'w-[76px] min-[1140px]:w-[80px]', sort: 'grade' },
  { head: 'Quality Issue', width: 'w-[78px] min-[1140px]:w-[102px]' },
  { head: 'Polish', width: 'w-[64px] min-[1140px]:w-[72px]', sort: 'polishType' },
  { head: 'Bay', width: 'w-[72px]', sort: 'bayNumber' },
  { head: 'Frame', width: 'w-[62px] min-[1140px]:w-[74px]', sort: 'frameNumber' },
  { head: 'Sqft', width: 'w-[58px] min-[1140px]:w-[60px]', sort: 'sqft', right: true },
  { head: 'Age', width: 'w-[54px] min-[1140px]:w-[58px]', sort: 'ageDays', right: true },
  { head: 'Status', width: 'w-[104px] min-[1140px]:w-[108px]', sort: 'status' },
];
const CELL = 'px-2 py-2';
/** Stays in view while the rest of a wide table scrolls: a bay is never picked without its slab beside it. */
const FIRST = 'sticky left-0 z-[1] bg-inherit py-2 pl-3 pr-2';
/** The width BayCell lays its list over. */
const BAY = 'px-3 py-2';

const SlabTable = memo(function SlabTable({ list, sorts, onSort, onPick, loading, failed }: {
  list: { id: number; slabs: OperatorSlab[] };
  sorts: readonly SlabSort[];
  onSort: (k: SlabSortKey, add: boolean) => void;
  onPick: PickBay;
  loading: boolean;
  failed: boolean;
}) {
  const parts = useMemo(() => {
    const out: OperatorSlab[][] = [];
    for (let i = 0; i < list.slabs.length; i += PART) out.push(list.slabs.slice(i, i + PART));
    return out;
  }, [list.slabs]);
  const arrow = (k: SlabSortKey) => {
    const i = sorts.findIndex((s) => s.k === k);
    return i < 0 ? '' : (sorts[i].d === 1 ? ' ▴' : ' ▾') + (sorts.length > 1 ? String(i + 1) : '');
  };
  const says = loading ? 'Loading…'
    : list.slabs.length > 0 ? null
    : failed ? 'The stock list could not be loaded. This is not a result.'
    : 'No slabs match the current filters.';

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
      <table className="w-full table-fixed text-sm">
        <colgroup>{COLUMNS.map((c) => <col key={c.head} className={c.width} />)}</colgroup>
        <thead>
          <tr className="border-b border-gray-100 bg-white text-left text-gray-500">
            {COLUMNS.map(({ head, sort, right }, i) => (
              <th
                key={head}
                className={`${i === 0 ? FIRST : head === 'Bay' ? BAY : CELL} ${sort ? 'cursor-pointer hover:text-brand' : ''} ${right ? 'text-right' : ''}`}
                title={sort && 'Sort · Shift+Click adds a level'}
                onClick={sort && ((e) => onSort(sort, e.shiftKey))}
              >
                {head}{sort && arrow(sort)}
              </th>
            ))}
          </tr>
        </thead>
        {says !== null
          ? <tbody><tr><td colSpan={COLUMNS.length} className="px-3 py-10 text-center text-gray-400">{says}</td></tr></tbody>
          : parts.map((rows, i) => <SlabRows key={`${list.id}-${i}`} rows={rows} first={i === 0} onPick={onPick} />)}
      </table>
    </div>
  );
});

/** Rows drawn at a time. */
const PART = 50;

/**
 * Fifty rows of the table, drawn when the screen comes near them. Every slab is
 * in the table, about 4,000 of them, and each has its own list of bays: drawn all
 * at once they would hold a tablet up. Until then the part keeps its place, at
 * the height of the rows already drawn, so the scroll bar tells the truth.
 */
const SlabRows = memo(function SlabRows({ rows, first, onPick }: { rows: OperatorSlab[]; first: boolean; onPick: PickBay }) {
  const part = useRef<HTMLTableSectionElement>(null);
  const [drawn, setDrawn] = useState(first);
  useEffect(() => {
    if (drawn || !part.current) return;
    const near = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) setDrawn(true); }, { rootMargin: '1500px 0px' });
    near.observe(part.current);
    return () => near.disconnect();
  }, [drawn]);
  useLayoutEffect(() => {
    if (first && part.current) part.current.parentElement?.style.setProperty('--row', `${part.current.offsetHeight / rows.length}px`);
  }, [first, rows.length]);

  return (
    <tbody ref={part}>
      {drawn
        ? rows.map((r) => <SlabRow key={r.slabNumber} r={r} onPick={onPick} />)
        : <tr><td colSpan={COLUMNS.length} style={{ height: `calc(var(--row, 37px) * ${rows.length})`, padding: 0 }} /></tr>}
    </tbody>
  );
});

const SlabRow = memo(function SlabRow({ r, onPick }: { r: OperatorSlab; onPick: PickBay }) {
  return (
    <tr className={`break-words border-t border-gray-50 ${TINT[r.status] ?? 'bg-white hover:bg-[#fcfdfd]'}`}>
      <td className={`font-medium text-gray-900 ${FIRST}`}>{displaySlab(r.slabNumber, r.barcode)}</td>
      <td className={CELL}><DesignCell r={r} /></td>
      <td className={CELL}>{displayBatch(r.batchNumber)}</td>
      <td className={CELL}>{canonThickness(r.slabThickness) || '—'}</td>
      <td className={CELL}><GradeCell grade={r.grade} mark={r.slabMark} /></td>
      <td className={CELL}>{r.qualityIssue.join(', ') || '—'}</td>
      <td className={CELL}>{r.polishType ?? '—'}</td>
      <td className={BAY}><BayCell slab={r.slabNumber} bay={r.bayNumber} onPick={(_, bay) => onPick(r, bay)} /></td>
      <td className={CELL}>{r.frameNumber ?? '—'}</td>
      <td className={`text-right tabular-nums ${CELL}`}>{r.sqft || '—'}</td>
      <td className={`text-right tabular-nums ${CELL}`} title="Days in inventory">{r.ageDays === null ? '—' : `${r.ageDays}d`}</td>
      <td className={CELL}>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.status === 'DISPATCHED' ? 'bg-yellow-200 text-yellow-900' : 'bg-gray-100 text-gray-600'}`}>{r.status}</span>
      </td>
    </tr>
  );
});

/** The grade, and what became of a slab that was cut (InventoryDashboard GradeCell). */
function GradeCell({ grade, mark }: { grade: string | null; mark: string | null }) {
  const m = slabMarkOf(mark, grade);
  if (m === 'FULL_SLAB') return <>{grade ?? '—'}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      {grade?.trim().toUpperCase() !== m && <span>{grade ?? '—'}</span>}
      <MarkChip mark={m} />
    </span>
  );
}

/** The design a slab is sold as; under a printed one, the stone it was printed on (InventoryDashboard DesignCell). */
function DesignCell({ r }: { r: OperatorSlab }) {
  if (r.baseDesign === undefined) return <>{r.design ?? '—'}</>;
  const on = r.baseDesign ?? '—';
  return (
    <span className="inline-flex flex-col leading-tight" title={`Printed at Chromia${r.chromiaName ? ` as "${r.chromiaName}"` : ''} on ${on}`}>
      <span>{r.design ?? '—'}</span>
      <span className="text-[10px] text-gray-400">on {on}</span>
    </span>
  );
}
