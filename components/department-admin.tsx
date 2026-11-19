"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Eye, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Textarea } from "./ui/form";
import { Avatar, Badge, Card, EmptyState, Skeleton } from "./ui/primitives";
import { Drawer, FormAlert, Modal } from "./ui/overlay";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { departmentSchema, fieldErrors } from "@/lib/shared/validation";

type Department = { id: string; name: string; description: string | null; createdAt: string; updatedAt: string; employeeCount: number; activeEmployeeCount: number };
type DepartmentDetail = Department & { employees: Array<{ id: string; name: string; email: string; employeeId: string | null; designation: string | null; isActive: boolean }> };
type ModalState = { kind: "create" } | { kind: "edit"; department: Department } | { kind: "delete"; department: Department } | null;

export default function DepartmentAdmin() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [unassigned, setUnassigned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ModalState>(null);
  const [detail, setDetail] = useState<DepartmentDetail | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/departments?${new URLSearchParams({ search })}`, { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load departments"); setLoading(false); return; }
    const data = await res.json();
    setDepartments(data.departments); setUnassigned(data.unassignedEmployees ?? 0); setLoading(false);
  }, [search]);
  useEffect(() => { const timer = setTimeout(() => void load(), search ? 300 : 0); return () => clearTimeout(timer); }, [load, search]);

  const closeModal = useCallback(() => setModal(null), []);
  const closeDetail = useCallback(() => setDetail(null), []);
  function open(next: ModalState) { setErrors({}); setModal(next); }

  async function view(id: string) {
    const res = await fetch(`/api/departments/${id}`, { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load department"); return; }
    setDetail((await res.json()).department);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || modal.kind === "delete") return;
    const form = new FormData(event.currentTarget);
    const body = { name: String(form.get("name") ?? ""), description: String(form.get("description") ?? "") };
    const check = departmentSchema.safeParse(body);
    if (!check.success) { setErrors(fieldErrors(check.error.issues)); return; }
    setErrors({}); setSaving(true);
    const editing = modal.kind === "edit" ? modal.department : null;
    const res = await fetch(editing ? `/api/departments/${editing.id}` : "/api/departments", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ ...(data.fieldErrors || {}), form: data.fieldErrors ? "" : data.error || "Could not save department" }); return; }
    toast.success(editing ? "Department updated" : "Department created");
    setModal(null); await load();
    if (editing && detail?.id === editing.id) await view(editing.id);
  }

  async function remove(department: Department) {
    setSaving(true);
    const res = await fetch(`/api/departments/${department.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ form: data.error || "Could not delete department" }); return; }
    toast.success("Department deleted"); setModal(null);
    if (detail?.id === department.id) setDetail(null);
    await load();
  }

  const totalEmployees = departments.reduce((sum, d) => sum + d.employeeCount, 0);
  const actions = (department: Department) => <div className="flex justify-end gap-1">
    <button aria-label={`View ${department.name}`} onClick={() => void view(department.id)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Eye className="h-4 w-4" /></button>
    <button aria-label={`Edit ${department.name}`} onClick={() => open({ kind: "edit", department })} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil className="h-4 w-4" /></button>
    <button aria-label={`Delete ${department.name}`} onClick={() => open({ kind: "delete", department })} className="rounded-lg p-2 text-red-500 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
  </div>;

  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-2xl font-bold text-slate-900">Departments</h1><p className="mt-1 text-sm text-slate-500">Create departments and organize employees into them.</p></div>
      <Button onClick={() => open({ kind: "create" })}><Plus className="h-4 w-4" />Add department</Button>
    </div>

    <div className="stagger grid gap-4 sm:grid-cols-3">
      <Card className="flex items-center gap-4 p-4"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><Building2 className="h-5 w-5" /></div><div><p className="text-xs font-medium text-slate-500">Departments</p><p className="text-xl font-bold text-slate-900">{departments.length}</p></div></Card>
      <Card className="flex items-center gap-4 p-4"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600"><Users className="h-5 w-5" /></div><div><p className="text-xs font-medium text-slate-500">Assigned employees</p><p className="text-xl font-bold text-slate-900">{totalEmployees}</p></div></Card>
      <Link href="/admin/employees?department=none" className="block"><Card className="flex h-full items-center gap-4 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600"><Users className="h-5 w-5" /></div><div className="flex-1"><p className="text-xs font-medium text-slate-500">Unassigned employees</p><p className="text-xl font-bold text-slate-900">{unassigned}</p></div><ArrowRight className="h-4 w-4 text-slate-400" /></Card></Link>
    </div>

    <Card>
      <div className="border-b border-slate-100 p-4">
        <div className="relative sm:max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input aria-label="Search departments" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search departments" className="pl-9" /></div>
      </div>
      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : departments.length === 0 ? <EmptyState title={search ? "No departments found" : "No departments yet"} description={search ? "Try a different search." : "Create a department to start organizing employees."} icon={<Building2 className="h-10 w-10" />} />
        : <>
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[720px]">
              <TableHeader><TableRow><TableHead>Department</TableHead><TableHead>Employees</TableHead><TableHead>Last updated</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{departments.map((department) => <TableRow key={department.id} onClick={() => void view(department.id)} className="cursor-pointer text-sm hover:bg-slate-50">
                <TableCell><p className="font-semibold text-slate-900">{department.name}</p><p className="max-w-md truncate text-xs text-slate-500">{department.description || "No description"}</p></TableCell>
                <TableCell><span className="font-semibold text-slate-900">{department.employeeCount}</span><span className="text-xs text-slate-500"> · {department.activeEmployeeCount} active</span></TableCell>
                <TableCell className="text-slate-600">{new Date(department.updatedAt).toLocaleDateString()}</TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>{actions(department)}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <ul className="stagger divide-y divide-slate-100 md:hidden">{departments.map((department) => <li key={department.id} className="flex items-start justify-between gap-3 p-4">
            <button className="min-w-0 text-left" onClick={() => void view(department.id)}>
              <p className="font-semibold text-slate-900">{department.name}</p>
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{department.description || "No description"}</p>
              <p className="mt-1 text-xs text-slate-600">{department.employeeCount} employees · {department.activeEmployeeCount} active</p>
            </button>
            {actions(department)}
          </li>)}</ul>
        </>}
    </Card>

    {detail && <Drawer eyebrow="Department" title={detail.name} onClose={closeDetail} footer={<>
      <Button variant="secondary" className="flex-1" onClick={() => open({ kind: "edit", department: detail })}><Pencil className="h-4 w-4" />Edit</Button>
      <Link href={`/admin/employees?department=${encodeURIComponent(detail.id)}`} className="flex-1"><Button className="w-full">Manage employees<ArrowRight className="h-4 w-4" /></Button></Link>
    </>}>
      <div className="space-y-5">
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Description</p><p className="mt-1 text-sm text-slate-800">{detail.description || "No description"}</p></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 p-3"><p className="text-xs text-slate-500">Employees</p><p className="text-lg font-bold text-slate-900">{detail.employeeCount}</p></div>
          <div className="rounded-lg border border-slate-200 p-3"><p className="text-xs text-slate-500">Created</p><p className="text-sm font-semibold text-slate-900">{new Date(detail.createdAt).toLocaleDateString()}</p></div>
        </div>
        <section>
          <h3 className="text-sm font-semibold text-slate-900">Members</h3>
          {detail.employees.length === 0 ? <p className="mt-2 text-sm text-slate-500">No employees assigned yet. Assign employees from the Employees page.</p>
            : <ul className="stagger mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">{detail.employees.map((employee) => <li key={employee.id} className="flex items-center gap-3 p-3">
              <Avatar name={employee.name} className="h-9 w-9" />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{employee.name}</p><p className="truncate text-xs text-slate-500">{[employee.employeeId, employee.designation].filter(Boolean).join(" · ") || employee.email}</p></div>
              <Badge status={employee.isActive ? "ACTIVE" : "INACTIVE"} />
            </li>)}</ul>}
          {detail.employeeCount > detail.employees.length && <p className="mt-2 text-xs text-slate-500">Showing first {detail.employees.length} of {detail.employeeCount}.</p>}
        </section>
      </div>
    </Drawer>}

    {(modal?.kind === "create" || modal?.kind === "edit") && <Modal title={modal.kind === "create" ? "Add department" : "Edit department"} onClose={closeModal}>
      <FormAlert message={errors.form} />
      <form onSubmit={save} noValidate className="mt-5 space-y-4">
        <Input label="Department name *" name="name" defaultValue={modal.kind === "edit" ? modal.department.name : ""} error={errors.name} maxLength={80} placeholder="e.g. Engineering" required autoFocus />
        <Textarea label="Description" name="description" defaultValue={modal.kind === "edit" ? modal.department.description ?? "" : ""} error={errors.description} maxLength={300} placeholder="What this department is responsible for" />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" type="button" onClick={closeModal}>Cancel</Button><Button type="submit" loading={saving}>{modal.kind === "create" ? "Create department" : "Save changes"}</Button></div>
      </form>
    </Modal>}

    {modal?.kind === "delete" && <Modal title="Delete department?" onClose={closeModal}
      description={modal.department.employeeCount > 0 ? undefined : `“${modal.department.name}” will be permanently deleted.`}>
      <FormAlert message={errors.form} />
      {modal.department.employeeCount > 0 && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
        “{modal.department.name}” still has {modal.department.employeeCount} employee(s). Reassign them to another department before deleting it.{" "}
        <Link className="font-semibold underline" href={`/admin/employees?department=${encodeURIComponent(modal.department.id)}`}>View employees</Link>
      </p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={closeModal}>Cancel</Button>
        <Button variant="danger" loading={saving} disabled={modal.department.employeeCount > 0} onClick={() => void remove(modal.department)}>Delete department</Button>
      </div>
    </Modal>}
  </div>;
}
