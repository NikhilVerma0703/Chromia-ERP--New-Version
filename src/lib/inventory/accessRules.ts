// Finished-goods access rules — who may OPEN the module, who may only READ it,
// who may CHANGE it, and who may HAND THE VIEW GRANT OUT. Four questions, four
// functions, one file.
//
// PURE AND IMPORT-FREE, like lib/inventory/intakeRules.ts and lib/chromia/tier.ts,
// and for the same reason: `node --test` resolves neither the `@/` alias nor
// next-auth, so the rules that decide who sees finished goods have to live
// somewhere a test can import directly. tests/inventoryViewerAccess.test.ts is
// that test. The session-reading gates stay next door in ./access.ts, which
// calls currentUser() and therefore cannot sit here; that file imports AND
// re-exports every name below, so every existing
// `from "@/lib/inventory/access"` keeps working untouched. It is the same split
// lib/rbac.ts made with lib/roles.ts, and intakeGate.ts with intakeAccess.ts.
//
// THE MODULE IS AN OFFICE MODULE, AND THEN THERE IS THE VIEW GRANT.
// Finished goods belongs to the OFFICE branch: Finance and Accounts hold the
// slabs table, Commercial dispatches off it, Sales gets the Stock by Design
// summary and nothing else, and the shop floor and fabrication never see it at
// all. On 2026-09-14 the owner asked for "finished good's visibility for
// chromia@thepacific.group, gibin@thepacific.group (full visibility but no edit
// options)". Both of those logins are LINE_MANAGER on branches that are not
// OFFICE — CHROMIA and FABRICATION — so no role+branch pair means those two
// people and nobody else. scripts/0083-fg-view-grant.sql argues that at length
// and lands on a per-login boolean, users.fg_view, carried on the session as
// `fgView`. Read that file before changing anything here; it is the spec.
//
// THE GRANT ADDS, AND IT NEVER SUBTRACTS, AND IT ADDS ONLY TO READING.
// canWriteInventory() below does not mention fgView anywhere. That is not an
// omission, it is the whole shape of the answer. A login holding the flag and
// nothing else reads everything and writes nothing; a login that could already
// write — an ACCOUNTS user handed the flag as well, later, for whatever reason
// — keeps writing exactly as before, because the write rule never looks at the
// flag it would have to look at in order to take anything away.
//
// AND THE DIRECTION IS DELIBERATE AND FAIL-CLOSED. The write rule is the old
// rule under the old name, inventoryGate(). A route written next year and gated
// the way every other write route in this module is gated therefore refuses a
// viewer without its author ever having heard of any of this, and a read has to
// opt in by name. The inverse arrangement — leaving inventoryGate() as the
// permissive one and asking new writes to remember a stricter gate — would hand
// a viewer whatever the next author forgot. Do not invert it.

/** The office roles that own the module outright: the whole slabs table, the
 *  KPIs, the exports, and every action on them. */
export const INVENTORY_ROLES = new Set(["ADMIN", "FINANCE", "ACCOUNTS"]);
/** Sales: sees the inventory module but ONLY the Stock by Design summary. */
export const SUMMARY_ONLY_ROLES = new Set(["SALES"]);
/** Commercial (and its manager): sees ONLY the Slabs table; may dispatch (PI + customer + invoice).
 *  Sales (PI), COMMERCIAL_PI, sees the same Slabs table and nothing more, but
 *  READ ONLY: it is in SLABS_READ_ONLY_ROLES too, below. */
export const SLABS_ONLY_ROLES = new Set(["COMMERCIAL", "COMMERCIAL_MANAGER", "COMMERCIAL_PI"]);
/** Sales (PI) (24 Nov 2026: "show finished goods too for this login"): the
 *  Commercial desk's Slabs table, its slab detail and its Excel download, and
 *  NO write — no dispatch, status, move or edit. Kept out of
 *  hasOfficeInventoryAccess, which IS the write rule, and let in by
 *  canSeeInventoryModule on the Office branch, so inventoryGate() refuses it
 *  every write the way it refuses the view grant, and the page draws it
 *  read-only (`!canWriteInventory`). In SLABS_ONLY_ROLES as well, so every
 *  route that keeps the Commercial desk to the Slabs table keeps it there. */
