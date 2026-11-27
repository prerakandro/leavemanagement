import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { queueWhere, requestInclude, serializeRequest, visibleTo } from "@/lib/server/approvals";
import { isHrRole } from "@/lib/shared/approval";

const QUEUES = ["action", "manager", "hr", "approved", "rejected", "cancelled", "all"] as const;

/**
 * Approval queues for reviewers.
 * Managers see requests from their direct reports; HR and admins see every request.
 * ?queue=action|manager|hr|approved|rejected|cancelled|all &search= &department= &sort=newest|oldest &page= &pageSize=
 */
export async function GET(request: Request) {
  const actor = await requireUser(["MANAGER", "HR", "ADMIN"]);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const queue = (params.get("queue") || "action").toLowerCase();
  const search = params.get("search")?.trim().slice(0, 100) || "";
  const department = params.get("department")?.trim() || "all";
  const sort = params.get("sort") === "oldest" ? "asc" : "desc";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));
  const queueFilter = queueWhere(queue, actor);
  if (!queueFilter) return NextResponse.json({ error: "Invalid queue" }, { status: 400 });

  const scope = visibleTo(actor);
  const filters: Prisma.LeaveRequestWhereInput[] = [scope];
  if (search) filters.push({ OR: [
    { user: { name: { contains: search, mode: "insensitive" } } },
    { user: { email: { contains: search, mode: "insensitive" } } },
    { user: { employeeId: { contains: search, mode: "insensitive" } } },
    { leaveTypeName: { contains: search, mode: "insensitive" } },
  ] });
  if (department === "none") filters.push({ user: { departmentId: null } });
  else if (department !== "all") filters.push({ user: { departmentId: department } });

  const where: Prisma.LeaveRequestWhereInput = { AND: [...filters, queueFilter] };
  const countFor = (key: (typeof QUEUES)[number]) => prisma.leaveRequest.count({ where: { AND: [...filters, queueWhere(key, actor)!] } });
  const [requests, total, ...counts] = await Promise.all([
    prisma.leaveRequest.findMany({ where, include: requestInclude, orderBy: { createdAt: sort }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.leaveRequest.count({ where }),
    ...QUEUES.map(countFor),
  ]);
  const queueCounts = Object.fromEntries(QUEUES.map((key, index) => [key, counts[index]]));
  return NextResponse.json({
    requests: requests.map((row) => serializeRequest(row, actor)),
    total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)),
    counts: queueCounts,
    viewer: { id: actor.id, role: actor.role, isHr: isHrRole(actor.role) },
  });
}
