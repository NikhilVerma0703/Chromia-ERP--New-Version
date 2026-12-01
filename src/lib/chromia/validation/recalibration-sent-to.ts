import { z } from 'zod';

import { REJECTION_REASONS, SENT_TO } from '@/lib/chromia/recalibration-sent-to';

/**
 * SENT TO on the Recalibration Dashboard (1 Dec 2026): the slab, where it
 * went and the plant day it went — and, for Reject, why. Which choices a slab
 * may have, and the date's window, are the service's to judge against the
 * slab as it is (sendOnFromRecalibration).
 */
export const recalibrationSentToSchema = z
  .object({
    slabId: z.string().trim().min(1, 'This slab could not be identified. Reload the page.'),
    slabNo: z.string().trim().min(1, 'This slab could not be identified. Reload the page.'),
    sentTo: z.enum(SENT_TO, { message: 'Choose where the slab was sent' }),
    date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date it was sent'),
    rejectionReason: z.enum(REJECTION_REASONS).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.sentTo === 'REJECTED' && !value.rejectionReason) {
      ctx.addIssue({ code: 'custom', path: ['rejectionReason'], message: 'Choose the reason for rejection' });
    }
  });

export type RecalibrationSentToInput = z.infer<typeof recalibrationSentToSchema>;
