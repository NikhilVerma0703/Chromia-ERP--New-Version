// THE CLAUSE FOR SEVERAL VALUES PICKED IN ONE FILTER BOX (owner, 17 Nov 2026:
// "make these filters multiple select"; lib/inventory/filterValues MULTI_FILTER_KEYS).
//
// One value is still the clause it always was, built where it always was
// (searchWhere buildInventoryWhere). These builders are for TWO OR MORE: each
// value becomes the same clause its single pick makes, and the clauses are
// OR-ed, so picking B and C lists every slab graded B and every slab graded C.
// "None" (lib/inventory/filterValues NONE) is the IS NULL arm, as it is alone.
//
// PURE: no Prisma, nothing read. What a clause needs from the database (the
// stored spellings of a customer, every spelling of a thickness, whether the
// mark column can be read) is worked out by the caller and handed in, so
// `node --test` reads the same rule the server runs.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NONE, customerKey } from "./filterValues.ts";

/** One clause as it is, several OR-ed, nothing for none. */
export function anyOf(clauses: readonly any[]): any | null {
  const use = clauses.filter(Boolean);
  return use.length === 0 ? null : use.length === 1 ? use[0] : { OR: use };
}

/** A column compared exactly: the picked values, and IS NULL when "none" is among them. */
export function columnAnyOf(column: string, values: readonly string[]): any | null {
  const real = values.filter((v) => v !== NONE);
  return anyOf([
    real.length === 1 ? { [column]: real[0] } : real.length ? { [column]: { in: real } } : null,
    values.includes(NONE) ? { [column]: null } : null,
  ]);
}

/** PI: exact, as the single pick is. */
export const piAnyOf = (values: readonly string[]): any | null => columnAnyOf("reservedForPi", values);

/** Bay: "contains", as the single pick is ("Bay 1" also finds "Bay 1A"). */
export function bayAnyOf(values: readonly string[]): any | null {
  return anyOf(values.map((v) => (v === NONE ? { bayNumber: null } : { bayNumber: { contains: v, mode: "insensitive" } })));
}

/**
 * Grade. A cut value (CTS, SAMPLE) is `grade OR mark`, exactly as its single
 * pick makes it (`cutSignal`, which refuses when the mark cannot be read);
 * every other grade is the grade column.
 */
export function gradeAnyOf(values: readonly string[], cutOf: (v: string) => string | null, cutSignal: (cut: string) => any): any | null {
  const plain: string[] = [], arms: any[] = [];
  for (const v of values) {
    if (v === NONE) continue;
    const cut = cutOf(v);
    if (cut) arms.push(cutSignal(cut)); else plain.push(v);
  }
  return anyOf([columnAnyOf("grade", [...plain, ...(values.includes(NONE) ? [NONE] : [])]), ...arms]);
}

/** Mark. `marks` are already parsed (FULL_SLAB / CTS / SAMPLE); a word that parsed to nothing is not here and filters nothing. */
export function markAnyOf(marks: readonly string[], whole: () => any, cutSignal: (mark: string) => any): any | null {
  return anyOf(marks.map((m) => (m === "FULL_SLAB" ? whole() : cutSignal(m))));
}

/** Customer: every stored spelling that folds to a picked name, as the single pick matches them. */
export function customerAnyOf(values: readonly string[], stored: readonly string[]): any | null {
  const names: string[] = [];
  for (const term of values) {
    if (term === NONE) continue;
    const key = customerKey(term);
    const spellings = stored.filter((c) => customerKey(c) === key);
    for (const n of spellings.length ? spellings : [term]) if (!names.includes(n)) names.push(n);
  }
  return anyOf([names.length ? { customer: { in: names } } : null, values.includes(NONE) ? { customer: null } : null]);
}

/** Thickness: each value already resolved to what its single pick compares (null, one string, or every stored spelling). */
export function thicknessAnyOf(resolved: readonly (string | null | { in: string[] })[]): any | null {
  return anyOf(resolved.map((r) => ({ slabThickness: r })));
}

/** Source: each value's own clause (`toWhere` answers null for a word that is not a source). */
export function sourceAnyOf(values: readonly string[], toWhere: (v: string) => any | null): any | null {
  return anyOf(values.map(toWhere));
}
