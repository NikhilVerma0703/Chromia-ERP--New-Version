/**
 * THE DAILY ACTIVITIES CHECK (19 Dec 2026) — driven through the API the Robo
 * and Chromia screens share, on a simulated plant clock, with the attendance
 * marked through Attendance's own API, as the tablets mark it.
 *
 *   npm run test:activities      (against a *_test database only)
 *
 * It makes its own operators (named WF-ACT…), and removes them and their rows.
 */
import { attendanceApi } from '@/lib/attendance/server';
import { CHANGED_ELSEWHERE, NOTHING_TO_SAVE, NO_IN_TIME, TODAY_ONLY } from '@/lib/daily-activities/activities';
import { dailyActivitiesApi } from '@/lib/daily-activities/server';
import { prisma } from '@/lib/prisma';

const SAT = '2032-01-10';
const SUN = '2032-01-11';
const MON = '2032-01-12';

const ROBO = { id: 'wf-robo', role: 'ROBO', branch: 'SHOP_FLOOR', name: 'WF Robo tablet' };
const CHROMIA = { id: 'wf-chromia', role: 'CHROMIA', branch: 'SHOP_FLOOR', name: 'WF Chromia tablet' };
const INCHARGE = { id: 'wf-incharge', role: 'PLANT_INCHARGE', branch: 'SHOP_FLOOR', name: 'WF in-charge' };
const OURS = [ROBO.id, CHROMIA.id, INCHARGE.id];
type Who = typeof ROBO;

/* The plant clock, moved by the check. */
const RealDate = Date;
let offset = 0;
class ClockDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length) super(...(args as [string]));
    else super(RealDate.now() + offset);
  }
  static now() {
    return RealDate.now() + offset;
  }
}
globalThis.Date = ClockDate as DateConstructor;
const at = (date: string, time: string) => {
  offset = new RealDate(`${date}T${time}:00+05:30`).getTime() - RealDate.now();
};

let failures = 0;
let checks = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  checks += 1;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${ok ? '' : `: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}
function expectMatch(what: string, actual: unknown, pattern: RegExp) {
  checks += 1;
  const ok = pattern.test(String(actual ?? ''));
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${ok ? '' : `: expected ${pattern}, got ${JSON.stringify(actual)}`}`);
}

