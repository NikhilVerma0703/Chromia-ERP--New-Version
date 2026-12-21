import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState, PageHeader, type Tone } from '@/components/chromia/ui';
import { field, SectionCard } from '@/components/chromia/ui/form';
import {
  BoardIcon,
  BoardKpiHead,
  boardButton,
  boardCount,
  boardCta,
  boardField,
  boardLabel,
  boardSub,
  boardTileLink,
  BOARD_TEXT,
  type BoardIconName,
} from '@/components/chromia/ui/kpi-board';
import { chromiaHasFullOrderAccess } from '@/lib/chromia/access';
import { API_ROUTES, APP_ROUTES } from '@/lib/chromia/constants/app';
import {
  hideCustomer,
  LATEST_COMPLETED_COUNT,
  ORDER_VIEW_LABELS,
  orderUnitKey,
  parseOrderSearch,
  parseOrderView,
  PI_LABEL,
  unitsLabel,
  type OrderView,
} from '@/lib/chromia/orders';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';
import {
  countOrders,
  listOrders,
  listOrdersInView,
  loadCustomerNames,
  loadInitiatorNames,
  loadPiReferences,
  searchOrders,
  type OrderRow,
} from '@/lib/chromia/server/repositories/order-repository';
import { loadBaseMaterialNames, loadDesignFileNames } from '@/lib/chromia/server/services/operator-service';
import { requirePageUser } from '@/lib/pageUser';

import { OrderForm } from './order-form';
import { OrdersTable } from './orders-table';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

/** What the page's address carries: the Dashboard's search, the KPI list open, and ORDERS' Design Name search. */
type OrdersQuery = { customer?: string; design?: string; view?: OrderView | null; ordersDesign?: string };

/** A link to this page with the given searches and view, keeping the URL short. */
function ordersHref({ customer, design, view, ordersDesign }: OrdersQuery, hash = ''): string {
  const params = new URLSearchParams();
  if (customer) params.set('customer', customer);
  if (design) params.set('design', design);
  if (view) params.set('view', view);
  if (ordersDesign) params.set('ordersDesign', ordersDesign);
  const query = params.toString();
  return `${query ? `${APP_ROUTES.orders}?${query}` : APP_ROUTES.orders}${hash}`;
}

