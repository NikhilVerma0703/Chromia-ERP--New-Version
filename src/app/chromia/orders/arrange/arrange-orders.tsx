'use client';

import Link from 'next/link';
import { memo, useActionState, useCallback, useEffect, useMemo, useState } from 'react';

import { FormError } from '@/components/chromia/ui';
import { ComboInput } from '@/components/chromia/ui/combo';
import { field, SectionCard } from '@/components/chromia/ui/form';
import { useSubmitGuard } from '@/components/chromia/ui/submit-guard';
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import {
  arrangeProblems,
  changedPlaces,
  clearPiOf,
  editPlace,
  isNumberedInTurn,
  parseSerial,
  piKeyOf,
  renumberPi,
  setCustomerOf,
  setPiOf,
  type ArrangeOrder,
  type ArrangePlace,
} from '@/lib/chromia/order-arrange';
import { groupOrders, NO_CUSTOMER_LABEL, NO_PI_LABEL, outlineLetter, outlineRoman, PI_LABEL, referenceKey, type PiReference } from '@/lib/chromia/orders';
import { arrangeOrdersAction, type ArrangeState } from '@/lib/chromia/server/actions/order-arrange';

import { OrderStatusBadge } from '../orders-table';
import { CUSTOMER_ROW, PI_ROW, td, tdMuted, th } from '../table-style';

const placeOf = ({ id, customerName, piNumber, piSerial }: ArrangePlace): ArrangePlace => ({ id, customerName, piNumber, piSerial });

