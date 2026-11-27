import { z } from "zod";

/**
 * Leave approval workflow (Milestone 4).
 *
 *   Employee submits ─▶ PENDING ──(reporting manager approves)──▶ MANAGER_APPROVED ──(HR approves)──▶ APPROVED
 *                          │                                              │
 *                          └──────────── reject (comment required) ───────┴──▶ REJECTED
 *
 * - A PENDING request is at the MANAGER stage when the employee has an active reporting manager,
 *   otherwise it goes straight to the HR stage.
 * - HR stage can be acted on by HR users and admins.
 * - If the reporting manager is themselves HR or an admin, their approval completes both stages.
 * - Nobody can act on their own request. Approved / rejected / cancelled requests are final.
 * - Leave balance is only "used" once a request is APPROVED (final); in-progress requests are
 *   reserved as "pending" so they cannot be over-booked.
 */

export type Role = "ADMIN" | "MANAGER" | "EMPLOYEE" | "HR";
export type LeaveStatus = "PENDING" | "MANAGER_APPROVED" | "APPROVED" | "REJECTED" | "CANCELLED";
export type Stage = "MANAGER" | "HR";

export const IN_PROGRESS_STATUSES = ["PENDING", "MANAGER_APPROVED"] as const;
/** Statuses that count against an employee's balance (in progress = pending, APPROVED = used). */
export const BALANCE_STATUSES = ["PENDING", "MANAGER_APPROVED", "APPROVED"] as const;
export const FINAL_STATUSES = ["APPROVED", "REJECTED", "CANCELLED"] as const;

export const REVIEWER_ROLES: Role[] = ["MANAGER", "HR", "ADMIN"];
export const HR_ROLES: Role[] = ["HR", "ADMIN"];
/** Roles that may be picked as someone's reporting manager. */
export const MANAGER_CANDIDATE_ROLES: Role[] = ["MANAGER", "HR", "ADMIN"];

export const isHrRole = (role: string) => role === "HR" || role === "ADMIN";
export const isInProgress = (status: string) => status === "PENDING" || status === "MANAGER_APPROVED";

export type RoutingInfo = {
  userId: string;
  status: string;
  /** The requester's current reporting manager, if any. */
  manager: { id: string; isActive: boolean; role?: string } | null;
};

/** True when the requester has an active reporting manager who is not themselves. */
export function hasActiveManager(request: Pick<RoutingInfo, "userId" | "manager">) {
  return Boolean(request.manager && request.manager.isActive && request.manager.id !== request.userId);
}

/** Which stage is waiting for a decision, or null when the request is final. */
export function currentStage(request: RoutingInfo): Stage | null {
  if (request.status === "PENDING") return hasActiveManager(request) ? "MANAGER" : "HR";
  if (request.status === "MANAGER_APPROVED") return "HR";
  return null;
}

export type Actor = { id: string; role: string };

/** Returns null if `actor` may approve/reject the request right now, otherwise the reason they cannot. */
export function reviewBlocker(actor: Actor, request: RoutingInfo): string | null {
  const stage = currentStage(request);
  if (!stage) return "This leave request has already been finalised";
  if (actor.id === request.userId) return "You cannot review your own leave request";
  if (stage === "MANAGER") return request.manager?.id === actor.id ? null : "This request is waiting for the employee's reporting manager";
  return isHrRole(actor.role) ? null : "This request is waiting for HR approval";
}

export const canReview = (actor: Actor, request: RoutingInfo) => reviewBlocker(actor, request) === null;

/** Status after `actor` approves at the current stage. */
export function nextStatusOnApprove(actor: Actor, request: RoutingInfo): "MANAGER_APPROVED" | "APPROVED" | null {
  const stage = currentStage(request);
  if (!stage) return null;
  if (stage === "HR") return "APPROVED";
  // A reporting manager who is also HR/admin completes both stages in one decision.
  return isHrRole(actor.role) ? "APPROVED" : "MANAGER_APPROVED";
}

/** Who can see a request: the requester, their reporting manager, HR and admins. */
export function canView(actor: Actor, request: Pick<RoutingInfo, "userId" | "manager">) {
  return actor.id === request.userId || isHrRole(actor.role) || request.manager?.id === actor.id;
}

export const canCancel = (actorId: string, request: { userId: string; status: string }) => actorId === request.userId && isInProgress(request.status);

export const STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  MANAGER_APPROVED: "Manager approved",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

