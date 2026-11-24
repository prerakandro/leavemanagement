import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { fieldErrors } from "@/lib/shared/validation";
import { createLeaveTypeSchema, leaveCodeFromName } from "@/lib/shared/leave-policy";
import { uniqueConflict } from "@/lib/server/employees";

/** Employees get active leave types; admins can pass ?all=1 to include inactive ones with usage counts. */
export async function GET(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const all = user.role === "ADMIN" && new URL(request.url).searchParams.get("all") === "1";
  const types = await prisma.leaveType.findMany({ where: all ? {} : { isActive: true }, orderBy: [{ isActive: "desc" }, { name: "asc" }] });
  if (!all) return NextResponse.json({ leaveTypes: types });
  const [usage, overrides] = await Promise.all([
    prisma.leaveRequest.groupBy({ by: ["leaveType"], _count: { _all: true } }),
    prisma.leaveBalance.groupBy({ by: ["leaveType"], _count: { _all: true } }),
  ]);
  return NextResponse.json({
    leaveTypes: types.map((t) => ({
      ...t,
      requestCount: usage.find((u) => u.leaveType === t.code)?._count._all ?? 0,
      customAllocations: overrides.find((o) => o.leaveType === t.code)?._count._all ?? 0,
    })),
  });
}

export async function POST(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = createLeaveTypeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const data = parsed.data;
  const code = data.code ?? leaveCodeFromName(data.name);
  if (!code) return NextResponse.json({ error: "Enter a code for this leave type", fieldErrors: { code: "Enter a code (letters, numbers, underscores)" } }, { status: 400 });

  const [sameName, sameCode] = await Promise.all([
    prisma.leaveType.findFirst({ where: { name: { equals: data.name, mode: "insensitive" } }, select: { id: true } }),
    prisma.leaveType.findUnique({ where: { code }, select: { id: true } }),
  ]);
  if (sameName) return NextResponse.json({ error: "A leave type with this name already exists", fieldErrors: { name: "A leave type with this name already exists" } }, { status: 409 });
  if (sameCode) return NextResponse.json({ error: "This code is already used by another leave type", fieldErrors: { code: "This code is already used by another leave type" } }, { status: 409 });

  try {
    const leaveType = await prisma.leaveType.create({
      data: {
        code, name: data.name, description: data.description ?? null, isPaid: data.isPaid,
        annualAllowance: data.annualAllowance ?? null, maxDaysPerRequest: data.maxDaysPerRequest ?? null,
        minNoticeDays: data.minNoticeDays, minServiceDays: data.minServiceDays, isActive: data.isActive ?? true,
      },
    });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "CREATE", entity: "LeaveType", entityId: leaveType.id, metadata: { code, name: leaveType.name } } });
    return NextResponse.json({ leaveType: { ...leaveType, requestCount: 0, customAllocations: 0 } }, { status: 201 });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return NextResponse.json({ error: "A leave type with this name or code already exists", fieldErrors: { name: "A leave type with this name or code already exists" } }, { status: 409 });
    throw error;
  }
}
