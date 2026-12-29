// A PRINTED SLAB IS ITS NEW DESIGN (the owner, 12 Dec 2026: "when a slab is printed it becomes the new design and is
// no more the base colour (show only the new design name with a small subscript showing the base name of the slab").
//
// Finished goods keeps the stone a slab was made as (fg_finished_slab.design, QC's: "Brilliant White"). The Chromia
// module records the design it prints on it (chromia_slab.planned_design_id → chromia_design.name: "Horizon veil",
// "AlmondMist 16", "tiffany trial 3"). From the moment Chromia has printed it, the ERP reads the slab as that design —
// the Finished Goods list, Commercial's stock check and packing lists — with the base stone beside it, never in its
// place in the database: QC's column is not rewritten.
//
// PRINTED is read from the Chromia slab's own status: production's 754 slabs at Chromia (12 Dec 2026) carry no stage
// records (the register import writes none), so "passed printing" can only be "past the process". PACKABLE is the
// owner's "finished in Chromia only" (12 Dec 2026): in stock, graded, back from recalibration, approved — never still
// in process, out for recalibration, sample-cut, wasted or already dispatched by Chromia.
//
// Pure: no database. The read is printed.ts.

export const PRINTED_STATUSES: ReadonlySet<string> = new Set([
  "UNDER_INSPECTION", "GRADED", "IN_STOCK", "OUT_FOR_RECALIBRATION", "RECEIVED_FROM_RECALIBRATION",
  "SAMPLE_CUT", "DISPATCHED", "APPROVED",
]);
export const PACKABLE_STATUSES: ReadonlySet<string> = new Set(["IN_STOCK", "GRADED", "RECEIVED_FROM_RECALIBRATION", "APPROVED"]);

export interface ChromiaPrint {
  /** The design the slab is sold as: its DESIGN FAMILY — every version Chromia printed of one design under one name
   *  (the catalogue's spelling when the family is a catalogue design). */
  design: string;
  /** Chromia's name as typed in its register: the version ("Lighter thaj3", "AlmondMist final 16"). */
  chromiaName: string;
  /** The Chromia slab's status. */
  status: string;
  /** Finished in Chromia: may go on a packing list. */
  packable: boolean;
}

/** The finished-goods slab number a Chromia slabNo names: a whole number only (Chromia also prints slabs that never
 *  had a Pacific number, and an in-between slab like 84a = 84.1 has no whole-number Chromia name). */
