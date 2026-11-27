"use client";
import { useEffect, useState } from "react";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/form";
import { FormAlert } from "./ui/overlay";
import { createEmployeeSchema, fieldErrors, updateEmployeeSchema } from "@/lib/shared/validation";

export type DepartmentOption = { id: string; name: string };
export type Employee = {
  id: string; name: string; email: string; role: string; isActive: boolean;
  employeeId: string | null; phone: string | null; designation: string | null; joiningDate: string | null;
  departmentId: string | null; department: { id: string; name: string } | null;
  managerId?: string | null; manager?: { id: string; name: string; isActive: boolean } | null; reportCount?: number;
  createdAt: string; invitationPending: boolean;
};

type Props = {
  mode: "create" | "edit";
  employee?: Employee | null;
  departments: DepartmentOption[];
  designations: string[];
  onCancel: () => void;
  onSaved: (result: { emailSent?: boolean }) => void;
};

const today = () => new Date().toISOString().slice(0, 10);

export function EmployeeForm({ mode, employee, departments, designations, onCancel, onSaved }: Props) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [managers, setManagers] = useState<Array<{ id: string; name: string; role: string; designation: string | null }>>([]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/users/managers", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => { if (!cancelled && d) setManagers(d.managers); });
    return () => { cancelled = true; };
  }, []);
  const managerOptions = managers.filter((m) => m.id !== employee?.id);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "");
    const body: Record<string, unknown> = {
      name: value("name"), email: value("email"), employeeId: value("employeeId"), phone: value("phone"),
      designation: value("designation"), departmentId: value("departmentId"), joiningDate: value("joiningDate"), role: value("role"),
      managerId: value("managerId"),
    };
    if (mode === "edit") {
      body.isActive = value("isActive") === "true";
      if (body.role === employee?.role) delete body.role; // unchanged role
      if ((body.managerId || null) === (employee?.managerId ?? null)) delete body.managerId; // unchanged manager
    }

    const check = (mode === "create" ? createEmployeeSchema : updateEmployeeSchema).safeParse(body);
    if (!check.success) { setErrors(fieldErrors(check.error.issues)); return; }

    setErrors({}); setSaving(true);
    const res = await fetch(mode === "create" ? "/api/users" : `/api/users/${employee?.id}`, {
      method: mode === "create" ? "POST" : "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ ...(data.fieldErrors || {}), form: data.error || "Could not save employee" }); return; }
    onSaved({ emailSent: data.emailSent });
  }

  const formError = errors.form && Object.keys(errors).length === 1 ? errors.form : errors.form ? "Please correct the highlighted fields" : undefined;
  return <form onSubmit={submit} noValidate className="mt-5 space-y-5">
    <FormAlert message={formError} />
    <fieldset className="space-y-4">
      <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Personal details</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Full name *" name="name" defaultValue={employee?.name} error={errors.name} autoComplete="off" maxLength={100} required />
        <Input label="Email *" name="email" type="email" defaultValue={employee?.email} error={errors.email} autoComplete="off" required />
        <Input label="Phone number" name="phone" type="tel" defaultValue={employee?.phone ?? ""} error={errors.phone} placeholder="+91 98765 43210" maxLength={20} />
        <Input label="Employee ID" name="employeeId" defaultValue={employee?.employeeId ?? ""} error={errors.employeeId} placeholder={mode === "create" ? "Auto-generated if blank" : "e.g. EMP-0001"} maxLength={30} />
      </div>
    </fieldset>
    <fieldset className="space-y-4">
      <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Job details</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Department" name="departmentId" defaultValue={employee?.departmentId ?? ""} error={errors.departmentId}>
          <option value="">No department</option>
          {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </Select>
        <div>
          <Input label="Designation" name="designation" list="designation-options" defaultValue={employee?.designation ?? ""} error={errors.designation} placeholder="e.g. Software Engineer" maxLength={100} />
          <datalist id="designation-options">{designations.map((designation) => <option key={designation} value={designation} />)}</datalist>
        </div>
        <Input label="Joining date" name="joiningDate" type="date" defaultValue={employee ? employee.joiningDate ?? "" : today()} error={errors.joiningDate} />
        <Select label="Role *" name="role" defaultValue={employee?.role ?? "EMPLOYEE"} error={errors.role}>
          <option value="EMPLOYEE">Employee</option>
          <option value="MANAGER">Manager (approves direct reports)</option>
          <option value="HR">HR (final leave approval)</option>
          <option value="ADMIN">Admin</option>
        </Select>
        <Select label="Reporting manager" name="managerId" defaultValue={employee?.managerId ?? ""} error={errors.managerId} key={managerOptions.length}>
          <option value="">No manager (requests go straight to HR)</option>
          {managerOptions.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.role === "HR" ? "HR" : m.role === "ADMIN" ? "Admin" : "Manager"}{m.designation ? ` (${m.designation})` : ""}</option>)}
          {employee?.manager && !managerOptions.some((m) => m.id === employee.manager?.id) && <option value={employee.manager.id}>{employee.manager.name} (inactive or no longer a manager)</option>}
        </Select>
        {mode === "edit" && <Select label="Status" name="isActive" defaultValue={employee?.isActive ? "true" : "false"}>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </Select>}
      </div>
      {departments.length === 0 && <p className="text-xs text-slate-500">No departments yet. Create them on the Departments page to assign employees.</p>}
      <p className="text-xs text-slate-500">Leave requests go to the reporting manager first, then to HR for final approval. Only users with the Manager, HR or Admin role can be selected as a manager.</p>
    </fieldset>
    {mode === "create" && <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-700">The employee receives an invitation email to set their own password. No password is required from the admin.</p>}
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="secondary" type="button" onClick={onCancel}>Cancel</Button>
      <Button type="submit" loading={saving}>{mode === "create" ? "Add employee" : "Save changes"}</Button>
    </div>
  </form>;
}
