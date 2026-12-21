/**
 * THE DAILY ACTIVITIES CHECK (19 Dec 2026) — driven through the API the Robo
 * and Chromia screens share, on a simulated plant clock, with the attendance
 * marked through Attendance's own API, as the tablets mark it.
 *
 *   npm run test:activities      (against a *_test database only)
 *
 * It makes its own operators (named WF-ACT…), and removes them and their rows.
 * The same file is in Chromia ERP and Robo ERP (21 Dec 2026), as the module is.
 */
import * as XLSX from 'xlsx-js-style';
import { attendanceApi } from '@/lib/attendance/server';
import { NOT_YOURS, ONLY_TODAY } from '@/lib/plantAccess';
import { sheetRows, type RecordLines } from '@/lib/daily-activities/downloads';
import { CHANGED_ELSEWHERE, NOTHING_TO_SAVE, NO_IN_TIME, TODAY_ONLY } from '@/lib/daily-activities/activities';
import { NOT_YET, dailyActivitiesApi } from '@/lib/daily-activities/server';
import { prisma } from '@/lib/prisma';

const SAT = '2032-01-10';
const SUN = '2032-01-11';
const MON = '2032-01-12';

const ROBO = { id: 'wf-robo', role: 'ROBO', branch: 'SHOP_FLOOR', name: 'WF Robo tablet' };
const CHROMIA = { id: 'wf-chromia', role: 'CHROMIA', branch: 'SHOP_FLOOR', name: 'WF Chromia tablet' };
const INCHARGE = { id: 'wf-incharge', role: 'PLANT_INCHARGE', branch: 'SHOP_FLOOR', name: 'WF in-charge' };
const OURS = [ROBO.id, CHROMIA.id, INCHARGE.id];
const NAMES = [ROBO.name, CHROMIA.name, INCHARGE.name];
type Who = typeof ROBO;

/**
 * The audit trail of our saves. Each ERP keeps it in its own table (its own
 * lib/actionLog.ts): Chromia ERP in chromia_audit_log, by user id; Robo ERP in
 * action_log, by the user's name. This check reads whichever this ERP has.
 */
