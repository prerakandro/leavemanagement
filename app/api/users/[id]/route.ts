import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { normalizeEmail } from "@/lib/shared/validation";

const editSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().transform(normalizeEmail).optional(),
  role: z.enum(["EMPLOYEE", "ADMIN"]).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const parsed = editSchema.safeParse(await request.json()); if (!parsed.success) return NextResponse.json({ error: "Invalid employee data", issues: parsed.error.issues }, { status: 400 });
  const target = await prisma.user.findUnique({ where: { id } }); if (!target) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  if (target.id === admin.id && (parsed.data.isActive === false || (parsed.data.role && parsed.data.role !== admin.role))) return NextResponse.json({ error: "You cannot deactivate or demote your own account" }, { status: 400 });
  if (target.role === "ADMIN" && parsed.data.role && parsed.data.role !== "ADMIN") {
    const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } }); if (activeAdmins <= 1) return NextResponse.json({ error: "The last active admin cannot be demoted" }, { status: 409 });
  }
  if (target.role === "ADMIN" && parsed.data.isActive === false) {
    const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } }); if (activeAdmins <= 1) return NextResponse.json({ error: "The last active admin cannot be deactivated" }, { status: 409 });
  }
  try {
    const user = await prisma.user.update({ where: { id }, data: parsed.data, select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true } });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "User", entityId: id, metadata: parsed.data } });
    return NextResponse.json({ user });
  } catch (error: any) { if (error?.code === "P2002") return NextResponse.json({ error: "An employee with this email already exists" }, { status: 409 }); throw error; }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const target = await prisma.user.findUnique({ where: { id } }); if (!target) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  if (target.id === admin.id) return NextResponse.json({ error: "You cannot delete your own account" }, { status: 400 });
  if (target.role === "ADMIN" && target.isActive) { const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } }); if (activeAdmins <= 1) return NextResponse.json({ error: "The last active admin cannot be deleted" }, { status: 409 }); }
  const body = await request.json().catch(() => ({}));
  if (typeof body.confirmEmail !== "string" || normalizeEmail(body.confirmEmail) !== target.email) return NextResponse.json({ error: "Enter the employee email exactly to confirm deletion" }, { status: 400 });
  const requestCount = await prisma.leaveRequest.count({ where: { userId: id } });
  if (requestCount > 0) return NextResponse.json({ error: "This employee has leave history and cannot be deleted. Deactivate the account instead.", hasLeaveRequests: true }, { status: 409 });
  await prisma.user.delete({ where: { id } });
  await prisma.auditLog.create({ data: { userId: admin.id, action: "DELETE", entity: "User", entityId: id } });
  return NextResponse.json({ ok: true });
}
