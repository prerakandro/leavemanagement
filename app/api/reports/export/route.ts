import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { getRules } from "@/lib/server/attendance";
import { parseYear } from "@/lib/server/leave-policy";
import { dailyReport, departmentReport, employeeReport, leaveReport, monthlyReport, summaryReport, type ReportDoc } from "@/lib/server/reports";
import { renderPdf, renderXlsx } from "@/lib/server/report-render";
import { FILTER_STATUSES, canManageAttendance, eachDay, isIsoDate, isMonthKey, localDateTime, monthRange, type FilterStatus } from "@/lib/shared/attendance";

const REPORTS = ["daily", "monthly", "employee", "department", "leave", "summary"] as const;
const FORMATS = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" } as const;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * Downloads a report as Excel or PDF, built on the server from the same data and filters as the screens.
 * ?report=daily|monthly|employee|department|leave|summary &format=xlsx|pdf
 *   daily: date, search, department, status · monthly: month, search, department · employee: userId, month | from+to
 *   department / summary: month, department · leave: year, department
 * HR and admins can export every report. Other employees can only export their own attendance (report=employee).
 */
export async function GET(request: Request) {
  const viewer = await requireUser(); if (!viewer) return bad("Unauthorized", 401);
  const params = new URL(request.url).searchParams;
  const report = (params.get("report") || "") as (typeof REPORTS)[number];
  const format = (params.get("format") || "") as keyof typeof FORMATS;
  if (!REPORTS.includes(report)) return bad("Unknown report");
  if (!(format in FORMATS)) return bad("Choose Excel or PDF");
  const manages = canManageAttendance(viewer.role);
  const userId = params.get("userId")?.trim() || viewer.id;
  if (!manages && (report !== "employee" || userId !== viewer.id)) return bad("You do not have permission to export this report", 403);

  const rules = await getRules();
  const today = localDateTime(new Date(), rules.timezone).date;
  const ctx = { rules, today };
  const search = params.get("search")?.trim().slice(0, 100) || "";
  const department = params.get("department")?.trim() || "all";
  const month = params.get("month") || today.slice(0, 7);
  if (!isMonthKey(month)) return bad("Invalid month");
  if (month > today.slice(0, 7)) return bad("Reports are not available for future months");

  let doc: ReportDoc | null;
  if (report === "daily") {
    const date = params.get("date") || today;
    if (!isIsoDate(date)) return bad("Enter a valid date");
    if (date > today) return bad("Attendance is not available for future dates");
    const status = (params.get("status") || "ALL").toUpperCase();
    if (status !== "ALL" && !(FILTER_STATUSES as readonly string[]).includes(status)) return bad("Invalid status filter");
    doc = await dailyReport({ date, search, department, status: status as FilterStatus | "ALL", ...ctx });
  } else if (report === "monthly") doc = await monthlyReport({ month, search, department, ...ctx });
  else if (report === "employee") {
    let from = params.get("from") || "", to = params.get("to") || "";
    if (!from && !to) ({ from, to } = monthRange(month));
    if (!isIsoDate(from) || !isIsoDate(to)) return bad("Enter valid dates");
    if (to > today) to = today;
    if (from > to) return bad("The start date cannot be after the end date");
    if (eachDay(from, to).length > 366) return bad("Choose a period of one year or less");
    doc = await employeeReport({ userId, from, to, ...ctx });
  } else if (report === "department") doc = await departmentReport({ month, department, ...ctx });
  else if (report === "leave") doc = await leaveReport({ year: parseYear(params.get("year") || month.slice(0, 4)), department });
  else doc = await summaryReport({ month, department, ...ctx });
  if (!doc) return bad("Employee not found", 404);

  const generated = new Intl.DateTimeFormat("en-US", { timeZone: rules.timezone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
  doc.meta.push(["Generated", `${generated} by ${viewer.name}`]);
  const file = format === "xlsx" ? await renderXlsx(doc) : await renderPdf(doc);
  await prisma.auditLog.create({ data: { userId: viewer.id, action: "EXPORT", entity: "Report", entityId: report, metadata: { format, filters: Object.fromEntries(params) } } });
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": FORMATS[format],
      "Content-Disposition": `attachment; filename="${doc.filename}.${format}"`,
      "Content-Length": String(file.length),
      "Cache-Control": "no-store",
    },
  });
}
