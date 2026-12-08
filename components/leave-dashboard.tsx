"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CalendarCheck2, CalendarClock, CircleCheck, CircleX, Inbox, ListChecks, PartyPopper, Plus, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card, EmptyState, Skeleton } from "./ui/primitives";
import type { BalanceSummary } from "@/lib/shared/leave-policy";
import AttendanceWidget from "./attendance-widget";
import { TodayAttendanceCards } from "./attendance-ui";
import { LeaveRequestDrawer, LeaveStatusBadge, type LeaveRequestView } from "./leave-request-detail";

type Leave = Pick<LeaveRequestView, "id" | "leaveType" | "leaveTypeName" | "startDate" | "endDate" | "status" | "stage">;

export default function LeaveDashboard({ role }: { role: string }) {
  const isReviewer = role === "MANAGER" || role === "HR";
  const [awaiting, setAwaiting] = useState<{ count: number; requests: LeaveRequestView[] } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [loading, setLoading] = useState(true);
  const [balances, setBalances] = useState<BalanceSummary[]>([]);
  const [holidays, setHolidays] = useState<Array<{ id: string; name: string; date: string }>>([]);
  const year = new Date().getFullYear();

  useEffect(() => {
    void fetch("/api/leave-requests?page=1&pageSize=50", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          toast.error("Could not load your dashboard");
          return;
        }
        const data = await response.json();
        setLeaves(data.requests || []);
      })
      .finally(() => setLoading(false));
    if (isReviewer) void fetch("/api/approvals?queue=action&pageSize=3&sort=oldest", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => d && setAwaiting({ count: d.counts.action, requests: d.requests }));
    void fetch(`/api/leave-balances?year=${year}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => d && setBalances(d.balances));
    const today = new Date().toISOString().slice(0, 10);
    const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    void fetch(`/api/holidays?from=${today}&to=${nextYear}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => d && setHolidays(d.holidays.slice(0, 4)));
  }, [year, isReviewer]);

  const counts = {
    total: leaves.length,
    pending: leaves.filter((item) => item.status === "PENDING" || item.status === "MANAGER_APPROVED").length,
    approved: leaves.filter((item) => item.status === "APPROVED").length,
    rejected: leaves.filter((item) => item.status === "REJECTED").length,
  };

  const cards = [
    { label: "Total", value: counts.total, icon: CalendarClock, color: "bg-indigo-50 text-indigo-600" },
    { label: "In approval", value: counts.pending, icon: CalendarClock, color: "bg-amber-50 text-amber-600" },
    { label: "Approved", value: counts.approved, icon: CircleCheck, color: "bg-green-50 text-green-600" },
    { label: "Rejected", value: counts.rejected, icon: CircleX, color: "bg-red-50 text-red-600" },
  ];

  if (loading) {
    return (
      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28" /><Skeleton className="h-28" />
        <Skeleton className="h-28" /><Skeleton className="h-28" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Employee dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">Your leave overview and recent requests.</p>
        </div>
        <Link href="/dashboard/apply"><Button><Plus className="h-4 w-4" />Apply for leave</Button></Link>
      </div>

      <AttendanceWidget showHistoryLink />
      {role === "HR" && <TodayAttendanceCards href="/dashboard/hr-attendance" />}

      {awaiting && <Card className="animate-fade-in overflow-hidden border-indigo-200">
        <div className="flex flex-col gap-3 bg-indigo-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-600 text-white"><ListChecks className="h-5 w-5" /></div><div><p className="font-semibold text-slate-900">{awaiting.count === 0 ? "No requests awaiting your approval" : `${awaiting.count} request${awaiting.count === 1 ? "" : "s"} awaiting your approval`}</p><p className="text-xs text-slate-500">{role === "HR" ? "HR stage and your direct reports" : "From employees who report to you"}</p></div></div>
          <Link href="/dashboard/approvals" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-700">Open approvals<ArrowRight className="h-4 w-4" /></Link>
        </div>
        {awaiting.requests.length > 0 && <div className="divide-y divide-slate-100">{awaiting.requests.map((r) => <button key={r.id} onClick={() => setSelected(r.id)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{r.user.name}</p><p className="text-xs text-slate-500">{r.leaveTypeName || r.leaveType} · {r.days} day{r.days === 1 ? "" : "s"} · from {new Date(r.startDate).toLocaleDateString(undefined, { timeZone: "UTC" })}</p></div><LeaveStatusBadge status={r.status} stage={r.stage} /></button>)}</div>}
      </Card>}

      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="p-5">
            <div className="flex items-center justify-between">
              <div><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold text-slate-900">{value}</p></div>
              <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${color}`}><Icon className="h-5 w-5" /></div>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">My leave balance</h2><p className="text-xs text-slate-500">{year} · used includes approved leave, pending awaits approval</p></div><Wallet className="h-5 w-5 text-slate-400" /></div>
          {balances.length === 0 ? <p className="text-sm text-slate-500">No leave types are configured yet.</p> : (
            <div className="stagger grid gap-3 sm:grid-cols-2">
              {balances.map((b) => {
                const unlimited = b.allocated == null;
                const percent = unlimited || !b.allocated ? 0 : Math.min(100, Math.round(((b.used + b.pending) / b.allocated) * 100));
                return (
                  <div key={b.leaveType} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{b.name}</p><p className="text-xs text-slate-500">{b.isPaid ? "Paid" : "Unpaid"}</p></div>
                      <p className="text-right"><span className="text-2xl font-bold text-slate-900">{unlimited ? "∞" : b.remaining}</span>{!unlimited && <span className="text-xs text-slate-500"> / {b.allocated}</span>}<span className="block text-[11px] text-slate-500">remaining</span></p>
                    </div>
                    {!unlimited && <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full origin-left animate-grow-x rounded-full bg-indigo-500" style={{ width: `${percent}%` }} /></div>}
                    <p className="mt-2 text-xs text-slate-500">{b.used} used{b.pending ? ` · ${b.pending} pending` : ""}{unlimited ? " · no annual limit" : ""}</p>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Upcoming holidays</h2><Link href="/dashboard/holidays" className="text-sm font-semibold text-indigo-600">View all</Link></div>
          {holidays.length === 0 ? <div className="flex flex-col items-center py-6 text-center text-sm text-slate-500"><PartyPopper className="mb-2 h-8 w-8 text-slate-300" />No upcoming holidays</div> : (
            <ul className="stagger space-y-3">
              {holidays.map((h) => (
                <li key={h.id} className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-rose-50 text-rose-700"><span className="text-[10px] font-semibold uppercase leading-none">{new Date(`${h.date}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" })}</span><span className="text-sm font-bold leading-tight">{Number(h.date.slice(8, 10))}</span></div>
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{h.name}</p><p className="text-xs text-slate-500">{new Date(`${h.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "long", timeZone: "UTC" })}</p></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Recent requests</h2>
          <Link href="/dashboard/history" className="text-sm font-semibold text-indigo-600">View history</Link>
        </div>
        {leaves.length === 0 ? (
          <EmptyState title="No leave requests yet" description="Submit your first leave request to get started." icon={<Inbox className="h-10 w-10" />} />
        ) : (
          <div className="divide-y divide-slate-100">
            {leaves.slice(0, 5).map((leave) => (
              <button key={leave.id} onClick={() => setSelected(leave.id)} className="flex w-full flex-col gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><CalendarCheck2 className="h-5 w-5" /></div>
                  <div><p className="font-semibold text-slate-900">{leave.leaveTypeName || `${leave.leaveType} leave`}</p><p className="text-sm text-slate-500">{new Date(leave.startDate).toLocaleDateString()} – {new Date(leave.endDate).toLocaleDateString()}</p></div>
                </div>
                <LeaveStatusBadge status={leave.status} stage={leave.stage} />
              </button>
            ))}
          </div>
        )}
      </Card>
      {selected && <LeaveRequestDrawer id={selected} onClose={() => setSelected(null)} onChanged={() => window.location.reload()} />}
    </div>
  );
}
