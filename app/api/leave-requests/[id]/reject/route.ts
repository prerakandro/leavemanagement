import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { rejectRequest } from "@/lib/server/approvals";
import { commentFromBody, rejectCommentSchema } from "@/lib/shared/approval";

/** Rejects the request at its current stage. A rejection comment is required. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = await requireUser(["MANAGER", "HR", "ADMIN", "EMPLOYEE"]);
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const parsed = rejectCommentSchema.safeParse({ comment: commentFromBody(await request.json().catch(() => ({}))) });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "A rejection comment is required" }, { status: 400 });
  const result = await rejectRequest(actor, id, parsed.data.comment);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, status: result.newStatus, emailSent: result.emailSent });
}
