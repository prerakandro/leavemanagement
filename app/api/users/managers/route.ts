import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { MANAGER_CANDIDATE_ROLES } from "@/lib/shared/approval";

/** Active users who can be picked as a reporting manager (Manager, HR or Admin role). */
export async function GET() {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const managers = await prisma.user.findMany({
    where: { isActive: true, role: { in: MANAGER_CANDIDATE_ROLES } },
    select: { id: true, name: true, role: true, designation: true },
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ managers });
}
