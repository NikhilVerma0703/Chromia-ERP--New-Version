import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState, PageHeader, Stat } from '@/components/chromia/ui';
import { countPill, dataTable, pageNav, SectionCard } from '@/components/chromia/ui/form';
import { GradeBadge } from '@/components/chromia/ui/status';
import { SlabActions } from '@/components/chromia/ui/delete-slab-button';
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import {
  buildDispatchedQuery,
  DISPATCHED_PAGE_SIZE,
  dispatchedPageQuery,
  dispatchMonthOptions,
  hasDispatchedFilters,
  monthLabel,
  parseDispatchedFilters,
} from '@/lib/chromia/dispatched-filters';
import { PLANT_TIME_ZONE, toPlantDateInput } from '@/lib/chromia/plant-time';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';
import { manualRemark } from '@/lib/chromia/slab-remarks';
import { loadDispatchedPage } from '@/lib/chromia/server/repositories/dispatch-repository';
import { requirePageUser } from '@/lib/pageUser';

import { AlterFromDispatchedForm } from './alter-from-dispatched-form';
import { DispatchedFindASlab } from './find-a-slab';
import { chromiaCanDeleteSlab } from '@/lib/chromia/access';

export const metadata: Metadata = { title: 'Dispatched' };
export const dynamic = 'force-dynamic';

const dateFmt = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric', timeZone: PLANT_TIME_ZONE, });

const { th, td, tdMuted, tdNum } = dataTable;

/** Previous / Next — the same buttons as Slab Records' pages. */
const pageButton =
  'border-line surface hover:border-line-strong inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium transition-colors hover:bg-[var(--surface-muted)]';

/**
 * Dispatched (was Dispatch; renamed 27 Oct 2026).
 *
 * A record of every slab that has left the plant by dispatch. Slabs are
 * dispatched from the
 * Stockyard (Stock Outcome → Dispatch); the old Awaiting dispatch queue went
 * into the Stockyard with migration 0005.
 *
 * THREE SECTIONS, IN THIS ORDER:
 *
 *   Dashboard        Total Dispatched Slabs, Current Month and Previous Month,
 *                    by DISPATCH date on the plant calendar — never filtered;
 *   Find a Slab      Dispatch Date and Dispatch Date Range, Batch, Slab Number,
 *                    Material and Design, alone or together
 *                    (lib/chromia/dispatched-filters);
 *   Dispatched Slabs every dispatched slab, newest dispatch first — all of them
 *                    until a filter narrows it, so its count with no filter is
 *                    Total Dispatched Slabs (dispatch-repository counts both).
 *
 * Dispatch Date is the dispatch record's own date: the one chosen when the
 * slab was sent. The Production Date beside it is the slab's, unchanged.
 *
 * ALTER FROM DISPATCHED (change 12, 8 Nov 2026): each row can move its slab
 * back — In Stock or Recalibration, on a date — and leaves this table as it
 * does (alterFromDispatched). Action: Edit (the Dispatched Edit form: the
 * slab's details and the same move) and the global Delete.
 */
