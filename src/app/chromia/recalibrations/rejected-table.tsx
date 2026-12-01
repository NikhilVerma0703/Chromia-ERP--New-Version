import Link from 'next/link';

import { SlabActions } from '@/components/chromia/ui/delete-slab-button';
import { dataTable } from '@/components/chromia/ui/form';
import { DispositionBadge, GradeBadge } from '@/components/chromia/ui/status';
import { PLANT_TIME_ZONE } from '@/lib/chromia/plant-time';
import { REJECTION_REASON_LABELS } from '@/lib/chromia/recalibration-sent-to';
import { manualRemark } from '@/lib/chromia/slab-remarks';
import type { BoardRecord } from '@/lib/chromia/server/repositories/recalibration-flow-repository';

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: PLANT_TIME_ZONE });

const { th, td, tdMuted, tdNum } = dataTable;

/**
 * Rejected Slabs (1 Dec 2026) — the Recalibration Dashboard's fifth Current
 * Status card, opened: every slab rejected from Received from Recalibration
 * and not reprinted since, in the thirteen columns asked for. Current Status
 * always reads Rejected Slab.
 *
 * The Slab No. (and Edit) opens the slab's full Slab Entry page with its
 * details filled in (`slabEntryHref`): a rejected slab may be reprinted with a
 * new production date, design or thickness, or go straight to a new QC Report
 * — saving one starts its next pass, and its rejection stays in its history
 * (restartForQcCorrection). Delete follows the slab tables' rule (canDelete).
 */
export function RejectedSlabsTable({
  rows,
  canDelete,
  slabEntryHref,
}: {
  rows: BoardRecord[];
  canDelete: boolean;
  slabEntryHref: (slabId: string) => string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={dataTable.root} data-rejected-table="">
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
            <th className={th}>Current Status</th>
            <th className={th}>Reason for Rejection</th>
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
                  href={slabEntryHref(row.slabId)}
                  title="Open this slab on Slab Entry — reprint it, or give it a new QC Report"
                  className="bg-brand-50 text-brand-800 hover:bg-brand-100 border-brand-200 inline-flex rounded-md border px-2 py-1 font-mono text-[15px] font-bold underline-offset-4 hover:underline"
                >
                  {row.slabNo}
                </Link>
              </td>
              <td className={td}>{row.baseMaterial}</td>
              <td className={tdMuted}>{row.designFileName ?? '—'}</td>
              <td className={`${tdNum} text-right`}>{row.thicknessCm === null ? '—' : row.thicknessCm}</td>
              <td className={td}>{row.grade ? <GradeBadge grade={row.grade as never} /> : <span className="text-muted">—</span>}</td>
              <td className={td}>{row.disposition ? <DispositionBadge disposition={row.disposition as never} /> : <span className="text-muted">—</span>}</td>
              <td className={td}>{row.reason ?? <span className="text-muted">—</span>}</td>
              <td className={`${td} max-w-[14rem]`}>{manualRemark(row.remarks, row.disposition) ?? <span className="text-muted">—</span>}</td>
              <td className={`${td} whitespace-nowrap`}>
                <span className="text-status-rejected font-semibold">Rejected Slab</span>
              </td>
              <td className={`${td} whitespace-nowrap`} data-rejection-reason={row.rejectionReason ?? ''}>
                {row.rejectionReason ? REJECTION_REASON_LABELS[row.rejectionReason] : <span className="text-muted">—</span>}
              </td>
              <td className={`${td} text-right`}>
                <SlabActions editHref={slabEntryHref(row.slabId)} slabId={row.slabId} slabNo={row.slabNo} canDelete={canDelete} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
