import { z } from "zod";

/* ---------- Leave Policy Management (Milestone 3) — shared by server and browser ---------- */

const blankToNull = (value: unknown) => (value === null || (typeof value === "string" && value.trim() === "") ? null : value);
/** Accepts numbers or numeric strings from forms; blank → null. */
const toNumber = (value: unknown) => {
  const v = blankToNull(value);
  if (typeof v === "string") return Number(v.trim());
  return v;
};
const days = (label: string, min: number, max: number) =>
  z.number({ message: `${label} must be a number` }).int(`${label} must be a whole number`).min(min, `${label} must be at least ${min}`).max(max, `${label} must be at most ${max}`);

export const LEAVE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,29}$/;
/** "Work From Home!" → "WORK_FROM_HOME" */
export function leaveCodeFromName(name: string) {
  const code = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[0-9_]+/, "").slice(0, 30);
  return code.length >= 2 ? code : "";
}

const leaveTypeFields = {
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(60, "Name must be 60 characters or fewer"),
  description: z.preprocess(blankToNull, z.string().trim().max(300, "Description must be 300 characters or fewer").nullable().optional()),
  isPaid: z.boolean({ message: "Choose paid or unpaid" }),
  annualAllowance: z.preprocess(toNumber, days("Annual allowance", 0, 365).nullable().optional()),
  maxDaysPerRequest: z.preprocess(toNumber, days("Maximum days per request", 1, 365).nullable().optional()),
  minNoticeDays: z.preprocess(toNumber, days("Notice period", 0, 365).nullable().optional()).transform((v) => v ?? 0),
  minServiceDays: z.preprocess(toNumber, days("Minimum service", 0, 3650).nullable().optional()).transform((v) => v ?? 0),
  isActive: z.boolean().optional(),
};

/** Rules that depend on more than one field. Used on create and on the merged result of an edit. */
export function leaveTypeConflicts(value: { annualAllowance?: number | null; maxDaysPerRequest?: number | null }) {
  const errors: Record<string, string> = {};
  if (value.annualAllowance != null && value.maxDaysPerRequest != null && value.maxDaysPerRequest > value.annualAllowance)
    errors.maxDaysPerRequest = "Maximum days per request cannot exceed the annual allowance";
  if (value.annualAllowance === 0 && value.maxDaysPerRequest != null)
    errors.maxDaysPerRequest = "Remove the per-request limit or raise the annual allowance above 0";
  return errors;
}

export const createLeaveTypeSchema = z.object({
  ...leaveTypeFields,
  code: z.preprocess(blankToNull, z.string().trim().toUpperCase().regex(LEAVE_CODE_PATTERN, "Code must be 2–30 capital letters, numbers or underscores and start with a letter").nullable().optional()),
}).superRefine((value, ctx) => {
  for (const [path, message] of Object.entries(leaveTypeConflicts(value))) ctx.addIssue({ code: "custom", path: [path], message });
});

/** Code is immutable (old requests reference it), so it is not accepted on update. */
export const updateLeaveTypeSchema = z.object({
  name: leaveTypeFields.name.optional(),
  description: leaveTypeFields.description,
  isPaid: z.boolean().optional(),
  annualAllowance: leaveTypeFields.annualAllowance,
  maxDaysPerRequest: leaveTypeFields.maxDaysPerRequest,
  minNoticeDays: z.preprocess(toNumber, days("Notice period", 0, 365).optional()),
  minServiceDays: z.preprocess(toNumber, days("Minimum service", 0, 3650).optional()),
  isActive: z.boolean().optional(),
});

export const holidaySchema = z.object({
  name: z.string().trim().min(2, "Holiday name must be at least 2 characters").max(80, "Holiday name must be 80 characters or fewer"),
  date: z.string().date("Enter a valid date").refine((v) => v >= "2000-01-01" && v <= "2100-12-31", "Date must be between 2000 and 2100"),
  description: z.preprocess(blankToNull, z.string().trim().max(200, "Description must be 200 characters or fewer").nullable().optional()),
});

export const balanceUpdateSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  leaveType: z.string().trim().min(1).max(30),
  year: z.number().int().min(2000).max(2100),
  /** null removes the employee-specific allocation and falls back to the leave type default. */
  allocated: z.preprocess(toNumber, days("Allocation", 0, 365).nullable()),
});

/* ---------- Dates & day counting ---------- */

export const isoDate = (date: Date) => date.toISOString().slice(0, 10);
export const parseIsoDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const MS_PER_DAY = 86400000;

