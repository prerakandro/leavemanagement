import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { fieldErrors } from "@/lib/shared/validation";
import { leaveTypeConflicts, updateLeaveTypeSchema } from "@/lib/shared/leave-policy";
import { uniqueConflict } from "@/lib/server/employees";

type Context = { params: Promise<{ id: string }> };

/**
 * Edits apply to future requests only: submitted requests keep their own snapshot
 * (name, paid flag and day count), so history is never rewritten.
 */
export async function PATCH(request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const existing = await prisma.leaveType.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Leave type not found" }, { status: 404 });
  const parsed = updateLeaveTypeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const data = parsed.data;

  const merged = {
    annualAllowance: data.annualAllowance === undefined ? existing.annualAllowance : data.annualAllowance,
    maxDaysPerRequest: data.maxDaysPerRequest === undefined ? existing.maxDaysPerRequest : data.maxDaysPerRequest,
  };
  const conflicts = leaveTypeConflicts(merged);
  if (Object.keys(conflicts).length) return NextResponse.json({ error: Object.values(conflicts)[0], fieldErrors: conflicts }, { status: 400 });

  if (data.name && data.name.toLowerCase() !== existing.name.toLowerCase()) {
    const sameName = await prisma.leaveType.findFirst({ where: { name: { equals: data.name, mode: "insensitive" }, NOT: { id } }, select: { id: true } });
    if (sameName) return NextResponse.json({ error: "A leave type with this name already exists", fieldErrors: { name: "A leave type with this name already exists" } }, { status: 409 });
  }

  try {
    const leaveType = await prisma.leaveType.update({
      where: { id },
      data: {
        name: data.name, description: data.description, isPaid: data.isPaid,
        annualAllowance: data.annualAllowance, maxDaysPerRequest: data.maxDaysPerRequest,
        minNoticeDays: data.minNoticeDays, minServiceDays: data.minServiceDays, isActive: data.isActive,
      },
    });
    const changes = Object.fromEntries(Object.entries(data).filter(([key, value]) => value !== undefined && (existing as Record<string, unknown>)[key] !== value));
    await prisma.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "LeaveType", entityId: id, metadata: { code: existing.code, changes: JSON.parse(JSON.stringify(changes)) } } });
    return NextResponse.json({ leaveType });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return NextResponse.json({ error: "A leave type with this name already exists", fieldErrors: { name: "A leave type with this name already exists" } }, { status: 409 });
    throw error;
  }
}

/** Only unused leave types can be deleted; types referenced by leave requests must be deactivated instead. */
export async function DELETE(_request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const existing = await prisma.leaveType.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Leave type not found" }, { status: 404 });
  const used = await prisma.leaveRequest.count({ where: { leaveType: existing.code } });
  if (used > 0) return NextResponse.json({ error: `${existing.name} is used by ${used} leave request(s) and cannot be deleted. Deactivate it instead to keep history intact.`, requestCount: used }, { status: 409 });
  await prisma.$transaction([
    prisma.leaveBalance.deleteMany({ where: { leaveType: existing.code } }),
    prisma.leaveType.delete({ where: { id } }),
    prisma.auditLog.create({ data: { userId: admin.id, action: "DELETE", entity: "LeaveType", entityId: id, metadata: { code: existing.code, name: existing.name } } }),
  ]);
  return NextResponse.json({ ok: true });
}
