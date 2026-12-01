-- 0013 — Recalibration: SENT TO and Rejected Slabs (1 Dec 2026).
--
-- The Recalibration Dashboard's Ready for Recalibration list can send a slab
-- to Trimming (Without Printing) or dispatch it as base material; its Received
-- from Recalibration list can send it to Trimming or reject it (Crack Slab,
-- Bend Slab, Others). The choice, its date and the reason are kept on the trip
-- it closes. A rejected slab keeps status GRADED with the new outcome REJECTED.
--
-- Additive: one enum value, two enums, three nullable columns. No row is
-- changed. Guarded, so it is safe to run again by hand.

ALTER TYPE "chromia_disposition" ADD VALUE IF NOT EXISTS 'REJECTED';

DO $$ BEGIN
  CREATE TYPE "chromia_recalibration_sent_to" AS ENUM ('TRIMMING', 'BASE_MATERIAL', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "chromia_rejection_reason" AS ENUM ('CRACK_SLAB', 'BEND_SLAB', 'OTHERS');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "chromia_recalibration_cycle"
  ADD COLUMN IF NOT EXISTS "sent_to" "chromia_recalibration_sent_to",
  ADD COLUMN IF NOT EXISTS "sent_to_date" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejection_reason" "chromia_rejection_reason";
