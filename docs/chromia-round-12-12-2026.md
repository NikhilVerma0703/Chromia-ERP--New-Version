# Chromia ERP — change round of 12 Dec 2026

The running record of this round's changes, in the order they were asked for.
Built on `6a00981` (the 07 Dec round's change 3, `main`), on branch `chromia-round-12-12-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | ORDERS: no S.No. column; the 5 latest completed orders first (by Actual Delivery Date), a gap of about two inches, then every other order, latest entry first — grouping kept; the Dashboard search and KPI lists keep S.No. | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: ORDERS — the latest completed orders first, no S.No.

#### Requirement (as given, condensed)

> Remove the S.No. column from the main Orders table, but keep S.No. in the Dashboard KPI drill-down tables and wherever else it is shown. Always show the 5 most recently dispatched (Order Completed) orders at the top of the Orders table, by their actual dispatch/completion date, the latest first — chosen by that date, not the entry date. Then a subtle gap of about 2 inches or a clear separator, then all remaining orders, latest entry first. No order twice or left out; the arrangement updates itself when an order is completed or dispatched or a new one is entered. Keep the Customer → PI/Reference Number → Design grouping, search, filters, editing, permissions and the tablet layout; no KPI changes.

#### What was there

- ORDERS (and every other Orders table: the Dashboard search's results, the four KPI lists) showed S.No. — the customer's number — and the orders grouped Customer → PI → designs, customers by their latest entry.
- The order's "completion date" is its **Actual Delivery Date** (a day); its status is Order Completed once it has one. No separate "dispatched at" time is stored.

#### Decisions taken (for the owner to confirm or change)

- **Which 5:** the orders (designs) whose own status is Order Completed — an Actual Delivery Date — with the latest dates. A design delivered while its PI still has a design pending counts: its own row reads Order Completed. On the same date, the one entered later comes first.
- **Grouped the same way on top:** Customer → PI → designs, under a green band "Latest 5 Completed Orders — by Actual Delivery Date, the latest first". Customers and PIs come in the order of their latest delivery; inside a PI, the latest delivered first.
- **A PI split between the two parts** (some designs among the latest 5, others not) heads its designs in both parts — each design is still shown exactly once. Likewise a customer.
- **The gap:** a light-grey band two CSS inches (192 px) high across the table, then a band "N Other Orders — the latest entry first", then the rest exactly as before (customers by their latest entry, designs by S.No. within the PI).
- **Fewer than 5 completed:** those. **None:** the table as before, without bands or gap. **Every shown order among the 5:** no gap.
- **Search by Design Name** in ORDERS: the same arrangement on the matches.
- **S.No. leaves ORDERS only**, for every login (the Chromia Operator's ORDERS too). The Dashboard search's results and the four KPI lists keep S.No. and their order; the Excel downloads, the KPIs and their counts are unchanged. The customer's brand bar moves onto its name.
- **Always current:** ORDERS is read fresh on every visit and after every save, so a delivery, a cleared delivery date or a new order moves the orders at once.
- **Arrange Orders' "How ORDERS will look"** still previews the grouping (Customer → PI → S.No.) without this split — unchanged.

#### Implemented

- `src/lib/chromia/orders.ts` — `latestCompletedFirst` (the latest completed, then the rest — each order in exactly one), `LATEST_COMPLETED_COUNT` = 5; `groupOrders` takes `inOrder` (a PI's designs as they come, not by S.No.).
- `src/app/chromia/orders/orders-table.tsx` — `serials` (the S.No. column, on by default) and `latestCompleted` (0 by default): the two parts, their bands and the gap; S.No. counted down the whole table.
- `src/app/chromia/orders/table-style.ts` — the bands' and the gap's styles.
- `src/app/chromia/orders/page.tsx` — ORDERS: `serials={false} latestCompleted={LATEST_COMPLETED_COUNT}`; the other two tables as before.
- Tests (`tests/chromia/orders.test.ts`): the 5 by delivery date not entry, the tie, the rest in entry order, every order once, a new delivery / a cleared date / a new order moving them, fewer than 5 and none, the grouping on top; ORDERS alone without S.No. and split, the parts in order, the 2-inch gap. Workflow: 5 steps on the test database — eight orders delivered on different days, one delivered today joining the top (the 6th dropping back), a delivery date cleared, a new order first of the rest, every order once in all of ORDERS; cleaned up.

#### Database

- None.

#### Verified

- **Browser** (test database, port 3003, tablet 768 × 1024; demo orders removed afterwards): ORDERS showed no S.No.; on top Demo Bharat Stone → BS/77 → Kashmir White (12 Dec), Demo Tiles → PI-2026-101 → Carrara White (11 Dec), Statuario (9 Dec), PI-2026-102 → Calacatta Gold, Crema Marfil (both 10 Dec, the later entered first); the 6th latest (7 Dec) below the 192 px gap, in "7 Other Orders", latest entry first. Marble Grey delivered today through its Edit form → at the top at once, Statuario back among the rest. Scrolled sideways, the bands' and groups' names stay in view. The Dashboard search ("demo") and the Completed Orders list kept S.No. 1, 2, 3 … and their order.
- **Tests:** typecheck clean; Vitest 779 in UTC and in IST; node tests 82; workflows 228 steps with the full audit after each; attendance 40 checks; audit 152 checks on the test database and 152 on the local one.

#### Main ERP notes

- Port the four files; no migration.
