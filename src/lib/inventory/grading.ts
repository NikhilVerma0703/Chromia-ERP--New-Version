// Pure finished-goods domain rules — no server imports, safe anywhere and
// covered by unit tests (tests/grading.test.ts).

/** Normalize QC grade to the canonical exclusive set (A/A2/B/C/CTS/Printing).
 *  QC historically uses "C (Reject)" for C; "Not graded yet" means no grade. */
export const canonicalGrade = (g: unknown): string | null => {
  if (typeof g !== "string") return null;
  const t = g.trim();
  if (!t || /^not graded/i.test(t)) return null;
  return t.replace(/\s*\(reject\)\s*$/i, "");
};

/** The QC grade that means "cut to size" — the same word as the CTS *status*,
 *  deliberately, because they mean the same thing about the physical slab. */
export const CUT_TO_SIZE_GRADE = "CTS";

/** The one that means "cut down for samples". A separate word because it is a
 *  separate history — that stone went to the sample shelf, not to a customer's
 *  countertop — and the CEO board shows which. */
export const SAMPLE_GRADE = "SAMPLE";

/**
 * EVERY WAY A SLAB CAN HAVE BEEN CUT.
 *
 * The owner's model, in his words: "a slab when it's ready is full — it can be
 * sold directly, or cut for fabrication, or cut to samples." Three states, and
 * the last two are both CUT:
 *
 *     FULL_SLAB   whole. Sellable as a full slab.
 *     CTS         fabrication took it.
 *     SAMPLE      sampling took it. "Samples are always in cut pieces."
 *
 * Dispatch cares about exactly one thing — is it still whole — so both cut
 * states belong here. src/lib/fab/slabMark.ts holds the same three values as a
 * proper mark column; this list is the DISPATCH-SIDE copy, because that module
 * imports nothing and neither does this one.
 */
export const CUT_GRADES = [CUT_TO_SIZE_GRADE, SAMPLE_GRADE] as const;

/**
 * Whether a slab's GRADE forbids dispatching it as a full slab.
 *
 * The CTS status has never been dispatchable — it is not in TRANSITIONS.dispatch.from.
 * The GRADE was a different story: QC writes it on every pass (canonicalGrade, called
 * from recordQc), nothing ever read it at dispatch time, and the status is a separate
 * manual action somebody has to remember. So a slab the floor graded cut-to-size stayed
 * dispatchable until an inventory user thought to also apply the status, and the two
 * signals were free to disagree — which is how already-cut slabs left as full slabs.
 *
 * QC's grade is the floor's statement about the slab; the status is bookkeeping on top
 * of it. Either one saying cut-to-size is enough to refuse dispatch.
 *
 * Runs canonicalGrade first so historical spellings normalise the same way QC's own
 * writes do, then compares CASE-INSENSITIVELY. canonicalGrade deliberately preserves
 * case — its own tests assert canonicalGrade("c (reject)") === "c" — so an exact
 * comparison would let a slab graded "cts" or "Cts" dispatch as a full slab, which is
 * the precise failure this function exists to prevent.
 *
 * ─────────────────────────────────────────── AND SAMPLE, FROM 2026-08-25 ────
 * The owner: "samples are always in cut pieces — so when a slab is ready it's
 * full, it can be sold directly, or cut for fabrication, or cut to samples."
 *
 * A slab cut down for samples is no more dispatchable whole than one cut to
 * size, and until now nothing stopped it: the sampling intake recorded the
 * PIECES and left the slab reading exactly as it had before. This change is
 * purely ADDITIVE — it can only ever refuse more, never allow something that
 * was refused before — which is the only safe direction for a rule that is the
 * last thing between an already-cut slab and a lorry.
 */
export function gradeBlocksDispatch(grade: unknown): boolean {
  const g = canonicalGrade(grade);
  if (g == null) return false;
  const upper = g.toUpperCase();
  return (CUT_GRADES as readonly string[]).includes(upper);
}

