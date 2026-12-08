"use client";
import { useCallback, useEffect, useState } from "react";
import { CalendarOff, FilterX } from "lucide-react";
import { Button } from "./ui/button";
import { Card, EmptyState, Skeleton } from "./ui/primitives";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { AttendanceBadge, ExportButtons, Pagination, StatTile, inputClass } from "./attendance-ui";
import { formatClock, formatDay, formatDuration, type AttendanceSummary, type DayStatus } from "@/lib/shared/attendance";

type Day = { date: string; status: DayStatus; checkIn: string | null; checkOut: string | null; workedMinutes: number | null; isLate: boolean; note: string | null };
type Data = { from: string; to: string; today: string; timezone: string; summary: AttendanceSummary; days: Day[]; total: number; pageCount: number };

const STATUS_OPTIONS = [["ALL", "All statuses"], ["PRESENT", "Present"], ["LATE", "Late"], ["HALF_DAY", "Half day"], ["ON_LEAVE", "On leave"], ["ABSENT", "Absent"], ["HOLIDAY", "Holiday"]];

/**
 * Day-by-day attendance for one employee with a period summary.
 * Without `userId` it shows the signed-in employee; HR and admins pass `userId` to view someone else.
 */
export default function AttendanceHistory({ userId, initialFrom = "", initialTo = "", refreshKey = 0, embedded = false }: { userId?: string; initialFrom?: string; initialTo?: string; refreshKey?: number; embedded?: boolean }) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ status, page: String(page), pageSize: embedded ? "8" : "10" });
    if (userId) params.set("userId", userId);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const response = await fetch(`/api/attendance?${params}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError(body.error || "Could not load attendance history"); return; }
      setData(body); setError("");
    } catch { setError("Could not load attendance history"); } finally { setLoading(false); }
  }, [userId, from, to, status, page, embedded]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load, refreshKey]);

  const change = (apply: () => void) => { setLoading(true); setPage(1); apply(); };
  const filtered = from !== initialFrom || to !== initialTo || status !== "ALL";
  const summary = data?.summary;
  const exportParams: Record<string, string> = { report: "employee", ...(userId ? { userId } : {}), ...(data ? { from: data.from, to: data.to } : {}) };

  return <div className="space-y-4">
    {summary && <div className={`stagger grid grid-cols-2 gap-3 sm:grid-cols-4 ${embedded ? "" : "xl:grid-cols-8"}`}>
      <StatTile label="Working days" value={summary.workingDays} />
      <StatTile label="Present" value={summary.present} />
      <StatTile label="Late" value={summary.late} />
      <StatTile label="Half days" value={summary.halfDay} />
      <StatTile label="Leave days" value={summary.onLeave} />
      <StatTile label="Absent" value={summary.absent} />
      <StatTile label="Working hours" value={formatDuration(summary.workedMinutes)} />
      <StatTile label="Attendance" value={summary.attendanceRate == null ? "—" : `${summary.attendanceRate}%`} />
    </div>}

    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:p-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-[repeat(3,minmax(0,11rem))_auto]">
          <label className="text-xs font-medium text-slate-600">From<input type="date" aria-label="From date" value={from || data?.from || ""} max={to || data?.today} onChange={(event) => change(() => setFrom(event.target.value))} className={`mt-1 ${inputClass}`} /></label>
          <label className="text-xs font-medium text-slate-600">To<input type="date" aria-label="To date" value={to || data?.to || ""} min={from || undefined} max={data?.today} onChange={(event) => change(() => setTo(event.target.value))} className={`mt-1 ${inputClass}`} /></label>
          <label className="col-span-2 text-xs font-medium text-slate-600 sm:col-span-1">Status<select aria-label="Status filter" value={status} onChange={(event) => change(() => setStatus(event.target.value))} className={`mt-1 ${inputClass}`}>{STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {filtered && <Button variant="ghost" className="col-span-2 self-end sm:col-span-1" onClick={() => change(() => { setFrom(initialFrom); setTo(initialTo); setStatus("ALL"); })}><FilterX className="h-4 w-4" />Clear</Button>}
        </div>
        <ExportButtons params={exportParams} disabled={!data || Boolean(error)} />
      </div>

      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        : error ? <EmptyState title="Attendance unavailable" description={error} />
        : !data || data.days.length === 0 ? <EmptyState title="No attendance records" description={filtered ? "No days match these filters." : "Attendance for this period will appear here once it is recorded."} icon={<CalendarOff className="h-10 w-10" />} />
        : <>
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[720px]">
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Check-in</TableHead><TableHead>Check-out</TableHead><TableHead>Working hours</TableHead><TableHead>Status</TableHead><TableHead>Notes</TableHead></TableRow></TableHeader>
              <TableBody>{data.days.map((day) => <TableRow key={day.date} className="text-sm">
                <TableCell className="whitespace-nowrap font-medium text-slate-900">{formatDay(day.date)}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{formatClock(day.checkIn, data.timezone)}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{day.checkIn && !day.checkOut ? <span className="text-amber-700">{day.date === data.today ? "Still working" : "No check-out"}</span> : formatClock(day.checkOut, data.timezone)}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{formatDuration(day.workedMinutes)}</TableCell>
                <TableCell><AttendanceBadge status={day.status} late={day.isLate} /></TableCell>
                <TableCell className="max-w-xs text-slate-600"><span className="line-clamp-2">{day.note || "—"}</span></TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">{data.days.map((day) => <div key={day.date} className="space-y-2 px-4 py-4">
            <div className="flex items-center justify-between gap-3"><p className="font-semibold text-slate-900">{formatDay(day.date)}</p><AttendanceBadge status={day.status} late={day.isLate} /></div>
            <p className="text-sm text-slate-600">In {formatClock(day.checkIn, data.timezone)} · Out {day.checkIn && !day.checkOut ? (day.date === data.today ? "still working" : "not recorded") : formatClock(day.checkOut, data.timezone)} · {formatDuration(day.workedMinutes)}</p>
            {day.note && <p className="text-xs text-slate-500">{day.note}</p>}
          </div>)}</div>
          <Pagination page={page} pageCount={data.pageCount} total={data.total} onPage={(next) => { setLoading(true); setPage(next); }} />
        </>}
    </Card>
  </div>;
}
