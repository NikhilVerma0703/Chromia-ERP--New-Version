import { z } from 'zod';

import { PI_LABEL, referenceKey, type OrderStatus } from './orders';

/**
 * ARRANGE ORDERS (the owner, 7 Dec 2026, change 3) — the orders already
 * entered put in their places, many at a time: Customer → PI/Reference Number
 * → S.No. → design, the structure change 2 gave new orders.
 *
 * One screen lists every order with its place as three fields — Customer
 * Name, PI/Reference Number, S.No. — to correct one by one or for many
 * selected orders at once; nothing is stored until Save, and then every
 * change is stored together or none is. Only the place moves: every other
 * detail of an order (design, quantities, dates, delivery, photo) stays as it
 * is, and no order is created or removed.
 *
 * The rules here are the screen's and the save's alike:
 *   - a PI is one customer's, found in any case or spacing (referenceKey) —
 *     the same number under another customer is another PI;
 *   - an order put in a PI it was not in takes the next S.No. there (one past
 *     the highest), so orders put in a PI one after another are numbered
 *     1, 2, 3 … in the order they are put; its S.No. can then be typed;
 *   - S.No. is a whole number from 1, never twice in one PI; an order with no
 *     PI has none;
 *   - the Customer Name is required, as on the form.
 */

/** One order's place as the screen holds it — as typed. */
export interface ArrangePlace {
  id: string;
  customerName: string;
  piNumber: string;
  /** As typed: a whole number from 1, or empty. */
  piSerial: string;
}

/** One order as the screen shows it: its place, the version it was read at, and what identifies it. */
export interface ArrangeOrder extends ArrangePlace {
  /** Its updated time when read — the save refuses it if it changed since. */
  version: string;
  designName: string | null;
  quantity: number | null;
  /** Requested Delivery Date, as the tables write it. */
  requested: string;
  status: OrderStatus;
}

/** The highest S.No. the screen takes. */
export const MAX_PI_SERIAL = 9999;
/** The form's limits (parseOrderForm). */
export const ARRANGE_CUSTOMER_MAX = 120;
export const ARRANGE_PI_MAX = 60;

/** Text as it is stored: trimmed, inner spaces as typed (the PI's spaces collapsed, as the form does). */
const clean = (text: string) => text.trim();
const cleanPi = (text: string) => text.trim().replace(/\s+/g, ' ');

/** The PI a place names — its customer and number, in any case or spacing — or null with no PI number. */
export function piKeyOf(place: { customerName: string; piNumber: string }): string | null {
  const number = referenceKey(place.piNumber);
  return number ? `${referenceKey(place.customerName)}\u0001${number}` : null;
}

/** A typed S.No.: the number, null when empty, or 'invalid'. */
export function parseSerial(text: string): number | null | 'invalid' {
  const typed = text.trim();
  if (!typed) return null;
  if (!/^\d{1,4}$/.test(typed)) return 'invalid';
  const n = Number(typed);
  return n >= 1 && n <= MAX_PI_SERIAL ? n : 'invalid';
}

/** The next S.No. of a PI: one past the highest its other orders hold — 1 for a PI with none. */
export function nextSerial(places: readonly ArrangePlace[], key: string, exceptId?: string): number {
  let high = 0;
  for (const place of places) {
    if (place.id === exceptId || piKeyOf(place) !== key) continue;
    const n = parseSerial(place.piSerial);
    if (typeof n === 'number' && n > high) high = n;
  }
  return high + 1;
}

/**
 * One order's place changed. A customer or PI that puts it in another PI
 * gives it the next S.No. there; no PI, no S.No.; a typed S.No. is kept as
 * typed (checked by arrangeProblems).
 */
export function editPlace(places: readonly ArrangePlace[], id: string, patch: Partial<Omit<ArrangePlace, 'id'>>): ArrangePlace[] {
  const at = places.findIndex((p) => p.id === id);
  if (at < 0) return [...places];
  const before = places[at]!;
  const after = { ...before, ...patch };
  if (patch.piSerial === undefined) {
    const was = piKeyOf(before);
    const now = piKeyOf(after);
    if (!now) after.piSerial = '';
    else if (now !== was) after.piSerial = String(nextSerial(places, now, id));
  }
  const next = [...places];
  next[at] = after;
  return next;
}

/** The same change for every chosen order, one after another in the list's order — so a PI's new orders take its next numbers in turn. */
function editEach(places: readonly ArrangePlace[], ids: ReadonlySet<string>, patch: Partial<Omit<ArrangePlace, 'id'>>): ArrangePlace[] {
  let next = [...places];
  for (const place of places) if (ids.has(place.id)) next = editPlace(next, place.id, patch);
  return next;
}

