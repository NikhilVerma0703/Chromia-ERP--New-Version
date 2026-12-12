import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { navigation } from '@/lib/chromia/config/navigation';
import {
  countOrderUnits,
  deliveryStatusOf,
  descendingSerials,
  finishingChoiceOf,
  groupOrders,
  hideCustomer,
  LATEST_COMPLETED_COUNT,
  latestCompletedFirst,
  ORDER_DELIVERY_FIELDS,
  ORDER_FORM_FIELDS,
  ORDER_EXPORT_COLUMNS,
  orderExportColumns,
  parseOrderSearch,
  ORDER_INITIATED_BY_LABEL,
  ORDER_OTHERS,
  orderExportMatrix,
  orderStatusOf,
  orderUnitKey,
  outlineLetter,
  outlineRoman,
  parseCustomerSearch,
  parseOrderForm,
  parseOrderView,
  PI_LABEL,
  printingChoiceOf,
  printingStatusLabel,
  quantityTotal,
  referenceKey,
  serialBlocks,
  serialPreview,
  thicknessChoiceOf,
  unitsLabel,
  unitStatusOf,
} from '@/lib/chromia/orders';
import { toPlantDateInput } from '@/lib/chromia/plant-time';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');

/** Every source file under a folder. */
function sources(dir: string): string[] {
  const abs = new URL(dir, root);
  return readdirSync(abs).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, '/');
    return statSync(new URL(path, root)).isDirectory() ? sources(`${path}/`) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('Orders — status, S.No. and the dropdowns (17 Nov 2026)', () => {
  it('is Pending without an Actual Delivery Date, Order Completed with one', () => {
    expect(orderStatusOf(null)).toBe('PENDING');
    expect(orderStatusOf(undefined)).toBe('PENDING');
    expect(orderStatusOf(new Date('2026-11-17T00:00:00Z'))).toBe('COMPLETED');
  });

  it('numbers a table counting down: 10, 9, … 1', () => {
    expect(descendingSerials(10)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(descendingSerials(3)).toEqual([3, 2, 1]);
    expect(descendingSerials(0)).toEqual([]);
  });

  it('reads a stored thickness and finishing back into the dropdowns', () => {
    expect(thicknessChoiceOf(30)).toBe('30');
    expect(thicknessChoiceOf(12)).toBe('12');
    expect(thicknessChoiceOf(18)).toBe(ORDER_OTHERS);
    expect(thicknessChoiceOf(null)).toBe('');
    expect(finishingChoiceOf('Leather')).toBe('Leather');
    expect(finishingChoiceOf('Brushed')).toBe(ORDER_OTHERS);
    expect(finishingChoiceOf(null)).toBe('');
  });

  it('trims the customer search, and takes the first of repeated ones', () => {
    expect(parseCustomerSearch('  Acme  ')).toBe('Acme');
    expect(parseCustomerSearch(['Bharat', 'x'])).toBe('Bharat');
    expect(parseCustomerSearch(undefined)).toBe('');
  });
});

describe('Orders — the form saves what is entered, and only the customer is required', () => {
  it('saves with every other field empty, as Pending', () => {
    const r = parseOrderForm({ customerName: 'Acme Tiles' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.values).toEqual({
      // The PI / Reference Number (7 Dec 2026, change 2): optional — empty is no PI.
      piNumber: null,
      customerName: 'Acme Tiles',
      requestedBy: null,
      designName: null,
      baseMaterialName: null,
      printingFileName: null,
      quantity: null,
      thicknessMm: null,
      finishingType: null,
      requestedDeliveryDate: null,
      // No by default (2 Dec 2026, change 4): not chosen is saved as No.
      printingCompleted: false,
      actualDeliveryDate: null,
      personInCharge: null,
      remarks: null,
    });
    expect(orderStatusOf(r.values.actualDeliveryDate)).toBe('PENDING');
  });

  it('refuses an order with no customer name', () => {
    const r = parseOrderForm({ customerName: '  ', designName: 'Astral' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.fieldErrors.customerName?.[0]).toMatch(/customer name/i);
  });

  it('stores a listed thickness in mm, and Others in either unit', () => {
    const listed = parseOrderForm({ customerName: 'A', thickness: '12' });
    expect(listed.ok && listed.values.thicknessMm).toBe(12);
    const cm = parseOrderForm({ customerName: 'A', thickness: ORDER_OTHERS, thicknessOther: '1.8', thicknessUnit: 'cm' });
    expect(cm.ok && cm.values.thicknessMm).toBe(18);
    const mm = parseOrderForm({ customerName: 'A', thickness: ORDER_OTHERS, thicknessOther: '25', thicknessUnit: 'mm' });
    expect(mm.ok && mm.values.thicknessMm).toBe(25);
    const blank = parseOrderForm({ customerName: 'A', thickness: ORDER_OTHERS, thicknessOther: '' });
    expect(blank.ok).toBe(false);
  });

  it('stores Finishing Type as chosen, or as typed under Others', () => {
    const listed = parseOrderForm({ customerName: 'A', finishing: 'Honed' });
    expect(listed.ok && listed.values.finishingType).toBe('Honed');
    const typed = parseOrderForm({ customerName: 'A', finishing: ORDER_OTHERS, finishingOther: 'Brushed' });
    expect(typed.ok && typed.values.finishingType).toBe('Brushed');
    expect(parseOrderForm({ customerName: 'A', finishing: ORDER_OTHERS }).ok).toBe(false);
    expect(parseOrderForm({ customerName: 'A', finishing: 'Glossy' }).ok).toBe(false);
  });

  it('an Actual Delivery Date completes the order, on the plant day typed', () => {
    const r = parseOrderForm({ customerName: 'A', requestedDeliveryDate: '2026-11-20', actualDeliveryDate: '2026-11-18', quantity: '12' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(toPlantDateInput(r.values.actualDeliveryDate as Date)).toBe('2026-11-18');
    expect(toPlantDateInput(r.values.requestedDeliveryDate as Date)).toBe('2026-11-20');
    expect(r.values.quantity).toBe(12);
    expect(orderStatusOf(r.values.actualDeliveryDate)).toBe('COMPLETED');
  });

  it('refuses a quantity that is not a whole number of slabs, and a date that is not one', () => {
    expect(parseOrderForm({ customerName: 'A', quantity: '2.5' }).ok).toBe(false);
    expect(parseOrderForm({ customerName: 'A', quantity: '0' }).ok).toBe(false);
    expect(parseOrderForm({ customerName: 'A', actualDeliveryDate: '2026-02-31' }).ok).toBe(false);
  });
});

describe('Orders — the page', () => {
  const page = read('src/app/chromia/orders/page.tsx');
  const table = read('src/app/chromia/orders/orders-table.tsx');
  const form = read('src/app/chromia/orders/order-form.tsx');

  it('is Dashboard, then Order Entry, then ORDERS (renamed from Recent Orders, 30 Nov 2026)', () => {
    const titles = [...page.matchAll(/<SectionCard\s+title="([^"]+)"/g)].map((m) => m[1]);
    expect(titles).toEqual(['Dashboard', 'Order Entry', 'ORDERS']);
    expect(page).not.toMatch(/Recent Orders/);
    expect(page).toMatch(/Search Customer Name/);
    expect(page).toMatch(/Search Design Name/);
    expect(page).toMatch(/Search by Design Name/);
    expect(page).toMatch(/Total Completed Orders/);
    expect(page).toMatch(/Total Pending Orders/);
    // Both KPI cards open their orders (19 Nov 2026).
    // Four KPIs since 2 Dec 2026: the two order counts, then the two Printing Status slab counts.
    expect(page).toMatch(/\(\['completed', 'pending', 'printed', 'notPrinted'\] as const\)\.map\(\(kpi\) => \{/);
    expect(page).toMatch(/'Click to See Orders'/);
    // A slab KPI's list adds its slab total to the title (2 Dec 2026).
    // …and an order KPI's list its PIs (7 Dec 2026, change 2).
    expect(page).toMatch(/title=\{KPI\[view\]\.slabs \? `\$\{ORDER_VIEW_LABELS\[view\]\} — \$\{counts\[view\]\} slabs` : `\$\{ORDER_VIEW_LABELS\[view\]\} — \$\{unitsLabel\(counts\[view\], /);
  });

  it('ORDERS has the columns asked for, in order, then Action after Status (19 Nov 2026)', () => {
    const head = table.slice(table.indexOf('<thead'), table.indexOf('</thead>'));
    const heads = [...head.matchAll(/<th className=\{[^>]+\}>([^<]+)<\/th>/g)].map((m) => m[1]);
    // Customer Name heads its rows instead of a column since 7 Dec 2026 (change 2). S.No. — the
    // customer's number — in every table but ORDERS (12 Dec 2026: `serials={false}`, below).
    expect(head).toMatch(/\{serials \? <th className=\{`\$\{th\} w-16 text-center`\}>S\.No\.<\/th> : null\}/);
    expect(heads).toEqual([
      'S.No.',
      '{ORDER_INITIATED_BY_LABEL}',
      'Design Name',
      'Base Material Name',
      'Printing File Name',
      'Quantity of Slabs',
      'Thickness of Slabs',
      'Finishing Type',
      'Requested Delivery Date',
      'Printing Status',
      'Actual Delivery Date',
      'Person In-Charge Name',
      'Remarks',
      'Status',
      'Action',
    ]);
    expect(table).toMatch(/row\.actualDeliveryDate \? dateFmt\.format\(row\.actualDeliveryDate\) : '--'/);
  });

  it('the form: nine Order Details, the DELIVERY STATUS heading, then its fields — Printing Completed? first (30 Nov 2026)', () => {
    const labels = [...form.matchAll(/<Field\s+(?:clearable\s+)?label=(?:"([^"]+)"|\{([A-Z_]+)\})/g)].map((m) => m[1] ?? m[2]);
    expect(labels).toEqual([
      // The owner (7 Dec 2026, change 2): Customer Name alone at the top in the middle; the next line
      // PI/Reference Number, its S.No., Order Initiated By.
      'Customer Name *',
      'PI_LABEL',
      'S.No.',
      'ORDER_INITIATED_BY_LABEL',
      'Design Name',
      'Base Material Name',
      'Printing File Name',
      'Quantity of Slabs',
      'Thickness of Slabs',
      'Finishing Type',
      'Requested Delivery Date',
      'Printing Completed?',
      'Actual Delivery Date',
      'Person In-Charge Name',
      'Remarks',
      'Reference Photo',
    ]);
    expect(form.indexOf('>DELIVERY STATUS<')).toBeGreaterThan(form.indexOf('label="Requested Delivery Date"'));
    expect(form.indexOf('label="Printing Completed?"')).toBeGreaterThan(form.indexOf('>DELIVERY STATUS<'));
    expect(form.indexOf('label="Printing Completed?"')).toBeLessThan(form.indexOf('label="Actual Delivery Date"'));
  });

  it('is last in both navigations, in its own Orders section', () => {
    expect(navigation[navigation.length - 1]).toMatchObject({ title: 'Orders', href: '/chromia/orders' });
    expect(read('src/lib/navModel.ts')).toMatch(/section\("Orders", CHROMIA_ITEMS\.filter\(\(t\) => t\.href === "\/chromia\/orders"\)\)/);
  });
});

describe('Orders — kept apart from every slab workflow', () => {
  const orderFiles = [
    ...sources('src/app/chromia/orders/'),
    'src/lib/chromia/orders.ts',
    'src/lib/chromia/server/actions/orders.ts',
    'src/lib/chromia/server/repositories/order-repository.ts',
    // Arrange Orders (7 Dec 2026, change 3): the existing orders put in their PI places.
    'src/lib/chromia/order-arrange.ts',
    'src/lib/chromia/server/actions/order-arrange.ts',
    // The KPI lists' Excel (19 Nov 2026) reads orders and nothing else.
    'src/app/api/chromia/orders-export/route.ts',
  ];

  it('the Orders code touches only chromia_order and its photos', () => {
    for (const file of orderFiles) {
      const src = read(file);
      const models = [...src.matchAll(/(?:prisma|tx)\.(\w+)\./g)].map((m) => m[1]);
      // chromiaOrderPi (7 Dec 2026, change 2): the PIs the orders are grouped under — Orders' own table.
      expect(models.filter((m) => !['chromiaOrder', 'chromiaOrderPi', 'entryPhoto', 'chromiaAuditLog', '$transaction'].includes(m as string)), file).toEqual([]);
    }
  });

  it('no other Chromia page, count or report reads an order', () => {
    // The consistency audit (a check script, run by npm run audit:chromia and
    // the workflow — never a page) holds the Orders KPIs to their rows too (2 Dec 2026).
    const others = [...sources('src/app/'), ...sources('src/lib/'), ...sources('src/components/')].filter(
      (f) => !orderFiles.includes(f) && !f.includes('api/chromia/order-photo') && !f.endsWith('server/audit/consistency.ts'),
    );
    for (const file of others) expect(read(file), file).not.toMatch(/chromiaOrder|order-repository|ORDER_PHOTO_MODEL/);
  });
});

describe('Orders — who sees and does what (19 Nov 2026)', () => {
  const page = read('src/app/chromia/orders/page.tsx');
  const one = read('src/app/chromia/orders/[id]/page.tsx');
  const table = read('src/app/chromia/orders/orders-table.tsx');
  const style = read('src/app/chromia/orders/table-style.ts');
  const form = read('src/app/chromia/orders/order-form.tsx');
  const actions = read('src/lib/chromia/server/actions/orders.ts');
  const route = read('src/app/api/chromia/orders-export/route.ts');

  it('"Requested By" is "Order Initiated By" for every role', () => {
    expect(ORDER_INITIATED_BY_LABEL).toBe('Order Initiated By');
    expect([page, table, form].join('')).not.toMatch(/>Requested By</);
  });

  it('the operator\'s form saves without a customer name; every other role\'s still needs one', () => {
    const blank = { customerName: '', designName: 'Tajvein', quantity: '4' };
    expect(parseOrderForm(blank).ok).toBe(false);
    const operator = parseOrderForm(blank, { withCustomer: false });
    expect(operator.ok).toBe(true);
    if (operator.ok) expect(operator.values.designName).toBe('Tajvein');
  });

  it('the server, not the form, keeps the operator to the Delivery Status of an existing order (30 Nov 2026)', () => {
    expect(actions).toMatch(/const full = chromiaHasFullOrderAccess\(await currentUser\(\)\);/);
    // No new order from the operator, whatever the request.
    expect(actions).toMatch(/if \(!full && !id\) return \{ error: 'The Chromia Operator login cannot enter a new order\./);
    // Only the Delivery Status is read from the operator's request, and only it is written.
    expect(actions).toMatch(/const readable = full \? ORDER_FORM_FIELDS : ORDER_DELIVERY_FIELDS;/);
    // The PI and its S.No. (7 Dec 2026) are written only for full access — the operator's save never moves an order.
    expect(actions).toMatch(/const written = full \? \{ \.\.\.columns, \.\.\.placed \} : deliveryStatusOf\(values\);/);
    expect(actions).toMatch(/if \(full && piNumber\) \{/);
    expect(actions).toMatch(/tx\.chromiaOrder\.update\(\{ where: \{ id: orderId \}, data: \{ \.\.\.written, \.\.\.photoIds, \.\.\.photoRemoved, updatedById: user\.id \} \}\)/);
  });

  it('Delete is refused to the operator on the server; the operator\'s Excel has no customer columns (30 Nov 2026)', () => {
    const del = actions.slice(actions.indexOf('export async function deleteOrderAction'));
    expect(del).toMatch(/const user = await requireActingUser\(\);\n\s+if \(!chromiaHasFullOrderAccess\(await currentUser\(\)\)\) \{\n\s+throw new AppError\(ErrorCode\.FORBIDDEN,/);
    expect(del).toMatch(/tx\.entryPhoto\.deleteMany\(\{ where: \{ model: ORDER_PHOTO_MODEL, recordId: id \} \}\)/);
    expect(del).toMatch(/action: AuditAction\.DELETE/);
    expect(route).toMatch(/const withCustomer = chromiaHasFullOrderAccess\(await currentUser\(\)\);/);
    expect(route).toMatch(/orderExportColumns\(\{ withCustomer \}\)/);
    expect(route).toMatch(/\{ withCustomer \},\n\s+\);/);
    expect(route).not.toMatch(/status: 403/);
  });

  it('the operator has the Dashboard (Search Design Name), no Order Entry, no customers and no Delete on the page (30 Nov 2026)', () => {
    expect(page).toMatch(/const full = chromiaHasFullOrderAccess\(user\);/);
    expect(page).toMatch(/const customer = full \? parseOrderSearch\(params\.customer\) : '';/);
    expect(page).toMatch(/const design = full \? '' : parseOrderSearch\(params\.design\);/);
    expect(page).toMatch(/const view = parseOrderView\(params\.view\);/);
    expect(page).toMatch(/full \? loadCustomerNames\(\) : Promise\.resolve\(\[\]\)/);
    // The Dashboard for every role; Order Entry for the roles that enter orders.
    expect(page).toMatch(/\{\/\* -+ Dashboard --- \*\/\}\n\s+<div className="mb-6">\n\s+<SectionCard title="Dashboard"/);
    expect(page).toMatch(/\{full \? \(\n\s+<div className="mb-6">\n\s+<SectionCard title="Order Entry"/);
    // Every table: the operator's rows emptied of the two fields, its shape, Delete only for full access.
    expect(page).toMatch(/const visible = \(rows: OrderRow\[\]\) => \(full \? rows : rows\.map\(hideCustomer\)\);/);
    const tables = [...page.matchAll(/<OrdersTable\s+rows=\{([^}]+)\}[\s\S]*?\/>/g)];
    expect(tables).toHaveLength(3);
    for (const [table, rows] of tables) {
      expect(rows).toMatch(/^visible\(/);
      expect(table).toMatch(/operator=\{!full\}/);
      expect(table).toMatch(/canDelete=\{full\}/);
    }
    expect(form).toMatch(/\{limited \? null : \(\n\s+<div className="grid[^"]*">\n\s+\{\/\* The owner \(7 Dec 2026, change 2\): Customer Name alone at the top[^\n]*\n[^\n]*\*\/\}\n\s+<Field clearable label="Customer Name \*" htmlFor="customerName" error=\{errors\?\.customerName\?\.\[0\]\} className=\{topMiddle\}>/);
    // On a laptop it is the middle of the first line; the PI starts the next.
    expect(form).toMatch(/const topMiddle = '[^']*lg:col-start-2[^']*';/);
    expect(form).toMatch(/<Field clearable label=\{PI_LABEL\} htmlFor="piNumber" error=\{errors\?\.piNumber\?\.\[0\]\} className="lg:col-start-1">/);
    expect(form.indexOf('<Field clearable label="Customer Name *"')).toBeLessThan(form.indexOf('>DELIVERY STATUS<'));
    expect(one).toMatch(/full \? loadCustomerNames\(\) : Promise\.resolve\(\[\]\)/);
    expect(one).toMatch(/limited=\{!full\}/);
  });

  it('ORDERS lists every order (no latest-ten limit) and searches by Design Name', () => {
    const repo = read('src/lib/chromia/server/repositories/order-repository.ts');
    const list = repo.slice(repo.indexOf('export async function listOrders('), repo.indexOf('export async function searchOrders('));
    expect(list.length).toBeGreaterThan(0);
    expect(list).not.toMatch(/take:/);
    expect(list).toMatch(/designName: \{ contains: design, mode: 'insensitive' \}/);
    expect(page).toMatch(/listOrders\(\{ design: ordersDesign \}\)/);
    expect(page).toMatch(/name="ordersDesign"/);
  });

  it('the operator\'s table: S.No., then Design Name, highlighted, which opens the order; no customer columns', () => {
    // The customer is a group row (7 Dec 2026), never the operator's: its table is the PIs alone.
    expect(table).toMatch(/\{operator \? null : \(\n\s+<tr data-order-customer=\{customer\.key\}/);
    expect(table).toMatch(/const groups = groupOrders\(rest, \{ byCustomer: !operator \}\);/);
    expect(table).toMatch(/\{operator \? null : <th className=\{th\}>\{ORDER_INITIATED_BY_LABEL\}<\/th>\}/);
    expect(table).toMatch(/\{operator \? \(\n\s+<Link\n\s+href=\{open\(row\.id\)\}\n\s+data-design-link=""/);
    expect(table).toMatch(/\{canDelete \? <DeleteOrderButton /);
  });

  it('S.No. numbers the customers, once, on the customer\'s row — not on every design (the operator\'s: the PIs)', () => {
    // The owner's later note (7 Dec 2026): S.No. stands for the customer.
    expect(table).toMatch(/<tr data-order-customer=\{customer\.key\}[^\n]*>\n\s+\{\/\*[^\n]*\*\/\}\n\s+\{serials \? \(\n\s+<td data-order-sno=\{sno\}/);
    // Counted down the whole table, both parts of ORDERS alike.
    expect(table).toMatch(/if \(!operator\) customerCount \+= 1;\n\s+const sno = customerCount;/);
    expect(table).toMatch(/<td colSpan=\{serials \? span - 1 : span\}/);
    expect(table).toMatch(/\{\.\.\.\(operator \? \{ 'data-order-sno': piCount \} : \{\}\)\}/);
    expect(table).toMatch(/\{operator \? piCount : null\}/);
    // A design's row: an empty S.No. cell — its number within the PI is not shown here.
    expect(table).not.toMatch(/row\.piSerial/);
    expect(table).toMatch(/\{\/\* No S\.No\. on a design[^\n]*\*\/\}\n\s+\{serials \? <td className=\{tdSno\} \/> : null\}/);
  });

  it('ORDERS has no S.No. column; the Dashboard search\'s and the KPI lists\' tables keep theirs (12 Dec 2026)', () => {
    expect(table).toMatch(/serials = true,/);
    const tables = [...page.matchAll(/<OrdersTable\s+rows=\{([^}]+)\}[\s\S]*?\/>/g)].map(([t]) => t);
    expect(tables.map((t) => [/serials=\{false\}/.test(t), /latestCompleted=\{LATEST_COMPLETED_COUNT\}/.test(t)])).toEqual([
      [false, false], // the Dashboard search
      [false, false], // a KPI list
      [true, true], // ORDERS
    ]);
    expect(tables[2]).toMatch(/rows=\{visible\(orders\)\}/);
    // Without the S.No. column, nothing shifts: the group rows span every column, the brand bar moves to the customer's name.
    expect(table).toMatch(/const span = \(operator \? 13 : 14\) \+ \(serials \? 1 : 0\);/);
    expect(table).toMatch(/className=\{`\$\{groupCell\} px-3\.5 \$\{serials \? '' : ACCENT\}`\}/);
    expect(table).toMatch(/\{Array\.from\(\{ length: \(operator \? 3 : 4\) - \(serials \? 0 : 1\) \}/);
  });

  it('ORDERS: the 5 latest completed orders, a gap of about two inches, then every other order (12 Dec 2026)', () => {
    expect(LATEST_COMPLETED_COUNT).toBe(5);
    expect(table).toMatch(/const \{ latest, rest \} = latestCompleted > 0 \? latestCompletedFirst\(rows, latestCompleted\) : \{ latest: \[\], rest: rows \};/);
    // Grouped the same way: the latest delivered first, down to the designs of a PI.
    expect(table).toMatch(/const lead = groupOrders\(latest, \{ byCustomer: !operator, inOrder: true \}\);/);
    const body = table.slice(table.indexOf('<tbody'), table.indexOf('</tbody>'));
    const order = ['data-orders-part="latest-completed"', '{part(lead)}', 'data-orders-gap=""', 'data-orders-part="others"', '{part(groups)}'].map((mark) => body.indexOf(mark));
    expect(order.every((at, k) => at > 0 && (k === 0 || at > order[k - 1]!))).toBe(true);
    // The gap and the second band only when both parts have orders; one part, as before, without any completed.
    expect(body).toMatch(/\{latest\.length > 0 \? \(/);
    expect(body).toMatch(/\{rest\.length > 0 \? \(/);
    expect(style).toMatch(/export const GAP_CELL = `\$\{LINE\} h-\[2in\] border-b-2 bg-\[var\(--surface-muted\)\] p-0`;/);
  });

  it('the table is ruled like a spreadsheet: every cell bordered, the header grey, the groups tinted, the designs striped (7 Dec 2026)', () => {
    // Separate borders, so every cell keeps its lines while the table scrolls sideways.
    expect(table).toMatch(/<table className="w-full border-separate border-spacing-0 text-left text-sm" data-orders-table="">/);
    expect(table).toMatch(/<div className="overflow-x-auto overscroll-x-contain">/);
    // One rule for every cell: right and bottom, one colour; the last column against the card's edge.
    // In one place, shared with Arrange Orders.
    expect(table).toMatch(/import \{ bandCell, CUSTOMER_ROW, designRow, GAP_CELL, groupCell, LATEST_BAND, OTHERS_BAND, PI_ROW, td, tdMuted, tdNum, tdSno, tf, th \} from '\.\/table-style';/);
    expect(style).toMatch(/export const LINE = 'border-\[var\(--line-strong\)\]';/);
    expect(style).toMatch(/export const th = `\$\{LINE\} border-r border-b-2 bg-\[#f2f4f7\] [^`]*last:border-r-0`;/);
    expect(style).toMatch(/export const td = `\$\{LINE\} border-r border-b px-3\.5 py-2\.5 align-middle last:border-r-0`;/);
    // Every header and body cell is drawn with them — no cell left unruled.
    expect(table).not.toMatch(/dataTable/);
    expect(table).not.toMatch(/<t[dh] className="(?!\$)/);
    // The groups stand apart from the designs; the designs alternate within a PI.
    expect(table).toMatch(/<tr data-order-customer=\{customer\.key\} className=\{CUSTOMER_ROW\}>/);
    expect(table).toMatch(/<tr data-order-pi=\{pi\.piId \?\? 'none'\} className=\{PI_ROW\}>/);
    expect(table).toMatch(/<tr key=\{row\.id\} className=\{designRow\(i\)\}>/);
    expect(style).toMatch(/export const designRow = \(i: number\) => `\$\{i % 2 === 0 \? 'bg-\[var\(--surface\)\]' : 'bg-\[#f8f9fb\]'\}/);
    // Numbers to the right, header and cells alike.
    expect(table).toMatch(/<th className=\{`\$\{th\} text-right`\}>Quantity of Slabs<\/th>/);
    expect(table).toMatch(/<td className=\{tdNum\}>\{row\.quantity \?\? dash\}<\/td>/);
  });

  it('a KPI list\'s Total is the Quantity of Slabs of exactly its rows, on screen and in the Excel', () => {
    const rows = [
      { quantity: 5 }, { quantity: 11 }, { quantity: null }, { quantity: 9 },
    ];
    expect(quantityTotal(rows)).toBe(25);
    expect(quantityTotal([])).toBe(0);
    const day = new Date('2026-11-19T00:00:00Z');
    const order = (id: string, customerName: string, quantity: number | null) => ({
      id, piId: null, piNumber: null, piSerial: null,
      customerName, requestedBy: null, designName: 'Tajvein', baseMaterialName: null, printingFileName: null, quantity,
      thicknessMm: 20, finishingType: null, requestedDeliveryDate: day, printingCompleted: false, actualDeliveryDate: null, personInCharge: null, remarks: null,
      status: 'PENDING' as const, unitStatus: 'PENDING' as const,
    });
    const { body, total } = orderExportMatrix([order('o1', 'Customer 1', 5), order('o2', 'Customer 2', 11), order('o3', '', 9)], { thickness: (mm) => `${mm} mm`, day: () => '19 Nov 2026' });
    const at = (label: (typeof ORDER_EXPORT_COLUMNS)[number]) => ORDER_EXPORT_COLUMNS.indexOf(label);
    expect(body.map((r) => [r[at('Customer Name')], r[at('Quantity of Slabs')]])).toEqual([['Customer 1', 5], ['Customer 2', 11], ['Customer not entered', 9]]);
    expect(total[0]).toBe('Total');
    expect(total[ORDER_EXPORT_COLUMNS.indexOf('Quantity of Slabs')]).toBe(25);
    expect(body[0]).toHaveLength(ORDER_EXPORT_COLUMNS.length);
    expect(read('src/app/api/chromia/orders-export/route.ts')).toMatch(/const rows = await listOrdersInView\(view\);/);
    expect(table).toMatch(/<td className=\{`\$\{tf\} text-right tabular-nums`\}>\{quantityTotal\(rows\)\}<\/td>/);
  });

  it('each KPI lists the very orders it counts', () => {
    const repo = read('src/lib/chromia/server/repositories/order-repository.ts');
    // By PI since 7 Dec 2026 (change 2): one condition for the list and its count — a PI pending while one design is.
    expect(repo).toMatch(/pending: \{ OR: \[\{ piId: null, actualDeliveryDate: null \}, \{ piId: \{ in: pending \} \}\] \},/);
    expect(repo).toMatch(/completed: \{ OR: \[\{ piId: null, actualDeliveryDate: \{ not: null \} \}, \{ piId: \{ not: null, notIn: pending \} \}\] \},/);
    expect(repo).toMatch(/export async function listPendingOrders\(\): Promise<OrderRow\[\]> \{\n\s+return findRows\(\(await unitWhere\(\)\)\.pending\);/);
    expect(repo).toMatch(/export async function listCompletedOrders\(\): Promise<OrderRow\[\]> \{\n\s+return findRows\(\(await unitWhere\(\)\)\.completed\);/);
    expect(repo).toMatch(/where: \{ piId: \{ not: null \}, actualDeliveryDate: null \}/);
    expect(repo).toMatch(/completed: pis\.length - pendingPis\.size \+ loneDone,\n\s+pending: pendingPis\.size \+ loneWaiting,/);
    expect(parseOrderView('completed')).toBe('completed');
    expect(parseOrderView('everything')).toBeNull();
  });
});

describe('Orders — Printing Completed? and Printing Status (21 Nov 2026)', () => {
  it('Yes and No are stored as true and false; not chosen is No (2 Dec 2026)', () => {
    const yes = parseOrderForm({ customerName: 'Acme', printingCompleted: 'YES' });
    const no = parseOrderForm({ customerName: 'Acme', printingCompleted: 'NO' });
    const none = parseOrderForm({ customerName: 'Acme' });
    expect([yes, no, none].map((r) => (r.ok ? r.values.printingCompleted : 'refused'))).toEqual([true, false, false]);
    const bad = parseOrderForm({ customerName: 'Acme', printingCompleted: 'MAYBE' });
    expect(bad.ok).toBe(false);
  });

  it('the Chromia Operator\'s form has it too — its form is DELIVERY STATUS alone (30 Nov 2026)', () => {
    const r = parseOrderForm({ printingCompleted: 'NO' }, { withCustomer: false });
    expect(r.ok && r.values.printingCompleted).toBe(false);
    const form = read('src/app/chromia/orders/order-form.tsx');
    // Everything the operator's form leaves out: the nine Order Details, nothing of DELIVERY STATUS.
    const limitedBlock = form.slice(form.indexOf('{limited ? null : ('), form.indexOf('>DELIVERY STATUS<'));
    for (const name of ['customerName', 'requestedBy', 'designName', 'baseMaterialName', 'printingFileName', 'quantity', 'thickness', 'finishing', 'requestedDeliveryDate']) {
      expect(limitedBlock).toContain(`name="${name}"`);
    }
    for (const name of ['printingCompleted', 'actualDeliveryDate', 'personInCharge', 'remarks']) expect(limitedBlock).not.toContain(`name="${name}"`);
  });

  it('reads back into the form, and labels the column — unset is No (2 Dec 2026)', () => {
    expect([true, false, null].map(printingChoiceOf)).toEqual(['YES', 'NO', 'NO']);
    expect([true, false, null].map(printingStatusLabel)).toEqual(['Printing Completed', 'Printing NOT Completed', 'Printing NOT Completed']);
  });

  it('the whole text is coloured: Printing Completed green, Printing NOT Completed red (2 Dec 2026)', () => {
    const table = read('src/app/chromia/orders/orders-table.tsx');
    expect(table).toContain('<span className="text-status-done font-semibold" data-printing-color="green">{printingStatusLabel(true)}</span>');
    expect(table).toContain('<span className="text-status-waste font-semibold" data-printing-color="red">{printingStatusLabel(false)}</span>');
    expect(table).not.toContain('text-red-600');
  });

  it('the Excel keeps the table\'s order: Printing Status after Requested Delivery Date', () => {
    expect(ORDER_EXPORT_COLUMNS.indexOf('Printing Status')).toBe(ORDER_EXPORT_COLUMNS.indexOf('Requested Delivery Date') + 1);
  });
});

describe('Orders — the Chromia Operator manages Delivery Status only (30 Nov 2026)', () => {
  it('DELIVERY STATUS is Printing Completed? first, then Actual Delivery Date, Person In-Charge Name and Remarks', () => {
    expect(ORDER_DELIVERY_FIELDS).toEqual(['printingCompleted', 'actualDeliveryDate', 'personInCharge', 'remarks']);
  });

  it('an operator\'s save keeps only the Delivery Status of what was sent', () => {
    const r = parseOrderForm(
      { customerName: 'Forged', requestedBy: 'Forged', designName: 'Forged', quantity: '99', printingCompleted: 'YES', actualDeliveryDate: '2026-11-30', personInCharge: 'Ravi', remarks: 'Done' },
      { withCustomer: false },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const kept = deliveryStatusOf(r.values);
    expect(Object.keys(kept).sort()).toEqual([...ORDER_DELIVERY_FIELDS].sort());
    expect(kept.printingCompleted).toBe(true);
    expect(toPlantDateInput(kept.actualDeliveryDate!)).toBe('2026-11-30');
    expect([kept.personInCharge, kept.remarks]).toEqual(['Ravi', 'Done']);
    expect(kept).not.toHaveProperty('customerName');
    expect(kept).not.toHaveProperty('designName');
  });

  it('every row the operator is shown has no customer and no initiator — the rest as it is', () => {
    const row = { id: 'o1', customerName: 'Acme Tiles', requestedBy: 'Sales desk', designName: 'Tajvein', quantity: 4 };
    expect(hideCustomer(row)).toEqual({ id: 'o1', customerName: '', requestedBy: null, designName: 'Tajvein', quantity: 4 });
    expect(row.customerName).toBe('Acme Tiles');
  });

  it('the operator\'s Excel: every column but Customer Name and Order Initiated By, in the table\'s order', () => {
    expect(orderExportColumns()).toEqual([...ORDER_EXPORT_COLUMNS]);
    const operator = orderExportColumns({ withCustomer: false });
    expect(operator).toEqual(ORDER_EXPORT_COLUMNS.filter((c) => c !== 'Customer Name' && c !== ORDER_INITIATED_BY_LABEL));
    const day = new Date('2026-11-30T00:00:00Z');
    const order = {
      id: 'o1', piId: 'p1', piNumber: 'PI-7', piSerial: 1,
      customerName: 'Acme Tiles', requestedBy: 'Sales desk', designName: 'Tajvein', baseMaterialName: null, printingFileName: null, quantity: 7,
      thicknessMm: 20, finishingType: null, requestedDeliveryDate: day, printingCompleted: true, actualDeliveryDate: null, personInCharge: null, remarks: null,
      status: 'PENDING' as const, unitStatus: 'PENDING' as const,
    };
    const { body, total } = orderExportMatrix([order], { thickness: (mm) => `${mm} mm`, day: () => '30 Nov 2026' }, { withCustomer: false });
    expect(body[0]).toHaveLength(operator.length);
    expect(body[0]).not.toContain('Acme Tiles');
    expect(body[0]).not.toContain('Sales desk');
    expect(body[0]![operator.indexOf('Design Name')]).toBe('Tajvein');
    // The PI is the operator's too (7 Dec 2026) — it names no customer; S.No. numbers the PIs.
    expect(body[0]![operator.indexOf(PI_LABEL)]).toBe('PI-7');
    expect(body[0]![operator.indexOf('S.No.')]).toBe(1);
    expect(total[operator.indexOf('Quantity of Slabs')]).toBe(7);
    expect(total).toHaveLength(operator.length);
  });

  it('the searches read a search box the same way', () => {
    expect(parseOrderSearch('  Tajvein ')).toBe('Tajvein');
    expect(parseOrderSearch(['Taj', 'x'])).toBe('Taj');
    expect(parseOrderSearch('x'.repeat(300))).toHaveLength(100);
  });
});

describe('Orders — Customer → PI/Reference Number → designs (7 Dec 2026, change 2)', () => {
  const day = new Date('2026-12-07T00:00:00Z');
  type Pi = { piId: string; piNumber: string; piSerial: number } | null;
  const order = (id: string, customerName: string, pi: Pi, delivered = false, quantity: number | null = 1) => ({
    id, customerName, piId: pi?.piId ?? null, piNumber: pi?.piNumber ?? null, piSerial: pi?.piSerial ?? null,
    requestedBy: null, designName: `Design ${id}`, baseMaterialName: null, printingFileName: null, quantity,
    thicknessMm: 20, finishingType: null, requestedDeliveryDate: null, printingCompleted: false,
    actualDeliveryDate: delivered ? day : null, personInCharge: null, remarks: null,
    status: delivered ? ('COMPLETED' as const) : ('PENDING' as const),
  });
  const a1 = (n: number): Pi => ({ piId: 'pi-a', piNumber: 'PI-A', piSerial: n });
  const b1 = (n: number): Pi => ({ piId: 'pi-b', piNumber: 'PI-B', piSerial: n });
  const otherA = (n: number): Pi => ({ piId: 'pi-a-of-b', piNumber: 'PI-A', piSerial: n });

  it('a customer and a PI are found again in any case or spacing', () => {
    expect(referenceKey('  PI-A ')).toBe('pi-a');
    expect(referenceKey('Customer   A')).toBe(referenceKey('customer a'));
    expect(referenceKey(null)).toBe('');
  });

  it('Order Initiated By is a pick-or-type dropdown of the names already entered — for the roles that see it', () => {
    const form = read('src/app/chromia/orders/order-form.tsx');
    expect(form).toMatch(/<ComboInput id="requestedBy" name="requestedBy" options=\{initiatorNames\} defaultValue=\{initial\.requestedBy\}/);
    const repo = read('src/lib/chromia/server/repositories/order-repository.ts');
    expect(repo).toMatch(/export async function loadInitiatorNames\(\): Promise<string\[\]> \{\n\s+const rows = await prisma\.chromiaOrder\.findMany\(\{ select: \{ requestedBy: true \}/);
    for (const page of ['src/app/chromia/orders/page.tsx', 'src/app/chromia/orders/[id]/page.tsx']) {
      expect(read(page), page).toMatch(/full \? loadInitiatorNames\(\) : Promise\.resolve\(\[\]\)/);
      expect(read(page), page).toMatch(/initiatorNames=\{initiatorNames\}/);
    }
  });

  it('the form: PI/Reference Number first and optional, spaces kept as one; the operator never sends it', () => {
    expect(ORDER_FORM_FIELDS[0]).toBe('piNumber');
    expect(ORDER_FORM_FIELDS[1]).toBe('customerName');
    expect(ORDER_DELIVERY_FIELDS).not.toContain('piNumber');
    const typed = parseOrderForm({ customerName: 'Acme', piNumber: '  PI   77 ' });
    expect(typed.ok && typed.values.piNumber).toBe('PI 77');
    const blank = parseOrderForm({ customerName: 'Acme', piNumber: '   ' });
    expect(blank.ok && blank.values.piNumber).toBeNull();
    expect(parseOrderForm({ customerName: 'Acme', piNumber: 'x'.repeat(61) }).ok).toBe(false);
  });

  it('Completed / Pending count each Customer + PI once: Completed only when every design is delivered', () => {
    // Customer A: PI-A with three designs, two delivered — pending; PI-B, one design delivered — completed.
    const rows = [order('1', 'Customer A', a1(1), true), order('2', 'Customer A', a1(2), true), order('3', 'Customer A', a1(3)), order('4', 'Customer A', b1(1), true)];
    expect(countOrderUnits(rows)).toEqual({ completed: 1, pending: 1 });
    expect(unitStatusOf(rows.slice(0, 3))).toBe('PENDING');
    // The third design delivered: PI-A completes.
    const done = rows.map((r) => (r.id === '3' ? { ...r, actualDeliveryDate: day } : r));
    expect(countOrderUnits(done)).toEqual({ completed: 2, pending: 0 });
    // Customer B's PI-A is its own unit, not Customer A's.
    expect(countOrderUnits([...done, order('5', 'Customer B', otherA(1))])).toEqual({ completed: 2, pending: 1 });
    // An order with no PI yet counts on its own — the existing orders, until they are given theirs.
    expect(countOrderUnits([order('6', 'Customer C', null), order('7', 'Customer C', null, true)])).toEqual({ completed: 1, pending: 1 });
    expect(orderUnitKey({ id: '6', piId: null })).toBe('order:6');
    expect(orderUnitKey({ id: '1', piId: 'pi-a' })).toBe('pi:pi-a');
    expect(unitStatusOf([])).toBe('PENDING');
  });

  it('groups the table (1) Customer → (i) PI → (a) designs by S.No.; a customer’s PI-less orders last', () => {
    // Latest first, as the page reads them.
    const rows = [
      order('9', 'customer  a', a1(3)),
      order('8', 'Customer B', otherA(1)),
      order('7', 'Customer A', null),
      order('6', 'Customer A', b1(1)),
      order('5', 'Customer A', a1(1)),
      order('4', 'Customer A', a1(2)),
    ];
    const groups = groupOrders(rows);
    expect(groups.map((c) => c.customerName)).toEqual(['customer  a', 'Customer B']);
    expect(groups[0]!.pis.map((pi) => pi.piNumber)).toEqual(['PI-A', 'PI-B', null]);
    expect(groups[0]!.pis[0]!.rows.map((r) => r.piSerial)).toEqual([1, 2, 3]);
    expect(groups[0]!.pis[2]!.rows.map((r) => r.id)).toEqual(['7']);
    expect(groups[1]!.pis.map((pi) => pi.piId)).toEqual(['pi-a-of-b']);
    // Every row exactly once, in blocks: one per customer — the S.No.s.
    expect(serialBlocks(rows).map((block) => block.map((r) => r.id))).toEqual([['5', '4', '9', '6', '7'], ['8']]);
    // The operator's: one block per PI, the PI-less orders last as one.
    expect(serialBlocks(rows, { byCustomer: false }).map((block) => block.map((r) => r.id))).toEqual([['5', '4', '9'], ['8'], ['6'], ['7']]);
    // The operator's table: no customer level — the PIs alone.
    const operator = groupOrders(rows.map((r) => ({ ...r, customerName: '' })), { byCustomer: false });
    expect(operator).toHaveLength(1);
    expect(operator[0]!.pis.map((pi) => pi.piId)).toEqual(['pi-a', 'pi-a-of-b', 'pi-b', null]);
  });

  it('says what a PI count is made of while some orders have no PI yet', () => {
    expect(unitsLabel(3, 0)).toBe('3 PIs');
    expect(unitsLabel(1, 0)).toBe('1 PI');
    expect(unitsLabel(3, 1)).toBe('2 PIs + 1 order without a PI');
    expect(unitsLabel(27, 27)).toBe('27 orders without a PI');
    expect(unitsLabel(0, 0)).toBe('0 PIs');
  });

  it('numbers PIs (i), designs (a) — a customer\'s number is its S.No.', () => {
    expect([1, 4, 9, 14, 40].map(outlineRoman)).toEqual(['(i)', '(iv)', '(ix)', '(xiv)', '(xl)']);
    expect([1, 2, 26, 27, 28].map(outlineLetter)).toEqual(['(a)', '(b)', '(z)', '(aa)', '(ab)']);
  });

  it('the form shows the S.No. the save will give: 1 for a new PI, the next for a known one, its own while it stays', () => {
    const pis = [{ customerName: 'Customer A', number: 'PI-A', lastSerial: 3 }];
    expect(serialPreview(pis, { customerName: 'Customer A', piNumber: 'PI-NEW' })).toEqual({ serial: 1, isNew: true });
    expect(serialPreview(pis, { customerName: 'customer a', piNumber: ' pi-a ' })).toEqual({ serial: 4, isNew: false });
    // Another customer's PI with the same number starts its own count.
    expect(serialPreview(pis, { customerName: 'Customer B', piNumber: 'PI-A' })).toEqual({ serial: 1, isNew: true });
    // An order already in PI-A keeps its S.No.; moved to another PI it takes that PI's next.
    const current = { customerName: 'Customer A', piNumber: 'PI-A', piSerial: 2 };
    expect(serialPreview(pis, { customerName: 'Customer A', piNumber: 'PI-A' }, current)).toEqual({ serial: 2, isNew: false });
    expect(serialPreview(pis, { customerName: 'Customer A', piNumber: 'PI-B' }, current)).toEqual({ serial: 1, isNew: true });
    expect(serialPreview(pis, { customerName: 'Customer A', piNumber: '' })).toEqual({ serial: null, isNew: false });
  });

  it('the Excel: S.No. the customer’s number on its first row; Customer and PI on every row, grouped as the table is; the PI’s status', () => {
    const rows = [order('3', 'Customer A', a1(2), true, 4), order('2', 'Customer B', null, false, 6), order('1', 'Customer A', a1(1), false, 5)].map((r) => ({
      ...r,
      unitStatus: r.piId ? ('PENDING' as const) : r.status,
    }));
    const { body, total } = orderExportMatrix(rows, { thickness: (mm) => `${mm} mm`, day: () => '7 Dec 2026' });
    const at = (label: (typeof ORDER_EXPORT_COLUMNS)[number]) => ORDER_EXPORT_COLUMNS.indexOf(label);
    expect(ORDER_EXPORT_COLUMNS.slice(0, 3)).toEqual(['S.No.', 'Customer Name', PI_LABEL]);
    expect(body.map((r) => [r[at('S.No.')], r[at('Customer Name')], r[at(PI_LABEL)], r[at('Status')], r[at('PI Status')]])).toEqual([
      [1, 'Customer A', 'PI-A', 'Pending', 'Pending'],
      ['', 'Customer A', 'PI-A', 'Order Completed', 'Pending'],
      [2, 'Customer B', '', 'Pending', ''],
    ]);
    expect(total[0]).toBe('Total');
    expect(total[at('Quantity of Slabs')]).toBe(15);
    // The operator's: no customer — S.No. numbers the PIs (PI-A, then the orders without a PI as one).
    const operator = orderExportMatrix(rows, { thickness: (mm) => `${mm} mm`, day: () => '7 Dec 2026' }, { withCustomer: false });
    const op = orderExportColumns({ withCustomer: false });
    expect(operator.body.map((r) => [r[op.indexOf('S.No.')], r[op.indexOf(PI_LABEL)]])).toEqual([[1, 'PI-A'], ['', 'PI-A'], [2, '']]);
  });

  it('S.No. is given in the save’s own transaction, one statement, unique per PI', () => {
    const repo = read('src/lib/chromia/server/repositories/order-repository.ts');
    expect(repo).toMatch(/ON CONFLICT \("customer_key", "number_key"\)\n\s+DO UPDATE SET "last_serial" = "chromia_order_pi"\."last_serial" \+ 1/);
    expect(repo).toMatch(/RETURNING "id", "last_serial"/);
    const actions = read('src/lib/chromia/server/actions/orders.ts');
    expect(actions).toMatch(/: await allocatePiSerial\(tx, values\.customerName, piNumber\);/);
    const sql = read('prisma/migrations/0017_order_pi_reference/migration.sql');
    expect(sql).toMatch(/CREATE UNIQUE INDEX "chromia_order_pi_id_pi_serial_key" ON "chromia_order"\("pi_id", "pi_serial"\);/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX "chromia_order_pi_customer_key_number_key_key" ON "chromia_order_pi"\("customer_key", "number_key"\);/);
    // Existing orders keep everything: the migration only adds.
    expect(sql).not.toMatch(/\bDROP\b|DELETE FROM|^\s*UPDATE\b/m);
    expect(sql).toMatch(/ON DELETE RESTRICT/);
  });
});

describe('ORDERS — the latest completed orders first (12 Dec 2026)', () => {
  const day = (d: string) => new Date(`${d}T00:00:00Z`);
  const order = (id: string, entered: string, delivered: string | null) => ({ id, createdAt: new Date(`${entered}T10:00:00Z`), actualDeliveryDate: delivered ? day(delivered) : null });
  // As ORDERS reads them: the latest entry first.
  const rows = [
    order('o9', '2026-12-11', null),
    order('o8', '2026-12-10', '2026-12-11'),
    order('o7', '2026-12-09', '2026-12-01'),
    order('o6', '2026-12-08', '2026-12-11'),
    order('o5', '2026-12-07', null),
    order('o4', '2026-12-06', '2026-12-12'),
    order('o3', '2026-12-05', '2026-11-20'),
    order('o2', '2026-12-04', '2026-12-05'),
    order('o1', '2026-12-03', '2026-12-09'),
  ];
  const ids = (list: readonly { id: string }[]) => list.map((o) => o.id);

  it('the 5 latest by Actual Delivery Date, not by entry — on one date the latest entered first; the rest latest entry first', () => {
    const { latest, rest } = latestCompletedFirst(rows);
    expect(ids(latest)).toEqual(['o4', 'o8', 'o6', 'o1', 'o2']);
    // Older deliveries and pending orders alike, as they came.
    expect(ids(rest)).toEqual(['o9', 'o7', 'o5', 'o3']);
    expect(ids(rows)).toEqual(['o9', 'o8', 'o7', 'o6', 'o5', 'o4', 'o3', 'o2', 'o1']);
  });

  it('every order once — none twice, none left out', () => {
    const { latest, rest } = latestCompletedFirst(rows);
    const all = ids([...latest, ...rest]);
    expect(all).toHaveLength(rows.length);
    expect([...all].sort()).toEqual([...ids(rows)].sort());
  });

  it('moves at once: a new delivery goes to the top, a cleared one back among the rest, a new order first of the rest', () => {
    const delivered = rows.map((o) => (o.id === 'o9' ? { ...o, actualDeliveryDate: day('2026-12-12') } : o));
    expect(ids(latestCompletedFirst(delivered).latest)).toEqual(['o9', 'o4', 'o8', 'o6', 'o1']);
    expect(ids(latestCompletedFirst(delivered).rest)).toEqual(['o7', 'o5', 'o3', 'o2']);
    const cleared = rows.map((o) => (o.id === 'o4' ? { ...o, actualDeliveryDate: null } : o));
    expect(ids(latestCompletedFirst(cleared).latest)).toEqual(['o8', 'o6', 'o1', 'o2', 'o7']);
    expect(ids(latestCompletedFirst(cleared).rest)).toEqual(['o9', 'o5', 'o4', 'o3']);
    const entered = [order('o10', '2026-12-12', null), ...rows];
    expect(ids(latestCompletedFirst(entered).rest)[0]).toBe('o10');
  });

  it('fewer than 5 completed: those; none: every order in one part, as before', () => {
    expect(ids(latestCompletedFirst(rows.slice(0, 3)).latest)).toEqual(['o8', 'o7']);
    const pending = rows.filter((o) => !o.actualDeliveryDate);
    expect(latestCompletedFirst(pending)).toEqual({ latest: [], rest: pending });
    expect(latestCompletedFirst(rows, 0).latest).toEqual([]);
  });

  it('the latest completed are grouped Customer → PI as well, the latest delivered first inside a PI', () => {
    const g = (id: string, customerName: string, piId: string | null, piSerial: number | null) => ({ id, customerName, piId, piNumber: piId, piSerial });
    const latest = [g('a', 'Acme', 'P1', 3), g('b', 'Zen', 'P9', 1), g('c', 'acme ', 'P1', 1), g('d', 'Acme', null, null)];
    const shape = (groups: ReturnType<typeof groupOrders<ReturnType<typeof g>>>) => groups.map((c) => [c.key, c.pis.map((p) => ids(p.rows))]);
    expect(shape(groupOrders(latest, { inOrder: true }))).toEqual([['acme', [['a', 'c'], ['d']]], ['zen', [['b']]]]);
    // Every other part keeps the PI's own order, by S.No.
    expect(shape(groupOrders(latest))).toEqual([['acme', [['c', 'a'], ['d']]], ['zen', [['b']]]]);
  });
});
