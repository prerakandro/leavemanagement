import "server-only";
import { NextResponse } from "next/server";
import { Prisma, type LeaveStatus } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { leaveRequestSchema, hasDateOverlap } from "@/lib/shared/validation";
import { checkEligibility, countWorkingDays, parseIsoDate } from "@/lib/shared/leave-policy";
import { balanceFor, holidayDates } from "@/lib/server/leave-policy";
import { requestInclude, serializeRequest } from "@/lib/server/approvals";
import { BALANCE_STATUSES, IN_PROGRESS_STATUSES } from "@/lib/shared/approval";

/** The signed-in user's own leave requests (every role). Reviewers use /api/approvals for other people's requests. */
export async function GET(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const status = (params.get("status") || "ALL").toUpperCase();
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));
  const sort = params.get("sort") === "oldest" ? "asc" : "desc";
  if (!["ALL", "PENDING", "MANAGER_APPROVED", "APPROVED", "REJECTED", "CANCELLED"].includes(status)) return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });

  const own: Prisma.LeaveRequestWhereInput = { userId: user.id };
  // "Pending" covers every request still in the approval workflow (awaiting manager or HR).
  const where: Prisma.LeaveRequestWhereInput = status === "ALL" ? own : status === "PENDING" ? { ...own, status: { in: [...IN_PROGRESS_STATUSES] } } : { ...own, status: status as LeaveStatus };
  const [requests, total, counts] = await Promise.all([
    prisma.leaveRequest.findMany({ where, include: requestInclude, orderBy: { createdAt: sort }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.leaveRequest.count({ where }),
    prisma.leaveRequest.groupBy({ by: ["status"], where: own, _count: { _all: true } }),
  ]);
  const statusCounts: Record<string, number> = { ALL: 0, PENDING: 0, MANAGER_APPROVED: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0 };
  for (const row of counts) { statusCounts.ALL += row._count._all; statusCounts[row.status] = row._count._all; }
  statusCounts.IN_PROGRESS = statusCounts.PENDING + statusCounts.MANAGER_APPROVED;
  return NextResponse.json({ requests: requests.map((row) => serializeRequest(row, user)), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)), statusCounts });
}

export async function POST(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

  const overlapping = await prisma.leaveRequest.findMany({ where: { userId: user.id, status: { in: [...BALANCE_STATUSES] }, startDate: { lte: end }, endDate: { gte: start } }, select: { id: true, startDate: true, endDate: true } });
  if (overlapping.some((v) => hasDateOverlap(start, end, v.startDate, v.endDate))) return NextResponse.json({ error: "These dates overlap an existing pending or approved leave request" }, { status: 409 });

  // Every request starts as PENDING; its history starts with the submission.
  const leave = await prisma.$transaction(async (tx) => {
    const created = await tx.leaveRequest.create({
      data: { userId: user.id, leaveType: type.code, startDate: start, endDate: end, reason, days, isPaid: type.isPaid, leaveTypeName: type.name },
    });
    await tx.leaveRequestEvent.create({ data: { requestId: created.id, actorId: user.id, actorName: user.name, action: "SUBMITTED", toStatus: "PENDING", createdAt: created.createdAt } });
    await tx.auditLog.create({ data: { userId: user.id, action: "CREATE", entity: "LeaveRequest", entityId: created.id } });
    return created;
  });
  return NextResponse.json({ request: leave }, { status: 201 });
}
