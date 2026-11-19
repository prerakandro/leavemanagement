"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarCheck2, CalendarClock, CircleCheck, CircleX, Inbox, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Badge, Card, EmptyState, Skeleton } from "./ui/primitives";

type Leave = {
  id: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  status: string;
};

export default function LeaveDashboard({ role: _role }: { role: string }) {
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [loading, setLoading] = useState(true);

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
  }, []);

  const counts = {
    total: leaves.length,
    pending: leaves.filter((item) => item.status === "PENDING").length,
    approved: leaves.filter((item) => item.status === "APPROVED").length,
    rejected: leaves.filter((item) => item.status === "REJECTED").length,
  };

  const cards = [
    { label: "Total", value: counts.total, icon: CalendarClock, color: "bg-indigo-50 text-indigo-600" },
    { label: "Pending", value: counts.pending, icon: CalendarClock, color: "bg-amber-50 text-amber-600" },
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
              <div key={leave.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><CalendarCheck2 className="h-5 w-5" /></div>
                  <div><p className="font-semibold text-slate-900">{leave.leaveType} leave</p><p className="text-sm text-slate-500">{new Date(leave.startDate).toLocaleDateString()} – {new Date(leave.endDate).toLocaleDateString()}</p></div>
                </div>
                <Badge status={leave.status} />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
