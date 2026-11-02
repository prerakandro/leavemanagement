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
  leaveType: z.enum(["ANNUAL", "SICK", "PERSONAL", "UNPAID"]),
  startDate: z.string().date(),
  endDate: z.string().date(),
  reason: z.string().trim().min(10, "Reason must be at least 10 characters").max(500, "Reason must be 500 characters or fewer"),
}).refine((value) => value.endDate >= value.startDate, {
  message: "End date cannot be before start date",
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
