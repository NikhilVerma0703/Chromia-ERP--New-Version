-- 0018 — Daily Activities, shared by Chromia and Robo (19 Dec 2026).
--
-- daily_activity_day is one operator's record for one date — (date,
-- operatorId) is unique, so the same day entered from either ERP is the same
-- row — and daily_activity_entry its activities, in order, each on a shift of
-- that date. The shift's ERP, In-Time and Out-Time are not copied here: they
-- are read from attendance_day. A NULL fromTime is the In-Time and a NULL
-- toTime the Out-Time.
--
-- Two new tables. Nothing existing is altered, copied or deleted.

-- CreateTable
CREATE TABLE "daily_activity_day" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "remarks" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_activity_day_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_activity_entry" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "shiftNo" INTEGER NOT NULL DEFAULT 1,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "fromTime" TEXT,
    "toTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_activity_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "daily_activity_day_date_operatorId_key" ON "daily_activity_day"("date", "operatorId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_activity_entry_dayId_shiftNo_position_key" ON "daily_activity_entry"("dayId", "shiftNo", "position");

-- AddForeignKey
ALTER TABLE "daily_activity_day" ADD CONSTRAINT "daily_activity_day_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "attendance_operator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_activity_entry" ADD CONSTRAINT "daily_activity_entry_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "daily_activity_day"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

