"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Select, Textarea } from "./ui/form";
import { Card, Skeleton } from "./ui/primitives";
import { checkEligibility, countWorkingDays, describePolicy, isWeekend, type BalanceSummary } from "@/lib/shared/leave-policy";

type LeaveType = { code: string; name: string; description: string | null; isPaid: boolean; isActive: boolean; annualAllowance: number | null; maxDaysPerRequest: number | null; minNoticeDays: number; minServiceDays: number };
type Holiday = { date: string; name: string };

export default function ApplyLeave() {
  const router = useRouter();
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<Record<number, BalanceSummary[]>>({});
  const [joiningDate, setJoiningDate] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [ready, setReady] = useState(false);
  const [leaveType, setLeaveType] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const startYear = Number((start || today).slice(0, 4));

  useEffect(() => {
    let cancelled = false;
    const thisYear = new Date().getFullYear();
    void Promise.all([
      fetch("/api/leave-types", { cache: "no-store" }).then((r) => r.ok ? r.json() : { leaveTypes: [] }),
      fetch(`/api/leave-balances?year=${thisYear}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null),
      // Current and next year so requests that cross New Year are counted correctly.
      fetch(`/api/holidays?from=${thisYear}-01-01&to=${thisYear + 1}-12-31`, { cache: "no-store" }).then((r) => r.ok ? r.json() : { holidays: [] }),
    ]).then(([t, b, h]) => {
      if (cancelled) return;
      setTypes(t.leaveTypes); setHolidays(h.holidays);
      if (b) { setBalances({ [thisYear]: b.balances }); setJoiningDate(b.joiningDate); }
      setReady(true);
    });
    return () => { cancelled = true; };
  }, []);

  // Requests count toward the year they start in; load that year's balance when needed.
  useEffect(() => {
    if (!ready || balances[startYear]) return;
    let cancelled = false;
    void fetch(`/api/leave-balances?year=${startYear}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (!cancelled && b) setBalances((prev) => ({ ...prev, [startYear]: b.balances })); });
    return () => { cancelled = true; };
  }, [ready, startYear, balances]);

  const policy = types.find((t) => t.code === leaveType);
  const balance = balances[startYear]?.find((b) => b.leaveType === leaveType);
  const holidayDates = useMemo(() => holidays.map((h) => h.date), [holidays]);
  const count = start && end ? countWorkingDays(start, end, holidayDates) : null;
  const holidaysInRange = start && end ? holidays.filter((h) => h.date >= start && h.date <= end && !isWeekend(h.date)) : [];
  const warning = policy && count && start ? checkEligibility(policy, { startDate: start, days: count.days, available: balance ? balance.remaining : null, joiningDate }) : null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!leaveType) { setError("Select a leave type"); return; }
    if (warning) { setError(warning); return; }
    setLoading(true); setError("");
    const res = await fetch("/api/leave-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leaveType, startDate: start, endDate: end, reason }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || "Could not submit leave request"); toast.error(data.error || "Could not submit leave request"); setLoading(false); return; }
    toast.success("Leave request submitted");
    router.push("/dashboard/history"); router.refresh();
  }

  return <div className="mx-auto max-w-3xl space-y-6">
    <div><h1 className="text-2xl font-bold text-slate-900">Apply for leave</h1><p className="mt-1 text-sm text-slate-500">Submit a time-off request for approval.</p></div>
    <Card className="p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><CalendarDays className="h-5 w-5" /></div><div><h2 className="font-semibold text-slate-900">Leave details</h2><p className="text-xs text-slate-500">All fields marked below are required</p></div></div>
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
      {!ready ? <div className="space-y-4"><Skeleton className="h-11" /><Skeleton className="h-11" /><Skeleton className="h-24" /></div>
        : types.length === 0 ? <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">No leave types are available yet. Please contact your administrator.</p>
        : <form onSubmit={submit} className="space-y-5">
          <div>
            <Select label="Leave type" name="leaveType" required value={leaveType} onChange={(e) => { setLeaveType(e.target.value); setError(""); }}>
              <option value="" disabled>Select a leave type</option>
              {types.map((t) => { const b = balances[startYear]?.find((x) => x.leaveType === t.code); return <option key={t.code} value={t.code}>{t.name} ({t.isPaid ? "Paid" : "Unpaid"}{b && b.remaining != null ? ` · ${b.remaining} left` : ""})</option>; })}
            </Select>
            {policy && <div className="mt-2 animate-fade-in rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <p className="font-medium text-slate-700">{describePolicy(policy)}</p>
              {policy.description && <p className="mt-0.5">{policy.description}</p>}
              {balance && <p className="mt-1">{startYear} balance: {balance.allocated == null ? "no annual limit" : <><strong className="text-slate-900">{balance.remaining}</strong> of {balance.allocated} days remaining</>}{balance.used ? ` · ${balance.used} used` : ""}{balance.pending ? ` · ${balance.pending} pending` : ""}</p>}
            </div>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Start date" name="startDate" type="date" min={today} required value={start} onChange={(e) => { setStart(e.target.value); setError(""); if (end && e.target.value > end) setEnd(""); }} />
            <Input label="End date" name="endDate" type="date" min={start || today} required value={end} onChange={(e) => { setEnd(e.target.value); setError(""); }} />
          </div>
          {count && count.calendarDays > 0 && <div className={`animate-fade-in rounded-lg px-4 py-3 text-sm ${warning ? "bg-amber-50 text-amber-800" : "bg-indigo-50 text-indigo-700"}`}>
            <p className="font-semibold">{count.days} leave day{count.days === 1 ? "" : "s"}{policy ? ` of ${policy.name}` : ""}{balance?.remaining != null && !warning ? ` · ${balance.remaining - count.days} remaining after this request` : ""}</p>
            {(count.weekends > 0 || count.holidays > 0) && <p className="mt-0.5 text-xs">{count.calendarDays} calendar days − {[count.weekends && `${count.weekends} weekend day${count.weekends === 1 ? "" : "s"}`, count.holidays && `${count.holidays} holiday${count.holidays === 1 ? "" : "s"} (${holidaysInRange.map((h) => h.name).join(", ")})`].filter(Boolean).join(" and ")} not counted</p>}
            {warning && <p className="mt-1 flex items-start gap-1.5 text-xs font-medium"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>}
          </div>}
          <div><Textarea label="Reason" name="reason" required minLength={10} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Briefly explain the reason for your leave" /><p className="mt-1 text-right text-xs text-slate-500">{reason.length}/500 · minimum 10</p></div>
          <div className="flex justify-end"><Button type="submit" loading={loading} disabled={Boolean(warning)}>{loading ? "Submitting..." : "Submit request"}</Button></div>
        </form>}
    </Card>
  </div>;
}