// ───────────────────────────── AND NOW THE MARK, FROM 2026-09-03 ────────────
//
// The owner, in his developer's words: "grade should be A/B/C like normal, and
// the MARK is CTS or sampling." Today fabrication OVERWRITES quality_grade with
// 'CTS' (lib/fab/markQcSlabCts.ts), which destroys the polishing line's A/B/C
// verdict — its own header says "CTS is not a grade, it's a mark" and that both
// writes happen only "until dispatch reads the mark instead". This is that.
//
// The mark lives in its own column: polish_qc.slab_mark (scripts/0057) and, as
// of the migration that ships with this change, fg_finished_slab.slab_mark —
// FULL_SLAB / CTS / SAMPLE, the three states in src/lib/fab/slabMark.ts.
//
// WHY THE TWO LISTS BELOW SPELL THE SAME TWO WORDS AND ARE STILL SEPARATE:
// CUT_GRADES is what the LEGACY grade column may say; CUT_MARKS is what the NEW
// mark column may say. They are different columns with different writers, and a
// grade that stops being a routing state one day (which is the whole point of
// this change) must not silently stop being a refused MARK on the same edit.
// This is the dispatch-side copy of slabMark.ts's SLAB_MARKS minus FULL_SLAB,
// for the same reason CUT_GRADES is a copy: this module imports nothing, so
// `node --test` can reach it and so can a client component.

/** The marks that mean the slab has been cut. FULL_SLAB is the only other
 *  value, and it is the only one that may leave as a full slab. */
export const CUT_MARKS = ["CTS", "SAMPLE"] as const;
export type CutMark = (typeof CUT_MARKS)[number];

/** A stored mark, normalised to one of the two cut states, or null.
 *
 *  Tolerant the same way slabMark.ts's parseSlabMark is — "cts", " Cts ",
 *  "full slab" and "FULL-SLAB" all read as the person meant them — and strict
 *  about the set: anything outside the three states is NOT guessed at. It is
 *  not a cut mark, so it does not block, and the grade rule below still gets
 *  its say. */
function cutMarkOf(mark: unknown): CutMark | null {
  if (typeof mark !== "string") return null;
  const m = mark.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return (CUT_MARKS as readonly string[]).includes(m) ? (m as CutMark) : null;
}

/**
 * Whether a slab's MARK forbids dispatching it as a full slab.
 *
 * The mark is the fact itself: a slab fabrication cut, or sampling cut down, is
 * not whole, whatever anyone later writes in the grade column. Case-insensitive
 * for the same reason gradeBlocksDispatch is — a mark reading "cts" is the same
 * physical slab as one reading "CTS", and an exact comparison would let it onto
 * a lorry.
 *
 * A slab with NO mark — undefined, null, "", or a database that has not had the
 * migration yet — is not blocked BY THIS FUNCTION. That is deliberate and it is
 * safe only because it is never used alone: see slabBlocksDispatch.
 */
export function markBlocksDispatch(mark: unknown): boolean {
  return cutMarkOf(mark) !== null;
}

