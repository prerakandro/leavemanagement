"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, List, PartyPopper, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input, Textarea } from "./ui/form";
import { Card, EmptyState, Skeleton } from "./ui/primitives";
import { FormAlert, Modal } from "./ui/overlay";
import { fieldErrors } from "@/lib/shared/validation";
import { holidaySchema, isWeekend } from "@/lib/shared/leave-policy";

export type Holiday = { id: string; name: string; date: string; description: string | null };
type ModalState = { kind: "create"; date?: string } | { kind: "edit"; holiday: Holiday } | { kind: "delete"; holiday: Holiday } | null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const formatDate = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", year: "numeric" }) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: "UTC" });
const todayIso = () => { const d = new Date(); return toIso(d.getFullYear(), d.getMonth(), d.getDate()); };

function MonthGrid({ year, month, byDate, onDay, canEdit }: { year: number; month: number; byDate: Map<string, Holiday>; onDay: (iso: string) => void; canEdit: boolean }) {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday-first grid
  const total = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const today = todayIso();
  const cells = [...Array.from({ length: lead }, () => null), ...Array.from({ length: total }, (_, i) => i + 1)];
  return <div className="grid grid-cols-7 gap-1 text-center text-xs">
    {WEEKDAYS.map((d) => <div key={d} className="py-1 font-semibold text-slate-500">{d}</div>)}
    {cells.map((day, i) => {
      if (day == null) return <div key={`e${i}`} />;
      const iso = toIso(year, month, day);
      const holiday = byDate.get(iso);
      const weekend = isWeekend(iso);
      const base = "relative flex aspect-square min-h-9 flex-col items-center justify-center rounded-lg transition";
      const tone = holiday ? "bg-rose-50 font-bold text-rose-700 ring-1 ring-rose-200" : weekend ? "bg-slate-50 text-slate-400" : "text-slate-700";
      const interactive = holiday || canEdit ? "cursor-pointer hover:ring-2 hover:ring-indigo-200" : "";
      return <button type="button" key={iso} title={holiday ? holiday.name : canEdit ? "Add holiday" : undefined} disabled={!holiday && !canEdit} onClick={() => onDay(iso)}
        className={`${base} ${tone} ${interactive} ${iso === today ? "outline-2 outline-indigo-500" : ""} disabled:cursor-default`}>
        <span>{day}</span>
        {holiday && <span className="mt-0.5 hidden max-w-full truncate px-0.5 text-[10px] font-medium leading-tight sm:block">{holiday.name}</span>}
      </button>;
    })}
  </div>;
}

