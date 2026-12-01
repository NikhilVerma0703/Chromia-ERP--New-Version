'use server';

import { revalidatePath } from 'next/cache';

import { APP_ROUTES } from '@/lib/chromia/constants/app';
import { requireActingUser } from '@/lib/chromia/current-user';
import { isAppError } from '@/lib/chromia/errors';
import type { SentTo } from '@/lib/chromia/recalibration-sent-to';
import { recalibrationSentToSchema } from '@/lib/chromia/validation/recalibration-sent-to';
import { sendOnFromRecalibration } from '@/lib/chromia/server/services/recalibration-sent-to-service';

export interface RecalibrationSentToState {
  error?: string;
  /** Set once saved — the row then leaves the list it was in. */
  savedAt?: number;
  savedSlabNo?: string;
  sentTo?: SentTo;
}

/**
 * One row's SENT TO on the Recalibration Dashboard (1 Dec 2026) — Ready for
 * Recalibration: Trimming (Without Printing) or Dispatched As Base Material;
 * Received from Recalibration: Trimming or Reject (with its reason). Every
 * Chromia login's, as the Stockyard's Stock Outcome is. What the slab may do
 * is judged against the slab as it is now, not the page
 * (sendOnFromRecalibration).
 */
export async function sendOnFromRecalibrationAction(
  _previous: RecalibrationSentToState,
  formData: FormData,
): Promise<RecalibrationSentToState> {
  const value = (key: string) => {
    const raw = formData.get(key);
    return typeof raw === 'string' && raw !== '' ? raw : undefined;
  };
  const parsed = recalibrationSentToSchema.safeParse({
    slabId: value('slabId'),
    slabNo: value('slabNo'),
    sentTo: value('sentTo'),
    date: value('date'),
    rejectionReason: value('sentTo') === 'REJECTED' ? value('rejectionReason') : undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the choice and the date.' };

  try {
    const user = await requireActingUser();
    await sendOnFromRecalibration(parsed.data, user.id);
  } catch (error) {
    if (isAppError(error)) return { error: error.message };
    throw error;
  }

  for (const route of [
    APP_ROUTES.recalibrations,
    APP_ROUTES.recalibrationTracking,
    APP_ROUTES.trimming,
    APP_ROUTES.slabs,
    APP_ROUTES.dashboard,
    APP_ROUTES.reports,
    APP_ROUTES.downloads,
  ]) {
    revalidatePath(route);
  }
  return { savedAt: Date.now(), savedSlabNo: parsed.data.slabNo, sentTo: parsed.data.sentTo };
}
