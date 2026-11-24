import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { fieldErrors } from "@/lib/shared/validation";
import { allocationError, balanceUpdateSchema } from "@/lib/shared/leave-policy";
import { balanceFor, computeBalances, parseYear } from "@/lib/server/leave-policy";

/** Employees with their balance for every active leave type. Filters: search, department, status, page. */
export async function GET(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const year = parseYear(params.get("year"));
  const search = params.get("search")?.trim().slice(0, 100) || "";
  const department = params.get("department")?.trim() || "all";
  const status = params.get("status") === "all" ? "all" : params.get("status") === "inactive" ? "inactive" : "active";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));

  const where: Prisma.UserWhereInput = {};
  if (search) where.OR = [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { employeeId: { contains: search, mode: "insensitive" } }];
  if (status !== "all") where.isActive = status === "active";
  if (department === "none") where.departmentId = null; else if (department !== "all") where.departmentId = department;

  const [users, total, leaveTypes] = await Promise.all([
    prisma.user.findMany({ where, orderBy: { name: "asc" }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, name: true, email: true, employeeId: true, designation: true, isActive: true, joiningDate: true, department: { select: { id: true, name: true } } } }),
    prisma.user.count({ where }),
    prisma.leaveType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { code: true, name: true, isPaid: true, annualAllowance: true } }),
  ]);
  const balances = await computeBalances(users.map((u) => u.id), year);
  return NextResponse.json({
    year, leaveTypes, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)),
    employees: users.map((u) => ({ ...u, joiningDate: u.joiningDate ? u.joiningDate.toISOString().slice(0, 10) : null, balances: balances.get(u.id) ?? [] })),
  });
}

/** Sets (or with allocated:null, clears) an employee-specific allocation for one leave type and year. */
export async function PUT(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = balanceUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid allocation", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const { userId, leaveType, year, allocated } = parsed.data;

  const employee = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  const current = await balanceFor(userId, leaveType, year);
  if (!current) return NextResponse.json({ error: "Leave type not found" }, { status: 404 });

  const effective = allocated ?? current.type.annualAllowance;
  const problem = allocationError(effective, current.balance.used);
  if (problem) return NextResponse.json({ error: problem, fieldErrors: { allocated: problem } }, { status: 400 });

  const key = { userId_leaveType_year: { userId, leaveType, year } };
  if (allocated == null) await prisma.leaveBalance.deleteMany({ where: { userId, leaveType, year } });
  else await prisma.leaveBalance.upsert({ where: key, create: { userId, leaveType, year, total: allocated }, update: { total: allocated } });
  await prisma.auditLog.create({ data: { userId: admin.id, action: allocated == null ? "RESET_ALLOCATION" : "SET_ALLOCATION", entity: "LeaveBalance", entityId: `${userId}:${leaveType}:${year}`, metadata: { employee: employee.name, leaveType, year, previous: current.balance.allocated, allocated } } });

  const updated = await balanceFor(userId, leaveType, year);
  return NextResponse.json({ balance: updated?.balance });
}
