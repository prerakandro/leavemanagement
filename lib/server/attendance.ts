import "server-only";
import { Prisma, type Attendance } from "@prisma/client";
import { prisma } from "./prisma";
import { isoDate, parseIsoDate } from "@/lib/shared/leave-policy";
import {
  DEFAULT_RULES, RECORD_STATUSES, addDays, checkInBlocker, checkOutBlocker, eachDay, emptySummary, isLateCheckIn, isTrackedRole, leaveDateSet,
  localDateTime, resolveDay, startOfLocalDay, statusAtCheckOut, summarizeDays, workedMinutesBetween,
  type AttendanceRules, type AttendanceSummary, type DayStatus, type FilterStatus, type RecordStatus,
} from "@/lib/shared/attendance";

/* ---------- Rules ---------- */

type SettingsRow = { timezone: string; workStartMinutes: number; lateGraceMinutes: number; halfDayBelowMinutes: number; trackingStartDate: Date };
const toRules = (row: SettingsRow): AttendanceRules => ({
  timezone: row.timezone, workStartMinutes: row.workStartMinutes, lateGraceMinutes: row.lateGraceMinutes,
  halfDayBelowMinutes: row.halfDayBelowMinutes, trackingStartDate: isoDate(row.trackingStartDate),
});

/** The configured attendance rules. The row is created by the migration; this recreates it if it was removed. */
export async function getRules(): Promise<AttendanceRules> {
  const existing = await prisma.attendanceSettings.findUnique({ where: { id: "default" } });
  if (existing) return toRules(existing);
  const today = localDateTime(new Date(), DEFAULT_RULES.timezone).date;
  const created = await prisma.attendanceSettings.upsert({ where: { id: "default" }, update: {}, create: { id: "default", ...DEFAULT_RULES, trackingStartDate: parseIsoDate(today) } });
  return toRules(created);
}

export async function saveRules(rules: AttendanceRules) {
  const data = { timezone: rules.timezone, workStartMinutes: rules.workStartMinutes, lateGraceMinutes: rules.lateGraceMinutes, halfDayBelowMinutes: rules.halfDayBelowMinutes, trackingStartDate: parseIsoDate(rules.trackingStartDate) };
  return toRules(await prisma.attendanceSettings.upsert({ where: { id: "default" }, update: data, create: { id: "default", ...data } }));
}

/* ---------- Records ---------- */

export function serializeRecord(record: Pick<Attendance, "id" | "date" | "checkIn" | "checkOut" | "workedMinutes" | "status" | "isLate" | "note">) {
  const { id, date, checkIn: checkedInAt, checkOut: checkedOutAt, workedMinutes, status, isLate, note } = record;
  return { id, date: isoDate(date), checkIn: checkedInAt, checkOut: checkedOutAt, workedMinutes, status, isLate, note };
}

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
type Actor = { id: string; role: string; isActive: boolean };

/** Checks the signed-in employee in for today. Time and date always come from the server, never the browser. */
export async function checkIn(actor: Actor, note: string | undefined) {
  if (!isTrackedRole(actor.role)) return fail(403, "Attendance is not tracked for administrator accounts");
  const rules = await getRules();
  const now = new Date();
  const local = localDateTime(now, rules.timezone);
  const date = parseIsoDate(local.date);
  const existing = await prisma.attendance.findUnique({ where: { userId_date: { userId: actor.id, date } }, select: { checkIn: true, checkOut: true } });
  const blocker = checkInBlocker(existing);
  if (blocker) return fail(409, blocker);
  const late = isLateCheckIn(local.minutes, rules);
  try {
    const record = await prisma.attendance.create({ data: { userId: actor.id, date, checkIn: now, isLate: late, status: late ? "LATE" : "PRESENT", note: note ?? null } });
    await prisma.auditLog.create({ data: { userId: actor.id, action: "CHECK_IN", entity: "Attendance", entityId: record.id, metadata: { date: local.date, late } } });
    return { ok: true as const, record: serializeRecord(record), rules };
  } catch (error) {
    // The unique (userId, date) index is the final guard against two simultaneous check-ins.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail(409, "You have already checked in today");
    throw error;
  }
}

