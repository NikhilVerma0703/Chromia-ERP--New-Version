# Chromia ERP — change round of 30 Nov 2026

The running record of this round's changes, in the order they were asked for.
Built on `main` at `62da6da` (the 21 Nov round), on branch `chromia-round-30-11-2026`,
one commit per change.

## Status

| # | Change | State |
|---|--------|-------|
| 1 | Recalibration and Trimming Dashboards: Search by Slab Number in the 8 Current Status KPI drill-downs | Done |

Each change has the same headings as the earlier rounds' notes.

---

### Change #1: Slab Number Search in Recalibration & Trimming KPI Drill-Down

#### Requirement (as given)

> Add a Slab Number search option inside the slab lists opened by clicking any of the 4 Current Status KPI cards in both the Recalibration and Trimming Dashboards. Apply this to all 8 KPI drill-down views (4 Recalibration + 4 Trimming). Add a clearly visible Search by Slab Number field in each drill-down view. Allow users to enter a complete or partial Slab Number and instantly filter the displayed records. Ensure search works within the selected KPI's results only, without displaying slabs from other categories. Provide a Clear Search option to restore the complete list for that KPI. Keep the existing KPI calculations, drill-down functionality, table columns, and other features unchanged. Example: if the Received from Trimming KPI contains 108 slabs, users should be able to search for a particular Slab Number and quickly find the exact slab they need to print. Expected: all 8 Current Status KPI drill-down views support fast, accurate Slab Number searching without affecting existing functionality.

#### How the drill-downs work (analysed first)

- A KPI card is a link that puts `?view=<card>` in the URL; the page's Records table (Recalibration Records / Trimming Records) then shows exactly that card's rows (`boardRows` / `trimBoardRows`) — a card's number is always its row count.
- **Recalibration Records is paged, 100 rows a page** (CHR-10). A search that only hid rows already in the browser would miss a slab on page 2 — which is exactly the 108-slab case in the requirement. So the search has to narrow the card's rows on the server, before the page is cut.
- Both pages already have **Find a Slab** (five fields, Apply Filters) above the table. It stays as it is; this search is a separate, quicker control inside the opened card.

#### Decisions taken (for the owner to confirm or change)

- **Where:** a "Search by Slab Number" band at the top of the Records card, shown only while one of the four **Current Status** cards is open (Ready / Sent / Received / Available, on each Dashboard). The Overall Status cards and the unfiltered list are unchanged, as asked.
- **Instant:** the list narrows as the number is typed (0.3 s after the last key), or at once on Enter, without reloading the page; the field keeps the cursor. Underneath it is a GET form, so Enter still searches without JavaScript.
- **Full or partial, capitals or not:** a slab number containing what was typed — the same "contains" Find a Slab's Slab Number uses (`730002` finds that slab; `73002` finds 730020–730029; `demo` finds DEMO-20521).
- **That card's rows only:** the search can only remove rows from the card's own list, so a slab of another card is never shown; searching inside Sent for Recalibration for a slab that is in Received shows "No slab in Sent for Recalibration matches “…”." On Recalibration it covers every page of the card, and Previous / Next keep it.
- **Clear Search** empties the field and shows the card's whole list again (disabled when there is nothing to clear). **Choosing another card, or closing the card, starts unsearched.** Applying Find a Slab also starts the card unsearched; Find a Slab's own fields and the card stay as they were when searching.
- **Nothing else moves:** the eight KPIs, their definitions, the card links, the table columns, Find a Slab, Edit / Delete and paging are unchanged. The search is not counted as a Find a Slab field; the count pill reads "· filtered" while a search narrows the list, and the band says "3 of 108 slabs in Received from Recalibration match “…”".
- The search travels in the URL as `slabSearch` (beside `view`), so a searched list can be refreshed or bookmarked; it is ignored unless a Current Status card is chosen.

#### Implemented

- `src/lib/chromia/kpi-slab-search.ts` (new, pure) — `parseSlabSearch`, `matchesSlabSearch`, `searchBySlabNo`, `SLAB_SEARCH_PARAM`.
- `src/lib/chromia/recalibration-board.ts`, `src/lib/chromia/trimming-board.ts` — `slabSearch` in the filters (kept only with a Current card), carried by `buildBoardQuery` / `buildTrimQuery`; `isCurrentView` / `isTrimCurrentView`; `BoardSlab.slabNo`.
- `src/lib/chromia/server/repositories/recalibration-flow-repository.ts` — the card's rows narrowed before paging; `inView` (the card's rows before the search).
- `src/lib/chromia/server/repositories/trimming-repository.ts` — the same for Trimming Records.
- `src/components/chromia/ui/kpi-slab-search.tsx` (new, client) — the band: field, Clear Search, the live count.
- `src/app/chromia/recalibrations/page.tsx`, `src/app/chromia/trimming/page.tsx` — the band in the four Current cards' lists; a card link clears the search; Find a Slab is not remounted by a search.
- `tests/chromia/kpi-slab-search.test.ts` (new) — the rule, the four cards on each board, "only that card's rows" with 108 slabs, KPIs untouched, and the pages' wiring.
- `scripts/workflow/chromia-workflows.ts` — two steps on the test database.

#### Database

None.

#### Verified

- **In the browser (test database, 122 demo slabs entered through the app's own actions, removed afterwards — the database is back to 8 slabs, 2 trips, 0 trimming records, audit 84/84):**
  - Recalibration · Received from Recalibration, 108 slabs over two pages: typing `73002` narrowed the list to 730020–730029 while typing ("10 of 108 … match"), the cursor stayed in the field; `730000` — row 108, on page 2 unsearched — was found alone on page 1, no pager, all eight KPI cards unchanged.
  - Clicking Sent for Recalibration opened it unsearched; `730000` there found nothing ("No slab in Sent for Recalibration matches “730000”."); Clear Search showed its three slabs again and returned the cursor to the field.
  - Ready (`731002` → 1 of 3), Available (`73010` → 730100–730107, 8 of 108); `73` in Received matched all 108 and Next kept the search on page 2.
  - Trimming · Received from Trimming: `0003` + Enter → 740003, 1 of 4, KPIs unchanged; Ready (`741002`), Sent (`42` → both), Available (`740001`); `740003` inside Ready found nothing.
  - An Overall card with a search in the URL shows no band and its full list (Total Slabs Received from Recalibration 110, two pages); still one table on Trimming.
  - Phone width (375 px): the band stacks — field, Clear Search, count. No console errors.
- **Workflow (test database):** a slab graded C → Recalibration is found in Ready by its number in lower case, on page 1 at one row a page, out of the whole card, with the KPIs as they were; a part of its number finds it; Sent finds nothing; an Overall card ignores the search; Clear Search gives the whole card. On Trimming, the slab out on its 2nd trimming is found in Sent for Trimming and not in Ready.
- **Tests:** typecheck clean; Vitest 644 (UTC and IST); node tests 81; workflows 100 steps; attendance 40; audit 84 checks (test and local databases); production build.

#### Main ERP notes

- Port the files above; no schema change, no standalone-only code. The two boards' filter types gain `slabSearch`, so any other caller of `parseBoardFilters` / `parseTrimFilters` in Pacific-ERP keeps working unchanged (it parses to `''`).