export function isWeekend(value: string | Date) {
  const day = (typeof value === "string" ? parseIsoDate(value) : value).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Leave days charged for a request: calendar days in [start, end] excluding Saturdays,
 * Sundays and company holidays. Returns a breakdown so the UI can explain the number.
 */
export function countWorkingDays(start: string, end: string, holidays: Iterable<string> = []) {
  const result = { days: 0, calendarDays: 0, weekends: 0, holidays: 0 };
  const from = parseIsoDate(start), to = parseIsoDate(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) return result;
  const holidaySet = holidays instanceof Set ? (holidays as Set<string>) : new Set(holidays);
  for (let t = from.getTime(); t <= to.getTime(); t += MS_PER_DAY) {
    const day = new Date(t);
    result.calendarDays++;
    if (isWeekend(day)) result.weekends++;
    else if (holidaySet.has(isoDate(day))) result.holidays++;
    else result.days++;
  }
  return result;
}

/** Days charged by a stored request: the snapshot if present, otherwise inclusive calendar days (pre-policy requests). */
export function chargedDays(request: { days?: number | null; startDate: string | Date; endDate: string | Date }) {
  if (request.days != null) return request.days;
  const start = new Date(request.startDate), end = new Date(request.endDate);
  return Math.max(1, Math.floor((end.getTime() - start.getTime()) / MS_PER_DAY) + 1);
}

/** Whole days between joining date and `on` (null if joining date unknown). */
export function serviceDays(joiningDate: string | Date | null | undefined, on: Date = new Date()) {
  if (!joiningDate) return null;
  const joined = new Date(joiningDate);
  return Math.floor((Date.UTC(on.getUTCFullYear(), on.getUTCMonth(), on.getUTCDate()) - joined.getTime()) / MS_PER_DAY);
}

/* ---------- Balances ---------- */

export type BalanceSummary = {
  leaveType: string;
  name: string;
  isPaid: boolean;
  /** null = no annual limit */
  allocated: number | null;
  /** true when an admin set an employee-specific allocation */
  isCustom: boolean;
  used: number;
  pending: number;
  /** allocated − used − pending (never below 0); null when there is no limit */
  remaining: number | null;
};

type PolicyLike = { code: string; name: string; isPaid: boolean; annualAllowance: number | null };
type RequestLike = { leaveType: string; status: string; days?: number | null; startDate: string | Date; endDate: string | Date };

/** Balance for one employee and one leave type in one year. Rejected/cancelled requests never count. */
export function summarizeBalance(policy: PolicyLike, override: number | null | undefined, requests: RequestLike[]): BalanceSummary {
  let used = 0, pending = 0;
  for (const r of requests) {
    if (r.leaveType !== policy.code) continue;
    if (r.status === "APPROVED") used += chargedDays(r);
    else if (r.status === "PENDING" || r.status === "MANAGER_APPROVED") pending += chargedDays(r); // in progress: reserved, not yet used
  }
  const allocated = override ?? policy.annualAllowance;
  return {
    leaveType: policy.code, name: policy.name, isPaid: policy.isPaid,
    allocated, isCustom: override != null, used, pending,
    remaining: allocated == null ? null : Math.max(0, allocated - used - pending),
  };
}

export type EligibilityPolicy = { name: string; isActive: boolean; annualAllowance: number | null; maxDaysPerRequest: number | null; minNoticeDays: number; minServiceDays: number };

/**
 * Validates a new request against the leave type's rules. Returns the first problem as a message, or null.
 * `available` is the remaining balance before this request (null = unlimited).
 */
export function checkEligibility(policy: EligibilityPolicy, input: { startDate: string; days: number; available: number | null; joiningDate?: string | Date | null; today?: Date }) {
  const today = input.today ?? new Date();
  const todayIso = isoDate(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())));
  if (!policy.isActive) return `${policy.name} is not available at the moment`;
  if (input.days < 1) return "The selected dates only cover weekends or holidays — no leave days are needed";
  if (policy.minNoticeDays > 0) {
    const earliest = isoDate(new Date(parseIsoDate(todayIso).getTime() + policy.minNoticeDays * MS_PER_DAY));
    if (input.startDate < earliest) return `${policy.name} must be requested at least ${policy.minNoticeDays} day${policy.minNoticeDays === 1 ? "" : "s"} in advance (earliest start ${earliest})`;
  }
  if (policy.maxDaysPerRequest != null && input.days > policy.maxDaysPerRequest)
    return `${policy.name} is limited to ${policy.maxDaysPerRequest} day${policy.maxDaysPerRequest === 1 ? "" : "s"} per request`;
  if (policy.minServiceDays > 0) {
    const served = serviceDays(input.joiningDate ?? null, today);
    if (served != null && served < policy.minServiceDays)
      return `${policy.name} is available after ${policy.minServiceDays} days of service (you have ${Math.max(0, served)})`;
  }
  if (input.available != null && input.days > input.available)
    return `Insufficient ${policy.name} balance: ${input.days} day${input.days === 1 ? "" : "s"} requested, ${input.available} available`;
  return null;
}

/** Validates that a new allocation is not below what was already approved. */
export function allocationError(allocated: number | null, used: number) {
  if (allocated != null && allocated < used) return `Allocation cannot be lower than the ${used} day${used === 1 ? "" : "s"} already approved this year`;
  return null;
}

export function describePolicy(policy: { isPaid: boolean; annualAllowance: number | null; maxDaysPerRequest: number | null; minNoticeDays: number; minServiceDays: number }) {
  const parts = [policy.isPaid ? "Paid" : "Unpaid", policy.annualAllowance == null ? "No annual limit" : `${policy.annualAllowance} days/year`];
  if (policy.maxDaysPerRequest != null) parts.push(`max ${policy.maxDaysPerRequest}/request`);
  if (policy.minNoticeDays > 0) parts.push(`${policy.minNoticeDays}d notice`);
  if (policy.minServiceDays > 0) parts.push(`after ${policy.minServiceDays}d service`);
  return parts.join(" · ");
}
