import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { getRules, saveRules } from "@/lib/server/attendance";
import { fieldErrors } from "@/lib/shared/validation";
import { attendanceSettingsSchema, localDateTime, timeToMinutes } from "@/lib/shared/attendance";

/** Attendance rules. HR and admins can read them; only admins can change them. */
export async function GET() {
  const viewer = await requireUser(["HR", "ADMIN"]); if (!viewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({ settings: await getRules(), canEdit: viewer.role === "ADMIN" });
}

export async function PUT(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Only administrators can change attendance rules" }, { status: 403 });
  const parsed = attendanceSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: fieldErrors(parsed.error.issues) }, { status: 400 });
  const { timezone, workStart, lateGraceMinutes, halfDayBelowHours, trackingStartDate } = parsed.data;
  const today = localDateTime(new Date(), timezone).date;
  if (trackingStartDate > today) return NextResponse.json({ error: "Please correct the highlighted fields", fieldErrors: { trackingStartDate: "The tracking start date cannot be in the future" } }, { status: 400 });
  const previous = await getRules();
  const settings = await saveRules({ timezone, workStartMinutes: timeToMinutes(workStart)!, lateGraceMinutes, halfDayBelowMinutes: Math.round(halfDayBelowHours * 60), trackingStartDate });
  await prisma.auditLog.create({ data: { userId: admin.id, action: "UPDATE", entity: "AttendanceSettings", entityId: "default", metadata: { previous, settings } } });
  return NextResponse.json({ settings, canEdit: true });
}