export function slabNoOf(n: number): string | null {
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

// ONE DESIGN, MANY VERSIONS (the owner, 12 Dec 2026: "Most of the design names are weird in chromia … They just
// iterations of one design named v2 or something else"; "dont put it in design codes or anywhere / Just mention it in
// finished goods"). Chromia's register names every try of a design afresh — "Lighter taj 3", "Lighter thaj3", "Lighter
// taj pippo", "Lighter taj meno giallo" are one design; "Tiffany trial 3", "tiffany trail 3", "Tiffany trial v5" another.
// The family is the name with the version taken off: numbers, "v2", trial / Chromia's "trail", final, version, edit,
// pippo, meno giallo, def, rev, og, a leading "new", a lone letter ("final A", "3 B"); and Chromia's common misspellings
// put right (thaj → taj, calcatta → calacatta, comofloge → camouflage …). Nothing is written anywhere: Chromia's own
// name stays in its register (`chromiaName`); the family is only how Finished Goods and Commercial read the slab.

/** Words that only say which try it was. */
const VERSION_WORDS = new Set([
  "trial", "trail", "final", "version", "edit", "pippo", "ippo", "meno", "giallo", "def", "rev", "og", "new",
]);
/** A version word fused onto the design ("Patagoniafinal", "Legendtrail", "Newelvionfinal", "ElvionFinal"). */
const FUSED_VERSION = /^(new)(?=[a-z]{3})|(versionfinal|version|final|trial|trail|pippo|menogiallo)/g;
/** Chromia's frequent misspellings, word by word (lower case). */
const SPELLING: ReadonlyArray<readonly [RegExp, string]> = [
  [/thaj/g, "taj"], [/calcatta|calcutta/g, "calacatta"], [/^comofloge$|^comouflage$/g, "camouflage"],
  [/elivion/g, "elvion"], [/crystallo/g, "cristallo"], [/cristall0/g, "cristallo"], [/^drak$/g, "dark"],
  [/satauario/g, "statuario"], [/vivola/g, "viola"], [/traventine|travertino/g, "travertine"], [/^gery$/g, "grey"],
  [/fushion/g, "fusion"], [/stonelilly/g, "stonelily"], [/ashoombloom/g, "ashenbloom"],
];

/** Register rows that are an operator's note, not a design ("no print", "dispatch", "power cut …", "recalibration",
 *  "------ (bypass)", "ok", "(✓)"): such a slab reads as its stone, as one Chromia has not printed. */
export function isChromiaNote(name: unknown): boolean {
  const n = String(name ?? "").trim().toLowerCase();
  return !n || /^[^a-z]*$/.test(n) || /^\(?✓\)?$/.test(n) || /^ok$/.test(n)
    || /\b(no print|dispatch|power cut|recal?ibrat|recolibrat|bypass|for cutting|display|primer not working|driver alaram)/.test(n);
}

/** The words of a Chromia name with the version taken off and the spelling put right, lower case. */
function familyWords(name: unknown): string[] {
  const spaced = String(name ?? "")
    .replace(/v(?=\d)/gi, " ")                           // "tajveinv2", "Ivorav1", "Calcattaorov4"
    .replace(/([a-z])([A-Z][a-z])/g, "$1 $2")            // "AlmondMist", "ElanoAstral"
    .replace(/([A-Za-z])(?=\d)/g, "$1 ")
    .replace(/(\d)(?=[A-Za-z])/g, "$1 ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");
  const out: string[] = [];
  for (let w of spaced.split(" ")) {
    if (!w || /^\d+$/.test(w) || w.length === 1 || VERSION_WORDS.has(w)) continue;
    const unfused = w.replace(FUSED_VERSION, " ").trim();
    if (!unfused) continue;                              // the whole word is a version ("menogiallo")
    for (let part of unfused.split(/\s+/)) {
      if (!part || part.length === 1 || VERSION_WORDS.has(part)) continue;
      for (const [re, to] of SPELLING) part = part.replace(re, to);
      out.push(part);
    }
  }
  return out;
}

/** A name's words run together, nothing more ("Lighter thaj3" and "Lighter taj pippo" are both LIGHTERTAJ). */
export function wordKey(name: unknown): string {
  return familyWords(name).join("").toUpperCase();
}

// THE OWNER'S TWO WHOLE FAMILIES (12 Dec 2026): "All taj in one family"; "Everything that says test will go to trial".
/** Every Chromia print whose name holds "taj" (Lighter Taj, Taj Vein, Tajlight, Taj Mahal, Taj Pearl …). */
export const TAJ_FAMILY = "Taj";
/** Every Chromia print whose name says "test", or "prova" (Italian for test; the owner: "Put it in test"). */
export const TRIAL_FAMILY = "Trial";
const FIXED: ReadonlyMap<string, string> = new Map([["TAJ", TAJ_FAMILY], ["TRIAL", TRIAL_FAMILY]]);

/** The family key of a Chromia name: TRIAL for a test (or "prova"), TAJ for anything taj, else its words run together. */
export function chromiaKey(name: unknown): string {
  if (/test|prova/i.test(String(name ?? ""))) return "TRIAL";
  const k = wordKey(name);
  return k.includes("TAJ") ? "TAJ" : k;
}

/** Edits apart (insert, delete, change one letter), stopping once past `max`. */
function editsApart(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, cur[j]);
    }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** SIMILAR NAMES ARE ONE (the owner, 12 Dec 2026: "sililar names like Pagliacciogrande and Paglicciogrande in one"):
 *  two family keys a letter apart (six letters or more), or two letters apart (twelve or more), are one family —
 *  Paglicciogrande / Pagliacciogrande, Cristalsilver / Crystalsilver, Calacatta Borgini / Calacattaborghini, Honeydew
 *  / honeydew 3b. Shorter keys never: Gray and Grey stay apart, as do Elvion Grey and Elvion Green (two apart, eleven). */
export function similarKeys(a: string, b: string): boolean {
  if (a === b) return true;
  if (FIXED.has(a) || FIXED.has(b)) return false;
  const n = Math.min(a.length, b.length);
  const max = n >= 12 ? 2 : n >= 6 ? 1 : 0;
  return max > 0 && editsApart(a, b, max) <= max;
}

/** The family's name as read from one of its versions: its words, each capitalised ("Lighter thaj3" → "Lighter Taj"). */
export function familyName(name: string): string {
  const words = familyWords(name);
  return words.length ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") : name.trim();
}

/** Each family's one name, for the whole register: Taj and Trial as the owner named them; else similar keys joined
 *  (`similarKeys`), and the group named by a known design (catalogue, alias canonical, Design codes) whose words are one
 *  of its keys, or a letter or two from one, else by one of its versions — the one that spells it in the most words
 *  ("Onice green 1" over "ONICEGREEN2"), then the one printed on the most slabs, then the shorter, then A–Z — so every
 *  slab of a family reads alike whichever version it carries. The map is keyed by every member's chromiaKey. */