async function send(handler: typeof attendanceApi, who: Who, method: string, path: string, body?: unknown) {
  (globalThis as { __attendanceUser?: unknown }).__attendanceUser = who;
  const res = await handler(
    new Request(`http://localhost/api/x/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    (path.split('?')[0] ?? '').split('/'),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

interface Activity { description: string; fromTime?: string; toTime?: string }
interface Shift { shiftNo: number; erp: string; inTime: string; outTime: string; outDate: string; activities: Activity[] }
interface Day { date: string; version: number; remarks: string; onLeaveAllDay: boolean; shifts: Shift[] }
interface Row { operatorId: string; operatorName: string; days: Day[] }

const made: string[] = [];
async function operator(tag: string, sortOrder: number) {
  const row = await prisma.attendanceOperator.create({ data: { name: `WF-ACT ${tag} ${RealDate.now()}`, sortOrder } });
  made.push(row.id);
  return row.id;
}
/** Marks attendance as the line tablet does: the server stamps the Out-Time. */
const mark = (who: Who, operatorId: string, date: string, fields: object) =>
  send(attendanceApi, who, 'PUT', 'day', { operatorId, date, ...fields });
const rowsOf = async (who: Who) => ((await send(dailyActivitiesApi, who, 'GET', 'day')).body.rows as Row[]);
const rowOf = async (who: Who, id: string) => (await rowsOf(who)).find((r) => r.operatorId === id) as Row;
const put = (who: Who, operatorId: string, date: string, version: number, activities: Activity[], remarks = '', shiftNo = 1) =>
  send(dailyActivitiesApi, who, 'PUT', 'day', { operatorId, date, version, remarks, shifts: [{ shiftNo, activities }] });
const shown = (s: Shift | undefined) => s?.activities.map((a) => `${a.description} ${a.fromTime || 'In'}-${a.toTime || 'Out'}`);

/** Asked before anything runs, the clean-up included: that deletes rows. */
function testDatabaseOnly() {
  const name = new URL(process.env.DATABASE_URL ?? '').pathname.slice(1);
  if (name.endsWith('_test')) return;
  console.error(`Refusing to run: ${name} is not a *_test database. This check writes attendance rows.`);
  process.exit(1);
}

async function main() {
  // ── The roster, in Attendance's own order ──
  const two = await operator('second', 9002);
  const one = await operator('first', 9001);
  at(SAT, '06:15');
  const register = (await send(attendanceApi, ROBO, 'GET', `day?date=${SAT}`)).body.rows as { operatorId: string }[];
  expect('the same operators, in the same order, as Attendance', (await rowsOf(ROBO)).map((r) => r.operatorId), [...new Set(register.map((r) => r.operatorId))]);

  // ── The owner's example, entered on one tablet and read on the other ──
  expect('nothing can be entered before the In-Time', (await put(ROBO, one, SAT, 0, [{ description: 'x' }])).body.error, NO_IN_TIME);
  expect('In 06:15 marked in Attendance', (await mark(ROBO, one, SAT, { lines: ['ROBO', 'CHROMIA'], inTime: '06:15' })).status, 200);
  const before = (await rowOf(CHROMIA, one)).days[0];
  expect('Chromia shows the ERP and the In-Time from Attendance', [before?.shifts[0]?.erp, before?.shifts[0]?.inTime, before?.shifts[0]?.outTime], ['Robo + Chromia', '06:15', '']);
  at(SAT, '15:00');
  const first = await put(ROBO, one, SAT, 0, [{ description: 'Chromia Line Primer Room', toTime: '10:45' }, { description: 'Printing', toTime: '14:00' }, { description: 'Polishing' }], 'Primer drum changed');
  expect('three activities saved on the Robo tablet', first.status, 200);
  const onChromia = (await rowOf(CHROMIA, one)).days[0];
  expect('the Chromia tablet shows them, and the remarks', [shown(onChromia?.shifts[0]), onChromia?.remarks],
    [['Chromia Line Primer Room In-10:45', 'Printing 10:45-14:00', 'Polishing 14:00-Out'], 'Primer drum changed']);
  expect('the last one is left open, not ended by the clock', await prisma.dailyActivityEntry.findMany({ where: { day: { operatorId: one } }, orderBy: { position: 'asc' }, select: { fromTime: true, toTime: true } }),
    [{ fromTime: null, toTime: '10:45' }, { fromTime: '10:45', toTime: '14:00' }, { fromTime: '14:00', toTime: null }]);
  at(SAT, '18:54');
  expect('Out 18:54 marked in Attendance', (await mark(CHROMIA, one, SAT, { lines: ['ROBO', 'CHROMIA'], inTime: '06:15', outTime: '18:54' })).status, 200);
  expect('and the page has it', (await rowOf(ROBO, one)).days[0]?.shifts[0]?.outTime, '18:54');

  // ── Editing on the other ERP ──
  const edit = await put(CHROMIA, one, SAT, 1, [{ description: 'Primer Room', toTime: '11:00' }, { description: 'Printing' }], 'Edited');
  expect('edited on the Chromia tablet', edit.status, 200);
  const onRobo = (await rowOf(ROBO, one)).days[0];
  expect('the Robo tablet shows the edit', [shown(onRobo?.shifts[0]), onRobo?.remarks, onRobo?.version], [['Primer Room In-11:00', 'Printing 11:00-Out'], 'Edited', 2]);
  expect('still one record for the operator and date', await prisma.dailyActivityDay.count({ where: { operatorId: one } }), 1);

  // ── What is refused ──
  const refused = async (activities: Activity[]) => (await put(ROBO, one, SAT, 2, activities)).body.error;
  expectMatch('past the Out-Time', await refused([{ description: 'x', toTime: '19:00' }]), /^Activity 1: 07:00 PM is outside the Attendance time \(06:15 AM to 06:54 PM\)/);
  expectMatch('before the In-Time', await refused([{ description: 'x', toTime: '05:00' }]), /05:00 AM is outside/);
  expectMatch('overlapping', await refused([{ description: 'x', toTime: '10:00' }, { description: 'y', fromTime: '09:00' }]), /^Activity 2: Activity 1 ends at 10:00 AM/);
  expectMatch('with no description', await refused([{ description: ' ' }]), /Say what was done/);
  expect('nothing refused was stored', shown((await rowOf(ROBO, one)).days[0]?.shifts[0]), ['Primer Room In-11:00', 'Printing 11:00-Out']);
  expect('a screen opened before that edit cannot write over it', [(await put(ROBO, one, SAT, 1, [{ description: 'old' }])).status, (await put(ROBO, one, SAT, 1, [{ description: 'old' }])).body.error], [409, CHANGED_ELSEWHERE]);
  const race = await Promise.all([put(ROBO, one, SAT, 2, [{ description: 'A' }]), put(CHROMIA, one, SAT, 2, [{ description: 'B' }])]);
  expect('two saves at once: one is kept, the other told', race.map((r) => r.status).sort(), [200, 409]);

  // ── Attendance is never written from here ──
  const stored = await prisma.attendanceDay.findFirst({ where: { operatorId: one, date: SAT } });
  await send(dailyActivitiesApi, ROBO, 'PUT', 'day', {
    operatorId: one, date: SAT, version: 3, remarks: '', inTime: '01:00', outTime: '02:00', lines: 'ROBO', erp: 'Robo',
    shifts: [{ shiftNo: 1, inTime: '01:00', outTime: '02:00', lines: 'ROBO', activities: [{ description: 'Robo line' }] }],
  });
  expect('times and lines sent with a save change nothing in Attendance', await prisma.attendanceDay.findFirst({ where: { operatorId: one, date: SAT } }), stored);

  // ── Attendance corrected afterwards ──
  await put(ROBO, one, SAT, 4, [{ description: 'x', toTime: '08:00' }, { description: 'y' }]);
  at(SAT, '19:30');
  expect('the In-Charge corrects the Out-Time', (await mark(INCHARGE, one, SAT, { lines: ['ROBO'], inTime: '06:15', outTime: '19:10' })).status, 200);
  const corrected = (await rowOf(CHROMIA, one)).days[0]?.shifts[0];
  expect('the page follows, and the last activity still ends at the Out-Time', [corrected?.erp, corrected?.outTime, shown(corrected)], ['Robo', '19:10', ['x In-08:00', 'y 08:00-Out']]);

  // ── Called back the same day: a second shift in the same row ──
  at(SAT, '21:00');
  expect('a second shift marked in', (await mark(CHROMIA, one, SAT, { shiftNo: 2, lines: ['CHROMIA'], inTime: '21:00' })).status, 200);
  expect('its activity is entered beside the first shift’s', (await put(CHROMIA, one, SAT, 5, [{ description: 'Night work' }], '', 2)).status, 200);
  const both = await rowOf(ROBO, one);
  expect('one row, one date, two shifts', [both.days.length, both.days[0]?.shifts.map(shown)], [1, [['x In-08:00', 'y 08:00-Out'], ['Night work In-Out']]]);

  // ── A night shift: entered the morning it ends ──
  at(SAT, '22:00');
  await mark(ROBO, two, SAT, { lines: ['ROBO'], inTime: '22:00' });
  at(SUN, '02:00');
  const running = await rowOf(ROBO, two);
  expect('after midnight the shift still running is on the page, on its own date', running.days.map((d) => [d.date, d.shifts.length]), [[SAT, 1], [SUN, 0]]);
  at(SUN, '06:10');
  await mark(ROBO, two, SAT, { lines: ['ROBO'], inTime: '22:00', outTime: '06:10' });
  const nightly = await put(ROBO, two, SAT, 0, [{ description: 'Robo line', toTime: '01:30' }, { description: 'Cleaning' }]);
  expect('its activities are entered that morning', nightly.status, 200);
  expectMatch('and held to its own times', (await put(ROBO, two, SAT, 1, [{ description: 'x', toTime: '07:00' }])).body.error, /outside the Attendance time \(10:00 PM to 06:10 AM\)/);
  const morning = await rowOf(CHROMIA, two);
  expect('last night’s first, then today', morning.days.map((d) => [d.date, d.shifts.map(shown)]), [[SAT, [['Robo line In-01:30', 'Cleaning 01:30-Out']]], [SUN, []]]);
  expect('the operator’s second shift, still open, keeps that date on the page', (await rowOf(ROBO, one)).days.map((d) => d.date).includes(SAT), true);
  expect('only what is on the page can be saved: yesterday’s first shift is not', (await put(ROBO, one, SAT, 6, [{ description: 'late' }], '', 1)).status, 409);

  // ── A new date is a new record ──
  at(MON, '06:00');
  expect('two days later neither is on the page', (await rowOf(ROBO, two)).days.map((d) => d.date), [MON]);
  expect('and an earlier date is refused', [(await put(ROBO, two, SAT, 1, [{ description: 'late' }])).body.error, (await put(ROBO, two, '2032-01-20', 0, [{ description: 'early' }])).body.error], [TODAY_ONLY, TODAY_ONLY]);
  await mark(ROBO, two, MON, { lines: ['ROBO'], inTime: '06:00' });
  expect('nothing at all is not saved', (await put(ROBO, two, MON, 0, [])).body.error, NOTHING_TO_SAVE);
  expect('a remark alone is', (await put(ROBO, two, MON, 0, [], 'Training day')).status, 200);
  expect('each date has its own record', (await prisma.dailyActivityDay.findMany({ where: { operatorId: two }, orderBy: { date: 'asc' }, select: { date: true, remarks: true } })), [{ date: SAT, remarks: '' }, { date: MON, remarks: 'Training day' }]);

  // ── Leave, and the trail ──
  const away = await operator('away', 9003);
  await prisma.attendanceLeave.create({ data: { date: MON, operatorId: away, leaveType: 'INFORMED' } });
  expect('an operator on leave all day says so', (await rowOf(ROBO, away)).days.map((d) => [d.onLeaveAllDay, d.shifts.length]), [[true, 0]]);
  const trail = await prisma.chromiaAuditLog.findMany({ where: { entity: 'DailyActivityDay', userId: { in: OURS } }, orderBy: { occurredAt: 'asc' } });
  expect('every save left its trail, the first as a new record', [trail.length > 5, trail[0]?.action, trail[1]?.action], [true, 'CREATE', 'UPDATE']);
  expect('an unknown path is not found', (await send(dailyActivitiesApi, ROBO, 'GET', 'export')).status, 404);
}

async function cleanUp() {
  await prisma.dailyActivityEntry.deleteMany({ where: { day: { operatorId: { in: made } } } });
  await prisma.dailyActivityDay.deleteMany({ where: { operatorId: { in: made } } });
  await prisma.attendanceLeave.deleteMany({ where: { operatorId: { in: made } } });
  await prisma.attendanceDay.deleteMany({ where: { operatorId: { in: made } } });
  await prisma.attendanceOperator.deleteMany({ where: { id: { in: made } } });
  await prisma.chromiaAuditLog.deleteMany({ where: { userId: { in: OURS } } });
}

testDatabaseOnly();
main()
  .catch((e) => { failures += 1; console.error(e); })
  .finally(async () => {
    await cleanUp().catch((e) => { failures += 1; console.error('clean-up:', e); });
    await prisma.$disconnect();
    console.log(`\n${checks} checks, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  });
