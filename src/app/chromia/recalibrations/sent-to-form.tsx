'use client';

import { useActionState, useState } from 'react';
import { useSubmitGuard } from '@/components/chromia/ui/submit-guard';

import { field, selectField } from '@/components/chromia/ui/form';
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
    <form action={formAction} onSubmit={guard} className="flex flex-wrap items-center gap-2" data-sent-to-form="">
      <input type="hidden" name="slabId" value={slabId} />
      <input type="hidden" name="slabNo" value={slabNo} />
      <select
        aria-label={`Sent to — slab ${slabNo}`}
        name="sentTo"
        required
        value={sentTo}
        onChange={(event) => setSentTo(event.target.value)}
        className={`${selectField} w-[14.5rem]`}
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
        <select aria-label={`Reason for rejection — slab ${slabNo}`} name="rejectionReason" required defaultValue="" className={`${selectField} w-[9.5rem]`}>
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
        className={`${field} w-[10.5rem]`}
      />
      <button
        type="submit"
        disabled={isPending}
        className="bg-brand-600 hover:bg-brand-700 inline-flex h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold whitespace-nowrap text-white shadow-[0_1px_2px_rgba(16,24,40,0.12)] transition-colors disabled:cursor-not-allowed disabled:opacity-55"
      >
        {isPending ? 'Saving…' : 'Send'}
      </button>
      {state.error ? <span className="text-status-waste w-full text-xs font-medium">{state.error}</span> : null}
    </form>
  );
}
