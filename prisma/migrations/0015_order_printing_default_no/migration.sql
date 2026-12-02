-- 0015 — Orders: Printing Completed? is No by default (2 Dec 2026, change 4).
--
-- Every order reads "Printing NOT Completed" (red) until Printing Completed?
-- is set to Yes (green). The app saves No when nothing is chosen; this makes
-- No the column's default and sets every EXISTING order that has no choice
-- yet to No, so the database, the Edit form, the Orders table and the
-- Dashboard KPIs all say the same. Orders set to Yes or No are untouched.
-- Safe to run again.

ALTER TABLE "chromia_order" ALTER COLUMN "printing_completed" SET DEFAULT false;

UPDATE "chromia_order"
SET "printing_completed" = false,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "printing_completed" IS NULL;
