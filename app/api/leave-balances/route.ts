import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { computeBalances, parseYear } from "@/lib/server/leave-policy";

/** The signed-in user's own balances for ?year (default: current year). */
export async function GET(request: Request) {
  const user = await requireUser(); if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const year = parseYear(new URL(request.url).searchParams.get("year"));
  const balances = (await computeBalances([user.id], year)).get(user.id) ?? [];
  return NextResponse.json({ year, balances, joiningDate: user.joiningDate ? user.joiningDate.toISOString().slice(0, 10) : null });
}
