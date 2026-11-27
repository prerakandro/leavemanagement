import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { queueWhere, requestInclude, serializeRequest } from "@/lib/server/approvals";

export async function GET() {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const now = new Date();
  const chartStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const [employeeCount, statusGroups, pendingManager, pendingHr, awaitingMe, pending, recent, requestsForChart] = await Promise.all([
    prisma.user.count({ where: { role: { not: "ADMIN" }, isActive: true } }),
    prisma.leaveRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.leaveRequest.count({ where: queueWhere("manager", admin)! }),
    prisma.leaveRequest.count({ where: queueWhere("hr", admin)! }),
    prisma.leaveRequest.count({ where: queueWhere("action", admin)! }),
    // Requests the admin can act on now (HR stage, or their own direct reports).
    prisma.leaveRequest.findMany({ where: queueWhere("action", admin)!, include: requestInclude, orderBy: { createdAt: "asc" }, take: 5 }),
    prisma.leaveRequest.findMany({ include: requestInclude, orderBy: { updatedAt: "desc" }, take: 8 }),
    // Only the 6 months shown in the chart, not every request ever made.
    prisma.leaveRequest.findMany({ where: { createdAt: { gte: chartStart } }, select: { createdAt: true } }),
  ]);
  const byStatus = (status: string) => statusGroups.find((item) => item.status === status)?._count._all ?? 0;
  const counts = {
    totalEmployees: employeeCount,
    totalRequests: statusGroups.reduce((sum, item) => sum + item._count._all, 0),
    pending: byStatus("PENDING") + byStatus("MANAGER_APPROVED"),
    pendingManager, pendingHr, awaitingMe,
    approved: byStatus("APPROVED"), rejected: byStatus("REJECTED"), cancelled: byStatus("CANCELLED"),
  };
  const chart = [] as { month: string; requests: number }[];
  const formatter = new Intl.DateTimeFormat("en", { month: "short" });
  for (let offset = 5; offset >= 0; offset--) { const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1)); const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)); chart.push({ month: formatter.format(date), requests: requestsForChart.filter(request => request.createdAt >= date && request.createdAt < next).length }); }
  return NextResponse.json({
    counts, chart,
    statusBreakdown: [{ name: "Pending manager", value: pendingManager }, { name: "Pending HR", value: pendingHr }, { name: "Approved", value: counts.approved }, { name: "Rejected", value: counts.rejected }],
    pending: pending.map((row) => serializeRequest(row, admin)),
    recent: recent.map((row) => serializeRequest(row, admin)),
  });
}
