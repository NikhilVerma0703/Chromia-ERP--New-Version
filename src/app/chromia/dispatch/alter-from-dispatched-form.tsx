'use client';

import { useActionState } from 'react';
import { useSubmitGuard } from '@/components/chromia/ui/submit-guard';

import { SendIcon } from '@/components/chromia/ui/action-icons';
import { rowButton, rowField } from '@/components/chromia/ui/form';
import { ALTER_DESTINATION_LABELS, ALTER_DESTINATIONS } from '@/lib/chromia/constants/alter-destinations';
import { alterFromDispatchedAction, type AlterFromDispatchedState } from '@/lib/chromia/server/actions/dispatched-alter';

const INITIAL_STATE: AlterFromDispatchedState = {};

/**
 * One row's Alter From Dispatched (change 12, 8 Nov 2026): Select — In Stock
 * or Recalibration — and the Date the slab moved, then Move. Its own form per
 * row, as the Stockyard's Stock Outcome is, so one row's choice can never be
 * paired with another row's date. The calendar runs from the dispatch date to
 * today in the plant (IST); the server checks both again.
 */
export function AlterFromDispatchedForm({
  slabId,
  slabNo,
  today,
  dispatchedOn,
}: {
  slabId: string;
  slabNo: string;
  today: string;
  /** `yyyy-mm-dd` (IST) the slab was dispatched — the earliest date. */
  dispatchedOn: string;
}) {
  const [state, formAction, isPending] = useActionState(alterFromDispatchedAction, INITIAL_STATE);
  // One submission at a time, even on a quick double tap (change 6, 1 Dec 2026).
  const guard = useSubmitGuard(isPending);

  return (
    <form action={formAction} onSubmit={guard} className="w-max">
      <input type="hidden" name="slabId" value={slabId} />
      <div className="flex items-center gap-2">
      <select
        aria-label={`Alter slab ${slabNo} from Dispatched to`}
        name="destination"
        required
        defaultValue=""
        className={`${rowField} w-[8.75rem]`}
      >
        <option value="" disabled>
          Select
        </option>
        {ALTER_DESTINATIONS.map((value) => (
          <option key={value} value={value}>
            {ALTER_DESTINATION_LABELS[value]}
          </option>
        ))}
      </select>
      <input
        aria-label={`Date slab ${slabNo} moved from Dispatched`}
        name="date"
        type="date"
        required
        min={dispatchedOn}
        max={today}
        defaultValue={today}
        className={`${rowField} row-date`}
      />
      <button
        type="submit"
        disabled={isPending}
        className={rowButton}
      >
        {isPending ? null : <SendIcon />}
        {isPending ? 'Saving…' : 'Move'}
      </button>
      </div>
      {state.error ? <span className="text-status-waste mt-1 block max-w-[24rem] text-xs font-medium whitespace-normal">{state.error}</span> : null}
    </form>
  );
}
