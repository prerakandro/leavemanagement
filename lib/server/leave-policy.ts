import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { isoDate, summarizeBalance, type BalanceSummary } from "@/lib/shared/leave-policy";
import { BALANCE_STATUSES } from "@/lib/shared/approval";

type Db = Prisma.TransactionClient | typeof prisma;

export const yearRange = (year: number) => ({ gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) });

/** Parses ?year= (defaults to the current year, clamped to a sane range). */
export function parseYear(value: string | null | undefined) {
  const year = Number.parseInt(value || "", 10);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : new Date().getUTCFullYear();
}

export function serializeHoliday(h: { id: string; name: string; date: Date; description: string | null; createdAt: Date; updatedAt: Date }) {
  return { ...h, date: isoDate(h.date) };
}

/** ISO dates of all holidays in [from, to] (inclusive). */
export async function holidayDates(from: Date, to: Date, db: Db = prisma) {
  const rows = await db.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } });
  return new Set(rows.map((row) => isoDate(row.date)));
}

/**
 * Balance rows for each employee × leave type in `year`.
 * A request counts toward the year in which it starts. Rejected/cancelled requests are ignored.
 */
export async function computeBalances(userIds: string[], year: number, options: { includeInactiveTypes?: boolean; db?: Db } = {}) {
  const db = options.db ?? prisma;
  const result = new Map<string, BalanceSummary[]>();
  if (userIds.length === 0) return result;
  const [types, overrides, requests] = await Promise.all([
    db.leaveType.findMany({ where: options.includeInactiveTypes ? {} : { isActive: true }, orderBy: { name: "asc" } }),
    db.leaveBalance.findMany({ where: { userId: { in: userIds }, year }, select: { userId: true, leaveType: true, total: true } }),
    db.leaveRequest.findMany({
      where: { userId: { in: userIds }, status: { in: [...BALANCE_STATUSES] }, startDate: yearRange(year) },
      select: { userId: true, leaveType: true, status: true, days: true, startDate: true, endDate: true },
    }),
  ]);
  for (const userId of userIds) {
    const mine = requests.filter((r) => r.userId === userId);
    result.set(userId, types.map((type) => {
      const override = overrides.find((o) => o.userId === userId && o.leaveType === type.code)?.total;
      return summarizeBalance(type, override, mine);
    }));
  }
  return result;
}

/** Balance for a single employee and leave type (used when applying / approving). */
export async function balanceFor(userId: string, leaveTypeCode: string, year: number, db: Db = prisma, excludeRequestId?: string) {
  const [type, override, requests] = await Promise.all([
    db.leaveType.findUnique({ where: { code: leaveTypeCode } }),
    db.leaveBalance.findUnique({ where: { userId_leaveType_year: { userId, leaveType: leaveTypeCode, year } }, select: { total: true } }),
    db.leaveRequest.findMany({
      where: { userId, leaveType: leaveTypeCode, status: { in: [...BALANCE_STATUSES] }, startDate: yearRange(year), ...(excludeRequestId ? { NOT: { id: excludeRequestId } } : {}) },
      select: { leaveType: true, status: true, days: true, startDate: true, endDate: true },
    }),
  ]);
  if (!type) return null;
  return { type, balance: summarizeBalance(type, override?.total, requests) };
}
