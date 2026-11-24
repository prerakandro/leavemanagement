"use client";
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, CircleDollarSign, FileClock, Pencil, Plus, Power, ShieldCheck, Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Select, Textarea } from "./ui/form";
import { Card, EmptyState, Skeleton } from "./ui/primitives";
import { FormAlert, Modal } from "./ui/overlay";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { fieldErrors } from "@/lib/shared/validation";
import { createLeaveTypeSchema, leaveCodeFromName, updateLeaveTypeSchema, leaveTypeConflicts } from "@/lib/shared/leave-policy";

export type LeaveType = {
  id: string; code: string; name: string; description: string | null; isPaid: boolean;
  annualAllowance: number | null; maxDaysPerRequest: number | null; minNoticeDays: number; minServiceDays: number;
  isActive: boolean; requestCount: number; customAllocations: number; updatedAt: string;
};
type ModalState = { kind: "create" } | { kind: "edit"; type: LeaveType } | { kind: "delete"; type: LeaveType } | { kind: "toggle"; type: LeaveType } | null;

export function PaidBadge({ isPaid }: { isPaid: boolean }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${isPaid ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20" : "bg-slate-100 text-slate-600 ring-slate-500/20"}`}>{isPaid ? "Paid" : "Unpaid"}</span>;
}
const limit = (value: number | null, suffix = "days") => value == null ? <span className="text-slate-400">No limit</span> : <>{value} {suffix}</>;

export default function LeaveTypeAdmin() {
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<ModalState>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/leave-types?all=1", { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load leave types"); setLoading(false); return; }
    setTypes((await res.json()).leaveTypes); setLoading(false);
  }, []);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);

  const close = useCallback(() => setModal(null), []);
  function open(next: ModalState) { setErrors({}); setModal(next); }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (modal?.kind !== "create" && modal?.kind !== "edit") return;
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {
      name: String(form.get("name") ?? ""),
      description: String(form.get("description") ?? ""),
      isPaid: form.get("isPaid") === "paid",
      annualAllowance: String(form.get("annualAllowance") ?? ""),
      maxDaysPerRequest: String(form.get("maxDaysPerRequest") ?? ""),
      minNoticeDays: String(form.get("minNoticeDays") ?? "") || "0",
      minServiceDays: String(form.get("minServiceDays") ?? "") || "0",
    };
    if (modal.kind === "create") body.code = String(form.get("code") ?? "");
    const check = (modal.kind === "create" ? createLeaveTypeSchema : updateLeaveTypeSchema).safeParse(body);
    if (!check.success) { setErrors(fieldErrors(check.error.issues)); return; }
    const conflicts = leaveTypeConflicts(check.data as { annualAllowance?: number | null; maxDaysPerRequest?: number | null });
    if (Object.keys(conflicts).length) { setErrors(conflicts); return; }
    setErrors({}); setSaving(true);
    const editing = modal.kind === "edit" ? modal.type : null;
    const res = await fetch(editing ? `/api/leave-types/${editing.id}` : "/api/leave-types", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ ...(data.fieldErrors || {}), form: data.fieldErrors ? "" : data.error || "Could not save leave type" }); return; }
    toast.success(editing ? "Leave type updated" : "Leave type created");
    setModal(null); await load();
  }

  async function toggle(type: LeaveType) {
    setSaving(true);
    const res = await fetch(`/api/leave-types/${type.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: !type.isActive }) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ form: data.error || "Could not update leave type" }); return; }
    toast.success(type.isActive ? `${type.name} deactivated` : `${type.name} activated`);
    setModal(null); await load();
  }

  async function remove(type: LeaveType) {
    setSaving(true);
    const res = await fetch(`/api/leave-types/${type.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ form: data.error || "Could not delete leave type" }); return; }
    toast.success("Leave type deleted"); setModal(null); await load();
  }

  const active = types.filter((t) => t.isActive);
  const stats = [
    { label: "Leave types", value: types.length, icon: Tags, color: "bg-indigo-50 text-indigo-600" },
    { label: "Active", value: active.length, icon: BadgeCheck, color: "bg-green-50 text-green-600" },
    { label: "Paid types", value: active.filter((t) => t.isPaid).length, icon: CircleDollarSign, color: "bg-emerald-50 text-emerald-600" },
    { label: "Unpaid types", value: active.filter((t) => !t.isPaid).length, icon: FileClock, color: "bg-amber-50 text-amber-600" },
  ];

  const actions = (type: LeaveType) => <div className="flex justify-end gap-1">
    <button aria-label={`Edit ${type.name}`} title="Edit" onClick={() => open({ kind: "edit", type })} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil className="h-4 w-4" /></button>
    <button aria-label={`${type.isActive ? "Deactivate" : "Activate"} ${type.name}`} title={type.isActive ? "Deactivate" : "Activate"} onClick={() => open({ kind: "toggle", type })} className={`rounded-lg p-2 ${type.isActive ? "text-amber-600 hover:bg-amber-50" : "text-green-600 hover:bg-green-50"}`}><Power className="h-4 w-4" /></button>
    <button aria-label={`Delete ${type.name}`} title="Delete" onClick={() => open({ kind: "delete", type })} className="rounded-lg p-2 text-red-500 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
  </div>;

  const editing = modal?.kind === "edit" ? modal.type : null;
  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-2xl font-bold text-slate-900">Leave types</h1><p className="mt-1 text-sm text-slate-500">Define leave types, paid or unpaid rules, allowances, limits and eligibility.</p></div>
      <Button onClick={() => open({ kind: "create" })}><Plus className="h-4 w-4" />Add leave type</Button>
    </div>

    <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{stats.map(({ label, value, icon: Icon, color }) =>
      <Card key={label} className="flex items-center gap-4 p-4"><div className={`flex h-10 w-10 items-center justify-center rounded-lg ${color}`}><Icon className="h-5 w-5" /></div><div><p className="text-xs font-medium text-slate-500">{label}</p><p className="text-xl font-bold text-slate-900">{value}</p></div></Card>)}
    </div>

    <Card>
      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : types.length === 0 ? <EmptyState title="No leave types yet" description="Create a leave type so employees can apply for leave." icon={<Tags className="h-10 w-10" />} />
        : <>
          <div className="hidden overflow-x-auto lg:block">
            <Table className="min-w-[960px]">
              <TableHeader><TableRow><TableHead>Leave type</TableHead><TableHead>Pay</TableHead><TableHead>Annual allowance</TableHead><TableHead>Max / request</TableHead><TableHead>Eligibility</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{types.map((type) => <TableRow key={type.id} className={`text-sm ${type.isActive ? "" : "bg-slate-50/60 text-slate-500"}`}>
                <TableCell><p className="font-semibold text-slate-900">{type.name}</p><p className="text-xs text-slate-500"><span className="font-mono">{type.code}</span>{type.requestCount > 0 && ` · ${type.requestCount} request${type.requestCount === 1 ? "" : "s"}`}</p>{type.description && <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">{type.description}</p>}</TableCell>
                <TableCell><PaidBadge isPaid={type.isPaid} /></TableCell>
                <TableCell className="font-medium">{limit(type.annualAllowance, "days / year")}{type.customAllocations > 0 && <p className="text-xs font-normal text-slate-500">{type.customAllocations} custom allocation{type.customAllocations === 1 ? "" : "s"}</p>}</TableCell>
                <TableCell>{limit(type.maxDaysPerRequest)}</TableCell>
                <TableCell className="text-xs text-slate-600"><p>Notice: {type.minNoticeDays ? `${type.minNoticeDays} day(s)` : "None"}</p><p>Service: {type.minServiceDays ? `${type.minServiceDays} day(s)` : "None"}</p></TableCell>
                <TableCell><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${type.isActive ? "bg-green-50 text-green-700 ring-green-600/20" : "bg-slate-100 text-slate-600 ring-slate-500/20"}`}>{type.isActive ? "ACTIVE" : "INACTIVE"}</span></TableCell>
                <TableCell>{actions(type)}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <ul className="stagger divide-y divide-slate-100 lg:hidden">{types.map((type) => <li key={type.id} className={`p-4 ${type.isActive ? "" : "bg-slate-50/60"}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="font-semibold text-slate-900">{type.name} {!type.isActive && <span className="text-xs font-medium text-slate-500">(inactive)</span>}</p><p className="font-mono text-xs text-slate-500">{type.code}</p></div>
              <PaidBadge isPaid={type.isPaid} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-50 p-2"><dt className="text-slate-500">Allowance</dt><dd className="font-semibold text-slate-800">{limit(type.annualAllowance, "/ year")}</dd></div>
              <div className="rounded-lg bg-slate-50 p-2"><dt className="text-slate-500">Max / request</dt><dd className="font-semibold text-slate-800">{limit(type.maxDaysPerRequest)}</dd></div>
              <div className="rounded-lg bg-slate-50 p-2"><dt className="text-slate-500">Notice</dt><dd className="font-semibold text-slate-800">{type.minNoticeDays ? `${type.minNoticeDays} day(s)` : "None"}</dd></div>
              <div className="rounded-lg bg-slate-50 p-2"><dt className="text-slate-500">Min. service</dt><dd className="font-semibold text-slate-800">{type.minServiceDays ? `${type.minServiceDays} day(s)` : "None"}</dd></div>
            </dl>
            <div className="mt-2">{actions(type)}</div>
          </li>)}</ul>
        </>}
    </Card>

    <Card className="flex gap-3 p-4 text-sm text-slate-600"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" /><p>Policy changes apply to <strong>new</strong> leave requests only. Submitted requests keep the leave type name, paid status and day count they were created with, so past records never change.</p></Card>

    {(modal?.kind === "create" || modal?.kind === "edit") && <Modal size="lg" title={editing ? `Edit ${editing.name}` : "Add leave type"} description={editing ? "Changes apply to new requests only." : "Employees can apply for this leave type once it is active."} onClose={close}>
      <FormAlert message={errors.form} />
      <form onSubmit={save} noValidate className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name *" name="name" defaultValue={editing?.name ?? ""} error={errors.name} maxLength={60} placeholder="e.g. Casual Leave" required autoFocus
            onChange={editing ? undefined : (e) => { const code = e.currentTarget.form?.elements.namedItem("code") as HTMLInputElement | null; if (code && !code.dataset.touched) code.value = leaveCodeFromName(e.target.value); }} />
          {editing
            ? <div><p className="mb-1.5 block text-sm font-medium text-slate-700">Code</p><p className="flex min-h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-600">{editing.code}</p><p className="mt-1 text-xs text-slate-500">Codes cannot change because past requests use them.</p></div>
            : <Input label="Code" name="code" error={errors.code} maxLength={30} placeholder="CASUAL" className="font-mono uppercase" onInput={(e) => { e.currentTarget.dataset.touched = "1"; }} />}
        </div>
        <Textarea label="Description" name="description" defaultValue={editing?.description ?? ""} error={errors.description} maxLength={300} placeholder="When employees should use this leave type" />
        <Select label="Pay type *" name="isPaid" defaultValue={editing ? (editing.isPaid ? "paid" : "unpaid") : "paid"} error={errors.isPaid}>
          <option value="paid">Paid — employee is paid during this leave</option>
          <option value="unpaid">Unpaid — salary is not paid for these days</option>
        </Select>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Input label="Annual allowance (days)" name="annualAllowance" type="number" min={0} max={365} step={1} inputMode="numeric" defaultValue={editing?.annualAllowance ?? ""} error={errors.annualAllowance} placeholder="Leave empty for no limit" /><p className="mt-1 text-xs text-slate-500">Default days per employee each year.</p></div>
          <div><Input label="Maximum days per request" name="maxDaysPerRequest" type="number" min={1} max={365} step={1} inputMode="numeric" defaultValue={editing?.maxDaysPerRequest ?? ""} error={errors.maxDaysPerRequest} placeholder="Leave empty for no limit" /><p className="mt-1 text-xs text-slate-500">Longest single request allowed.</p></div>
          <div><Input label="Minimum notice (days)" name="minNoticeDays" type="number" min={0} max={365} step={1} inputMode="numeric" defaultValue={editing?.minNoticeDays ?? 0} error={errors.minNoticeDays} /><p className="mt-1 text-xs text-slate-500">How far ahead employees must apply. 0 = same day.</p></div>
          <div><Input label="Eligible after service (days)" name="minServiceDays" type="number" min={0} max={3650} step={1} inputMode="numeric" defaultValue={editing?.minServiceDays ?? 0} error={errors.minServiceDays} /><p className="mt-1 text-xs text-slate-500">Days since joining date. 0 = from day one.</p></div>
        </div>
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end"><Button variant="secondary" type="button" onClick={close}>Cancel</Button><Button type="submit" loading={saving}>{editing ? "Save changes" : "Create leave type"}</Button></div>
      </form>
    </Modal>}

    {modal?.kind === "toggle" && <Modal title={modal.type.isActive ? `Deactivate ${modal.type.name}?` : `Activate ${modal.type.name}?`} onClose={close}
      description={modal.type.isActive ? "Employees will no longer be able to apply for this leave type. Existing requests and balances are kept." : "Employees will be able to apply for this leave type again."}>
      <FormAlert message={errors.form} />
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={close}>Cancel</Button><Button variant={modal.type.isActive ? "danger" : "primary"} loading={saving} onClick={() => void toggle(modal.type)}>{modal.type.isActive ? "Deactivate" : "Activate"}</Button></div>
    </Modal>}

    {modal?.kind === "delete" && <Modal title={`Delete ${modal.type.name}?`} onClose={close}
      description={modal.type.requestCount > 0 ? undefined : `This permanently deletes the leave type${modal.type.customAllocations ? ` and its ${modal.type.customAllocations} custom allocation(s)` : ""}.`}>
      <FormAlert message={errors.form} />
      {modal.type.requestCount > 0 && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">This leave type is used by {modal.type.requestCount} leave request(s), so it can’t be deleted without losing history. Deactivate it instead.</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        {modal.type.requestCount > 0
          ? modal.type.isActive && <Button variant="danger" onClick={() => open({ kind: "toggle", type: modal.type })}>Deactivate instead</Button>
          : <Button variant="danger" loading={saving} onClick={() => void remove(modal.type)}>Delete leave type</Button>}
      </div>
    </Modal>}
  </div>;
}
