import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  arrangeProblems,
  arrangeRequestSchema,
  changedPlaces,
  clearPiOf,
  editPlace,
  isNumberedInTurn,
  nextSerial,
  parseSerial,
  piKeyOf,
  renumberPi,
  setCustomerOf,
  setPiOf,
  storedPlace,
  type ArrangePlace,
} from '@/lib/chromia/order-arrange';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

/** The live data's shape: orders entered before PIs, none with one yet. */
const place = (id: string, customerName: string, piNumber = '', piSerial = ''): ArrangePlace => ({ id, customerName, piNumber, piSerial });
const places = () => [
  place('1', 'Customer A'),
  place('2', 'customer a '),
  place('3', 'Customer A'),
  place('4', 'Customer B'),
  place('5', 'Customer A', 'PI-A', '1'),
];
const at = (list: ArrangePlace[], id: string) => list.find((p) => p.id === id)!;

describe('Arrange Orders — the rules (7 Dec 2026, change 3)', () => {
  it('a PI is its customer and number, in any case or spacing; no number, no PI', () => {
    expect(piKeyOf({ customerName: ' Customer  A', piNumber: 'pi-a ' })).toBe(piKeyOf({ customerName: 'customer a', piNumber: 'PI-A' }));
    expect(piKeyOf({ customerName: 'Customer B', piNumber: 'PI-A' })).not.toBe(piKeyOf({ customerName: 'Customer A', piNumber: 'PI-A' }));
    expect(piKeyOf({ customerName: 'Customer A', piNumber: '  ' })).toBeNull();
  });

  it('S.No. is a whole number from 1', () => {
    expect(['1', ' 12 ', '', '0', '-1', '1.5', 'x', '10000'].map(parseSerial)).toEqual([1, 12, null, 'invalid', 'invalid', 'invalid', 'invalid', 'invalid']);
  });

  it('the selected orders put in one PI take its next S.No.s in the list’s order; those already in it keep theirs', () => {
    const list = setPiOf(places(), new Set(['3', '1', '5']), 'pi-a');
    expect(['1', '3', '5'].map((id) => at(list, id).piSerial)).toEqual(['2', '3', '1']);
    expect(at(list, '5').piNumber).toBe('pi-a');
    // Another customer's PI with the same number starts at 1.
    expect(at(setPiOf(list, new Set(['4']), 'PI-A'), '4').piSerial).toBe('1');
    expect(nextSerial(list, piKeyOf(at(list, '1'))!)).toBe(4);
  });

  it('one order: a new PI or customer gives the next S.No. there; no PI, no S.No.; a typed S.No. stays as typed', () => {
    let list = editPlace(places(), '2', { piNumber: 'PI-A' });
    expect(at(list, '2').piSerial).toBe('2');
    // Typed letter by letter, the number follows the PI it ends in.
    list = editPlace(editPlace(places(), '1', { piNumber: 'P' }), '1', { piNumber: 'PI-A' });
    expect(at(list, '1').piSerial).toBe('2');
    list = editPlace(list, '1', { piSerial: '7' });
    expect(at(list, '1').piSerial).toBe('7');
    // The customer corrected to another one: that customer's PI-A, from 1.
    expect(at(editPlace(list, '1', { customerName: 'Customer B' }), '1').piSerial).toBe('1');
    // Only the spelling of its own customer changed: it stays where it is.
    expect(at(editPlace(list, '1', { customerName: 'CUSTOMER A' }), '1').piSerial).toBe('7');
    expect(at(editPlace(list, '1', { piNumber: '' }), '1').piSerial).toBe('');
  });

  it('a Customer Name for many: each keeps its PI number, in the new customer’s PI', () => {
    const list = setCustomerOf(setPiOf(places(), new Set(['1', '2']), 'PI-A'), new Set(['1', '2']), 'Customer B');
    expect(['1', '2'].map((id) => [at(list, id).customerName, at(list, id).piNumber, at(list, id).piSerial])).toEqual([
      ['Customer B', 'PI-A', '1'],
      ['Customer B', 'PI-A', '2'],
    ]);
    expect(at(list, '5').piSerial).toBe('1');
  });

  it('Remove PI: no PI and no S.No. — counted on its own again', () => {
    expect(at(clearPiOf(places(), new Set(['5'])), '5')).toEqual(place('5', 'Customer A'));
  });

  it('what stops a save: no customer, a PI without its S.No., an S.No. given twice in one PI', () => {
    const problems = arrangeProblems([
      place('1', '  '),
      place('2', 'Customer A', 'PI-A', ''),
      place('3', 'Customer A', 'PI-A', '1'),
      place('4', 'customer a', 'pi-a', '1'),
      place('5', 'Customer B', 'PI-A', '1'),
      place('6', 'Customer A', '', '9'),
      place('7', 'Customer A', 'PI-A', 'x'),
    ]);
    expect(Object.keys(problems).sort()).toEqual(['1', '2', '3', '4', '7']);
    expect(problems['1']).toMatch(/customer name/);
    expect(problems['3']).toMatch(/S\.No\. 1 is given twice in PI-A/i);
    expect(problems['4']).toBe(problems['3']);
    expect(problems['7']).toMatch(/whole number/);
  });

  it('two orders swap S.No.s: one in between is a repeat, both together are not', () => {
    const list = [place('1', 'A', 'PI', '1'), place('2', 'A', 'PI', '2')];
    const half = editPlace(list, '1', { piSerial: '2' });
    expect(Object.keys(arrangeProblems(half))).toEqual(['1', '2']);
    expect(arrangeProblems(editPlace(half, '2', { piSerial: '1' }))).toEqual({});
  });

  it('“Number 1, 2, 3 …” closes the gaps and repeats of one PI in its present order', () => {
    const list = [place('1', 'A', 'PI', '4'), place('2', 'A', 'PI', '2'), place('3', 'A', 'PI', ''), place('4', 'A', 'Other', '7')];
    const key = piKeyOf(list[0]!)!;
    expect(isNumberedInTurn(list, key)).toBe(false);
    const done = renumberPi(list, key);
    expect(done.map((p) => p.piSerial)).toEqual(['2', '1', '3', '7']);
    expect(isNumberedInTurn(done, key)).toBe(true);
  });

  it('only the changed orders are sent, as they will be stored', () => {
    const before = places();
    const now = editPlace(setCustomerOf(before, new Set(['3']), 'Customer A '), '4', { piNumber: ' PI  9 ' });
    // A trailing space is no change; a PI is.
    expect(changedPlaces(before, now).map((p) => p.id)).toEqual(['4']);
    expect(storedPlace(at(now, '4'))).toEqual({ customerName: 'Customer B', piNumber: 'PI 9', piSerial: 1 });
    expect(storedPlace(place('6', 'A', '', '3'))).toEqual({ customerName: 'A', piNumber: '', piSerial: null });
    expect(arrangeRequestSchema.safeParse([{ id: '1', version: 'v', customerName: 'A', piNumber: '', piSerial: '' }]).success).toBe(true);
    expect(arrangeRequestSchema.safeParse([{ id: '1', customerName: 'A' }]).success).toBe(false);
  });
});

