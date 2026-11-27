import "server-only";
import { Prisma, type ApprovalStage, type LeaveEventAction, type LeaveStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { balanceFor } from "./leave-policy";
import { sendMail } from "@/lib/mail";
import { brandedLayout, detailRows, escapeHtml } from "@/lib/mail-templates";
import { chargedDays } from "@/lib/shared/leave-policy";
import {
  approvalProgress, canCancel, canReview, currentStage, hasActiveManager, isHrRole, nextStatusOnApprove, reviewBlocker,
  type Actor, type RoutingInfo,
} from "@/lib/shared/approval";

const person = { select: { id: true, name: true } } as const;

/** Everything needed to route, authorise and display a leave request. Never includes password hashes. */
export const requestInclude = {
  user: {
    select: {
      id: true, name: true, email: true, employeeId: true, designation: true, role: true,
      department: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true, isActive: true, role: true } },
    },
  },
  reviewer: person,
  managerApprover: person,
  hrApprover: person,
} satisfies Prisma.LeaveRequestInclude;

export type RequestRow = Prisma.LeaveRequestGetPayload<{ include: typeof requestInclude }>;

export const routing = (row: Pick<RequestRow, "userId" | "status"> & { user: { manager: RoutingInfo["manager"] } }): RoutingInfo =>
  ({ userId: row.userId, status: row.status, manager: row.user.manager });

/** Adds workflow fields (stage, permissions, progress tracker) for the given viewer. */
export function serializeRequest(row: RequestRow, actor: Actor) {
  const info = routing(row);
  const stage = currentStage(info);
  return {
    ...row,
    stage,
    days: chargedDays(row),
    canReview: canReview(actor, info),
    canCancel: canCancel(actor.id, row),
    reviewRemark: row.rejectionComment, // kept for older UI code
    progress: approvalProgress({ ...row, routedToManager: hasActiveManager(info) }),
  };
}

/** Which requests a reviewer may see. HR/admin see all; managers see their direct reports. */
export function visibleTo(actor: Actor): Prisma.LeaveRequestWhereInput {
  if (isHrRole(actor.role)) return {};
  return { user: { managerId: actor.id }, NOT: { userId: actor.id } };
}

const noActiveManager: Prisma.UserWhereInput = { OR: [{ managerId: null }, { manager: { isActive: false } }] };
const withActiveManager: Prisma.UserWhereInput = { managerId: { not: null }, manager: { isActive: true } };

/** Filters for the approval queues, expressed in the same terms as `currentStage`. */
export function queueWhere(queue: string, actor: Actor): Prisma.LeaveRequestWhereInput | null {
  switch (queue) {
    case "action": {
      const mine: Prisma.LeaveRequestWhereInput[] = [{ status: "PENDING", user: { managerId: actor.id, manager: { isActive: true } } }];
      if (isHrRole(actor.role)) mine.push({ status: "MANAGER_APPROVED" }, { status: "PENDING", user: noActiveManager });
      return { OR: mine, NOT: { userId: actor.id } };
    }
    case "manager": return { status: "PENDING", user: withActiveManager };
    case "hr": return { OR: [{ status: "MANAGER_APPROVED" }, { status: "PENDING", user: noActiveManager }] };
    case "approved": return { status: "APPROVED" };
    case "rejected": return { status: "REJECTED" };
    case "cancelled": return { status: "CANCELLED" };
    case "all": return {};
    default: return null;
  }
}

type Fail = { ok: false; status: number; error: string };
type Done = { ok: true; request: RequestRow; newStatus: LeaveStatus; emailSent: boolean };

const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

/** Serializable transaction so two reviewers (or two approvals touching the same balance) can't race. */
async function inTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | Fail> {
  try {
    return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2028")) {
      return fail(409, "This request was updated by someone else at the same time. Refresh and try again.");
    }
    throw error;
  }
}

