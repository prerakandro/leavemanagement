import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { departmentSchema, fieldErrors } from "@/lib/shared/validation";
import { uniqueConflict } from "@/lib/server/employees";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const department = await prisma.department.findUnique({
    where: { id },
    select: {
      id: true, name: true, description: true, createdAt: true, updatedAt: true,
      employees: { orderBy: { name: "asc" }, take: 200, select: { id: true, name: true, email: true, employeeId: true, designation: true, isActive: true } },
      _count: { select: { employees: true } },
    },
  });
  if (!department) return NextResponse.json({ error: "Department not found" }, { status: 404 });
  const { _count, ...rest } = department;
  return NextResponse.json({ department: { ...rest, employeeCount: _count.employees } });
}

export async function PATCH(request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const parsed = departmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const target = await prisma.department.findUnique({ where: { id }, select: { id: true } });
  if (!target) return NextResponse.json({ error: "Department not found" }, { status: 404 });
  const duplicate = await prisma.department.findFirst({ where: { name: { equals: parsed.data.name, mode: "insensitive" }, NOT: { id } }, select: { id: true } });
  if (duplicate) return NextResponse.json({ error: "A department with this name already exists", fieldErrors: { name: "A department with this name already exists" } }, { status: 409 });
  try {
    const department = await prisma.department.update({ where: { id }, data: { name: parsed.data.name, description: parsed.data.description ?? null } });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "Department", entityId: id, metadata: { name: department.name } } });
    return NextResponse.json({ department });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return NextResponse.json({ error: conflict.error, fieldErrors: { [conflict.field]: conflict.error } }, { status: 409 });
    throw error;
  }
}

export async function DELETE(_request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const department = await prisma.department.findUnique({ where: { id }, select: { id: true, name: true, _count: { select: { employees: true } } } });
  if (!department) return NextResponse.json({ error: "Department not found" }, { status: 404 });
  // Never silently unassign employees: the admin must move them first. The DB foreign key (ON DELETE RESTRICT) enforces this too.
  if (department._count.employees > 0) return NextResponse.json({ error: `This department still has ${department._count.employees} employee(s). Reassign them before deleting it.`, employeeCount: department._count.employees }, { status: 409 });
  try {
    await prisma.department.delete({ where: { id } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "P2003" || error.code === "P2014")) return NextResponse.json({ error: "Employees were just assigned to this department. Reassign them before deleting it." }, { status: 409 });
    throw error;
  }
  await prisma.auditLog.create({ data: { userId: admin.id, action: "DELETE", entity: "Department", entityId: id, metadata: { name: department.name } } });
  return NextResponse.json({ ok: true });
}
