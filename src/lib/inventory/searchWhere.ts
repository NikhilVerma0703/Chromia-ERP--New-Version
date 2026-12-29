// Shared filter builder for the inventory search + KPI routes, so the KPI
// cards always describe exactly what the table shows.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "@/lib/prisma";
import { approvalBook, slabApprovalKey, type DesignAliasRow } from "@/lib/inventory/approvalKey";
import { normalizeBatch } from "@/lib/normalizeBatch";
import { NONE, customerKey, MULTI_FILTER_KEYS } from "@/lib/inventory/filterValues";
import { piAnyOf, bayAnyOf, gradeAnyOf, markAnyOf, customerAnyOf, thicknessAnyOf, sourceAnyOf } from "@/lib/inventory/multiFilter";
import { CUT_GRADES, CUT_MARKS } from "@/lib/inventory/grading";
import { parseSlabMark } from "@/lib/fab/slabMark";
import { canonThickness, thicknessSpellings } from "@/lib/thickness";
import { ttlMemo } from "@/lib/ttlMemo";
import { sourceFilterWhere } from "@/lib/inventory/slabSource";
import { printedIndex } from "@/lib/chromia/printed";
import { printMatchesTerm } from "@/lib/chromia/printed-rules";

const db = prisma as any;

/**
 * The `slabThickness` condition for one chosen thickness: EVERY stored spelling
 * of it, not the one string the dropdown happened to send.
 *
 * fg_finished_slab.slab_thickness is free text, so one thickness is several
 * strings — "12 mm" alongside "1.2 cm" and "12mm" (owner, 2026-09-30: 12 mm is
 * spelled "12 mm" from now on; scripts/0093 rewrites the old rows, and this has
 * to be right before AND after it runs). An exact match on "12 mm" would show
 * the 12 mm card's number and then list only the rows already rewritten. So
 * the column's own distinct values are read (a GROUP BY over a few hundred
 * strings) and every one that canonicalises to the same thickness is matched.
 * A value canonThickness does not recognise — "3 cm to 2 cm" — matches only
 * itself, exactly as before.
 */
export async function slabThicknessWhere(value: string): Promise<any> {
  const canon = canonThickness(value);
  if (!canon) return value;
  let stored: (string | null)[] = [];
  try {
    stored = await storedThicknessSpellings();
  } catch (e) {
    // Degrade to the value as sent plus its canonical spelling rather than
    // failing the whole search; say so, because it can under-return.
    console.error("slabThicknessWhere: could not read the stored spellings", e);
  }
  const spellings = thicknessSpellings(value, [canon, ...stored]);
  return spellings.length === 1 ? spellings[0] : { in: spellings };
}

/** How long one read of the column's spellings answers for, in this server
 *  process. The set is a handful of strings that changes when somebody types
 *  a new spelling into a slab edit (the finished-goods sync writes the
 *  canonical one) — and scripts/0093 is rewriting the old ones away. */
export const THICKNESS_SPELLINGS_TTL_MS = 60_000;

/**
 * Every distinct slab_thickness stored, read at most once a minute per server
 * process (and once at a time: concurrent requests share the read in flight;
 * lib/ttlMemo). It was a GROUP BY over the whole of fg_finished_slab ahead of
 * EVERY thickness-filtered request — the list and its KPI cards each paid it,
 * one round trip and ~8 ms before their own queries could start. A failed read
 * is not kept: the next request asks again.
 */
export const storedThicknessSpellings = ttlMemo(THICKNESS_SPELLINGS_TTL_MS, async (): Promise<(string | null)[]> => {
  const rows: any[] = await db.finishedSlab.groupBy({ by: ["slabThickness"], where: { slabThickness: { not: null } } });
  return rows.map((r) => r.slabThickness);
});

