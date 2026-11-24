import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { fieldErrors } from "@/lib/shared/validation";
import { holidaySchema, parseIsoDate } from "@/lib/shared/leave-policy";
import { serializeHoliday } from "@/lib/server/leave-policy";

type Context = { params: Promise<{ id: string }> };

/** Holiday edits affect day counts of future requests only; submitted requests keep their stored day count. */
export async function PATCH(request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const existing = await prisma.holiday.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Holiday not found" }, { status: 404 });
  const parsed = holidaySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const date = parseIsoDate(parsed.data.date);
  const clash = await prisma.holiday.findFirst({ where: { date, NOT: { id } }, select: { name: true } });
  if (clash) return NextResponse.json({ error: `${parsed.data.date} is already a holiday (${clash.name})`, fieldErrors: { date: `Already a holiday: ${clash.name}` } }, { status: 409 });
  const holiday = await prisma.holiday.update({ where: { id }, data: { name: parsed.data.name, date, description: parsed.data.description ?? null } });
  await prisma.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "Holiday", entityId: id, metadata: { name: holiday.name, date: parsed.data.date } } });
  return NextResponse.json({ holiday: serializeHoliday(holiday) });
}

export async function DELETE(_request: Request, context: Context) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const existing = await prisma.holiday.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Holiday not found" }, { status: 404 });
  await prisma.$transaction([
    prisma.holiday.delete({ where: { id } }),
    prisma.auditLog.create({ data: { userId: admin.id, action: "DELETE", entity: "Holiday", entityId: id, metadata: { name: existing.name, date: existing.date.toISOString().slice(0, 10) } } }),
  ]);
  return NextResponse.json({ ok: true });
}