async function record(tx: Prisma.TransactionClient, data: { requestId: string; actor: Actor & { name: string }; action: LeaveEventAction; stage: ApprovalStage | null; fromStatus: LeaveStatus | null; toStatus: LeaveStatus; comment?: string | null; at: Date }) {
  await tx.leaveRequestEvent.create({
    data: { requestId: data.requestId, actorId: data.actor.id, actorName: data.actor.name, action: data.action, stage: data.stage, fromStatus: data.fromStatus, toStatus: data.toStatus, comment: data.comment || null, createdAt: data.at },
  });
}

export async function approveRequest(actor: Actor & { name: string }, id: string, comment: string | undefined): Promise<Done | Fail> {
  const result = await inTransaction(async (tx) => {
    const found = await tx.leaveRequest.findUnique({ where: { id }, include: requestInclude });
    if (!found) return fail(404, "Leave request not found");
    const info = routing(found);
    const blocker = reviewBlocker(actor, info);
    if (blocker) return fail(currentStage(info) ? 403 : 409, blocker);
    const stage = currentStage(info)!;
    const newStatus = nextStatusOnApprove(actor, info)!;

    // Re-check the balance at every approval: allocations may have changed since submission.
    // Only other APPROVED requests are counted as used; this request is checked against what remains.
    const current = await balanceFor(found.userId, found.leaveType, found.startDate.getUTCFullYear(), tx, found.id);
    if (current && current.balance.allocated != null) {
      const days = chargedDays(found);
      const available = current.balance.allocated - current.balance.used;
      if (days > available) return fail(409, `Approving would exceed the employee's ${current.type.name} balance (${days} day(s) requested, ${Math.max(0, available)} available). Increase their allocation in Leave Balances or reject the request.`);
    }

    const now = new Date();
    const data: Prisma.LeaveRequestUncheckedUpdateManyInput = { status: newStatus };
    if (stage === "MANAGER") { data.managerApproverId = actor.id; data.managerApprovedAt = now; }
    if (newStatus === "APPROVED") { data.hrApproverId = actor.id; data.hrApprovedAt = now; data.reviewerId = actor.id; data.reviewedAt = now; }
    // Guard on the status we read so a request can never be approved twice.
    const updated = await tx.leaveRequest.updateMany({ where: { id, status: found.status }, data });
    if (updated.count !== 1) return fail(409, "This leave request was already reviewed");

    if (stage === "MANAGER") await record(tx, { requestId: id, actor, action: "MANAGER_APPROVED", stage: "MANAGER", fromStatus: found.status, toStatus: newStatus === "APPROVED" ? "MANAGER_APPROVED" : newStatus, comment, at: now });
    if (newStatus === "APPROVED") await record(tx, { requestId: id, actor, action: "HR_APPROVED", stage: "HR", fromStatus: stage === "MANAGER" ? "MANAGER_APPROVED" : found.status, toStatus: "APPROVED", comment: stage === "MANAGER" ? null : comment, at: new Date(now.getTime() + 1) });
    await tx.auditLog.create({ data: { userId: actor.id, action: "APPROVE", entity: "LeaveRequest", entityId: id, metadata: { stage, newStatus, ...(comment ? { remark: comment } : {}) } } });
    return { found, newStatus, stage };
  });
  if ("ok" in result) return result;
  const emailSent = await notifyEmployee(result.found, result.newStatus === "APPROVED" ? "approved" : "manager-approved", actor.name, comment);
  return { ok: true, request: result.found, newStatus: result.newStatus, emailSent };
}

