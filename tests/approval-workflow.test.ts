import { describe, expect, it } from "vitest";
import {
  approvalProgress, canCancel, canReview, canView, currentStage, nextStatusOnApprove, rejectCommentSchema, reviewBlocker, reviewCommentSchema, statusLabel,
} from "../lib/shared/approval";
import { summarizeBalance } from "../lib/shared/leave-policy";

const manager = { id: "m1", role: "MANAGER" };
const hr = { id: "h1", role: "HR" };
const admin = { id: "a1", role: "ADMIN" };
const employee = { id: "e1", role: "EMPLOYEE" };
const otherManager = { id: "m2", role: "MANAGER" };

const pendingWithManager = { userId: "e1", status: "PENDING", manager: { id: "m1", isActive: true } };
const pendingNoManager = { userId: "e1", status: "PENDING", manager: null };
const pendingInactiveManager = { userId: "e1", status: "PENDING", manager: { id: "m1", isActive: false } };
const managerApproved = { userId: "e1", status: "MANAGER_APPROVED", manager: { id: "m1", isActive: true } };

describe("routing", () => {
  it("sends a new request to the reporting manager first", () => expect(currentStage(pendingWithManager)).toBe("MANAGER"));
  it("goes straight to HR when there is no manager or the manager is inactive", () => {
    expect(currentStage(pendingNoManager)).toBe("HR");
    expect(currentStage(pendingInactiveManager)).toBe("HR");
  });
  it("moves to HR after manager approval", () => expect(currentStage(managerApproved)).toBe("HR"));
  it("has no stage once final", () => {
    for (const status of ["APPROVED", "REJECTED", "CANCELLED"]) expect(currentStage({ ...pendingWithManager, status })).toBeNull();
  });
});

describe("who can approve or reject", () => {
  it("only the assigned manager can act at the manager stage — HR and admins cannot bypass it", () => {
    expect(canReview(manager, pendingWithManager)).toBe(true);
    expect(canReview(otherManager, pendingWithManager)).toBe(false);
    expect(reviewBlocker(hr, pendingWithManager)).toMatch(/reporting manager/);
    expect(canReview(admin, pendingWithManager)).toBe(false);
  });
  it("HR and admins act at the HR stage; managers cannot", () => {
    expect(canReview(hr, managerApproved)).toBe(true);
    expect(canReview(admin, managerApproved)).toBe(true);
    expect(reviewBlocker(manager, managerApproved)).toMatch(/HR approval/);
    expect(canReview(hr, pendingNoManager)).toBe(true);
  });
  it("nobody can review their own request", () => {
    expect(reviewBlocker({ id: "h1", role: "HR" }, { userId: "h1", status: "PENDING", manager: null })).toMatch(/own leave request/);
  });
  it("finalised requests cannot be approved again", () => {
    expect(reviewBlocker(hr, { ...managerApproved, status: "APPROVED" })).toMatch(/already been finalised/);
    expect(reviewBlocker(hr, { ...managerApproved, status: "REJECTED" })).toMatch(/already been finalised/);
  });
  it("employees cannot review", () => expect(canReview(employee, { userId: "x", status: "MANAGER_APPROVED", manager: null })).toBe(false));
});

describe("status transitions", () => {
  it("manager approval → MANAGER_APPROVED, HR approval → APPROVED", () => {
    expect(nextStatusOnApprove(manager, pendingWithManager)).toBe("MANAGER_APPROVED");
    expect(nextStatusOnApprove(hr, managerApproved)).toBe("APPROVED");
    expect(nextStatusOnApprove(hr, pendingNoManager)).toBe("APPROVED");
  });
  it("a reporting manager who is HR/admin completes both stages", () => {
    expect(nextStatusOnApprove({ id: "h1", role: "HR" }, { userId: "e1", status: "PENDING", manager: { id: "h1", isActive: true } })).toBe("APPROVED");
  });
  it("no transition from a final state", () => expect(nextStatusOnApprove(hr, { ...managerApproved, status: "APPROVED" })).toBeNull());
});

