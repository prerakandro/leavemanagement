import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { checkOut } from "@/lib/server/attendance";
import { attendanceNoteSchema } from "@/lib/shared/attendance";

/** Records the signed-in employee's own check-out for today. The employee and the time are taken from the server session and clock. */
export async function POST(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = attendanceNoteSchema.safeParse(await request.json().catch(() => ({})) ?? {});
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid request" }, { status: 400 });
  const result = await checkOut(user, parsed.data.note);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ record: result.record }, { status: 200 });
}
