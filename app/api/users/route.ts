import "server-only";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { hashPassword } from "@/lib/server/password";
import { createEmployeeSchema, fieldErrors } from "@/lib/shared/validation";
import { sendMail } from "@/lib/mail";
import { actionButton, brandedLayout, detailRows, escapeHtml } from "@/lib/mail-templates";
import { createPasswordToken } from "@/lib/server/password-tokens";
import { departmentExists, employeeSelect, findDuplicate, generateEmployeeId, managerProblem, serializeEmployee, toDateColumn, uniqueConflict } from "@/lib/server/employees";

export async function GET(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const search = params.get("search")?.trim().slice(0, 100) || "";
  const role = params.get("role")?.toUpperCase() || "ALL";
  const status = params.get("status")?.toLowerCase() || "all";
  const department = params.get("department")?.trim() || "all";
  const designation = params.get("designation")?.trim() || "";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));
  if (!["ALL", "ADMIN", "MANAGER", "HR", "EMPLOYEE"].includes(role)) return NextResponse.json({ error: "Invalid role filter" }, { status: 400 });
  if (!["all", "active", "inactive"].includes(status)) return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });

  const where: Prisma.UserWhereInput = {};
  if (search) where.OR = [
    { name: { contains: search, mode: "insensitive" } },
    { email: { contains: search, mode: "insensitive" } },
    { employeeId: { contains: search, mode: "insensitive" } },
  ];
  if (role !== "ALL") where.role = role as Prisma.UserWhereInput["role"];
  if (status !== "all") where.isActive = status === "active";
  if (department === "none") where.departmentId = null;
  else if (department !== "all") where.departmentId = department;
  if (designation) where.designation = { equals: designation, mode: "insensitive" };

  const [users, total, designationRows, statusCounts] = await Promise.all([
    prisma.user.findMany({ where, select: employeeSelect, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.user.count({ where }),
    prisma.user.findMany({ where: { designation: { not: null } }, distinct: ["designation"], select: { designation: true }, orderBy: { designation: "asc" } }),
    prisma.user.groupBy({ by: ["isActive"], _count: { _all: true } }),
  ]);
  const active = statusCounts.find((row) => row.isActive)?._count._all ?? 0;
  const inactive = statusCounts.find((row) => !row.isActive)?._count._all ?? 0;
  return NextResponse.json({
    users: users.map(serializeEmployee),
    total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)),
    designations: designationRows.map((row) => row.designation).filter(Boolean),
    summary: { total: active + inactive, active, inactive },
  });
}

export async function POST(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = createEmployeeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const data = parsed.data;

  const duplicate = await findDuplicate({ email: data.email, employeeId: data.employeeId });
  if (duplicate) return NextResponse.json({ error: duplicate.error, fieldErrors: { [duplicate.field]: duplicate.error } }, { status: 409 });
  if (!(await departmentExists(data.departmentId))) return NextResponse.json({ error: "Selected department no longer exists", fieldErrors: { departmentId: "Selected department no longer exists" } }, { status: 400 });
  const badManager = await managerProblem(data.managerId);
  if (badManager) return NextResponse.json({ error: badManager, fieldErrors: { managerId: badManager } }, { status: 400 });

  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  const { token, tokenHash } = createPasswordToken();

  // An auto-generated ID can collide if two admins onboard at the same moment; retry a few times.
  let user;
  for (let attempt = 0; attempt < 3 && !user; attempt++) {
    const employeeId = data.employeeId ?? (await generateEmployeeId());
    try {
      user = await prisma.user.create({
        data: {
          name: data.name, email: data.email, passwordHash, role: data.role, isActive: true,
          employeeId, phone: data.phone ?? null, designation: data.designation ?? null,
          joiningDate: toDateColumn(data.joiningDate) ?? null, departmentId: data.departmentId ?? null, managerId: data.managerId ?? null,
          passwordTokens: { create: { tokenHash, type: "INVITE", expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } },
        },
        select: employeeSelect,
      });
    } catch (error) {
      const conflict = uniqueConflict(error);
      if (conflict?.field === "employeeId" && !data.employeeId) continue;
      if (conflict) return NextResponse.json({ error: conflict.error, fieldErrors: { [conflict.field]: conflict.error } }, { status: 409 });
      throw error;
    }
  }
  if (!user) return NextResponse.json({ error: "Could not allocate an employee ID, please try again" }, { status: 409 });

  await prisma.auditLog.create({ data: { userId: admin.id, action: "CREATE_INVITE", entity: "User", entityId: user.id } });
  let emailSent = false;
  try {
    const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
    const url = `${appUrl}/set-password?token=${encodeURIComponent(token)}`;
    const details: Array<[string, string]> = [["Invited by", admin.name], ["Role", user.role]];
    if (user.employeeId) details.push(["Employee ID", user.employeeId]);
    if (user.department) details.push(["Department", user.department.name]);
    if (user.designation) details.push(["Designation", user.designation]);
    const body = `<p>Welcome, ${escapeHtml(user.name)}. An account has been created for you.</p>${detailRows(details)}<p>Set your password to activate your account.</p>${actionButton("Set your password", url)}`;
    const template = brandedLayout("Welcome to Leave Management System", body, `Welcome, ${user.name}. Set your password: ${url}`);
    await sendMail({ to: user.email, subject: "Set your Leave Management System password", ...template }); emailSent = true;
  } catch { /* Main account creation must not fail because email delivery failed. */ }
  return NextResponse.json({ user: serializeEmployee(user), emailSent }, { status: 201 });
}