describe("visibility and cancellation", () => {
  it("requester, their manager, HR and admins can view; other employees and managers cannot", () => {
    expect(canView(employee, pendingWithManager)).toBe(true);
    expect(canView(manager, pendingWithManager)).toBe(true);
    expect(canView(hr, pendingWithManager)).toBe(true);
    expect(canView(admin, pendingWithManager)).toBe(true);
    expect(canView(otherManager, pendingWithManager)).toBe(false);
    expect(canView({ id: "e2", role: "EMPLOYEE" }, pendingWithManager)).toBe(false);
  });
  it("only the requester can cancel, and only while in progress", () => {
    expect(canCancel("e1", { userId: "e1", status: "PENDING" })).toBe(true);
    expect(canCancel("e1", { userId: "e1", status: "MANAGER_APPROVED" })).toBe(true);
    expect(canCancel("e1", { userId: "e1", status: "APPROVED" })).toBe(false);
    expect(canCancel("m1", { userId: "e1", status: "PENDING" })).toBe(false);
  });
});

describe("comments", () => {
  it("rejection requires a meaningful comment", () => {
    expect(rejectCommentSchema.safeParse({ comment: "" }).success).toBe(false);
    expect(rejectCommentSchema.safeParse({ comment: "   no   " }).success).toBe(false);
    expect(rejectCommentSchema.safeParse({}).success).toBe(false);
    expect(rejectCommentSchema.parse({ comment: "  Team is short-staffed that week " }).comment).toBe("Team is short-staffed that week");
    expect(rejectCommentSchema.safeParse({ comment: "x".repeat(501) }).success).toBe(false);
  });
  it("approval comment is optional", () => {
    expect(reviewCommentSchema.safeParse({}).success).toBe(true);
    expect(reviewCommentSchema.safeParse({ comment: "Enjoy" }).success).toBe(true);
  });
});

describe("balances follow the approval stage", () => {
  const type = { code: "ANNUAL", name: "Annual Leave", isPaid: true, annualAllowance: 10 };
  const req = (status: string, days: number) => ({ leaveType: "ANNUAL", status, days, startDate: "2026-12-01", endDate: "2026-12-05" });
  it("manager-approved leave is reserved as pending, not deducted as used", () =>
    expect(summarizeBalance(type, undefined, [req("MANAGER_APPROVED", 3)])).toMatchObject({ used: 0, pending: 3, remaining: 7 }));
  it("only final approval deducts; rejected and cancelled release the days", () =>
    expect(summarizeBalance(type, undefined, [req("APPROVED", 2), req("REJECTED", 4), req("CANCELLED", 1)])).toMatchObject({ used: 2, pending: 0, remaining: 8 }));
  it("the same request is never counted twice", () =>
    expect(summarizeBalance(type, undefined, [req("APPROVED", 3)])).toMatchObject({ used: 3, pending: 0, remaining: 7 }));
});

describe("progress tracker and labels", () => {
  const base = { createdAt: "2026-11-20T10:00:00Z", user: { name: "Asha" } };
  it("shows the manager step as current for a new request", () => {
    const steps = approvalProgress({ ...base, status: "PENDING", routedToManager: true });
    expect(steps.map((s) => s.state)).toEqual(["done", "current", "waiting"]);
  });
  it("skips the manager step when there is no manager", () => {
    expect(approvalProgress({ ...base, status: "PENDING", routedToManager: false }).map((s) => s.state)).toEqual(["done", "skipped", "current"]);
  });
  it("records who approved each stage", () => {
    const steps = approvalProgress({ ...base, status: "APPROVED", routedToManager: true, managerApprover: { name: "Mia" }, managerApprovedAt: "2026-11-21T10:00:00Z", hrApprover: { name: "Hari" }, hrApprovedAt: "2026-11-22T10:00:00Z" });
    expect(steps.map((s) => [s.state, s.by])).toEqual([["done", "Asha"], ["done", "Mia"], ["done", "Hari"]]);
  });
  it("marks the stage that rejected", () => {
    const steps = approvalProgress({ ...base, status: "REJECTED", routedToManager: true, rejectedStage: "MANAGER", reviewer: { name: "Mia" }, rejectionComment: "Busy week" });
    expect(steps.map((s) => s.state)).toEqual(["done", "rejected", "skipped"]);
    expect(steps[1].note).toBe("Busy week");
  });
  it("labels pending requests by stage", () => {
    expect(statusLabel("PENDING", "MANAGER")).toBe("Pending manager");
    expect(statusLabel("PENDING", "HR")).toBe("Pending HR");
    expect(statusLabel("MANAGER_APPROVED")).toMatch(/awaiting HR/);
  });
});