export async function rejectRequest(actor: Actor & { name: string }, id: string, comment: string): Promise<Done | Fail> {
  const result = await inTransaction(async (tx) => {
    const found = await tx.leaveRequest.findUnique({ where: { id }, include: requestInclude });
    if (!found) return fail(404, "Leave request not found");
    const info = routing(found);
    const blocker = reviewBlocker(actor, info);
    if (blocker) return fail(currentStage(info) ? 403 : 409, blocker);
    const stage = currentStage(info)!;
    const now = new Date();
    // Rejection never touches balances: rejected requests are excluded from used and pending.
    const updated = await tx.leaveRequest.updateMany({
      where: { id, status: found.status },
      data: { status: "REJECTED", reviewerId: actor.id, reviewedAt: now, rejectionComment: comment, rejectedStage: stage },
    });
    if (updated.count !== 1) return fail(409, "This leave request was already reviewed");
    await record(tx, { requestId: id, actor, action: "REJECTED", stage, fromStatus: found.status, toStatus: "REJECTED", comment, at: now });
    await tx.auditLog.create({ data: { userId: actor.id, action: "REJECT", entity: "LeaveRequest", entityId: id, metadata: { stage, remark: comment } } });
    return { found, stage };
  });
  if ("ok" in result) return result;
  const emailSent = await notifyEmployee(result.found, "rejected", actor.name, comment);
  return { ok: true, request: result.found, newStatus: "REJECTED", emailSent };
}

export async function cancelRequest(actor: Actor & { name: string }, id: string, comment: string | undefined): Promise<Done | Fail> {
  const result = await inTransaction(async (tx) => {
    const found = await tx.leaveRequest.findUnique({ where: { id }, include: requestInclude });
    if (!found) return fail(404, "Leave request not found");
    if (found.userId !== actor.id) return fail(403, "You can only cancel your own leave requests");
    if (!canCancel(actor.id, found)) return fail(409, "Only requests that are still awaiting approval can be cancelled");
    const now = new Date();
    const updated = await tx.leaveRequest.updateMany({ where: { id, status: found.status }, data: { status: "CANCELLED" } });
    if (updated.count !== 1) return fail(409, "This leave request was already reviewed");
    await record(tx, { requestId: id, actor, action: "CANCELLED", stage: currentStage(routing(found)), fromStatus: found.status, toStatus: "CANCELLED", comment, at: now });
    await tx.auditLog.create({ data: { userId: actor.id, action: "CANCEL", entity: "LeaveRequest", entityId: id, metadata: comment ? { remark: comment } : undefined } });
    return { found };
  });
  if ("ok" in result) return result;
  return { ok: true, request: result.found, newStatus: "CANCELLED", emailSent: false };
}

/** Emails the employee about a decision. Delivery failures never undo the decision. */
async function notifyEmployee(found: RequestRow, kind: "approved" | "manager-approved" | "rejected", actorName: string, comment: string | undefined) {
  try {
    const days = chargedDays(found);
    const typeName = found.leaveTypeName || `${found.leaveType} leave`;
    const format = (date: Date) => date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
    const dates = `${format(found.startDate)} – ${format(found.endDate)}`;
    const copy = {
      approved: { title: "Leave request approved", subject: "Your leave request was approved", line: "your leave request has been approved.", who: "Approved by" },
      "manager-approved": { title: "Approved by your manager", subject: "Your leave request was approved by your manager", line: "your manager approved your leave request. It is now awaiting HR approval.", who: "Manager" },
      rejected: { title: "Leave request rejected", subject: "Your leave request was rejected", line: "your leave request has been rejected.", who: "Reviewer" },
    }[kind];
    const rows: Array<[string, string]> = [["Leave type", typeName], ["Dates", dates], ["Days", String(days)], [copy.who, actorName]];
    if (comment) rows.push([kind === "rejected" ? "Rejection reason" : "Comment", comment]);
    const body = `<p>Hello ${escapeHtml(found.user.name)}, ${escapeHtml(copy.line)}</p>${detailRows(rows)}`;
    const template = brandedLayout(copy.title, body, `Hello ${found.user.name}, ${copy.line} ${typeName}, ${dates}.${comment ? ` ${kind === "rejected" ? "Reason" : "Comment"}: ${comment}` : ""}`);
    await sendMail({ to: found.user.email, subject: copy.subject, ...template });
    return true;
  } catch {
    return false;
  }
}
