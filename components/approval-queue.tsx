"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Clock3, Inbox, Search, ShieldCheck, SlidersHorizontal, UserCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/form";
import { Avatar, Card, EmptyState, Skeleton } from "./ui/primitives";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { LeaveRequestDrawer, LeaveStatusBadge, ReviewDialog, formatDate, typeName, type LeaveRequestView } from "./leave-request-detail";

type Queue = "action" | "manager" | "hr" | "approved" | "rejected" | "cancelled" | "all";
type Counts = Record<Queue, number>;
const emptyCounts: Counts = { action: 0, manager: 0, hr: 0, approved: 0, rejected: 0, cancelled: 0, all: 0 };

/** Approval dashboard shared by managers (their direct reports), HR and admins (everyone). */
export default function ApprovalQueue({ isHr, title = "Leave approvals" }: { isHr: boolean; title?: string }) {
  const [queue, setQueue] = useState<Queue>("action");
  const [requests, setRequests] = useState<LeaveRequestView[]>([]);
  const [counts, setCounts] = useState<Counts>(emptyCounts);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [sort, setSort] = useState("oldest");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ request: LeaveRequestView; action: "approve" | "reject" } | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ queue, search, department, sort, page: String(page), pageSize: "10" });
    const res = await fetch(`/api/approvals?${params}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || "Could not load leave requests"); setLoading(false); return; }
    setRequests(data.requests); setCounts(data.counts); setPageCount(data.pageCount || 1); setLoading(false);
  }, [queue, search, department, sort, page]);

  useEffect(() => { const timer = setTimeout(() => void load(), search ? 300 : 0); return () => clearTimeout(timer); }, [load, search]);
  useEffect(() => {
    // Deep link from dashboards: ?request=<id> opens the detail drawer.
    const timer = setTimeout(() => { const id = new URLSearchParams(window.location.search).get("request"); if (id) setSelected(id); }, 0);
    if (!isHr) return () => clearTimeout(timer);
    let cancelled = false;
    void fetch("/api/departments", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => { if (!cancelled && d) setDepartments((d.departments || []).map((x: { id: string; name: string }) => ({ id: x.id, name: x.name }))); });
    return () => { cancelled = true; clearTimeout(timer); };
  }, [isHr]);

  const refresh = () => { void load(); };
  const tabs: Array<{ key: Queue; label: string }> = [
    { key: "action", label: "Awaiting me" }, { key: "manager", label: "Pending manager" }, { key: "hr", label: "Pending HR" },
    { key: "approved", label: "Approved" }, { key: "rejected", label: "Rejected" }, { key: "cancelled", label: "Cancelled" }, { key: "all", label: "All history" },
  ];
  const stats = [
    { key: "action" as const, label: "Awaiting your action", icon: UserCheck, color: "bg-indigo-50 text-indigo-600" },
    { key: "manager" as const, label: "Pending manager", icon: Clock3, color: "bg-amber-50 text-amber-600" },
    { key: "hr" as const, label: "Pending HR", icon: ShieldCheck, color: "bg-sky-50 text-sky-600" },
    { key: "approved" as const, label: "Approved", icon: CheckCircle2, color: "bg-green-50 text-green-600" },
    { key: "rejected" as const, label: "Rejected", icon: XCircle, color: "bg-red-50 text-red-600" },
  ];
  const choose = (key: Queue) => { setLoading(true); setQueue(key); setPage(1); };
  const actions = (r: LeaveRequestView) => r.canReview ? <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
    <Button variant="secondary" className="text-red-700" onClick={() => setQuick({ request: r, action: "reject" })}>Reject</Button>
    <Button className="bg-green-600 hover:bg-green-700 focus-visible:ring-green-600" onClick={() => setQuick({ request: r, action: "approve" })}>Approve</Button>
  </div> : <Button variant="ghost" onClick={(e) => { e.stopPropagation(); setSelected(r.id); }}>View</Button>;

  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold text-slate-900">{title}</h1><p className="mt-1 text-sm text-slate-500">{isHr ? "Review requests at the HR stage and track every request across the organisation." : "Review leave requests from employees who report to you."}</p></div>

    <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
      {stats.map(({ key, label, icon: Icon, color }) => <button key={key} onClick={() => choose(key)} className={`text-left ${key === "action" ? "col-span-2 lg:col-span-1" : ""}`}>
        <Card className={`h-full p-4 transition hover:-translate-y-0.5 hover:shadow-md sm:p-5 ${queue === key ? "ring-2 ring-indigo-500" : ""}`}>
          <div className="flex items-start justify-between gap-2"><div><p className="text-xs font-medium text-slate-500 sm:text-sm">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{counts[key]}</p></div><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon className="h-5 w-5" /></div></div>
        </Card>
      </button>)}
    </div>

    <Card>
      <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
        <div className="flex max-w-full gap-1 overflow-x-auto pb-1">{tabs.map((tab) => <button key={tab.key} onClick={() => choose(tab.key)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition ${queue === tab.key ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}>{tab.label}<span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs shadow-sm">{counts[tab.key]}</span></button>)}</div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto]">
          <div className="relative sm:col-span-2 lg:col-span-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input aria-label="Search requests" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search employee, ID or leave type…" className="pl-9" /></div>
          {isHr && <Select aria-label="Department filter" value={department} onChange={(e) => { setLoading(true); setDepartment(e.target.value); setPage(1); }}><option value="all">All departments</option><option value="none">No department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}
          <label className="relative"><span className="sr-only">Sort</span><SlidersHorizontal className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><select value={sort} onChange={(e) => { setLoading(true); setSort(e.target.value); }} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm outline-none focus:border-indigo-500"><option value="oldest">Oldest first</option><option value="newest">Newest first</option></select></label>
        </div>
      </div>

      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : requests.length === 0 ? <EmptyState title={queue === "action" ? "You're all caught up" : "No leave requests"} description={queue === "action" ? "There are no requests waiting for your decision." : "No requests match these filters."} icon={<Inbox className="h-10 w-10" />} />
        : <>
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[860px]">
              <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Leave</TableHead><TableHead>Dates</TableHead><TableHead>Days</TableHead><TableHead>Submitted</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{requests.map((r) => <TableRow key={r.id} onClick={() => setSelected(r.id)} className="cursor-pointer text-sm transition-colors hover:bg-slate-50">
                <TableCell><div className="flex items-center gap-3"><Avatar name={r.user.name} className="h-9 w-9" /><div className="min-w-0"><p className="font-semibold text-slate-900">{r.user.name}</p><p className="truncate text-xs text-slate-500">{r.user.department?.name || "No department"}{r.user.manager ? ` · Mgr: ${r.user.manager.name}` : ""}</p></div></div></TableCell>
                <TableCell className="font-medium text-slate-800">{typeName(r)}{r.isPaid === false && <span className="ml-1.5 text-xs font-medium text-slate-500">(unpaid)</span>}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{formatDate(r.startDate)} – {formatDate(r.endDate)}</TableCell>
                <TableCell>{r.days}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{formatDate(r.createdAt)}</TableCell>
                <TableCell><LeaveStatusBadge status={r.status} stage={r.stage} /></TableCell>
                <TableCell className="text-right">{actions(r)}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">{requests.map((r) => <div key={r.id} role="button" tabIndex={0} onClick={() => setSelected(r.id)} onKeyDown={(e) => { if (e.key === "Enter") setSelected(r.id); }} className="space-y-3 px-4 py-4">
            <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><Avatar name={r.user.name} className="h-9 w-9" /><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{r.user.name}</p><p className="truncate text-xs text-slate-500">{r.user.department?.name || "No department"}</p></div></div><LeaveStatusBadge status={r.status} stage={r.stage} /></div>
            <p className="text-sm text-slate-600"><span className="font-medium text-slate-800">{typeName(r)}</span> · {formatDate(r.startDate)} – {formatDate(r.endDate)} · {r.days} day{r.days === 1 ? "" : "s"}</p>
            {r.canReview && actions(r)}
          </div>)}</div>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-4 sm:px-5"><p className="text-sm text-slate-500">Page {page} of {pageCount}</p><div className="flex gap-2"><Button variant="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => { setLoading(true); setPage((v) => v - 1); }}><ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span></Button><Button variant="secondary" aria-label="Next page" disabled={page >= pageCount} onClick={() => { setLoading(true); setPage((v) => v + 1); }}><span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" /></Button></div></div>
        </>}
    </Card>

    {selected && <LeaveRequestDrawer id={selected} onClose={() => setSelected(null)} onChanged={refresh} />}
    {quick && <ReviewDialog request={quick.request} action={quick.action} onClose={() => setQuick(null)} onDone={() => { setQuick(null); refresh(); }} />}
  </div>;
}
