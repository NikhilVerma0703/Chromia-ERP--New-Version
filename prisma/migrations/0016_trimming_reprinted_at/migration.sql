-- 0016 — Trimming: when a slab trimmed without design printing is reprinted
-- (7 Dec 2026, change 1 of the 07 Dec round).
--
-- Available Slabs after Trimming = Received from Trimming − slabs already
-- reprinted. A slab from the line (graded C → Trimming) comes back from
-- trimming carrying its print: it is reprinted, "QC Awaiting", and in Received
-- only. A slab trimmed WITHOUT design printing comes back unprinted:
-- "Reprinting Awaiting", in Received AND Available, until its print is
-- recorded. This column records that moment, as recalibration's restarted_at
-- records a reprint after a trip.
--
-- Data: the only existing rows that were reprinted are slabs without design
-- printing already graded after trimming — printed and graded in one save —
-- so they get their QC moment. Slabs from the line need nothing (they are
-- reprinted by being printed slabs); slabs without printing that are back and
-- not graded stay waiting for their reprint. Safe to run again.

ALTER TABLE "chromia_trimming" ADD COLUMN IF NOT EXISTS "reprinted_at" TIMESTAMP(3);
ALTER TABLE "chromia_trimming_attempt" ADD COLUMN IF NOT EXISTS "reprinted_at" TIMESTAMP(3);

UPDATE "chromia_trimming"
SET "reprinted_at" = "qc_at"
WHERE "source" = 'WITHOUT_PRINTING'
  AND "qc_at" IS NOT NULL
  AND "reprinted_at" IS NULL;