/**
 * THE DISPATCH RULE. Either signal saying cut is enough to refuse.
 *
 * ══════════ THE OR HAS ONE LEG NOW. READ THIS BEFORE TRUSTING IT ══════════
 *
 * This was written during a changeover in which BOTH signals were live, and it
 * used to say the OR "can only ever refuse MORE", with the grade half going on
 * covering the 62 legacy rows. THAT IS NO LONGER TRUE, and the sentence is kept
 * deleted rather than softened, because a stale justification is how the next
 * person re-opens the hole.
 *
 * What ended the changeover: scripts/0071 and 0072 moved all 63 of those slabs
 * from grade 'CTS' to grade 'B' on the owner's decision, their real verdicts
 * being unrecoverable. Re-measured on live Neon 2026-09-03, after they ran:
 *
 *   * ZERO rows in polish_qc and ZERO in fg_finished_slab carry grade 'CTS' or
 *     'SAMPLE'. gradeBlocksDispatch matches NOTHING against real data.
 *   * 63 rows carry slab_mark = 'CTS' (60 AVAILABLE, 1 status CTS, 2 already
 *     DISPATCHED). All 61 on the floor read grade 'B'.
 *
 * SO THE MARK IS THE ONLY THING BETWEEN 60 ALREADY-CUT SLABS AND A LORRY.
 * Anything that cannot confirm the mark must FAIL CLOSED — refuse, and say why
 * — not fall through to the grade and call that a degraded answer. It is not
 * degraded, it is a confident wrong one. See finishedSlab.ts, which does refuse.
 *
 * The grade half stays anyway, and deliberately. It costs nothing, and it is
 * the one thing that would still refuse a row if a routing state ever found its
 * way back into quality_grade — which scripts/0072's closing note names as the
 * standing regression signal for this whole incident. Keep it; just do not
 * lean on it.
 */
export function slabBlocksDispatch(slab: { grade?: unknown; mark?: unknown }): boolean {
  return markBlocksDispatch(slab.mark) || gradeBlocksDispatch(slab.grade);
}

/**
 * WHICH WAY THE SLAB WAS CUT, or null if it was not.
 *
 * Exists for the refusal MESSAGE, and the message matters: "cut to size" and
 * "cut down for samples" send an inventory user to two different people to ask
 * why, and one wording for both would send half of them to the wrong one.
 *
 * The MARK WINS when both speak, because the mark is the fact and the grade is
 * the legacy shadow of it — a slab marked SAMPLE whose grade still reads CTS
 * from an older fabrication pass went to the sample shelf, and that is where
 * whoever is asking should go looking.
 */
export function dispatchCut(slab: { grade?: unknown; mark?: unknown }): CutMark | null {
  const byMark = cutMarkOf(slab.mark);
  if (byMark) return byMark;
  const g = canonicalGrade(slab.grade);
  if (g == null) return null;
  const upper = g.toUpperCase();
  return (CUT_GRADES as readonly string[]).includes(upper) ? (upper as CutMark) : null;
}

export type StatusAction = "reserve" | "release" | "pack" | "dispatch" | "return" | "cts" | "uncts" | "chromia" | "unchromia" | "rechromia" | "notfound" | "found";

