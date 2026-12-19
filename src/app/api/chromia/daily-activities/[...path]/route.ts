import type { NextRequest } from 'next/server';

import { chromiaGate } from '@/lib/chromia/access';
import { dailyActivitiesApi } from '@/lib/daily-activities/server';

export const dynamic = 'force-dynamic';

/**
 * /api/chromia/daily-activities/… — the Chromia line's door onto the ONE Daily
 * Activities record, the twin of /api/robo/daily-activities/…. Same handler,
 * same tables, as with Attendance: see lib/daily-activities/server.ts.
 */
async function handle(req: NextRequest, ctx: { params: Promise<{ path?: string[] }> }) {
  const gate = await chromiaGate();
  if (!gate.ok) return new Response(gate.status === 401 ? 'Unauthorized' : 'Forbidden', { status: gate.status });
  const { path } = await ctx.params;
  return dailyActivitiesApi(req, path ?? []);
}

export const GET = handle;
export const PUT = handle;
