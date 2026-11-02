import { describe, expect, it } from "vitest";
import { leaveRequestSchema, loginSchema, normalizeEmail, countLeaveDays, hasDateOverlap, isValidPassword, canTransitionLeaveStatus, canSelfChange, isPasswordTokenValid } from "../lib/shared/validation";

describe("validation", () => {
  it("normalizes email", () => expect(normalizeEmail("  Test@Example.COM ")).toBe("test@example.com"));
  it("validates login", () => expect(loginSchema.safeParse({ email: "Test@Example.COM", password: "password1" }).success).toBe(true));
  it("rejects reversed leave dates", () => {
    const result = leaveRequestSchema.safeParse({ leaveType: "ANNUAL", startDate: "2026-10-20", endDate: "2026-10-19", reason: "Family trip" });
    expect(result.success).toBe(false);
  });
  it("counts inclusive leave days", () => expect(countLeaveDays("2026-11-02", "2026-11-04")).toBe(3));
  it("detects overlapping leave ranges", () => expect(hasDateOverlap(new Date("2026-11-02"), new Date("2026-11-05"), new Date("2026-11-05"), new Date("2026-11-08"))).toBe(true));
  it("allows only pending leave status transitions", () => { expect(canTransitionLeaveStatus("PENDING", "APPROVED")).toBe(true); expect(canTransitionLeaveStatus("APPROVED", "REJECTED")).toBe(false); });
  it("blocks self account actions", () => { expect(canSelfChange("1", "1", "DELETE")).toBe(false); expect(canSelfChange("2", "1", "DEACTIVATE")).toBe(true); });
  it("validates password and token expiry/reuse", () => { expect(isValidPassword("Password1")).toBe(true); expect(isValidPassword("password")).toBe(false); const now=new Date("2026-11-02T00:00:00Z"); expect(isPasswordTokenValid(new Date("2026-11-03T00:00:00Z"), null, now)).toBe(true); expect(isPasswordTokenValid(new Date("2026-11-03T00:00:00Z"), now, now)).toBe(false); });
});
