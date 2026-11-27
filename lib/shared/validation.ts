import { z } from "zod";

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const loginSchema = z.object({
  email: z.string().trim().email().transform(normalizeEmail),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().transform(normalizeEmail),
  password: z.string().min(8).max(72),
  role: z.enum(["ADMIN", "MANAGER", "EMPLOYEE"]),
  managerId: z.string().optional().nullable(),
});

export const leaveRequestSchema = z.object({
  // Leave types are admin-configured (LeaveType.code); the server checks the code exists and is active.
  leaveType: z.string({ message: "Select a leave type" }).trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,29}$/, "Select a leave type"),
  startDate: z.string().date(),
  endDate: z.string().date(),
  reason: z.string().trim().min(10, "Reason must be at least 10 characters").max(500, "Reason must be 500 characters or fewer"),
}).refine((value) => value.endDate >= value.startDate, {
  message: "End date cannot be before start date",
  path: ["endDate"],
}).refine((value) => countLeaveDays(value.startDate, value.endDate) <= 366, {
  message: "A single request cannot span more than one year",
  path: ["endDate"],
});

export function countLeaveDays(start: string, end: string) {
  const startDate = new Date(`${start}T00:00:00.000Z`);
  const endDate = new Date(`${end}T00:00:00.000Z`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) return 0;
  return Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1;
}

export function hasDateOverlap(startA: Date, endA: Date, startB: Date, endB: Date) {
  return startA <= endB && endA >= startB;
}

export function isValidPassword(password: string) {
  return password.length >= 8 && password.length <= 128 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

export function canTransitionLeaveStatus(current: string, next: "APPROVED" | "REJECTED") {
  return current === "PENDING" && (next === "APPROVED" || next === "REJECTED");
}

export function canSelfChange(targetId: string, actorId: string, action: "DELETE" | "DEACTIVATE" | "DEMOTE") {
  return action !== "DELETE" && action !== "DEACTIVATE" && action !== "DEMOTE" ? false : targetId !== actorId;
}

export function isPasswordTokenValid(expiresAt: Date, usedAt: Date | null, now = new Date()) {
  return usedAt === null && expiresAt > now;
}

/* ---------- Employee & department management (Milestone 2) ---------- */

export const EMPLOYEE_ID_PREFIX = "EMP-";
export const normalizeEmployeeId = (value: string) => value.trim().toUpperCase();

/** Treats "", whitespace-only strings and null as "no value" (null); undefined stays undefined (field not sent). */
const blankToNull = (value: unknown) => (value === null || (typeof value === "string" && value.trim() === "") ? null : value);

const employeeIdField = z.preprocess(
  blankToNull,
  z.string().transform(normalizeEmployeeId).pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,29}$/, "Employee ID must be 2–30 letters, numbers, dashes or underscores")).nullable().optional(),
);
const phoneField = z.preprocess(
  blankToNull,
  z.string().trim().max(20, "Phone number must be 20 characters or fewer").refine(isValidPhone, "Enter a valid phone number (7–15 digits; spaces, dashes, brackets and a leading + allowed)").nullable().optional(),
);
const designationField = z.preprocess(blankToNull, z.string().trim().min(2, "Designation must be at least 2 characters").max(100, "Designation must be 100 characters or fewer").nullable().optional());
/** Roles an admin can assign (Milestone 4 adds Manager and HR for the approval workflow). */
export const EMPLOYEE_ROLES = ["EMPLOYEE", "MANAGER", "HR", "ADMIN"] as const;
const managerIdField = z.preprocess(blankToNull, z.string().trim().min(1).max(64).nullable().optional());
const departmentIdField = z.preprocess(blankToNull, z.string().trim().min(1).max(64).nullable().optional());
const joiningDateField = z.preprocess(
  blankToNull,
  z.string().date("Enter a valid joining date").refine((value) => value >= "1950-01-01" && value <= maxJoiningDate(), "Joining date must be between 1950 and one year from today").nullable().optional(),
);

export function isValidPhone(value: string) {
  const digits = value.replace(/\D/g, "").length;
  return /^\+?[0-9()\s-]+$/.test(value) && digits >= 7 && digits <= 15;
}

function maxJoiningDate(now = new Date()) {
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 1);
  return limit.toISOString().slice(0, 10);
}

const employeeProfileFields = {
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100, "Name must be 100 characters or fewer"),
  email: z.string().trim().email("Enter a valid email address").transform(normalizeEmail),
  employeeId: employeeIdField,
  phone: phoneField,
  designation: designationField,
  departmentId: departmentIdField,
  joiningDate: joiningDateField,
};

export const createEmployeeSchema = z.object({
  ...employeeProfileFields,
  role: z.enum(EMPLOYEE_ROLES, { message: "Select a role" }),
  managerId: managerIdField,
});

export const updateEmployeeSchema = z.object({
  name: employeeProfileFields.name.optional(),
  email: employeeProfileFields.email.optional(),
  employeeId: employeeIdField,
  phone: phoneField,
  designation: designationField,
  departmentId: departmentIdField,
  joiningDate: joiningDateField,
  role: z.enum(EMPLOYEE_ROLES).optional(),
  managerId: managerIdField,
  isActive: z.boolean().optional(),
});

export const departmentSchema = z.object({
  name: z.string().trim().min(2, "Department name must be at least 2 characters").max(80, "Department name must be 80 characters or fewer"),
  description: z.preprocess(blankToNull, z.string().trim().max(300, "Description must be 300 characters or fewer").nullable().optional()),
});

/** Returns the next sequential employee ID (EMP-0001, EMP-0002, …) given the IDs already in use. */
export function nextEmployeeId(existing: Array<string | null | undefined>) {
  let max = 0;
  for (const id of existing) {
    const match = id ? new RegExp(`^${EMPLOYEE_ID_PREFIX}(\\d+)$`).exec(id) : null;
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return `${EMPLOYEE_ID_PREFIX}${String(max + 1).padStart(4, "0")}`;
}

/** Converts zod issues into a { field: firstMessage } map for form display. */
export function fieldErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

export type OnboardingStep = { key: string; label: string; done: boolean };
/** Basic onboarding checklist derived from an employee record. */
export function onboardingSteps(employee: { invitationPending: boolean; departmentId?: string | null; designation?: string | null; joiningDate?: string | Date | null; employeeId?: string | null; phone?: string | null }): OnboardingStep[] {
  return [
    { key: "record", label: "Employee record created", done: true },
    { key: "employeeId", label: "Employee ID assigned", done: Boolean(employee.employeeId) },
    { key: "department", label: "Department assigned", done: Boolean(employee.departmentId) },
    { key: "designation", label: "Designation assigned", done: Boolean(employee.designation) },
    { key: "joiningDate", label: "Joining date recorded", done: Boolean(employee.joiningDate) },
    { key: "phone", label: "Contact number added", done: Boolean(employee.phone) },
    { key: "account", label: "Account activated (password set)", done: !employee.invitationPending },
  ];
}
