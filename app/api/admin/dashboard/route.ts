import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";

export async function GET() {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const now = new Date();
  const chartStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const [employeeCount, statusGroups, pending, recent, requestsForChart] = await Promise.all([
    prisma.user.count({ where: { role: "EMPLOYEE", isActive: true } }),
    prisma.leaveRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.leaveRequest.findMany({ where: { status: "PENDING" }, include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.leaveRequest.findMany({ include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 8 }),
    // Only the 6 months shown in the chart, not every request ever made.
    prisma.leaveRequest.findMany({ where: { createdAt: { gte: chartStart } }, select: { createdAt: true } }),
  ]);
  const counts = { totalEmployees: employeeCount, totalRequests: statusGroups.reduce((sum, item) => sum + item._count._all, 0), pending: 0, approved: 0, rejected: 0 };
  for (const item of statusGroups) { if (item.status === "PENDING") counts.pending = item._count._all; if (item.status === "APPROVED") counts.approved = item._count._all; if (item.status === "REJECTED") counts.rejected = item._count._all; }
  const chart = [] as { month: string; requests: number }[];
  const formatter = new Intl.DateTimeFormat("en", { month: "short" });
  for (let offset = 5; offset >= 0; offset--) { const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1)); const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)); chart.push({ month: formatter.format(date), requests: requestsForChart.filter(request => request.createdAt >= date && request.createdAt < next).length }); }
  return NextResponse.json({ counts, chart, statusBreakdown: [{ name: "Pending", value: counts.pending }, { name: "Approved", value: counts.approved }, { name: "Rejected", value: counts.rejected }], pending, recent });
}
