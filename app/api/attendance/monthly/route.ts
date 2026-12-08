import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { employeeFilter, employeeListSelect, employeesInPeriod, getRules, serializeEmployeeRef, summarizeEmployees } from "@/lib/server/attendance";
import { emptySummary, isMonthKey, localDateTime, monthRange } from "@/lib/shared/attendance";

/**
 * Monthly attendance summary per employee (HR and admins only).
 * ?month=YYYY-MM (default current) &search= &department= &page= &pageSize=
 */
export async function GET(request: Request) {
  const viewer = await requireUser(["HR", "ADMIN"]); if (!viewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const rules = await getRules();
  const today = localDateTime(new Date(), rules.timezone).date;
  const month = params.get("month") || today.slice(0, 7);
  if (!isMonthKey(month)) return NextResponse.json({ error: "Invalid month" }, { status: 400 });
  if (month > today.slice(0, 7)) return NextResponse.json({ error: "Attendance is not available for future months" }, { status: 400 });
  const search = params.get("search")?.trim().slice(0, 100) || "";
  const department = params.get("department")?.trim() || "all";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));

  const { from, to } = monthRange(month);
  const where = employeesInPeriod(employeeFilter(search, department), from, to, rules, today);
  const [users, total] = await Promise.all([
    prisma.user.findMany({ where, select: employeeListSelect, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize }),
    prisma.user.count({ where }),
  ]);
  // Only the employees on this page are loaded and summarised.
  const summaries = await summarizeEmployees(users, from, to, rules, today);
  return NextResponse.json({
    month, from, to: to > today ? today : to, today, timezone: rules.timezone, trackingStartDate: rules.trackingStartDate,
    rows: users.map((user) => ({ user: serializeEmployeeRef(user), summary: summaries.get(user.id)?.total ?? emptySummary() })),
    total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)),
  });
}
