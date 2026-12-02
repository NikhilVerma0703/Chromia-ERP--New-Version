/**
 * May this slab's QC be redone? The Edit path's rule, in one place.
 *
 * The Edit screen re-opens the QC section on a slab that has already been
 * decided, so an in-charge catching up old registers can put right a grade or
 * an outcome keyed wrongly. Redoing a QC means UNDOING it first: the grade
 * decision goes, and so does the record that decision produced — the stock
 * entry, the sample cutting — before the slab is graded afresh onto the same
 * record (resetSlabQcForCorrection).
 *
 * That is only true while the slab is still where its QC put it. The code
 * review of 20 Oct 2026 (CHR-1) found it was not checked: a slab graded
 * A → Dispatch on 2 Oct and sent from the Dispatch page on 5 Oct could be
 * opened on 20 Oct to fix its thickness, "Save QC changes" pressed with the
 * pre-filled A → Dispatch untouched, and the reset deleted the real 5 Oct
 * dispatch and put the slab back in the queue — gone from October's Dispatch
 * sheet, from the Summary's dispatched count, its dispatch date lost. A stocked
 * slab later dispatched from the Stockyard went back on the rack the same way.
 *
 * So a slab that has LEFT stays left. Refused here:
 *
 *   • Written off (WASTE). QC never decides waste on this line — Grade C goes
 *     to recalibration, and only the fifth failure ends a slab's life, on the
 *     Recalibration page (GRADE_ALLOWED_DISPOSITIONS). Nothing about it is the
 *     QC's to undo.
 *   • Dispatched — by status, or by any dispatch record at all. A dispatch is
 *     never what the QC wrote (A → Dispatch only joins the queue); it is the
 *     day the slab physically left the plant, recorded on the Dispatch page or
 *     the Stockyard, or by the register import.
 *   • (No longer refused — 17 Nov 2026, the owner: "recalibration-marked
 *     slabs receive the same editing capabilities as other slabs".) A slab
 *     whose QC sent it to recalibration may have that QC corrected on the
 *     Edit path too. While its trip has not come back — waiting to be sent,
 *     or out — the trip is part of what this QC produced and is undone with
 *     it (resetSlabQcForCorrection). Once it is back, the correction is the
 *     grade of its next pass, which the Edit path starts first, as the
 *     Recalibration page does (editSlabQcAction).
 *   • Cut for samples when the QC on this pass said something else (stocked,
 *     then cut from the rack). The cut is its own later event, not the QC's.
 *
 * What stays correctable is exactly what the Edit path was built for: a slab
 * still graded and queued for dispatch, still on the rack its QC put it on, or
 * cut for samples BY that QC (B → Sample Cutting — the cut and the decision
 * are one act, recorded together at the QC save, so correcting the decision is
 * correcting the cut). Its identity — thickness, slab number, batch — can
 * always be corrected in the entry form above the QC section, whatever this
 * says.
 *
 * ── COMPLETE EDITING (change 2, 2 Dec 2026, the owner) ─────────────────────
 * "Edit must mean complete editing": a slab that has been dispatched, or cut
 * for samples from the rack, can now have its QC — grade and outcome — changed
 * on Slab Records Edit too (Dispatched → Stock, Recalibration, Trimming …).
 * CHR-1's danger was an accidental undo: a QC re-saved UNCHANGED that wiped a
 * real dispatch. That cannot happen any more — an unchanged grade and outcome
 * are never re-graded (saveSlabEntryAction), and the Edit path's outcome is
 * the QC's own decision, not "Dispatched" — so only a grade or outcome the
 * user actually changed undoes what came after the QC: the dispatch or the
 * cut of THIS pass goes with it (resetSlabQcForCorrection), named in the
 * CORRECTION event, and the slab is graded afresh. Only a written-off slab
 * stays refused: its end is the Recalibration page's, after five trips.
 *
 * Pure and import-free (statuses as their string values) so node --test can
 * hold the rule: tests/chromiaQcCorrection.test.ts.
 */

export interface QcCorrectionState {
  slabNo: string;
  /** `status` on the slab — where it is now. */
  status: string;
  /** `currentDisposition` on the slab. */
  currentDisposition: string | null;
  /**
   * The outcome QC recorded on the slab's current pass: the latest cycle's
   * `disposition`. Written by the QC save (applyIntakeGrade) and by the
   * register import, and — unlike the slab's own currentDisposition — never
   * overwritten by what happened to the slab afterwards.
   */
  decidedDisposition: string | null;
  /** True when the slab has any dispatch record. */
  hasDispatch: boolean;
}

/** Why a QC may not be redone — only a write-off since 2 Dec 2026. */
export type QcCorrectionRefusalReason = 'WRITTEN_OFF';

export interface QcCorrectionRefusal {
  reason: QcCorrectionRefusalReason;
  /** In words for the in-charge — the server's refusal and the Edit screen's notice alike. */
  message: string;
}

/** The refusal, or null when the slab's QC may be redone. */
export function qcCorrectionRefusal(slab: QcCorrectionState): QcCorrectionRefusal | null {
  if (slab.status === 'WASTE') {
    return {
      reason: 'WRITTEN_OFF',
      message: `Slab ${slab.slabNo} has been written off, so its QC can no longer be redone.`,
    };
  }

  // Dispatched, or cut for samples after its QC: correctable since 2 Dec 2026
  // (see "complete editing" above) — the dispatch or cut is undone with it.
  return null;
}