/** Slab lifecycle: which statuses each action may move FROM, and where it lands. */
export const TRANSITIONS: Record<StatusAction, { from: string[]; to: string }> = {
  reserve:  { from: ["AVAILABLE", "RETURNED"],                    to: "RESERVED" },
  release:  { from: ["RESERVED", "PACKED", "RETURNED", "CTS"],    to: "AVAILABLE" },
  // CHROMIA packs too (owner, 12 Dec 2026: "status Chromia slabs must be dispatchable", through Commercial's packing
  // list): a slab Chromia has finished goes on a list as its printed design (lib/chromia/printed-rules; the bridge
  // and slabEligibility let only those through). Taken off the list again it goes back to CHROMIA (rechromia).
  pack:     { from: ["AVAILABLE", "RESERVED", "RETURNED", "CHROMIA"], to: "PACKED" },
  // CHROMIA ships too (owner, 3 Nov 2026: "Chromia slab not able to mark
  // dispatched in finished goods"). A slab the Chromia module took in leaves
  // the yard printed, and Finished Goods must be able to say so — before this,
  // CHROMIA was a dead end on this sheet and every printed slab that left kept
  // counting as stock "At Chromia" for ever. It goes out through the same doors
  // and the same checks as any other slab (the cut mark, the PI, the customer,
  // Commercial's invoice); the commercial bridge's own dispatches stay narrowed
  // to PACKED/RESERVED with onlyFrom: a packing list takes a CHROMIA slab by PACKING
  // it first (pack, above; owner, 12 Dec 2026), never straight from CHROMIA.
  dispatch: { from: ["AVAILABLE", "RESERVED", "PACKED", "CHROMIA"], to: "DISPATCHED" },
  return:   { from: ["DISPATCHED"],                               to: "RETURNED" },
  // Cut to size: the slab is committed to cutting rather than sale as a full slab. It is
  // still physically in the bay, so every "stock on hand" query (status <> 'DISPATCHED')
  // keeps counting it - deliberate.
  //
  // CTS IS A DEAD END BY DESIGN: it is deliberately NOT in dispatch.from, because a slab
  // being cut is not shipping as a full slab. That makes the way OUT load-bearing --
  // `uncts` exists so the role that can enter this state can also leave it. Commercial can
  // apply cts, so Commercial must be able to apply uncts; `release` is NOT enough, because
  // Commercial is refused it (it would also let them undo other people's PI holds).
  // Without uncts, one mis-click on 500 packed slabs would need Finance to unpick.
  //
  // NOTE: distinct from the CTS *grade* (canonicalGrade above). A slab can carry either,
  // both or neither; the summary endpoint's "cts" tile counts the GRADE, not this.
  cts:      { from: ["AVAILABLE", "RESERVED", "PACKED"],          to: "CTS" },
  uncts:    { from: ["CTS"],                                      to: "AVAILABLE" },
  // Taken into the Chromia printing module (owner, 2026-08-29: "whatever is
  // taken into the chromia module is marked in inventory as chromia"). Applied
  // ONLY by the module's own intake — the operator register and the historical
  // import — never offered as a hand action; it is deliberately absent from
  // /api/inventory/status's action enum for that reason.
  //
  // WHY only AVAILABLE and RETURNED: a RESERVED slab is somebody's PI hold, a
  // PACKED one is on a pallet and a DISPATCHED one is gone — chromia's intake
  // does not quietly pull any of those out from under the person holding them.
  // A refused slab is left alone and a "chromia_conflict" SlabEvent records the
  // disagreement so the sheet can surface it (see lib/chromia/inventory-bridge).
  // The way OUT is the slab-intake form's status override — the same people who
  // reconcile chromia stock with the yard can undo a wrong mark.
  chromia:  { from: ["AVAILABLE", "RETURNED"],                    to: "CHROMIA" },
  // The bridge's own inverse, for the Chromia module's CORRECTION flows: a
  // slab-number typo fixed, a record deleted, a mistaken import removed. The
  // mark follows the record it was made for — without this, correcting the
  // register stranded the wrong slab in CHROMIA (unreachable by any action)
  // while the right one stayed quietly sellable. Machine-only like chromia
  // itself: absent from /api/inventory/status's zod enum, so it is not a hand
  // action; the hand path for a person stays the slab-intake status override.
  unchromia:{ from: ["CHROMIA"],                                  to: "AVAILABLE" },
  // A slab packed FROM CHROMIA and taken off its list (unpack: reopen, reject, remove, replace, a slab change, a
  // failed submit) goes back where it came from — still Chromia's, not open stock (owner, 12 Dec 2026). Machine-only,
  // as chromia: the commercial bridge's unpackSlabs chooses it for a slab whose latest pack came from CHROMIA.
  rechromia:{ from: ["PACKED"],                                   to: "CHROMIA" },
  // READ INVENTORY (the RFID stock count, owner 14 Dec 2026; src/lib/rfidCount): a slab of the count's stock that was
  // not read and not kept is NOT_FOUND once an admin approves the count, and a later count that reads it puts it back.
  // Machine-only, as chromia: absent from /api/inventory/status's zod enum; the approval writes both in its own
  // transaction (lib/rfidCount/server.ts), from exactly these statuses (lib/rfidCount/rules.ts MAY_MARK). RESERVED and
  // PACKED are never marked: a hold or a pallet is somebody's. The hand way out is the slab-intake status box.
  notfound: { from: ["AVAILABLE", "RETURNED", "CTS"],             to: "NOT_FOUND" },
  found:    { from: ["NOT_FOUND"],                                to: "AVAILABLE" },
};

