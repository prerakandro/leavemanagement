"use client";
import { useCallback, useEffect, useState } from "react";
import { Ban, Building2, CalendarDays, Check, CheckCircle2, Circle, CircleDashed, Clock3, Hash, Mail, MessageSquareText, MinusCircle, Send, UserRound, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Textarea } from "./ui/form";
import { Avatar, Badge, Skeleton } from "./ui/primitives";
import { Drawer, FormAlert, Modal } from "./ui/overlay";
import { EVENT_LABELS, type ApprovalStep, type Stage } from "@/lib/shared/approval";
import type { BalanceSummary } from "@/lib/shared/leave-policy";

type Person = { id: string; name: string } | null;
export type LeaveEvent = { id: string; action: string; stage: Stage | null; fromStatus: string | null; toStatus: string; comment: string | null; actorName: string; createdAt: string };
export type LeaveRequestView = {
  id: string; leaveType: string; leaveTypeName?: string | null; days: number; isPaid?: boolean | null;
  startDate: string; endDate: string; reason: string; status: string; stage: Stage | null; createdAt: string;
  reviewedAt?: string | null; rejectionComment?: string | null; rejectedStage?: Stage | null;
  user: { id: string; name: string; email: string; employeeId?: string | null; designation?: string | null; role?: string; department?: { id: string; name: string } | null; manager?: { id: string; name: string; isActive: boolean } | null };
  reviewer?: Person; managerApprover?: Person; managerApprovedAt?: string | null; hrApprover?: Person; hrApprovedAt?: string | null;
  canReview: boolean; canCancel: boolean; progress: ApprovalStep[];
  events?: LeaveEvent[]; balance?: BalanceSummary | null;
};

export const formatDate = (value: string) => new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
export const formatDateTime = (value: string | Date) => new Date(value).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const typeName = (r: { leaveTypeName?: string | null; leaveType: string }) => r.leaveTypeName || `${r.leaveType} leave`;

/** Status badge that also says which stage a pending request is waiting on. */
export function LeaveStatusBadge({ status, stage }: { status: string; stage?: Stage | null }) {
  const label = status === "PENDING" ? (stage === "HR" ? "Pending HR" : stage === "MANAGER" ? "Pending manager" : "Pending") : status === "MANAGER_APPROVED" ? "Manager approved" : undefined;
  return <Badge status={status} label={label} />;
}

const stepStyles: Record<string, { icon: typeof Check; ring: string; text: string }> = {
  done: { icon: Check, ring: "bg-green-600 text-white", text: "Approved" },
  current: { icon: Clock3, ring: "bg-amber-500 text-white animate-pulse", text: "Awaiting decision" },
  waiting: { icon: Circle, ring: "bg-slate-200 text-slate-500", text: "Not started" },
  skipped: { icon: MinusCircle, ring: "bg-slate-100 text-slate-400", text: "Not required" },
  rejected: { icon: X, ring: "bg-red-600 text-white", text: "Rejected" },
  cancelled: { icon: Ban, ring: "bg-slate-300 text-slate-600", text: "Cancelled" },
};

/** Submitted → Manager → HR tracker. Horizontal on wide screens, vertical on phones. */
export function ApprovalTracker({ steps }: { steps: ApprovalStep[] }) {
  return <ol className="grid gap-3 sm:grid-cols-3">
    {steps.map((step, index) => {
      const style = step.key === "SUBMITTED" ? { ...stepStyles.done, text: "Submitted" } : stepStyles[step.state];
      const Icon = style.icon;
      return <li key={step.key} className="relative flex gap-3 sm:flex-col sm:gap-2">
        {index < steps.length - 1 && <span aria-hidden className="absolute left-4 top-9 h-[calc(100%-1.5rem)] w-px bg-slate-200 sm:left-9 sm:top-4 sm:h-px sm:w-[calc(100%-1.5rem)]" />}
        <span className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${style.ring}`}><Icon className="h-4 w-4" /></span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">{step.label}</p>
          <p className={`text-xs font-medium ${step.state === "rejected" ? "text-red-600" : step.state === "current" ? "text-amber-700" : step.state === "done" ? "text-green-700" : "text-slate-500"}`}>{style.text}</p>
          {step.by && <p className="truncate text-xs text-slate-600">{step.by}</p>}
          {step.at && <p className="text-[11px] text-slate-400">{formatDateTime(step.at)}</p>}
          {step.note && step.state === "skipped" && <p className="text-[11px] text-slate-400">{step.note}</p>}
        </div>
      </li>;
    })}
  </ol>;
}

const eventIcon: Record<string, { icon: typeof Send; color: string }> = {
  SUBMITTED: { icon: Send, color: "bg-indigo-100 text-indigo-700" },
  MANAGER_APPROVED: { icon: CheckCircle2, color: "bg-sky-100 text-sky-700" },
  HR_APPROVED: { icon: CheckCircle2, color: "bg-green-100 text-green-700" },
  APPROVED: { icon: CheckCircle2, color: "bg-green-100 text-green-700" },
  REJECTED: { icon: XCircle, color: "bg-red-100 text-red-700" },
  CANCELLED: { icon: Ban, color: "bg-slate-200 text-slate-600" },
};

/** Persistent, append-only request history. */
export function HistoryTimeline({ events }: { events: LeaveEvent[] }) {
  if (events.length === 0) return <p className="text-sm text-slate-500">No history recorded.</p>;
  return <ol className="stagger relative space-y-4 before:absolute before:bottom-2 before:left-4 before:top-2 before:w-px before:bg-slate-200">
    {events.map((event) => {
      const { icon: Icon, color } = eventIcon[event.action] ?? eventIcon.SUBMITTED;
      return <li key={event.id} className="relative flex gap-3">
        <span className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white ${color}`}><Icon className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm text-slate-900"><span className="font-semibold">{event.actorName}</span> <span className="text-slate-600">{(EVENT_LABELS[event.action] ?? event.action).toLowerCase()}</span></p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <time dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
            {event.stage && <span>· {event.stage === "MANAGER" ? "Manager stage" : "HR stage"}</span>}
            {event.fromStatus && event.fromStatus !== event.toStatus && <span className="inline-flex items-center gap-1">· <Badge status={event.fromStatus} /> → <Badge status={event.toStatus} /></span>}
          </div>
          {event.comment && <p className={`mt-2 rounded-lg border px-3 py-2 text-sm ${event.action === "REJECTED" ? "border-red-200 bg-red-50 text-red-800" : "border-slate-200 bg-slate-50 text-slate-700"}`}><MessageSquareText className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" />{event.comment}</p>}
        </div>
      </li>;
    })}
  </ol>;
}

