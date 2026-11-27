import { describe, expect, it } from "vitest";
import { createEmployeeSchema, departmentSchema, fieldErrors, nextEmployeeId, onboardingSteps, updateEmployeeSchema } from "../lib/shared/validation";

const valid = { name: "Asha Rao", email: "  Asha.Rao@Example.COM ", role: "EMPLOYEE" };

describe("createEmployeeSchema", () => {
  it("accepts minimal data and normalizes email", () => {
    const result = createEmployeeSchema.safeParse(valid);
    expect(result.success).toBe(true);
    expect(result.data?.email).toBe("asha.rao@example.com");
  });
  it("treats blank optional fields as null", () => {
    const result = createEmployeeSchema.parse({ ...valid, employeeId: " ", phone: "", designation: "", departmentId: "", joiningDate: "" });
    expect(result).toMatchObject({ employeeId: null, phone: null, designation: null, departmentId: null, joiningDate: null });
  });
  it("normalizes employee IDs to upper case", () => expect(createEmployeeSchema.parse({ ...valid, employeeId: " emp-0042 " }).employeeId).toBe("EMP-0042"));
  it("rejects invalid email, phone, employee ID and date", () => {
    const result = createEmployeeSchema.safeParse({ ...valid, email: "not-an-email", phone: "abc", employeeId: "!!", joiningDate: "2026-02-30" });
    expect(result.success).toBe(false);
    const errors = fieldErrors(result.error!.issues);
    expect(Object.keys(errors).sort()).toEqual(["email", "employeeId", "joiningDate", "phone"]);
  });
  it("requires name and email", () => {
    const errors = fieldErrors(createEmployeeSchema.safeParse({ role: "EMPLOYEE" }).error!.issues);
    expect(errors.name).toBeDefined(); expect(errors.email).toBeDefined();
  });
  it("accepts common phone formats", () => {
    for (const phone of ["+91 98765 43210", "(555) 123-4567", "0201234567"]) expect(createEmployeeSchema.safeParse({ ...valid, phone }).success).toBe(true);
  });
  it("rejects joining dates far in the future", () => expect(createEmployeeSchema.safeParse({ ...valid, joiningDate: "2999-01-01" }).success).toBe(false));
  it("accepts the approval-workflow roles and rejects unknown roles", () => {
    expect(createEmployeeSchema.safeParse({ ...valid, role: "MANAGER" }).success).toBe(true);
    expect(createEmployeeSchema.safeParse({ ...valid, role: "HR" }).success).toBe(true);
    expect(createEmployeeSchema.safeParse({ ...valid, role: "OWNER" }).success).toBe(false);
  });
  it("treats a blank reporting manager as none", () => expect(createEmployeeSchema.parse({ ...valid, managerId: "" }).managerId).toBeNull());
});

describe("updateEmployeeSchema", () => {
  it("leaves omitted fields undefined so they are not changed", () => {
    const result = updateEmployeeSchema.parse({ isActive: false });
    expect(result).toEqual({ isActive: false });
  });
  it("allows clearing a field with an empty string", () => expect(updateEmployeeSchema.parse({ departmentId: "" }).departmentId).toBeNull());
});

describe("departmentSchema", () => {
  it("trims names and nulls blank descriptions", () => expect(departmentSchema.parse({ name: "  Engineering ", description: "  " })).toEqual({ name: "Engineering", description: null }));
  it("rejects too-short names", () => expect(departmentSchema.safeParse({ name: "A" }).success).toBe(false));
});

describe("nextEmployeeId", () => {
  it("starts at EMP-0001", () => expect(nextEmployeeId([])).toBe("EMP-0001"));
  it("increments the highest sequential ID and ignores custom IDs", () => expect(nextEmployeeId(["EMP-0007", null, "HR-99", "EMP-0012", "EMP-ABC"])).toBe("EMP-0013"));
});

describe("onboardingSteps", () => {
  it("marks steps complete from the employee record", () => {
    const steps = onboardingSteps({ invitationPending: true, departmentId: "d1", designation: null, joiningDate: "2026-01-01", employeeId: "EMP-0001", phone: null });
    const done = Object.fromEntries(steps.map((s) => [s.key, s.done]));
    expect(done).toEqual({ record: true, employeeId: true, department: true, designation: false, joiningDate: true, phone: false, account: false });
  });
});