export async function checkOut(actor: Actor, note: string | undefined) {
  if (!isTrackedRole(actor.role)) return fail(403, "Attendance is not tracked for administrator accounts");
  const rules = await getRules();
  const now = new Date();
  const local = localDateTime(now, rules.timezone);
  const date = parseIsoDate(local.date);
  const existing = await prisma.attendance.findUnique({ where: { userId_date: { userId: actor.id, date } } });
  const blocker = checkOutBlocker(existing, now);
  if (blocker || !existing) return fail(existing ? 409 : 400, blocker || "You need to check in before you can check out");
  const workedMinutes = workedMinutesBetween(existing.checkIn, now);
  const status = statusAtCheckOut(existing.isLate, workedMinutes, rules);
  const mergedNote = note ? (existing.note ? `${existing.note} | ${note}` : note).slice(0, 600) : existing.note;
  // Guard on checkOut still being empty so two simultaneous requests cannot both check out.
  const updated = await prisma.attendance.updateMany({ where: { id: existing.id, userId: actor.id, checkOut: null }, data: { checkOut: now, workedMinutes, status, note: mergedNote } });
  if (updated.count !== 1) return fail(409, "You have already checked out today");
  await prisma.auditLog.create({ data: { userId: actor.id, action: "CHECK_OUT", entity: "Attendance", entityId: existing.id, metadata: { date: local.date, workedMinutes, status } } });
  return { ok: true as const, record: serializeRecord({ ...existing, checkOut: now, workedMinutes, status, note: mergedNote }), rules };
}

/* ---------- Who is tracked, and from when ---------- */

export const trackedUsers: Prisma.UserWhereInput = { role: { not: "ADMIN" } };

/** First day an employee is expected to have attendance: joining date (or account creation), never before tracking began. */
export function employeeStartDate(user: { joiningDate: Date | null; createdAt: Date }, rules: AttendanceRules) {
  const own = user.joiningDate ? isoDate(user.joiningDate) : localDateTime(user.createdAt, rules.timezone).date;
  return own > rules.trackingStartDate ? own : rules.trackingStartDate;
}

/** Employees who had started on or before `date`. */
function startedBy(date: string, rules: AttendanceRules): Prisma.UserWhereInput {
  return { OR: [{ joiningDate: { lte: parseIsoDate(date) } }, { joiningDate: null, createdAt: { lt: startOfLocalDay(addDays(date, 1), rules.timezone) } }] };
}

export function employeeFilter(search: string, department: string): Prisma.UserWhereInput[] {
  const filters: Prisma.UserWhereInput[] = [trackedUsers];
  if (search) filters.push({ OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { employeeId: { contains: search, mode: "insensitive" } }] });
  if (department === "none") filters.push({ departmentId: null });
  else if (department && department !== "all") filters.push({ departmentId: department });
  return filters;
}

const approvedLeaveOn = (date: Date): Prisma.LeaveRequestWhereInput => ({ status: "APPROVED", startDate: { lte: date }, endDate: { gte: date } });