export const SLABS_READ_ONLY_ROLES = new Set(["COMMERCIAL_PI"]);

/** The Chromia Incharge (scripts/0215): Finished Goods as an admin has it, and
 *  an admin's right NOWHERE ELSE (owner, 29 Dec 2026: "provide Gibin with the
 *  same Finished Good experience that the Main ERP Admin currently has"; and
 *  12 Dec 2026: "Do not grant global Admin or unrestricted access across other
 *  ERP modules to either Incharge role"). isFinishedGoodsAdmin below is the one
 *  place the two meet. The Chromia OPERATOR (role CHROMIA) is not in it, and no
 *  rule of this file lets it in: what it has is a page of its own, six filters
 *  and a slab's bay (operatorRules.ts). Spelled out here because this file
 *  imports nothing; plantAccess.ts CHROMIA_INCHARGE is the same word
 *  (tests/chromiaInchargeFinishedGoods.test.ts). */
export const FINISHED_GOODS_INCHARGE_ROLES = new Set(["CHROMIA_INCHARGE"]);

/** What these rules read off a login, and all they read. Structurally satisfied
 *  by the session user, by a users row and by the JWT alike — the same shape
 *  trick lib/roleContext.ts plays with GrantedContexts, and for the same reason:
 *  three callers holding three different objects can ask one question. */
export interface InventoryUser {
  role?: string | null;
  branch?: string | null;
  fgView?: boolean | null;
}

const roleOf = (user: unknown): string => String((user as InventoryUser | null | undefined)?.role ?? "");
const branchOf = (user: unknown): string => String((user as InventoryUser | null | undefined)?.branch ?? "");

/**
 * Whether this login carries the users.fg_view grant — "may look at finished
 * goods, whatever branch it is on, and may change nothing in it".
 *
 * STRICTLY `=== true`, and that is the only interesting line in the function. A
 * session minted before the column was threaded onto the token answers
 * `undefined` here, and `undefined` has to read as "no grant" rather than as
 * "unknown, let them in" — the whole column defaults to false in the database
 * for the same reason. The flag is granted to two people and asked about on
 * every render of the sidebar, so it must also be cheap and total: no database
 * call, no await, no failure mode.
 */
export function hasFgView(user: unknown): boolean {
  return (user as InventoryUser | null | undefined)?.fgView === true;
}

/** Is this the Chromia Incharge, whose Finished Goods comes from its ROLE — the
 *  role it is working in now: every caller passes the active role context, so
 *  a login that holds it as its second job has it in that job alone. */
export function isFinishedGoodsIncharge(user: unknown): boolean {
  return FINISHED_GOODS_INCHARGE_ROLES.has(roleOf(user));
}

/**
 * An admin INSIDE FINISHED GOODS: a real admin, and the Chromia Incharge.
 *
 * What every admin-only check of this module asks (approve stock, unapproved
 * stock, merge designs, edit a slab, a hold of other than 7 days, dispatch and
 * its invoice, the register's admin filters). It says nothing about any other
 * module: rbac.isAdmin() is untouched and still refuses the Chromia Incharge.
 */
export function isFinishedGoodsAdmin(user: unknown): boolean {
  return roleOf(user) === "ADMIN" || isFinishedGoodsIncharge(user);
}

/** Whether the Bay cell of the Slabs table is a list to pick from (owner, 29 Dec
 *  2026: the Chromia Incharge's logins only; no other role's, not even an
 *  admin's). It is about that cell alone: the pick is saved through
 *  /api/inventory/location like "Move to bay", whose own gate is unchanged. */
export function mayPickBay(user: unknown): boolean {
  return isFinishedGoodsIncharge(user);
}

