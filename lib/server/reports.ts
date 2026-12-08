import "server-only";
import { prisma } from "./prisma";
import { computeBalances, yearRange } from "./leave-policy";
import {
  dailyRows, dailySummary, dayInfo, employeeDays, employeeFilter, employeeListSelect, employeesInPeriod, summarizeEmployees,
} from "./attendance";
import { chargedDays, isoDate } from "@/lib/shared/leave-policy";
import {
  ATTENDANCE_LABELS, emptySummary, formatClock, formatDay, mergeSummaries, monthLabel, monthRange, summarizeDays,
  type AttendanceRules, type AttendanceSummary, type FilterStatus,
} from "@/lib/shared/attendance";

/** Safety limit for exports and analytics so one request can never load an unbounded number of employees. */
const MAX_EMPLOYEES = 5000;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const shiftMonth = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number);
  return isoDate(new Date(Date.UTC(year, index - 1 + by, 1))).slice(0, 7);
};

async function departmentName(department: string) {
  if (!department || department === "all") return "All departments";
  if (department === "none") return "No department";
  return (await prisma.department.findUnique({ where: { id: department }, select: { name: true } }))?.name ?? "Unknown department";
}

/* ---------- Attendance analytics ---------- */

export type DepartmentAttendance = { id: string | null; name: string; employees: number } & AttendanceSummary;

