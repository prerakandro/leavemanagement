import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { fieldErrors, normalizeEmail, updateEmployeeSchema } from "@/lib/shared/validation";
import { departmentExists, employeeSelect, findDuplicate, managerProblem, serializeEmployee, toDateColumn, uniqueConflict } from "@/lib/server/employees";
import { MANAGER_CANDIDATE_ROLES } from "@/lib/shared/approval";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const user = await prisma.user.findUnique({ where: { id }, select: employeeSelect });
  if (!user) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  const leaveCounts = await prisma.leaveRequest.groupBy({ by: ["status"], where: { userId: id }, _count: { _all: true } });
  const leaves = Object.fromEntries(leaveCounts.map((row) => [row.status, row._count._all]));
  return NextResponse.json({ user: serializeEmployee(user), leaves });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const parsed = updateEmployeeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const input = parsed.data;
  const target = await prisma.user.findUnique({ where: { id } }); if (!target) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  if (target.id === admin.id && (input.isActive === false || (input.role && input.role !== admin.role))) return NextResponse.json({ error: "You cannot deactivate or demote your own account" }, { status: 400 });
  if (target.role === "ADMIN" && input.role && input.role !== "ADMIN") {
    const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } }); if (activeAdmins <= 1) return NextResponse.json({ error: "The last active admin cannot be demoted" }, { status: 409 });
  }
  if (target.role === "ADMIN" && input.isActive === false) {
    const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } }); if (activeAdmins <= 1) return NextResponse.json({ error: "The last active admin cannot be deactivated" }, { status: 409 });
  }
  // Someone who still has direct reports must keep a reviewer role, otherwise their team's requests would be stuck.
  if (input.role && !MANAGER_CANDIDATE_ROLES.includes(input.role) && MANAGER_CANDIDATE_ROLES.includes(target.role)) {
    const reports = await prisma.user.count({ where: { managerId: id } });
    if (reports > 0) return NextResponse.json({ error: `${target.name} is the reporting manager of ${reports} employee(s). Assign them a new manager before changing this role.`, fieldErrors: { role: "Reassign their direct reports first" } }, { status: 409 });
  }
  if (input.managerId !== undefined) {
    const badManager = await managerProblem(input.managerId, id);
    if (badManager) return NextResponse.json({ error: badManager, fieldErrors: { managerId: badManager } }, { status: 400 });
  }
  const duplicate = await findDuplicate({ email: input.email, employeeId: input.employeeId, excludeId: id });
  if (duplicate) return NextResponse.json({ error: duplicate.error, fieldErrors: { [duplicate.field]: duplicate.error } }, { status: 409 });
  if (!(await departmentExists(input.departmentId))) return NextResponse.json({ error: "Selected department no longer exists", fieldErrors: { departmentId: "Selected department no longer exists" } }, { status: 400 });

  const data: Prisma.UserUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.email !== undefined) data.email = input.email;
  if (input.role !== undefined) data.role = input.role;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.employeeId !== undefined) data.employeeId = input.employeeId;
  if (input.phone !== undefined) data.phone = input.phone;
  if (input.designation !== undefined) data.designation = input.designation;
  if (input.departmentId !== undefined) data.departmentId = input.departmentId;
  if (input.managerId !== undefined) data.managerId = input.managerId;
  if (input.joiningDate !== undefined) data.joiningDate = toDateColumn(input.joiningDate);
  try {
    const user = await prisma.user.update({ where: { id }, data, select: employeeSelect });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "User", entityId: id, metadata: input as Prisma.InputJsonObject } });
    return NextResponse.json({ user: serializeEmployee(user) });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return NextResponse.json({ error: conflict.error, fieldErrors: { [conflict.field]: conflict.error } }, { status: 409 });
    throw error;
  }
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
