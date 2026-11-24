import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { fieldErrors } from "@/lib/shared/validation";
import { holidaySchema, parseIsoDate } from "@/lib/shared/leave-policy";
import { parseYear, serializeHoliday, yearRange } from "@/lib/server/leave-policy";

/** Any signed-in user can read holidays. ?year=2026 (default current), or ?from=YYYY-MM-DD&to=YYYY-MM-DD. */
export async function GET(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const from = params.get("from"), to = params.get("to");
  const valid = (v: string | null) => v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseIsoDate(v).getTime());
  const year = parseYear(params.get("year"));
  const where = valid(from) && valid(to) ? { date: { gte: parseIsoDate(from!), lte: parseIsoDate(to!) } } : { date: yearRange(year) };
  const holidays = await prisma.holiday.findMany({ where, orderBy: { date: "asc" } });
  return NextResponse.json({ year, holidays: holidays.map(serializeHoliday) });
}

export async function POST(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = holidaySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const date = parseIsoDate(parsed.data.date);
  const clash = await prisma.holiday.findUnique({ where: { date }, select: { name: true } });
  if (clash) return NextResponse.json({ error: `${parsed.data.date} is already a holiday (${clash.name})`, fieldErrors: { date: `Already a holiday: ${clash.name}` } }, { status: 409 });
  try {
    const holiday = await prisma.holiday.create({ data: { name: parsed.data.name, date, description: parsed.data.description ?? null } });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "CREATE", entity: "Holiday", entityId: holiday.id, metadata: { name: holiday.name, date: parsed.data.date } } });
    return NextResponse.json({ holiday: serializeHoliday(holiday) }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "There is already a holiday on this date", fieldErrors: { date: "There is already a holiday on this date" } }, { status: 409 });
    throw error;
  }
}
