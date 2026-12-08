import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { getRules } from "@/lib/server/attendance";
import { hrOverview } from "@/lib/server/reports";
import { isMonthKey, localDateTime } from "@/lib/shared/attendance";

/** Attendance and leave analytics for the HR dashboard (HR and admins only). ?month=YYYY-MM &department= */
export async function GET(request: Request) {
  const viewer = await requireUser(["HR", "ADMIN"]); if (!viewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const rules = await getRules();
  const today = localDateTime(new Date(), rules.timezone).date;
  const month = params.get("month") || today.slice(0, 7);
  if (!isMonthKey(month)) return NextResponse.json({ error: "Invalid month" }, { status: 400 });
  if (month > today.slice(0, 7)) return NextResponse.json({ error: "Reports are not available for future months" }, { status: 400 });
  const department = params.get("department")?.trim() || "all";
  return NextResponse.json(await hrOverview(month, department, rules, today));
}
