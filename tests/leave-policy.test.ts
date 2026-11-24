import { describe, expect, it } from "vitest";
import {
  allocationError, balanceUpdateSchema, chargedDays, checkEligibility, countWorkingDays, createLeaveTypeSchema,
  holidaySchema, leaveCodeFromName, leaveTypeConflicts, summarizeBalance, updateLeaveTypeSchema,
} from "../lib/shared/leave-policy";
import { leaveRequestSchema } from "../lib/shared/validation";

const annual = { code: "ANNUAL", name: "Annual Leave", isPaid: true, annualAllowance: 12 };
const policy = { name: "Annual Leave", isActive: true, annualAllowance: 12, maxDaysPerRequest: 5, minNoticeDays: 0, minServiceDays: 0 };
const today = new Date("2026-11-24T10:00:00Z"); // a Tuesday

describe("countWorkingDays", () => {
  it("excludes weekends", () => expect(countWorkingDays("2026-11-27", "2026-11-30")).toEqual({ days: 2, calendarDays: 4, weekends: 2, holidays: 0 })); // Fri..Mon
  it("excludes holidays on weekdays only once", () => expect(countWorkingDays("2026-12-24", "2026-12-28", ["2026-12-25", "2026-12-26"])).toEqual({ days: 2, calendarDays: 5, weekends: 2, holidays: 1 }));
  it("returns 0 for a weekend-only range", () => expect(countWorkingDays("2026-11-28", "2026-11-29").days).toBe(0));
  it("returns 0 for reversed or invalid dates", () => { expect(countWorkingDays("2026-11-30", "2026-11-27").days).toBe(0); expect(countWorkingDays("bad", "2026-11-27").days).toBe(0); });
});

describe("chargedDays", () => {
  it("uses the stored snapshot when present", () => expect(chargedDays({ days: 3, startDate: "2026-11-02", endDate: "2026-11-08" })).toBe(3));
  it("falls back to inclusive calendar days for older requests", () => expect(chargedDays({ days: null, startDate: "2026-11-02T00:00:00.000Z", endDate: "2026-11-08T00:00:00.000Z" })).toBe(7));
});

describe("summarizeBalance", () => {
  const requests = [
    { leaveType: "ANNUAL", status: "APPROVED", days: 3, startDate: "2026-02-02", endDate: "2026-02-04" },
    { leaveType: "ANNUAL", status: "PENDING", days: 2, startDate: "2026-12-01", endDate: "2026-12-02" },
    { leaveType: "ANNUAL", status: "REJECTED", days: 5, startDate: "2026-03-02", endDate: "2026-03-06" },
    { leaveType: "ANNUAL", status: "CANCELLED", days: 1, startDate: "2026-04-01", endDate: "2026-04-01" },
    { leaveType: "SICK", status: "APPROVED", days: 4, startDate: "2026-05-04", endDate: "2026-05-07" },
  ];
  it("counts approved as used and pending separately; ignores rejected, cancelled and other types", () =>
    expect(summarizeBalance(annual, undefined, requests)).toEqual({ leaveType: "ANNUAL", name: "Annual Leave", isPaid: true, allocated: 12, isCustom: false, used: 3, pending: 2, remaining: 7 }));
  it("uses a custom allocation when set", () => expect(summarizeBalance(annual, 20, requests)).toMatchObject({ allocated: 20, isCustom: true, remaining: 15 }));
  it("custom allocation of 0 is respected (not treated as missing)", () => expect(summarizeBalance(annual, 0, [])).toMatchObject({ allocated: 0, isCustom: true, remaining: 0 }));
  it("never reports negative remaining", () => expect(summarizeBalance({ ...annual, annualAllowance: 2 }, undefined, requests).remaining).toBe(0));
  it("unlimited types have null remaining", () => expect(summarizeBalance({ ...annual, annualAllowance: null }, undefined, requests)).toMatchObject({ allocated: null, remaining: null, used: 3 }));
});

