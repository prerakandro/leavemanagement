import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { departmentSchema, fieldErrors } from "@/lib/shared/validation";
import { uniqueConflict } from "@/lib/server/employees";

export async function GET(request: Request) {
  const admin = await requireUser(["ADMIN", "HR"]); /* HR reads departments to filter approvals */ if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const search = new URL(request.url).searchParams.get("search")?.trim().slice(0, 100) || "";
  const where: Prisma.DepartmentWhereInput = search
    ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }] }
    : {};
  const [departments, activeCounts, unassigned] = await Promise.all([
    prisma.department.findMany({ where, orderBy: { name: "asc" }, select: { id: true, name: true, description: true, createdAt: true, updatedAt: true, _count: { select: { employees: true } } } }),
    prisma.user.groupBy({ by: ["departmentId"], where: { isActive: true, departmentId: { not: null } }, _count: { _all: true } }),
    prisma.user.count({ where: { departmentId: null } }),
  ]);
  const activeByDepartment = new Map(activeCounts.map((row) => [row.departmentId, row._count._all]));
  return NextResponse.json({
    departments: departments.map(({ _count, ...department }) => ({ ...department, employeeCount: _count.employees, activeEmployeeCount: activeByDepartment.get(department.id) ?? 0 })),
    unassignedEmployees: unassigned,
  });
}

export async function POST(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = departmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const existing = await prisma.department.findFirst({ where: { name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } });
  if (existing) return NextResponse.json({ error: "A department with this name already exists", fieldErrors: { name: "A department with this name already exists" } }, { status: 409 });
  try {
    const department = await prisma.department.create({ data: { name: parsed.data.name, description: parsed.data.description ?? null } });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "CREATE", entity: "Department", entityId: department.id, metadata: { name: department.name } } });
    return NextResponse.json({ department: { ...department, employeeCount: 0, activeEmployeeCount: 0 } }, { status: 201 });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return NextResponse.json({ error: conflict.error, fieldErrors: { [conflict.field]: conflict.error } }, { status: 409 });
    throw error;
  }
}
