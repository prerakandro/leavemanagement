import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { balanceFor } from "@/lib/server/leave-policy";
import { requestInclude, routing, serializeRequest } from "@/lib/server/approvals";
import { canView } from "@/lib/shared/approval";

/** Request detail with approval progress and full history. Visible to the requester, their manager, HR and admins. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const leave = await prisma.leaveRequest.findUnique({ where: { id }, include: requestInclude });
  if (!leave) return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
  if (!canView(user, routing(leave))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const [events, current] = await Promise.all([
    prisma.leaveRequestEvent.findMany({ where: { requestId: id }, orderBy: { createdAt: "asc" }, select: { id: true, action: true, stage: true, fromStatus: true, toStatus: true, comment: true, actorName: true, createdAt: true } }),
    // Reviewers see the balance this request would be checked against.
    user.id !== leave.userId ? balanceFor(leave.userId, leave.leaveType, leave.startDate.getUTCFullYear()) : Promise.resolve(null),
  ]);
  return NextResponse.json({ request: { ...serializeRequest(leave, user), events, balance: current?.balance ?? null } });
}