export const employeeListSelect = {
  id: true, name: true, email: true, employeeId: true, designation: true, isActive: true, joiningDate: true, createdAt: true,
  department: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;
export type EmployeeListRow = Prisma.UserGetPayload<{ select: typeof employeeListSelect }>;
export const serializeEmployeeRef = (user: EmployeeListRow) => ({ id: user.id, name: user.name, email: user.email, employeeId: user.employeeId, designation: user.designation, isActive: user.isActive, department: user.department });

/* ---------- One employee: day-by-day history ---------- */

export type DayRow = {
  date: string; status: DayStatus; checkIn: Date | null; checkOut: Date | null; workedMinutes: number | null; isLate: boolean;
  /** The employee's own note, or the leave type / holiday name that explains the day. */
  note: string | null;
};

/** Every day in [from, to] for one employee, built from attendance records, approved leave and holidays. */
export async function employeeDays(user: { id: string; isActive: boolean; joiningDate: Date | null; createdAt: Date }, from: string, to: string, rules: AttendanceRules, today: string): Promise<DayRow[]> {
  const range = { gte: parseIsoDate(from), lte: parseIsoDate(to) };
  const [records, leaves, holidays] = await Promise.all([
    prisma.attendance.findMany({ where: { userId: user.id, date: range }, select: { date: true, checkIn: true, checkOut: true, workedMinutes: true, status: true, isLate: true, note: true } }),
    prisma.leaveRequest.findMany({ where: { userId: user.id, status: "APPROVED", startDate: { lte: range.lte }, endDate: { gte: range.gte } }, select: { startDate: true, endDate: true, leaveType: true, leaveTypeName: true } }),
    prisma.holiday.findMany({ where: { date: range }, select: { date: true, name: true } }),
  ]);
  const recordByDate = new Map(records.map((record) => [isoDate(record.date), record]));
  const holidayByDate = new Map(holidays.map((holiday) => [isoDate(holiday.date), holiday.name]));
  const leaveByDate = new Map<string, string>();
  for (const leave of leaves) for (const day of leaveDateSet([leave], from, to)) leaveByDate.set(day, leave.leaveTypeName || `${leave.leaveType} leave`);
  const startDate = employeeStartDate(user, rules);
  return eachDay(from, to).map((date) => {
    const record = recordByDate.get(date);
    const status = resolveDay({ date, today, record, onLeave: leaveByDate.has(date), isHoliday: holidayByDate.has(date), startDate, active: user.isActive });
    const note = record ? record.note : status === "ON_LEAVE" ? leaveByDate.get(date)! : status === "HOLIDAY" ? holidayByDate.get(date)! : null;
    return { date, status, checkIn: record?.checkIn ?? null, checkOut: record?.checkOut ?? null, workedMinutes: record?.workedMinutes ?? null, isLate: record?.isLate ?? false, note };
  });
}

/* ---------- Many employees: summaries over a period ---------- */

type SummaryUser = { id: string; isActive: boolean; joiningDate: Date | null; createdAt: Date };

/**
 * Attendance summary per employee for [from, to], split by calendar month.
 * Three queries regardless of how many employees are passed; pass `userIds: null` for every tracked employee.
 */
export async function summarizeEmployees(users: SummaryUser[], from: string, to: string, rules: AttendanceRules, today: string, allUsers = false) {
  const result = new Map<string, { total: AttendanceSummary; byMonth: Map<string, AttendanceSummary> }>();
  if (users.length === 0) return result;
  const range = { gte: parseIsoDate(from), lte: parseIsoDate(to) };
  const scope = allUsers ? {} : { userId: { in: users.map((user) => user.id) } };
  const [records, leaves, holidays] = await Promise.all([
    prisma.attendance.findMany({ where: { ...scope, date: range }, select: { userId: true, date: true, status: true, workedMinutes: true } }),
    prisma.leaveRequest.findMany({ where: { ...scope, status: "APPROVED", startDate: { lte: range.lte }, endDate: { gte: range.gte } }, select: { userId: true, startDate: true, endDate: true } }),
    prisma.holiday.findMany({ where: { date: range }, select: { date: true } }),
  ]);
  const holidaySet = new Set(holidays.map((holiday) => isoDate(holiday.date)));
  const recordsByUser = new Map<string, Map<string, { status: RecordStatus; workedMinutes: number | null }>>();
  for (const record of records) {
    if (!recordsByUser.has(record.userId)) recordsByUser.set(record.userId, new Map());
    recordsByUser.get(record.userId)!.set(isoDate(record.date), record);
  }
  const leavesByUser = new Map<string, Array<{ startDate: Date; endDate: Date }>>();
  for (const leave of leaves) {
    if (!leavesByUser.has(leave.userId)) leavesByUser.set(leave.userId, []);
    leavesByUser.get(leave.userId)!.push(leave);
  }
  const lastDay = to > today ? today : to;
  const days = lastDay < from ? [] : eachDay(from, lastDay);
  for (const user of users) {
    const mine = recordsByUser.get(user.id);
    const onLeave = leaveDateSet(leavesByUser.get(user.id) ?? [], from, to);
    const startDate = employeeStartDate(user, rules);
    const byMonth = new Map<string, Array<{ status: DayStatus; workedMinutes?: number | null }>>();
    const all: Array<{ status: DayStatus; workedMinutes?: number | null }> = [];
    for (const date of days) {
      const record = mine?.get(date);
      const entry = { status: resolveDay({ date, today, record, onLeave: onLeave.has(date), isHoliday: holidaySet.has(date), startDate, active: user.isActive }), workedMinutes: record?.workedMinutes };
      all.push(entry);
      const month = date.slice(0, 7);
      if (!byMonth.has(month)) byMonth.set(month, []);
      byMonth.get(month)!.push(entry);
    }
    result.set(user.id, { total: summarizeDays(all), byMonth: new Map([...byMonth].map(([month, entries]) => [month, summarizeDays(entries)])) });
  }
  return result;
}

/** Employees to list for a period: active ones who had started by its end, plus anyone with a record in it. */
export function employeesInPeriod(filters: Prisma.UserWhereInput[], from: string, to: string, rules: AttendanceRules, today: string): Prisma.UserWhereInput {
  const lastDay = to > today ? today : to;
  return { AND: [...filters, { OR: [{ isActive: true, ...startedBy(lastDay, rules) }, { attendance: { some: { date: { gte: parseIsoDate(from), lte: parseIsoDate(to) } } } }] }] };
}

/* ---------- One day: everyone ---------- */

export type DayType = "WORKING" | "WEEKEND" | "HOLIDAY" | "NOT_TRACKED" | "FUTURE";

export async function dayInfo(date: string, rules: AttendanceRules, today: string) {
  const holiday = await prisma.holiday.findUnique({ where: { date: parseIsoDate(date) }, select: { name: true } });
  const weekday = parseIsoDate(date).getUTCDay();
  const dayType: DayType = date > today ? "FUTURE" : date < rules.trackingStartDate ? "NOT_TRACKED" : weekday === 0 || weekday === 6 ? "WEEKEND" : holiday ? "HOLIDAY" : "WORKING";
  return { dayType, holidayName: holiday?.name ?? null };
}

/** Prisma filters describing each attendance status on one day, in the same terms as `resolveDay`. */
export function dailyFilters(date: string, dayType: DayType, rules: AttendanceRules) {
  const day = parseIsoDate(date);
  const expected: Prisma.UserWhereInput = { isActive: true, ...startedBy(date, rules) };
  const noRecord: Prisma.UserWhereInput = { attendance: { none: { date: day } } };
  const nobody: Prisma.UserWhereInput = { id: { in: [] } };
  const working = dayType === "WORKING";
  return {
    /** Everyone shown for the day: employees expected to work, plus anyone who checked in. */
    listed: { OR: [expected, { attendance: { some: { date: day } } }] } satisfies Prisma.UserWhereInput,
    byStatus: (status: FilterStatus): Prisma.UserWhereInput => {
      if (status === "ON_LEAVE") return working ? { AND: [expected, noRecord, { requests: { some: approvedLeaveOn(day) } }] } : nobody;
      if (status === "ABSENT") return working ? { AND: [expected, noRecord, { requests: { none: approvedLeaveOn(day) } }] } : nobody;
      return { attendance: { some: { date: day, status } } };
    },
  };
}

export type DailySummary = { total: number; checkedIn: number; present: number; late: number; halfDay: number; onLeave: number; absent: number; notMarked: number };

/** Headcount per status for one day, limited to employees matching `filters`. */
export async function dailySummary(date: string, dayType: DayType, filters: Prisma.UserWhereInput[], rules: AttendanceRules, today: string): Promise<DailySummary> {
  const scope = dailyFilters(date, dayType, rules);
  const count = (where: Prisma.UserWhereInput) => prisma.user.count({ where: { AND: [...filters, where] } });
  const [total, statusGroups, onLeave, missing] = await Promise.all([
    count(scope.listed),
    prisma.attendance.groupBy({ by: ["status"], where: { date: parseIsoDate(date), user: { AND: filters } }, _count: { _all: true } }),
    count(scope.byStatus("ON_LEAVE")),
    count(scope.byStatus("ABSENT")),
  ]);
  const of = (status: RecordStatus) => statusGroups.find((group) => group.status === status)?._count._all ?? 0;
  const present = of("PRESENT"), late = of("LATE"), halfDay = of("HALF_DAY");
  return { total, checkedIn: present + late + halfDay, present, late, halfDay, onLeave, absent: date === today ? 0 : missing, notMarked: date === today ? missing : 0 };
}

export type DailyRow = { user: ReturnType<typeof serializeEmployeeRef>; status: DayStatus; checkIn: Date | null; checkOut: Date | null; workedMinutes: number | null; isLate: boolean; note: string | null };

/** Attendance rows for one day. `status` narrows the list; `page` is omitted for exports. */
export async function dailyRows(options: { date: string; dayType: DayType; filters: Prisma.UserWhereInput[]; status: FilterStatus | "ALL"; rules: AttendanceRules; today: string; page?: { skip: number; take: number } }) {
  const { date, dayType, filters, status, rules, today } = options;
  const scope = dailyFilters(date, dayType, rules);
  const day = parseIsoDate(date);
  const where: Prisma.UserWhereInput = { AND: [...filters, scope.listed, ...(status === "ALL" ? [] : [scope.byStatus(status)])] };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where, orderBy: [{ name: "asc" }, { id: "asc" }], ...(options.page ?? {}),
      select: {
        ...employeeListSelect,
        attendance: { where: { date: day }, select: { checkIn: true, checkOut: true, workedMinutes: true, status: true, isLate: true, note: true }, take: 1 },
        requests: { where: approvedLeaveOn(day), select: { leaveType: true, leaveTypeName: true }, take: 1 },
      },
    }),
    prisma.user.count({ where }),
  ]);
  const isHoliday = dayType === "HOLIDAY";
  const rows: DailyRow[] = users.map((user) => {
    const record = user.attendance[0];
    const leave = user.requests[0];
    const dayStatus = resolveDay({ date, today, record, onLeave: Boolean(leave), isHoliday, startDate: employeeStartDate(user, rules), active: user.isActive });
    return {
      user: serializeEmployeeRef(user), status: dayStatus,
      checkIn: record?.checkIn ?? null, checkOut: record?.checkOut ?? null, workedMinutes: record?.workedMinutes ?? null, isLate: record?.isLate ?? false,
      note: record ? record.note : dayStatus === "ON_LEAVE" && leave ? leave.leaveTypeName || `${leave.leaveType} leave` : null,
    };
  });
  return { rows, total };
}

export { RECORD_STATUSES, emptySummary };
