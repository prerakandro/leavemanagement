"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { Badge, Card, EmptyState, Skeleton } from "./ui/primitives";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { chargedDays } from "@/lib/shared/leave-policy";

type Leave = {
  id: string;
  leaveType: string;
  leaveTypeName?: string | null;
  days?: number | null;
  isPaid?: boolean | null;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
  reviewRemark?: string | null;
  reviewer?: { name: string } | null;
  reviewedAt?: string | null;
};

export default function LeaveHistory() {
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [selected, setSelected] = useState<Leave | null>(null);

  useEffect(() => {
    void fetch(`/api/leave-requests?status=${status.toLowerCase()}&page=${page}&pageSize=10`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setError(data.error || "Could not load leave history");
          return;
        }
        setLeaves(data.requests || []);
        setPageCount(data.pageCount || 1);
      })
      .catch(() => setError("Could not load leave history"))
      .finally(() => setLoading(false));
  }, [status, page]);

  const tabs = ["ALL", "PENDING", "APPROVED", "REJECTED"] as const;
  const days = (leave: Leave) => chargedDays(leave);
  const typeName = (leave: Leave) => leave.leaveTypeName || `${leave.leaveType} leave`;

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-slate-900">My leave history</h1><p className="mt-1 text-sm text-slate-500">View and track your leave requests.</p></div>
      <Card className="overflow-hidden">
        <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-4 py-3">
          {tabs.map((tab) => (
            <button key={tab} onClick={() => { setLoading(true); setError(""); setStatus(tab); setPage(1); }} className={`rounded-lg px-3 py-2 text-sm font-semibold ${status === tab ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {tab[0] + tab.slice(1).toLowerCase()}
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
                <TableHeader><TableRow><TableHead>Leave type</TableHead><TableHead>Dates</TableHead><TableHead>Days</TableHead><TableHead>Status</TableHead><TableHead>Admin remarks</TableHead></TableRow></TableHeader>
                <TableBody>
                  {leaves.map((leave) => (
                    <TableRow key={leave.id} onClick={() => setSelected(leave)} className="cursor-pointer">
                      <TableCell className="font-semibold">{typeName(leave)}{leave.isPaid === false && <span className="ml-1.5 text-xs font-medium text-slate-500">(unpaid)</span>}</TableCell>
                      <TableCell>{new Date(leave.startDate).toLocaleDateString()} – {new Date(leave.endDate).toLocaleDateString()}</TableCell>
                      <TableCell>{days(leave)}</TableCell>
                      <TableCell><Badge status={leave.status} /></TableCell>
                      <TableCell className="max-w-48 truncate text-slate-600">{leave.reviewRemark || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="divide-y divide-slate-100 md:hidden">
              {leaves.map((leave) => (
                <button key={leave.id} onClick={() => setSelected(leave)} className="w-full px-4 py-4 text-left">
                  <div className="flex items-center justify-between"><p className="font-semibold text-slate-900">{typeName(leave)}</p><Badge status={leave.status} /></div>
                  <p className="mt-1 text-sm text-slate-500">{new Date(leave.startDate).toLocaleDateString()} – {new Date(leave.endDate).toLocaleDateString()} · {days(leave)} days</p>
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

      {selected && (
        <>
          <button aria-label="Close details" onClick={() => setSelected(null)} className="fixed inset-0 z-40 animate-fade-in bg-slate-950/50" />
          <aside className="fixed bottom-0 right-0 top-0 z-50 w-full max-w-md animate-slide-in-right overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div><h2 className="text-lg font-bold text-slate-900">Leave details</h2><p className="text-sm text-slate-500">Request information</p></div>
              <button aria-label="Close drawer" onClick={() => setSelected(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">×</button>
            </div>
            <div className="mt-6 space-y-5">
              <div><p className="text-xs text-slate-500">Status</p><div className="mt-1"><Badge status={selected.status} /></div></div>
              <div><p className="text-xs text-slate-500">Leave type</p><p className="mt-1 font-semibold">{typeName(selected)}{selected.isPaid != null && <span className="ml-1.5 text-xs font-medium text-slate-500">({selected.isPaid ? "paid" : "unpaid"})</span>}</p></div>
              <div><p className="text-xs text-slate-500">Dates</p><p className="mt-1 font-semibold">{new Date(selected.startDate).toLocaleDateString()} – {new Date(selected.endDate).toLocaleDateString()}</p></div>
              <div><p className="text-xs text-slate-500">Reason</p><p className="mt-1 text-sm text-slate-700">{selected.reason}</p></div>
              <div><p className="text-xs text-slate-500">Admin remark</p><p className="mt-1 text-sm text-slate-700">{selected.reviewRemark || "—"}</p></div>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