export const DEFAULT_RESERVATION_DAYS = 7;

// ─────────── WHOSE HOLD IS IT? (the code review of 20 Oct 2026, FG-2, COM-17) ──

/**
 * THE REFERENCES A CALLER MAY ACT ON A HELD SLAB UNDER, or null when the action
 * asks no ownership question at all.
 *
 * DISPATCH ALWAYS ASKS (FG-2). Dispatch used to take a slab RESERVED or PACKED
 * under order B's reference and stamp it with whatever PI and customer the
 * dispatcher typed: the slab left as A's, B's hold then counted it as packed
 * (inventory-bridge reconcileLoaded counts DISPATCHED whoever it went to), and
 * nothing on any screen said B's stock had gone. The owner's decision of
 * 20 Oct 2026 is that this is ALWAYS refused — no admin exception — so the
 * question is asked of every dispatch, by every caller. What the caller owns is
 * the PI it is dispatching under plus whatever else it can prove is the same
 * order (`holdRefs`: a commercial order's number, its PI numbers, its enquiry's
 * number and its holds' references — one order's slabs routinely sit under
 * several of them, so the PI alone would refuse honest dispatches). A dispatch
 * that names no PI owns nothing — an empty list, never null, because it is
 * still asked: a slab on another order's packing list is refused, and a held
 * slab goes only under its own hold (holdOwnershipRefusal below says how). One
 * that is not held for anybody is untouched.
 *
 * PACK AND RELEASE ASK ONLY WHEN THE CALLER SAYS WHAT IT OWNS (COM-17). The
 * commercial bridge does — packSlabs passes its order's references, releaseHeld
 * its hold's own — and the question is then asked again at changeSlabStatus's
 * per-slab read, not only at the bridge's read seconds earlier, which is the
 * window the review found a foreign hold could be placed in and consumed. The
 * Finished Goods page's own pack and release (/api/inventory/status) pass no
 * references and keep exactly today's behaviour.
 */
export function holdOwnersFor(
  action: StatusAction,
  opts: { pi?: string | null; holdRefs?: readonly string[] | null },
): readonly string[] | null {
  if (action === "dispatch") {
    const out = [...(opts.holdRefs ?? [])];
    if (typeof opts.pi === "string" && opts.pi.trim()) out.push(opts.pi);
    return out;
  }
  if (action === "pack" || action === "release") return opts.holdRefs ? [...opts.holdRefs] : null;
  return null;
}

/**
 * THE COMMERCIAL PACKING LIST A PACKED SLAB IS ON — the one that packed it
 * (inventory-bridge.packingListHolding: of the submitted, not yet dispatched
 * lists that carry the slab, the latest submitted). `order` is that list's
 * order number.
 */
export interface PackedOnListLike {
  id: string;
  number: string;
  order: string;
  /** When that list was sent (its submittedAt), where the caller read it:
   *  packedOnListRefusal uses it to tell a stale claim from the list's own
   *  pack (E2E-32 review). Absent = not known, and the claim stands. */
  submittedAt?: Date | string | null;
}

/**
 * WHAT A DISPATCH KNOWS ABOUT ONE SLAB BEYOND ITS OWN ROW (the code review of
 * 20 Oct 2026, FG-2, after the first two reviews of the fix). changeSlabStatus
 * fills it at that slab's own read; every field may be absent, and an absent
 * field is the strict answer.
 *
 *   packedOn   the commercial packing list that packed this PACKED slab, or
 *              null when none does. A list packs a slab straight from open
 *              stock and writes no PI on it, so the row alone cannot say whose
 *              it is — the list can.
 *   ownList    the packing list doing this dispatch, when it is one (the
 *              packing-list dispatch route). Absent for the Finished Goods doors.
 *   labelIsHold  whether a PACKED slab's reservedForPi was put there by a HOLD:
 *              true when the slab went PACKED from RESERVED, false when it went
 *              PACKED from AVAILABLE or RETURNED (the PI is then a leftover — a
 *              dead hold un-CTS left before FG-5, or the PI a returned slab was
 *              first dispatched under), null or absent when the slab's history
 *              does not say, which counts as a hold.
 *   customer   the customer the dispatcher typed, if any.
 */
