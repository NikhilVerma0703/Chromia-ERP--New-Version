-- 0014 — Stock Date = Production Date (2 Dec 2026).
--
-- A slab is stocked on the day it was produced. The Stock Date of every stock
-- entry used to be the moment the QC save (or the register import, or the
-- Alter From Dispatched) happened — often days after the slab's Production
-- Date — and that later date was also the earliest a Stock Outcome could be
-- dated, so a slab produced in February and dispatched long ago could not be
-- recorded with its real date.
--
-- From now on the app writes the slab's Production Date (chromia_slab.
-- received_date) as the Stock Date, and moves it when the Production Date is
-- corrected. This corrects every EXISTING stock entry the same way.
--
-- Data only: no column changes. Only the Stock Date is touched; release
-- dates, outcomes, events and movements are left as recorded. Safe to run
-- again: a row already equal is not matched.

UPDATE "chromia_stock_entry" AS se
SET "stock_date" = s."received_date",
    "updated_at" = CURRENT_TIMESTAMP
FROM "chromia_slab" AS s
WHERE se."slab_id" = s."id"
  AND se."stock_date" IS DISTINCT FROM s."received_date";
