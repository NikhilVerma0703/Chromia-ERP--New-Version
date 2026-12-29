// What Chromia printed on finished-goods slabs (printed-rules.ts says why). Reads only; NEVER THROWS — a failed read
// answers an empty map and the slab reads as its base stone, exactly as before this file.
import { prisma } from "@/lib/prisma";
import { CATALOGUE_COLOURS } from "@/lib/catalogue/colours";
import { PRINTED_STATUSES, familyNames, printOf, slabNoOf, type ChromiaPrint } from "./printed-rules";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

/** The design names a Chromia name may be spelt as: the catalogue's and the design aliases' canonical names. */
export async function knownDesigns(): Promise<string[]> {
  const [aliases, master]: [Array<{ canonical: string }>, Array<{ design: string }>] = await Promise.all([
    db.designAlias.findMany({ select: { canonical: true } }).catch(() => []),
    db.commercialDesignCode.findMany({ select: { design: true } }).catch(() => []),
  ]);
  return [...new Set([...CATALOGUE_COLOURS.map((c: { name: string }) => c.name), ...aliases.map((a) => a.canonical), ...master.map((m) => m.design)])];
}

/** Every Chromia design family's one name (printed-rules familyNames): the whole register's names with how many
 *  slabs each printed, against the known designs. One small read; never throws (an empty map: each slab reads as its
 *  own version's family name). */
export async function chromiaFamilies(): Promise<Map<string, string>> {
  try {
    const [designs, counts, known]: [Array<{ id: string; name: string }>, Array<{ plannedDesignId: string | null; _count: { _all: number } }>, string[]] = await Promise.all([
      db.chromiaDesign.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
      db.chromiaSlab.groupBy({ by: ["plannedDesignId"], where: { status: { in: [...PRINTED_STATUSES] }, plannedDesignId: { not: null } }, _count: { _all: true } }),
      knownDesigns(),
    ]);
    const n = new Map(counts.map((c) => [String(c.plannedDesignId), Number(c._count?._all ?? 0)]));
    return familyNames(designs.map((d) => ({ name: d.name, slabs: n.get(d.id) ?? 0 })), known);
  } catch (e) {
    console.error("[chromia] design families could not be read; each version reads as its own family:", e);
    return new Map();
  }
}

/** EVERY slab Chromia has printed, by finished-goods slab number (a whole-number slabNo). One read of the Chromia
 *  register; never throws (an empty map: every slab reads as its stone, as before). */
export async function printedIndex(families?: ReadonlyMap<string, string>): Promise<Map<number, ChromiaPrint>> {
  const out = new Map<number, ChromiaPrint>();
  try {
    const names = families ?? await chromiaFamilies();
    const recs: Array<{ slabNo: string; status: string; plannedDesign: { name: string } | null }> = await db.chromiaSlab.findMany({
      where: { status: { in: [...PRINTED_STATUSES] }, plannedDesignId: { not: null } },
      select: { slabNo: true, status: true, plannedDesign: { select: { name: true } } },
    });
    for (const r of recs) {
      if (!/^\d+$/.test(r.slabNo)) continue;
      const n = Number(r.slabNo);
      if (!Number.isSafeInteger(n) || n <= 0) continue;
      const p = printOf({ status: String(r.status), designName: r.plannedDesign?.name ?? null }, names);
      if (p) out.set(n, p);
    }
  } catch (e) {
    console.error("[chromia] printed slabs could not be read; slabs read as their base stone:", e);
  }
  return out;
}

/** slab number → what Chromia printed on it, for the slabs it has printed. */
export async function readPrinted(slabNumbers: ReadonlyArray<number>, families?: ReadonlyMap<string, string>): Promise<Map<number, ChromiaPrint>> {
  const out = new Map<number, ChromiaPrint>();
  try {
    const byNo = new Map<string, number>();
    for (const n of slabNumbers) { const s = slabNoOf(Number(n)); if (s) byNo.set(s, Number(n)); }
    if (!byNo.size) return out;
    const names = families ?? await chromiaFamilies();
    const keys = [...byNo.keys()];
    for (let i = 0; i < keys.length; i += 2000) {
      const recs: Array<{ slabNo: string; status: string; plannedDesign: { name: string } | null }> = await db.chromiaSlab.findMany({
        where: { slabNo: { in: keys.slice(i, i + 2000) } },
        select: { slabNo: true, status: true, plannedDesign: { select: { name: true } } },
      });
      for (const r of recs) {
        const p = printOf({ status: String(r.status), designName: r.plannedDesign?.name ?? null }, names);
        const n = byNo.get(r.slabNo);
        if (p && n !== undefined) out.set(n, p);
      }
    }
  } catch (e) {
    console.error("[chromia] printed designs could not be read; slabs read as their base stone:", e);
  }
  return out;
}

/** The finished-goods slab numbers of every CHROMIA slab Chromia has finished (the packable ones), with their print. */
export async function packableChromiaSlabs(families?: ReadonlyMap<string, string>): Promise<Map<number, ChromiaPrint>> {
  try {
    const rows: Array<{ slabNumber: number }> = await db.finishedSlab.findMany({ where: { status: "CHROMIA" }, select: { slabNumber: true } });
    const all = await readPrinted(rows.map((r) => Number(r.slabNumber)), families);
    return new Map([...all].filter(([, p]) => p.packable));
  } catch (e) {
    console.error("[chromia] packable slabs could not be read:", e);
    return new Map();
  }
}