/** Each name once, in any case or spacing, A–Z. */
const distinct = (names: Iterable<string>) => {
  const seen = new Map<string, string>();
  for (const name of names) {
    const key = referenceKey(name);
    if (key && !seen.has(key)) seen.set(key, name.trim());
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};

/** Places as groupOrders reads rows: a PI is its customer + number. */
const asRows = (places: readonly ArrangePlace[], info: ReadonlyMap<string, ArrangeOrder>) =>
  places.map((p) => {
    const serial = parseSerial(p.piSerial);
    return {
      id: p.id,
      customerName: p.customerName.trim(),
      piId: piKeyOf(p),
      piNumber: p.piNumber.trim() || null,
      piSerial: typeof serial === 'number' ? serial : null,
      designName: info.get(p.id)?.designName ?? null,
    };
  });

const button =
  'border-line surface hover:border-line-strong inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium whitespace-nowrap transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-50';
const primary =
  'bg-brand-600 hover:bg-brand-700 inline-flex h-11 items-center justify-center rounded-lg px-5 text-sm font-semibold whitespace-nowrap text-white disabled:cursor-not-allowed disabled:opacity-50';
const CHANGED_ROW = 'bg-[color-mix(in_srgb,var(--color-status-hold)_9%,var(--surface))]';

/**
 * Arrange Orders' list and actions (the owner, 7 Dec 2026, change 3).
 *
 *   The list     every order, in ORDERS' order, with its place as three
 *                fields — Customer Name and PI/Reference Number (pick or
 *                type), S.No. — to change one by one. A changed order is
 *                tinted and says where it was; Undo puts it back.
 *   Selected     tick orders, then give them all one Customer Name or one
 *                PI/Reference Number (those new to the PI take its next
 *                S.No.s, in the list's order), or take them out of their PI.
 *   Preview      ORDERS as it will look — Customer → PI → S.No. → design —
 *                with "Number 1, 2, 3 …" for a PI with gaps or repeats.
 *   Save         every change together, or none (arrangeOrdersAction); the
 *                list then shows the orders as stored.
 * Nothing is stored before Save; leaving the page with changes asks first.
 */
export function ArrangeOrders({
  orders,
  latestFirst,
  customerNames,
  piReferences,
}: {
  orders: ArrangeOrder[];
  /** Order ids, the latest entered first — the order ORDERS lists customers in. */
  latestFirst: string[];
  customerNames: string[];
  piReferences: PiReference[];
}) {
  const read = useMemo(() => orders.map(placeOf), [orders]);
  const readById = useMemo(() => new Map(read.map((p) => [p.id, p])), [read]);
  const info = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const [base, setBase] = useState(orders);
  const [draft, setDraft] = useState<ArrangePlace[]>(read);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  // Saved: the page brings the orders as stored — start again from them.
  if (base !== orders) {
    setBase(orders);
    setDraft(read);
    setSelected(new Set());
  }

  const [search, setSearch] = useState('');
  const [show, setShow] = useState<'all' | 'noPi' | 'changed'>('all');
  const [bulkCustomer, setBulkCustomer] = useState('');
  const [bulkPi, setBulkPi] = useState('');
  const [state, formAction, pending] = useActionState<ArrangeState, FormData>(arrangeOrdersAction, {});
  const guard = useSubmitGuard(pending);

  const changes = useMemo(() => changedPlaces(read, draft), [read, draft]);
  const changedIds = useMemo(() => new Set(changes.map((p) => p.id)), [changes]);
  const problems = useMemo(() => arrangeProblems(draft), [draft]);
  const problemCount = Object.keys(problems).length;

  // The names offered: those stored, and those typed here.
  const customerSig = draft.map((p) => p.customerName).join('\u0002');
  const customerOptions = useMemo(() => distinct([...customerNames, ...customerSig.split('\u0002')]), [customerNames, customerSig]);
  const piSig = draft.map((p) => `${referenceKey(p.customerName)}\u0001${p.piNumber}`).join('\u0002');
  const piOptions = useMemo(() => {
    const byCustomer = new Map<string, string[]>();
    const pairs = [
      ...piReferences.map((pi) => [referenceKey(pi.customerName), pi.number] as const),
      ...piSig.split('\u0002').map((pair) => pair.split('\u0001') as unknown as readonly [string, string]),
    ];
    for (const [customer, number] of pairs) {
      if (!number?.trim()) continue;
      byCustomer.set(customer, [...(byCustomer.get(customer) ?? []), number]);
    }
    const every = distinct(pairs.map(([, number]) => number ?? ''));
    return { every, of: new Map([...byCustomer].map(([customer, numbers]) => [customer, distinct(numbers)])) };
  }, [piReferences, piSig]);

  const query = search.trim().toLowerCase();
  const visible = draft.filter((p) => {
    const was = readById.get(p.id)!;
    if (show === 'noPi' && was.piNumber) return false;
    if (show === 'changed' && !changedIds.has(p.id)) return false;
    if (!query) return true;
    return [p.customerName, p.piNumber, was.customerName, was.piNumber, info.get(p.id)?.designName ?? ''].some((text) => text.toLowerCase().includes(query));
  });
  const allShownSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));

  const edit = useCallback((id: string, patch: Partial<Omit<ArrangePlace, 'id'>>) => setDraft((d) => editPlace(d, id, patch)), []);
  const undo = useCallback((id: string) => setDraft((d) => d.map((p) => (p.id === id ? readById.get(id)! : p))), [readById]);
  const toggle = useCallback(
    (id: string) =>
      setSelected((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const toggleShown = () =>
    setSelected((s) => {
      const next = new Set(s);
      for (const p of visible) {
        if (allShownSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });

  /** The list in the order it will be grouped: customer, PI, S.No. */
  const sortAsGrouped = () =>
    setDraft((d) => {
      const at = new Map(latestFirst.map((id, i) => [id, i]));
      const byId = new Map(d.map((p) => [p.id, p]));
      const rows = asRows([...d].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0)), info);
      return groupOrders(rows).flatMap((customer) => customer.pis.flatMap((pi) => pi.rows.map((row) => byId.get(row.id)!)));
    });

  // Leaving with changes not saved asks first.
  const dirty = changes.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const payload = JSON.stringify(changes.map((p) => ({ ...p, version: info.get(p.id)!.version })));
  const preview = useMemo(() => {
    const at = new Map(latestFirst.map((id, i) => [id, i]));
    return groupOrders(asRows([...draft].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0)), info));
  }, [draft, latestFirst, info]);

  return (
    <div className="flex flex-col gap-6" data-arrange="">
      <SectionCard
        title="Orders and their places"
        accent="brand"
        padded={false}
        actions={
          <span className="text-muted text-xs font-medium" data-arrange-count="">
            {visible.length === draft.length ? `All ${draft.length} orders` : `${visible.length} of ${draft.length} orders`}
          </span>
        }
      >
        <div className="border-line flex flex-wrap items-end gap-3 border-b py-4 pr-6 pl-7">
          <label className="flex w-full min-w-0 flex-col gap-1.5 sm:w-72">
            <span className="text-sm font-medium">Find</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Customer, ${PI_LABEL} or design`} className={field} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-medium">Show</span>
            <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} className={`${field} pr-9`} data-arrange-show="">
              <option value="all">Every order</option>
              <option value="noPi">Orders that had no PI</option>
              <option value="changed">Orders changed here</option>
            </select>
          </label>
          <button type="button" onClick={sortAsGrouped} className={button} title="Put the list in the order ORDERS will show: customer, PI, S.No.">
            Sort as ORDERS will show
          </button>
        </div>

        <div className="overflow-x-auto overscroll-x-contain">
          <table className="w-full border-separate border-spacing-0 text-left text-sm" data-arrange-table="">
            <thead>
              <tr>
                <th className={`${th} w-12 text-center`}>
                  <input
                    type="checkbox"
                    checked={allShownSelected}
                    onChange={toggleShown}
                    aria-label={allShownSelected ? 'Unselect the orders shown' : 'Select every order shown'}
                    className="accent-brand-600 size-5 align-middle"
                  />
                </th>
                <th className={th}>Design Name</th>
                <th className={th}>Customer Name *</th>
                <th className={th}>{PI_LABEL}</th>
                <th className={`${th} text-center`}>S.No.</th>
                <th className={th}>Status</th>
                <th className={`${th} text-right`}>Undo</th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className={`${tdMuted} py-8 text-center`}>
                    No order matches — change Find or Show.
                  </td>
                </tr>
              ) : (
                visible.map((place, i) => (
                  <PlaceRow
                    key={place.id}
                    place={place}
                    order={info.get(place.id)!}
                    was={readById.get(place.id)!}
                    changed={changedIds.has(place.id)}
                    problem={problems[place.id]}
                    checked={selected.has(place.id)}
                    zebra={i % 2 === 1}
                    customerOptions={customerOptions}
                    piOptions={piOptions.of.get(referenceKey(place.customerName)) ?? piOptions.every}
                    onToggle={toggle}
                    onEdit={edit}
                    onUndo={undo}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title="How ORDERS will look" accent="active">
        <Preview groups={preview} draft={draft} problems={problems} changed={changedIds} onRenumber={(key) => setDraft((d) => renumberPi(d, key))} />
      </SectionCard>

      {/* The actions, always in reach at the foot of the screen. */}
      <div className="border-line surface sticky bottom-0 z-20 flex flex-col gap-3 rounded-t-xl border px-5 py-4 shadow-[0_-6px_16px_-8px_rgba(16,24,40,0.22)]" data-arrange-bar="">
        {selected.size > 0 ? (
          <div className="border-line flex flex-wrap items-end gap-3 border-b pb-3" data-arrange-selected={selected.size}>
            <p className="w-full text-sm font-semibold">
              {selected.size} {selected.size === 1 ? 'order' : 'orders'} selected
              <button type="button" onClick={() => setSelected(new Set())} className="text-brand-700 ml-3 text-sm font-medium hover:underline">
                Clear selection
              </button>
            </p>
            <div className="flex min-w-0 flex-1 basis-64 items-end gap-2">
              <label htmlFor="bulkCustomer" className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-muted text-[13px] font-medium">Customer Name for them</span>
                <ComboInput id="bulkCustomer" name="bulkCustomer" options={customerOptions} value={bulkCustomer} onChange={setBulkCustomer} placeholder="Type or pick" className={field} />
              </label>
              <button
                type="button"
                disabled={!bulkCustomer.trim()}
                onClick={() => setDraft((d) => setCustomerOf(d, selected, bulkCustomer.trim()))}
                className={button}
                data-arrange-apply="customer"
              >
                Apply
              </button>
            </div>
            <div className="flex min-w-0 flex-1 basis-64 items-end gap-2">
              <label htmlFor="bulkPi" className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-muted text-[13px] font-medium">{PI_LABEL} for them</span>
                <ComboInput id="bulkPi" name="bulkPi" options={piOptions.every} value={bulkPi} onChange={setBulkPi} placeholder="Type or pick" className={field} />
              </label>
              <button
                type="button"
                disabled={!bulkPi.trim()}
                onClick={() => setDraft((d) => setPiOf(d, selected, bulkPi.trim()))}
                className={button}
                data-arrange-apply="pi"
                title="Those not in this PI yet take its next S.No.s, in the list's order"
              >
                Apply
              </button>
            </div>
            <button type="button" onClick={() => setDraft((d) => clearPiOf(d, selected))} className={button} data-arrange-apply="clear">
              Remove PI
            </button>
          </div>
        ) : (
          <p className="text-muted text-xs">Tick orders to give them one Customer Name or one {PI_LABEL} at once — or change each order in the list.</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto text-sm" data-arrange-changes={changes.length}>
            <span className="font-semibold tabular-nums">{changes.length}</span> {changes.length === 1 ? 'order' : 'orders'} changed
            {problemCount ? (
              <span className="text-status-waste font-semibold">
                {' '}
                · {problemCount} to fix
              </span>
            ) : null}
          </p>
          <button type="button" disabled={!dirty || pending} onClick={() => setDraft(read)} className={button}>
            Discard changes
          </button>
          <form action={formAction} onSubmit={guard}>
            <input type="hidden" name="changes" value={payload} />
            <button type="submit" disabled={!dirty || problemCount > 0 || pending} className={primary} data-arrange-save="">
              {pending ? 'Saving…' : changes.length ? `Save ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}` : 'Save changes'}
            </button>
          </form>
        </div>
        <FormError message={state.error} />
        {state.savedAt && !state.error && !dirty ? (
          <p className="text-status-done text-sm font-medium" role="status" data-arrange-saved={state.saved}>
            Saved — {state.saved} {state.saved === 1 ? 'order' : 'orders'} arranged
            {state.pis ? `, now in ${state.pis} ${state.pis === 1 ? 'PI' : 'PIs'}` : ''}. The KPIs have counted them again.{' '}
            <Link href={`${APP_ROUTES.orders}#orders`} className="text-brand-700 underline">
              See them in ORDERS
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** One order's row: its place as fields, where it was, and what is wrong with it. */
const PlaceRow = memo(function PlaceRow({
  place,
  order,
  was,
  changed,
  problem,
  checked,
  zebra,
  customerOptions,
  piOptions,
  onToggle,
  onEdit,
  onUndo,
}: {
  place: ArrangePlace;
  order: ArrangeOrder;
  was: ArrangePlace;
  changed: boolean;
  problem: string | undefined;
  checked: boolean;
  zebra: boolean;
  customerOptions: string[];
  piOptions: string[];
  onToggle: (id: string) => void;
  onEdit: (id: string, patch: Partial<Omit<ArrangePlace, 'id'>>) => void;
  onUndo: (id: string) => void;
}) {
  const id = place.id;
  const tone = changed ? CHANGED_ROW : zebra ? 'bg-[#f8f9fb]' : 'bg-[var(--surface)]';
  const wasText = [was.customerName || NO_CUSTOMER_LABEL, was.piNumber || 'no PI', was.piSerial ? `S.No. ${was.piSerial}` : null].filter(Boolean).join(' · ');
  return (
    <>
      <tr className={tone} data-arrange-row={id} data-changed={changed ? '' : undefined}>
        <td className={`${td} w-12 text-center`}>
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggle(id)}
            aria-label={`Select ${order.designName || place.customerName || 'this order'}`}
            className="accent-brand-600 size-5 align-middle"
          />
        </td>
        <td className={`${td} min-w-[180px]`}>
          <Link
            href={`${APP_ROUTES.orders}/${id}`}
            target="_blank"
            className="text-brand-700 font-medium whitespace-nowrap hover:underline"
            title="Opens the order in a new tab, to change its other details"
          >
            {order.designName ?? 'Open order'}
          </Link>
          <p className="text-muted mt-0.5 text-xs whitespace-nowrap">
            {[order.quantity !== null ? `${order.quantity} ${order.quantity === 1 ? 'slab' : 'slabs'}` : null, order.requested ? `due ${order.requested}` : null].filter(Boolean).join(' · ') || '—'}
          </p>
        </td>
        <td className={`${td} min-w-[220px]`}>
          <label htmlFor={`c-${id}`} className="sr-only">
            Customer Name
          </label>
          <ComboInput id={`c-${id}`} name={`c-${id}`} options={customerOptions} value={place.customerName} onChange={(v) => onEdit(id, { customerName: v })} className={field} />
          {changed ? <p className="text-muted mt-1 text-xs">Was: {wasText}</p> : null}
        </td>
        <td className={`${td} min-w-[190px]`}>
          <label htmlFor={`p-${id}`} className="sr-only">
            {PI_LABEL}
          </label>
          <ComboInput id={`p-${id}`} name={`p-${id}`} options={piOptions} value={place.piNumber} onChange={(v) => onEdit(id, { piNumber: v })} placeholder="No PI" className={field} />
        </td>
        <td className={`${td} min-w-[104px] text-center`}>
          <label htmlFor={`s-${id}`} className="sr-only">
            S.No.
          </label>
          <input
            id={`s-${id}`}
            inputMode="numeric"
            value={place.piSerial}
            onChange={(e) => onEdit(id, { piSerial: e.target.value })}
            disabled={!place.piNumber.trim()}
            placeholder="—"
            maxLength={4}
            className={`${field.replace('w-full', 'w-20')} text-center tabular-nums`}
            aria-invalid={problem ? true : undefined}
          />
        </td>
        <td className={td}>
          <OrderStatusBadge status={order.status} />
        </td>
        <td className={`${td} text-right`}>
          {changed ? (
            <button type="button" onClick={() => onUndo(id)} className={`${button} h-9 px-3 text-xs`} aria-label={`Undo the changes to ${order.designName || 'this order'}`}>
              Undo
            </button>
          ) : null}
        </td>
      </tr>
      {problem ? (
        <tr className={tone} data-arrange-problem={id}>
          <td colSpan={7} className={`${td} text-status-waste py-2 text-sm font-medium`}>
            {/* In view however far the list is scrolled sideways. */}
            <span className="sticky left-4">
              {order.designName ? `${order.designName}: ` : ''}
              {problem}
            </span>
          </td>
        </tr>
      ) : null}
    </>
  );
});

