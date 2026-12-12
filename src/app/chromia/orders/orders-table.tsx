import Link from 'next/link';

import { EmptyState } from '@/components/chromia/ui';
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import {
  groupOrders,
  latestCompletedFirst,
  NO_CUSTOMER_LABEL,
  NO_PI_LABEL,
  ORDER_INITIATED_BY_LABEL,
  ORDER_STATUS_LABELS,
  outlineLetter,
  outlineRoman,
  printingChoiceOf,
  printingShownOf,
  printingStatusLabel,
  quantityTotal,
  type CustomerGroup,
  type OrderStatus,
} from '@/lib/chromia/orders';
import { PLANT_TIME_ZONE } from '@/lib/chromia/plant-time';
import { formatThickness } from '@/lib/chromia/trimming';
import type { OrderRow } from '@/lib/chromia/server/repositories/order-repository';

import { DeleteOrderButton } from './delete-order-button';
import { bandCell, CUSTOMER_ROW, designRow, GAP_CELL, groupCell, LATEST_BAND, OTHERS_BAND, PI_ROW, td, tdMuted, tdNum, tdSno, tf, th } from './table-style';

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: PLANT_TIME_ZONE });


/** Rows in a fragment, keyed — a group's heading row and the rows under it. */
function CustomerRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

/** Pending in red, Order Completed in green — always with its words. `pi`: a PI's own status (7 Dec 2026). */
export function OrderStatusBadge({ status, pi = false }: { status: OrderStatus; pi?: boolean }) {
  const done = status === 'COMPLETED';
  return (
    <span
      data-order-status={status}
      {...(pi ? { 'data-pi-status': status, title: done ? 'Every design of this PI is delivered' : 'At least one design of this PI is not delivered yet' } : {})}
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
        done
          ? 'text-status-done bg-[color-mix(in_srgb,var(--color-status-done)_13%,transparent)]'
          : 'text-status-waste bg-[color-mix(in_srgb,var(--color-status-waste)_12%,transparent)]'
      }`}
    >
      <span className={`inline-block size-1.5 rounded-full ${done ? 'bg-status-done' : 'bg-status-waste'}`} />
      {pi ? `PI ${done ? 'Completed' : 'Pending'}` : ORDER_STATUS_LABELS[status]}
    </span>
  );
}

/**
 * Printing Status (21 Nov 2026; colours 2 Dec 2026, change 4): the whole text
 * green for "Printing Completed", the whole text red for "Printing NOT
 * Completed" — which is also every order not set to Yes (no more "—").
 */
export function PrintingStatus({ printingCompleted }: { printingCompleted: boolean | null }) {
  return printingCompleted === true ? (
    <span className="text-status-done font-semibold" data-printing-color="green">{printingStatusLabel(true)}</span>
  ) : (
    <span className="text-status-waste font-semibold" data-printing-color="red">{printingStatusLabel(false)}</span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The brand bar down a customer's row — on its S.No., or on its name where there is no S.No. column. */
const ACCENT = 'shadow-[inset_4px_0_0_var(--color-brand-600)]';

/**
 * An Orders table — ORDERS (every order), a Dashboard search's results, the
 * four KPI lists.
 *
 * GROUPED (the owner, 7 Dec 2026, change 2) — groupOrders: each customer once;
 * under it each of its PI/Reference Numbers once, (i), (ii) …, with the PI's
 * own status (Order Completed only when every design of it is delivered);
 * under each PI its orders, one per design, (a), (b) … in the PI's own order.
 * The customer and the PI head their rows instead of being on every row. A
 * customer's orders entered without a PI come last, as one group.
 *
 * S.No. NUMBERS THE CUSTOMERS (the owner's later note, 7 Dec 2026): 1, 2, 3 …
 * once, on the customer's own row — never on a PI's row or a design's. The
 * order's number within its PI (piSerial) is still kept, and shown on the
 * order's own page and in the form; here it only orders the designs.
 * `serials={false}` (ORDERS, 12 Dec 2026): no S.No. column at all — the
 * Dashboard search's and the KPI lists' tables keep theirs.
 *
 * THE LATEST COMPLETED FIRST (ORDERS, the owner, 12 Dec 2026):
 * `latestCompleted` = 5 — the five orders most recently delivered lead the
 * table, the latest delivery first (latestCompletedFirst), grouped the same
 * way under a green band; then a gap of about two inches; then every other
 * order, latest entry first, under its own band. No order twice, none left
 * out. Without it (every other table) the rows are one part, as before.
 *
 * TWO SHAPES (19 Nov 2026):
 *   full      the roles that see customers: the customer level (S.No. on its
 *             row); Order Initiated By, Design Name (which opens the order),
 *             … Status, then Action — Edit and, where `canDelete`, Delete;
 *   operator  the Chromia Operator: no customer level, no Order Initiated By —
 *             the PIs alone, S.No. on each PI's row; Design Name, highlighted,
 *             which opens the order, then the rest; Action holds Edit only.
 * `showTotal` adds the Total of Quantity of Slabs under exactly these rows.
 */
export function OrdersTable({
  rows,
  empty,
  operator = false,
  canDelete = false,
  showTotal = false,
  serials = true,
  latestCompleted = 0,
}: {
  rows: OrderRow[];
  empty: string;
  operator?: boolean;
  canDelete?: boolean;
  showTotal?: boolean;
  serials?: boolean;
  latestCompleted?: number;
}) {
  if (rows.length === 0) return <EmptyState>{empty}</EmptyState>;
  const dash = <span className="text-muted">—</span>;
  const open = (id: string) => `${APP_ROUTES.orders}/${id}`;
  // ORDERS: the latest completed orders, then the rest; every other table, one part.
  const { latest, rest } = latestCompleted > 0 ? latestCompletedFirst(rows, latestCompleted) : { latest: [], rest: rows };
  const lead = groupOrders(latest, { byCustomer: !operator, inOrder: true });
  const groups = groupOrders(rest, { byCustomer: !operator });
  // Every column, for the group rows that span the table.
  const span = (operator ? 13 : 14) + (serials ? 1 : 0);
  // S.No. numbers the customers down the whole table; the operator has no customer level: the PIs instead, 1, 2 ….
  let customerCount = 0;
  let piCount = 0;
  const part = (customers: CustomerGroup<OrderRow>[]) =>
    customers.map((customer) => {
      if (!operator) customerCount += 1;
      const sno = customerCount;
      return (
        <CustomerRows key={customer.key || 'all'}>
          {operator ? null : (
            <tr data-order-customer={customer.key} className={CUSTOMER_ROW}>
              {/* S.No.: the customer's number, once, on its own row — not on every design. */}
              {serials ? (
                <td data-order-sno={sno} className={`${tdSno} text-[15px] font-bold ${ACCENT}`}>
                  {sno}
                </td>
              ) : null}
              <td colSpan={serials ? span - 1 : span} className={`${groupCell} px-3.5 ${serials ? '' : ACCENT}`}>
                <div className="sticky left-4 inline-flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-[15px] font-bold">
                    {customer.customerName || <span className="text-muted italic">{NO_CUSTOMER_LABEL}</span>}
                  </span>
                  <span className="text-muted text-xs font-medium">
                    {customer.pis.some((pi) => pi.piId) ? plural(customer.pis.filter((pi) => pi.piId).length, 'PI', 'PIs') : 'No PI yet'} ·{' '}
                    {plural(customer.pis.reduce((n, pi) => n + pi.rows.length, 0), 'order', 'orders')}
                  </span>
                </div>
              </td>
            </tr>
          )}
          {customer.pis.map((pi, p) => {
            piCount += 1;
            const status = pi.piId ? pi.rows[0]!.unitStatus : null;
            return (
              <CustomerRows key={pi.key}>
                <tr data-order-pi={pi.piId ?? 'none'} className={PI_ROW}>
                  {/* S.No.: under a customer, none; the operator's PI carries the number itself. */}
                  {serials ? (
                    <td {...(operator ? { 'data-order-sno': piCount } : {})} className={`${tdSno} text-brand-800 font-bold`}>
                      {operator ? piCount : null}
                    </td>
                  ) : null}
                  <td colSpan={serials ? span - 1 : span} className={`${groupCell} ${operator ? 'px-3.5' : 'pr-3.5 pl-8'}`}>
                    <div className={`sticky inline-flex flex-wrap items-center gap-x-3 gap-y-1 ${operator ? 'left-4' : 'left-8'}`}>
                      <span className="text-brand-800 text-sm font-semibold">
                        {operator ? null : <>{outlineRoman(p + 1)} </>}
                        {pi.piNumber ?? <span className="text-muted font-medium italic">{NO_PI_LABEL}</span>}
                      </span>
                      <span className="text-muted text-xs font-medium">
                        {plural(pi.rows.length, 'design', 'designs')}
                        {pi.piId ? '' : ' · each counted on its own'}
                      </span>
                      {status ? <OrderStatusBadge status={status} pi /> : null}
                    </div>
                  </td>
                </tr>
                {pi.rows.map((row, i) => (
                  <tr key={row.id} className={designRow(i)}>
                    {/* No S.No. on a design: it numbers the customers (the operator's: the PIs). */}
                    {serials ? <td className={tdSno} /> : null}
                    {operator ? null : <td className={tdMuted}>{row.requestedBy ?? dash}</td>}
                    <td className={td}>
                      <span className="text-muted mr-1.5 text-xs font-medium tabular-nums">{outlineLetter(i + 1)}</span>
                      {operator ? (
                        <Link
                          href={open(row.id)}
                          data-design-link=""
                          title="Open this order to update it"
                          className="bg-brand-50 text-brand-800 hover:bg-brand-100 border-brand-200 inline-flex rounded-md border px-2 py-1 font-semibold whitespace-nowrap underline-offset-4 hover:underline"
                        >
                          {row.designName ?? 'Open order'}
                        </Link>
                      ) : (
                        <Link href={open(row.id)} className="text-brand-700 font-medium whitespace-nowrap hover:underline" title="Open this order to update it">
                          {row.designName ?? 'Open order'}
                        </Link>
                      )}
                    </td>
                    <td className={td}>{row.baseMaterialName ?? dash}</td>
                    <td className={tdMuted}>{row.printingFileName ?? dash}</td>
                    <td className={tdNum}>{row.quantity ?? dash}</td>
                    <td className={tdNum}>{row.thicknessMm === null ? dash : formatThickness(row.thicknessMm)}</td>
                    <td className={td}>{row.finishingType ?? dash}</td>
                    <td className={`${td} whitespace-nowrap`}>{row.requestedDeliveryDate ? dateFmt.format(row.requestedDeliveryDate) : dash}</td>
                    <td className={`${td} whitespace-nowrap`} data-printing-status={printingChoiceOf(row.printingCompleted)}>
                      <PrintingStatus printingCompleted={printingShownOf(row)} />
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{row.actualDeliveryDate ? dateFmt.format(row.actualDeliveryDate) : '--'}</td>
                    <td className={tdMuted}>{row.personInCharge ?? dash}</td>
                    <td className={`${tdMuted} max-w-[340px] min-w-[240px] whitespace-pre-line`}>{row.remarks ?? dash}</td>
                    <td className={td}>
                      <OrderStatusBadge status={row.status} />
                    </td>
                    <td className={`${td} text-right`}>
                      <div className="flex justify-end gap-2">
                        <Link
                          href={open(row.id)}
                          aria-label={`Edit the order ${operator ? row.designName ?? '' : row.customerName || row.designName || ''}`.trim()}
                          className="border-line surface hover:border-line-strong inline-flex h-9 items-center justify-center rounded-lg border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-muted)]"
                        >
                          Edit
                        </Link>
                        {canDelete ? <DeleteOrderButton id={row.id} name={row.customerName || row.designName || 'without a customer'} /> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </CustomerRows>
            );
          })}
        </CustomerRows>
      );
    });
  return (
    <div className="overflow-x-auto overscroll-x-contain">
      <table className="w-full border-separate border-spacing-0 text-left text-sm" data-orders-table="">
        <thead>
          <tr>
            {serials ? <th className={`${th} w-16 text-center`}>S.No.</th> : null}
            {operator ? null : <th className={th}>{ORDER_INITIATED_BY_LABEL}</th>}
            <th className={th}>Design Name</th>
            <th className={th}>Base Material Name</th>
            <th className={th}>Printing File Name</th>
            <th className={`${th} text-right`}>Quantity of Slabs</th>
            <th className={`${th} text-right`}>Thickness of Slabs</th>
            <th className={th}>Finishing Type</th>
            <th className={th}>Requested Delivery Date</th>
            <th className={th}>Printing Status</th>
            <th className={th}>Actual Delivery Date</th>
            <th className={th}>Person In-Charge Name</th>
            <th className={th}>Remarks</th>
            <th className={th}>Status</th>
            <th className={`${th} text-right`}>Action</th>
          </tr>
        </thead>
        {/* The last row's bottom rule would double the card's own border (or the Total's rule). */}
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {latest.length > 0 ? (
            <>
              {/* The latest completed orders (12 Dec 2026), the latest delivery first. */}
              <tr data-orders-part="latest-completed" className={LATEST_BAND}>
                <td colSpan={span} className={bandCell}>
                  <div className="sticky left-4 inline-flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-status-done text-[13px] font-bold tracking-[0.06em] uppercase">
                      Latest {plural(latest.length, 'Completed Order', 'Completed Orders')}
                    </span>
                    <span className="text-muted text-xs font-medium">by Actual Delivery Date, the latest first</span>
                  </div>
                </td>
              </tr>
              {part(lead)}
              {rest.length > 0 ? (
                <>
                  {/* About two inches between the two parts. */}
                  <tr data-orders-gap="" aria-hidden="true">
                    <td colSpan={span} className={GAP_CELL} />
                  </tr>
                  <tr data-orders-part="others" className={OTHERS_BAND}>
                    <td colSpan={span} className={bandCell}>
                      <div className="sticky left-4 inline-flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-brand-800 text-[13px] font-bold tracking-[0.06em] uppercase">
                          {plural(rest.length, 'Other Order', 'Other Orders')}
                        </span>
                        <span className="text-muted text-xs font-medium">the latest entry first</span>
                      </div>
                    </td>
                  </tr>
                </>
              ) : null}
            </>
          ) : null}
          {part(groups)}
        </tbody>
        {showTotal ? (
          <tfoot>
            <tr data-orders-total="">
              <td className={tf}>Total</td>
              {/* Up to Quantity of Slabs: S.No. (where shown) or Total, Order Initiated By (not for the operator), Design, Material, File. */}
              {Array.from({ length: (operator ? 3 : 4) - (serials ? 0 : 1) }, (_, k) => (
                <td key={k} className={tf} />
              ))}
              <td className={`${tf} text-right tabular-nums`}>{quantityTotal(rows)}</td>
              <td className={tf} colSpan={9} />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