export function familyNames(register: Iterable<{ name: string; slabs: number }>, known: Iterable<string>): Map<string, string> {
  // A known name that itself carries a version mark ("Calacatta Gold trail" on Design codes) gives its family name
  // ("Calacatta Gold"), and a known name without one wins over it.
  const knownByKey = new Map<string, { name: string; plain: boolean }>();
  for (const k of known) {
    const key = wordKey(k);
    if (!key || !k.trim()) continue;
    const plain = key === k.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const cur = knownByKey.get(key);
    if (!cur || (plain && !cur.plain)) knownByKey.set(key, { name: plain ? k.trim() : familyName(k), plain });
  }
  const best = new Map<string, { name: string; slabs: number; words: number }>();
  for (const r of register) {
    if (isChromiaNote(r.name)) continue;
    const key = chromiaKey(r.name);
    if (!key) continue;
    const words = familyWords(r.name).length;
    const slabs = Number(r.slabs) || 0;
    const cur = best.get(key);
    const better = !cur || words > cur.words || (words === cur.words && (slabs > cur.slabs
      || (slabs === cur.slabs && (r.name.length < cur.name.length || (r.name.length === cur.name.length && r.name < cur.name)))));
    if (better) best.set(key, { name: r.name, slabs, words });
  }
  // Join similar keys (union-find, A–Z so the answer never depends on the register's order).
  const keys = [...best.keys()].sort();
  const parent = new Map(keys.map((k) => [k, k]));
  const root = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r; };
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    if (similarKeys(keys[i], keys[j])) { const a = root(keys[i]), b = root(keys[j]); if (a !== b) parent.set(b < a ? a : b, b < a ? b : a); }
  }
  const groups = new Map<string, string[]>();
  for (const k of keys) { const r = root(k); groups.set(r, [...(groups.get(r) ?? []), k]); }
  const out = new Map<string, string>();
  for (const members of groups.values()) {
    const fixed = members.map((k) => FIXED.get(k)).find(Boolean);
    let name = fixed ?? members.map((k) => knownByKey.get(k)?.name).find(Boolean);
    if (!name) for (const [kk, kn] of knownByKey) if (members.some((m) => similarKeys(m, kk))) { name = kn.name; break; }
    if (!name) {
      const pick = members.map((k) => best.get(k)!).sort((x, y) => y.words - x.words || y.slabs - x.slabs
        || x.name.length - y.name.length || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))[0];
      name = familyName(pick.name);
    }
    for (const k of members) out.set(k, name);
  }
  for (const [key, k] of knownByKey) if (!out.has(key)) out.set(key, k.name);
  return out;
}

/** The design a printed slab is sold as: its family's name; else (a name the register map does not hold) its own
 *  family name. */
export function soldAs(chromiaName: string, families: ReadonlyMap<string, string>): string {
  const key = chromiaKey(chromiaName);
  return families.get(key) ?? FIXED.get(key) ?? familyName(chromiaName);
}

/** What Chromia says of one slab, or null when it has not printed it (or holds no record of it, or only a note). */
export function printOf(rec: { status: string; designName: string | null } | null | undefined, families: ReadonlyMap<string, string>): ChromiaPrint | null {
  if (!rec || !PRINTED_STATUSES.has(String(rec.status))) return null;
  const name = (rec.designName ?? "").trim();
  if (!name || isChromiaNote(name)) return null;
  return { design: soldAs(name, families), chromiaName: name, status: String(rec.status), packable: PACKABLE_STATUSES.has(String(rec.status)) };
}

/** The slab's NOTE for a print (the owner, 12 Dec 2026: "In design name just family name and in notes the full name
 *  with version etc"): Chromia's own name, version and all. Shown, never written to the slab's notes column. */
export function chromiaNoteOf(p: Pick<ChromiaPrint, "chromiaName"> | null | undefined): string {
  return p?.chromiaName ? `Chromia: ${p.chromiaName}` : "";
}

/** The Notes a printed slab shows: Chromia's note, then whatever was typed on the slab. */
export function notesWithPrint(p: Pick<ChromiaPrint, "chromiaName"> | null | undefined, typed: unknown): string {
  return [chromiaNoteOf(p), String(typed ?? "").trim()].filter(Boolean).join(" · ");
}

/** Does a printed slab answer a stock check for `design`? Its sold-as design, or Chromia's name, by key. */
export function printAnswers(p: ChromiaPrint, design: string): boolean {
  const want = wordKey(design);
  return !!want && (wordKey(p.design) === want || wordKey(p.chromiaName) === want);
}

/** Does a printed slab answer the Finished Goods design SEARCH `term` (a contains-search, as the list's is)? Its
 *  sold-as design or Chromia's name contains the term; its base stone never does (the owner, 12 Dec 2026: "if
 *  something is printed on brilliant white it should not come up in search results of brilliant white"). */
export function printMatchesTerm(p: ChromiaPrint, term: string): boolean {
  const t = term.trim().toLowerCase();
  return !!t && (p.design.toLowerCase().includes(t) || p.chromiaName.toLowerCase().includes(t));
}

/** Why a CHROMIA slab may not go on a packing list: Chromia has not printed it, or not finished it. */
export function chromiaNotFinishedReason(p: ChromiaPrint | null | undefined): string {
  if (!p) return "at Chromia, not printed yet — it can be packed once Chromia has finished it";
  const words: Record<string, string> = {
    UNDER_INSPECTION: "under inspection", OUT_FOR_RECALIBRATION: "out for recalibration", SAMPLE_CUT: "cut for samples",
    DISPATCHED: "sent to Bay 5 by Chromia — it reads as stock (AVAILABLE) again within the hour",
  };
  return `at Chromia, ${words[p.status] ?? p.status.toLowerCase().replace(/_/g, " ")} — only a slab Chromia has finished (in stock, graded, back from recalibration or approved) can be packed`;
}
