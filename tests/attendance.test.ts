import { describe, expect, it } from "vitest";
import {
  attendanceNoteSchema, attendanceSettingsSchema, canManageAttendance, checkInBlocker, checkOutBlocker, eachDay, formatDuration, isIsoDate, isLateCheckIn, isMonthKey,
  isTrackedRole, leaveDateSet, localDateTime, mergeSummaries, minutesToTime, monthRange, resolveDay, startOfLocalDay, statusAtCheckOut, summarizeDays, timeToMinutes, workedMinutesBetween,
} from "../lib/shared/attendance";

const rules = { timezone: "Asia/Kolkata", workStartMinutes: 540, lateGraceMinutes: 15, halfDayBelowMinutes: 240, trackingStartDate: "2026-11-02" };
const day = (overrides: Partial<Parameters<typeof resolveDay>[0]>) => resolveDay({ date: "2026-11-10", today: "2026-11-30", onLeave: false, isHoliday: false, startDate: "2026-11-02", ...overrides });

describe("company time", () => {
  it("uses the company timezone, not UTC, to decide the working day", () => {
    // 20:00 UTC on the 29th is already 01:30 on the 30th in India.
    expect(localDateTime(new Date("2026-11-29T20:00:00Z"), "Asia/Kolkata")).toEqual({ date: "2026-11-30", minutes: 90 });
    expect(localDateTime(new Date("2026-11-29T20:00:00Z"), "UTC")).toEqual({ date: "2026-11-29", minutes: 1200 });
  });
  it("finds the instant a local day starts", () => expect(startOfLocalDay("2026-11-30", "Asia/Kolkata").toISOString()).toBe("2026-11-29T18:30:00.000Z"));
  it("validates dates and months", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("30-11-2026")).toBe(false);
    expect(isMonthKey("2026-11")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(monthRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(eachDay("2026-11-29", "2026-12-01")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"]);
  });
  it("formats times and durations", () => {
    expect(minutesToTime(545)).toBe("09:05");
    expect(timeToMinutes("09:05")).toBe(545);
    expect(timeToMinutes("25:00")).toBeNull();
    expect(formatDuration(465)).toBe("7h 45m");
    expect(formatDuration(null)).toBe("—");
  });
});

describe("check-in and check-out rules", () => {
  it("marks a check-in late only after the grace period", () => {
    expect(isLateCheckIn(540, rules)).toBe(false);
    expect(isLateCheckIn(555, rules)).toBe(false);
    expect(isLateCheckIn(556, rules)).toBe(true);
  });
  it("allows one check-in per day", () => {
    expect(checkInBlocker(null)).toBeNull();
    expect(checkInBlocker({ checkIn: new Date(), checkOut: null })).toMatch(/already checked in/);
    expect(checkInBlocker({ checkIn: new Date(), checkOut: new Date() })).toMatch(/checked in and out/);
  });
  it("blocks check-out before check-in, twice, or earlier than the check-in time", () => {
    const checkIn = new Date("2026-11-30T04:00:00Z");
    expect(checkOutBlocker(null, new Date())).toMatch(/check in before/);
    expect(checkOutBlocker({ checkIn, checkOut: new Date("2026-11-30T12:00:00Z") }, new Date())).toMatch(/already checked out/);
    expect(checkOutBlocker({ checkIn, checkOut: null }, new Date("2026-11-30T03:00:00Z"))).toMatch(/before the check-in/);
    expect(checkOutBlocker({ checkIn, checkOut: null }, new Date("2026-11-30T12:00:00Z"))).toBeNull();
  });
  it("calculates working hours and the final status", () => {
    expect(workedMinutesBetween(new Date("2026-11-30T04:00:00Z"), new Date("2026-11-30T12:30:59Z"))).toBe(510);
    expect(statusAtCheckOut(false, 480, rules)).toBe("PRESENT");
    expect(statusAtCheckOut(true, 480, rules)).toBe("LATE");
    expect(statusAtCheckOut(false, 239, rules)).toBe("HALF_DAY");
    expect(statusAtCheckOut(true, 100, rules)).toBe("HALF_DAY");
    expect(statusAtCheckOut(false, 240, rules)).toBe("PRESENT");
  });
});

describe("day status", () => {
  it("a check-in record always wins", () => expect(day({ record: { status: "LATE" }, onLeave: true, isHoliday: true })).toBe("LATE"));
  it("approved leave is never absent", () => expect(day({ onLeave: true })).toBe("ON_LEAVE"));
  it("a past working day with no record is absent", () => expect(day({})).toBe("ABSENT"));
  it("today without a check-in is not yet absent", () => expect(day({ date: "2026-11-30" })).toBe("NOT_MARKED"));
  it("weekends and holidays are not working days, even during leave", () => {
    expect(day({ date: "2026-11-14" })).toBe("WEEKEND");
    expect(day({ isHoliday: true, onLeave: true })).toBe("HOLIDAY");
  });
  it("days before the employee started, future days and inactive employees are not tracked", () => {
    expect(day({ startDate: "2026-11-11" })).toBe("NOT_TRACKED");
    expect(day({ date: "2026-12-01" })).toBe("NOT_TRACKED");
    expect(day({ active: false })).toBe("NOT_TRACKED");
  });
});

describe("summaries", () => {
  const summary = summarizeDays([
    { status: "PRESENT", workedMinutes: 480 }, { status: "PRESENT", workedMinutes: 500 }, { status: "LATE", workedMinutes: 450 }, { status: "HALF_DAY", workedMinutes: 200 },
    { status: "ON_LEAVE" }, { status: "ABSENT" }, { status: "WEEKEND" }, { status: "HOLIDAY" }, { status: "NOT_TRACKED" }, { status: "NOT_MARKED" },
  ]);
  it("counts each working day exactly once", () => {
    expect(summary).toMatchObject({ workingDays: 7, present: 2, late: 1, halfDay: 1, onLeave: 1, absent: 1, notMarked: 1, workedMinutes: 1630 });
    expect(summary.present + summary.late + summary.halfDay + summary.onLeave + summary.absent + summary.notMarked).toBe(summary.workingDays);
  });
  it("leave and today's open day do not lower the attendance rate", () => expect(summary.attendanceRate).toBe(80));
  it("has no rate when nothing can be measured", () => expect(summarizeDays([{ status: "ON_LEAVE" }, { status: "WEEKEND" }]).attendanceRate).toBeNull());
  it("merges employees into a team total", () => {
    const total = mergeSummaries([summary, summarizeDays([{ status: "ABSENT" }, { status: "ABSENT" }, { status: "ABSENT" }])]);
    expect(total).toMatchObject({ workingDays: 10, absent: 4, present: 2 });
    expect(total.attendanceRate).toBe(50);
  });
  it("expands approved leave into dates inside the period only", () => {
    const dates = leaveDateSet([{ startDate: new Date("2026-10-30T00:00:00Z"), endDate: new Date("2026-11-03T00:00:00Z") }], "2026-11-01", "2026-11-30");
    expect([...dates]).toEqual(["2026-11-01", "2026-11-02", "2026-11-03"]);
  });
});

describe("permissions and validation", () => {
  it("tracks employees, managers and HR but not administrators", () => {
    expect(["EMPLOYEE", "MANAGER", "HR"].every(isTrackedRole)).toBe(true);
    expect(isTrackedRole("ADMIN")).toBe(false);
  });
  it("only HR and admins manage other people's attendance", () => {
    expect(canManageAttendance("HR")).toBe(true);
    expect(canManageAttendance("ADMIN")).toBe(true);
    expect(canManageAttendance("MANAGER")).toBe(false);
    expect(canManageAttendance("EMPLOYEE")).toBe(false);
  });
  it("validates notes and settings", () => {
    expect(attendanceNoteSchema.parse({ note: "  " }).note).toBeUndefined();
    expect(attendanceNoteSchema.safeParse({ note: "x".repeat(301) }).success).toBe(false);
    const valid = { timezone: "Asia/Kolkata", workStart: "09:30", lateGraceMinutes: "10", halfDayBelowHours: "4.5", trackingStartDate: "2026-11-30" };
    expect(attendanceSettingsSchema.parse(valid)).toMatchObject({ lateGraceMinutes: 10, halfDayBelowHours: 4.5 });
    expect(attendanceSettingsSchema.safeParse({ ...valid, timezone: "Mars/Olympus" }).success).toBe(false);
    expect(attendanceSettingsSchema.safeParse({ ...valid, workStart: "9am" }).success).toBe(false);
    expect(attendanceSettingsSchema.safeParse({ ...valid, lateGraceMinutes: -1 }).success).toBe(false);
    expect(attendanceSettingsSchema.safeParse({ ...valid, trackingStartDate: "2026-02-31" }).success).toBe(false);
  });
});
