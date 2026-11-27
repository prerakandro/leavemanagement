"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { Card, EmptyState, Skeleton } from "./ui/primitives";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { LeaveRequestDrawer, LeaveStatusBadge, formatDate, typeName, type LeaveRequestView } from "./leave-request-detail";

/** Where the request is in the workflow, in plain words. */
function stageText(r: LeaveRequestView) {
  if (r.status === "PENDING") return r.stage === "MANAGER" ? `Waiting for ${r.user.manager?.name || "your manager"}` : "Waiting for HR";
  if (r.status === "MANAGER_APPROVED") return `Approved by ${r.managerApprover?.name || "manager"} · waiting for HR`;
  if (r.status === "APPROVED") return r.hrApprover ? `Final approval by ${r.hrApprover.name}` : r.reviewer ? `Approved by ${r.reviewer.name}` : "Approved";
  if (r.status === "REJECTED") return `Rejected${r.rejectedStage ? ` at ${r.rejectedStage === "MANAGER" ? "manager" : "HR"} stage` : ""}${r.reviewer ? ` by ${r.reviewer.name}` : ""}`;
  return "Cancelled by you";
}

export default function LeaveHistory() {
  const [leaves, setLeaves] = useState<LeaveRequestView[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/leave-requests?status=${status.toLowerCase()}&page=${page}&pageSize=10`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setError(data.error || "Could not load leave history"); return; }
      setLeaves(data.requests || []); setCounts(data.statusCounts || {}); setPageCount(data.pageCount || 1);
    } catch { setError("Could not load leave history"); } finally { setLoading(false); }
  }, [status, page]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);

  const tabs = [
    { key: "ALL", label: "All", count: counts.ALL }, { key: "PENDING", label: "In progress", count: counts.IN_PROGRESS },
    { key: "APPROVED", label: "Approved", count: counts.APPROVED }, { key: "REJECTED", label: "Rejected", count: counts.REJECTED }, { key: "CANCELLED", label: "Cancelled", count: counts.CANCELLED },
  ];

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-slate-900">My leave history</h1><p className="mt-1 text-sm text-slate-500">Track each request through manager and HR approval.</p></div>
      <Card className="overflow-hidden">
        <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-4 py-3">
          {tabs.map((tab) => (
            <button key={tab.key} onClick={() => { setLoading(true); setError(""); setStatus(tab.key); setPage(1); }} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition ${status === tab.key ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {tab.label}{tab.count != null && <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${status === tab.key ? "bg-white/20" : "bg-slate-100"}`}>{tab.count}</span>}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3 p-5"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        ) : error ? (
          <EmptyState title="History unavailable" description={error} />
        ) : leaves.length === 0 ? (
          <EmptyState title="No leave requests" description="There are no requests matching this filter." icon={<Inbox className="h-10 w-10" />} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader><TableRow><TableHead>Leave type</TableHead><TableHead>Dates</TableHead><TableHead>Days</TableHead><TableHead>Status</TableHead><TableHead>Approval stage</TableHead><TableHead>Comment</TableHead></TableRow></TableHeader>
                <TableBody>
                  {leaves.map((leave) => (
                    <TableRow key={leave.id} onClick={() => setSelected(leave.id)} className="cursor-pointer transition-colors hover:bg-slate-50">
                      <TableCell className="font-semibold">{typeName(leave)}{leave.isPaid === false && <span className="ml-1.5 text-xs font-medium text-slate-500">(unpaid)</span>}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(leave.startDate)} – {formatDate(leave.endDate)}</TableCell>
                      <TableCell>{leave.days}</TableCell>
                      <TableCell><LeaveStatusBadge status={leave.status} stage={leave.stage} /></TableCell>
                      <TableCell className="max-w-56 text-sm text-slate-600">{stageText(leave)}</TableCell>
                      <TableCell className={`max-w-48 truncate text-sm ${leave.rejectionComment ? "text-red-700" : "text-slate-400"}`}>{leave.rejectionComment || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="divide-y divide-slate-100 md:hidden">
              {leaves.map((leave) => (
                <button key={leave.id} onClick={() => setSelected(leave.id)} className="w-full px-4 py-4 text-left">
                  <div className="flex items-center justify-between gap-3"><p className="font-semibold text-slate-900">{typeName(leave)}</p><LeaveStatusBadge status={leave.status} stage={leave.stage} /></div>
                  <p className="mt-1 text-sm text-slate-500">{formatDate(leave.startDate)} – {formatDate(leave.endDate)} · {leave.days} day{leave.days === 1 ? "" : "s"}</p>
                  <p className="mt-1 text-xs text-slate-500">{stageText(leave)}</p>
                  {leave.rejectionComment && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{leave.rejectionComment}</p>}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-4">
              <p className="text-sm text-slate-500">Page {page} of {pageCount}</p>
              <div className="flex gap-2">
                <Button variant="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => { setLoading(true); setPage((value) => value - 1); }}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="secondary" aria-label="Next page" disabled={page >= pageCount} onClick={() => { setLoading(true); setPage((value) => value + 1); }}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {selected && <LeaveRequestDrawer id={selected} onClose={() => setSelected(null)} onChanged={() => void load()} />}
    </div>
  );
}