// ═══════════════════════ THE MARK, AND WHY "CUT" IS AN OR ═══════════════════
//
// THE INCIDENT. Until 2026-09-03 fabrication OVERWROTE a cut slab's grade with
// 'CTS' (lib/fab/markQcSlabCts.ts), which destroyed the polishing line's A/B/C
// verdict. The owner: "grade should be A/B/C like normal, and the MARK is CTS
// or sampling." So the routing state moves to its own column — polish_qc
// .slab_mark (scripts/0057) and fg_finished_slab.slab_mark (scripts/0070) —
// and the grade goes back to meaning quality.
//
// THE HOLE THAT OPENS IF NOTHING ELSE CHANGES, which is why this block exists.
// Every inventory surface identifies a cut slab by its GRADE and nothing
// anywhere filtered by the MARK. So the moment new slabs stop carrying
// grade='CTS' the dropdown option disappears (it is built from live values),
// the KPI card reads zero, the register's CTS column empties — and there is no
// way left on the screen to find a slab that has been cut. That is worse than
// the bug being fixed.
//
// MEASURED ON LIVE NEON, 2026-09-03, BEFORE 0070/0071/0072 RAN — EVERY BULLET
// BELOW IS NOW SUPERSEDED. Read it as history and see the re-measurement after
// it; acting on these four numbers today is acting on a yard that no longer
// exists:
//   * 62 slabs read grade='CTS' — 60 on the floor, 2 already DISPATCHED. All 62
//     also carry slab_mark='CTS' on their polish_qc row.
//   * No slab anywhere reads SAMPLE, in either column. Every other polish_qc
//     row is FULL_SLAB.
//   * fg_finished_slab.slab_mark DOES NOT EXIST YET — scripts/0070 is written
//     and unapplied (checked against information_schema on the live database).
//   * 1,615 slabs have NO grade at all (1,309 on the floor). That number is the
//     reason wholeSlabWhere() spells out `grade IS NULL OR grade NOT IN (...)`
//     rather than trusting a bare notIn: in SQL, NULL NOT IN ('CTS','SAMPLE')
//     is NULL, so an ungraded slab is neither cut nor whole and 1,309 slabs
//     would drop out of the "Full slab" filter without a word.
//
// THE RULE, and it is the whole safety property here: A CUT SLAB IS ONE WHOSE
// GRADE SAYS CUT **OR** WHOSE MARK SAYS CUT. Never the mark alone — that would
// lose the 62 legacy rows the day the filter shipped, because the owner is
// collecting their real A/B/C verdicts by hand and their grade stays 'CTS'
// until he does. Never the grade alone — that is the hole above. Both signals
// are live through the whole changeover, so both are asked.
//
// ══════════ AND THEN THE GRADE BELT WAS CUT AWAY, LATER THE SAME DAY ════════
//
// Everything above describes a changeover in which BOTH signals were live.
// That is no longer the world, and the paragraph that used to sit here — "on a
// database without the column each clause collapses to exactly the grade-only
// filter that runs today, the same 62 slabs, no 500, no empty screen" — IS NOW
// FALSE. It is kept deleted deliberately: a stale justification is how the next
// person re-introduces the bug.
//
// What happened: scripts/0070 landed, so fg_finished_slab.slab_mark EXISTS; and
// then scripts/0071 and 0072 moved all 63 of those slabs from grade 'CTS' to
// grade 'B', on the owner's decision, because their real A/B/C verdicts are
// unrecoverable.
//
// RE-MEASURED ON LIVE NEON, 2026-09-03, AFTER 0070/0071/0072:
//   * ZERO rows in fg_finished_slab and ZERO in polish_qc carry grade 'CTS' or
//     'SAMPLE'. The grade arm of every OR below now matches NOTHING AT ALL.
//   * 63 rows carry slab_mark = 'CTS' (60 AVAILABLE, 1 status CTS, 2 already
//     DISPATCHED) — 61 of them on the floor, and every one of those 61 reads
//     grade 'B'. No row anywhere reads SAMPLE, in either column.
//   * On-floor total 16,628 = A 8,304 + B 3,424 + C 2,346 + A2 859 + Trial 384
//     + ungraded 1,311. The MARK is the only signal left that says "cut".
//
// SO THE `hasMark = false` BRANCH NO LONGER DEGRADES TO YESTERDAY'S ANSWER — IT
// DEGRADES TO ZERO. A grade-only clause does not under-report the cut slabs any
// more, it reports that there are none, over a floor holding 61 that have been
// cut; and `?mark=FULL_SLAB`, its complement, lists all 61 as whole sellable
// stock. That is not a degraded answer, it is a confident wrong one.
//
// THE RULE FOR THIS FILE FROM HERE ON: ANYTHING THAT CANNOT CONFIRM THE MARK
// MUST FAIL CLOSED. Every clause below still TAKES `hasMark` — the grade arm
// stays, so the day a routing state reappears in the grade column it is caught
// again — but a `false` no longer produces a clause. It throws, the route
// answers an error, and somebody makes a phone call. The alternative is a
// screen that says "no cut slabs here" and a lorry.

/** Prisma could not read fg_finished_slab.slab_mark — and it is THAT, not a
 *  database in trouble.
 *
 *  Two different failures mean the same thing to us and both must be caught:
 *    * P2022, the column is not in the database (scripts/0070 unapplied);
 *    * a PrismaClientValidationError, the generated client does not know the
 *      field. Real today: schema.prisma declares slabMark but this working copy
 *      has not re-run `prisma generate`, so node_modules/.prisma knows slabMark
 *      on PolishQc only. The build runs generate, so deployed code will not see
 *      this — but a query built on a wrong assumption here would 500 the whole
 *      inventory page, and the message names the field either way.
 *
 *  Anything else — a dropped connection, a timeout — is NOT this and is
 *  rethrown by the callers, so one bad second cannot latch a process into
 *  grade-only reads for its whole life while looking perfectly healthy. */
export function isMissingSlabMarkError(e: any): boolean {
  return e?.code === "P2022" || /slab_mark|slabMark/.test(String(e?.message || ""));
}

