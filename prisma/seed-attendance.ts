import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

/**
 * The attendance roster — the plant's operators, in the plant's own order.
 *
 * THE ORDER IS THE DATA. It is the order the line is called in, which the
 * owner gave as a numbered list, and it is NOT alphabetical: Jagadeesh V,
 * Rajesh, Saravanan .L, Kiran… A screen or a sheet that sorts it into
 * "Aaquib Arafat, Jagadeesh V, Kiran…" is a different document from the register the
 * floor keeps, so `sortOrder` is what every reader orders by and nothing
 * re-sorts it. See lib/attendance/server.ts (listOperators).
 *
 * Spelling is the owner's too, down to the space in "Saravanan .L" and the
 * stop in "Ukumar.M": these are the names as the register writes them. The
 * list is the main ERP's roster as it stood on 19 Dec 2026.
 *
 * Idempotent, like every seed here — running it twice puts the list back the
 * way it is written below without touching anybody's attendance, and an
 * operator added on the floor since (further down the order) is left alone.
 */
const ROSTER = [
  "Jagadeesh V",
  "Rajesh",
  "Saravanan .L",
  "Kiran",
  "Praveen Kumar S.",
  "Venkatraj K",
  "Ukumar.M",
  "Aaquib Arafat",
  "Sebul",
  "Mani Bharathi",
  "Piku Mandal",
  "Sabi",
];

/** The same people as an older copy of this list wrote them. They are renamed,
 *  not added again, so their attendance stays with them. */
const RENAMED = [
  ["Jagadeesh", "Jagadeesh V"],
  ["Praveen S.", "Praveen Kumar S."],
  ["Venkatraj", "Venkatraj K"],
  ["U Kumar", "Ukumar.M"],
  ["Aaquib", "Aaquib Arafat"],
  ["Yogender Reddy", "Yougendra Reddy .J"],
];

/** On the older list and no longer on the roster: switched off, never removed. */
const LEFT = ["Shiva", "Yougendra Reddy .J"];

async function main() {
  for (const [was, name] of RENAMED) {
    if (await prisma.attendanceOperator.findUnique({ where: { name } })) continue;
    await prisma.attendanceOperator.updateMany({ where: { name: was }, data: { name } });
  }
  await prisma.attendanceOperator.updateMany({ where: { name: { in: LEFT } }, data: { isActive: false } });
  for (const [i, name] of ROSTER.entries()) {
    const sortOrder = i + 1;
    await prisma.attendanceOperator.upsert({
      where: { name },
      update: { sortOrder, isActive: true },
      create: { name, sortOrder },
    });
  }
  const listed = await prisma.attendanceOperator.findMany({
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { sortOrder: true, name: true, isActive: true },
  });
  console.log(`Attendance roster (${listed.length}):`);
  for (const o of listed) console.log(`  ${String(o.sortOrder).padStart(2)}  ${o.name}${o.isActive ? '' : ' (off the roster)'}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