/** Attendance for `month`, split by department, plus the trend for the five months before it. */
export async function attendanceAnalytics(month: string, department: string, rules: AttendanceRules, today: string) {
  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(month, index - 5));
  const from = `${months[0]}-01`, to = monthRange(month).to;
  const users = await prisma.user.findMany({
    where: employeesInPeriod(employeeFilter("", department), from, to, rules, today),
    select: { id: true, isActive: true, joiningDate: true, createdAt: true, department: { select: { id: true, name: true } } },
    take: MAX_EMPLOYEES,
  });
  const summaries = await summarizeEmployees(users, from, to, rules, today, department === "all" && users.length < MAX_EMPLOYEES);
  const forMonth = (userId: string, key: string) => summaries.get(userId)?.byMonth.get(key) ?? emptySummary();

  const groups = new Map<string, { id: string | null; name: string; items: AttendanceSummary[] }>();
  for (const user of users) {
    const summary = forMonth(user.id, month);
    if (summary.workingDays === 0) continue;
    const key = user.department?.id ?? "none";
    if (!groups.has(key)) groups.set(key, { id: user.department?.id ?? null, name: user.department?.name ?? "No department", items: [] });
    groups.get(key)!.items.push(summary);
  }
  const byDepartment: DepartmentAttendance[] = [...groups.values()]
    .map((group) => ({ id: group.id, name: group.name, employees: group.items.length, ...mergeSummaries(group.items) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const trend = months.map((key) => {
    const total = mergeSummaries(users.map((user) => forMonth(user.id, key)));
    return { key, month: `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(2, 4)}`, attendanceRate: total.attendanceRate, present: total.present, late: total.late, halfDay: total.halfDay, onLeave: total.onLeave, absent: total.absent };
  });
  return { month, totals: mergeSummaries(users.map((user) => forMonth(user.id, month))), byDepartment, trend };
}

/* ---------- Leave statistics ---------- */

type LeaveCounter = { requests: number; approved: number; pending: number; rejected: number; cancelled: number; approvedDays: number };
const counter = (): LeaveCounter => ({ requests: 0, approved: 0, pending: 0, rejected: 0, cancelled: 0, approvedDays: 0 });

/** Only APPROVED requests add to leave usage; pending, rejected and cancelled requests are counted separately. */
function tally(target: LeaveCounter, request: { status: string; days: number | null; startDate: Date; endDate: Date }) {
  target.requests++;
  if (request.status === "APPROVED") { target.approved++; target.approvedDays += chargedDays(request); }
  else if (request.status === "PENDING" || request.status === "MANAGER_APPROVED") target.pending++;
  else if (request.status === "REJECTED") target.rejected++;
  else if (request.status === "CANCELLED") target.cancelled++;
}

/**
 * Leave statistics for requests starting in `year` (the same rule the leave balances use),
 * optionally limited to one department.
 */
export async function leaveAnalytics(year: number, department: string) {
  const inDepartment = department === "none" ? { departmentId: null } : department !== "all" && department ? { departmentId: department } : {};
  const [requests, types, employees] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { startDate: yearRange(year), user: inDepartment },
      select: { status: true, leaveType: true, leaveTypeName: true, days: true, startDate: true, endDate: true, userId: true, user: { select: { name: true, employeeId: true, department: { select: { name: true } } } } },
    }),
    prisma.leaveType.findMany({ select: { code: true, name: true } }),
    prisma.user.findMany({ where: { isActive: true, role: { not: "ADMIN" }, ...inDepartment }, select: { id: true }, take: MAX_EMPLOYEES }),
  ]);
  const typeNames = new Map(types.map((type) => [type.code, type.name]));
  const totals = counter();
  const byType = new Map<string, LeaveCounter & { code: string; name: string }>();
  const byDepartment = new Map<string, LeaveCounter & { name: string }>();
  const byEmployee = new Map<string, LeaveCounter & { name: string; employeeId: string | null; department: string }>();
  const monthly = MONTH_NAMES.map((month) => ({ month, ...counter() }));
  for (const request of requests) {
    tally(totals, request);
    if (!byType.has(request.leaveType)) byType.set(request.leaveType, { code: request.leaveType, name: typeNames.get(request.leaveType) ?? request.leaveTypeName ?? request.leaveType, ...counter() });
    tally(byType.get(request.leaveType)!, request);
    const departmentLabel = request.user.department?.name ?? "No department";
    if (!byDepartment.has(departmentLabel)) byDepartment.set(departmentLabel, { name: departmentLabel, ...counter() });
    tally(byDepartment.get(departmentLabel)!, request);
    if (!byEmployee.has(request.userId)) byEmployee.set(request.userId, { name: request.user.name, employeeId: request.user.employeeId, department: departmentLabel, ...counter() });
    tally(byEmployee.get(request.userId)!, request);
    tally(monthly[request.startDate.getUTCMonth()], request);
  }

  // Balance summary: the same per-employee balances shown elsewhere, added up per leave type.
  const balances = await computeBalances(employees.map((employee) => employee.id), year);
  const balanceByType = new Map<string, { leaveType: string; name: string; employees: number; unlimited: boolean; allocated: number; used: number; pending: number; remaining: number }>();
  for (const rows of balances.values()) for (const row of rows) {
    if (!balanceByType.has(row.leaveType)) balanceByType.set(row.leaveType, { leaveType: row.leaveType, name: row.name, employees: 0, unlimited: false, allocated: 0, used: 0, pending: 0, remaining: 0 });
    const total = balanceByType.get(row.leaveType)!;
    total.employees++; total.used += row.used; total.pending += row.pending;
    if (row.allocated == null) total.unlimited = true; else { total.allocated += row.allocated; total.remaining += row.remaining ?? 0; }
  }
  return {
    year, totals,
    byType: [...byType.values()].sort((a, b) => b.approvedDays - a.approvedDays || a.name.localeCompare(b.name)),
    byDepartment: [...byDepartment.values()].sort((a, b) => b.approvedDays - a.approvedDays || a.name.localeCompare(b.name)),
    byEmployee: [...byEmployee.values()].sort((a, b) => b.approvedDays - a.approvedDays || b.requests - a.requests || a.name.localeCompare(b.name)),
    monthly,
    balances: [...balanceByType.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Everything the HR dashboard shows: today's headcount, monthly attendance and leave statistics. */
export async function hrOverview(month: string, department: string, rules: AttendanceRules, today: string) {
  const filters = employeeFilter("", department);
  const { dayType, holidayName } = await dayInfo(today, rules, today);
  const [totalEmployees, todaySummary, attendance, leave] = await Promise.all([
    prisma.user.count({ where: { AND: [...filters, { isActive: true }] } }),
    dailySummary(today, dayType, filters, rules, today),
    attendanceAnalytics(month, department, rules, today),
    leaveAnalytics(Number(month.slice(0, 4)), department),
  ]);
  return { month, today: { date: today, dayType, holidayName, ...todaySummary }, totalEmployees, attendance, leave, timezone: rules.timezone, trackingStartDate: rules.trackingStartDate };
}

/* ---------- Report documents (rendered to Excel or PDF) ---------- */

export type Cell = string | number | null;
/** kind: "duration" cells hold minutes; "percent" cells hold a 0–100 number. */
export type Column = { header: string; width: number; kind?: "text" | "number" | "duration" | "percent" };
export type Section = { title: string; columns: Column[]; rows: Cell[][] };
export type ReportDoc = { title: string; period: string; filename: string; meta: Array<[string, string]>; summary: Array<[string, string | number]>; sections: Section[] };

const text = (header: string, width: number): Column => ({ header, width });
const num = (header: string, width = 10): Column => ({ header, width, kind: "number" });
const hours = (header = "Working hours"): Column => ({ header, width: 14, kind: "duration" });
const percent = (header = "Attendance %"): Column => ({ header, width: 13, kind: "percent" });
const rate = (value: number | null) => (value == null ? "—" : `${value}%`);

const summaryColumns = [num("Working days", 13), num("Present"), num("Late"), num("Half days"), num("Leave days"), num("Absent"), hours(), percent()];
const summaryCells = (s: AttendanceSummary): Cell[] => [s.workingDays, s.present, s.late, s.halfDay, s.onLeave, s.absent, s.workedMinutes, s.attendanceRate];
const summaryPairs = (s: AttendanceSummary, team = false): Array<[string, string | number]> => [
  [team ? "Working days (all employees)" : "Working days", s.workingDays], ["Present", s.present], ["Late", s.late], ["Half days", s.halfDay],
  ["Approved leave days", s.onLeave], ["Absent", s.absent], ["Attendance", rate(s.attendanceRate)],
];
const baseMeta = (rules: AttendanceRules): Array<[string, string]> => [["Times shown in", rules.timezone]];

type Ctx = { rules: AttendanceRules; today: string };

export async function dailyReport(options: { date: string; search: string; department: string; status: FilterStatus | "ALL" } & Ctx): Promise<ReportDoc> {
  const { date, search, department, status, rules, today } = options;
  const filters = employeeFilter(search, department);
  const { dayType, holidayName } = await dayInfo(date, rules, today);
  const [summary, list, dept] = await Promise.all([
    dailySummary(date, dayType, filters, rules, today),
    dailyRows({ date, dayType, filters, status, rules, today, page: { skip: 0, take: MAX_EMPLOYEES } }),
    departmentName(department),
  ]);
  const meta: Array<[string, string]> = [["Department", dept], ["Status", status === "ALL" ? "All statuses" : ATTENDANCE_LABELS[status]], ...baseMeta(rules)];
  if (search) meta.unshift(["Search", search]);
  if (dayType !== "WORKING") meta.push(["Day", dayType === "HOLIDAY" ? `Holiday — ${holidayName}` : dayType === "WEEKEND" ? "Weekend" : "Before attendance tracking began"]);
  return {
    title: "Daily Attendance Report", period: formatDay(date), filename: `attendance-daily-${date}`, meta,
    summary: [["Employees", summary.total], ["Checked in", summary.checkedIn], ["Present", summary.present], ["Late", summary.late], ["Half day", summary.halfDay], ["On leave", summary.onLeave], [date === today ? "Not checked in" : "Absent", date === today ? summary.notMarked : summary.absent]],
    sections: [{
      title: "Attendance",
      columns: [text("Employee", 26), text("Employee ID", 13), text("Department", 20), text("Date", 12), text("Check-in", 11), text("Check-out", 11), hours(), text("Status", 14), text("Notes", 28)],
      rows: list.rows.map((row) => [row.user.name, row.user.employeeId ?? "—", row.user.department?.name ?? "—", date, formatClock(row.checkIn, rules.timezone), formatClock(row.checkOut, rules.timezone), row.workedMinutes, ATTENDANCE_LABELS[row.status], row.note ?? ""]),
    }],
  };
}

async function monthlyRows(month: string, search: string, department: string, { rules, today }: Ctx) {
  const { from, to } = monthRange(month);
  const users = await prisma.user.findMany({ where: employeesInPeriod(employeeFilter(search, department), from, to, rules, today), select: employeeListSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take: MAX_EMPLOYEES });
  const summaries = await summarizeEmployees(users, from, to, rules, today);
  return users.map((user) => ({ user, summary: summaries.get(user.id)?.total ?? emptySummary() }));
}

export async function monthlyReport(options: { month: string; search: string; department: string } & Ctx): Promise<ReportDoc> {
  const { month, search, department } = options;
  const [rows, dept] = await Promise.all([monthlyRows(month, search, department, options), departmentName(department)]);
  const meta: Array<[string, string]> = [["Department", dept], ["Employees", String(rows.length)]];
  if (search) meta.unshift(["Search", search]);
  return {
    title: "Monthly Attendance Report", period: monthLabel(month), filename: `attendance-monthly-${month}`, meta,
    summary: summaryPairs(mergeSummaries(rows.map((row) => row.summary)), true),
    sections: [{
      title: "Monthly attendance",
      columns: [text("Employee", 26), text("Employee ID", 13), text("Department", 20), ...summaryColumns],
      rows: rows.map(({ user, summary }) => [user.name, user.employeeId ?? "—", user.department?.name ?? "—", ...summaryCells(summary)]),
    }],
  };
}

export async function employeeReport(options: { userId: string; from: string; to: string } & Ctx): Promise<ReportDoc | null> {
  const { userId, from, to, rules, today } = options;
  const employee = await prisma.user.findUnique({ where: { id: userId }, select: employeeListSelect });
  if (!employee) return null;
  const days = await employeeDays(employee, from, to, rules, today);
  const listed = days.filter((day) => day.status !== "WEEKEND" && day.status !== "NOT_TRACKED");
  const summary = summarizeDays(days);
  return {
    title: "Employee Attendance Report", period: `${formatDay(from)} – ${formatDay(to)}`, filename: `attendance-${(employee.employeeId || employee.name).replace(/[^A-Za-z0-9_-]+/g, "-")}-${from}-to-${to}`,
    meta: [["Employee", employee.name], ["Employee ID", employee.employeeId ?? "—"], ["Department", employee.department?.name ?? "—"], ["Designation", employee.designation ?? "—"], ...baseMeta(rules)],
    summary: [...summaryPairs(summary).slice(0, 6), ["Working hours", `${Math.floor(summary.workedMinutes / 60)}h ${String(summary.workedMinutes % 60).padStart(2, "0")}m`], ["Attendance", rate(summary.attendanceRate)]],
    sections: [{
      title: "Attendance history",
      columns: [text("Date", 20), text("Check-in", 12), text("Check-out", 12), hours(), text("Status", 16), text("Notes", 40)],
      rows: listed.map((day) => [formatDay(day.date), formatClock(day.checkIn, rules.timezone), formatClock(day.checkOut, rules.timezone), day.workedMinutes, ATTENDANCE_LABELS[day.status], day.note ?? ""]),
    }],
  };
}

const departmentColumns = [text("Department", 26), num("Employees", 11), ...summaryColumns];
const departmentCells = (d: DepartmentAttendance): Cell[] => [d.name, d.employees, ...summaryCells(d)];

export async function departmentReport(options: { month: string; department: string } & Ctx): Promise<ReportDoc> {
  const { month, department, rules, today } = options;
  const [analytics, rows, dept] = await Promise.all([attendanceAnalytics(month, department, rules, today), monthlyRows(month, "", department, options), departmentName(department)]);
  const sections: Section[] = [{ title: "Department summary", columns: departmentColumns, rows: analytics.byDepartment.map(departmentCells) }];
  for (const group of analytics.byDepartment) {
    const members = rows.filter((row) => (row.user.department?.id ?? null) === group.id && row.summary.workingDays > 0);
    sections.push({
      title: group.name,
      columns: [text("Employee", 26), text("Employee ID", 13), ...summaryColumns],
      rows: members.map(({ user, summary }) => [user.name, user.employeeId ?? "—", ...summaryCells(summary)]),
    });
  }
  return {
    title: "Department Attendance Report", period: monthLabel(month), filename: `attendance-departments-${month}`,
    meta: [["Department", dept], ["Departments", String(analytics.byDepartment.length)]],
    summary: summaryPairs(analytics.totals, true), sections,
  };
}

const leaveColumns = [num("Requests"), num("Approved"), num("Pending"), num("Rejected"), num("Cancelled"), num("Approved days", 14)];
const leaveCells = (c: LeaveCounter): Cell[] => [c.requests, c.approved, c.pending, c.rejected, c.cancelled, c.approvedDays];

export async function leaveReport(options: { year: number; department: string }): Promise<ReportDoc> {
  const [stats, dept] = await Promise.all([leaveAnalytics(options.year, options.department), departmentName(options.department)]);
  return {
    title: "Leave Statistics Report", period: `Leave starting in ${stats.year}`, filename: `leave-statistics-${stats.year}`,
    meta: [["Department", dept], ["Leave usage", "Approved requests only; pending and rejected requests are listed separately"]],
    summary: [["Total requests", stats.totals.requests], ["Approved", stats.totals.approved], ["Pending", stats.totals.pending], ["Rejected", stats.totals.rejected], ["Cancelled", stats.totals.cancelled], ["Approved leave days", stats.totals.approvedDays]],
    sections: [
      { title: "By leave type", columns: [text("Leave type", 26), ...leaveColumns], rows: stats.byType.map((row) => [row.name, ...leaveCells(row)]) },
      { title: "By department", columns: [text("Department", 26), ...leaveColumns], rows: stats.byDepartment.map((row) => [row.name, ...leaveCells(row)]) },
      { title: "By employee", columns: [text("Employee", 26), text("Employee ID", 13), text("Department", 20), ...leaveColumns], rows: stats.byEmployee.map((row) => [row.name, row.employeeId ?? "—", row.department, ...leaveCells(row)]) },
      { title: "By month", columns: [text("Month", 12), ...leaveColumns], rows: stats.monthly.map((row) => [`${row.month} ${stats.year}`, ...leaveCells(row)]) },
      {
        title: "Leave balance summary", columns: [text("Leave type", 26), num("Employees", 11), text("Allocated", 12), num("Used"), num("Pending"), text("Remaining", 12)],
        rows: stats.balances.map((row) => [row.name, row.employees, row.unlimited ? "No limit" : row.allocated, row.used, row.pending, row.unlimited ? "No limit" : row.remaining]),
      },
    ],
  };
}

export async function summaryReport(options: { month: string; department: string } & Ctx): Promise<ReportDoc> {
  const { month, department, rules, today } = options;
  const [overview, dept] = await Promise.all([hrOverview(month, department, rules, today), departmentName(department)]);
  const { attendance, leave } = overview;
  return {
    title: "HR Summary Report", period: monthLabel(month), filename: `hr-summary-${month}`,
    meta: [["Department", dept], ["Leave figures", `Requests starting in ${leave.year}`]],
    summary: [
      ["Total employees", overview.totalEmployees], ["Monthly attendance", rate(attendance.totals.attendanceRate)],
      ["Present days", attendance.totals.present], ["Late days", attendance.totals.late], ["Half days", attendance.totals.halfDay], ["Absent days", attendance.totals.absent], ["Approved leave days", attendance.totals.onLeave],
      ["Leave requests", leave.totals.requests], ["Approved requests", leave.totals.approved], ["Pending requests", leave.totals.pending], ["Rejected requests", leave.totals.rejected],
    ],
    sections: [
      {
        title: `Attendance on ${formatDay(overview.today.date)}`, columns: [num("Employees", 12), num("Checked in", 12), num("Present"), num("Late"), num("Half day"), num("On leave"), num("Not checked in", 15)],
        rows: [[overview.today.total, overview.today.checkedIn, overview.today.present, overview.today.late, overview.today.halfDay, overview.today.onLeave, overview.today.notMarked]],
      },
      { title: `Department attendance — ${monthLabel(month)}`, columns: departmentColumns, rows: attendance.byDepartment.map(departmentCells) },
      {
        title: "Monthly attendance trend", columns: [text("Month", 12), num("Present"), num("Late"), num("Half days"), num("Leave days"), num("Absent"), percent()],
        rows: attendance.trend.map((row) => [row.month, row.present, row.late, row.halfDay, row.onLeave, row.absent, row.attendanceRate]),
      },
      { title: `Leave by type — ${leave.year}`, columns: [text("Leave type", 26), ...leaveColumns], rows: leave.byType.map((row) => [row.name, ...leaveCells(row)]) },
      { title: `Leave by month — ${leave.year}`, columns: [text("Month", 12), ...leaveColumns], rows: leave.monthly.map((row) => [`${row.month} ${leave.year}`, ...leaveCells(row)]) },
    ],
  };
}