/** One probe per process, memoised as a promise so concurrent requests share it.
 *
 *  WHY A PROBE AND NOT users.ts's "run it and re-filter in JS": you cannot
 *  re-derive in JS a column the database does not have, and buildInventoryWhere
 *  BUILDS a where clause rather than running one, so there is no query here to
 *  catch a failure from. The closest fitting pattern is the other half of the
 *  same idea — finishedSlab.ts's slabMarkColumnMissing, which asks once and
 *  then runs the narrower query. This asks once and then builds the narrower
 *  clause.
 *
 *  A NEGATIVE VERDICT IS NO LONGER LATCHED FOR THE LIFE OF THE PROCESS, and
 *  that change is the whole point of this hunk. The old comment here said a
 *  latched `false` was harmless because "the process keeps filtering on the
 *  grade, which is precisely what it does today". After scripts/0071 and 0072
 *  the grade filter matches nothing (see the block at the top of this file), so
 *  one misclassified error at boot used to leave that instance reporting a yard
 *  with no cut slabs in it until somebody restarted it. Now the clause builders
 *  refuse to answer on a `false` — and this expires it as well, the same way
 *  finishedSlab.ts's RECHECK_MS does, so a process that probed during the
 *  window before scripts/0070 landed picks the column up within a minute
 *  instead of needing a restart. It is also LOGGED: "missing" is a real
 *  operational event now, not a quiet fallback.
 *
 *  A POSITIVE verdict IS still latched for the process: the column cannot go
 *  away underneath us, and re-probing every minute for a fact that cannot
 *  change would be a query per minute per instance for nothing.
 *
 *  A transient failure is NOT cached either way: the cache is cleared and the
 *  error rethrown, so the route reports the outage instead of quietly serving
 *  half the cut slabs as if that were the whole answer. */
let slabMarkProbe: Promise<boolean> | null = null;
/** When a `false` verdict stops being trusted and is re-probed. 0 while the
 *  cached verdict is `true` (which never expires) or unset. */
let slabMarkRecheckAt = 0;
/** Same minute finishedSlab.ts gives its own missing-column memo, on purpose:
 *  the two halves of this rule must not disagree about how stale is stale. */
const MARK_RECHECK_MS = 60_000;

export function slabMarkAvailable(): Promise<boolean> {
  if (slabMarkRecheckAt && Date.now() >= slabMarkRecheckAt) {
    slabMarkProbe = null; // a "missing" verdict has gone stale — ask again
    slabMarkRecheckAt = 0;
  }
  if (!slabMarkProbe) {
    slabMarkProbe = (async () => {
      try {
        await db.finishedSlab.findFirst({ select: { slabMark: true } }); // SELECT slab_mark ... LIMIT 1
        slabMarkRecheckAt = 0; // proven present; nothing to re-probe
        return true;
      } catch (e: any) {
        if (!isMissingSlabMarkError(e)) throw e;
        slabMarkRecheckAt = Date.now() + MARK_RECHECK_MS;
        // LOUD, because every cut-slab count and filter is about to refuse to
        // answer until this clears, and "the inventory screen is erroring" with
        // nothing in the log is a much longer evening than this line.
        console.error(
          "[searchWhere] fg_finished_slab.slab_mark is unreadable — every cut/whole filter will refuse to answer until this clears. Re-probing in %dms. %s",
          MARK_RECHECK_MS,
          String(e?.message ?? e),
        );
        return false;
      }
    })().catch((e) => {
      slabMarkProbe = null; // transient — let the next request ask again
      slabMarkRecheckAt = 0;
      throw e;
    });
  }
  return slabMarkProbe;
}

/** Append clauses to `where.AND` without trampling what is already there.
 *  The design filter writes `where.AND` and approvedOnlyWhere appends to it, so
 *  a plain assignment here would silently drop one of them — dropping the
 *  approval clause would show Sales stock an admin master-hid. */
export function andWhere(where: any, ...clauses: any[]): any {
  const use = clauses.filter(Boolean);
  if (!use.length) return where;
  const prev = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  return { ...where, AND: [...prev, ...use] };
}

/** Is this filter value one of the two cut states (CTS / SAMPLE)? Compared
 *  case-insensitively because it arrives off a query string; the value used in
 *  the clause is the canonical upper-case one, since both columns store exactly
 *  that (all 63 live marks read 'CTS', and 0070's CHECK constraint allows the
 *  mark nothing else; no row in either column reads 'SAMPLE' yet). */
function cutValueOf(v: string): string | null {
  const up = v.trim().toUpperCase();
  return (CUT_GRADES as readonly string[]).includes(up) ? up : null;
}