describe("checkEligibility", () => {
  it("passes a valid request", () => expect(checkEligibility(policy, { startDate: "2026-11-30", days: 3, available: 10, today })).toBeNull());
  it("blocks when balance is insufficient", () => expect(checkEligibility(policy, { startDate: "2026-11-30", days: 3, available: 2, today })).toMatch(/Insufficient/));
  it("allows unlimited balance", () => expect(checkEligibility({ ...policy, maxDaysPerRequest: null }, { startDate: "2026-11-30", days: 40, available: null, today })).toBeNull());
  it("enforces max days per request", () => expect(checkEligibility(policy, { startDate: "2026-11-30", days: 6, available: 10, today })).toMatch(/limited to 5 days/));
  it("enforces notice period", () => {
    const p = { ...policy, minNoticeDays: 7 };
    expect(checkEligibility(p, { startDate: "2026-11-30", days: 1, available: 10, today })).toMatch(/7 days in advance/);
    expect(checkEligibility(p, { startDate: "2026-12-01", days: 1, available: 10, today })).toBeNull();
  });
  it("enforces minimum service from joining date, and allows when joining date is unknown", () => {
    const p = { ...policy, minServiceDays: 90 };
    expect(checkEligibility(p, { startDate: "2026-11-30", days: 1, available: 10, joiningDate: "2026-10-01", today })).toMatch(/after 90 days of service/);
    expect(checkEligibility(p, { startDate: "2026-11-30", days: 1, available: 10, joiningDate: "2026-01-01", today })).toBeNull();
    expect(checkEligibility(p, { startDate: "2026-11-30", days: 1, available: 10, joiningDate: null, today })).toBeNull();
  });
  it("rejects inactive types and zero-day requests", () => {
    expect(checkEligibility({ ...policy, isActive: false }, { startDate: "2026-11-30", days: 1, available: 10, today })).toMatch(/not available/);
    expect(checkEligibility(policy, { startDate: "2026-11-28", days: 0, available: 10, today })).toMatch(/weekends or holidays/);
  });
});

describe("leave type validation", () => {
  it("creates a code from the name", () => { expect(leaveCodeFromName("Work From Home!")).toBe("WORK_FROM_HOME"); expect(leaveCodeFromName("1")).toBe(""); });
  it("parses form strings into numbers and blanks into no limit", () => {
    const r = createLeaveTypeSchema.parse({ name: "Casual Leave", isPaid: true, annualAllowance: "12", maxDaysPerRequest: "", minNoticeDays: "", minServiceDays: "30" });
    expect(r).toMatchObject({ annualAllowance: 12, maxDaysPerRequest: null, minNoticeDays: 0, minServiceDays: 30 });
  });
  it("rejects negative, fractional and out-of-range values", () => {
    expect(createLeaveTypeSchema.safeParse({ name: "X Leave", isPaid: true, annualAllowance: -1 }).success).toBe(false);
    expect(createLeaveTypeSchema.safeParse({ name: "X Leave", isPaid: true, annualAllowance: 1.5 }).success).toBe(false);
    expect(createLeaveTypeSchema.safeParse({ name: "X Leave", isPaid: true, annualAllowance: 400 }).success).toBe(false);
    expect(createLeaveTypeSchema.safeParse({ name: "X Leave", isPaid: true, code: "bad code" }).success).toBe(false);
  });
  it("rejects a per-request limit larger than the annual allowance", () => {
    expect(createLeaveTypeSchema.safeParse({ name: "Casual", isPaid: true, annualAllowance: 5, maxDaysPerRequest: 10 }).success).toBe(false);
    expect(leaveTypeConflicts({ annualAllowance: 10, maxDaysPerRequest: 5 })).toEqual({});
  });
  it("update schema ignores attempts to change the code", () => expect(updateLeaveTypeSchema.parse({ code: "NEW", isActive: false })).toEqual({ isActive: false }));
});

describe("holiday and allocation validation", () => {
  it("validates holidays", () => {
    expect(holidaySchema.safeParse({ name: "New Year", date: "2027-01-01" }).success).toBe(true);
    expect(holidaySchema.safeParse({ name: "Bad", date: "2027-02-30" }).success).toBe(false);
    expect(holidaySchema.safeParse({ name: "A", date: "2027-01-01" }).success).toBe(false);
  });
  it("allocation cannot go below approved days", () => { expect(allocationError(2, 3)).toMatch(/3 days already approved/); expect(allocationError(3, 3)).toBeNull(); expect(allocationError(null, 3)).toBeNull(); });
  it("balance update accepts null to reset and rejects negatives", () => {
    expect(balanceUpdateSchema.parse({ userId: "u1", leaveType: "ANNUAL", year: 2026, allocated: null }).allocated).toBeNull();
    expect(balanceUpdateSchema.safeParse({ userId: "u1", leaveType: "ANNUAL", year: 2026, allocated: -2 }).success).toBe(false);
  });
});

describe("leaveRequestSchema with configurable types", () => {
  const base = { startDate: "2026-12-01", endDate: "2026-12-02", reason: "Family function at home" };
  it("accepts custom leave type codes and normalizes case", () => expect(leaveRequestSchema.parse({ ...base, leaveType: "casual" }).leaveType).toBe("CASUAL"));
  it("still accepts the original codes", () => expect(leaveRequestSchema.safeParse({ ...base, leaveType: "ANNUAL" }).success).toBe(true));
  it("rejects missing type and ranges over a year", () => {
    expect(leaveRequestSchema.safeParse({ ...base, leaveType: "" }).success).toBe(false);
    expect(leaveRequestSchema.safeParse({ ...base, leaveType: "ANNUAL", endDate: "2028-01-01" }).success).toBe(false);
  });
});
