import { z } from "zod";
import { isoDate, isWeekend, parseIsoDate } from "./leave-policy";

/* ---------- Attendance (Milestone 5) — shared by server and browser ---------- */

/** Statuses stored on an attendance record (the employee checked in). */
export type RecordStatus = "PRESENT" | "LATE" | "HALF_DAY";
/**
 * Status of any calendar day for an employee. Only RecordStatus values are stored;
 * the rest are derived from approved leave, holidays, weekends and missing records.
 */
export type DayStatus = RecordStatus | "ON_LEAVE" | "ABSENT" | "NOT_MARKED" | "WEEKEND" | "HOLIDAY" | "NOT_TRACKED";

export const RECORD_STATUSES: RecordStatus[] = ["PRESENT", "LATE", "HALF_DAY"];
/** Statuses HR can filter by. ABSENT also covers "not checked in yet" for the current day. */
export const FILTER_STATUSES = ["PRESENT", "LATE", "HALF_DAY", "ON_LEAVE", "ABSENT"] as const;
export type FilterStatus = (typeof FILTER_STATUSES)[number];

export const ATTENDANCE_LABELS: Record<DayStatus, string> = {
  PRESENT: "Present",
  LATE: "Late",
  HALF_DAY: "Half day",
  ON_LEAVE: "On leave",
  ABSENT: "Absent",
  NOT_MARKED: "Not checked in",
  WEEKEND: "Weekend",
  HOLIDAY: "Holiday",
  NOT_TRACKED: "Not tracked",
};

/** Roles whose attendance is tracked. Administrator accounts manage the system and are not tracked. */
export const TRACKED_ROLES = ["EMPLOYEE", "MANAGER", "HR"] as const;
export const isTrackedRole = (role: string) => (TRACKED_ROLES as readonly string[]).includes(role);
/** Roles that may see other employees' attendance and HR reports. */
export const canManageAttendance = (role: string) => role === "HR" || role === "ADMIN";

export type AttendanceRules = {
  /** IANA timezone that defines the working day. */
  timezone: string;
  /** Minutes after midnight (company time) when the working day starts. */
  workStartMinutes: number;
  lateGraceMinutes: number;
  /** Checking out after working fewer minutes than this makes the day a half day. */
  halfDayBelowMinutes: number;
  /** ISO date; earlier days are never counted as absent. */
  trackingStartDate: string;
};

export const DEFAULT_RULES: Omit<AttendanceRules, "trackingStartDate"> = {
  timezone: "Asia/Kolkata",
  workStartMinutes: 9 * 60,
  lateGraceMinutes: 15,
  halfDayBelowMinutes: 4 * 60,
};

/* ---------- Dates and times ---------- */

const MS_PER_DAY = 86400000;
export const isIsoDate = (value: string | null | undefined): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseIsoDate(value).getTime()) && isoDate(parseIsoDate(value)) === value);
export const isMonthKey = (value: string | null | undefined): value is string => Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value));
export const addDays = (date: string, days: number) => isoDate(new Date(parseIsoDate(date).getTime() + days * MS_PER_DAY));

export function isValidTimezone(timezone: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); return true; } catch { return false; }
}

/** Calendar date and minutes-after-midnight of an instant, as seen in `timezone`. */
export function localDateTime(at: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
}

/** The instant at which `date` begins in `timezone`. */
export function startOfLocalDay(date: string, timezone: string) {
  const utcMidnight = parseIsoDate(date);
  const local = localDateTime(utcMidnight, timezone);
  const offset = parseIsoDate(local.date).getTime() + local.minutes * 60000 - utcMidnight.getTime();
  return new Date(utcMidnight.getTime() - offset);
}

/** First and last day of a "YYYY-MM" month. */
export function monthRange(month: string) {
  const [year, index] = month.split("-").map(Number);
  return { from: `${month}-01`, to: isoDate(new Date(Date.UTC(year, index, 0))) };
}
export const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Every ISO date in [from, to]. */
export function eachDay(from: string, to: string) {
  const days: string[] = [];
  for (let t = parseIsoDate(from).getTime(), end = parseIsoDate(to).getTime(); t <= end; t += MS_PER_DAY) days.push(isoDate(new Date(t)));
  return days;
}

/** 545 → "09:05" */
export const minutesToTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
/** "09:05" → 545 (null if invalid) */
export function timeToMinutes(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
/** 465 → "7h 45m" */
export function formatDuration(minutes: number | null | undefined) {
  if (minutes == null) return "—";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours === 0 ? `${rest}m` : `${hours}h ${String(rest).padStart(2, "0")}m`;
}
/** Clock time of an instant in the company timezone, e.g. "09:12 AM". */
export function formatClock(at: string | Date | null | undefined, timezone: string) {
  if (!at) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(at));
}
export const formatDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/* ---------- Rules ---------- */

export const lateAfterMinutes = (rules: Pick<AttendanceRules, "workStartMinutes" | "lateGraceMinutes">) => rules.workStartMinutes + rules.lateGraceMinutes;
/** A check-in is late when it happens after the start time plus the grace period. */
export const isLateCheckIn = (minutesOfDay: number, rules: Pick<AttendanceRules, "workStartMinutes" | "lateGraceMinutes">) => minutesOfDay > lateAfterMinutes(rules);
export const workedMinutesBetween = (checkIn: Date, checkOut: Date) => Math.max(0, Math.floor((checkOut.getTime() - checkIn.getTime()) / 60000));

/** Status of a record once the employee has checked out. */
export function statusAtCheckOut(isLate: boolean, workedMinutes: number, rules: Pick<AttendanceRules, "halfDayBelowMinutes">): RecordStatus {
  if (workedMinutes < rules.halfDayBelowMinutes) return "HALF_DAY";
  return isLate ? "LATE" : "PRESENT";
}

