import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState, PageHeader, type Tone } from '@/components/chromia/ui';
import { dataTable, SectionCard } from '@/components/chromia/ui/form';
import {
  BoardKpiHead,
  boardCount,
  boardCta,
  boardGroup,
  boardGroupAbout,
  boardGroupHead,
  boardGroupHeading,
  boardHint,
  boardTileLink,
  boardValue,
  type BoardIconName,
} from '@/components/chromia/ui/kpi-board';
import { KpiSlabSearch } from '@/components/chromia/ui/kpi-slab-search';
import { SlabActions } from '@/components/chromia/ui/delete-slab-button';
import { DispositionBadge, GradeBadge } from '@/components/chromia/ui/status';
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import { parsePage, RECALIBRATION_PAGE_SIZE } from '@/lib/chromia/list-limits';
import { PLANT_TIME_ZONE, toPlantDateInput } from '@/lib/chromia/plant-time';
import { isSentToView, SENT_TO_BY_VIEW } from '@/lib/chromia/recalibration-sent-to';
import {
  BOARD_VIEW_LABELS,
  buildBoardQuery,
  CURRENT_VIEWS,
  OVERALL_VIEWS,
  hasBoardFilters,
  sentToPositionOf,
  isCurrentView,
  parseBoardFilters,
  type BoardView,
} from '@/lib/chromia/recalibration-board';
import { ordinal, stageOf } from '@/lib/chromia/recalibration-flow';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';
import { manualRemark } from '@/lib/chromia/slab-remarks';
import { boardFilterOptions, loadRecalibrationBoard } from '@/lib/chromia/server/repositories/recalibration-flow-repository';
import { requirePageUser } from '@/lib/pageUser';

import { RecalibrationFindASlab } from './find-a-slab';
import { RejectedSlabsTable } from './rejected-table';
import { SentToForm } from './sent-to-form';
import { chromiaCanDeleteSlab } from '@/lib/chromia/access';

export const metadata: Metadata = { title: 'Recalibration' };
export const dynamic = 'force-dynamic';

const dateFmt = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric', timeZone: PLANT_TIME_ZONE, });

const { th, td, tdMuted, tdNum } = dataTable;

const STAGE_CLASS: Record<string, string> = {
  AWAITING_SEND: 'text-status-recalibration font-semibold',
  OUT: 'text-status-hold font-semibold',
  RETURNED: 'text-status-active font-semibold',
  IN_PRODUCTION: 'text-status-active font-medium',
  CLEARED: 'text-status-done font-medium',
  WRITTEN_OFF: 'text-status-waste font-semibold',
  REJECTED: 'text-status-rejected font-semibold',
};

const CARD_TONE: Record<BoardView, Tone> = {
  recalibrated: 'recalibration',
  sent: 'hold',
  received: 'active',
  pending: 'waste',
  ready: 'recalibration',
  out: 'hold',
  returned: 'active',
  available: 'done',
  rejected: 'rejected',
};

/** Each card's icon on the dark band (21 Dec 2026) — shown on the four-a-row cards; the row of five goes without. */
const CARD_ICON: Record<BoardView, BoardIconName> = {
  recalibrated: 'recal',
  sent: 'send',
  received: 'receive',
  pending: 'hourglass',
  ready: 'clipboard',
  out: 'truck',
  returned: 'inbox',
  available: 'package',
  rejected: 'xCircle',
};

/** What each card counts, under its number. */
const CARD_HINT: Record<BoardView, string> = {
  recalibrated: 'every slab ever sent to recalibration, each once',
  sent: 'every send, repeat attempts included',
  received: 'every receipt, repeat attempts included',
  pending: 'sends not yet received (Sent − Received)',
  ready: 'slabs waiting to be sent — any attempt',
  out: 'slabs out now, awaiting receipt',
  returned: 'back from recalibration, QC not done yet — reprinted or not',
  available: 'received slabs not yet reprinted',
  rejected: 'slabs rejected after recalibration, not yet reprinted',
};