describe('Arrange Orders — the save and the screen', () => {
  const action = read('src/lib/chromia/server/actions/order-arrange.ts');
  const repo = read('src/lib/chromia/server/repositories/order-repository.ts');
  const screen = read('src/app/chromia/orders/arrange/arrange-orders.tsx');
  const page = read('src/app/chromia/orders/arrange/page.tsx');
  const orders = read('src/app/chromia/orders/page.tsx');

  it('is refused to the Chromia Operator — by the save and by the page', () => {
    expect(action).toMatch(/if \(!chromiaHasFullOrderAccess\(await currentUser\(\)\)\) \{\n\s+return \{ error: 'The Chromia Operator login cannot arrange orders\./);
    expect(page).toMatch(/if \(!chromiaHasFullOrderAccess\(user\)\) \{/);
    expect(orders).toMatch(/\{full && total > 0 \? \(\s+<Link\s+href=\{APP_ROUTES\.ordersArrange\}/);
  });

  it('saves every change in one transaction, or none, with one audit row per order', () => {
    expect(action).toMatch(/const done = await applyArrangement\(tx, changes, user\.id\);/);
    expect(action).toMatch(/await tx\.chromiaAuditLog\.createMany\(\{/);
    expect(action).toMatch(/changes: \{ arranged: true, designName: a\.designName, before: a\.before, after: a\.after \}/);
    // Checked again on the server before anything is written.
    expect(action).toMatch(/const problems = arrangeProblems\(request\.data\);/);
  });

  it('never overwrites an order changed meanwhile, locks what it moves, lets two orders swap, and counts each PI on from its highest S.No.', () => {
    expect(repo).toMatch(/SELECT "id" FROM "chromia_order" WHERE "id" = ANY\(\$\{ids\}\) ORDER BY "id" FOR UPDATE/);
    expect(repo).toMatch(/const stale = changes\.filter\(\(c\) => byId\.get\(c\.id\)!\.updatedAt\.toISOString\(\) !== c\.version\);/);
    expect(repo).toMatch(/SELECT "id" FROM "chromia_order_pi" WHERE "id" = ANY\(\$\{left\}\) ORDER BY "id" FOR UPDATE/);
    expect(repo).toMatch(/UPDATE "chromia_order" SET "pi_id" = NULL, "pi_serial" = NULL WHERE "id" = ANY\(\$\{moving\}\)/);
    expect(repo).toMatch(/SET "last_serial" = COALESCE\(\(SELECT MAX\(o\."pi_serial"\) FROM "chromia_order" AS o WHERE o\."pi_id" = pi\."id"\), 0\)/);
    // Only the place is written — every other value of the order stays.
    expect(repo).toMatch(/data: \{ customerName: a\.after\.customerName, piId: p\.piId, piSerial: p\.piSerial, updatedById: userId \}/);
  });

  it('the screen sends only the changed orders, each with the version it was read at', () => {
    expect(screen).toMatch(/const payload = JSON\.stringify\(changes\.map\(\(p\) => \(\{ \.\.\.p, version: info\.get\(p\.id\)!\.version \}\)\)\);/);
    expect(page).toMatch(/version: row\.updatedAt\.toISOString\(\),/);
    // Nothing leaves the page unsaved without a question.
    expect(screen).toMatch(/window\.addEventListener\('beforeunload', warn\);/);
  });
});
