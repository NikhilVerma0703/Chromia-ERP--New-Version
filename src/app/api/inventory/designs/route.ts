// Design-merge (DesignAlias) management: variant -> canonical, reversible.
// GET  -> { aliases, designs }  (inventory roles; designs = distinct in stock)
// POST { variant, canonical }  -> create/update a merge   (admin only)
// DELETE ?variant=...          -> un-merge                (admin only)
/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { inventoryGate, inventoryReadGate, isInventoryAdmin, SLABS_ONLY_ROLES } from "@/lib/inventory/access";
import { CATALOGUE_COLOURS } from "@/lib/catalogue/colours";
import { foldName, suggestDesigns, isResolved } from "@/lib/inventory/designSuggest";
import { approvalsCarried, designResolver, mergeCarriesSpelling } from "@/lib/inventory/approvalKey";
import { designCheck, designList, designPickerList } from "@/lib/designList/server";
import { designKey, listSpelling } from "@/lib/designList/rules";

const db = prisma as any;
const clean = (v: unknown) => String(v ?? "").trim().slice(0, 120);
const mergeSchema = z.object({
  variant: z.string().trim().min(1, "Both variant and canonical are required").max(120),
  canonical: z.string().trim().min(1, "Both variant and canonical are required").max(120),
});

// The listing is a read, so it is on the read gate like every other read —
// but it stays Admin-only behind it, which is the rule that actually decides
// this handler and the reason a view-grant login sees nothing new here. The
// gate is still moved, deliberately: leaving one GET on the write gate would
// have made "reads use inventoryReadGate" a rule with an exception nobody
// could see the reason for, and the day the Admin check is relaxed the gate
// underneath it would be the wrong one.
export async function GET() {
  const g = await inventoryReadGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  if (!(await isInventoryAdmin())) return Response.json({ error: "Admin only" }, { status: 403 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (SLABS_ONLY_ROLES.has(String((g.user as any)?.role ?? ""))) return Response.json({ error: "Not available for this login" }, { status: 403 });
  try {
    const [aliases, designRows, counts] = await Promise.all([
      db.designAlias.findMany({ orderBy: [{ canonical: "asc" }, { variant: "asc" }] }),
      // Code review 27 Oct 2026 (E2E-73): groupBy, not findMany({ distinct }), which Prisma runs
      // in memory after reading every slab's design. Same names, same A-Z order.
      db.finishedSlab.groupBy({ by: ["design"], where: { design: { not: null } }, orderBy: { design: "asc" } }),
      // WITH SLAB COUNTS, because the backlog is worked by how much stock is
      // stuck behind each name, not alphabetically. 665 slabs spelt "Simply
      // white" is a morning's win; one slab spelt "Cal" is not.
      db.$queryRawUnsafe(
        `SELECT design, COUNT(*)::int AS n,
                COUNT(DISTINCT batch_number)::int AS batches
           FROM fg_finished_slab
          WHERE design IS NOT NULL AND design <> ''
          GROUP BY 1`,
      ).catch(() => []),
    ]);

    // ── THE BACKLOG, which is what the screen is actually for ───────────────
    //
    // Every design name in stock that is neither on the colour chart nor
    // already merged away. 104 of the 488 names in the yard, and the reason
    // "Antique Greya" and "An" were being offered in the filter dropdown beside
    // real colours: a name nobody has merged counts as a design of its own.
    const merged = new Set<string>(aliases.map((a: any) => a.variant));
    const known = new Set<string>([
      ...CATALOGUE_COLOURS.map((c: any) => c.name),
      ...aliases.map((a: any) => a.canonical),
    ]);
    const countBy = new Map<string, { n: number; batches: number }>(
      (counts as any[]).map((r: any) => [String(r.design), { n: Number(r.n || 0), batches: Number(r.batches || 0) }]),
    );

    // CASE TWINS ARE ONE DECISION, NOT TWO. "Simply white" (665) and "Simply
    // White" (68) are the same name typed twice; asking about each separately
    // doubles the work and invites two different answers.
    const groups = new Map<string, { spellings: string[]; slabs: number; batches: number }>();
    for (const row of designRows as any[]) {
      const raw = String(row.design ?? "");
      if (!raw || isResolved(raw, known, merged)) continue;
      const key = foldName(raw);
      if (!key) continue;
      const c = countBy.get(raw) ?? { n: 0, batches: 0 };
      const g = groups.get(key) ?? { spellings: [], slabs: 0, batches: 0 };
      g.spellings.push(raw);
      g.slabs += c.n;
      g.batches = Math.max(g.batches, c.batches);
      groups.set(key, g);
    }

    const backlog = [...groups.entries()]
      .map(([key, g]) => ({
        key,
        // the spelling the yard uses most is the one to standardise on, unless
        // a suggestion beats it
        spellings: g.spellings.sort((a, b) => (countBy.get(b)?.n ?? 0) - (countBy.get(a)?.n ?? 0)),
        slabs: g.slabs,
        batches: g.batches,
        suggestions: suggestDesigns(g.spellings[0], known, 3),
      }))
      .sort((a, b) => b.slabs - a.slabs);

    return Response.json({
      aliases,
      designs: designRows.map((r: any) => r.design).filter(Boolean),
      // The design-name list (lib/designList): what a merge may go into, and
      // what the slab edit may name.
      list: await designPickerList().catch(() => []),
      known: [...known].sort((a, b) => a.localeCompare(b)),
      backlog,
      backlogTotals: {
        names: backlog.length,
        slabs: backlog.reduce((n, b) => n + b.slabs, 0),
        withSuggestion: backlog.filter((b) => b.suggestions.length > 0).length,
      },
    });
  } catch (e) {
    console.error("Design alias list error:", e);
    return Response.json({ aliases: [], designs: [], known: [], backlog: [], backlogTotals: { names: 0, slabs: 0, withSuggestion: 0 } }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const g = await inventoryGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (SLABS_ONLY_ROLES.has(String((g.user as any)?.role ?? ""))) return Response.json({ error: "Not available for this login" }, { status: 403 });
  if (!(await isInventoryAdmin())) return Response.json({ error: "Admin only" }, { status: 403 });
  try {
    const raw = await request.json().catch(() => null);
    const parsed = mergeSchema.safeParse(raw);
    if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
    const { variant } = parsed.data;
    // A merge goes into a name on the design-name list, in the list's spelling
    // (lib/designList/rules.ts; owner, 8 Oct 2026).
    const listed = await designCheck(parsed.data.canonical);
    if (!listed.ok) return Response.json({ error: `Merge into a design on the list. ${listed.error}` }, { status: 400 });
    const canonical = listed.value!;
    // A name still offered on the design-name list cannot be merged away: the
    // forms would go on saving it while stock files it under another design.
    // Retire it on the Design names page first.
    const offered = listSpelling(variant, await designList());
    if (offered && designKey(offered) !== designKey(canonical)) {
      return Response.json({ error: `“${offered}” is on the design-name list. Retire it on the Design names page first, then merge it.` }, { status: 400 });
    }
    if (variant === canonical) return Response.json({ error: "Variant and canonical are the same" }, { status: 400 });
    // no chains: canonical must not itself be a merged variant; variant must not be a canonical of others
    const [chainUp, chainDown] = await Promise.all([
      db.designAlias.findUnique({ where: { variant: canonical } }),
      db.designAlias.findFirst({ where: { canonical: variant } }),
    ]);
    if (chainUp) return Response.json({ error: `"${canonical}" is already merged into "${chainUp.canonical}" — merge into that instead` }, { status: 400 });
    if (chainDown) return Response.json({ error: `"${variant}" is a canonical with merges — un-merge those first` }, { status: 400 });
    const by = (g.user as any)?.name ?? null;
    // The merge and the approvals it carries are one write (approvalsCarried):
    // a merge saved without them takes the variant's approved batches off sale
    // and off the Salesforce stock feed until somebody approves them again
    // under the new name.
    const { row, carried } = await db.$transaction(async (tx: any) => {
      const saved = await tx.designAlias.upsert({
        where: { variant },
        create: { variant, canonical, createdBy: by },
        update: { canonical, createdBy: by },
      });
      // Every spelling the merge moves, not only the one typed into the merge
      // box: the gate files a case twin of a merged variant under the canonical
      // too, so the twin's approvals have to travel with it
      // (approvalKey.mergeCarriesSpelling says which, and why not more). The
      // resolver is built from the aliases as they stand AFTER the upsert above.
      const [aliasesNow, allApproved] = await Promise.all([
        tx.designAlias.findMany({ select: { variant: true, canonical: true } }),
        tx.salesApprovedBatch.findMany({ select: { design: true, batch: true } }),
      ]);
      const resolveNow = designResolver(aliasesNow);
      const approved: { design: string; batch: string }[] = (allApproved as { design: string; batch: string }[])
        .filter((r) => mergeCarriesSpelling(r.design, variant, canonical, resolveNow));
      const data = approvalsCarried(approved, variant, canonical, by);
      const made = data.length ? await tx.salesApprovedBatch.createMany({ data, skipDuplicates: true }) : { count: 0 };
      return { row: saved, carried: made.count as number };
    });
    return Response.json({ ...row, approvalsCarried: carried });
  } catch (e) {
    console.error("Design alias save error:", e);
    return Response.json({ error: "Save failed" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const g = await inventoryGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (SLABS_ONLY_ROLES.has(String((g.user as any)?.role ?? ""))) return Response.json({ error: "Not available for this login" }, { status: 403 });
  if (!(await isInventoryAdmin())) return Response.json({ error: "Admin only" }, { status: 403 });
  try {
    const raw = String(new URL(request.url).searchParams.get("variant") ?? "").slice(0, 120);
    const variant = clean(raw);
    if (!variant) return Response.json({ error: "variant required" }, { status: 400 });
    // THE ROW THE SCREEN LISTED IS THE ROW THIS DELETES. A variant can be
    // stored with its spaces — 'Paetra Grey ' (scripts/0150) is how 59 QC rows
    // spell it, and a QC save copies that onto the slab, so its exact alias is
    // needed. Trimming first made Un-merge on it delete its trimmed twin
    // 'Paetra Grey' instead and leave the spaced row for good. The exact
    // spelling is matched first; the trimmed one only when none is stored.
    const exact = await db.designAlias.deleteMany({ where: { variant: raw } });
    if (exact.count === 0 && raw !== variant) await db.designAlias.deleteMany({ where: { variant } });
    return Response.json({ ok: true });
  } catch (e) {
    console.error("Design alias delete error:", e);
    return Response.json({ error: "Delete failed" }, { status: 500 });
  }
}