export interface DispatchOwnership {
  packedOn?: PackedOnListLike | null;
  ownList?: string | null;
  labelIsHold?: boolean | null;
  customer?: string | null;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * WHY THIS CALLER MAY NOT TOUCH THIS SLAB, or null when it may. `own` is
 * holdOwnersFor's answer; the comparison is trimmed and case-insensitive, the
 * same as holds-rules.foreignHoldReason, because "pi-77" and "PI-77 " are one
 * hold typed twice.
 *
 *   dispatch  in this order, for a RESERVED or PACKED slab (any other status
 *             asks nothing):
 *
 *     1. A PACKED SLAB ON A COMMERCIAL PACKING LIST IS THAT LIST'S ORDER'S
 *        (`ctx.packedOn`). The list's own dispatch (`ctx.ownList`) may take
 *        only the slabs IT packed; a slab another list packed since is refused
 *        with that list's number. A Finished Goods dispatch takes one only
 *        under a PI that is that order's (its number is among `own`), so a
 *        dispatch naming no PI, or another order's, is refused and told which
 *        list and order the slab is packed for. Without this a slab packed from
 *        open stock — no PI on it — went out under anybody's PI, and the
 *        container it was packed for could then not be dispatched at all.
 *     2. Not held for a PI — a blank reference: a customer-only hold, a slab
 *        packed from open stock — dispatches as it always did.
 *     3. Held under one of `own`: the caller's own.
 *     4. A PACKED slab whose PI is a leftover, not a hold (`labelIsHold`
 *        false): what it carries describes nobody's claim, so it goes.
 *     5. NO PI NAMED (`own` empty — only the status route lets the PI box be
 *        left blank): the slab leaves under its own hold, because the write
 *        keeps its reservedForPi and nothing is relabelled. Refused only when
 *        a customer is typed that is not the one it is held for, which is the
 *        relabel FG-2 is about.
 *     6. Otherwise it is held for another PI, and refused, naming it.
 *
 *   pack      a RESERVED slab under a reference that is none of `own` — exactly
 *             foreignHoldReason's rule, blank reference included as packable.
 *   release   a RESERVED slab that is NOT under one of `own`; a blank reference
 *             is somebody else's here, as it is in releaseHeld's own read, since
 *             the hold being released has a reference by construction.
 *
 * Every other action, and every other status, asks nothing.
 */
export function holdOwnershipRefusal(
  action: StatusAction,
  slab: { status?: unknown; reservedForPi?: unknown; customer?: unknown },
  own: readonly (string | null | undefined)[],
  ctx: DispatchOwnership = {},
): string | null {
  const status = String(slab.status ?? "");
  const ref = typeof slab.reservedForPi === "string" ? slab.reservedForPi.trim() : "";
  const owned = own
    .map((o) => (typeof o === "string" ? o.trim() : ""))
    .filter((o) => o !== "");
  const mine = ref !== "" && owned.some((o) => same(o, ref));
  if (action === "dispatch") {
    if (status !== "RESERVED" && status !== "PACKED") return null;
    // The PI being dispatched under: callers name it LAST (holdOwnersFor).
    const under = owned.length ? owned[owned.length - 1] : null;
    const list = status === "PACKED" ? ctx.packedOn ?? null : null;
    if (list) {
      if (ctx.ownList != null) {
        if (list.id !== ctx.ownList) return `packed again on ${list.number} for ${list.order} — not this list's slab any more`;
      } else if (!owned.some((o) => same(o, list.order))) {
        return under
          ? `packed on ${list.number} for ${list.order}, not ${under} — dispatch it with that packing list`
          : `packed on ${list.number} for ${list.order} — dispatch it with that packing list, or under ${list.order}'s PI`;
      }
    }
    if (ref === "" || mine) return null;
    if (status === "PACKED" && ctx.labelIsHold === false) return null;
    const what = status === "PACKED" ? "packed" : "held";
    if (!under) {
      const heldFor = typeof slab.customer === "string" ? slab.customer.trim() : "";
      const typed = typeof ctx.customer === "string" ? ctx.customer.trim() : "";
      if (!typed || !heldFor || same(typed, heldFor)) return null;
      return `${what} for PI ${ref} (${heldFor}), not ${typed} — dispatch it under PI ${ref}, or leave the customer blank`;
    }
    return `${what} for PI ${ref}, not ${under} — a slab held for another PI is never dispatched under a different one`;
  }
  if (action === "pack") {
    if (status !== "RESERVED" || ref === "" || mine) return null;
    return `held under ${ref} — not this list's own hold`;
  }
  if (action === "release") {
    if (status !== "RESERVED" || mine) return null;
    return `held under ${ref || "no reference"} now — not this hold's own`;
  }
  return null;
}

/**
 * A SLAB PACKED ON A COMMERCIAL LIST IS NOT TAKEN OUT OF ITS CRATE ON THE
 * FINISHED GOODS PAGE (code review 27 Oct 2026, E2E-32). Release (PACKED →
 * AVAILABLE) and cts (PACKED → CTS, then uncts → AVAILABLE) there asked
 * nothing of the packing list, which kept naming the slab: the list could then
 * not be dispatched, and once the slab was packed again elsewhere nobody could
 * dispatch it. Asked only when the caller passes the list (`packedOn`, the
 * status route does) and only of a PACKED slab; the commercial bridge's own
 * unpack passes none and is not asked. null = go ahead.
 */
export function packedOnListRefusal(
  action: StatusAction,
  status: unknown,
  packedOn: PackedOnListLike | null | undefined,
  latestPack?: PackEntryLike | null,
): string | null {
  if ((action !== "release" && action !== "cts") || String(status ?? "") !== "PACKED" || !packedOn) return null;
  if (packedOutsideTheListSince(packedOn, latestPack)) return null;
  return `packed on ${packedOn.number} for ${packedOn.order} — take it off that list (Reopen / Change slabs) first`;
}

/** The slab's latest entry into PACKED, as fg_slab_event recorded it (field
 *  "status", newValue starting "PACKED"): who packed it, and when. */
export interface PackEntryLike {
  source?: string | null;
  at?: Date | string | null;
}

/** The source the commercial bridge's packSlabs writes on every pack it does
 *  (inventory-bridge.ts) — submit, Change slabs and the check's re-pack alike. */
const COMMERCIAL_PACKING_SOURCE = "Commercial packing";

/**
 * A STALE CLAIM (E2E-32 review; the claim itself is E2E-60, still open). A
 * list keeps naming a slab after it was released on the Finished Goods page;
 * if the slab was then reserved and packed THERE for another PI, the list the
 * holder read names is not the one whose pack this is, and refusing the
 * release would block that other PI's own Finished Goods pack with a message
 * naming the wrong order. So the claim is set aside here only when the slab's
 * latest entry into PACKED came from somewhere other than commercial packing
 * AND after the list was sent. Anything not known — no entry, no source, no
 * submit time, an unreadable date — keeps the claim (the refusal stands): a
 * list's own pack, a slab adopted on re-submit and one swapped in by Change
 * slabs were all packed by "Commercial packing" and are never set aside.
 */
export function packedOutsideTheListSince(packedOn: PackedOnListLike, latestPack: PackEntryLike | null | undefined): boolean {
  if (!latestPack || packedOn.submittedAt == null || latestPack.at == null) return false;
  const source = typeof latestPack.source === "string" ? latestPack.source.trim() : "";
  if (!source || source === COMMERCIAL_PACKING_SOURCE) return false;
  const at = new Date(latestPack.at).getTime();
  const sent = new Date(packedOn.submittedAt).getTime();
  return Number.isFinite(at) && Number.isFinite(sent) && at > sent;
}

/**
 * THE HOLD A RETURN TO OPEN STOCK MUST TAKE WITH IT (FG-5).
 *
 * release always cleared reservedForPi, customer, reservedAt and
 * reservationExpiresAt. uncts and unchromia land on AVAILABLE too and cleared
 * none of them, so a slab RESERVED under P-77, marked CTS and then un-marked
 * came back AVAILABLE still reading "PI P-77": the PI filter found it, the
 * table showed a hold, and the lapsed-hold sweep — which looks only at RESERVED
 * — never cleared it. A slab in open stock is held for nobody, so every action
 * that puts one there clears the hold, the way release does.
 *
 * AND A PACK FROM OPEN STOCK OR FROM A RETURN (`from`, the status the slab is
 * packed from — FG-2, after the first review of the fix). pack wrote only the
 * status, so a slab still carrying a dead hold's PI, or a returned slab still
 * carrying the PI it was first dispatched under, went PACKED reading that PI —
 * and the dispatch refusal then took it for a live hold and turned away the
 * honest dispatch under the real buyer's PI. Neither AVAILABLE nor RETURNED is
 * a hold, so packing from either takes the leftover with it; a pack from
 * RESERVED keeps the hold it packs, which is the whole point of packing it.
 */
export function clearsHold(action: StatusAction, from?: string | null): boolean {
  if (action === "pack") return from === "AVAILABLE" || from === "RETURNED" || from === "CHROMIA";
  // notfound / found (Read Inventory, 14 Dec 2026): neither a missing slab nor one found again is held for anybody.
  return action === "release" || action === "uncts" || action === "unchromia" || action === "rechromia" || action === "notfound" || action === "found";
}

/**
 * WHAT A DISPATCH WRITES INTO THE PI AND CUSTOMER COLUMNS. A typed PI or
 * customer is written, as it always was. Left blank, a dispatch keeps what the
 * row carries — a RESERVED or PACKED slab's PI is its hold, the order it ships
 * for — EXCEPT from CHROMIA (owner, 3 Nov 2026: a slab at Chromia can be
 * dispatched). CHROMIA is never a hold: the bridge enters it from AVAILABLE or
 * RETURNED, and a RETURNED slab still carries the PI and customer it last left
 * under, so keeping them would ship a printed slab, and log it, as the old
 * order's. Those are cleared instead. Absent key = the column is left alone.
 */
export function dispatchLabels(
  status: unknown,
  typed: { pi?: string | null; customer?: string | null },
): { pi?: string | null; customer?: string | null } {
  const leftover = String(status ?? "") === "CHROMIA";
  const out: { pi?: string | null; customer?: string | null } = {};
  if (typed.pi !== undefined && typed.pi !== null) out.pi = typed.pi;
  else if (leftover) out.pi = null;
  if (typed.customer !== undefined && typed.customer !== null) out.customer = typed.customer;
  else if (leftover) out.customer = null;
  return out;
}

/**
 * WAS A PACKED SLAB'S PI PUT THERE BY A HOLD? From the status the slab went
 * PACKED from, as its last entry into PACKED recorded it (fg_slab_event:
 * oldValue of the latest status event whose newValue is PACKED). RESERVED: a
 * hold, packed. AVAILABLE or RETURNED: a leftover (see clearsHold — packs made
 * after this change no longer leave one). Anything else, or no event: not
 * known, null, which holdOwnershipRefusal counts as a hold — a history that
 * cannot be read refuses rather than guesses.
 */
export function packedLabelIsHold(packedFrom: unknown): boolean | null {
  const from = typeof packedFrom === "string" ? packedFrom.trim().toUpperCase() : "";
  if (from === "RESERVED") return true;
  if (from === "AVAILABLE" || from === "RETURNED") return false;
  return null;
}