/** Human-readable status, including which stage a pending request is waiting on. */
export function statusLabel(status: string, stage?: Stage | null) {
  if (status === "PENDING") return stage === "HR" ? "Pending HR" : stage === "MANAGER" ? "Pending manager" : "Pending";
  if (status === "MANAGER_APPROVED") return "Manager approved · awaiting HR";
  return STATUS_LABELS[status] ?? status;
}

export const reviewCommentSchema = z.object({
  comment: z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().max(500, "Comment must be 500 characters or fewer").optional()),
});

export const rejectCommentSchema = z.object({
  comment: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.string({ message: "A rejection comment is required" }).min(5, "Please give a reason of at least 5 characters").max(500, "Comment must be 500 characters or fewer"),
  ),
});

/** Accepts the new `comment` field and the legacy `remark` field. */
export const commentFromBody = (body: unknown) => {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  return b.comment ?? b.remark;
};

export type StepState = "done" | "current" | "waiting" | "skipped" | "rejected" | "cancelled";
export type ApprovalStep = { key: "SUBMITTED" | Stage; label: string; state: StepState; by?: string | null; at?: string | Date | null; note?: string | null };

type ProgressInput = {
  status: string;
  createdAt: string | Date;
  user: { name: string };
  /** True when a PENDING request is currently routed to a reporting manager. */
  routedToManager: boolean;
  managerApprover?: { name: string } | null;
  managerApprovedAt?: string | Date | null;
  hrApprover?: { name: string } | null;
  hrApprovedAt?: string | Date | null;
  reviewer?: { name: string } | null;
  reviewedAt?: string | Date | null;
  rejectedStage?: Stage | null;
  rejectionComment?: string | null;
};

/** The three-step approval tracker shown to employees, managers and HR. */
export function approvalProgress(r: ProgressInput): ApprovalStep[] {
  const legacyDecision = !r.managerApprovedAt && !r.hrApprovedAt && !r.rejectedStage && (r.status === "APPROVED" || r.status === "REJECTED");
  const submitted: ApprovalStep = { key: "SUBMITTED", label: "Submitted", state: "done", by: r.user.name, at: r.createdAt };

  let manager: ApprovalStep;
  if (r.managerApprovedAt) manager = { key: "MANAGER", label: "Manager approval", state: "done", by: r.managerApprover?.name, at: r.managerApprovedAt };
  else if (r.status === "REJECTED" && r.rejectedStage === "MANAGER") manager = { key: "MANAGER", label: "Manager approval", state: "rejected", by: r.reviewer?.name, at: r.reviewedAt, note: r.rejectionComment };
  else if (r.status === "PENDING" && r.routedToManager) manager = { key: "MANAGER", label: "Manager approval", state: "current" };
  else if (r.status === "CANCELLED" && r.routedToManager) manager = { key: "MANAGER", label: "Manager approval", state: "cancelled" };
  else manager = { key: "MANAGER", label: "Manager approval", state: "skipped", note: legacyDecision ? "Single-step review (before the approval workflow)" : "No reporting manager assigned" };

  let hr: ApprovalStep;
  if (r.hrApprovedAt) hr = { key: "HR", label: "HR approval", state: "done", by: r.hrApprover?.name, at: r.hrApprovedAt };
  else if (r.status === "REJECTED" && r.rejectedStage !== "MANAGER") hr = { key: "HR", label: legacyDecision ? "Review" : "HR approval", state: "rejected", by: r.reviewer?.name, at: r.reviewedAt, note: r.rejectionComment };
  else if (r.status === "APPROVED") hr = { key: "HR", label: legacyDecision ? "Review" : "HR approval", state: "done", by: r.reviewer?.name, at: r.reviewedAt };
  else if (r.status === "MANAGER_APPROVED" || (r.status === "PENDING" && !r.routedToManager)) hr = { key: "HR", label: "HR approval", state: "current" };
  else if (r.status === "CANCELLED") hr = { key: "HR", label: "HR approval", state: "cancelled" };
  else hr = { key: "HR", label: "HR approval", state: r.status === "REJECTED" ? "skipped" : "waiting" };

  return [submitted, manager, hr];
}

export const EVENT_LABELS: Record<string, string> = {
  SUBMITTED: "Submitted the request",
  MANAGER_APPROVED: "Approved as reporting manager",
  HR_APPROVED: "Approved by HR (final)",
  APPROVED: "Approved",
  REJECTED: "Rejected the request",
  CANCELLED: "Cancelled the request",
};
