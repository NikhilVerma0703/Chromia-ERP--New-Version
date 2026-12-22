import type { Metadata } from 'next';
import Link from 'next/link';
import { currentStatusOf } from '@/lib/chromia/current-status';

import { PlaceDonut } from '@/components/chromia/charts/place-donut';
import { LiveClock } from '@/components/chromia/dashboard/live-clock';
import { ShowOnOpen } from '@/components/chromia/dashboard/show-on-open';
import { EmptyState } from '@/components/chromia/ui';
import { countPill, dataTable, SectionCard, slabChip } from '@/components/chromia/ui/form';
import { sectionLabel } from '@/components/chromia/ui/kpi-board';
import { GradeBadge, StatusBadge } from '@/components/chromia/ui/status';
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import { PLACE_COLORS } from '@/lib/chromia/constants/production-places';
import { PLANT_TIME_ZONE, formatPlantDay } from '@/lib/chromia/plant-time';
import {
  parseDashboardView,
  type DashboardView,
  type ProcessingView,
  type TodayProduction,
} from '@/lib/chromia/production-overview';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';
import { loadProductionDashboard, type ProcessingRow } from '@/lib/chromia/server/repositories/dashboard-repository';
import { requirePageUser } from '@/lib/pageUser';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: PLANT_TIME_ZONE });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: PLANT_TIME_ZONE });

const { th, td, tdMuted, tdNum } = dataTable;

/*
 * THE COMMAND DECK (22 Dec 2026, the owner's pick of the design samples:
 * Dashboard A). One white deck holds the title, the clock and the six KPIs of
 * Overall Production; under it two equal cards, the ring and Today's
 * Production. The production places keep the ERP's colours (PLACE_COLORS).
 */
const count = new Intl.NumberFormat('en-IN');
/** Total Produced and Today Produced are no place of their own: the brand's teal. */
const PRODUCED_DOT = '#1f6d80';
const card = 'prod-card flex flex-col rounded-2xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(15,76,92,0.18)] sm:p-5 xl:p-6';
const cardTitle = 'm-0 text-base leading-snug font-semibold tracking-[-0.01em] text-[#101828]';

/** "2.9% of produced" — the share of every slab produced that a KPI holds. */
function shareOf(n: number, produced: number): string {
  return produced === 0 ? 'None produced yet' : `${((n / produced) * 100).toFixed(1)}% of produced`;
}

/** The line beside Today's Production: how far today's slabs have got. */
function todayLine(t: TodayProduction): string {
  if (t.produced === 0) return 'No slabs produced yet today';
  if (t.inProcessing === 0) return `None of today’s ${t.produced} slabs is still in processing`;
  if (t.inProcessing === t.produced) {
    return t.produced === 1 ? 'Today’s one slab is still in processing' : `All ${t.produced} of today’s slabs are still in processing`;
  }
  return `${t.inProcessing} of today’s ${t.produced} slabs are still in processing`;
}

const PROCESSING_TITLE: Record<ProcessingView, string> = {
  processing: 'Total In Processing Slabs',
  'today-processing': 'Today In-Processing Slabs',
};