interface Logged { changes?: { payload?: { action?: string } }; payload?: { action?: string } }
interface Trail { findMany(args: object): Promise<Logged[]>; deleteMany(args: object): Promise<unknown> }
const audit = prisma as unknown as { chromiaAuditLog?: Trail; actionLog?: Trail };
const ourSaves = async () => (audit.chromiaAuditLog
  ? await audit.chromiaAuditLog.findMany({ where: { entity: 'DailyActivityDay', userId: { in: OURS } }, orderBy: { occurredAt: 'asc' } })
  : await audit.actionLog!.findMany({ where: { model: 'DailyActivityDay', actor: { in: NAMES } }, orderBy: { createdAt: 'asc' } })
).map((r) => r.changes?.payload?.action ?? r.payload?.action);
const clearTrail = () => audit.chromiaAuditLog
  ? audit.chromiaAuditLog.deleteMany({ where: { userId: { in: OURS } } })
  : audit.actionLog!.deleteMany({ where: { actor: { in: NAMES } } });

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
interface Shift { shiftNo: number; line: string; inTime: string; outTime: string; outDate: string; activities: Activity[] }
interface Day { date: string; version: number; remarks: string; onLeaveAllDay: boolean; shifts: Shift[] }
interface Row { operatorId: string; operatorName: string; isActive: boolean; days: Day[] }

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
/** Which of this check's own operators the page lists, in its order. */
const ours = async (who: Who) => (await rowsOf(who)).map((r) => r.operatorId).filter((id) => made.includes(id));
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
  // ── Only the operators marked in on the date (owner, 21 Dec 2026) ──
  const two = await operator('second', 9002);
  const one = await operator('first', 9001);
  at(SAT, '06:15');
  expect('nobody marked in yet: neither is on the page', await ours(ROBO), []);

  // ── The owner's example, entered on one tablet and read on the other ──
  expect('nothing can be entered before the In-Time', (await put(ROBO, one, SAT, 0, [{ description: 'x' }])).body.error, NO_IN_TIME);
  expect('In 06:15 marked in Attendance', (await mark(ROBO, one, SAT, { lines: ['ROBO', 'CHROMIA'], inTime: '06:15' })).status, 200);
  expect('marked in, they are listed on both ERPs’ pages; the other is not', [await ours(ROBO), await ours(CHROMIA)], [[one], [one]]);
  const before = (await rowOf(CHROMIA, one)).days[0];
  expect('Chromia shows the Line and the In-Time from Attendance', [before?.shifts[0]?.line, before?.shifts[0]?.inTime, before?.shifts[0]?.outTime], ['Robo + Chromia', '06:15', '']);
  at(SAT, '15:00');
  const first = await put(ROBO, one, SAT, 0, [{ description: 'Chromia Line Primer Room', toTime: '10:45' }, { description: 'Printing', toTime: '14:00' }, { description: 'Polishing' }], 'Primer drum changed');
  expect('three activities saved on the Robo tablet', first.status, 200);
  const onChromia = (await rowOf(CHROMIA, one)).days[0];
  expect('the Chromia tablet shows them, and the remarks', [shown(onChromia?.shifts[0]), onChromia?.remarks],
    [['Chromia Line Primer Room In-10:45', 'Printing 10:45-14:00', 'Polishing 14:00-Out'], 'Primer drum changed']);
  expect('the last one is left open, not ended by the clock', await prisma.dailyActivityEntry.findMany({ where: { day: { operatorId: one } }, orderBy: { position: 'asc' }, select: { fromTime: true, toTime: true } }),
    [{ fromTime: null, toTime: '10:45' }, { fromTime: '10:45', toTime: '14:00' }, { fromTime: '14:00', toTime: null }]);
  const early = await put(CHROMIA, one, SAT, 1, [{ description: 'Printing', toTime: '02:00' }]);
  expectMatch('02:00 typed for 14:00 is refused before the Out-Time is marked too', early.body.error, /02:00 is before the In-Time \(06:15\).*type 14:00/);
  at(SAT, '18:54');
  expect('Out 18:54 marked in Attendance', (await mark(CHROMIA, one, SAT, { lines: ['ROBO', 'CHROMIA'], inTime: '06:15', outTime: '18:54' })).status, 200);
  expect('and the page has it', (await rowOf(ROBO, one)).days[0]?.shifts[0]?.outTime, '18:54');

  // ── Editing on the other ERP ──
  const edit = await put(CHROMIA, one, SAT, 1, [{ description: 'Primer Room', toTime: '11:00' }, { description: 'Printing' }], 'Edited');
  expect('edited on the Chromia tablet', edit.status, 200);
  const onRobo = (await rowOf(ROBO, one)).days[0];
  expect('the Robo tablet shows the edit', [shown(onRobo?.shifts[0]), onRobo?.remarks, onRobo?.version], [['Primer Room In-11:00', 'Printing 11:00-Out'], 'Edited', 2]);
  expect('the same save sent again, its answer having been lost, is not refused', [(await put(CHROMIA, one, SAT, 1, [{ description: 'Primer Room', toTime: '11:00' }, { description: 'Printing' }], 'Edited')).status, (await rowOf(ROBO, one)).days[0]?.version], [200, 2]);
  expect('still one record for the operator and date', await prisma.dailyActivityDay.count({ where: { operatorId: one } }), 1);

  // ── What is refused ──
  const refused = async (activities: Activity[]) => (await put(ROBO, one, SAT, 2, activities)).body.error;
  expectMatch('past the Out-Time', await refused([{ description: 'x', toTime: '19:00' }]), /^Activity 1: 19:00 is outside the Attendance time \(06:15 to 18:54\)/);
  expectMatch('before the In-Time', await refused([{ description: 'x', toTime: '05:00' }]), /05:00 is outside/);
  expectMatch('overlapping', await refused([{ description: 'x', toTime: '10:00' }, { description: 'y', fromTime: '09:00' }]), /^Activity 2: Activity 1 ends at 10:00/);
  expectMatch('with no description', await refused([{ description: ' ' }]), /Say what was done/);
  expect('nothing refused was stored', shown((await rowOf(ROBO, one)).days[0]?.shifts[0]), ['Primer Room In-11:00', 'Printing 11:00-Out']);
  expect('a screen opened before that edit cannot write over it', [(await put(ROBO, one, SAT, 1, [{ description: 'old' }])).status, (await put(ROBO, one, SAT, 1, [{ description: 'old' }])).body.error], [409, CHANGED_ELSEWHERE]);
  const race = await Promise.all([put(ROBO, one, SAT, 2, [{ description: 'A' }]), put(CHROMIA, one, SAT, 2, [{ description: 'B' }])]);
  expect('two saves at once: one is kept, the other told', race.map((r) => r.status).sort(), [200, 409]);

  // ── Attendance is never written from here ──
  const stored = await prisma.attendanceDay.findFirst({ where: { operatorId: one, date: SAT } });
  await send(dailyActivitiesApi, ROBO, 'PUT', 'day', {
    operatorId: one, date: SAT, version: 3, remarks: '', inTime: '01:00', outTime: '02:00', lines: 'ROBO', line: 'Robo',
    shifts: [{ shiftNo: 1, inTime: '01:00', outTime: '02:00', lines: 'ROBO', activities: [{ description: 'Robo line' }] }],
  });
  expect('times and lines sent with a save change nothing in Attendance', await prisma.attendanceDay.findFirst({ where: { operatorId: one, date: SAT } }), stored);

  // ── Attendance corrected afterwards ──
  await put(ROBO, one, SAT, 4, [{ description: 'x', toTime: '08:00' }, { description: 'y' }]);
  at(SAT, '19:30');
  expect('the In-Charge corrects the Out-Time', (await mark(INCHARGE, one, SAT, { lines: ['ROBO'], inTime: '06:15', outTime: '19:10' })).status, 200);
  const corrected = (await rowOf(CHROMIA, one)).days[0]?.shifts[0];
  expect('the page follows, and the last activity still ends at the Out-Time', [corrected?.line, corrected?.outTime, shown(corrected)], ['Robo', '19:10', ['x In-08:00', 'y 08:00-Out']]);

  // ── Called back the same day: a second shift in the same row ──
  at(SAT, '21:00');
  expect('a second shift marked in', (await mark(CHROMIA, one, SAT, { shiftNo: 2, lines: ['CHROMIA'], inTime: '21:00' })).status, 200);
  expect('its activity is entered beside the first shift’s', (await put(CHROMIA, one, SAT, 5, [{ description: 'Night work' }], '', 2)).status, 200);
  const both = await rowOf(ROBO, one);
  expect('one row, one date, two shifts', [both.days.length, both.days[0]?.shifts.map(shown)], [1, [['x In-08:00', 'y 08:00-Out'], ['Night work In-Out']]]);

  // ── A night shift: on the date of its In-Time, never the next ──
  at(SAT, '22:00');
  await mark(ROBO, two, SAT, { lines: ['ROBO'], inTime: '22:00' });
  const register = (await send(attendanceApi, ROBO, 'GET', `day?date=${SAT}`)).body.rows as { operatorId: string }[];
  expect('both marked in: listed in Attendance’s own order', await ours(ROBO), [...new Set(register.map((r) => r.operatorId))].filter((id) => id === one || id === two));
  at(SUN, '02:00');
  expect('after midnight a shift begun yesterday is not on today’s page', (await ours(ROBO)).includes(two), false);
  at(SUN, '06:10');
  await mark(ROBO, two, SAT, { lines: ['ROBO'], inTime: '22:00', outTime: '06:10' });
  expect('nor once its Out-Time is marked this morning', (await ours(CHROMIA)).includes(two), false);
  expect('so the tablet cannot enter it the next morning', (await put(ROBO, two, SAT, 0, [{ description: 'Robo line' }])).body.error, TODAY_ONLY);
  const nightly = await put(INCHARGE, two, SAT, 0, [{ description: 'Robo line', toTime: '01:30' }, { description: 'Cleaning' }]);
  expect('the In-Charge enters it on its own date', nightly.status, 200);
  expectMatch('held to its own times', (await put(INCHARGE, two, SAT, 1, [{ description: 'x', toTime: '07:00' }])).body.error, /outside the Attendance time \(22:00 to 06:10\)/);
  const saturday = ((await send(dailyActivitiesApi, INCHARGE, 'GET', `day?date=${SAT}`)).body.rows as Row[]).find((r) => r.operatorId === two);
  expect('and its record stays with that date', saturday?.days.map((d) => [d.date, d.shifts.map(shown)]), [[SAT, [['Robo line In-01:30', 'Cleaning 01:30-Out']]]]);
  expect('yesterday’s shift of another operator is refused to the tablet too', (await put(ROBO, one, SAT, 6, [{ description: 'late' }], '', 1)).body.error, TODAY_ONLY);

  // ── A shift that ended late in the evening: entered on its own date ──
  const late = await operator('late', 9005);
  at(SAT, '14:00');
  await mark(CHROMIA, late, SAT, { lines: ['CHROMIA'], inTime: '14:00' });
  at(SAT, '23:50');
  await mark(CHROMIA, late, SAT, { lines: ['CHROMIA'], inTime: '14:00', outTime: '23:50' });
  expect('before midnight it is on the page, and entered there', [(await ours(ROBO)).includes(late), (await put(ROBO, late, SAT, 0, [{ description: 'Chromia line', toTime: '19:00' }, { description: 'Packing' }])).status], [true, 200]);
  expectMatch('held to its own times', (await put(ROBO, late, SAT, 1, [{ description: 'x', toTime: '23:55' }])).body.error, /outside the Attendance time \(14:00 to 23:50\)/);
  at(SUN, '08:30');
  expect('the next morning it is not on the page', (await ours(ROBO)).includes(late), false);

  // ── A new date is a new record ──
  at(MON, '06:00');
  expect('two days later neither is on the page', (await ours(ROBO)).filter((id) => id === two || id === late), []);
  expect('an earlier date is refused, and a date still to come', [(await put(ROBO, two, SAT, 1, [{ description: 'late' }])).body.error, (await put(ROBO, two, '2032-01-20', 0, [{ description: 'early' }])).body.error], [TODAY_ONLY, NOT_YET]);
  await mark(ROBO, two, MON, { lines: ['ROBO'], inTime: '06:00' });
  expect('nothing at all is not saved', (await put(ROBO, two, MON, 0, [])).body.error, NOTHING_TO_SAVE);
  expect('a remark alone is', (await put(ROBO, two, MON, 0, [], 'Training day')).status, 200);
  expect('each date has its own record', (await prisma.dailyActivityDay.findMany({ where: { operatorId: two }, orderBy: { date: 'asc' }, select: { date: true, remarks: true } })), [{ date: SAT, remarks: '' }, { date: MON, remarks: 'Training day' }]);

  // ── Earlier dates: the In-Charge's, not the tablet's ──
  at(MON, '09:00');
  const asks = (who: Who, path: string) => send(dailyActivitiesApi, who, 'GET', path);
  expect('the tablets cannot open an earlier date', [(await asks(ROBO, `day?date=${SAT}`)).body.error, (await asks(CHROMIA, `day?date=${SUN}`)).status], [ONLY_TODAY, 403]);
  expect('but today asked for by name, they can', (await asks(ROBO, `day?date=${MON}`)).status, 200);
  expect('nobody opens a date still to come', (await asks(INCHARGE, 'day?date=2032-01-13')).body.error, NOT_YET);
  const then = await asks(INCHARGE, `day?date=${SAT}`);
  const lateThen = (then.body.rows as Row[]).find((r) => r.operatorId === late);
  expect('the In-Charge opens it, as the page was that day', [then.status, then.body.date, then.body.today, lateThen?.days.map((d) => [d.date, d.shifts.map(shown)])],
    [200, SAT, MON, [[SAT, [['Chromia line In-19:00', 'Packing 19:00-Out']]]]]);
  const v = lateThen?.days[0]?.version ?? 0;
  expect('the tablet cannot change it', (await put(ROBO, late, SAT, v, [{ description: 'changed' }])).body.error, TODAY_ONLY);
  const fix = (body: object) => send(dailyActivitiesApi, INCHARGE, 'PUT', 'day', { operatorId: late, date: SAT, remarks: 'Corrected by the In-Charge', page: SAT, ...body });
  const fixed = await fix({ version: v, shifts: [{ shiftNo: 1, activities: [{ description: 'Chromia line', toTime: '18:00' }, { description: 'Packing' }] }] });
  expect('the In-Charge can, and is answered with that date’s page', [fixed.status, fixed.body.date], [200, SAT]);
  expectMatch('under the same rules', (await fix({ version: v + 1, shifts: [{ shiftNo: 1, activities: [{ description: 'x', toTime: '23:58' }] }] })).body.error, /outside the Attendance time \(14:00 to 23:50\)/);
  expect('and never for a date still to come', (await fix({ date: '2032-01-13', version: 0, shifts: [] })).body.error, NOT_YET);
  expect('and the tablets’ page for today is as it was: they are not on it', (await ours(CHROMIA)).includes(late), false);

  // ── Downloads: the In-Charge's only, from the shared records ──
  const raw = async (who: Who, path: string) => {
    (globalThis as { __attendanceUser?: unknown }).__attendanceUser = who;
    return dailyActivitiesApi(new Request(`http://localhost/api/x/${path}`), [path.split('?')[0] as string]);
  };
  expect('the tablets are refused the records and the spreadsheet', [(await asks(ROBO, 'records?period=ALL')).body.error, (await asks(CHROMIA, 'records?period=ALL')).status, (await raw(ROBO, 'export?period=ALL')).status, (await raw(CHROMIA, 'export?period=ALL')).status], [NOT_YOURS, 403, 403, 403]);
  const found = await asks(INCHARGE, `records?operatorId=${late}&period=RANGE&from=${SAT}&to=${MON}`);
  const recs = found.body.records as RecordLines[];
  expect('one operator’s records for a period, with the times the page shows', recs.map((r) => [r.date, r.remarks, r.shifts.map((s) => [s.line, s.inTime, s.outTime, s.activities.map((x) => `${x.no} ${x.description} ${x.from}-${x.to}`)])]),
    [[SAT, 'Corrected by the In-Charge', [['Chromia', '14:00', '23:50', ['1 Chromia line 14:00-18:00', '2 Packing 18:00-23:50']]]]]);
  const datesOf = async (q: string) => ((await asks(INCHARGE, `records?operatorId=${two}&${q}`)).body.records as RecordLines[]).map((r) => r.date);
  expect('Today, Yesterday, Any Single Date, Last Week, Last Month and All Records',
    [await datesOf('period=TODAY'), await datesOf('period=YESTERDAY'), await datesOf(`period=DATE&date=${SAT}`), await datesOf('period=LAST_WEEK'), await datesOf('period=LAST_MONTH'), await datesOf('period=ALL')],
    [[MON], [], [SAT], [SAT, MON], [SAT, MON], [SAT, MON]]);
  at(MON, '00:10'); // still Sunday in UTC
  expect('ten past midnight is the new day in IST', [await datesOf('period=TODAY'), await datesOf('period=YESTERDAY')], [[MON], []]);
  at(SUN, '23:55');
  expect('five to midnight is still the old one', [await datesOf('period=TODAY'), await datesOf('period=YESTERDAY')], [[], [SAT]]);
  at(MON, '09:00');
  const all = (await asks(INCHARGE, `records?operatorId=${two}&period=ALL`)).body.records as RecordLines[];
  const sheet = await raw(INCHARGE, `export?operatorId=${two}&period=ALL`);
  const book = XLSX.read(Buffer.from(await sheet.arrayBuffer()), { type: 'buffer' });
  const read = XLSX.utils.sheet_to_json(book.Sheets['Daily Activities'] as XLSX.WorkSheet, { defval: '' });
  expect('the spreadsheet holds exactly the rows on screen', [sheet.status, read], [200, sheetRows(all).map((r) => Object.fromEntries(Object.entries(r)))]);
  expectMatch('and is named for the operator and the period', sheet.headers.get('Content-Disposition'), /filename="Daily-Activities_WF-ACT-second-\d+_all\.xlsx"/);
  at(MON, '06:00'); // where the checks below expect the clock

  // ── The operator list: + Add Operator on either page is Attendance's own API ──
  const name = `WF-ACT new ${RealDate.now()}`;
  expect('the line tablet cannot add an operator', (await send(attendanceApi, ROBO, 'POST', 'operators', { name })).status, 403);
  const added = await send(attendanceApi, INCHARGE, 'POST', 'operators', { name });
  const newcomer = String(added.body.id);
  made.push(newcomer);
  expect('one the In-Charge adds joins the roster, and is not listed until marked in', [added.status, (await ours(ROBO)).includes(newcomer)], [201, false]);
  await mark(ROBO, newcomer, MON, { lines: ['ROBO'], inTime: '06:00' });
  const last = async () => [(await rowsOf(ROBO)).at(-1)?.operatorName, (await rowsOf(CHROMIA)).at(-1)?.operatorName];
  expect('marked in, they are the last row on both ERPs’ pages', await last(), [name, name]);
  await send(attendanceApi, INCHARGE, 'PATCH', `operators/${newcomer}`, { name: `${name} B` });
  expect('a new name shows', await last(), [`${name} B`, `${name} B`]);
  await send(attendanceApi, INCHARGE, 'PATCH', `operators/${newcomer}`, { isActive: false });
  expect('taken off the roster that day, their shift keeps them on the page, marked so', (await rowsOf(ROBO)).find((r) => r.operatorId === newcomer)?.isActive, false);

  // ── Leave, and the trail ──
  const away = await operator('away', 9003);
  await prisma.attendanceLeave.create({ data: { date: MON, operatorId: away, leaveType: 'INFORMED' } });
  expect('an operator on leave all day, not marked in, is not listed', (await ours(ROBO)).includes(away), false);
  const list = (await send(attendanceApi, ROBO, 'GET', `day?date=${MON}`)).body.rows as { operatorId: string; inTime: string }[];
  expect('the page lists exactly the operators Attendance has marked in that day, in its order',
    (await rowsOf(ROBO)).map((r) => r.operatorId), [...new Set(list.filter((r) => r.inTime).map((r) => r.operatorId))]);

  // ── The In-Time taken back in Attendance ──
  const wrong = await operator('wrong', 9004);
  await mark(ROBO, wrong, MON, { lines: ['ROBO'], inTime: '06:00' });
  await put(ROBO, wrong, MON, 0, [{ description: 'Robo line' }], 'A note');
  await prisma.attendanceDay.updateMany({ where: { operatorId: wrong, date: MON }, data: { inTime: null } });
  expect('nothing more is entered', (await put(ROBO, wrong, MON, 1, [{ description: 'Robo line' }, { description: 'More' }])).body.error, NO_IN_TIME);
  expect('what was entered still shows, so it can be taken off', shown((await rowOf(CHROMIA, wrong))?.days[0]?.shifts[0]), ['Robo line In-Out']);
  expect('and taken off, nothing is left and they are off the page', [(await put(ROBO, wrong, MON, 1, [])).status, (await ours(CHROMIA)).includes(wrong)], [200, false]);

  const trail = await ourSaves();
  expect('every save left its trail, the first as a new record', [trail.length > 5, trail[0], trail[1]], [true, 'dailyActivities.day.add', 'dailyActivities.day.edit']);
  expect('an unknown path is not found', (await send(dailyActivitiesApi, ROBO, 'GET', 'everything')).status, 404);
}

async function cleanUp() {
  await prisma.dailyActivityEntry.deleteMany({ where: { day: { operatorId: { in: made } } } });
  await prisma.dailyActivityDay.deleteMany({ where: { operatorId: { in: made } } });
  await prisma.attendanceLeave.deleteMany({ where: { operatorId: { in: made } } });
  await prisma.attendanceDay.deleteMany({ where: { operatorId: { in: made } } });
  await prisma.attendanceOperator.deleteMany({ where: { id: { in: made } } });
  await clearTrail();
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