/** ORDERS as it will look after saving: Customer → PI → S.No. → design. */
function Preview({
  groups,
  draft,
  problems,
  changed,
  onRenumber,
}: {
  groups: ReturnType<typeof groupOrders<ReturnType<typeof asRows>[number]>>;
  draft: ArrangePlace[];
  problems: Record<string, string>;
  changed: ReadonlySet<string>;
  onRenumber: (key: string) => void;
}) {
  return (
    <div className="overflow-x-auto overscroll-x-contain">
      <table className="w-full border-separate border-spacing-0 text-left text-sm" data-arrange-preview="">
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {groups.map((customer, c) => (
            <PreviewCustomer key={customer.key || c} customer={customer} n={c + 1} draft={draft} problems={problems} changed={changed} onRenumber={onRenumber} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewCustomer({
  customer,
  n,
  draft,
  problems,
  changed,
  onRenumber,
}: {
  customer: ReturnType<typeof groupOrders<ReturnType<typeof asRows>[number]>>[number];
  n: number;
  draft: ArrangePlace[];
  problems: Record<string, string>;
  changed: ReadonlySet<string>;
  onRenumber: (key: string) => void;
}) {
  return (
    <>
      <tr className={CUSTOMER_ROW} data-preview-customer={customer.key}>
        <td className={`${td} w-16 text-center text-[15px] font-bold tabular-nums shadow-[inset_4px_0_0_var(--color-brand-600)]`}>{n}</td>
        <td className={`${td} text-[15px] font-bold`}>
          {customer.customerName || <span className="text-muted italic">{NO_CUSTOMER_LABEL}</span>}
          <span className="text-muted ml-3 text-xs font-medium">
            {customer.pis.filter((pi) => pi.piId).length || 'No'} {customer.pis.filter((pi) => pi.piId).length === 1 ? 'PI' : 'PIs'} ·{' '}
            {customer.pis.reduce((k, pi) => k + pi.rows.length, 0)} orders
          </span>
        </td>
      </tr>
      {customer.pis.map((pi, p) => (
        <PreviewPi key={pi.key} pi={pi} n={p + 1} draft={draft} problems={problems} changed={changed} onRenumber={onRenumber} />
      ))}
    </>
  );
}

function PreviewPi({
  pi,
  n,
  draft,
  problems,
  changed,
  onRenumber,
}: {
  pi: ReturnType<typeof groupOrders<ReturnType<typeof asRows>[number]>>[number]['pis'][number];
  n: number;
  draft: ArrangePlace[];
  problems: Record<string, string>;
  changed: ReadonlySet<string>;
  onRenumber: (key: string) => void;
}) {
  const inTurn = !pi.piId || isNumberedInTurn(draft, pi.piId);
  return (
    <>
      <tr className={PI_ROW} data-preview-pi={pi.piNumber ?? 'none'}>
        <td className={`${td} w-16`} />
        <td className={`${td} pl-8`}>
          <span className="text-brand-800 text-sm font-semibold">
            {outlineRoman(n)} {pi.piNumber ?? <span className="text-muted font-medium italic">{NO_PI_LABEL}</span>}
          </span>
          <span className="text-muted ml-3 text-xs font-medium">
            {pi.rows.length} {pi.rows.length === 1 ? 'design' : 'designs'}
            {pi.piId ? '' : ' · each counted on its own'}
          </span>
          {inTurn ? null : (
            <button
              type="button"
              onClick={() => onRenumber(pi.piId!)}
              className="text-brand-700 border-brand-200 hover:bg-brand-50 ml-3 inline-flex h-8 items-center rounded-md border px-2.5 text-xs font-semibold"
              title="Number this PI's orders 1, 2, 3 … in their present order"
              data-renumber={pi.piNumber ?? ''}
            >
              Number 1, 2, 3 …
            </button>
          )}
        </td>
      </tr>
      {pi.rows.map((row, i) => (
        <tr key={row.id} className={changed.has(row.id) ? CHANGED_ROW : 'bg-[var(--surface)]'} data-preview-order={row.id}>
          <td className={`${td} w-16`} />
          <td className={`${td} pl-12`}>
            <span className="text-muted mr-2 text-xs font-medium tabular-nums">{pi.piId ? `S.No. ${row.piSerial ?? '?'}` : outlineLetter(i + 1)}</span>
            <span className="font-medium">{row.designName ?? 'Order'}</span>
            {problems[row.id] ? <span className="text-status-waste ml-2 text-xs font-medium">— {problems[row.id]}</span> : null}
            {changed.has(row.id) && !problems[row.id] ? <span className="text-muted ml-2 text-xs">changed</span> : null}
          </td>
        </tr>
      ))}
    </>
  );
}