/** NO MARK, NO ANSWER — the fail-closed end of every clause below.
 *
 *  Until scripts/0071 and 0072 ran, a clause built without the mark collapsed
 *  to the grade rule and returned exactly what these screens printed yesterday:
 *  fewer cut slabs than the truth, but never zero, and never a whole-stock list
 *  with a cut slab in it. Those two scripts regraded all 63 cut slabs from
 *  'CTS' to 'B', so the grade arm now matches NOTHING — measured on live Neon
 *  2026-09-03: zero rows with grade 'CTS' or 'SAMPLE' in either table, 61 cut
 *  slabs on the floor, every one of them grade 'B', mark 'CTS'.
 *
 *  So the grade-only clause stopped being a smaller answer and became a WRONG
 *  one: `anyCutWhere` counts 0 of 61, and `wholeSlabWhere` — its complement —
 *  hands back all 61 already-cut slabs as whole sellable stock. A Sales user
 *  filtering "Full slab" would be looking at a list that is 61 slabs too long,
 *  with nothing on the screen saying so.
 *
 *  Refusing costs somebody a phone call about an inventory screen that is
 *  erroring. Answering costs an already-cut slab on a customer's lorry, and the
 *  customer finds out. So this throws, the route answers an error, and the
 *  screen says it could not tell. */
function noMarkNoAnswer(fn: string): never {
  throw new Error(
    `${fn}: fg_finished_slab.slab_mark could not be read, and the grade column no ` +
      `longer carries the cut signal (scripts/0071 and 0072 regraded all 63 cut slabs ` +
      `to 'B'). Refusing to answer rather than reporting a floor with no cut slabs on it.`,
  );
}

/** Slabs cut in ONE named way — what `?grade=CTS` and `?mark=CTS` both mean.
 *  Grade OR mark; see the rule above. Matching is exact on both sides, exactly
 *  as the grade filter has always been: the dropdown offers values read back
 *  out of the columns, so an exact compare is what makes an offered option
 *  return its rows.
 *
 *  The grade arm STAYS even though nothing matches it today: it costs one OR
 *  arm, and it is what catches a routing state the day one reappears in the
 *  grade column. Without the mark, though, it is the whole clause and it finds
 *  nobody — so that branch refuses. */
export function cutSignalWhere(value: string, hasMark: boolean): any {
  const byGrade = { grade: value };
  return hasMark ? { OR: [byGrade, { slabMark: value }] } : noMarkNoAnswer("cutSignalWhere");
}

/** Slabs cut in ANY way — the KPI card's and the register's "how much of this
 *  stock has been cut". CTS and SAMPLE together, from either signal. Without
 *  the mark this would count 0 of the 61 cut slabs on the floor, so it refuses
 *  instead — the KPI card shows "?" rather than a confident zero. */
export function anyCutWhere(hasMark: boolean): any {
  const byGrade = { grade: { in: [...CUT_GRADES] } };
  return hasMark ? { OR: [byGrade, { slabMark: { in: [...CUT_MARKS] } }] } : noMarkNoAnswer("anyCutWhere");
}

/** Slabs still whole — the exact complement of anyCutWhere, which is the same
 *  set dispatch will still let out as a full slab (grading.ts slabBlocksDispatch
 *  ORs the two signals the same way).
 *
 *  THIS IS THE CLAUSE THAT LOADS A LORRY. `?mark=FULL_SLAB` is a list of stock
 *  somebody may sell whole; a cut slab appearing on it is the failure the whole
 *  mark column exists to prevent. Without the mark the notCutGrade arm alone
 *  calls all 61 already-cut slabs whole (they read grade 'B' since scripts/0072),
 *  so that branch refuses rather than answering.
 *
 *  The `grade: null` arm is load-bearing: 1,311 slabs on the floor have no grade
 *  and would vanish from this filter under a bare notIn — in SQL, NULL NOT IN
 *  ('CTS','SAMPLE') is NULL, so an ungraded slab would be neither cut nor whole. */
export function wholeSlabWhere(hasMark: boolean): any {
  const notCutGrade = { OR: [{ grade: null }, { grade: { notIn: [...CUT_GRADES] } }] };
  return hasMark ? { AND: [notCutGrade, { slabMark: { notIn: [...CUT_MARKS] } }] } : noMarkNoAnswer("wholeSlabWhere");
}