/** The chosen orders under one Customer Name — each keeps its PI number, in that customer's PI of it. */
export const setCustomerOf = (places: readonly ArrangePlace[], ids: ReadonlySet<string>, customerName: string) => editEach(places, ids, { customerName });
/** The chosen orders in one PI/Reference Number (each in its own customer's PI): those not in it yet take its next S.No.s, in the list's order. */
export const setPiOf = (places: readonly ArrangePlace[], ids: ReadonlySet<string>, piNumber: string) => editEach(places, ids, { piNumber });
/** The chosen orders out of their PI: no PI, no S.No. — each counted on its own again. */
export const clearPiOf = (places: readonly ArrangePlace[], ids: ReadonlySet<string>) => editEach(places, ids, { piNumber: '', piSerial: '' });

/** A PI's orders numbered 1, 2, 3 … in their present S.No. order (an order without a valid one last, in the list's order). */
export function renumberPi(places: readonly ArrangePlace[], key: string): ArrangePlace[] {
  const members = places
    .map((place, at) => ({ place, at, n: parseSerial(place.piSerial) }))
    .filter(({ place }) => piKeyOf(place) === key)
    .sort((a, b) => (typeof a.n === 'number' ? a.n : Infinity) - (typeof b.n === 'number' ? b.n : Infinity) || a.at - b.at);
  const serials = new Map(members.map(({ place }, i) => [place.id, String(i + 1)]));
  return places.map((place) => (serials.has(place.id) ? { ...place, piSerial: serials.get(place.id)! } : place));
}

/** Whether a PI's orders are numbered 1 … n with no gap or repeat. */
export function isNumberedInTurn(places: readonly ArrangePlace[], key: string): boolean {
  const serials = places.filter((p) => piKeyOf(p) === key).map((p) => parseSerial(p.piSerial));
  if (serials.some((n) => typeof n !== 'number')) return false;
  return (serials as number[]).sort((a, b) => a - b).every((n, i) => n === i + 1);
}

/** What stops each place from being saved, by order id — no entry for a place that can be. */
export function arrangeProblems(places: readonly ArrangePlace[]): Record<string, string> {
  const problems: Record<string, string> = {};
  const taken = new Map<string, string>();
  for (const place of places) {
    if (!referenceKey(place.customerName)) {
      problems[place.id] = 'Enter the customer name.';
      continue;
    }
    if (clean(place.customerName).length > ARRANGE_CUSTOMER_MAX) {
      problems[place.id] = 'Customer name is too long.';
      continue;
    }
    if (cleanPi(place.piNumber).length > ARRANGE_PI_MAX) {
      problems[place.id] = `${PI_LABEL} is too long.`;
      continue;
    }
    const key = piKeyOf(place);
    if (!key) continue;
    const serial = parseSerial(place.piSerial);
    if (serial === null) {
      problems[place.id] = 'Give its S.No. in the PI.';
      continue;
    }
    if (serial === 'invalid') {
      problems[place.id] = `S.No. is a whole number from 1 to ${MAX_PI_SERIAL}.`;
      continue;
    }
    const slot = `${key}\u0001${serial}`;
    const other = taken.get(slot);
    if (other) {
      const said = `S.No. ${serial} is given twice in ${cleanPi(place.piNumber)} — change one of them.`;
      problems[place.id] = said;
      problems[other] ??= said;
    } else {
      taken.set(slot, place.id);
    }
  }
  return problems;
}

/** A place as it is stored: trimmed, and no S.No. without a PI. */
export function storedPlace(place: ArrangePlace): { customerName: string; piNumber: string; piSerial: number | null } {
  const piNumber = cleanPi(place.piNumber);
  const serial = piNumber ? parseSerial(place.piSerial) : null;
  return { customerName: clean(place.customerName), piNumber, piSerial: typeof serial === 'number' ? serial : null };
}

/** Whether two places would store the same thing. */
export function samePlace(a: ArrangePlace, b: ArrangePlace): boolean {
  const x = storedPlace(a);
  const y = storedPlace(b);
  return x.customerName === y.customerName && x.piNumber === y.piNumber && x.piSerial === y.piSerial;
}

/** The orders whose place differs from what was read — all a save sends. */
export function changedPlaces(read: readonly ArrangePlace[], now: readonly ArrangePlace[]): ArrangePlace[] {
  const before = new Map(read.map((p) => [p.id, p]));
  return now.filter((p) => {
    const was = before.get(p.id);
    return !was || !samePlace(was, p);
  });
}

/**
 * What a save sends: each changed order's place, and the version it was read
 * at (its updated time) — an order changed by someone else since is refused,
 * never overwritten.
 */
export const arrangeRequestSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(64),
      version: z.string().min(1).max(40),
      customerName: z.string().max(400),
      piNumber: z.string().max(400),
      piSerial: z.string().max(20),
    }),
  )
  .max(5000);

export type ArrangeRequest = z.infer<typeof arrangeRequestSchema>;