/**
 * The rule exactly as it stood before the view grant existed: Admin anywhere,
 * otherwise an OFFICE-branch login holding one of the module's roles.
 *
 * Kept as its own named function rather than folded into its two callers
 * because it is the thing the grant is measured against. canWriteInventory()
 * is this and nothing else; canSeeInventoryModule() is this OR the flag; a test
 * that asserts the difference between them has something to point at.
 */
export function hasOfficeInventoryAccess(role: string, branch: string): boolean {
  if (role === "ADMIN") return true; // admins span every department
  if (SLABS_READ_ONLY_ROLES.has(role)) return false; // reads only: canSeeInventoryModule
  return branch === "OFFICE" && (INVENTORY_ROLES.has(role) || SUMMARY_ONLY_ROLES.has(role) || SLABS_ONLY_ROLES.has(role));
}

/**
 * May this login see the finished-goods module AT ALL — the question the nav,
 * the page and the Stock by Design summary ask.
 *
 * The widest of the three, and the only one Sales passes: the summary is the
 * surface Sales exists on. A viewer passes it too, which is right — the summary
 * is a read, and a viewer is meant to see everything a full office login sees.
 */
export function canSeeInventoryModule(user: unknown): boolean {
  return hasOfficeInventoryAccess(roleOf(user), branchOf(user)) || isFinishedGoodsIncharge(user) || hasFgView(user)
    || (branchOf(user) === "OFFICE" && SLABS_READ_ONLY_ROLES.has(roleOf(user)));
}

/**
 * May this login READ the slabs surface — the table, the KPIs, a slab's
 * detail, the filter vocabulary, the exports.
 *
 * The module rule minus Sales, who is summary-only and has been refused this
 * surface since long before the grant. That refusal is kept verbatim rather
 * than reconsidered: the grant was asked for two line managers, and widening
 * what SALES sees is a different decision with a different person to ask. A
 * SALES login that were handed fgView would therefore still be summary-only
 * here — which takes nothing away from it, since it never had this surface.
 */
export function canReadInventory(user: unknown): boolean {
  if (SUMMARY_ONLY_ROLES.has(roleOf(user))) return false;
  return canSeeInventoryModule(user);
}

/**
 * May this login CHANGE finished goods — approve stock, merge a design,
 * dispatch, move a slab, edit one, set a status.
 *
 * The office role+branch test, minus Sales, and since 29 Dec 2026 the Chromia
 * Incharge (isFinishedGoodsIncharge). fgView is absent on purpose and must stay
 * absent. See the head of this file.
 */
export function canWriteInventory(user: unknown): boolean {
  const role = roleOf(user);
  if (SUMMARY_ONLY_ROLES.has(role)) return false;
  return hasOfficeInventoryAccess(role, branchOf(user)) || isFinishedGoodsIncharge(user);
}

/**
 * May THIS login download the Slabs search as Excel (/api/inventory/export).
 *
 * Admin, and the Commercial roles that see only the Slabs table (owner,
 * 13 Oct 2026: "give download filtered excel button in finished goods slabs tab
 * for commercial email id user" — mis.pespl@, the Commercial Manager). Then
 * the view grant, the same day: gibin@ (Fabrication and Chromia manager) reads
 * the Slabs table through users.fg_view and the owner asked for him to have
 * the download too. The grant still adds only to READING — a spreadsheet of
 * the rows the table already shows is a read — and a SALES login handed the
 * flag stays summary-only here, as canReadInventory keeps it. Not Finance or
 * Accounts, not Sales: for them the export stays admin's, as it always was.
 *
 * The sheet is the rows the table shows, under the same filters. Unapproved
 * stock is still admin's alone: the route honours ?pending=1 only for an admin,
 * exactly as the list route does, so the spreadsheet can never show a
 * Commercial login or a viewer a slab its own table withholds.
 */
export function mayExportSlabs(user: unknown): boolean {
  const role = roleOf(user);
  return isFinishedGoodsAdmin(user) || SLABS_ONLY_ROLES.has(role) || (hasFgView(user) && canReadInventory(user));
}