/** The rest of the address, as hidden fields of a GET search form. */
function KeepQuery({ query }: { query: OrdersQuery }) {
  const params = new URLSearchParams(ordersHref(query).split('?')[1] ?? '');
  return (
    <>
      {[...params].map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}

const countPill = (n: number) => (
  <span className="border-line surface text-muted rounded-full border px-3 py-1 text-xs font-medium">
    <span className="text-foreground font-semibold tabular-nums">{n}</span> {n === 1 ? 'order' : 'orders'}
  </span>
);

/** A Completed / Pending list's pill (7 Dec 2026): its PIs — what the KPI counts — and their orders. */
const unitPill = (rows: OrderRow[]) => {
  const units = new Set(rows.map(orderUnitKey)).size;
  return (
    <span className="border-line surface text-muted rounded-full border px-3 py-1 text-xs font-medium" data-units={units}>
      <span className="text-foreground font-semibold tabular-nums">{unitsLabel(units, rows.filter((r) => !r.piId).length)}</span> ·{' '}
      <span className="text-foreground font-semibold tabular-nums">{rows.length}</span> {rows.length === 1 ? 'order' : 'orders'}
    </span>
  );
};

const searchButton =
  'bg-brand-600 hover:bg-brand-700 inline-flex h-11 items-center justify-center rounded-lg px-6 text-sm font-semibold text-white';
const clearButton =
  'border-line surface hover:border-line-strong inline-flex h-11 items-center justify-center rounded-lg border px-5 text-sm font-medium transition-colors hover:bg-[var(--surface-muted)]';

/** Each KPI card: its colour, the words on it, and what it counts. */
// Each KPI's colour and icon on the dark band (21 Dec 2026): green, red, cyan and amber as before.
const KPI: Record<OrderView, { title: string; status: Tone; icon: BoardIconName; slabs?: boolean; units?: boolean; empty: string }> = {
  // PI-based (the owner, 7 Dec 2026, change 2): each PI/Reference Number once — see countOrders.
  completed: { title: 'Total Completed Orders', status: 'done', icon: 'clipboardCheck', units: true, empty: 'No PI has every design delivered yet.' },
  pending: { title: 'Total Pending Orders', status: 'waste', icon: 'clock', units: true, empty: 'No order is pending.' },
  // Printing Status (2 Dec 2026, change 3): these two count SLABS — see printingKpiOf.
  printed: { title: 'Total Printing Completed', status: 'approved', icon: 'printer', slabs: true, empty: 'No order has its printing completed yet.' },
  notPrinted: { title: 'Total Not Printing', status: 'hold', icon: 'printerOff', slabs: true, empty: 'Every order has its printing completed.' },
};

/** The order count under a slab KPI: "slabs · 3 orders". */
const ordersOf = (n: number) => `slabs · ${n} ${n === 1 ? 'order' : 'orders'}`;
/** …and under a PI KPI (7 Dec 2026): "3 PIs · 7 orders" — "2 PIs + 1 order without a PI · 7 orders" while some have none. */
const designsOf = (units: number, withoutPi: number, n: number) => `${unitsLabel(units, withoutPi)} · ${n} ${n === 1 ? 'order' : 'orders'}`;

/**
 * Orders (17 Nov 2026) — customer orders, recorded and tracked. Standalone:
 * it reads and writes only chromia_order and its photos, and no slab page,
 * count, KPI or report reads it.
 *
 *   Dashboard       Search Customer Name or PI/Reference Number (the Chromia
 *                   Operator: Design Name or PI); Total Completed Orders
 *                   (green) and Total Pending Orders (red) — counting each
 *                   PI/Reference Number once (7 Dec 2026): Completed only when
 *                   every design of the PI is delivered, an order with no PI
 *                   yet on its own — each opening its orders with the Total of
 *                   Quantity of Slabs and an Excel download; and (2 Dec 2026)
 *                   Total Printing Completed and Total Not Printing, counting
 *                   SLABS, opened the same way (printingKpiOf);
 *   Order Entry     the order form, with DELIVERY STATUS and Reference Photo
 *                   — not the operator's (who enters no new order);
 *   ORDERS          every order ever entered (30 Nov 2026; it was Recent
 *                   Orders, the latest ten), with Search by Design Name;
 *                   grouped Customer → PI → design (7 Dec 2026), then Action.
 *                   12 Dec 2026: no S.No. column; the 5 latest completed
 *                   orders first (by Actual Delivery Date), a gap, then every
 *                   other order, latest entry first. The Dashboard search's
 *                   and the KPI lists' tables keep S.No. and their order.
 *
 * WHO SEES WHAT (30 Nov 2026; first 19 Nov 2026). The Chromia Operator
 * (chromiaHasFullOrderAccess is false) has the Dashboard too — both KPIs,
 * their lists and downloads — but never an order's Customer Name or Order
 * Initiated By: not in a search, a list, the Excel, the form or the page's
 * data (hideCustomer empties both on every row before it is drawn). Edit
 * opens the order's DELIVERY STATUS only; no Delete. Every other Chromia
 * login, the Fab & Chromia Head included, has all of it. The actions and the
 * download ask the same rule.
 */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const user = await requirePageUser();
  const full = chromiaHasFullOrderAccess(user);
  const params = await searchParams;
  // The Dashboard's search: Customer Name for the roles that see customers, Design Name for the operator.
  const customer = full ? parseOrderSearch(params.customer) : '';
  const design = full ? '' : parseOrderSearch(params.design);
  const view = parseOrderView(params.view);
  const ordersDesign = parseOrderSearch(params.ordersDesign);
  const query: OrdersQuery = { customer, design, view, ordersDesign };

  const [counts, orders, found, listed, customerNames, initiatorNames, piReferences, baseMaterials, fileNames] = await Promise.all([
    countOrders(),
    listOrders({ design: ordersDesign }),
    customer ? searchOrders(customer, { by: 'customer' }) : design ? searchOrders(design, { by: 'design' }) : Promise.resolve(null),
    view ? listOrdersInView(view) : Promise.resolve(null),
    full ? loadCustomerNames() : Promise.resolve([]),
    full ? loadInitiatorNames() : Promise.resolve([]),
    full ? loadPiReferences() : Promise.resolve([]),
    full ? loadBaseMaterialNames() : Promise.resolve([]),
    full ? loadDesignFileNames() : Promise.resolve([]),
  ]);
  // Every order (design); the KPIs count PIs.
  const total = counts.completedOrders + counts.pendingOrders;
  const units = counts.completed + counts.pending;
  const withoutPi = { completed: counts.completedWithoutPi, pending: counts.pendingWithoutPi };
  // The operator's rows carry no customer and no initiator, whatever is drawn from them.
  const visible = (rows: OrderRow[]) => (full ? rows : rows.map(hideCustomer));
  const searched = customer || design;

  return (
    <>
      <PageHeader
        title="Orders"
        description={
          full
            ? `${total} ${total === 1 ? 'order' : 'orders'} · ${unitsLabel(units, withoutPi.completed + withoutPi.pending)} · ${counts.pending} pending`
            : `${total} ${total === 1 ? 'order' : 'orders'} · ${unitsLabel(units, withoutPi.completed + withoutPi.pending)} · ${counts.pending} pending · Edit an order to update its Delivery Status`
        }
      />

      {/* ------------------------------------------------------ Dashboard --- */}
      <div className="mb-6">
        <SectionCard title="Dashboard" variant="board">
          {/* The dark band (21 Dec 2026, the owner's pick of the samples, B): the same search and four KPIs. */}
          <div className="flex flex-col gap-5">
            <form action={APP_ROUTES.orders} method="get" className="flex flex-wrap items-end gap-3" role="search">
              <KeepQuery query={{ view, ordersDesign }} />
              <label className="flex min-w-[240px] flex-1 flex-col gap-1.5 sm:max-w-md">
                <span className={boardLabel}>{full ? `Search Customer Name or ${PI_LABEL}` : `Search Design Name or ${PI_LABEL}`}</span>
                <span className="relative block">
                  <BoardIcon name="search" className="pointer-events-none absolute top-[13px] left-3 size-[18px] text-[#9fb3bb]" />
                  {full ? (
                    <input name="customer" type="search" defaultValue={customer} placeholder="Customer name or PI" maxLength={100} className={boardField} />
                  ) : (
                    <input name="design" type="search" defaultValue={design} placeholder="Design name or PI" maxLength={100} className={boardField} />
                  )}
                </span>
              </label>
              <button type="submit" className={boardButton}>
                Search
              </button>
              {searched ? (
                <Link href={ordersHref({ view, ordersDesign })} className="inline-flex h-11 items-center text-sm font-medium text-[#5ec4d6] hover:underline">
                  Clear search
                </Link>
              ) : null}
            </form>

            {/* Four KPIs (2 Dec 2026): two a row on a tablet, four from a laptop up. */}
            <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
              {(['completed', 'pending', 'printed', 'notPrinted'] as const).map((kpi) => {
                const active = view === kpi;
                const k = KPI[kpi];
                return (
                  <Link
                    key={kpi}
                    href={ordersHref({ ...query, view: active ? null : kpi })}
                    scroll={false}
                    data-kpi={kpi}
                    aria-current={active ? 'true' : undefined}
                    title={active ? `Showing the orders of ${k.title} — click again to close` : `Show the orders of ${k.title}`}
                    className={boardTileLink(active)}
                  >
                    <BoardKpiHead label={k.title} tone={k.status} icon={k.icon} />
                    <p className={`${BOARD_TEXT[k.status]} m-0 mt-3.5 text-[38px] leading-none font-extrabold tracking-tight tabular-nums`}>{boardCount(counts[kpi])}</p>
                    {k.slabs ? (
                      <p className={boardSub}>
                        {ordersOf(kpi === 'printed' ? counts.printedOrders : counts.notPrintedOrders)}
                      </p>
                    ) : null}
                    {k.units ? (
                      <p className={boardSub} title="Each PI/Reference Number once, however many designs; an order with no PI yet counts on its own">
                        {kpi === 'completed'
                          ? designsOf(counts.completed, withoutPi.completed, counts.completedOrders)
                          : designsOf(counts.pending, withoutPi.pending, counts.pendingOrders)}
                      </p>
                    ) : null}
                    <p className={boardCta}>
                      {active ? 'Shown below · click to close' : 'Click to See Orders'}
                      {active ? null : <span aria-hidden="true"> →</span>}
                    </p>
                  </Link>
                );
              })}
            </div>
          </div>
        </SectionCard>

        {found ? (
          <div className="mt-4">
            <SectionCard
              title={full ? `Orders for “${customer}”` : `Orders for “${design}”`}
              accent="active"
              padded={found.length === 0}
              actions={countPill(found.length)}
            >
              <OrdersTable
                rows={visible(found)}
                empty={full ? `No order found for a customer or PI like “${customer}”.` : `No order found for a design or PI like “${design}”.`}
                operator={!full}
                canDelete={full}
              />
            </SectionCard>
          </div>
        ) : null}

        {view && listed ? (
          <div className="mt-4">
            <SectionCard
              title={KPI[view].slabs ? `${ORDER_VIEW_LABELS[view]} — ${counts[view]} slabs` : `${ORDER_VIEW_LABELS[view]} — ${unitsLabel(counts[view], view === 'completed' ? withoutPi.completed : withoutPi.pending)}`}
              accent={view === 'pending' || view === 'notPrinted' ? 'grade' : 'active'}
              padded={listed.length === 0}
              actions={
                <span className="flex flex-wrap items-center gap-2">
                  {KPI[view].units ? unitPill(listed) : countPill(listed.length)}
                  {listed.length > 0 ? (
                    <a
                      href={`${API_ROUTES.ordersExport}?view=${view}`}
                      data-orders-download={view}
                      className="bg-brand-600 hover:bg-brand-700 inline-flex h-9 items-center justify-center rounded-lg px-4 text-xs font-semibold text-white"
                    >
                      Download Excel
                    </a>
                  ) : null}
                </span>
              }
            >
              <OrdersTable
                rows={visible(listed)}
                empty={KPI[view].empty}
                operator={!full}
                canDelete={full}
                showTotal
              />
            </SectionCard>
          </div>
        ) : null}
      </div>

      {/* ---------------------------------------------------- Order Entry --- */}
      {full ? (
        <div className="mb-6">
          <SectionCard title="Order Entry" accent="active">
            <OrderForm customerNames={customerNames} initiatorNames={initiatorNames} piReferences={piReferences} baseMaterials={baseMaterials} fileNames={fileNames} />
          </SectionCard>
        </div>
      ) : null}

      {/* --------------------------------------------------------- ORDERS --- */}
      <div id="orders" className="scroll-mt-6">
        <SectionCard
          title="ORDERS"
          accent="brand"
          padded={false}
          actions={
            <span className="flex flex-wrap items-center gap-3">
              <span className="text-muted text-xs font-medium">
                {ordersDesign ? `${orders.length} of ${total} ${total === 1 ? 'order' : 'orders'}` : `All ${total} ${total === 1 ? 'order' : 'orders'}`}
              </span>
              {/* Arrange Orders (7 Dec 2026, change 3): the existing orders put in their Customer → PI → S.No. places, many at once. */}
              {full && total > 0 ? (
                <Link
                  href={APP_ROUTES.ordersArrange}
                  data-orders-arrange=""
                  title={withoutPi.completed + withoutPi.pending ? `${withoutPi.completed + withoutPi.pending} ${withoutPi.completed + withoutPi.pending === 1 ? 'order has' : 'orders have'} no ${PI_LABEL} yet` : 'Correct customers, PIs and S.No.s of many orders at once'}
                  className="bg-brand-600 hover:bg-brand-700 inline-flex h-9 items-center justify-center rounded-lg px-4 text-xs font-semibold text-white"
                >
                  Arrange Orders (PI-wise)
                </Link>
              ) : null}
            </span>
          }
        >
          {/* Search by Design Name (30 Nov 2026), every role's: a GET form that keeps the Dashboard's searches and list. */}
          <form
            method="get"
            action={`${APP_ROUTES.orders}#orders`}
            role="search"
            className="border-line flex flex-wrap items-end gap-3 border-b py-4 pr-6 pl-7"
            data-orders-search=""
          >
            <KeepQuery query={{ customer, design, view }} />
            <label className="flex w-full min-w-0 flex-col gap-1.5 sm:w-80">
              <span className="text-sm font-medium">Search by Design Name</span>
              <input name="ordersDesign" type="search" defaultValue={ordersDesign} placeholder="Full or part of a design name" maxLength={100} className={field} />
            </label>
            <button type="submit" className={searchButton}>
              Search
            </button>
            {ordersDesign ? (
              <Link href={ordersHref({ customer, design, view }, '#orders')} className={clearButton}>
                Clear Search
              </Link>
            ) : null}
          </form>
          {orders.length === 0 ? (
            <div className="py-6 pr-6 pl-7">
              <EmptyState>{ordersDesign ? `No order found for a design named like “${ordersDesign}”.` : 'No order has been recorded yet.'}</EmptyState>
            </div>
          ) : (
            // ORDERS (the owner, 12 Dec 2026): no S.No.; the 5 latest completed orders lead, then the rest — searched or not.
            <OrdersTable rows={visible(orders)} empty="" operator={!full} canDelete={full} serials={false} latestCompleted={LATEST_COMPLETED_COUNT} />
          )}
        </SectionCard>
      </div>
    </>
  );
}
