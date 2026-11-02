import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const [request, reviewLog] = await Promise.all([
    prisma.leaveRequest.findUnique({ where: { id }, include: { user: { select: { id: true, name: true, email: true } }, reviewer: { select: { id: true, name: true } } } }),
    prisma.auditLog.findFirst({ where: { entity: "LeaveRequest", entityId: id, action: { in: ["APPROVE", "REJECT"] } }, orderBy: { createdAt: "desc" } }),
  ]);
  if (!request) return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
  const metadata = reviewLog?.metadata as { remark?: string } | null;
  return NextResponse.json({ request: { ...request, reviewRemark: metadata?.remark || null } });
}