/**
 * Main Production Dashboard (rebuilt 27 Oct 2026; the command deck of 22 Dec
 * 2026, the owner's pick of the design samples: Dashboard A).
 *
 *   Overall Production   six KPIs: Produced · In Processing · Current Stock ·
 *                        Dispatched · Approved · Sample Cutting;
 *   Where every slab is  the ring: every produced slab in exactly one of the
 *                        eight places, each in its own colour, with a key
 *                        giving each place's count and share;
 *   Today's Production   the same six KPIs, for today (IST).
 *
 * The same twelve KPIs as before, each with one line saying what it
 * counts; nothing else is counted. Every figure is a count of unique slabs
 * (14567 and 14567-A are one), read live; production-overview.ts says how each
 * is counted. The two In-Processing KPIs are links, as on the Recalibration
 * page: each opens the table of the slabs it counts, and a second click closes
 * it. Total Current Stock Slabs does the same (7 Nov 2026), with the same table
 * of the slabs on the rack. The tables open under the cards, and the page
 * scrolls them into view.
 *
 * Each part takes the layout its own width allows (container queries,
 * globals.css): the six KPIs stand six a row on a laptop and a desktop, three
 * a row on a tablet, two on a phone; the two cards stand side by side from a
 * tablet held sideways up. The clock keeps IST time, and the figures refresh
 * every minute while the page is in view (live-clock.tsx).
 */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  await requirePageUser();
  const params = await searchParams;
  const view = parseDashboardView(params.view);
  const now = new Date();
  const { today, overall, todays, processing, stock } = await loadProductionDashboard(view, now);
  const { produced } = overall;

  return (
    <>
      <div data-board="production" className="prod-room text-[#101828]">
        {/* ------------------------------------------ the deck: title and overall --- */}
        <section className="relative overflow-hidden rounded-[20px] bg-white px-4 pt-6 pb-5 shadow-[0_0_0_1px_#edf0f3,0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-16px_rgba(15,76,92,0.18)] sm:px-6 xl:px-7 xl:pb-7">
          <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-[linear-gradient(90deg,#1f6d80,#2dd4bf,#7fb3bf)]" />
          <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-[14px] bg-[linear-gradient(150deg,#1f6d80,#0f4c5c)] text-white">
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2.8 20.2 7.4v9.2L12 21.2 3.8 16.6V7.4Z" />
                  <path d="M3.8 7.4 12 12l8.2-4.6M12 12v9.2" />
                </svg>
              </span>
              <div className="min-w-0">
                <p className="text-brand-600 m-0 text-[11px] font-semibold tracking-[0.18em] uppercase">Chromia · Production</p>
                <h1 className="m-0 mt-0.5 text-2xl leading-[1.15] font-semibold tracking-[-0.02em] sm:text-[30px]">Production dashboard</h1>
              </div>
            </div>
            <div className="flex items-center gap-4 sm:gap-5">
              <span
                className="inline-flex h-8 items-center gap-2.5 rounded-full bg-white px-3.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--line)]"
                title="The figures refresh every minute while this page is open"
              >
                <span className="bg-status-done inline-block size-2 rounded-full shadow-[0_0_0_4px_rgba(22,163,74,0.15)]" />
                Live
              </span>
              <LiveClock startedAt={now.toISOString()} />
            </div>
          </header>

          {/* ------------------------------------- 1 · overall production --- */}
          <div className="mt-6 mb-3.5 flex flex-wrap items-center gap-x-4 gap-y-1 xl:mt-7">
            <h2 className={`m-0 text-[#475467] ${sectionLabel}`}>Overall Production</h2>
            <span aria-hidden className="hidden h-px flex-1 bg-[linear-gradient(90deg,#d0d5dd,transparent)] sm:block" />
            <p className="text-muted m-0 text-[13px]">Since the start · each slab counted once</p>
          </div>
          <div className="prod-tray rounded-2xl bg-[#f8f9fb] p-3 shadow-[inset_0_0_0_1px_#eef0f3]">
            <Kpi label="Total Produced Slabs" value={produced} dot={PRODUCED_DOT} hint="Each slab counted once" />
            <KpiLink view="processing" current={view} label="Total In Processing Slabs" value={overall.inProcessing} dot={PLACE_COLORS.IN_PROCESSING} hint={shareOf(overall.inProcessing, produced)} />
            <KpiLink view="stock" current={view} label="Total Current Stock Slabs" value={overall.currentStock} dot={PLACE_COLORS.STOCK} hint={shareOf(overall.currentStock, produced)} />
            <Kpi label="Total Dispatched Slabs" value={overall.dispatched} dot={PLACE_COLORS.DISPATCHED} hint={shareOf(overall.dispatched, produced)} />
            <Kpi label="Total Approved Slabs" value={overall.approved} dot={PLACE_COLORS.APPROVED} hint={shareOf(overall.approved, produced)} />
            <Kpi label="Total Sample Cutting Slabs" value={overall.sampleCutting} dot={PLACE_COLORS.SAMPLE_CUTTING} hint={shareOf(overall.sampleCutting, produced)} />
          </div>
        </section>

        <div className="prod-pair mt-5">
          {/* ------------------------------ 2 · the ring: where every slab is --- */}
          <section className={card}>
            <div className="mb-5">
              <h2 className={cardTitle}>Where every slab is</h2>
              <p className="text-muted m-0 mt-0.5 text-[13px]">Each produced slab in exactly one place</p>
            </div>
            <div className="flex flex-1 flex-col justify-center">
              <PlaceDonut counts={overall.places} />
            </div>
          </section>

          {/* --------------------------------------- 3 · today's production --- */}
          <section className={card}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <h2 className={cardTitle}>Today&rsquo;s Production</h2>
                <span className="bg-brand-50 text-brand-600 inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold shadow-[inset_0_0_0_1px_var(--color-brand-200)]">
                  {formatPlantDay(today)}
                </span>
              </div>
              <p className="text-muted m-0 text-[13px]">{todayLine(todays)}</p>
            </div>
            <div className="prod-six">
              <Kpi label="Today Produced" value={todays.produced} dot={PRODUCED_DOT} hint="Production Date today" />
              <KpiLink view="today-processing" current={view} label="Today In-Processing" value={todays.inProcessing} dot={PLACE_COLORS.IN_PROCESSING} hint="Of today’s slabs, still on the line" />
              <Kpi label="Today Stock" value={todays.stock} dot={PLACE_COLORS.STOCK} hint="Of today’s slabs, now in Stock" />
              <Kpi label="Today Dispatched" value={todays.dispatched} dot={PLACE_COLORS.DISPATCHED} hint="Dispatched today, made any day" />
              <Kpi label="Today Approved" value={todays.approved} dot={PLACE_COLORS.APPROVED} hint="Approved in the Stockyard today" />
              <Kpi label="Today Sample Cutting" value={todays.sampleCutting} dot={PLACE_COLORS.SAMPLE_CUTTING} hint="Cut at QC or from the Stockyard" />
            </div>
          </section>
        </div>
      </div>

      {/* The table a clickable KPI opened, under the two cards. */}
      {view === 'processing' || view === 'today-processing' ? (
        <ShowOnOpen key={view}>
          <ProcessingTable view={view} rows={processing ?? []} />
        </ShowOnOpen>
      ) : null}
      {view === 'stock' ? (
        <ShowOnOpen key={view}>
          <StockTable rows={stock ?? []} />
        </ShowOnOpen>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------- the KPIs --- */

/** One grid row per part (subgrid), so labels, figures, hints and click lines sit level across a row. */
const kpiTile = 'row-span-4 grid grid-rows-subgrid gap-y-0 rounded-xl bg-white p-3.5 text-inherit sm:p-4';

/** A KPI's label, figure and the one line saying what it counts. */
function KpiBody({ label, value, dot, hint }: { label: string; value: number; dot: string; hint: string }) {
  return (
    <>
      {/*
       * The label wraps rather than truncating, as on every Chromia tile: a
       * name cut short has to be guessed, and the grid evens the row anyway.
       */}
      <div className="flex items-start gap-2">
        <span className="mt-[3.5px] inline-block size-2 shrink-0 rounded-full" style={{ background: dot }} />
        <span className="min-w-0 text-[11px] leading-[1.35] font-semibold tracking-[0.07em] break-words text-[#475467] uppercase">{label}</span>
      </div>
      <p className={`m-0 mt-3 text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums sm:text-[32px] ${value === 0 ? 'text-[#858e9d]' : 'text-[#101828]'}`}>
        {count.format(value)}
      </p>
      <p className="text-muted m-0 mt-2 text-[12.5px] leading-[1.45]">{hint}</p>
    </>
  );
}

/** A KPI that counts and nothing more. */
function Kpi(props: { label: string; value: number; dot: string; hint: string }) {
  return (
    <div className={`${kpiTile} shadow-[inset_0_0_0_1px_var(--line)]`}>
      <KpiBody {...props} />
    </div>
  );
}

/** A clickable KPI (In-Processing, Current Stock): a card that opens (and closes) its own table. */
function KpiLink({
  view,
  current,
  label,
  value,
  dot,
  hint,
}: {
  view: DashboardView;
  current: DashboardView | null;
  label: string;
  value: number;
  /** The KPI's place colour. */
  dot: string;
  hint: string;
}) {
  const active = current === view;
  return (
    <Link
      href={active ? APP_ROUTES.dashboard : `${APP_ROUTES.dashboard}?view=${view}`}
      scroll={false}
      aria-current={active ? 'true' : undefined}
      data-kpi={view}
      title={active ? 'Showing these — click again to close the table' : 'Show these slabs in a table'}
      className={`${kpiTile} transition-shadow ${
        active
          ? 'bg-[#f7fbfc] shadow-[inset_0_0_0_1.5px_#1f6d80]'
          : 'shadow-[inset_0_0_0_1px_var(--line)] hover:shadow-[inset_0_0_0_1px_#7fb3bf,0_6px_16px_-8px_rgba(15,76,92,0.25)]'
      }`}
    >
      <KpiBody label={label} value={value} dot={dot} hint={hint} />
      <p className="text-brand-600 m-0 mt-3 border-t border-[#eef0f3] pt-2.5 text-[13px] leading-snug font-semibold [text-wrap:balance]">
        {active ? 'Shown below · click to close' : 'Click to see the slabs →'}
      </p>
    </Link>
  );
}

/** Where QC has got with a slab still on the line. */
function qcStatus(row: ProcessingRow): string {
  if (row.status === 'GRADED' || row.status === 'ON_HOLD') return 'QC recorded — not yet placed';
  // The one Current Status (change 5): "Received from the 1st Time Recalibration —
  // QC Awaiting" for a slab reprinted after its receipt (7 Dec 2026), else
  // "In-Processing — QC Awaiting".
  return currentStatusOf(row, row.trips).label;
}

function ProcessingTable({ view, rows }: { view: ProcessingView; rows: ProcessingRow[] }) {
  return (
    <div className="mt-5">
      <SectionCard
        title={PROCESSING_TITLE[view]}
        accent="active"
        padded={rows.length === 0}
        actions={
          <span className={countPill}>
            Slabs: <span className="text-foreground font-semibold tabular-nums">{rows.length}</span>
          </span>
        }
      >
        {rows.length === 0 ? (
          <EmptyState>No slab is in processing{view === 'today-processing' ? ' from today’s production' : ''}.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={dataTable.root} data-pin="c4">
              <thead className={dataTable.head}>
                <tr>
                  <th className={`${th} text-right`}>S.No</th>
                  <th className={th}>Production Date</th>
                  <th className={th}>Batch No.</th>
                  <th className={th}>Slab No.</th>
                  <th className={th}>Base Material</th>
                  <th className={th}>File Name</th>
                  <th className={`${th} text-right`}>Thickness (cm)</th>
                  <th className={th}>In-time</th>
                  <th className={th}>Grade</th>
                  <th className={th}>Processing Status</th>
                  <th className={th}>QC Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.id} className={dataTable.row}>
                    <td className={`${tdNum} text-muted text-right`}>{index + 1}</td>
                    <td className={`${td} whitespace-nowrap`}>{dateFmt.format(row.receivedDate)}</td>
                    <td className={`${tdMuted} font-mono`}>{row.batch.batchNo}</td>
                    <td className={td}>
                      <Link
                        href={row.afterAttempt ? `${APP_ROUTES.recalibrations}/${row.id}` : `${APP_ROUTES.operator}?slab=${row.id}`}
                        title={row.afterAttempt ? 'Open this slab on Recalibration' : 'Open this slab on Slab Entry to finish its QC Report'}
                        className={slabChip}
                      >
                        {row.slabNo}
                      </Link>
                    </td>
                    <td className={td}>{row.baseMaterial.name}</td>
                    <td className={tdMuted}>{row.designFileName ?? '—'}</td>
                    <td className={`${tdNum} text-right`}>{row.thicknessCm === null ? '—' : row.thicknessCm}</td>
                    <td className={`${tdNum} whitespace-nowrap`}>{row.inTime ? timeFmt.format(row.inTime) : '—'}</td>
                    <td className={td}>{row.currentGrade ? <GradeBadge grade={row.currentGrade} /> : <span className="text-muted">—</span>}</td>
                    <td className={td}>
                      <StatusBadge status={row.status} disposition={row.currentDisposition} />
                    </td>
                    <td className={`${td} min-w-[14rem]`}>
                      <span className="stage [--stage:var(--color-status-processing)]">{qcStatus(row)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/**
 * Total Current Stock Slabs' table (7 Nov 2026) — the In-Processing table's
 * layout and details, for the slabs on the rack. Its rows are exactly the
 * slabs the KPI counts (currentStockSlabs); the slab number opens that slab's
 * Stockyard Edit.
 */
function StockTable({ rows }: { rows: ProcessingRow[] }) {
  return (
    <div className="mt-5">
      <SectionCard
        title="Total Current Stock Slabs"
        accent="active"
        padded={rows.length === 0}
        actions={
          <span className={countPill}>
            Slabs: <span className="text-foreground font-semibold tabular-nums">{rows.length}</span>
          </span>
        }
      >
        {rows.length === 0 ? (
          <EmptyState>No slab is in stock.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={dataTable.root} data-pin="c4">
              <thead className={dataTable.head}>
                <tr>
                  <th className={`${th} text-right`}>S.No</th>
                  <th className={th}>Production Date</th>
                  <th className={th}>Batch No.</th>
                  <th className={th}>Slab No.</th>
                  <th className={th}>Base Material</th>
                  <th className={th}>File Name</th>
                  <th className={`${th} text-right`}>Thickness (cm)</th>
                  <th className={th}>In-time</th>
                  <th className={th}>Grade</th>
                  <th className={th}>Processing Status</th>
                  <th className={th}>QC Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.id} className={dataTable.row}>
                    <td className={`${tdNum} text-muted text-right`}>{index + 1}</td>
                    <td className={`${td} whitespace-nowrap`}>{dateFmt.format(row.receivedDate)}</td>
                    <td className={`${tdMuted} font-mono`}>{row.batch.batchNo}</td>
                    <td className={td}>
                      <Link
                        href={`${APP_ROUTES.stockyard}/${row.id}/edit`}
                        title="Open this slab on Stockyard"
                        className={slabChip}
                      >
                        {row.slabNo}
                      </Link>
                    </td>
                    <td className={td}>{row.baseMaterial.name}</td>
                    <td className={tdMuted}>{row.designFileName ?? '—'}</td>
                    <td className={`${tdNum} text-right`}>{row.thicknessCm === null ? '—' : row.thicknessCm}</td>
                    <td className={`${tdNum} whitespace-nowrap`}>{row.inTime ? timeFmt.format(row.inTime) : '—'}</td>
                    <td className={td}>{row.currentGrade ? <GradeBadge grade={row.currentGrade} /> : <span className="text-muted">—</span>}</td>
                    <td className={td}>
                      <StatusBadge status={row.status} disposition={row.currentDisposition} />
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      <span className="stage [--stage:var(--color-status-stock)]">QC done — in Stock</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
