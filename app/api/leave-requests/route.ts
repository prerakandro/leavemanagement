import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { leaveRequestSchema, hasDateOverlap } from "@/lib/shared/validation";
import { checkEligibility, countWorkingDays, parseIsoDate } from "@/lib/shared/leave-policy";
import { balanceFor, holidayDates } from "@/lib/server/leave-policy";

export async function GET(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "ALL").toUpperCase();
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));
  const sort = params.get("sort") === "oldest" ? "asc" : "desc";
  if (!["ALL", "PENDING", "APPROVED", "REJECTED"].includes(status)) return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });
  if (user.role !== "EMPLOYEE" && user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const where: Prisma.LeaveRequestWhereInput = user.role === "EMPLOYEE" ? { userId: user.id } : {};
  if (status !== "ALL") where.status = status as Prisma.LeaveRequestWhereInput["status"];
  const include = { user: { select: { id: true, name: true, email: true } }, reviewer: { select: { id: true, name: true } } };
  const [requests, total, counts] = await Promise.all([
    prisma.leaveRequest.findMany({ where, include, orderBy: { createdAt: sort }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.leaveRequest.count({ where }),
    prisma.leaveRequest.groupBy({ by: ["status"], where: user.role === "EMPLOYEE" ? { userId: user.id } : {}, _count: { _all: true } }),
  ]);
  const reviewLogs = await prisma.auditLog.findMany({ where: { entity: "LeaveRequest", entityId: { in: requests.map((v) => v.id) }, action: { in: ["APPROVE", "REJECT"] } }, orderBy: { createdAt: "desc" } });
  const enrichedRequests = requests.map((item) => {
    const log = reviewLogs.find((v) => v.entityId === item.id);
    const metadata = log?.metadata as { remark?: string } | null;
    return { ...item, reviewRemark: metadata?.remark || null };
  });
  const statusCounts: Record<string, number> = { ALL: counts.reduce((n, v) => n + v._count._all, 0), PENDING: 0, APPROVED: 0, REJECTED: 0 };
  counts.forEach((v) => { if (v.status in statusCounts) statusCounts[v.status] = v._count._all; });
  return NextResponse.json({ requests: enrichedRequests, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)), statusCounts });
}

export async function POST(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "EMPLOYEE" && user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = leaveRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid leave request", issues: parsed.error.issues }, { status: 400 });
  const { leaveType: code, startDate, endDate, reason } = parsed.data;
  const start = parseIsoDate(startDate), end = parseIsoDate(endDate);
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  if (start < today) return NextResponse.json({ error: "Start date cannot be in the past" }, { status: 400 });

  // Leave policy: type must exist and be active; days exclude weekends and holidays.
  const year = start.getUTCFullYear();
  const [current, holidays] = await Promise.all([balanceFor(user.id, code, year), holidayDates(start, end)]);
  if (!current) return NextResponse.json({ error: "Select a valid leave type" }, { status: 400 });
  const { type, balance } = current;
  const { days } = countWorkingDays(startDate, endDate, holidays);
  const problem = checkEligibility(type, { startDate, days, available: balance.remaining, joiningDate: user.joiningDate });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const overlapping = await prisma.leaveRequest.findMany({ where: { userId: user.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: end }, endDate: { gte: start } }, select: { id: true, startDate: true, endDate: true } });
  if (overlapping.some((v) => hasDateOverlap(start, end, v.startDate, v.endDate))) return NextResponse.json({ error: "These dates overlap an existing pending or approved leave request" }, { status: 409 });

  const leave = await prisma.leaveRequest.create({
    data: { userId: user.id, leaveType: type.code, startDate: start, endDate: end, reason, days, isPaid: type.isPaid, leaveTypeName: type.name },
  });
  await prisma.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "LeaveRequest", entityId: leave.id } });
  return NextResponse.json({ request: leave }, { status: 201 });
}
