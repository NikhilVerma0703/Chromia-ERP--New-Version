-- 0017 — Orders: Customer → PI / Reference Number → one order per design
-- (7 Dec 2026, change 2 of the 07 Dec round).
--
-- chromia_order_pi holds each customer's PI / Reference Numbers, saved the
-- first time one is entered and offered on the Order Entry form from then on;
-- (customer_key, number_key) — both lower-cased, spaces collapsed — find it
-- again however it is typed. last_serial is the S.No. its latest order took.
--
-- chromia_order gains pi_id and pi_serial (its S.No. within the PI, unique per
-- PI). Existing orders keep every value they have and get no PI: they are
-- given theirs by editing them, and until then each counts on its own in the
-- Total Completed / Pending Orders KPIs. Nothing is copied, moved or deleted.

-- AlterTable
ALTER TABLE "chromia_order" ADD COLUMN     "pi_id" TEXT,
ADD COLUMN     "pi_serial" INTEGER;

-- CreateTable
CREATE TABLE "chromia_order_pi" (
    "id" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_key" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "number_key" TEXT NOT NULL,
    "last_serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chromia_order_pi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chromia_order_pi_customer_key_number_key_key" ON "chromia_order_pi"("customer_key", "number_key");

-- CreateIndex
CREATE INDEX "chromia_order_pi_id_idx" ON "chromia_order"("pi_id");

-- CreateIndex
CREATE UNIQUE INDEX "chromia_order_pi_id_pi_serial_key" ON "chromia_order"("pi_id", "pi_serial");

-- AddForeignKey
ALTER TABLE "chromia_order" ADD CONSTRAINT "chromia_order_pi_id_fkey" FOREIGN KEY ("pi_id") REFERENCES "chromia_order_pi"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