export default function HolidayCalendar({ canEdit }: { canEdit: boolean }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<ModalState>(null);
  const [selected, setSelected] = useState<Holiday | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/holidays?year=${year}`, { cache: "no-store" });
    if (!res.ok) { toast.error("Could not load holidays"); setLoading(false); return; }
    setHolidays((await res.json()).holidays); setLoading(false);
  }, [year]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);

  const byDate = useMemo(() => new Map(holidays.map((h) => [h.date, h])), [holidays]);
  const today = todayIso();
  const upcoming = holidays.filter((h) => h.date >= today);
  const weekdayCount = holidays.filter((h) => !isWeekend(h.date)).length;
  const close = useCallback(() => setModal(null), []);
  function open(next: ModalState) { setErrors({}); setSelected(null); setModal(next); }

  function shiftMonth(delta: number) {
    const next = new Date(year, month + delta, 1);
    setMonth(next.getMonth());
    if (next.getFullYear() !== year) setYear(next.getFullYear());
  }

  function onDay(iso: string) {
    const holiday = byDate.get(iso);
    if (holiday) setSelected(holiday);
    else if (canEdit) open({ kind: "create", date: iso });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (modal?.kind !== "create" && modal?.kind !== "edit") return;
    const form = new FormData(event.currentTarget);
    const body = { name: String(form.get("name") ?? ""), date: String(form.get("date") ?? ""), description: String(form.get("description") ?? "") };
    const check = holidaySchema.safeParse(body);
    if (!check.success) { setErrors(fieldErrors(check.error.issues)); return; }
    setErrors({}); setSaving(true);
    const editing = modal.kind === "edit" ? modal.holiday : null;
    const res = await fetch(editing ? `/api/holidays/${editing.id}` : "/api/holidays", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ ...(data.fieldErrors || {}), form: data.fieldErrors ? "" : data.error || "Could not save holiday" }); return; }
    toast.success(editing ? "Holiday updated" : "Holiday added");
    setModal(null);
    const savedYear = Number(body.date.slice(0, 4));
    if (savedYear !== year) { setYear(savedYear); setMonth(Number(body.date.slice(5, 7)) - 1); } else await load();
  }

  async function remove(holiday: Holiday) {
    setSaving(true);
    const res = await fetch(`/api/holidays/${holiday.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setErrors({ form: data.error || "Could not delete holiday" }); return; }
    toast.success("Holiday deleted"); setModal(null); await load();
  }

  const byMonth = MONTHS.map((name, index) => ({ name, items: holidays.filter((h) => Number(h.date.slice(5, 7)) - 1 === index) })).filter((m) => m.items.length);
  const editing = modal?.kind === "edit" ? modal.holiday : null;

  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-2xl font-bold text-slate-900">Holidays</h1><p className="mt-1 text-sm text-slate-500">{canEdit ? "Manage company holidays. Holidays are not counted as leave days." : "Company holidays. These days are not deducted from your leave balance."}</p></div>
      {canEdit && <Button onClick={() => open({ kind: "create" })}><Plus className="h-4 w-4" />Add holiday</Button>}
    </div>

    <div className="stagger grid gap-4 sm:grid-cols-3">
      <Card className="flex items-center gap-4 p-4"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-600"><PartyPopper className="h-5 w-5" /></div><div><p className="text-xs font-medium text-slate-500">Holidays in {year}</p><p className="text-xl font-bold text-slate-900">{holidays.length}</p></div></Card>
      <Card className="flex items-center gap-4 p-4"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600"><CalendarDays className="h-5 w-5" /></div><div><p className="text-xs font-medium text-slate-500">On working days</p><p className="text-xl font-bold text-slate-900">{weekdayCount}</p></div></Card>
      <Card className="flex items-center gap-4 p-4"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-600"><CalendarDays className="h-5 w-5" /></div><div className="min-w-0"><p className="text-xs font-medium text-slate-500">Next holiday</p><p className="truncate text-sm font-bold text-slate-900">{upcoming[0] ? `${upcoming[0].name} · ${formatDate(upcoming[0].date, { day: "numeric", month: "short" })}` : "None scheduled"}</p></div></Card>
    </div>

    <Card>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Button variant="secondary" aria-label="Previous" className="px-2.5" onClick={() => view === "calendar" ? shiftMonth(-1) : setYear((y) => y - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <p className="min-w-40 text-center font-semibold text-slate-900">{view === "calendar" ? `${MONTHS[month]} ${year}` : year}</p>
          <Button variant="secondary" aria-label="Next" className="px-2.5" onClick={() => view === "calendar" ? shiftMonth(1) : setYear((y) => y + 1)}><ChevronRight className="h-4 w-4" /></Button>
          <Button variant="ghost" className="hidden sm:inline-flex" onClick={() => { setYear(now.getFullYear()); setMonth(now.getMonth()); }}>Today</Button>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 p-1" role="tablist">
          {(["calendar", "list"] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition ${view === v ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}>{v === "calendar" ? <CalendarDays className="h-4 w-4" /> : <List className="h-4 w-4" />}{v === "calendar" ? "Calendar" : "List"}</button>)}
        </div>
      </div>

      {loading ? <div className="space-y-3 p-5"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>
        : view === "calendar" ? <div className="grid gap-6 p-4 sm:p-5 lg:grid-cols-[1fr_280px]">
          <div>
            <MonthGrid year={year} month={month} byDate={byDate} onDay={onDay} canEdit={canEdit} />
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-rose-100 ring-1 ring-rose-200" />Holiday</span><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-100" />Weekend</span><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded outline-2 outline-indigo-500" />Today</span>{canEdit && <span>Click an empty day to add a holiday.</span>}</div>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">{MONTHS[month]} holidays</h3>
            {holidays.filter((h) => Number(h.date.slice(5, 7)) - 1 === month).length === 0
              ? <p className="mt-2 text-sm text-slate-500">No holidays this month.</p>
              : <ul className="stagger mt-2 space-y-2">{holidays.filter((h) => Number(h.date.slice(5, 7)) - 1 === month).map((h) => <HolidayRow key={h.id} holiday={h} canEdit={canEdit} onEdit={() => open({ kind: "edit", holiday: h })} onDelete={() => open({ kind: "delete", holiday: h })} />)}</ul>}
          </div>
        </div>
        : holidays.length === 0 ? <EmptyState title={`No holidays in ${year}`} description={canEdit ? "Add holidays so they are excluded from leave calculations." : "No company holidays have been published for this year."} icon={<PartyPopper className="h-10 w-10" />} />
        : <div className="space-y-5 p-4 sm:p-5">{byMonth.map((m) => <section key={m.name}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{m.name}</h3>
          <ul className="stagger space-y-2">{m.items.map((h) => <HolidayRow key={h.id} holiday={h} canEdit={canEdit} onEdit={() => open({ kind: "edit", holiday: h })} onDelete={() => open({ kind: "delete", holiday: h })} />)}</ul>
        </section>)}</div>}
    </Card>

    {selected && <Modal title={selected.name} description={formatDate(selected.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} onClose={() => setSelected(null)}>
      <p className="mt-4 text-sm text-slate-600">{selected.description || "No description."}</p>
      {isWeekend(selected.date) && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">This holiday falls on a weekend.</p>}
      {canEdit && <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={() => open({ kind: "delete", holiday: selected })}><Trash2 className="h-4 w-4" />Delete</Button><Button onClick={() => open({ kind: "edit", holiday: selected })}><Pencil className="h-4 w-4" />Edit</Button></div>}
    </Modal>}

    {(modal?.kind === "create" || modal?.kind === "edit") && <Modal title={editing ? "Edit holiday" : "Add holiday"} description="Holidays are excluded when counting leave days for new requests." onClose={close}>
      <FormAlert message={errors.form} />
      <form onSubmit={save} noValidate className="mt-5 space-y-4">
        <Input label="Holiday name *" name="name" defaultValue={editing?.name ?? ""} error={errors.name} maxLength={80} placeholder="e.g. Independence Day" required autoFocus />
        <Input label="Date *" name="date" type="date" defaultValue={editing?.date ?? (modal.kind === "create" ? modal.date ?? "" : "")} error={errors.date} min="2000-01-01" max="2100-12-31" required />
        <Textarea label="Description" name="description" defaultValue={editing?.description ?? ""} error={errors.description} maxLength={200} placeholder="Optional note for employees" />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" type="button" onClick={close}>Cancel</Button><Button type="submit" loading={saving}>{editing ? "Save changes" : "Add holiday"}</Button></div>
      </form>
    </Modal>}

    {modal?.kind === "delete" && <Modal title="Delete holiday?" description={`“${modal.holiday.name}” on ${formatDate(modal.holiday.date)} will be removed. Leave requests already submitted keep their day count.`} onClose={close}>
      <FormAlert message={errors.form} />
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={close}>Cancel</Button><Button variant="danger" loading={saving} onClick={() => void remove(modal.holiday)}>Delete holiday</Button></div>
    </Modal>}
  </div>;
}

function HolidayRow({ holiday, canEdit, onEdit, onDelete }: { holiday: Holiday; canEdit: boolean; onEdit: () => void; onDelete: () => void }) {
  const past = holiday.date < todayIso();
  return <li className={`flex items-center gap-3 rounded-lg border border-slate-200 p-3 ${past ? "opacity-60" : ""}`}>
    <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-rose-50 text-rose-700">
      <span className="text-[10px] font-semibold uppercase leading-none">{formatDate(holiday.date, { month: "short" })}</span>
      <span className="text-base font-bold leading-tight">{Number(holiday.date.slice(8, 10))}</span>
    </div>
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-semibold text-slate-900">{holiday.name}</p>
      <p className="truncate text-xs text-slate-500">{formatDate(holiday.date, { weekday: "long" })}{isWeekend(holiday.date) ? " · weekend" : ""}{holiday.description ? ` · ${holiday.description}` : ""}</p>
    </div>
    {canEdit && <div className="flex shrink-0 gap-1">
      <button aria-label={`Edit ${holiday.name}`} onClick={onEdit} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Pencil className="h-4 w-4" /></button>
      <button aria-label={`Delete ${holiday.name}`} onClick={onDelete} className="rounded-lg p-2 text-red-500 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
    </div>}
  </li>;
}
