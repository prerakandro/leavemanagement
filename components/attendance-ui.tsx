"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Clock3, FileSpreadsheet, FileText, Plane, UserCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card, Skeleton } from "./ui/primitives";
import { ATTENDANCE_LABELS, type DayStatus } from "@/lib/shared/attendance";

const BADGE_STYLES: Record<DayStatus, string> = {
  PRESENT: "bg-green-50 text-green-700 ring-green-600/20",
  LATE: "bg-amber-50 text-amber-700 ring-amber-600/20",
  HALF_DAY: "bg-sky-50 text-sky-700 ring-sky-600/20",
  ON_LEAVE: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  ABSENT: "bg-red-50 text-red-700 ring-red-600/20",
  NOT_MARKED: "bg-slate-100 text-slate-600 ring-slate-500/20",
  WEEKEND: "bg-slate-100 text-slate-500 ring-slate-500/20",
  HOLIDAY: "bg-rose-50 text-rose-700 ring-rose-600/20",
  NOT_TRACKED: "bg-slate-100 text-slate-500 ring-slate-500/20",
};

export function AttendanceBadge({ status, late }: { status: DayStatus; late?: boolean }) {
  return <span className="inline-flex items-center gap-1.5">
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${BADGE_STYLES[status]}`}>{ATTENDANCE_LABELS[status]}</span>
    {late && status === "HALF_DAY" && <span className="text-xs font-medium text-amber-700">Late</span>}
  </span>;
}

/** Downloads a server-generated report; the server re-checks permissions and applies the same filters. */
export async function downloadReport(params: Record<string, string>) {
  const response = await fetch(`/api/reports/export?${new URLSearchParams(params)}`, { cache: "no-store" });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Could not generate the report");
  }
  const blob = await response.blob();
  const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "")?.[1] || `report.${params.format}`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Excel and PDF buttons for one report. `params` are the filters currently applied on screen. */
export function ExportButtons({ params, disabled, compact }: { params: Record<string, string>; disabled?: boolean; compact?: boolean }) {
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);
  async function run(format: "xlsx" | "pdf") {
    setBusy(format);
    try { await downloadReport({ ...params, format }); toast.success(`${format === "xlsx" ? "Excel" : "PDF"} report downloaded`); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not generate the report"); }
    finally { setBusy(null); }
  }
  const size = compact ? "min-h-9 px-3" : "";
  return <div className="flex gap-2">
    <Button variant="secondary" className={size} loading={busy === "xlsx"} disabled={disabled || busy !== null} onClick={() => void run("xlsx")} aria-label="Export to Excel">{busy !== "xlsx" && <FileSpreadsheet className="h-4 w-4 text-green-600" />}Excel</Button>
    <Button variant="secondary" className={size} loading={busy === "pdf"} disabled={disabled || busy !== null} onClick={() => void run("pdf")} aria-label="Export to PDF">{busy !== "pdf" && <FileText className="h-4 w-4 text-red-600" />}PDF</Button>
  </div>;
}

export function Pagination({ page, pageCount, total, onPage }: { page: number; pageCount: number; total?: number; onPage: (page: number) => void }) {
  return <div className="flex items-center justify-between border-t border-slate-100 px-4 py-4 sm:px-5">
    <p className="text-sm text-slate-500">Page {page} of {pageCount}{total != null && <span className="hidden sm:inline"> · {total} record{total === 1 ? "" : "s"}</span>}</p>
    <div className="flex gap-2">
      <Button variant="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span></Button>
      <Button variant="secondary" aria-label="Next page" disabled={page >= pageCount} onClick={() => onPage(page + 1)}><span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" /></Button>
    </div>
  </div>;
}

/** Small labelled figure used in summary rows. */
export function StatTile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-xl font-bold text-slate-900">{value}</p>{hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}</div>;
}

export const inputClass = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-3 focus:ring-indigo-100";

type Today = { total: number; checkedIn: number; late: number; onLeave: number; notMarked: number; dayType: string; holidayName: string | null };
/** Today's headcount for HR and admins, shown on their dashboards. */
export function TodayAttendanceCards({ href }: { href: string }) {
  const [data, setData] = useState<Today | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void fetch("/api/attendance/daily?pageSize=1", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) { setFailed(true); return; }
      const body = await response.json();
      setData({ ...body.summary, dayType: body.dayType, holidayName: body.holidayName });
    }).catch(() => setFailed(true));
  }, []);
  if (failed) return null;
  if (!data) return <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;
  const offDay = data.dayType === "WEEKEND" ? "Weekend" : data.dayType === "HOLIDAY" ? `Holiday · ${data.holidayName}` : null;
  const cards = [
    { label: "Present today", value: data.checkedIn, hint: `of ${data.total} employees`, icon: UserCheck, color: "bg-green-50 text-green-600" },
    { label: "Late today", value: data.late, hint: "checked in after the grace period", icon: Clock3, color: "bg-amber-50 text-amber-600" },
    { label: "On approved leave", value: data.onLeave, hint: "not counted as absent", icon: Plane, color: "bg-indigo-50 text-indigo-600" },
    { label: "Not checked in", value: data.notMarked, hint: offDay ? "not a working day" : "absent so far today", icon: UserX, color: "bg-red-50 text-red-600" },
  ];
  return <div className="space-y-3">
    <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Attendance today</h2>{offDay && <p className="text-xs text-slate-500">{offDay}</p>}</div><Link href={href} className="flex items-center gap-1 text-sm font-semibold text-indigo-600">Open attendance<ArrowRight className="h-4 w-4" /></Link></div>
    <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-4">
      {cards.map(({ label, value, hint, icon: Icon, color }) => <Card key={label} className="p-4 sm:p-5"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-medium text-slate-500 sm:text-sm">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p><p className="mt-0.5 truncate text-[11px] text-slate-500">{hint}</p></div><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon className="h-5 w-5" /></div></div></Card>)}
    </div>
  </div>;
}