/** A design name as the exact search compares it: case and spacing aside. */
export function designNameKey(v: unknown): string {
  return String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** The where-clause for a design search whose term is EXACTLY a design's shown name, or null when no design is (then
 *  the contains-search answers). A stone's shown name is its alias canonical, else itself; a slab Chromia printed
 *  answers only for its print (its family, or Chromia's own name), never its stone. Never throws: a failed read is
 *  "no exact match", and the contains-search answers as before. */
export async function exactDesignWhere(term: string, aliases: Array<{ variant: string; canonical: string }>): Promise<any | null> {
  try {
    const want = designNameKey(term);
    if (!want) return null;
    const canon = new Map(aliases.map((a) => [designNameKey(a.variant), String(a.canonical)]));
    const shown = (raw: string) => canon.get(designNameKey(raw)) ?? raw;
    const raws: string[] = (await db.finishedSlab.groupBy({ by: ["design"], where: { design: { not: null } } }))
      .map((r: any) => String(r.design ?? "")).filter(Boolean);
    const stoneRaws = raws.filter((r) => designNameKey(shown(r)) === want);
    const printed = await printedIndex();
    const printedHere = [...printed]
      .filter(([, p]) => designNameKey(p.design) === want || designNameKey(p.chromiaName) === want).map(([n]) => n);
    if (!stoneRaws.length && !printedHere.length) return null;
    const byStone = stoneRaws.length
      ? [{ AND: [{ design: { in: stoneRaws } }, ...(printed.size ? [{ slabNumber: { notIn: [...printed.keys()] } }] : [])] }]
      : [];
    return { OR: [...byStone, ...(printedHere.length ? [{ slabNumber: { in: printedHere } }] : [])] };
  } catch (e) {
    console.error("[inventory] exact design search could not be read; the contains-search answers:", e);
    return null;
  }
}

/** `within` is for a login that sees one stock only (operatorStock): an exact design name counts when a slab of that
 *  stock carries it, so what the login may not see never decides what it finds. Left out, as every other caller leaves
 *  it, the search is what it always was. It narrows nothing else: the caller still adds its own clause. */
export async function buildInventoryWhere(searchParams: URLSearchParams, within?: any): Promise<any> {
  // SEVERAL VALUES IN ONE FILTER (owner, 17 Nov 2026): the eight pick-lists may
  // arrive more than once (?grade=A&grade=B). A filter picked ONCE is exactly the
  // clause it always was, built by the blocks below, untouched: `q` answers the
  // FIRST value of the key, trimmed, exactly as before (so a hand-typed
  // ?grade=&grade=B is still "no grade filter"; review of 17 Nov 2026). Only a
  // filter holding two or more DIFFERENT non-blank values counts as several:
  // `q` answers "" for it, so those blocks skip it, and the block at the foot
  // builds its OR (lib/inventory/multiFilter).
  const all = (k: string) => [...new Set(searchParams.getAll(k).map((v) => v.trim()).filter(Boolean))];
  const several = (k: string) => MULTI_FILTER_KEYS.includes(k) && all(k).length > 1;
  const q = (k: string) => (several(k) ? "" : (searchParams.get(k) ?? "").trim());
  const where: any = {};
  // Clauses that cannot be one top-level key because they span two columns
  // (grade OR mark). Merged through andWhere at the bottom so they cannot
  // clobber the design filter's `where.AND`.
  const extraAnd: any[] = [];
  if (q("design")) {
    // Search by the CANONICAL (displayed) name: a term matches a slab when the
    // name it is SHOWN under contains the term. A raw variant that was merged
    // away (e.g. "Arva White Trial" -> "Trial") no longer matches its old text.
    const term = q("design");
    const aliases: any[] = await db.designAlias.findMany({ select: { variant: true, canonical: true } }).catch(() => []);
    // AN EXACT NAME IS EXACTLY THAT (owner, 12 Dec 2026: "When i type a design name i should get exactly that if there is
    // an exact match"): when the term IS a design's shown name (case and spacing aside) — a stone's, through its alias,
    // or a Chromia print's — only that design comes back ("Taj" is Taj, not Taj Vein and Taj Mahal); otherwise the
    // search is the contains-search it always was, below.
    const exact = await exactDesignWhere(term, aliases);
    if (exact) where.AND = [exact];
    if (exact && within && !(await db.finishedSlab.count({ where: { AND: [within, exact] } }))) delete where.AND;
  }
  if (q("design") && !where.AND) {
    const term = q("design");
    const aliases: any[] = await db.designAlias.findMany({ select: { variant: true, canonical: true } }).catch(() => []);
    const hit = (v: string) => v.toLowerCase().includes(term.toLowerCase());
    const matchingVariants = aliases.filter((a) => hit(a.canonical)).map((a) => a.variant);
    const nonMatchingVariants = aliases.filter((a) => !hit(a.canonical)).map((a) => a.variant);
    const byStone = [
      {
        OR: [
          { design: { contains: term, mode: "insensitive" } },
          ...(matchingVariants.length ? [{ design: { in: matchingVariants, mode: "insensitive" } }] : []),
        ],
      },
      ...(nonMatchingVariants.length ? [{ design: { notIn: nonMatchingVariants, mode: "insensitive" } }] : []),
    ];
    // A SLAB CHROMIA PRINTED IS ITS PRINTED DESIGN (the owner, 12 Dec 2026: "if something is printed on brilliant
    // white it should not come up in search results of brilliant white"; lib/chromia/printed-rules): it never answers
    // for the stone it was printed on, and answers for its printed design, or Chromia's own name for it. A failed
    // Chromia read (printedIndex never throws) leaves the search exactly as it was.
    const printed = await printedIndex();
    if (!printed.size) where.AND = byStone;
    else {
      const answering = [...printed].filter(([, p]) => printMatchesTerm(p, term)).map(([n]) => n);
      where.AND = [{
        OR: [
          { AND: [...byStone, { slabNumber: { notIn: [...printed.keys()] } }] },
          ...(answering.length ? [{ slabNumber: { in: answering } }] : []),
        ],
      }];
    }
  }
  if (q("batch")) where.batchKey = normalizeBatch(q("batch"));
  // NONE asks for rows where the column is NULL — 922 slabs have no grade and 3,525 no
  // bay, and there was previously no way to filter for either. Empty string still means
  // "any", so this cannot be reached by leaving a filter blank. No row currently holds
  // the literal "__none__", though nothing on the write side rejects it: the slab edit
  // route takes free text for grade, bay and thickness.
  if (q("thickness")) where.slabThickness = q("thickness") === NONE ? null : await slabThicknessWhere(q("thickness"));
  // GRADE — and, for the two CUT values only, the mark as well.
  //
  // `?grade=CTS` has to keep meaning what the person clicking it means: "show
  // me the slabs that have been cut." That fact now lives in the MARK and only
  // in the mark — scripts/0071 and 0072 regraded all 63 legacy rows to 'B', so
  // asking the grade alone returns NOTHING, not half. A filter that silently
  // under-returns is the failure this whole change is guarding against, and one
  // that returns nothing at all is the same failure at full size, so the cut
  // values fan out to `grade = X OR mark = X` and refuse when the mark is
  // unreadable (cutSignalWhere).
  //
  // Every other grade (A, A2, B, C, Trial, Printing) is untouched and stays an
  // exact match on the grade column: those are quality verdicts, the mark
  // knows nothing about them, and a slab graded A that fabrication later cut
  // is still — correctly — a grade A slab in this filter.
  if (q("grade")) {
    const raw = q("grade");
    const cut = raw === NONE ? null : cutValueOf(raw);
    if (cut) extraAnd.push(cutSignalWhere(cut, await slabMarkAvailable()));
    else where.grade = raw === NONE ? null : raw;
  }
  // MARK — what became of the physical slab, beside how good the stone is:
  // FULL_SLAB / CTS / SAMPLE (src/lib/fab/slabMark.ts). New filter, and the one
  // that keeps a cut slab findable once the grade stops saying so.
  //
  // Parsed through parseSlabMark, so "cts" and "full slab" read as the person
  // meant them and anything outside the three states is NOT guessed at — it
  // applies no filter, the same way an unknown `source` value does above,
  // rather than 500ing or silently returning nothing.
  //
  // CTS/SAMPLE OR the grade, for the reason spelt out at the top of this file.
  // FULL_SLAB is the exact complement — not merely `mark = FULL_SLAB`, because
  // an un-backfilled row can read FULL_SLAB while its grade says CTS, and
  // listing that slab as whole is how an already-cut slab gets onto a lorry.
  //
  // Both branches now THROW when the mark cannot be read, so this filter can
  // 500 where it used to answer. That is deliberate: the grade arm alone would
  // call all 61 cut slabs whole (see noMarkNoAnswer). An unparseable value is
  // still not a filter at all rather than an error — that is a typo, not a
  // failure to read the column.
  if (q("mark")) {
    const mark = parseSlabMark(q("mark"));
    if (mark) {
      const hasMark = await slabMarkAvailable();
      extraAnd.push(mark === "FULL_SLAB" ? wholeSlabWhere(hasMark) : cutSignalWhere(mark, hasMark));
    }
  }
  if (q("bay")) where.bayNumber = q("bay") === NONE ? null : { contains: q("bay"), mode: "insensitive" };
  if (q("status")) where.status = q("status");
  // PI is exact: it is picked from values already in the column. Customer is NOT exact —
  // see below. Neither field is new information: the slab list API applies no `select`,
  // so both are already on every row it returns.
  if (q("pi")) where.reservedForPi = q("pi") === NONE ? null : q("pi");
  if (q("customer")) {
    const term = q("customer");
    if (term === NONE) where.customer = null;
    else {
      // Match every spelling that folds to the same customer, not the raw string — see
      // customerKey. Same shape as the design clause above, which resolves variants
      // through DesignAlias for exactly this reason.
      // Code review 27 Oct 2026 (E2E-73): groupBy, not findMany({ distinct }) -- Prisma does
      // not push `distinct` down to SQL, so this read the customer of every reserved and
      // dispatched slab on each list, KPI and export call. Only the set of spellings is used.
      const rows: any[] = await db.finishedSlab
        .groupBy({ by: ["customer"], where: { customer: { not: null } } })
        .catch(() => []);
      const key = customerKey(term);
      const spellings = rows
        .map((r) => r.customer)
        .filter((c: unknown): c is string => typeof c === "string" && customerKey(c) === key);
      // `in` whenever anything folds to this key -- NOT only when several do. The option
      // label is cleaned for display, so it is not necessarily an exact column value; a
      // customer stored once as "Heda Granites," would match nothing on an exact compare.
      where.customer = spellings.length ? { in: spellings } : term;
    }
  }
  // Where the row CAME FROM — the QC autolink, the bulk upload, or entered or
  // corrected by hand: a bulk-upload or QC slab corrected by hand counts as by
  // hand, not bulk upload or QC (owner, 26 Oct 2026; see
  // lib/inventory/slabSource.ts). `source` is a Prisma ENUM column, so an
  // unknown value does not match nothing the way a free-text filter would —
  // Prisma refuses it and the route answers 500. The dropdown only offers
  // these three, but the HTTP surface takes anything; a value off the list
  // means no filter. Through extraAnd, so its OR cannot overwrite another.
  const bySource = sourceFilterWhere(q("source"));
  if (bySource) extraAnd.push(bySource);
  // ---- several values in one filter: any of them (OR), each the clause its single pick makes ----
  if (several("thickness")) {
    const resolved = await Promise.all(all("thickness").map(async (v) => (v === NONE ? null : await slabThicknessWhere(v))));
    extraAnd.push(thicknessAnyOf(resolved));
  }
  if (several("grade")) {
    const values = all("grade");
    // The mark is asked for only when a cut value is among them, as the single pick asks.
    const hasMark = values.some((v) => v !== NONE && cutValueOf(v)) ? await slabMarkAvailable() : false;
    extraAnd.push(gradeAnyOf(values, cutValueOf, (cut) => cutSignalWhere(cut, hasMark)));
  }
  if (several("mark")) {
    const marks = [...new Set(all("mark").map((v) => parseSlabMark(v)).filter((m): m is NonNullable<typeof m> => m != null))];
    if (marks.length) {
      const hasMark = await slabMarkAvailable();
      extraAnd.push(markAnyOf(marks, () => wholeSlabWhere(hasMark), (m) => cutSignalWhere(m, hasMark)));
    }
  }
  if (several("bay")) extraAnd.push(bayAnyOf(all("bay")));
  // Status stays a top-level key: the KPI cards read `where.status` to know a status was asked for (kpiCounts).
  if (several("status")) where.status = { in: all("status") };
  if (several("pi")) extraAnd.push(piAnyOf(all("pi")));
  if (several("customer")) {
    const values = all("customer");
    const rows: any[] = values.some((v) => v !== NONE)
      ? await db.finishedSlab.groupBy({ by: ["customer"], where: { customer: { not: null } } }).catch(() => [])
      : [];
    extraAnd.push(customerAnyOf(values, rows.map((r) => r.customer).filter((c: unknown): c is string => typeof c === "string")));
  }
  if (several("source")) extraAnd.push(sourceAnyOf(all("source"), sourceFilterWhere));
  if (q("rw") === "1") where.rwStatus = "RW Required and ongoing";
  if (q("slab")) {
    const n = Number(q("slab"));
    if (Number.isFinite(n)) where.slabNumber = n;
    else where.barcode = { contains: q("slab"), mode: "insensitive" }; // non-numeric -> barcode search
  }
  return extraAnd.length ? andWhere(where, ...extraAnd) : where;
}

/** One (design, batch) pair of unapproved stock, and WHY it is withheld:
 *  `hidden` — the design is hidden from Sales by the master (an admin's
 *  choice, not a queue) — or not approved yet (the approval queue). */
export interface UnapprovedPair { design: string | null; batch: string | null; hidden: boolean }

/** The pairs behind getUnapprovedSlabNumbers. Throws on a failed read (the
 *  callers decide what a failure means).
 *
 *  THE SAME QUESTION, ASKED THE SAME WAY, AS THE APPROVAL SCREEN. Both build an
 *  approvalBook (lib/inventory/approvalKey) from the same three reads and ask
 *  it about each slab's key. This used to look the raw design up in the alias
 *  table exactly (`amap.get(design)`) and compare the result with the approved
 *  list exactly, while the screen resolved the design through
 *  buildDesignResolver — which folds capitals and spaces — before comparing.
 *  On live Neon on 7 Oct 2026 that put 4 slabs of "Tajmahal" on the screen as
 *  approved (the approval is under "Taj Mahal") while this withheld them from
 *  Sales and the Salesforce stock feed, and 110 more the other way round. The
 *  key is built in ONE place because the slab intake form and the approve
 *  route write approvals against it too: a second derivation is a row stored
 *  under a key nobody looks up.
 *
 *  THE ALIAS READ NO LONGER DEGRADES TO "NO MERGES". It ended `.catch(() =>
 *  [])`, unlike the other three, so a failed read silently filed every merged
 *  variant under its own spelling — and a variant of a design an admin HID
 *  from Sales then passed this gate, because the hide is kept under the
 *  canonical name. The aliases are half the key, so they fail with the rest:
 *  strict callers (Sales routes, the Salesforce push) refuse, the others
 *  degrade exactly as they already do for the approval list.
 *
 *  `preloaded` is the alias table as a caller already read it. The Salesforce
 *  stock push passes the rows it publishes with, so the gate and the push file
 *  every design from ONE read: two reads either side of a merge would withhold
 *  a slab under one name and publish it under the other. */
async function readUnapprovedPairs(preloaded?: ReadonlyArray<DesignAliasRow>): Promise<UnapprovedPair[]> {
  const [combos, aliases, approved, hiddenRows] = await Promise.all([
    db.$queryRaw`SELECT DISTINCT design, batch_number AS batch FROM fg_finished_slab`,
    preloaded ?? db.designAlias.findMany({ select: { variant: true, canonical: true } }),
    db.$queryRaw`SELECT design, batch FROM fg_sales_approved_batch`,
    db.$queryRaw`SELECT design FROM fg_sales_hidden_design WHERE batch = ''`,
  ]);
  const book = approvalBook({ aliases: aliases as any[], approved: approved as any[], hidden: hiddenRows as any[] });
  const pendingPairs: UnapprovedPair[] = [];
  for (const c of combos as any[]) {
    const state = book.stateOf(slabApprovalKey(book.resolve, c.design, c.batch));
    if (state !== "approved") pendingPairs.push({ design: c.design ?? null, batch: c.batch ?? null, hidden: state === "hidden" });
  }
  return pendingPairs;
}

/**
 * Slab numbers of UNAPPROVED (pending or master-hidden) stock. Approval is
 * decided per (canonical design, display batch); this resolves it back to the
 * raw rows. Small result in practice (only new/unticked stock).
 *
 * `aliases`: the alias table as the caller already read it — see
 * readUnapprovedPairs. Omitted, the gate reads it itself.
 */
export async function getUnapprovedSlabNumbers(strict = false, aliases?: ReadonlyArray<DesignAliasRow>): Promise<number[]> {
  try {
    const pendingPairs = await readUnapprovedPairs(aliases);
    if (!pendingPairs.length) return [];
    const rows: any[] = await db.finishedSlab.findMany({
      where: { OR: pendingPairs.map((p) => ({ design: p.design, batchNumber: p.batch })) },
      select: { slabNumber: true },
    });
    return rows.map((r) => r.slabNumber);
  } catch (e) {
    if (strict) throw e; // WRITE routes must fail CLOSED
    return [];           // read views degrade to showing approved-known state
  }
}

/**
 * The same withheld stock, SPLIT BY WHY — for a figure that says "awaiting
 * approval". /api/inventory/summary's register marks a row pending only when
 * `designApproved && !batchApproved`: a design the admin HID is not waiting
 * for anybody, and a dispatched slab is not waiting either. So:
 *   slabNumbers        — every withheld slab (exactly getUnapprovedSlabNumbers)
 *   awaitingApproval   — ON-HAND slabs of pairs genuinely in the queue
 *   hiddenOnHand       — on-hand slabs of designs hidden from Sales
 * STRICT: a failed read throws.
 */
export async function getUnapprovedStock(): Promise<{ slabNumbers: number[]; awaitingApproval: number; hiddenOnHand: number }> {
  const pairs = await readUnapprovedPairs();
  if (!pairs.length) return { slabNumbers: [], awaitingApproval: 0, hiddenOnHand: 0 };
  const pairKey = (design: string | null, batch: string | null) => JSON.stringify([design, batch]);
  const hiddenOf = new Map(pairs.map((p) => [pairKey(p.design, p.batch), p.hidden]));
  const rows: any[] = await db.finishedSlab.findMany({
    where: { OR: pairs.map((p) => ({ design: p.design, batchNumber: p.batch })) },
    select: { slabNumber: true, design: true, batchNumber: true, status: true },
  });
  let awaitingApproval = 0, hiddenOnHand = 0;
  for (const r of rows) {
    if (String(r.status) === "DISPATCHED" || String(r.status) === "NOT_FOUND") continue;
    if (hiddenOf.get(pairKey(r.design ?? null, r.batchNumber ?? null))) hiddenOnHand += 1;
    else awaitingApproval += 1;
  }
  return { slabNumbers: rows.map((r) => r.slabNumber), awaitingApproval, hiddenOnHand };
}

/** Wrap a where clause so unapproved stock is excluded (approved-only view).
 *
 *  `strict` decides what a failed approval read means. Default (false): the
 *  view degrades to approved-known state — right for inventoryGate audiences,
 *  who may see pending stock anyway. A SALES-facing caller must pass true: for
 *  that audience "could not read the approval list" has to fail CLOSED (throw,
 *  route answers 500), because degrading OPEN would show unapproved and
 *  admin-hidden stock to exactly the audience approval exists to shield. */
export async function approvedOnlyWhere(where: any, opts?: { strict?: boolean; pending?: number[] }): Promise<any> {
  // `pending` lets a caller that already fetched the list reuse it. The slab
  // list does: it counts what the gate is about to withhold so the screen can
  // SAY so, and fetching the list twice for one request would be two heavy
  // reads for one answer.
  const pending = opts?.pending ?? await getUnapprovedSlabNumbers(opts?.strict ?? false);
  if (!pending.length) return where;
  // preserve top-level keys (status etc.) — some callers read them back
  const prevAnd = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  return { ...where, AND: [...prevAnd, { slabNumber: { notIn: pending } }] };
}
