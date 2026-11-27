"use client";
import { useCallback, useEffect, useState } from "react";
import { Ban, Briefcase, Building2, CalendarDays, CheckCircle2, Circle, Eye, FilterX, Hash, Mail, MoreHorizontal, Pencil, Phone, Plus, RotateCcw, Search, Trash2, UserCheck, UserX, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/form";
import { Avatar, Badge, Card, EmptyState, Skeleton } from "./ui/primitives";
import { Drawer, FormAlert, Modal } from "./ui/overlay";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { EmployeeForm, type DepartmentOption, type Employee } from "./employee-form";
import { onboardingSteps } from "@/lib/shared/validation";

type Summary = { total: number; active: number; inactive: number };
type Profile = { user: Employee; leaves: Record<string, number> };
type ModalState = { kind: "create" } | { kind: "edit"; employee: Employee } | { kind: "delete"; employee: Employee } | { kind: "status"; employee: Employee } | null;

const formatDate = (value: string | null) => value ? new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString() : "—";

export default function UserAdmin({ initialDepartment = "all" }: { initialDepartment?: string }) {
  const [users, setUsers] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("ALL");
  const [status, setStatus] = useState("all");
  const [department, setDepartment] = useState(initialDepartment);
  const [designation, setDesignation] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Summary>({ total: 0, active: 0, inactive: 0 });
  const [designations, setDesignations] = useState<string[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [formError, setFormError] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ search, page: String(page), pageSize: "10", role, status, department, designation });
    const res = await fetch(`/api/users?${params}`, { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load employees"); setLoading(false); return; }
    const data = await res.json();
    setUsers(data.users); setPageCount(data.pageCount || 1); setTotal(data.total || 0);
    setDesignations(data.designations || []); setSummary(data.summary || { total: 0, active: 0, inactive: 0 });
    setLoading(false);
  }, [department, designation, page, role, search, status]);


  useEffect(() => { const timer = setTimeout(() => void load(), search ? 300 : 0); return () => clearTimeout(timer); }, [load, search]);
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/departments", { cache: "no-store" }).then(async (res) => {
      if (!res.ok || cancelled) return;
      const data = await res.json();
      if (!cancelled) setDepartments((data.departments || []).map((d: DepartmentOption) => ({ id: d.id, name: d.name })));
    });
    return () => { cancelled = true; };
  }, []);

  const closeModal = useCallback(() => setModal(null), []);
  const closeProfile = useCallback(() => setProfile(null), []);
  const filtersActive = Boolean(search) || role !== "ALL" || status !== "all" || department !== "all" || Boolean(designation);
  function resetFilters() { setSearch(""); setRole("ALL"); setStatus("all"); setDepartment("all"); setDesignation(""); setPage(1); }
  function open(next: ModalState) { setMenu(null); setFormError(""); setModal(next); }

  async function openProfile(id: string) {
    setMenu(null);
    const res = await fetch(`/api/users/${id}`, { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load employee profile"); return; }
    setProfile(await res.json());
  }
  async function refresh(profileId?: string) {
    await load();
    if (profileId && profile?.user.id === profileId) await openProfile(profileId);
  }

  async function sendAccountEmail(userId: string, kind: "invitation" | "reset-password") {
    setMenu(null);
    const res = await fetch(`/api/users/${userId}/${kind}`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || "Could not send email"); return; }
    if (data.emailSent === false) toast.warning("Saved, but the email could not be sent");
    else toast.success(kind === "invitation" ? "Invitation resent" : "Password reset email sent");
    await refresh(userId);
  }

  async function toggleStatus(employee: Employee) {
    const res = await fetch(`/api/users/${employee.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: !employee.isActive }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setFormError(data.error || "Action failed"); return; }
    toast.success(employee.isActive ? "Employee deactivated" : "Employee reactivated");
    setModal(null); await refresh(employee.id);
  }

  async function remove(event: React.FormEvent<HTMLFormElement>, employee: Employee) {
    event.preventDefault(); setFormError("");
    const form = new FormData(event.currentTarget);
    const res = await fetch(`/api/users/${employee.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmEmail: form.get("confirmEmail") }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setFormError(data.error || "Could not delete employee"); return; }
    toast.success("Employee deleted"); setModal(null);
    if (profile?.user.id === employee.id) setProfile(null);
    await load();
  }

  function actionMenu(employee: Employee, upward = false) {
    const item = "flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-slate-50";
    return <>
      <button aria-label="Close actions menu" tabIndex={-1} onClick={() => setMenu(null)} className="fixed inset-0 z-10 cursor-default" />
      <div className={`absolute right-4 ${upward ? "bottom-12" : "top-12"} z-20 w-52 animate-menu-in rounded-lg border border-slate-200 bg-white p-1 text-left shadow-lg ${upward ? "origin-bottom-right" : "origin-top-right"}`}>
        <button onClick={() => void openProfile(employee.id)} className={item}><Eye className="h-4 w-4" />View profile</button>
        <button onClick={() => open({ kind: "edit", employee })} className={item}><Pencil className="h-4 w-4" />Edit</button>
        {employee.invitationPending && <button onClick={() => void sendAccountEmail(employee.id, "invitation")} className={item}><Mail className="h-4 w-4" />Resend invitation</button>}
        <button onClick={() => void sendAccountEmail(employee.id, "reset-password")} className={item}><Mail className="h-4 w-4" />Send password reset</button>
        <button onClick={() => open({ kind: "status", employee })} className={item}>{employee.isActive ? <Ban className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}{employee.isActive ? "Deactivate" : "Reactivate"}</button>
        <button onClick={() => open({ kind: "delete", employee })} className={`${item} text-red-600 hover:bg-red-50`}><Trash2 className="h-4 w-4" />Delete</button>
      </div>
    </>;
  }

  const menuButton = (employee: Employee) => <button aria-label={`Actions for ${employee.name}`} aria-expanded={menu === employee.id} onClick={(event) => { event.stopPropagation(); setMenu(menu === employee.id ? null : employee.id); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><MoreHorizontal className="h-4 w-4" /></button>;
  const nameBlock = (employee: Employee) => <div className="flex min-w-0 items-center gap-3">
    <Avatar name={employee.name} />
    <div className="min-w-0">
      <p className="truncate font-semibold text-slate-900">{employee.name}</p>
      <p className="truncate text-xs text-slate-500">{employee.email}</p>
      {employee.invitationPending && <p className="mt-0.5 text-xs font-semibold text-amber-600">Invitation pending</p>}
    </div>
  </div>;

  const stats = [
    { label: "Total employees", value: summary.total, icon: Users, tone: "bg-indigo-50 text-indigo-600" },
    { label: "Active", value: summary.active, icon: UserCheck, tone: "bg-green-50 text-green-600" },
    { label: "Inactive", value: summary.inactive, icon: UserX, tone: "bg-slate-100 text-slate-600" },
  ];

  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-2xl font-bold text-slate-900">Employees</h1><p className="mt-1 text-sm text-slate-500">Onboard, organize and manage employee records.</p></div>
      <Button onClick={() => open({ kind: "create" })}><Plus className="h-4 w-4" />Add employee</Button>
    </div>

    <div className="stagger grid gap-4 sm:grid-cols-3">
      {stats.map((stat) => <Card key={stat.label} className="flex items-center gap-4 p-4 transition-shadow duration-200 hover:shadow-md">
        <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${stat.tone}`}><stat.icon className="h-5 w-5" /></div>
        <div><p className="text-xs font-medium text-slate-500">{stat.label}</p><p className="text-xl font-bold text-slate-900">{stat.value}</p></div>
      </Card>)}
    </div>

    <Card>
      <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]">
        <div className="relative sm:col-span-2 xl:col-span-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input aria-label="Search employees" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, email or employee ID" className="pl-9" />
        </div>
        <Select aria-label="Department filter" value={department} onChange={(e) => { setDepartment(e.target.value); setPage(1); }}>
          <option value="all">All departments</option>
          <option value="none">No department</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          {department !== "all" && department !== "none" && !departments.some((d) => d.id === department) && <option value={department}>Selected department</option>}
        </Select>
        <Select aria-label="Designation filter" value={designation} onChange={(e) => { setDesignation(e.target.value); setPage(1); }}>
          <option value="">All designations</option>
          {designations.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        <Select aria-label="Role filter" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="ALL">All roles</option><option value="EMPLOYEE">Employee</option><option value="MANAGER">Manager</option><option value="HR">HR</option><option value="ADMIN">Admin</option>
        </Select>
        <Select aria-label="Status filter" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="all">All status</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </Select>
        {filtersActive && <Button variant="ghost" onClick={resetFilters} className="sm:col-span-2 xl:col-span-1"><FilterX className="h-4 w-4" />Clear</Button>}
      </div>

      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : users.length === 0 ? <EmptyState title="No employees found" description={filtersActive ? "Try changing your search or filters." : "Add your first employee to get started."} icon={<Users className="h-10 w-10" />} />
        : <>
          {/* Desktop / tablet table */}
          <div className="hidden overflow-x-auto md:block">
            <Table className="min-w-[900px]">
              <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Employee ID</TableHead><TableHead>Department</TableHead><TableHead>Designation</TableHead><TableHead>Status</TableHead><TableHead>Joining date</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{users.map((employee, index) => <TableRow key={employee.id} onClick={() => void openProfile(employee.id)} className="cursor-pointer text-sm hover:bg-slate-50">
                <TableCell>{nameBlock(employee)}</TableCell>
                <TableCell className="font-mono text-xs text-slate-700">{employee.employeeId || "—"}</TableCell>
                <TableCell className="text-slate-700">{employee.department?.name || <span className="text-slate-400">Unassigned</span>}</TableCell>
                <TableCell className="text-slate-700">{employee.designation || <span className="text-slate-400">—</span>}</TableCell>
                <TableCell><Badge status={employee.isActive ? "ACTIVE" : "INACTIVE"} /></TableCell>
                <TableCell className="text-slate-600">{formatDate(employee.joiningDate)}</TableCell>
                <TableCell className="relative text-right" onClick={(e) => e.stopPropagation()}>{menuButton(employee)}{menu === employee.id && actionMenu(employee, users.length > 3 && index >= users.length - 2)}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          {/* Mobile cards */}
          <ul className="stagger divide-y divide-slate-100 md:hidden">{users.map((employee) => <li key={employee.id} className="relative p-4">
            <div className="flex items-start justify-between gap-2">
              <button className="min-w-0 flex-1 text-left" onClick={() => void openProfile(employee.id)}>{nameBlock(employee)}</button>
              {menuButton(employee)}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 pl-13 text-xs text-slate-600">
              <Badge status={employee.isActive ? "ACTIVE" : "INACTIVE"} />
              {employee.employeeId && <span className="font-mono">{employee.employeeId}</span>}
              <span>{employee.department?.name || "Unassigned"}</span>
              {employee.designation && <span>{employee.designation}</span>}
            </div>
            {menu === employee.id && actionMenu(employee)}
          </li>)}</ul>
          <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-500">{total} employee{total === 1 ? "" : "s"} · Page {page} of {pageCount}</p>
            <div className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage((v) => v - 1)}>Previous</Button><Button variant="secondary" disabled={page >= pageCount} onClick={() => setPage((v) => v + 1)}>Next</Button></div>
          </div>
        </>}
    </Card>

    {profile && <ProfileDrawer profile={profile} onClose={closeProfile}
      onEdit={() => open({ kind: "edit", employee: profile.user })}
      onToggleStatus={() => open({ kind: "status", employee: profile.user })}
      onResendInvite={() => void sendAccountEmail(profile.user.id, "invitation")} />}

    {modal?.kind === "create" && <Modal title="Add employee" description="Register a new employee and send them an invitation." size="lg" onClose={closeModal}>
      <EmployeeForm mode="create" departments={departments} designations={designations} onCancel={closeModal}
        onSaved={({ emailSent }) => { if (emailSent === false) toast.warning("Employee added, but the invitation email could not be sent"); else toast.success("Employee added and invited"); setModal(null); void load(); }} />
    </Modal>}

    {modal?.kind === "edit" && <Modal title="Edit employee" description={modal.employee.email} size="lg" onClose={closeModal}>
      <EmployeeForm mode="edit" employee={modal.employee} departments={departments} designations={designations} onCancel={closeModal}
        onSaved={() => { toast.success("Employee updated"); setModal(null); void refresh(modal.employee.id); }} />
    </Modal>}

    {modal?.kind === "status" && <Modal title={modal.employee.isActive ? "Deactivate employee?" : "Reactivate employee?"} onClose={closeModal}
      description={modal.employee.isActive ? `${modal.employee.name} will no longer be able to sign in. Their records and leave history are kept.` : `${modal.employee.name} will be able to sign in again.`}>
      <FormAlert message={formError} />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={closeModal}>Cancel</Button>
        <Button variant={modal.employee.isActive ? "danger" : "primary"} onClick={() => void toggleStatus(modal.employee)}>{modal.employee.isActive ? "Deactivate" : "Reactivate"}</Button>
      </div>
    </Modal>}

    {modal?.kind === "delete" && <Modal title="Delete employee" onClose={closeModal}>
      <FormAlert message={formError} />
      <form onSubmit={(e) => void remove(e, modal.employee)} className="mt-4 space-y-4">
        <p className="text-sm text-slate-600">This permanently deletes the employee only if they have no leave history. Otherwise, deactivate them instead. Type <span className="font-semibold text-slate-900">{modal.employee.email}</span> to confirm.</p>
        <Input label="Employee email" name="confirmEmail" autoComplete="off" required />
        <div className="flex justify-end gap-2"><Button variant="secondary" type="button" onClick={closeModal}>Cancel</Button><Button variant="danger" type="submit">Delete employee</Button></div>
      </form>
    </Modal>}
  </div>;
}

function ProfileDrawer({ profile, onClose, onEdit, onToggleStatus, onResendInvite }: { profile: Profile; onClose: () => void; onEdit: () => void; onToggleStatus: () => void; onResendInvite: () => void }) {
  const { user, leaves } = profile;
  const steps = onboardingSteps(user);
  const completed = steps.filter((step) => step.done).length;
  const details = [
    { icon: Hash, label: "Employee ID", value: user.employeeId },
    { icon: Mail, label: "Email", value: user.email },
    { icon: Phone, label: "Phone", value: user.phone },
    { icon: Building2, label: "Department", value: user.department?.name },
    { icon: Briefcase, label: "Designation", value: user.designation },
    { icon: UserCheck, label: "Reporting manager", value: user.manager ? `${user.manager.name}${user.manager.isActive ? "" : " (inactive)"}` : null },
    { icon: Users, label: "Direct reports", value: user.reportCount ? String(user.reportCount) : null },
    { icon: CalendarDays, label: "Joining date", value: user.joiningDate ? formatDate(user.joiningDate) : null },
  ];
  return <Drawer eyebrow="Employee profile" title={user.name} onClose={onClose} footer={<>
    <Button variant="secondary" className="flex-1" onClick={onToggleStatus}>{user.isActive ? <Ban className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}{user.isActive ? "Deactivate" : "Reactivate"}</Button>
    <Button className="flex-1" onClick={onEdit}><Pencil className="h-4 w-4" />Edit profile</Button>
  </>}>
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} className="h-14 w-14 text-lg" />
        <div className="min-w-0">
          <p className="truncate text-lg font-bold text-slate-900">{user.name}</p>
          <p className="text-sm text-slate-500">{user.designation || "No designation"} · {user.role}</p>
          <div className="mt-1"><Badge status={user.isActive ? "ACTIVE" : "INACTIVE"} /></div>
        </div>
      </div>

      <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
        {details.map((detail) => <div key={detail.label} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs text-slate-500"><detail.icon className="h-3.5 w-3.5" />{detail.label}</dt>
          <dd className={`mt-1 break-words text-sm font-semibold ${detail.value ? "text-slate-900" : "text-slate-400"}`}>{detail.value || "Not set"}</dd>
        </div>)}
      </dl>

      <section>
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-900">Onboarding</h3><span className="text-xs font-semibold text-slate-500">{completed}/{steps.length} complete</span></div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full origin-left animate-grow-x rounded-full bg-indigo-600 transition-all duration-500" style={{ width: `${(completed / steps.length) * 100}%` }} /></div>
        <ul className="stagger mt-3 space-y-2">{steps.map((step) => <li key={step.key} className="flex items-center gap-2 text-sm">
          {step.done ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Circle className="h-4 w-4 text-slate-300" />}
          <span className={step.done ? "text-slate-700" : "text-slate-500"}>{step.label}</span>
          {step.key === "account" && !step.done && <button onClick={onResendInvite} className="ml-auto text-xs font-semibold text-indigo-600 hover:underline">Resend invite</button>}
        </li>)}</ul>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-slate-900">Leave summary</h3>
        <div className="stagger mt-2 grid grid-cols-3 gap-2 text-center">
          {([["In approval", (leaves.PENDING ?? 0) + (leaves.MANAGER_APPROVED ?? 0)], ["Approved", leaves.APPROVED ?? 0], ["Rejected", leaves.REJECTED ?? 0]] as const).map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 p-3"><p className="text-lg font-bold text-slate-900">{value}</p><p className="text-xs text-slate-500">{label}</p></div>)}
        </div>
      </section>

      <p className="text-xs text-slate-400">Record created {new Date(user.createdAt).toLocaleDateString()}</p>
    </div>
  </Drawer>;
}
