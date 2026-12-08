"use client";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarCheck2, CheckCircle2, ClipboardList, Clock3, Percent, Plane, UserCheck, Users, UserX, XCircle } from "lucide-react";
import { Select } from "./ui/form";
import { Card, EmptyState, Skeleton } from "./ui/primitives";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { ExportButtons, inputClass } from "./attendance-ui";
import { formatDay, formatDuration, monthLabel, type AttendanceSummary } from "@/lib/shared/attendance";

type LeaveCounter = { requests: number; approved: number; pending: number; rejected: number; cancelled: number; approvedDays: number };
type Overview = {
  month: string; totalEmployees: number; timezone: string; trackingStartDate: string;
  today: { date: string; dayType: string; holidayName: string | null; total: number; checkedIn: number; present: number; late: number; halfDay: number; onLeave: number; absent: number; notMarked: number };
  attendance: {
    totals: AttendanceSummary;
    byDepartment: Array<AttendanceSummary & { id: string | null; name: string; employees: number }>;
    trend: Array<{ key: string; month: string; attendanceRate: number | null; present: number; late: number; halfDay: number; onLeave: number; absent: number }>;
  };
  leave: {
    year: number; totals: LeaveCounter;
    byType: Array<LeaveCounter & { code: string; name: string }>;
    byDepartment: Array<LeaveCounter & { name: string }>;
    byEmployee: Array<LeaveCounter & { name: string; employeeId: string | null; department: string }>;
    monthly: Array<LeaveCounter & { month: string }>;
    balances: Array<{ leaveType: string; name: string; employees: number; unlimited: boolean; allocated: number; used: number; pending: number; remaining: number }>;
  };
};

/** Validated colour-blind-safe series colours, always assigned to the same status. */
const SERIES = [
  { key: "present", label: "Present", color: "#2a78d6" },
  { key: "late", label: "Late", color: "#eb6834" },
  { key: "halfDay", label: "Half day", color: "#1baf7a" },
  { key: "onLeave", label: "On leave", color: "#eda100" },
  { key: "absent", label: "Absent", color: "#e87ba4" },
] as const;
const axis = { fontSize: 12, fill: "#64748b" };
const rate = (value: number | null) => (value == null ? "—" : `${value}%`);

