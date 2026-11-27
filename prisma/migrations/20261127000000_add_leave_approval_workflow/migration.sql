-- Milestone 4: Leave Approval Workflow.
-- Additive only: no leave request, balance or employee row is deleted, and existing statuses are unchanged.
-- Existing requests are given a history (submission + any recorded decision) built from data already stored.

-- CreateEnum
CREATE TYPE "ApprovalStage" AS ENUM ('MANAGER', 'HR');

-- CreateEnum
CREATE TYPE "LeaveEventAction" AS ENUM ('SUBMITTED', 'MANAGER_APPROVED', 'HR_APPROVED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'HR';

-- AlterEnum
ALTER TYPE "LeaveStatus" ADD VALUE 'MANAGER_APPROVED';

-- AlterTable
ALTER TABLE "LeaveRequest" ADD COLUMN     "hrApprovedAt" TIMESTAMP(3),
ADD COLUMN     "hrApproverId" TEXT,
ADD COLUMN     "managerApprovedAt" TIMESTAMP(3),
ADD COLUMN     "managerApproverId" TEXT,
ADD COLUMN     "rejectedStage" "ApprovalStage",
ADD COLUMN     "rejectionComment" TEXT;

-- CreateTable
CREATE TABLE "LeaveRequestEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" "LeaveEventAction" NOT NULL,
    "stage" "ApprovalStage",
    "fromStatus" "LeaveStatus",
    "toStatus" "LeaveStatus" NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveRequestEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaveRequestEvent_requestId_createdAt_idx" ON "LeaveRequestEvent"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "User_managerId_idx" ON "User"("managerId");

-- CreateIndex
CREATE INDEX "LeaveRequest_userId_status_idx" ON "LeaveRequest"("userId", "status");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_managerApproverId_fkey" FOREIGN KEY ("managerApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_hrApproverId_fkey" FOREIGN KEY ("hrApproverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequestEvent" ADD CONSTRAINT "LeaveRequestEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "LeaveRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequestEvent" ADD CONSTRAINT "LeaveRequestEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A user can never be their own reporting manager.
ALTER TABLE "User" ADD CONSTRAINT "User_managerId_not_self_check" CHECK ("managerId" IS NULL OR "managerId" <> "id");

-- Backfill: carry the rejection remark (previously only kept in AuditLog) onto rejected requests.
UPDATE "LeaveRequest" r
SET "rejectionComment" = (
    SELECT a."metadata"->>'remark' FROM "AuditLog" a
    WHERE a."entity" = 'LeaveRequest' AND a."entityId" = r."id" AND a."action" = 'REJECT'
    ORDER BY a."createdAt" DESC LIMIT 1
)
WHERE r."status" = 'REJECTED' AND r."rejectionComment" IS NULL;

-- Backfill history: one SUBMITTED event per existing request.
INSERT INTO "LeaveRequestEvent" ("id", "requestId", "actorId", "actorName", "action", "stage", "fromStatus", "toStatus", "comment", "createdAt")
SELECT 'evt_' || md5(r."id" || ':submitted'), r."id", r."userId", u."name", 'SUBMITTED', NULL, NULL, 'PENDING', NULL, r."createdAt"
FROM "LeaveRequest" r JOIN "User" u ON u."id" = r."userId";

-- Backfill history: the single-step decision recorded before this migration (stage unknown, so NULL).
INSERT INTO "LeaveRequestEvent" ("id", "requestId", "actorId", "actorName", "action", "stage", "fromStatus", "toStatus", "comment", "createdAt")
SELECT 'evt_' || md5(r."id" || ':decision'), r."id", r."reviewerId", COALESCE(rv."name", 'Unknown reviewer'),
       CASE r."status" WHEN 'APPROVED' THEN 'APPROVED'::"LeaveEventAction" ELSE 'REJECTED'::"LeaveEventAction" END,
       NULL, 'PENDING', r."status",
       (SELECT a."metadata"->>'remark' FROM "AuditLog" a
        WHERE a."entity" = 'LeaveRequest' AND a."entityId" = r."id" AND a."action" IN ('APPROVE', 'REJECT')
        ORDER BY a."createdAt" DESC LIMIT 1),
       COALESCE(r."reviewedAt", r."updatedAt")
FROM "LeaveRequest" r LEFT JOIN "User" rv ON rv."id" = r."reviewerId"
WHERE r."status" IN ('APPROVED', 'REJECTED');

-- Security: the app reaches the database only through Prisma on the server. With RLS enabled and no
-- policies, Supabase's public (anon/authenticated) API cannot read or write approval history.
ALTER TABLE "LeaveRequestEvent" ENABLE ROW LEVEL SECURITY;