/**
 * May THIS admin hand the view grant to — or take it back from — a login on
 * THAT branch. The question Users & Roles asks before it draws the control, and
 * the question the server action asks again before it writes.
 *
 * IT IS HERE, WITH THE OTHER RULES ABOUT THIS GRANT, AND IT TAKES TWO STRINGS.
 * Every other rule in this file reads a login and answers what that login may
 * do; this one reads the admin and the target and answers whether the grant may
 * MOVE. Keeping it next door means the flag's whole life — who may hold it, what
 * holding it buys, and who may issue it — is one file to read, and the screen
 * and the server action import the same sentence rather than writing it twice
 * and drifting. Two plain strings because nothing per-login is needed to answer
 * it: this is not the hasInventoryAccess trap, where a (role, branch) pair could
 * not carry the flag being asked about.
 *
 * ADMIN ONLY, and that is narrower than the screen's ordinary rule on purpose.
 * canManageTarget() in admin/users/actions.ts lets anybody manage the ranks
 * below their own inside their own department, which is right for a password
 * reset and wrong for this: finished goods is an OFFICE module, and a shop-floor
 * LINE_MANAGER handing it to their own INCHARGEs would widen an OFFICE module
 * from the shop floor, one grant at a time, without an admin ever seeing it. The
 * owner named two people. An admin can see every department at once and is the
 * only role that can answer "who else holds this" honestly, so an admin is who
 * issues it.
 *
 * INTERNATIONAL SALES IS REFUSED, the same way setAltContext refuses it and for
 * a related reason: those logins have their own duty model, seven of their route
 * handlers judge a request by the RAW session rather than currentUser(), and a
 * sales duty that also read finished goods would be a decision about the sales
 * department taken on the users screen. SALES-role logins would fail
 * canReadInventory() anyway (they are summary-only), but REPORTING_MANAGER and
 * SALES_ADMIN ride on LINE_MANAGER and would not — so the refusal is made here,
 * where it is visible, rather than left to a role table to enforce by accident.
 *
 * This gate is about MOVING the grant, never about honouring one. A grant made
 * before this rule existed — by hand, in SQL, which is how the first two were
 * made — is read by hasFgView() exactly as it always was.
 */
export function mayGrantFgView(
  adminRole: string | null | undefined,
  targetBranch: string | null | undefined,
): boolean {
  if (String(adminRole ?? "") !== "ADMIN") return false;
  if (String(targetBranch ?? "") === "INTERNATIONAL_SALES") return false;
  return true;
}

/**
 * WHOSE A SLAB IS, KEPT FROM A LOGIN WHOSE CLIENTS ARE ASSIGNED.
 *
 * Sales (PI) sees only the clients assigned to it (lib/commercial/
 * client-scope-rules.ts; 24 Nov 2026: "not all client should be visible"). A
 * finished slab names its customer and its PI as free text (reserved_for_pi,
 * customer, and the dispatch invoice's pi and customer), which no client id
 * ties to the assignment, so the login is shown the stock and not whose it
 * is: the two columns read empty, the two filters on them are ignored (a
 * filter on a hidden column answers whether a customer holds stock), the
 * slab's history (whose lines name the PI and the customer) and its dispatch
 * invoice are not sent, and the filter lists offer no PI or customer.
 */
export function hidesSlabCustomers(user: unknown): boolean {
  return SLABS_READ_ONLY_ROLES.has(roleOf(user));
}
/** The search parameters that filter on whose a slab is (lib/inventory/searchWhere). */
export const SLAB_CUSTOMER_PARAMS: readonly string[] = ["pi", "customer"];
/** The search, less its PI and customer filters (a copy: the request's own is left alone). */
export function withoutSlabCustomerParams(sp: URLSearchParams): URLSearchParams {
  return new URLSearchParams([...sp].filter(([k]) => !SLAB_CUSTOMER_PARAMS.includes(k)));
}
/** A slab row with its customer, its PI and its free-text notes emptied (a
 *  note is typed by a person and can name the customer). */
export function withoutSlabCustomer<T extends Record<string, unknown>>(row: T): T {
  return { ...row, customer: null, reservedForPi: null, notes: null };
}
