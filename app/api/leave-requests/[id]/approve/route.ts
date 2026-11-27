import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { approveRequest } from "@/lib/server/approvals";
import { commentFromBody, reviewCommentSchema } from "@/lib/shared/approval";

/** Approves the request at its current stage (manager → HR). Authorisation is checked per stage. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = await requireUser(["MANAGER", "HR", "ADMIN", "EMPLOYEE"]);
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const parsed = reviewCommentSchema.safeParse({ comment: commentFromBody(await request.json().catch(() => ({}))) });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid comment" }, { status: 400 });
  const result = await approveRequest(actor, id, parsed.data.comment || undefined);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, status: result.newStatus, emailSent: result.emailSent });
}
