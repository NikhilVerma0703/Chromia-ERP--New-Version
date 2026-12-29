// A SLAB WITH NO FINISH IS A POLISHED SLAB (production, 2 Nov 2026: "all slabs
// which are not marked with any finish must automatically go to polish").
//
// The rule is enforced in the database (scripts/0149: a BEFORE INSERT/UPDATE
// trigger on fg_finished_slab and polish_qc), so every writer is covered — the
// QC autolink, the slab intake form, the admin edit, the /tables editor, any
// import or hand-run SQL. This helper applies the same rule in the app BEFORE
// the write, so what a screen echoes back and what a SlabEvent records ("blank
// -> Polish", never "Polish -> blank" that the trigger then silently undoes)
// match what the row actually holds.
//
// Only an ABSENT finish defaults. A finish someone typed — "Leathered",
// "No Polish", "Grinding" — is theirs and passes through untouched.
//
// PURE: no imports, so node --test loads it bare (tests/defaultFinish.test.ts).

/** The finish a slab carries when nobody marked one. Matches the trigger. */
export const DEFAULT_FINISH = "Polish";

/** The finish to store: the one given, trimmed, or Polish when it is blank. */
export function finishOrDefault(raw: unknown): string {
  const t = String(raw ?? "").trim();
  return t === "" ? DEFAULT_FINISH : t;
}
