-- 0019 — Finished Goods (/inventory) for the Chromia Incharge (29 Dec 2026).
--
-- The section came across from the main ERP with the tables it reads that were
-- not here yet: the invoice attached to a dispatch, and the polishing entries
-- behind the Polishing report. NOT_FOUND is the main ERP's eighth slab status
-- (an approved stock count writes it); the status list and filters name it.
--
-- Two new tables and one enum value. Nothing existing is altered, copied or
-- deleted. The columns are the main ERP's (scripts/0015, 0166; polish_entry).

-- AlterEnum
ALTER TYPE "SlabStatus" ADD VALUE IF NOT EXISTS 'NOT_FOUND';

-- CreateTable
CREATE TABLE "fg_dispatch_invoice" (
    "id" TEXT NOT NULL,
    "pi" TEXT,
    "customer" TEXT,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA,
    "data_r2_key" TEXT,
    "data_sha256" TEXT,
    "slab_numbers" DOUBLE PRECISION[],
    "dispatched_by" TEXT,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fg_dispatch_invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "polish_entry" (
    "id" TEXT NOT NULL,
    "airtableId" TEXT NOT NULL,
    "slab_number" DOUBLE PRECISION,
    "batch_number" TEXT,
    "calliberator" TEXT,
    "design" TEXT,
    "created" TIMESTAMP(3),
    "polishing_status" TEXT,
    "slab_thickness" TEXT,
    "polish_side" TEXT,
    "thickness_1_mm" DOUBLE PRECISION,
    "thickness_2_mm" DOUBLE PRECISION,
    "thickness_3_mm" DOUBLE PRECISION,
    "thickness_4_mm" DOUBLE PRECISION,
    "sku" TEXT,
    "barcode" JSONB,
    "barcode_api_link" JSONB,
    "remarks" TEXT,
    "polish_qc" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "slab_photo" JSONB,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "synced_at" TIMESTAMP(3) NOT NULL,
    "batch_key" TEXT,
    "entered_by_user_id" TEXT,

    CONSTRAINT "polish_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "polish_entry_airtableId_key" ON "polish_entry"("airtableId");

-- CreateIndex
CREATE INDEX "polish_entry_batch_key_idx" ON "polish_entry"("batch_key");

-- CreateIndex
CREATE INDEX "polish_entry_imported_at_idx" ON "polish_entry"("imported_at");

-- CreateIndex
CREATE INDEX "polish_entry_created_idx" ON "polish_entry"("created");

-- CreateIndex
CREATE INDEX "polish_entry_slab_number_idx" ON "polish_entry"("slab_number");

