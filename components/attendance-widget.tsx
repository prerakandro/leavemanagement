"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlarmClock, ArrowRight, LogIn, LogOut, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Textarea } from "./ui/form";
import { Card, Skeleton } from "./ui/primitives";
import { FormAlert, Modal } from "./ui/overlay";
import { AttendanceBadge } from "./attendance-ui";
import { formatClock, formatDay, formatDuration, minutesToTime, type DayStatus } from "@/lib/shared/attendance";

type TodayData = {
  tracked: boolean; today: string;
  rules: { timezone: string; workStartMinutes: number; lateAfterMinutes: number; halfDayBelowMinutes: number };
  day: { date: string; status: DayStatus; checkIn: string | null; checkOut: string | null; workedMinutes: number | null; isLate: boolean; note: string | null } | null;
};

/** Check-in / check-out card for the signed-in employee. Times are recorded by the server. */
export default function AttendanceWidget({ onChange, showHistoryLink }: { onChange?: () => void; showHistoryLink?: boolean }) {
  const [data, setData] = useState<TodayData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState("");
  const [now, setNow] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/attendance/today", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError(body.error || "Could not load today's attendance"); return; }
      setData(body); setError(""); setNow(Date.now());
    } catch { setError("Could not load today's attendance"); }
  }, []);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  // Keeps the running "hours so far" figure fresh while the employee is checked in.
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);

  async function act(action: "check-in" | "check-out") {
    setBusy(true); setActionError("");
    try {
      const response = await fetch(`/api/attendance/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = body.error || "Something went wrong. Please try again.";
        if (confirming) setActionError(message); else toast.error(message);
        await load(); // another tab or device may already have recorded it
        return;
      }
      toast.success(action === "check-in" ? "Checked in. Have a good day!" : "Checked out. See you tomorrow!");
      setConfirming(false); setNote("");
      await load(); onChange?.();
    } catch { toast.error("Network error. Please try again."); } finally { setBusy(false); }
  }

  if (error && !data) return <Card className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold text-slate-900">Attendance unavailable</p><p className="text-sm text-slate-500">{error}</p></div><Button variant="secondary" onClick={() => void load()}><RotateCcw className="h-4 w-4" />Try again</Button></Card>;
  if (!data) return <Skeleton className="h-40" />;
  if (!data.tracked || !data.day) return null;

  const { day, rules } = data;
  const checkedIn = Boolean(day.checkIn), checkedOut = Boolean(day.checkOut);
  const liveMinutes = checkedIn && !checkedOut && now ? Math.max(0, Math.floor((now - new Date(day.checkIn!).getTime()) / 60000)) : null;
  const worked = checkedOut ? day.workedMinutes : liveMinutes;
  const headline = checkedOut ? "You have checked out for today" : checkedIn ? "You are checked in" : day.status === "ON_LEAVE" ? "You are on approved leave today" : day.status === "WEEKEND" || day.status === "HOLIDAY" ? "Today is not a working day" : "You have not checked in yet";
  const facts = [
    { label: "Check-in", value: formatClock(day.checkIn, rules.timezone) },
    { label: "Check-out", value: formatClock(day.checkOut, rules.timezone) },
    { label: checkedIn && !checkedOut ? "Hours so far" : "Working hours", value: formatDuration(worked) },
  ];

  return <Card className="overflow-hidden">
    <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-start gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${checkedIn && !checkedOut ? "bg-green-50 text-green-600" : "bg-indigo-50 text-indigo-600"}`}><AlarmClock className="h-5 w-5" /></div>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Today · {formatDay(data.today)}</p>
          <p className="mt-0.5 font-semibold text-slate-900">{headline}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2"><AttendanceBadge status={day.status} late={day.isLate} />{day.status !== "PRESENT" && day.status !== "LATE" && day.status !== "HALF_DAY" && day.note && <span className="text-xs text-slate-500">{day.note}</span>}</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3 lg:min-w-80">
        {facts.map((fact) => <div key={fact.label} className="rounded-lg bg-slate-50 px-3 py-2"><p className="text-[11px] font-medium text-slate-500">{fact.label}</p><p className="mt-0.5 text-sm font-bold text-slate-900">{fact.value}</p></div>)}
      </div>
      <div className="flex shrink-0 gap-2">
        {!checkedIn && <Button loading={busy} onClick={() => void act("check-in")} className="w-full bg-green-600 hover:bg-green-700 focus-visible:ring-green-600 lg:w-auto">{!busy && <LogIn className="h-4 w-4" />}Check in</Button>}
        {checkedIn && !checkedOut && <Button onClick={() => { setActionError(""); setConfirming(true); }} className="w-full lg:w-auto"><LogOut className="h-4 w-4" />Check out</Button>}
        {checkedOut && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium text-slate-600">Attendance complete</p>}
      </div>
    </div>
    <div className="flex flex-col gap-1 border-t border-slate-100 bg-slate-50/60 px-5 py-2.5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
      <span>Work starts {minutesToTime(rules.workStartMinutes)} · late after {minutesToTime(rules.lateAfterMinutes)} · under {formatDuration(rules.halfDayBelowMinutes)} worked counts as a half day · {rules.timezone}</span>
      {showHistoryLink && <Link href="/dashboard/attendance" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-indigo-600">My attendance<ArrowRight className="h-3.5 w-3.5" /></Link>}
    </div>

    {confirming && <Modal title="Check out for today?" description={`You have worked ${formatDuration(liveMinutes)} since checking in at ${formatClock(day.checkIn, rules.timezone)}. You cannot check in again today.`} onClose={() => !busy && setConfirming(false)}>
      {liveMinutes != null && liveMinutes < rules.halfDayBelowMinutes && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Checking out now will record today as a half day (less than {formatDuration(rules.halfDayBelowMinutes)} worked).</p>}
      <div className="mt-4"><Textarea label="Note (optional)" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} placeholder="Anything HR should know about today" /></div>
      <FormAlert message={actionError} />
      <div className="mt-5 flex justify-end gap-3"><Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button><Button loading={busy} onClick={() => void act("check-out")}>Check out</Button></div>
    </Modal>}
  </Card>;
}
