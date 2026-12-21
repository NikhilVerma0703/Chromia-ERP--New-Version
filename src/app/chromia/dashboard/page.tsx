import type { Metadata } from 'next';
import Link from 'next/link';
import { currentStatusOf } from '@/lib/chromia/current-status';

import { PlaceDonut } from '@/components/chromia/charts/place-donut';
import { LiveClock } from '@/components/chromia/dashboard/live-clock';
import { ShowOnOpen } from '@/components/chromia/dashboard/show-on-open';
import { EmptyState } from '@/components/chromia/ui';
import { dataTable, SectionCard } from '@/components/chromia/ui/form';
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
 * THE DARK BOARD (21 Dec 2026 — the owner's pick of the design samples,
 * sample H). The colours are the board's own, used only on this page; the
 * production places keep the ERP's colours (PLACE_COLORS).
 */
const panel = 'rounded-[20px] border border-[#1e3a44] bg-[#11272f] p-5 sm:p-6';
const count = new Intl.NumberFormat('en-IN');
/** Total Produced and Today Produced are no place of their own: the board's teal. */
const PRODUCED_DOT = '#5ec4d6';

/** A panel's heading: its title, an optional date chip, and a line of context on the right. */
function SectionHeading({ children, chip, aside }: { children: React.ReactNode; chip?: string; aside?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="m-0 text-[20px] leading-tight font-bold tracking-tight text-white">{children}</h2>
        {chip ? <span className="rounded-full bg-[#133540] px-3 py-1 text-[13px] font-semibold text-[#7fd6e4]">{chip}</span> : null}
      </div>
      {aside ? <p className="m-0 text-[13px] text-[#9fb3bb]">{aside}</p> : null}
    </div>
  );
}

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
 * Main Production Dashboard (rebuilt 27 Oct 2026; the dark board of 21 Dec
 * 2026 — the owner's pick of the design samples, sample H).
 *
 *   Where every slab is  the ring: every produced slab in exactly one of the
 *                        eight places, each in its own colour, with a key
 *                        giving each place's count and share;
 *   Overall Production   six KPIs: Produced · In Processing · Current Stock ·
 *                        Dispatched · Approved · Sample Cutting;
 *   Today's Production   the same six, for today (IST).
 *
 * The same twelve KPIs as before, larger, each with one line saying what it
 * counts; nothing else is counted. Every figure is a count of unique slabs
 * (14567 and 14567-A are one), read live; production-overview.ts says how each
 * is counted. The two In-Processing KPIs are links, as on the Recalibration
 * page: each opens the table of the slabs it counts, and a second click closes
 * it. Total Current Stock Slabs does the same (7 Nov 2026), with the same table
 * of the slabs on the rack. The tables open under the board, which scrolls
 * them into view.
 *
 * On a wide screen the ring stands on the left and the two KPI panels on the
 * right, as in the sample; narrower, the three stack — Overall, the ring,
 * Today — the order the page has always read in. The board takes the ERP's
 * wide page (globals.css); the clock keeps IST time, and the figures refresh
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
      <div data-board="production" className="rounded-[24px] bg-[#0a1c22] p-4 text-[#f1f5f9] sm:p-7">
        {/* ------------------------------------------------------- header --- */}
        <header className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[#1d6b7c] text-white">
              <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2.8 20.2 7.4v9.2L12 21.2 3.8 16.6V7.4Z" />
                <path d="M3.8 7.4 12 12l8.2-4.6M12 12v9.2" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="m-0 text-[12px] font-semibold tracking-[0.16em] text-[#9fb3bb] uppercase">Chromia · Production</p>
              <h1 className="m-0 text-[28px] leading-tight font-bold tracking-tight text-white sm:text-[32px]">Production dashboard</h1>
            </div>
          </div>
          <div className="flex items-center gap-5">
            <span
              className="inline-flex items-center gap-2 rounded-full border border-[#1e3a44] bg-[#11272f] px-4 py-1.5 text-[14px] font-semibold text-white"
              title="The figures refresh every minute while this page is open"
            >
              <span className="inline-block size-2.5 rounded-full bg-[#22c55e]" />
              Live
            </span>
            <LiveClock startedAt={now.toISOString()} />
          </div>
        </header>

        <div className="grid gap-5 2xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          {/* ------------------------------------- 1 · overall production --- */}
          <section className={`${panel} 2xl:col-start-2 2xl:row-start-1`}>
            <SectionHeading aside="Since the start · each slab counted once">Overall Production</SectionHeading>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Kpi label="Total Produced Slabs" value={produced} dot={PRODUCED_DOT} hint="Each slab counted once" />
              <KpiLink view="processing" current={view} label="Total In Processing Slabs" value={overall.inProcessing} dot={PLACE_COLORS.IN_PROCESSING} hint={shareOf(overall.inProcessing, produced)} />
              <KpiLink view="stock" current={view} label="Total Current Stock Slabs" value={overall.currentStock} dot={PLACE_COLORS.STOCK} hint={shareOf(overall.currentStock, produced)} />
              <Kpi label="Total Dispatched Slabs" value={overall.dispatched} dot={PLACE_COLORS.DISPATCHED} hint={shareOf(overall.dispatched, produced)} />
              <Kpi label="Total Approved Slabs" value={overall.approved} dot={PLACE_COLORS.APPROVED} hint={shareOf(overall.approved, produced)} />
              <Kpi label="Total Sample Cutting Slabs" value={overall.sampleCutting} dot={PLACE_COLORS.SAMPLE_CUTTING} hint={shareOf(overall.sampleCutting, produced)} />
            </div>
          </section>

          {/* ------------------------------ 2 · the ring: where every slab is --- */}
          <section className={`${panel} 2xl:col-start-1 2xl:row-span-2 2xl:row-start-1`}>
            <div className="mb-5">
              <h2 className="m-0 text-[20px] leading-tight font-bold tracking-tight text-white">Where every slab is</h2>
              <p className="m-0 mt-1 text-[14px] text-[#c8d6db]">Each produced slab in exactly one place</p>
            </div>
            <PlaceDonut counts={overall.places} />
          </section>

          {/* --------------------------------------- 3 · today's production --- */}
          <section className={`${panel} 2xl:col-start-2 2xl:row-start-2`}>
            <SectionHeading chip={formatPlantDay(today)} aside={todayLine(todays)}>Today&rsquo;s Production</SectionHeading>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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

      {/* The table a clickable KPI opened, under the board. */}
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

const kpiCard = 'flex h-full flex-col rounded-2xl border bg-[#0d2128] p-5 sm:p-6';

/** A KPI's label, figure and the one line saying what it counts. */
function KpiBody({ label, value, dot, hint }: { label: string; value: number; dot: string; hint: string }) {
  return (
    <>
      {/*
       * The label wraps rather than truncating, as on every Chromia tile: a
       * name cut short has to be guessed, and the grid evens the row anyway.
       */}
      <div className="flex items-start gap-2.5">
        <span className="mt-[5px] inline-block size-2.5 shrink-0 rounded-full" style={{ background: dot }} />
        <span className="text-[13px] leading-[1.35] font-semibold tracking-[0.08em] text-[#c8d6db] uppercase">{label}</span>
      </div>
      <p className={`m-0 mt-4 text-[46px] leading-none font-extrabold tracking-tight tabular-nums ${value === 0 ? 'text-[#8aa1aa]' : 'text-white'}`}>
        {count.format(value)}
      </p>
      <p className="m-0 mt-3 text-[14px] leading-snug text-[#9fb3bb]">{hint}</p>
    </>
  );
}

/** A KPI that counts and nothing more. */
function Kpi(props: { label: string; value: number; dot: string; hint: string }) {
  return (
    <div className={`${kpiCard} border-[#1e3a44]`}>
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
      className={`${kpiCard} transition-colors hover:border-[#5ec4d6] hover:bg-[#10303a] ${
        active ? 'border-[#5ec4d6] ring-2 ring-[#5ec4d6]/60' : 'border-[#2f6b7a]'
      }`}
    >
      <KpiBody label={label} value={value} dot={dot} hint={hint} />
      <p className="m-0 mt-auto pt-3 text-[14px] font-semibold text-[#5ec4d6]">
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
          <span className="border-line surface text-muted rounded-full border px-3 py-1 text-xs font-medium">
            Slabs: <span className="text-foreground font-semibold tabular-nums">{rows.length}</span>
          </span>
        }
      >
        {rows.length === 0 ? (
          <EmptyState>No slab is in processing{view === 'today-processing' ? ' from today’s production' : ''}.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={dataTable.root}>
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
                        className="text-status-processing font-mono font-semibold underline decoration-dotted underline-offset-4"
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
                    <td className={`${td} text-status-processing font-medium whitespace-nowrap`}>{qcStatus(row)}</td>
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
          <span className="border-line surface text-muted rounded-full border px-3 py-1 text-xs font-medium">
            Slabs: <span className="text-foreground font-semibold tabular-nums">{rows.length}</span>
          </span>
        }
      >
        {rows.length === 0 ? (
          <EmptyState>No slab is in stock.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={dataTable.root}>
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
                        className="text-status-stock font-mono font-semibold underline decoration-dotted underline-offset-4"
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
                    <td className={`${td} text-status-stock font-medium whitespace-nowrap`}>QC done — in Stock</td>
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
