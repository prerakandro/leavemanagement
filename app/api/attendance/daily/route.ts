import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { dailyRows, dailySummary, dayInfo, employeeFilter, getRules } from "@/lib/server/attendance";
import { FILTER_STATUSES, isIsoDate, localDateTime, type FilterStatus } from "@/lib/shared/attendance";

/**
 * Everyone's attendance for one day (HR and admins only).
 * ?date=YYYY-MM-DD (default today) &search= &department= &status= &page= &pageSize=
 */
export async function GET(request: Request) {
  const viewer = await requireUser(["HR", "ADMIN"]); if (!viewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const rules = await getRules();
  const today = localDateTime(new Date(), rules.timezone).date;
  const date = params.get("date") || today;
  if (!isIsoDate(date)) return NextResponse.json({ error: "Enter a valid date" }, { status: 400 });
  if (date > today) return NextResponse.json({ error: "Attendance is not available for future dates" }, { status: 400 });
  const status = (params.get("status") || "ALL").toUpperCase();
  if (status !== "ALL" && !(FILTER_STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });
  const search = params.get("search")?.trim().slice(0, 100) || "";
  const department = params.get("department")?.trim() || "all";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));

  const filters = employeeFilter(search, department);
  const { dayType, holidayName } = await dayInfo(date, rules, today);
  const [summary, list] = await Promise.all([
    dailySummary(date, dayType, filters, rules, today),
    dailyRows({ date, dayType, filters, status: status as FilterStatus | "ALL", rules, today, page: { skip: (page - 1) * pageSize, take: pageSize } }),
  ]);
  return NextResponse.json({
    date, today, dayType, holidayName, timezone: rules.timezone, summary, rows: list.rows,
    total: list.total, page, pageSize, pageCount: Math.max(1, Math.ceil(list.total / pageSize)),
  });
}
