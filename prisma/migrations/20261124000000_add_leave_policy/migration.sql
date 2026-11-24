-- Milestone 3: Leave Policy Management.
-- Additive only: no existing rows are changed or deleted.

-- AlterTable: snapshot columns for new leave requests (existing rows stay NULL).
ALTER TABLE "LeaveRequest" ADD COLUMN     "days" INTEGER,
ADD COLUMN     "isPaid" BOOLEAN,
ADD COLUMN     "leaveTypeName" TEXT;

-- CreateTable
CREATE TABLE "LeaveType" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isPaid" BOOLEAN NOT NULL DEFAULT true,
    "annualAllowance" INTEGER,
    "maxDaysPerRequest" INTEGER,
    "minNoticeDays" INTEGER NOT NULL DEFAULT 0,
    "minServiceDays" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveType_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LeaveType_annualAllowance_check" CHECK ("annualAllowance" IS NULL OR ("annualAllowance" >= 0 AND "annualAllowance" <= 365)),
    CONSTRAINT "LeaveType_maxDaysPerRequest_check" CHECK ("maxDaysPerRequest" IS NULL OR ("maxDaysPerRequest" >= 1 AND "maxDaysPerRequest" <= 365)),
    CONSTRAINT "LeaveType_minNoticeDays_check" CHECK ("minNoticeDays" >= 0 AND "minNoticeDays" <= 365),
    CONSTRAINT "LeaveType_minServiceDays_check" CHECK ("minServiceDays" >= 0 AND "minServiceDays" <= 3650)
);

-- CreateTable
CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_code_key" ON "LeaveType"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_name_key" ON "LeaveType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_date_key" ON "Holiday"("date");

-- Allocations can never be negative (table is currently unused, so this cannot fail on existing rows).
ALTER TABLE "LeaveBalance" ADD CONSTRAINT "LeaveBalance_total_check" CHECK ("total" >= 0 AND "total" <= 365);

-- Register the four leave types the app already offers, so applying for leave keeps working unchanged.
-- No annual limit is set (NULL); administrators configure allowances in Leave Types.
INSERT INTO "LeaveType" ("id", "code", "name", "isPaid", "updatedAt") VALUES
    ('lt_annual',   'ANNUAL',   'Annual Leave',   true,  CURRENT_TIMESTAMP),
    ('lt_sick',     'SICK',     'Sick Leave',     true,  CURRENT_TIMESTAMP),
    ('lt_personal', 'PERSONAL', 'Personal Leave', true,  CURRENT_TIMESTAMP),
    ('lt_unpaid',   'UNPAID',   'Unpaid Leave',   false, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

-- Keep the new tables private from Supabase's public API (Prisma connects as the owner and is unaffected).
ALTER TABLE "LeaveType" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Holiday" ENABLE ROW LEVEL SECURITY;