export default async function DispatchedPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePageUser();
  // Delete is every Chromia login's but the Chromia Operator's (the owner,
  // 19 Nov 2026); the delete action asks the same rule (requireChromiaDeleter).
  const canDelete = chromiaCanDeleteSlab(user);
  const filters = parseDispatchedFilters(await searchParams);
  const filtered = hasDispatchedFilters(filters);
  const now = new Date();

  // ONE LOAD, ONE PAGE OF ROWS (19 Nov 2026, the navigation fix). The table
  // drew every slab ever dispatched, each with its own form, so a click on
  // Dispatched waited for megabytes that grew with every dispatch. It now draws
  // 25 rows a page, as Slab Records does; the count beside the title, the KPIs
  // and the filters are unchanged (dispatch-repository loadDispatchedPage).
  const { kpis, options, slabs, total, page, pages, from } = await loadDispatchedPage(filters, DISPATCHED_PAGE_SIZE, now);
  const pageHref = (n: number) => {
    const query = dispatchedPageQuery(filters, n);
    return query ? `${APP_ROUTES.dispatch}?${query}` : APP_ROUTES.dispatch;
  };

  const thisMonth = toPlantDateInput(now).slice(0, 7);
  const months = dispatchMonthOptions(now);

  return (
    <>
      {/* ------------------------------------------------------ Dashboard --- */}
      {/* The KPI section (21 Dec 2026): the page's own light card, its tiles in one anatomy (kpi-board.tsx). */}
      <div className="mb-6">
        <SectionCard
          title="Dashboard"
          variant="board"
          heading={
            <PageHeader
              title="Dispatched"
              description={`${kpis.total} ${kpis.total === 1 ? 'slab' : 'slabs'} dispatched to date`}
            />
          }
        >
          <div className="kpi-grid" data-cols="3">
            <Stat label="Total Dispatched Slabs" value={kpis.total} hint="All dispatched to date" tone="done" board icon="truck" />
            <Stat
              label="Current Month Dispatched Slabs"
              value={kpis.currentMonth}
              hint={monthLabel(thisMonth)}
              tone="done"
              board
              icon="calendar"
            />
            <Stat
              label="Previous Month Dispatched Slabs"
              value={kpis.previousMonth}
              hint={monthLabel(months[1] ?? thisMonth)}
              tone="done"
              board
              icon="calendarPrev"
            />
          </div>
        </SectionCard>
      </div>

      {/* ---------------------------------------------------- Find a Slab --- */}
      <div className="mb-6">
        <DispatchedFindASlab
          key={buildDispatchedQuery(filters)}
          values={{
            dispatchDate: filters.dispatchDate,
            range: filters.range ?? '',
            month: filters.month,
            from: filters.from,
            to: filters.to,
            batchNo: filters.batchNo,
            slabNo: filters.slabNo,
            baseMaterial: filters.baseMaterial,
            fileName: filters.fileName,
          }}
          options={{
            ...options,
            months: months.map((value) => ({ value, label: monthLabel(value) })),
            today: toPlantDateInput(now),
          }}
        />
      </div>

      {/* ----------------------------------------------- Dispatched Slabs --- */}
      <SectionCard
        title="Dispatched Slabs"
        accent="active"
        padded={total === 0}
        actions={
          <span className={countPill}>
            <span className="text-foreground font-semibold tabular-nums">{total}</span>{' '}
            {total === 1 ? 'slab' : 'slabs'}
            {filtered ? ' · filtered' : ''}
          </span>
        }
      >
        {total === 0 ? (
          <EmptyState>
            {filtered ? 'No dispatched slab matches these filters.' : 'No slab has been dispatched yet.'}
          </EmptyState>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className={dataTable.root} data-pin="c4 end">
              <thead className={dataTable.head}>
                <tr>
                  <th className={th}>Dispatch Date</th>
                  <th className={th}>Production Date</th>
                  <th className={th}>Batch No.</th>
                  <th className={th}>Slab No.</th>
                  <th className={th}>Base Material / Slab Name</th>
                  <th className={th}>File Name / Planned Design</th>
                  <th className={`${th} text-right`}>Thickness (cm)</th>
                  <th className={th}>Grade</th>
                  <th className={th}>Slab Remarks</th>
                  <th className={th}>Alter From Dispatched</th>
                  <th className={`${th} text-right`}>Action</th>
                </tr>
              </thead>
              <tbody>
                {slabs.map((slab) => (
                  <tr key={slab.id} className={dataTable.row}>
                    <td className={`${td} font-medium whitespace-nowrap`}>{dateFmt.format(slab.dispatchDate)}</td>
                    <td className={`${tdMuted} whitespace-nowrap`}>{dateFmt.format(slab.receivedDate)}</td>
                    <td className={`${tdMuted} font-mono`}>{slab.batchNo}</td>
                    <td className={`${td} font-mono font-bold`}>{slab.slabNo}</td>
                    <td className={td}>{slab.baseMaterial}</td>
                    <td className={tdMuted}>{slab.designFileName ?? '—'}</td>
                    <td className={`${tdNum} text-right`}>{slab.thicknessCm === null ? '—' : slab.thicknessCm}</td>
                    <td className={td}>
                      <GradeBadge grade={slab.grade} />
                    </td>
                    <td className={`${td} min-w-[9rem] max-w-[16rem]`}>
                      {manualRemark(slab.remarks, slab.disposition) ?? <span className="text-muted">—</span>}
                    </td>
                    <td className={td}>
                      <AlterFromDispatchedForm
                        slabId={slab.slabId}
                        slabNo={slab.slabNo}
                        today={toPlantDateInput(now)}
                        dispatchedOn={toPlantDateInput(slab.dispatchDate)}
                      />
                    </td>
                    <td className={`${td} text-right`}>
                      {/* Edit opens the Dispatched Edit form: the slab's details and Alter From Dispatched (change 12). */}
                      <SlabActions
                        editHref={`${APP_ROUTES.dispatch}/${slab.slabId}/edit`}
                        slabId={slab.slabId}
                        slabNo={slab.slabNo}
                        canDelete={canDelete}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pages > 1 ? (
            <nav className={pageNav}>
              <span className="text-muted">
                Page <span className="text-foreground font-medium">{page}</span> of {pages}
                <span className="hidden sm:inline">
                  {' '}
                  · slabs {from}–{from + slabs.length - 1} of {total}
                </span>
              </span>
              <span className="flex gap-2">
                {page > 1 ? (
                  <Link href={pageHref(page - 1)} className={pageButton}>
                    Previous
                  </Link>
                ) : null}
                {page < pages ? (
                  <Link href={pageHref(page + 1)} className={pageButton}>
                    Next
                  </Link>
                ) : null}
              </span>
            </nav>
          ) : null}
          </>
        )}
      </SectionCard>
    </>
  );
}
