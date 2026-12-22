'use client';

import { useActionState, useState } from 'react';
import { useSubmitGuard } from '@/components/chromia/ui/submit-guard';

import { SendIcon } from '@/components/chromia/ui/action-icons';
import { rowButton, rowField } from '@/components/chromia/ui/form';
import { REJECTION_REASON_LABELS, REJECTION_REASONS, SENT_TO_LABELS, type SentTo } from '@/lib/chromia/recalibration-sent-to';
import { sendOnFromRecalibrationAction, type RecalibrationSentToState } from '@/lib/chromia/server/actions/recalibration-sent-to';

const INITIAL_STATE: RecalibrationSentToState = {};

/**
 * One row's SENT TO (1 Dec 2026) — its own form, like the Stockyard's Stock
 * Outcome: where the slab goes and the day it went. Ready for Recalibration
 * offers Trimming (Without Printing) and Dispatched As Base Material;
 * Received from Recalibration, Trimming and Reject — which opens one more
 * small dropdown for the reason: Crack Slab, Bend Slab or Others.
 *
 * The calendar runs from `earliest` (the day the slab reached this list) to
 * `today` (IST, from the server); the action refuses any other day again.
 * Once sent, the slab leaves the list and the page drops its row.
 */
export function SentToForm({
  slabId,
  slabNo,
  options,
  today,
  earliest,
}: {
  slabId: string;
  slabNo: string;
  options: readonly SentTo[];
  today: string;
  /** `yyyy-mm-dd` (IST): the day the slab reached this list, or null when unknown. */
  earliest: string | null;
}) {
  const [state, formAction, isPending] = useActionState(sendOnFromRecalibrationAction, INITIAL_STATE);
  // One submission at a time, even on a quick double tap (change 6, 1 Dec 2026).
  const guard = useSubmitGuard(isPending);
  const [sentTo, setSentTo] = useState('');

  return (
    <form action={formAction} onSubmit={guard} data-sent-to-form="">
      <input type="hidden" name="slabId" value={slabId} />
      <input type="hidden" name="slabNo" value={slabNo} />
      <div className="flex flex-wrap items-center gap-2 2xl:w-max 2xl:flex-nowrap">
      <select
        aria-label={`Sent to — slab ${slabNo}`}
        name="sentTo"
        required
        value={sentTo}
        onChange={(event) => setSentTo(event.target.value)}
        className={`${rowField} w-[13.25rem]`}
      >
        <option value="" disabled>
          Select
        </option>
        {options.map((option) => (
          <option key={option} value={option}>
            {SENT_TO_LABELS[option]}
          </option>
        ))}
      </select>
      {sentTo === 'REJECTED' ? (
        <select aria-label={`Reason for rejection — slab ${slabNo}`} name="rejectionReason" required defaultValue="" className={`${rowField} w-[8.5rem]`}>
          <option value="" disabled>
            Reason
          </option>
          {REJECTION_REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {REJECTION_REASON_LABELS[reason]}
            </option>
          ))}
        </select>
      ) : null}
      <input
        aria-label={`Date sent — slab ${slabNo}`}
        name="date"
        type="date"
        required
        max={today}
        min={earliest ?? undefined}
        defaultValue={today}
        className={`${rowField} row-date`}
      />
      <button
        type="submit"
        disabled={isPending}
        className={rowButton}
      >
        {isPending ? null : <SendIcon />}
        {isPending ? 'Saving…' : 'Send'}
      </button>
      </div>
      {state.error ? <span className="text-status-waste mt-1 block text-xs font-medium">{state.error}</span> : null}
    </form>
  );
}
