import type { Metadata } from 'next';

import { DailyActivitiesClient } from '@/components/daily-activities/DailyActivitiesClient';
import { requirePageUser } from '@/lib/pageUser';
import { plantRightsOfUser } from '@/lib/plantAccess';

export const metadata: Metadata = { title: 'Daily Activities' };
export const dynamic = 'force-dynamic';

/**
 * Chromia → Daily Activities (19 Dec 2026). The twin of /robo/daily-activities,
 * as the two Attendance pages are twins: one screen over one set of tables. The
 * module layout supplies the Shell and chromiaGate.
 */
export default async function ChromiaDailyActivitiesPage() {
  // Signed in, or no further, on every visit (lib/pageUser.ts says why).
  const user = await requirePageUser();
  // The same rights Attendance reads, from the same session: who may keep the
  // operator list from here.
  const rights = plantRightsOfUser(user);
  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Daily Activities</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          What each operator worked on today. One record for both lines, whichever ERP it is entered from.
        </p>
      </div>
      <DailyActivitiesClient api="/api/chromia/daily-activities" attendance="/api/chromia/attendance" rights={rights} />
    </>
  );
}