function Section({ title, hint, children, action }: { title: string; hint?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <Card className="overflow-hidden"><div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold text-slate-900">{title}</h2>{hint && <p className="text-xs text-slate-500">{hint}</p>}</div>{action}</div>{children}</Card>;
}
function StatCard({ label, value, hint, icon: Icon, color }: { label: string; value: string | number; hint?: string; icon: typeof Users; color: string }) {
  return <Card className="p-4 sm:p-5"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-medium text-slate-500 sm:text-sm">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>{hint && <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{hint}</p>}</div><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon className="h-5 w-5" /></div></div></Card>;
}
const numberHead = "px-3 text-right last:pr-5";
const firstCell = "pr-3";
const numberCell = "px-3 text-right tabular-nums text-slate-700 last:pr-5";
function LeaveTable({ first, rows }: { first: string; rows: Array<LeaveCounter & { label: string; sub?: string }> }) {
  return <div className="overflow-x-auto"><Table className="min-w-[460px]">
    <TableHeader><TableRow><TableHead className={firstCell}>{first}</TableHead><TableHead className={numberHead}>Requests</TableHead><TableHead className={numberHead}>Approved</TableHead><TableHead className={numberHead}>Pending</TableHead><TableHead className={numberHead}>Rejected</TableHead><TableHead className={numberHead}>Approved days</TableHead></TableRow></TableHeader>
    <TableBody>{rows.map((row) => <TableRow key={`${row.label}:${row.sub ?? ""}`} className="text-sm">
      <TableCell className={firstCell}><p className="font-medium text-slate-900">{row.label}</p>{row.sub && <p className="text-xs text-slate-500">{row.sub}</p>}</TableCell>
      <TableCell className={numberCell}>{row.requests}</TableCell><TableCell className={numberCell}>{row.approved}</TableCell><TableCell className={numberCell}>{row.pending}</TableCell><TableCell className={numberCell}>{row.rejected}</TableCell><TableCell className="px-3 pr-5 text-right font-semibold tabular-nums text-slate-900">{row.approvedDays}</TableCell>
    </TableRow>)}</TableBody>
  </Table></div>;
}

/** HR dashboard: attendance and leave analytics from live records, with Excel and PDF exports. */
export default function HrReports() {
  const [month, setMonth] = useState("");
  const [department, setDepartment] = useState("all");
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ department });
    if (month) params.set("month", month);
    try {
      const response = await fetch(`/api/reports/overview?${params}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError(body.error || "Could not load the reports"); return; }
      setData(body); setError("");
    } catch { setError("Could not load the reports"); } finally { setLoading(false); }
  }, [month, department]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/departments", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!cancelled && d) setDepartments((d.departments || []).map((x: { id: string; name: string }) => ({ id: x.id, name: x.name }))); });
    return () => { cancelled = true; };
  }, []);

  const shownMonth = month || data?.month || "";
  const filters = <div className="grid grid-cols-2 gap-2 sm:flex">
    <input type="month" aria-label="Month and year" value={shownMonth} max={data?.today.date.slice(0, 7)} onChange={(event) => { setLoading(true); setMonth(event.target.value); }} className={`${inputClass} sm:w-44`} />
    <div className="sm:w-52"><Select aria-label="Department filter" value={department} onChange={(event) => { setLoading(true); setDepartment(event.target.value); }}><option value="all">All departments</option><option value="none">No department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>
  </div>;
  const heading = <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between"><div><h1 className="text-2xl font-bold text-slate-900">HR reports</h1><p className="mt-1 text-sm text-slate-500">Attendance and leave analytics from live records, with Excel and PDF exports.</p></div>{filters}</div>;

  if (loading && !data) return <div className="space-y-6">{heading}<div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div><Skeleton className="h-80" /></div>;
  if (!data) return <div className="space-y-6">{heading}<Card><EmptyState title="Reports unavailable" description={error || "Could not load the reports."} /></Card></div>;

  const { today, attendance, leave } = data;
  const period = monthLabel(data.month);
  const scope = { month: data.month, department };
  const isWorkingDay = today.dayType === "WORKING";
  const hasTrend = attendance.trend.some((row) => row.attendanceRate != null);
  const hasLeave = leave.totals.requests > 0;
  const reports: Array<{ title: string; detail: string; params: Record<string, string> }> = [
    { title: "Daily attendance", detail: `Everyone's check-in and check-out for ${formatDay(today.date)}`, params: { report: "daily", date: today.date, department } },
    { title: "Monthly attendance", detail: `Per-employee summary for ${period}`, params: { report: "monthly", ...scope } },
    { title: "Department attendance", detail: `Department totals and members for ${period}`, params: { report: "department", ...scope } },
    { title: "Leave statistics", detail: `Requests, usage and balances for ${leave.year}`, params: { report: "leave", year: String(leave.year), department } },
    { title: "HR summary", detail: `Attendance and leave overview for ${period}`, params: { report: "summary", ...scope } },
  ];

  return <div className={`space-y-6 transition-opacity ${loading ? "opacity-60" : ""}`}>
    {heading}
    {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

    <div className="space-y-3">
      <h2 className="font-semibold text-slate-900">Today · {formatDay(today.date)}{!isWorkingDay && <span className="ml-2 text-sm font-normal text-slate-500">{today.dayType === "HOLIDAY" ? `Holiday (${today.holidayName})` : today.dayType === "WEEKEND" ? "Weekend" : "Not tracked"}</span>}</h2>
      <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Total employees" value={data.totalEmployees} hint="active, excluding admins" icon={Users} color="bg-blue-50 text-blue-600" />
        <StatCard label="Present" value={today.checkedIn} hint={`${today.present} on time · ${today.halfDay} half day`} icon={UserCheck} color="bg-green-50 text-green-600" />
        <StatCard label="Late" value={today.late} hint="after the grace period" icon={Clock3} color="bg-amber-50 text-amber-600" />
        <StatCard label="On approved leave" value={today.onLeave} hint="not counted as absent" icon={Plane} color="bg-indigo-50 text-indigo-600" />
        <StatCard label="Absent" value={today.notMarked} hint={isWorkingDay ? "not checked in so far" : "not a working day"} icon={UserX} color="bg-red-50 text-red-600" />
      </div>
    </div>

    <div className="space-y-3">
      <h2 className="font-semibold text-slate-900">{period}</h2>
      <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Monthly attendance" value={rate(attendance.totals.attendanceRate)} hint="checked in ÷ (checked in + absent)" icon={Percent} color="bg-indigo-50 text-indigo-600" />
        <StatCard label="Days attended" value={attendance.totals.present + attendance.totals.late + attendance.totals.halfDay} hint={`${attendance.totals.late} late · ${attendance.totals.halfDay} half days`} icon={CalendarCheck2} color="bg-green-50 text-green-600" />
        <StatCard label="Absent days" value={attendance.totals.absent} hint="working days with no check-in" icon={UserX} color="bg-red-50 text-red-600" />
        <StatCard label="Approved leave days" value={attendance.totals.onLeave} hint="from approved requests" icon={Plane} color="bg-sky-50 text-sky-600" />
        <StatCard label="Working hours" value={formatDuration(attendance.totals.workedMinutes)} hint="from completed check-outs" icon={Clock3} color="bg-slate-100 text-slate-600" />
      </div>
    </div>

    <div className="grid gap-6 xl:grid-cols-2">
      <Section title="Department attendance" hint={`Employee-days by status · ${period}`}>
        {attendance.byDepartment.length === 0 ? <EmptyState title="No attendance yet" description="Department statistics appear once attendance is recorded for this month." /> : <div className="h-80 p-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={attendance.byDepartment} barCategoryGap="28%">
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="name" tick={axis} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} interval={0} tickFormatter={(value: string) => (value.length > 14 ? `${value.slice(0, 13)}…` : value)} />
              <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={36} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} />
              <Legend iconType="circle" itemSorter={null} wrapperStyle={{ fontSize: 12, color: "#475569" }} />
              {SERIES.map((series) => <Bar key={series.key} dataKey={series.key} name={series.label} stackId="status" fill={series.color} stroke="#ffffff" strokeWidth={2} maxBarSize={44} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>}
      </Section>
      <Section title="Monthly attendance trend" hint="Attendance % for the last six months">
        {!hasTrend ? <EmptyState title="No trend yet" description={`Attendance has been tracked since ${formatDay(data.trackingStartDate)}. The trend builds up as days are recorded.`} /> : <div className="h-80 p-4">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={attendance.trend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="month" tick={axis} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value: number) => `${value}%`} tick={axis} tickLine={false} axisLine={false} width={44} />
              <Tooltip formatter={(value) => [`${value}%`, "Attendance"]} />
              <Line type="monotone" dataKey="attendanceRate" name="Attendance" stroke="#2a78d6" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#ffffff", fill: "#2a78d6" }} activeDot={{ r: 6 }} connectNulls={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>}
      </Section>
    </div>

    <Section title="Department attendance table" hint={`${period} · the same figures as the chart above`}>
      {attendance.byDepartment.length === 0 ? <EmptyState title="No attendance yet" description="No attendance has been recorded for this month." /> : <div className="overflow-x-auto"><Table className="min-w-[820px]">
        <TableHeader><TableRow><TableHead>Department</TableHead><TableHead className={numberHead}>Employees</TableHead><TableHead className={numberHead}>Present</TableHead><TableHead className={numberHead}>Late</TableHead><TableHead className={numberHead}>Half days</TableHead><TableHead className={numberHead}>Leave</TableHead><TableHead className={numberHead}>Absent</TableHead><TableHead className={numberHead}>Hours</TableHead><TableHead className={numberHead}>Attendance</TableHead></TableRow></TableHeader>
        <TableBody>{attendance.byDepartment.map((row) => <TableRow key={row.id ?? "none"} className="text-sm">
          <TableCell className="font-medium text-slate-900">{row.name}</TableCell><TableCell className={numberCell}>{row.employees}</TableCell><TableCell className={numberCell}>{row.present}</TableCell><TableCell className={numberCell}>{row.late}</TableCell><TableCell className={numberCell}>{row.halfDay}</TableCell><TableCell className={numberCell}>{row.onLeave}</TableCell><TableCell className={numberCell}>{row.absent}</TableCell><TableCell className={`whitespace-nowrap ${numberCell}`}>{formatDuration(row.workedMinutes)}</TableCell><TableCell className="text-right font-semibold tabular-nums text-slate-900">{rate(row.attendanceRate)}</TableCell>
        </TableRow>)}</TableBody>
      </Table></div>}
    </Section>

    <div className="space-y-3">
      <h2 className="font-semibold text-slate-900">Leave statistics · {leave.year}<span className="ml-2 text-sm font-normal text-slate-500">requests starting in {leave.year}</span></h2>
      <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Total requests" value={leave.totals.requests} icon={ClipboardList} color="bg-indigo-50 text-indigo-600" />
        <StatCard label="Approved" value={leave.totals.approved} hint={`${leave.totals.approvedDays} leave days used`} icon={CheckCircle2} color="bg-green-50 text-green-600" />
        <StatCard label="Pending" value={leave.totals.pending} hint="awaiting manager or HR" icon={Clock3} color="bg-amber-50 text-amber-600" />
        <StatCard label="Rejected" value={leave.totals.rejected} hint="not counted as usage" icon={XCircle} color="bg-red-50 text-red-600" />
        <StatCard label="Cancelled" value={leave.totals.cancelled} hint="withdrawn by employees" icon={XCircle} color="bg-slate-100 text-slate-600" />
      </div>
    </div>

    <div className="grid gap-6">
      <Section title="Leave usage trend" hint={`Approved leave days by the month the leave starts · ${leave.year}`}>
        {leave.totals.approvedDays === 0 ? <EmptyState title="No approved leave" description={`No leave has been approved for ${leave.year} yet.`} /> : <div className="h-72 p-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={leave.monthly} barCategoryGap="24%">
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="month" tick={axis} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} />
              <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={36} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} formatter={(value) => [value, "Approved leave days"]} />
              <Bar dataKey="approvedDays" name="Approved leave days" fill="#2a78d6" radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        </div>}
      </Section>
      <Section title="Leave by type" hint="Only approved requests count as usage">
        {!hasLeave ? <EmptyState title="No leave requests" description={`No leave requests start in ${leave.year}.`} /> : <LeaveTable first="Leave type" rows={leave.byType.map((row) => ({ ...row, label: row.name }))} />}
      </Section>
      <Section title="Leave by department">
        {!hasLeave ? <EmptyState title="No leave requests" description={`No leave requests start in ${leave.year}.`} /> : <LeaveTable first="Department" rows={leave.byDepartment.map((row) => ({ ...row, label: row.name }))} />}
      </Section>
      <Section title="Leave by employee" hint={leave.byEmployee.length > 8 ? `Top 8 of ${leave.byEmployee.length} by approved days · the export lists everyone` : "By approved days"}>
        {!hasLeave ? <EmptyState title="No leave requests" description={`No leave requests start in ${leave.year}.`} /> : <LeaveTable first="Employee" rows={leave.byEmployee.slice(0, 8).map((row) => ({ ...row, label: row.name, sub: `${row.employeeId || "No ID"} · ${row.department}` }))} />}
      </Section>
    </div>

    <div className="grid gap-6">
      <Section title="Monthly leave statistics" hint={`By the month the leave starts · ${leave.year}`}>
        {!hasLeave ? <EmptyState title="No leave requests" description={`No leave requests start in ${leave.year}.`} /> : <LeaveTable first="Month" rows={leave.monthly.filter((row) => row.requests > 0).map((row) => ({ ...row, label: `${row.month} ${leave.year}` }))} />}
      </Section>
      <Section title="Leave balance summary" hint={`All active employees · ${leave.year}`}>
        {leave.balances.length === 0 ? <EmptyState title="No leave types" description="Leave balances appear once leave types are configured." /> : <div className="overflow-x-auto"><Table className="min-w-[460px]">
          <TableHeader><TableRow><TableHead className={firstCell}>Leave type</TableHead><TableHead className={numberHead}>Employees</TableHead><TableHead className={numberHead}>Allocated</TableHead><TableHead className={numberHead}>Used</TableHead><TableHead className={numberHead}>Pending</TableHead><TableHead className={numberHead}>Remaining</TableHead></TableRow></TableHeader>
          <TableBody>{leave.balances.map((row) => <TableRow key={row.leaveType} className="text-sm">
            <TableCell className={`${firstCell} font-medium text-slate-900`}>{row.name}</TableCell><TableCell className={numberCell}>{row.employees}</TableCell><TableCell className={numberCell}>{row.unlimited ? "No limit" : row.allocated}</TableCell><TableCell className={numberCell}>{row.used}</TableCell><TableCell className={numberCell}>{row.pending}</TableCell><TableCell className="px-3 pr-5 text-right font-semibold tabular-nums text-slate-900">{row.unlimited ? "No limit" : row.remaining}</TableCell>
          </TableRow>)}</TableBody>
        </Table></div>}
      </Section>
    </div>

    <Section title="Download reports" hint="Excel and PDF files use the month and department selected above">
      <div className="divide-y divide-slate-100">{reports.map((report) => <div key={report.title} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold text-slate-900">{report.title}</p><p className="text-sm text-slate-500">{report.detail}</p></div><ExportButtons params={report.params} compact /></div>)}</div>
    </Section>
  </div>;
}
