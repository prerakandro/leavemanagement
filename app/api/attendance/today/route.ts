import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { employeeDays, getRules } from "@/lib/server/attendance";
import { isTrackedRole, lateAfterMinutes, localDateTime } from "@/lib/shared/attendance";

/** The signed-in employee's attendance for the current working day. */
export async function GET() {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rules = await getRules();
  const now = new Date();
  const today = localDateTime(now, rules.timezone).date;
  const publicRules = { timezone: rules.timezone, workStartMinutes: rules.workStartMinutes, lateGraceMinutes: rules.lateGraceMinutes, lateAfterMinutes: lateAfterMinutes(rules), halfDayBelowMinutes: rules.halfDayBelowMinutes };
  if (!isTrackedRole(user.role)) return NextResponse.json({ tracked: false, today, now, rules: publicRules, day: null });
  const [day] = await employeeDays(user, today, today, rules, today);
  return NextResponse.json({ tracked: true, today, now, rules: publicRules, day });
}
