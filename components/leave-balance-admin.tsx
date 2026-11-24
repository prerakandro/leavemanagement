"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pencil, Search, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/form";
import { Avatar, Card, EmptyState, Skeleton } from "./ui/primitives";
import { FormAlert, Modal } from "./ui/overlay";
import { PaidBadge } from "./leave-type-admin";
import { allocationError, type BalanceSummary } from "@/lib/shared/leave-policy";

type Employee = { id: string; name: string; email: string; employeeId: string | null; designation: string | null; isActive: boolean; joiningDate: string | null; department: { id: string; name: string } | null; balances: BalanceSummary[] };
type TypeInfo = { code: string; name: string; isPaid: boolean; annualAllowance: number | null };
type Editing = { employee: Employee; balance: BalanceSummary };

/** "remaining / allocated" pill with a usage bar. */
export function BalanceCell({ balance, onClick }: { balance: BalanceSummary; onClick?: () => void }) {
  const unlimited = balance.allocated == null;
  const consumed = balance.used + balance.pending;
  const percent = unlimited || !balance.allocated ? 0 : Math.min(100, Math.round((consumed / balance.allocated) * 100));
  const low = !unlimited && balance.remaining === 0;
  const Wrapper = onClick ? "button" : "div";
  return <Wrapper type={onClick ? "button" : undefined} onClick={onClick} className={`group w-full min-w-28 rounded-lg border p-2 text-left transition ${onClick ? "hover:border-indigo-300 hover:bg-indigo-50/40" : ""} ${low ? "border-red-200 bg-red-50/40" : "border-slate-200"}`}>
    <div className="flex items-baseline justify-between gap-2">
      <span className={`text-sm font-bold ${low ? "text-red-700" : "text-slate-900"}`}>{unlimited ? "∞" : balance.remaining}<span className="text-xs font-medium text-slate-400">{unlimited ? "" : ` / ${balance.allocated}`}</span></span>
      {onClick && <Pencil className="h-3 w-3 text-slate-300 group-hover:text-indigo-500" />}
    </div>
    {!unlimited && <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full origin-left animate-grow-x rounded-full bg-indigo-500" style={{ width: `${percent}%` }} /></div>}
    <p className="mt-1 text-[11px] text-slate-500">{balance.used} used{balance.pending ? ` · ${balance.pending} pending` : ""}{balance.isCustom ? " · custom" : ""}</p>
  </Wrapper>;
}

export default function LeaveBalanceAdmin() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ employees: Employee[]; leaveTypes: TypeInfo[]; total: number; pageCount: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/departments", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => { if (!cancelled && d) setDepartments(d.departments); });
    return () => { cancelled = true; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ year: String(year), search, department, page: String(page), pageSize: "10" });
    const res = await fetch(`/api/admin/leave-balances?${params}`, { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load leave balances"); setLoading(false); return; }
    setData(await res.json()); setLoading(false);
  }, [year, search, department, page]);
  useEffect(() => { const timer = setTimeout(() => void load(), search ? 300 : 0); return () => clearTimeout(timer); }, [load, search]);

  const close = useCallback(() => setEditing(null), []);
  function startEdit(employee: Employee, balance: BalanceSummary) { setEditing({ employee, balance }); setValue(balance.allocated == null ? "" : String(balance.allocated)); setError(""); }

  const policy = editing ? data?.leaveTypes.find((t) => t.code === editing.balance.leaveType) : undefined;

  async function submit(allocated: number | null) {
    if (!editing) return;
    if (allocated != null && (!Number.isInteger(allocated) || allocated < 0 || allocated > 365)) { setError("Allocation must be a whole number between 0 and 365"); return; }
    const problem = allocationError(allocated ?? policy?.annualAllowance ?? null, editing.balance.used);
    if (problem) { setError(problem); return; }
    setSaving(true); setError("");
    const res = await fetch("/api/admin/leave-balances", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: editing.employee.id, leaveType: editing.balance.leaveType, year, allocated }) });
    const body = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setError(body.error || "Could not save allocation"); return; }
    toast.success(allocated == null ? "Allocation reset to policy default" : "Allocation updated");
    setEditing(null); await load();
  }

  const preview = editing ? (() => {
    const allocated = value.trim() === "" ? null : Number(value);
    if (allocated == null || Number.isNaN(allocated)) return null;
    return Math.max(0, allocated - editing.balance.used - editing.balance.pending);
  })() : null;

  const types = data?.leaveTypes ?? [];
  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-2xl font-bold text-slate-900">Leave balances</h1><p className="mt-1 text-sm text-slate-500">Allocated, used and remaining leave per employee. Click a balance to assign a custom allowance.</p></div>
      <div className="flex items-center gap-2">
        <Button variant="secondary" aria-label="Previous year" className="px-2.5" onClick={() => { setYear((y) => y - 1); setPage(1); }}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-16 text-center text-lg font-bold text-slate-900">{year}</span>
        <Button variant="secondary" aria-label="Next year" className="px-2.5" disabled={year >= currentYear + 1} onClick={() => { setYear((y) => y + 1); setPage(1); }}><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>

    <Card>
      <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row">
        <div className="relative sm:w-72"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input aria-label="Search employees" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, email or ID" className="pl-9" /></div>
        <select aria-label="Filter by department" value={department} onChange={(e) => { setDepartment(e.target.value); setPage(1); }} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-indigo-500 sm:w-56">
          <option value="all">All departments</option><option value="none">No department</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>

      {loading && !data ? <div className="space-y-3 p-5"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        : types.length === 0 ? <EmptyState title="No active leave types" description="Create a leave type first, then balances appear here." icon={<Wallet className="h-10 w-10" />} />
        : !data || data.employees.length === 0 ? <EmptyState title="No employees found" description={search ? "Try a different search." : "Active employees will appear here."} icon={<Wallet className="h-10 w-10" />} />
        : <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="sticky left-0 z-10 bg-white px-4 py-3">Employee</th>
                {types.map((t) => <th key={t.code} className="px-3 py-3"><span className="block normal-case text-slate-700">{t.name}</span><span className="font-normal normal-case">{t.isPaid ? "Paid" : "Unpaid"} · {t.annualAllowance == null ? "no limit" : `${t.annualAllowance}/yr`}</span></th>)}
              </tr></thead>
              <tbody>{data.employees.map((employee) => <tr key={employee.id} className="border-b border-slate-100 align-top last:border-0">
                <td className="sticky left-0 z-10 bg-white px-4 py-3"><div className="flex items-center gap-3"><Avatar name={employee.name} className="h-9 w-9" /><div className="min-w-0"><p className="max-w-44 truncate font-semibold text-slate-900">{employee.name}</p><p className="max-w-44 truncate text-xs text-slate-500">{[employee.employeeId, employee.department?.name].filter(Boolean).join(" · ") || employee.email}</p></div></div></td>
                {types.map((t) => { const b = employee.balances.find((x) => x.leaveType === t.code); return <td key={t.code} className="px-3 py-3">{b && <BalanceCell balance={b} onClick={() => startEdit(employee, b)} />}</td>; })}
              </tr>)}</tbody>
            </table>
          </div>
          <ul className="stagger divide-y divide-slate-100 md:hidden">{data.employees.map((employee) => <li key={employee.id} className="p-4">
            <div className="flex items-center gap-3"><Avatar name={employee.name} className="h-9 w-9" /><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{employee.name}</p><p className="truncate text-xs text-slate-500">{[employee.employeeId, employee.department?.name].filter(Boolean).join(" · ") || employee.email}</p></div></div>
            <div className="mt-3 grid grid-cols-2 gap-2">{employee.balances.map((b) => <div key={b.leaveType}><p className="mb-1 truncate text-xs font-medium text-slate-600">{b.name}</p><BalanceCell balance={b} onClick={() => startEdit(employee, b)} /></div>)}</div>
          </li>)}</ul>
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4">
            <p className="text-sm text-slate-500">{data.total} employee{data.total === 1 ? "" : "s"} · Page {page} of {data.pageCount}</p>
            <div className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span></Button><Button variant="secondary" disabled={page >= data.pageCount} onClick={() => setPage((p) => p + 1)}><span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" /></Button></div>
          </div>
        </div>}
    </Card>

    <p className="text-xs text-slate-500">Balances follow each leave type’s annual allowance unless a custom allocation is set. Used = approved days, pending = days awaiting approval; remaining = allocated − used − pending. Requests count toward the year they start in. Manage defaults in <Link href="/admin/leave-types" className="font-semibold text-indigo-600">Leave types</Link>.</p>

    {editing && <Modal title={`${editing.balance.name} · ${year}`} description={`${editing.employee.name}${editing.employee.employeeId ? ` (${editing.employee.employeeId})` : ""}`} onClose={close}>
      <div className="mt-4 flex items-center gap-2"><PaidBadge isPaid={editing.balance.isPaid} /><span className="text-xs text-slate-500">Policy default: {policy?.annualAllowance == null ? "no annual limit" : `${policy.annualAllowance} days`}</span></div>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Allocated", editing.balance.allocated ?? "∞"], ["Used", editing.balance.used], ["Pending", editing.balance.pending], ["Remaining", editing.balance.remaining ?? "∞"]].map(([label, v]) => <div key={label} className="rounded-lg bg-slate-50 p-3"><dt className="text-xs text-slate-500">{label}</dt><dd className="text-lg font-bold text-slate-900">{v}</dd></div>)}
      </dl>
      <FormAlert message={error} />
      <form className="mt-5 space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); if (value.trim() === "") { setError("Enter a number of days, or use “Reset to default”"); return; } void submit(Number(value)); }}>
        <Input label={`Custom allocation for ${year} (days)`} type="number" min={editing.balance.used} max={365} step={1} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        <p className="text-xs text-slate-500">Minimum {editing.balance.used} (already approved).{preview != null && ` Remaining after saving: ${preview} day${preview === 1 ? "" : "s"}.`}</p>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="ghost" disabled={!editing.balance.isCustom || saving} onClick={() => void submit(null)}>Reset to default</Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row"><Button type="button" variant="secondary" onClick={close}>Cancel</Button><Button type="submit" loading={saving}>Save allocation</Button></div>
        </div>
      </form>
    </Modal>}
  </div>;
}