type ExistingRecord = { checkIn: Date | string; checkOut: Date | string | null } | null | undefined;
/** Why the employee cannot check in right now (null = allowed). One record per working day. */
export function checkInBlocker(existing: ExistingRecord) {
  if (!existing) return null;
  return existing.checkOut ? "You have already checked in and out today" : "You have already checked in today";
}
/** Why the employee cannot check out right now (null = allowed). */
export function checkOutBlocker(existing: ExistingRecord, now: Date) {
  if (!existing) return "You need to check in before you can check out";
  if (existing.checkOut) return "You have already checked out today";
  if (now.getTime() < new Date(existing.checkIn).getTime()) return "Check-out time cannot be before the check-in time";
  return null;
}

/* ---------- Day status and summaries ---------- */

/**
 * Status of one calendar day.
 * A check-in record always wins. Otherwise approved leave is "On leave" (never absent),
 * weekends/holidays are not working days, and a past working day without a record is absent.
 */
export function resolveDay(input: { date: string; today: string; record?: { status: RecordStatus } | null; onLeave: boolean; isHoliday: boolean; startDate: string; active?: boolean }): DayStatus {
  if (input.record) return input.record.status;
  if (input.date > input.today || input.date < input.startDate || input.active === false) return "NOT_TRACKED";
  if (isWeekend(input.date)) return "WEEKEND";
  if (input.isHoliday) return "HOLIDAY";
  if (input.onLeave) return "ON_LEAVE";
  return input.date === input.today ? "NOT_MARKED" : "ABSENT";
}

export type AttendanceSummary = {
  /** Days the employee was expected to work, plus any other day they checked in. */
  workingDays: number;
  present: number;
  late: number;
  halfDay: number;
  onLeave: number;
  absent: number;
  /** Today, when the employee has not checked in yet. */
  notMarked: number;
  workedMinutes: number;
  /** Days checked in ÷ (days checked in + absent days), as a percentage; null when there is nothing to measure. */
  attendanceRate: number | null;
};

export const emptySummary = (): AttendanceSummary => ({ workingDays: 0, present: 0, late: 0, halfDay: 0, onLeave: 0, absent: 0, notMarked: 0, workedMinutes: 0, attendanceRate: null });

export function attendanceRate(summary: Pick<AttendanceSummary, "present" | "late" | "halfDay" | "absent">) {
  const attended = summary.present + summary.late + summary.halfDay;
  const measured = attended + summary.absent;
  return measured === 0 ? null : Math.round((attended / measured) * 1000) / 10;
}

export function addToSummary(summary: AttendanceSummary, status: DayStatus, workedMinutes?: number | null) {
  switch (status) {
    case "PRESENT": summary.present++; break;
    case "LATE": summary.late++; break;
    case "HALF_DAY": summary.halfDay++; break;
    case "ON_LEAVE": summary.onLeave++; break;
    case "ABSENT": summary.absent++; break;
    case "NOT_MARKED": summary.notMarked++; break;
    default: return summary;
  }
  summary.workingDays++;
  summary.workedMinutes += workedMinutes ?? 0;
  return summary;
}

export function summarizeDays(days: Array<{ status: DayStatus; workedMinutes?: number | null }>) {
  const summary = emptySummary();
  for (const day of days) addToSummary(summary, day.status, day.workedMinutes);
  summary.attendanceRate = attendanceRate(summary);
  return summary;
}

export function mergeSummaries(items: AttendanceSummary[]) {
  const total = emptySummary();
  for (const item of items) {
    total.workingDays += item.workingDays; total.present += item.present; total.late += item.late; total.halfDay += item.halfDay;
    total.onLeave += item.onLeave; total.absent += item.absent; total.notMarked += item.notMarked; total.workedMinutes += item.workedMinutes;
  }
  total.attendanceRate = attendanceRate(total);
  return total;
}

/** ISO dates covered by approved leave within [from, to]. */
export function leaveDateSet(leaves: Array<{ startDate: Date | string; endDate: Date | string }>, from: string, to: string) {
  const dates = new Set<string>();
  for (const leave of leaves) {
    const start = isoDate(new Date(leave.startDate)), end = isoDate(new Date(leave.endDate));
    if (end < from || start > to) continue;
    for (const day of eachDay(start < from ? from : start, end > to ? to : end)) dates.add(day);
  }
  return dates;
}

/* ---------- Validation ---------- */

const trimmed = (value: unknown) => (typeof value === "string" ? value.trim() : value);
const blankNumber = (value: unknown) => (value == null || (typeof value === "string" && value.trim() === "") ? null : typeof value === "string" ? Number(value) : value);

export const attendanceNoteSchema = z.object({
  note: z.preprocess((v) => (trimmed(v) === "" || v == null ? undefined : trimmed(v)), z.string().max(300, "Note must be 300 characters or fewer").optional()),
});

export const attendanceSettingsSchema = z.object({
  timezone: z.string().trim().min(1, "Choose a timezone").max(64).refine(isValidTimezone, "Enter a valid timezone, for example Asia/Kolkata"),
  workStart: z.string().trim().refine((v) => timeToMinutes(v) !== null, "Enter a start time such as 09:00"),
  lateGraceMinutes: z.coerce.number({ message: "Grace period must be a number" }).int("Grace period must be a whole number").min(0, "Grace period cannot be negative").max(240, "Grace period must be 240 minutes or fewer"),
  halfDayBelowHours: z.coerce.number({ message: "Half-day threshold must be a number" }).min(0, "Half-day threshold cannot be negative").max(12, "Half-day threshold must be 12 hours or fewer"),
  trackingStartDate: z.string().refine(isIsoDate, "Enter a valid date"),
});
