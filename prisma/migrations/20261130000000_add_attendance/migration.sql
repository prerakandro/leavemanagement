-- Milestone 5: Attendance & HR Reports.
-- Additive only: two new tables and one new enum. No existing table, column or row is changed.

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'LATE', 'HALF_DAY');

-- CreateTable
CREATE TABLE "Attendance" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "checkIn" TIMESTAMP(3) NOT NULL,
    "checkOut" TIMESTAMP(3),
    "workedMinutes" INTEGER,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "isLate" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "workStartMinutes" INTEGER NOT NULL DEFAULT 540,
    "lateGraceMinutes" INTEGER NOT NULL DEFAULT 15,
    "halfDayBelowMinutes" INTEGER NOT NULL DEFAULT 240,
    "trackingStartDate" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: one attendance record per employee per day (blocks duplicate check-ins, even concurrent ones).
CREATE UNIQUE INDEX "Attendance_userId_date_key" ON "Attendance"("userId", "date");

-- CreateIndex
CREATE INDEX "Attendance_date_status_idx" ON "Attendance"("date", "status");

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data integrity: a check-out can never be before its check-in, and worked minutes are never negative.
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_checkOut_after_checkIn_check" CHECK ("checkOut" IS NULL OR "checkOut" >= "checkIn");
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_workedMinutes_check" CHECK ("workedMinutes" IS NULL OR "workedMinutes" >= 0);
ALTER TABLE "AttendanceSettings" ADD CONSTRAINT "AttendanceSettings_single_row_check" CHECK ("id" = 'default');
ALTER TABLE "AttendanceSettings" ADD CONSTRAINT "AttendanceSettings_ranges_check" CHECK (
    "workStartMinutes" BETWEEN 0 AND 1439 AND "lateGraceMinutes" BETWEEN 0 AND 600 AND "halfDayBelowMinutes" BETWEEN 0 AND 1440
);

-- Default rules. Tracking starts on the day this migration runs, so earlier days are never shown as absent.
INSERT INTO "AttendanceSettings" ("id", "timezone", "workStartMinutes", "lateGraceMinutes", "halfDayBelowMinutes", "trackingStartDate", "updatedAt")
VALUES ('default', 'Asia/Kolkata', 540, 15, 240, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date, CURRENT_TIMESTAMP);

-- Security: the app reaches the database only through Prisma on the server. With RLS enabled and no
-- policies, Supabase's public (anon/authenticated) API cannot read or write attendance data.
ALTER TABLE "Attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AttendanceSettings" ENABLE ROW LEVEL SECURITY;
