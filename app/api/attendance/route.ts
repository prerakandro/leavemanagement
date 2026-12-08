import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { employeeDays, employeeListSelect, getRules, serializeEmployeeRef } from "@/lib/server/attendance";
import { canManageAttendance, eachDay, isIsoDate, isMonthKey, localDateTime, monthRange, summarizeDays } from "@/lib/shared/attendance";

const STATUSES = ["ALL", "PRESENT", "LATE", "HALF_DAY", "ON_LEAVE", "ABSENT", "HOLIDAY"];
const MAX_RANGE_DAYS = 366;

/**
 * Day-by-day attendance history for one employee.
 * Everyone can read their own; only HR and admins may pass ?userId= for someone else.
 * ?month=YYYY-MM or ?from=&to= (default: this month to date) &status= &page= &pageSize=
 */
export async function GET(request: Request) {
  const viewer = await requireUser(); if (!viewer) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const userId = params.get("userId")?.trim() || viewer.id;
  if (userId !== viewer.id && !canManageAttendance(viewer.role)) return NextResponse.json({ error: "You can only view your own attendance" }, { status: 403 });
  const employee = await prisma.user.findUnique({ where: { id: userId }, select: { ...employeeListSelect, role: true } });
  if (!employee) return NextResponse.json({ error: "Employee not found" }, { status: 404 });

  const rules = await getRules();
  const today = localDateTime(new Date(), rules.timezone).date;
  const month = params.get("month");
  let to = params.get("to") || today, from = params.get("from") || `${(isIsoDate(to) && to < today ? to : today).slice(0, 7)}-01`;
  if (month) {
    if (!isMonthKey(month)) return NextResponse.json({ error: "Invalid month" }, { status: 400 });
    ({ from, to } = monthRange(month));
  }
  if (!isIsoDate(from) || !isIsoDate(to)) return NextResponse.json({ error: "Enter valid dates" }, { status: 400 });
  if (from > to) return NextResponse.json({ error: "The start date cannot be after the end date" }, { status: 400 });
  if (to > today) to = today;
  const status = (params.get("status") || "ALL").toUpperCase();
  if (!STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(62, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));

  const days = from > to ? [] : eachDay(from, to).length > MAX_RANGE_DAYS ? null : await employeeDays(employee, from, to, rules, today);
  if (!days) return NextResponse.json({ error: "Choose a period of one year or less" }, { status: 400 });
  const summary = summarizeDays(days);
  // Weekends and days before tracking began carry no attendance information, so they are not listed.
  const listed = days
    .filter((day) => day.status !== "WEEKEND" && day.status !== "NOT_TRACKED")
    .filter((day) => status === "ALL" || day.status === status || (status === "ABSENT" && day.status === "NOT_MARKED"))
    .reverse();
  const total = listed.length;
  return NextResponse.json({
    employee: serializeEmployeeRef(employee), from, to, today, timezone: rules.timezone, summary,
    days: listed.slice((page - 1) * pageSize, page * pageSize),
    total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)),
  });
}