type ReviewAction = "approve" | "reject" | "cancel";

/** Confirmation dialog for approve / reject / cancel. Rejection requires a comment. */
export function ReviewDialog({ request, action, onClose, onDone }: { request: Pick<LeaveRequestView, "id" | "stage" | "user" | "leaveType" | "leaveTypeName" | "days">; action: ReviewAction; onClose: () => void; onDone: (status: string) => void }) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = comment.trim();
  const finalStep = request.stage === "HR";
  const copy = {
    approve: { title: finalStep ? "Give final approval?" : "Approve as reporting manager?", description: finalStep ? `${request.user.name}'s ${typeName(request)} (${request.days} day${request.days === 1 ? "" : "s"}) will be approved and deducted from their balance.` : `${request.user.name}'s request moves to HR for final approval.`, button: "Approve", label: "Comment (optional)" },
    reject: { title: "Reject leave request?", description: `${request.user.name} will see your comment. Rejected leave is never deducted from the balance.`, button: "Reject request", label: "Rejection comment *" },
    cancel: { title: "Cancel this leave request?", description: "The request is withdrawn and the reserved days are released. This cannot be undone.", button: "Cancel request", label: "Reason (optional)" },
  }[action];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (action === "reject" && trimmed.length < 5) { setError("Please give a reason of at least 5 characters"); return; }
    setSaving(true); setError("");
    const res = await fetch(`/api/leave-requests/${request.id}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comment: trimmed || undefined }) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setError(data.error || "Action failed"); return; }
    const done = action === "approve" ? (data.status === "APPROVED" ? "Leave request approved" : "Approved — sent to HR for final approval") : action === "reject" ? "Leave request rejected" : "Leave request cancelled";
    if (data.emailSent === false && action !== "cancel") toast.warning(`${done}, but the email could not be sent`); else toast.success(done);
    onDone(data.status);
  }

  return <Modal title={copy.title} description={copy.description} onClose={onClose}>
    <form onSubmit={submit} noValidate className="mt-4 space-y-2">
      <Textarea label={copy.label} value={comment} onChange={(e) => { setComment(e.target.value); if (error) setError(""); }} maxLength={500} autoFocus={action === "reject"}
        placeholder={action === "reject" ? "Explain why this request is being rejected" : "Add a note"} error={action === "reject" && error && trimmed.length < 5 ? error : undefined} aria-required={action === "reject"} />
      <p className="text-right text-xs text-slate-500">{comment.length}/500{action === "reject" ? " · minimum 5" : ""}</p>
      {!(action === "reject" && trimmed.length < 5) && <FormAlert message={error} />}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>Back</Button>
        <Button type="submit" loading={saving} variant={action === "approve" ? "primary" : "danger"} className={action === "approve" ? "bg-green-600 hover:bg-green-700 focus-visible:ring-green-600" : ""}>{copy.button}</Button>
      </div>
    </form>
  </Modal>;
}

/** Leave request detail drawer: employee, leave, balance, approval tracker, history and actions. */
export function LeaveRequestDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged?: () => void }) {
  const [request, setRequest] = useState<LeaveRequestView | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<ReviewAction | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/leave-requests/${id}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || "Could not load the request"); return; }
    setRequest(data.request);
  }, [id]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);

  const r = request;
  const footer = r && (r.canReview || r.canCancel) ? <>
    {r.canCancel && <Button variant="secondary" className="flex-1" onClick={() => setAction("cancel")}><Ban className="h-4 w-4" />Cancel request</Button>}
    {r.canReview && <>
      <Button variant="secondary" className="flex-1 text-red-700" onClick={() => setAction("reject")}><XCircle className="h-4 w-4" />Reject</Button>
      <Button className="flex-1 bg-green-600 hover:bg-green-700 focus-visible:ring-green-600" onClick={() => setAction("approve")}><CheckCircle2 className="h-4 w-4" />{r.stage === "HR" ? "Final approve" : "Approve"}</Button>
    </>}
  </> : undefined;

  return <>
    <Drawer eyebrow="Leave request" title={r ? typeName(r) : "Loading…"} onClose={onClose} footer={footer}>
      {error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : !r ? <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-28" /><Skeleton className="h-40" /></div> : <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2"><LeaveStatusBadge status={r.status} stage={r.stage} />{r.isPaid != null && <Badge status={r.isPaid ? "PAID" : "UNPAID"} label={r.isPaid ? "Paid" : "Unpaid"} />}{r.canReview && <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">Awaiting your decision</span>}</div>

        {r.status === "REJECTED" && r.rejectionComment && <div className="animate-fade-in rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-red-700">Rejection reason{r.rejectedStage ? ` · ${r.rejectedStage === "MANAGER" ? "manager" : "HR"}` : ""}</p>
          <p className="mt-1 text-sm text-red-900">{r.rejectionComment}</p>
          {r.reviewer && <p className="mt-2 text-xs text-red-700">— {r.reviewer.name}{r.reviewedAt ? `, ${formatDateTime(r.reviewedAt)}` : ""}</p>}
        </div>}

        <section className="flex items-start gap-3">
          <Avatar name={r.user.name} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">{r.user.name}</p>
            <dl className="mt-1 grid gap-1 text-xs text-slate-600">
              <div className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 text-slate-400" /><dd className="truncate">{r.user.email}</dd></div>
              {r.user.employeeId && <div className="flex items-center gap-1.5"><Hash className="h-3.5 w-3.5 text-slate-400" /><dd>{r.user.employeeId}{r.user.designation ? ` · ${r.user.designation}` : ""}</dd></div>}
              <div className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-slate-400" /><dd>{r.user.department?.name || "No department"}</dd></div>
              <div className="flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5 text-slate-400" /><dd>Reports to {r.user.manager ? `${r.user.manager.name}${r.user.manager.isActive ? "" : " (inactive)"}` : "no one (goes straight to HR)"}</dd></div>
            </dl>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
          <div><p className="text-xs text-slate-500">From</p><p className="mt-1 font-semibold">{formatDate(r.startDate)}</p></div>
          <div><p className="text-xs text-slate-500">To</p><p className="mt-1 font-semibold">{formatDate(r.endDate)}</p></div>
          <div><p className="text-xs text-slate-500">Leave days</p><p className="mt-1 font-semibold">{r.days} working day{r.days === 1 ? "" : "s"}</p></div>
          <div><p className="text-xs text-slate-500">Submitted</p><p className="mt-1 font-semibold">{formatDate(r.createdAt)}</p></div>
          {r.balance && <div className="col-span-2 border-t border-slate-200 pt-3"><p className="text-xs text-slate-500">{new Date(r.startDate).getUTCFullYear()} {r.balance.name} balance (excluding this request)</p><p className="mt-1 font-semibold">{r.balance.allocated == null ? "No annual limit" : `${r.balance.allocated - r.balance.used} of ${r.balance.allocated} days available`}<span className="font-normal text-slate-500">{r.balance.used ? ` · ${r.balance.used} used` : ""}{r.balance.pending ? ` · ${r.balance.pending} pending` : ""}</span></p>{r.balance.allocated != null && r.days > r.balance.allocated - r.balance.used && <p className="mt-1 text-xs font-medium text-red-600">Approving would exceed the available balance.</p>}</div>}
        </section>

        <section><h3 className="text-sm font-semibold text-slate-900">Reason</h3><p className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-200 p-3 text-sm text-slate-700">{r.reason}</p></section>

        <section><h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900"><CircleDashed className="h-4 w-4 text-slate-400" />Approval progress</h3><ApprovalTracker steps={r.progress} /></section>

        <section><h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarDays className="h-4 w-4 text-slate-400" />Request history</h3><HistoryTimeline events={r.events ?? []} /></section>
      </div>}
    </Drawer>
    {r && action && <ReviewDialog request={r} action={action} onClose={() => setAction(null)} onDone={() => { setAction(null); void load(); onChanged?.(); }} />}
  </>;
}