/**
 * Recalibration (rebuilt 27 Oct 2026) — every slab QC sent to recalibration
 * (Grade C → Recalibration), with every trip it has made.
 *
 * EXACTLY THREE SECTIONS, IN THIS ORDER:
 *
 *   Dashboard            OVERALL STATUS — four counts of events, repeat attempts
 *                        included; CURRENT STATUS — four counts of slabs where
 *                        they are now, each slab once (19 Nov 2026). Every card
 *                        a link that turns the table to exactly its own rows
 *                        (lib/chromia/recalibration-board.ts says how it counts);
 *   Find a Slab          Production Date, Batch, Slab, Material, Design;
 *   Recalibration Records  the fourteen columns, a page at a time (CHR-10).
 *                        A Current Status card's list opens with Search by
 *                        Slab Number (30 Nov 2026), which narrows that card's
 *                        rows only — every page of them.
 *
 * The Slab No. is bold and highlighted: it is what the in-charge clicks, over
 * and over, to open the slab's one form — Send and Receive, Update Slab
 * Details, QC Report — at /chromia/recalibrations/<slab>.
 *
 * Current Status is the slab's one Current Status (currentStatusOf, change 5) —
 * where it is now, derived from its status, trips and trimming record.
 */
export default async function RecalibrationsPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const user = await requirePageUser();
  // Delete is every Chromia login's but the Chromia Operator's (the owner,
  // 19 Nov 2026); the delete action asks the same rule (requireChromiaDeleter).
  const canDelete = chromiaCanDeleteSlab(user);
  const params = await searchParams;
  const filters = parseBoardFilters(params);
  const filtered = hasBoardFilters(filters);

  const [board, options] = await Promise.all([
    loadRecalibrationBoard(filters, { page: parsePage(params.page), pageSize: RECALIBRATION_PAGE_SIZE }),
    boardFilterOptions(),
  ]);
  const { kpis, rows } = board;

  // The card's rows, in Recalibration Records below — a second click shows every slab again.
  // Another card (or none) starts unsearched.
  const cardHref = (view: BoardView) =>
    `${APP_ROUTES.recalibrations}?${buildBoardQuery(filters, { view: filters.view === view ? '' : view, slabSearch: '' })}${filters.view === view ? '' : '#records'}`;
  const pageHref = (page: number) => `${APP_ROUTES.recalibrations}?${buildBoardQuery(filters, { page: String(page) })}`;
  const shown = filters.view ? BOARD_VIEW_LABELS[filters.view] : 'All recalibration slabs';
  // Search by Slab Number (30 Nov 2026): in a Current Status card's list only.
  const searchView = isCurrentView(filters.view) ? filters.view : null;
  const empty = filters.slabSearch
    ? `No slab in ${shown} matches “${filters.slabSearch}”.`
    : filtered || filters.view
      ? 'No slab matches.'
      : 'No slab has been sent to recalibration yet.';
  // SENT TO (1 Dec 2026): Ready for Recalibration and Received from Recalibration only.
  const sentToView = isSentToView(filters.view) ? filters.view : null;
  const today = toPlantDateInput(new Date());
  // A rejected slab opens on Slab Entry, filled in — to be reprinted or given a new QC Report (1 Dec 2026).
  const slabEntryHref = (slabId: string) =>
    `${APP_ROUTES.operator}?slab=${encodeURIComponent(slabId)}&edit=1&back=${encodeURIComponent(`${APP_ROUTES.recalibrations}?view=rejected`)}`;

  return (
    <>
      <PageHeader
        title="Recalibration"
        description={`${kpis.ready} ready to send · ${kpis.out} out at recalibration`}
      />

      {/* ------------------------------------------------------ Dashboard --- */}
      {/* The dark band (21 Dec 2026, the owner's pick of the samples, B): each status its own panel. */}
      <div className="mb-6">
        <SectionCard title="Dashboard" variant="board">
          {(
            [
              ['OVERALL STATUS', 'All recalibration from the beginning — Total Recalibrated counts each slab once; Sent, Received and Pending count every send and receipt (a slab sent twice counts twice).', OVERALL_VIEWS],
              ['CURRENT STATUS', 'Where each slab is now — each slab in one card; Available is the part of Received not yet reprinted.', CURRENT_VIEWS],
            ] as const
          ).map(([heading, about, views], i) => (
            <section key={heading} aria-labelledby={`recal-${i}`} className={`${boardGroup} ${i === 0 ? 'mb-4' : ''}`}>
              <div className={boardGroupHead}>
                <h3 id={`recal-${i}`} className={boardGroupHeading}>
                  {heading}
                </h3>
                <p className={boardGroupAbout}>{about}</p>
              </div>
              {/* Five Current Status cards in one row (Rejected Slabs, 1 Dec 2026): a little narrower and tighter. */}
              <div className={views.length > 4 ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-5' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4'}>
                {views.map((view) => {
                  const active = filters.view === view;
                  const slabs = (CURRENT_VIEWS as readonly string[]).includes(view);
                  return (
                    <Link
                      key={view}
                      href={cardHref(view)}
                      aria-current={active ? 'true' : undefined}
                      data-kpi={view}
                      title={active ? 'Showing these — click again to show every slab' : `Show ${BOARD_VIEW_LABELS[view].toLowerCase()} in the table`}
                      className={boardTileLink(active, views.length > 4)}
                    >
                      <BoardKpiHead label={BOARD_VIEW_LABELS[view]} tone={CARD_TONE[view]} icon={CARD_ICON[view]} compact={views.length > 4} />
                      <p className={boardValue(kpis[view] === 0)}>{boardCount(kpis[view])}</p>
                      <p className={boardHint}>{CARD_HINT[view]}</p>
                      <p className={boardCta}>
                        {active ? 'Shown below · click to show all' : slabs ? 'Click to View Slabs' : 'Click to view'}
                        {active ? null : <span aria-hidden="true"> →</span>}
                      </p>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </SectionCard>
      </div>

      {/* ---------------------------------------------------- Find a Slab --- */}
      <div className="mb-6">
        <RecalibrationFindASlab
          key={buildBoardQuery(filters, { slabSearch: '' })}
          options={options}
          values={{
            productionDate: filters.productionDate,
            batchNo: filters.batchNo,
            slabNo: filters.slabNo,
            baseMaterial: filters.baseMaterial,
            fileName: filters.fileName,
            view: filters.view ?? '',
          }}
        />
      </div>

      {/* ------------------------------------------ Recalibration Records --- */}
      <div id="records" className="scroll-mt-6">
      <SectionCard
        title="Recalibration Records"
        accent="grade"
        padded={rows.length === 0 && !searchView}
        actions={
          <span className="border-line surface text-muted rounded-full border px-3 py-1 text-xs font-medium">
            {shown}: <span className="text-foreground font-semibold tabular-nums">{board.total}</span>
            {filtered || filters.slabSearch ? ' · filtered' : ''}
          </span>
        }
      >
        {searchView ? (
          <KpiSlabSearch
            key={searchView}
            action={APP_ROUTES.recalibrations}
            query={buildBoardQuery(filters, { slabSearch: '' })}
            value={filters.slabSearch}
            cardLabel={BOARD_VIEW_LABELS[searchView]}
            shown={board.total}
            total={board.inView}
          />
        ) : null}
        {rows.length === 0 ? (
          searchView ? (
            <div className="py-6 pr-6 pl-7">
              <EmptyState>{empty}</EmptyState>
            </div>
          ) : (
            <EmptyState>{empty}</EmptyState>
          )
        ) : filters.view === 'rejected' ? (
          // Rejected Slabs (1 Dec 2026): their own thirteen columns, in this card.
          <>
            <RejectedSlabsTable rows={rows} canDelete={canDelete} slabEntryHref={slabEntryHref} />
            {board.pages > 1 ? <PageNav page={board.page} pages={board.pages} href={pageHref} /> : null}
          </>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className={dataTable.root}>
                <thead className={dataTable.head}>
                  <tr>
                    <th className={th}>Production Date</th>
                    <th className={th}>Batch No.</th>
                    <th className={th}>Slab No.</th>
                    <th className={th}>Base Material / Slab Name</th>
                    <th className={th}>File Name / Planned Design</th>
                    <th className={`${th} text-right`}>Thickness (cm)</th>
                    <th className={th}>Grade</th>
                    <th className={th}>Slab Outcome</th>
                    <th className={th}>Reason for Recalibration</th>
                    <th className={th}>Slab Remarks</th>
                    <th className={`${th} text-right`}>Attempt Number</th>
                    <th className={th}>Sent Date</th>
                    <th className={th}>Received Date</th>
                    <th className={th}>Current Status</th>
                    {/* SENT TO (1 Dec 2026): Ready for Recalibration and Received from Recalibration. */}
                    {sentToView ? <th className={th}>Sent To</th> : null}
                    <th className={`${th} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} className={dataTable.row}>
                      <td className={`${td} whitespace-nowrap`}>{dateFmt.format(row.receivedDate)}</td>
                      <td className={`${tdMuted} font-mono`}>{row.batchNo}</td>
                      <td className={td}>
                        <Link
                          href={`${APP_ROUTES.recalibrations}/${row.slabId}`}
                          title="Open this slab — send, receive, update and grade it"
                          className="bg-brand-50 text-brand-800 hover:bg-brand-100 border-brand-200 inline-flex rounded-md border px-2 py-1 font-mono text-[15px] font-bold underline-offset-4 hover:underline"
                        >
                          {row.slabNo}
                        </Link>
                      </td>
                      <td className={td}>{row.baseMaterial}</td>
                      <td className={tdMuted}>{row.designFileName ?? '—'}</td>
                      <td className={`${tdNum} text-right`}>{row.thicknessCm === null ? '—' : row.thicknessCm}</td>
                      <td className={td}>{row.grade ? <GradeBadge grade={row.grade as never} /> : <span className="text-muted">—</span>}</td>
                      <td className={td}>
                        {row.disposition ? <DispositionBadge disposition={row.disposition as never} /> : <span className="text-muted">In Processing</span>}
                      </td>
                      <td className={td}>{row.reason ?? <span className="text-muted">—</span>}</td>
                      <td className={`${td} max-w-[14rem]`}>{manualRemark(row.remarks, row.disposition) ?? <span className="text-muted">—</span>}</td>
                      <td className={`${tdNum} text-right`}>{row.attemptNumber ? ordinal(row.attemptNumber) : '—'}</td>
                      <td className={`${tdMuted} whitespace-nowrap`}>{row.sentDate ? dateFmt.format(row.sentDate) : '—'}</td>
                      <td className={`${tdMuted} whitespace-nowrap`}>{row.tripReceivedDate ? dateFmt.format(row.tripReceivedDate) : '—'}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        <span className={STAGE_CLASS[stageOf(row.state)] ?? ''}>{row.current.label}</span>
                      </td>
                      {sentToView && sentToPositionOf(row.state) !== sentToView ? (
                        // A reprinted slab awaiting its QC is in Received too (change 5): its QC, not SENT TO, moves it.
                        <td className={`${tdMuted} min-w-[31rem]`}>—</td>
                      ) : sentToView ? (
                        <td className={`${td} min-w-[31rem]`}>
                          <SentToForm
                            slabId={row.slabId}
                            slabNo={row.slabNo}
                            options={SENT_TO_BY_VIEW[sentToView]}
                            today={today}
                            // From the day QC sent it to recalibration (Ready), or the day it came back (Received).
                            earliest={
                              sentToView === 'ready'
                                ? row.tripCreatedAt ? toPlantDateInput(row.tripCreatedAt) : null
                                : row.tripReceivedDate ? toPlantDateInput(row.tripReceivedDate) : null
                            }
                          />
                        </td>
                      ) : null}
                      <td className={`${td} text-right`}>
                        <SlabActions editHref={`${APP_ROUTES.recalibrations}/${row.slabId}`} slabId={row.slabId} slabNo={row.slabNo} canDelete={canDelete} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {board.pages > 1 ? <PageNav page={board.page} pages={board.pages} href={pageHref} /> : null}
          </>
        )}
      </SectionCard>
      </div>
    </>
  );
}

const pageButton =
  'border-line surface hover:border-line-strong inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium transition-colors hover:bg-[var(--surface-muted)]';

/** Previous / Next under the list — the same control Slab Records pages with. */
function PageNav({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  return (
    <nav className="border-line surface-muted flex items-center justify-between border-t px-5 py-3.5 text-sm">
      <span className="text-muted">
        Page <span className="text-foreground font-medium">{page}</span> of {pages}
      </span>
      <span className="flex gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={pageButton}>
            Previous
          </Link>
        ) : null}
        {page < pages ? (
          <Link href={href(page + 1)} className={pageButton}>
            Next
          </Link>
        ) : null}
      </span>
    </nav>
  );
}
