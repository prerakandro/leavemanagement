"use client";
import { useCallback, useEffect, useState } from "react";
import { CalendarOff, FilterX, Search, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/form";
import { Avatar, Card, EmptyState, Skeleton } from "./ui/primitives";
import { FormAlert, Modal } from "./ui/overlay";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import AttendanceHistory from "./attendance-history";
import { AttendanceBadge, ExportButtons, Pagination, StatTile, inputClass } from "./attendance-ui";
import { formatClock, formatDay, formatDuration, minutesToTime, monthLabel, monthRange, type AttendanceRules, type AttendanceSummary, type DayStatus } from "@/lib/shared/attendance";

type Employee = { id: string; name: string; email: string; employeeId: string | null; designation: string | null; isActive: boolean; department: { id: string; name: string } | null };
type DailyRow = { user: Employee; status: DayStatus; checkIn: string | null; checkOut: string | null; workedMinutes: number | null; isLate: boolean; note: string | null };
type Daily = {
  date: string; today: string; dayType: string; holidayName: string | null; timezone: string; rows: DailyRow[]; total: number; pageCount: number;
  summary: { total: number; checkedIn: number; present: number; late: number; halfDay: number; onLeave: number; absent: number; notMarked: number };
};
type Monthly = { month: string; from: string; to: string; today: string; trackingStartDate: string; rows: Array<{ user: Employee; summary: AttendanceSummary }>; total: number; pageCount: number };
type View = "daily" | "monthly";

const STATUS_OPTIONS = [["ALL", "All statuses"], ["PRESENT", "Present"], ["LATE", "Late"], ["HALF_DAY", "Half day"], ["ON_LEAVE", "On leave"], ["ABSENT", "Absent / not checked in"]];

function EmployeeCell({ user }: { user: Employee }) {
  return <div className="flex items-center gap-3"><Avatar name={user.name} className="h-9 w-9" /><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{user.name}{!user.isActive && <span className="ml-2 text-xs font-medium text-slate-400">Inactive</span>}</p><p className="truncate text-xs text-slate-500">{user.employeeId || "No ID"} · {user.department?.name || "No department"}</p></div></div>;
}

/** Attendance overview for HR and admins: everyone's day, and everyone's month. */
export default function AttendanceAdmin() {
  const [view, setView] = useState<View>("daily");
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [daily, setDaily] = useState<Daily | null>(null);
  const [monthly, setMonthly] = useState<Monthly | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<{ user: Employee; from: string; to: string } | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ search, department, page: String(page), pageSize: "10" });
    if (view === "daily") { params.set("status", status); if (date) params.set("date", date); } else if (month) params.set("month", month);
    try {
      const response = await fetch(`/api/attendance/${view}?${params}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError(body.error || "Could not load attendance"); return; }
      if (view === "daily") setDaily(body); else setMonthly(body);
      setError("");
    } catch { setError("Could not load attendance"); } finally { setLoading(false); }
  }, [view, date, month, search, department, status, page]);
  useEffect(() => { const timer = setTimeout(() => void load(), search ? 300 : 0); return () => clearTimeout(timer); }, [load, search]);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/departments", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!cancelled && d) setDepartments((d.departments || []).map((x: { id: string; name: string }) => ({ id: x.id, name: x.name }))); });
    return () => { cancelled = true; };
  }, []);

  const change = (apply: () => void) => { setLoading(true); setPage(1); apply(); };
  const today = daily?.today || monthly?.today || "";
  const shownDate = date || daily?.date || "";
  const shownMonth = month || monthly?.month || today.slice(0, 7);
  const filtered = Boolean(search) || department !== "all" || (view === "daily" ? status !== "ALL" || Boolean(date) : Boolean(month));
  const clear = () => change(() => { setSearch(""); setDepartment("all"); setStatus("ALL"); setDate(""); setMonth(""); });
  const openDetail = (user: Employee, period: string) => setDetail({ user, ...monthRange(period) });
  const exportParams: Record<string, string> = view === "daily"
    ? { report: "daily", date: shownDate, search, department, status }
    : { report: "monthly", month: shownMonth, search, department };
  const isToday = daily?.date === daily?.today;
  const offDay = daily && daily.dayType !== "WORKING" ? (daily.dayType === "HOLIDAY" ? `${formatDay(daily.date)} is a holiday (${daily.holidayName}).` : daily.dayType === "WEEKEND" ? `${formatDay(daily.date)} is a weekend.` : `${formatDay(daily.date)} is before attendance tracking began.`) + " Employees without a check-in are not counted as absent." : "";

  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div><h1 className="text-2xl font-bold text-slate-900">Attendance</h1><p className="mt-1 text-sm text-slate-500">Daily check-ins and monthly attendance records for every employee.</p></div>
      <Button variant="secondary" onClick={() => setShowSettings(true)}><Settings className="h-4 w-4" />Attendance rules</Button>
    </div>

    {view === "daily" && daily && <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <StatTile label="Employees" value={daily.summary.total} />
      <StatTile label="Present" value={daily.summary.present} hint="on time" />
      <StatTile label="Late" value={daily.summary.late} />
      <StatTile label="Half day" value={daily.summary.halfDay} />
      <StatTile label="On leave" value={daily.summary.onLeave} hint="approved leave" />
      <StatTile label={isToday ? "Not checked in" : "Absent"} value={isToday ? daily.summary.notMarked : daily.summary.absent} />
    </div>}

    <Card className="overflow-hidden">
      <div className="space-y-3 border-b border-slate-100 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1" role="tablist">{(["daily", "monthly"] as const).map((key) => <button key={key} role="tab" aria-selected={view === key} onClick={() => { if (view !== key) { setError(""); change(() => setView(key)); } }} className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${view === key ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{key === "daily" ? "Daily attendance" : "Monthly records"}</button>)}</div>
          <ExportButtons params={exportParams} disabled={loading || Boolean(error)} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_11rem_12rem_12rem_auto]">
          <div className="relative sm:col-span-2 lg:col-span-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input aria-label="Search employees" value={search} onChange={(event) => change(() => setSearch(event.target.value))} placeholder="Search name, email or employee ID…" className="pl-9" /></div>
          {view === "daily"
            ? <input type="date" aria-label="Attendance date" value={shownDate} max={today || undefined} onChange={(event) => change(() => setDate(event.target.value))} className={inputClass} />
            : <input type="month" aria-label="Month and year" value={shownMonth} max={today.slice(0, 7) || undefined} onChange={(event) => change(() => setMonth(event.target.value))} className={inputClass} />}
          <Select aria-label="Department filter" value={department} onChange={(event) => change(() => setDepartment(event.target.value))}><option value="all">All departments</option><option value="none">No department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
          {view === "daily" ? <Select aria-label="Status filter" value={status} onChange={(event) => change(() => setStatus(event.target.value))}>{STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select> : <span className="hidden lg:block" />}
          <Button variant="ghost" disabled={!filtered} onClick={clear}><FilterX className="h-4 w-4" />Clear filters</Button>
        </div>
        {view === "daily" && offDay && !loading && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{offDay}</p>}
        {view === "monthly" && monthly && !loading && <p className="text-xs text-slate-500">{monthLabel(monthly.month)} · counted up to {formatDay(monthly.to)} · Present means checked in on time; late and half days are counted separately. Attendance % = days checked in ÷ (days checked in + absent days).</p>}
      </div>

      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : error ? <EmptyState title="Attendance unavailable" description={error} />
        : view === "daily" ? (!daily || daily.rows.length === 0 ? <EmptyState title="No employees to show" description={filtered ? "No employees match these filters." : "No employees were expected to work on this day."} icon={<CalendarOff className="h-10 w-10" />} /> : <>
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[880px]">
              <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Check-in</TableHead><TableHead>Check-out</TableHead><TableHead>Working hours</TableHead><TableHead>Status</TableHead><TableHead>Notes</TableHead></TableRow></TableHeader>
              <TableBody>{daily.rows.map((row) => <TableRow key={row.user.id} onClick={() => openDetail(row.user, daily.date.slice(0, 7))} className="cursor-pointer text-sm transition-colors hover:bg-slate-50">
                <TableCell><EmployeeCell user={row.user} /></TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{formatClock(row.checkIn, daily.timezone)}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{row.checkIn && !row.checkOut ? <span className="text-amber-700">{isToday ? "Still working" : "No check-out"}</span> : formatClock(row.checkOut, daily.timezone)}</TableCell>
                <TableCell className="whitespace-nowrap text-slate-600">{formatDuration(row.workedMinutes)}</TableCell>
                <TableCell><AttendanceBadge status={row.status} late={row.isLate} /></TableCell>
                <TableCell className="max-w-56 text-slate-600"><span className="line-clamp-2">{row.note || "—"}</span></TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">{daily.rows.map((row) => <button key={row.user.id} onClick={() => openDetail(row.user, daily.date.slice(0, 7))} className="block w-full space-y-2 px-4 py-4 text-left">
            <div className="flex items-start justify-between gap-3"><EmployeeCell user={row.user} /><AttendanceBadge status={row.status} late={row.isLate} /></div>
            <p className="text-sm text-slate-600">In {formatClock(row.checkIn, daily.timezone)} · Out {formatClock(row.checkOut, daily.timezone)} · {formatDuration(row.workedMinutes)}</p>
          </button>)}</div>
          <Pagination page={page} pageCount={daily.pageCount} total={daily.total} onPage={(next) => { setLoading(true); setPage(next); }} />
        </>) : (!monthly || monthly.rows.length === 0 ? <EmptyState title="No employees to show" description={filtered ? "No employees match these filters." : "No attendance was expected in this month."} icon={<CalendarOff className="h-10 w-10" />} /> : <>
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[980px]">
              <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead className="text-right">Working days</TableHead><TableHead className="text-right">Present</TableHead><TableHead className="text-right">Late</TableHead><TableHead className="text-right">Half days</TableHead><TableHead className="text-right">Leave</TableHead><TableHead className="text-right">Absent</TableHead><TableHead className="text-right">Hours</TableHead><TableHead className="text-right">Attendance</TableHead></TableRow></TableHeader>
              <TableBody>{monthly.rows.map(({ user, summary }) => <TableRow key={user.id} onClick={() => openDetail(user, monthly.month)} className="cursor-pointer text-sm tabular-nums transition-colors hover:bg-slate-50">
                <TableCell><EmployeeCell user={user} /></TableCell>
                <TableCell className="text-right font-medium text-slate-900">{summary.workingDays}</TableCell>
                <TableCell className="text-right text-slate-700">{summary.present}</TableCell>
                <TableCell className="text-right text-slate-700">{summary.late}</TableCell>
                <TableCell className="text-right text-slate-700">{summary.halfDay}</TableCell>
                <TableCell className="text-right text-slate-700">{summary.onLeave}</TableCell>
                <TableCell className={`text-right ${summary.absent ? "font-semibold text-red-700" : "text-slate-700"}`}>{summary.absent}</TableCell>
                <TableCell className="whitespace-nowrap text-right text-slate-700">{formatDuration(summary.workedMinutes)}</TableCell>
                <TableCell className="text-right font-semibold text-slate-900">{summary.attendanceRate == null ? "—" : `${summary.attendanceRate}%`}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">{monthly.rows.map(({ user, summary }) => <button key={user.id} onClick={() => openDetail(user, monthly.month)} className="block w-full space-y-3 px-4 py-4 text-left">
            <div className="flex items-start justify-between gap-3"><EmployeeCell user={user} /><p className="text-sm font-bold text-slate-900">{summary.attendanceRate == null ? "—" : `${summary.attendanceRate}%`}</p></div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs text-slate-500">{[["Working", summary.workingDays], ["Present", summary.present], ["Late", summary.late], ["Half", summary.halfDay], ["Leave", summary.onLeave], ["Absent", summary.absent]].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 py-1.5"><p className="text-sm font-bold text-slate-900">{value}</p>{label}</div>)}</div>
            <p className="text-xs text-slate-500">Working hours: {formatDuration(summary.workedMinutes)}</p>
          </button>)}</div>
          <Pagination page={page} pageCount={monthly.pageCount} total={monthly.total} onPage={(next) => { setLoading(true); setPage(next); }} />
        </>)}
    </Card>

    {detail && <Modal size="lg" title={detail.user.name} description={`${detail.user.employeeId || "No employee ID"} · ${detail.user.department?.name || "No department"}${detail.user.designation ? ` · ${detail.user.designation}` : ""}`} onClose={() => setDetail(null)}>
      <div className="mt-4"><AttendanceHistory key={`${detail.user.id}:${detail.from}`} userId={detail.user.id} initialFrom={detail.from} initialTo={detail.to > today && today ? today : detail.to} embedded /></div>
    </Modal>}
    {showSettings && <AttendanceSettingsModal onClose={() => setShowSettings(false)} onSaved={() => { setShowSettings(false); setLoading(true); void load(); }} />}
  </div>;
}

/** Attendance rules. Everyone with access can read them; only admins can change them. */
function AttendanceSettingsModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<{ timezone: string; workStart: string; lateGraceMinutes: string; halfDayBelowHours: string; trackingStartDate: string } | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetch("/api/attendance/settings", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(body.error || "Could not load the attendance rules"); return; }
      const s: AttendanceRules = body.settings;
      setForm({ timezone: s.timezone, workStart: minutesToTime(s.workStartMinutes), lateGraceMinutes: String(s.lateGraceMinutes), halfDayBelowHours: String(Math.round((s.halfDayBelowMinutes / 60) * 100) / 100), trackingStartDate: s.trackingStartDate });
      setCanEdit(Boolean(body.canEdit));
    }).catch(() => setMessage("Could not load the attendance rules"));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSaving(true); setErrors({}); setMessage("");
    try {
      const response = await fetch("/api/attendance/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setErrors(body.fieldErrors || {}); setMessage(body.error || "Could not save the attendance rules"); return; }
      toast.success("Attendance rules updated");
      onSaved();
    } catch { setMessage("Network error. Please try again."); } finally { setSaving(false); }
  }
  const set = (key: keyof NonNullable<typeof form>) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((current) => (current ? { ...current, [key]: event.target.value } : current));

  return <Modal title="Attendance rules" description={canEdit ? "These rules decide when a check-in is late and when a day counts as a half day." : "Only administrators can change these rules."} onClose={onClose}>
    {!form ? (message ? <FormAlert message={message} /> : <div className="mt-4 space-y-3"><Skeleton className="h-11" /><Skeleton className="h-11" /><Skeleton className="h-11" /></div>) : <form onSubmit={save} className="mt-4 space-y-4">
      <Input label="Company timezone" value={form.timezone} onChange={set("timezone")} disabled={!canEdit} error={errors.timezone} placeholder="Asia/Kolkata" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Work start time" type="time" value={form.workStart} onChange={set("workStart")} disabled={!canEdit} error={errors.workStart} />
        <Input label="Late grace period (minutes)" type="number" min={0} max={240} value={form.lateGraceMinutes} onChange={set("lateGraceMinutes")} disabled={!canEdit} error={errors.lateGraceMinutes} />
        <Input label="Half day if worked under (hours)" type="number" min={0} max={12} step={0.25} value={form.halfDayBelowHours} onChange={set("halfDayBelowHours")} disabled={!canEdit} error={errors.halfDayBelowHours} />
        <Input label="Count absences from" type="date" value={form.trackingStartDate} onChange={set("trackingStartDate")} disabled={!canEdit} error={errors.trackingStartDate} />
      </div>
      <p className="text-xs text-slate-500">Changes apply to future check-ins and check-outs; records already saved keep their status. Days before the &ldquo;count absences from&rdquo; date are never shown as absent. Weekends (Saturday, Sunday) and company holidays are not working days.</p>
      <FormAlert message={message} />
      <div className="flex justify-end gap-3"><Button type="button" variant="secondary" onClick={onClose}>{canEdit ? "Cancel" : "Close"}</Button>{canEdit && <Button type="submit" loading={saving}>Save rules</Button>}</div>
    </form>}
  </Modal>;
}
