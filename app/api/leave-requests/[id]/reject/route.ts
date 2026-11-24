import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { sendMail } from "@/lib/mail";
import { brandedLayout, detailRows, escapeHtml } from "@/lib/mail-templates";
import { chargedDays } from "@/lib/shared/leave-policy";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const reviewer = await requireUser(["ADMIN", "MANAGER"]); if (!reviewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const body = await request.json().catch(() => ({})); const remark = typeof body.remark === "string" ? body.remark.trim() : "";
  if (!remark || remark.length > 500) return NextResponse.json({ error: "A rejection remark is required (maximum 500 characters)" }, { status: 400 });
  const found = await prisma.leaveRequest.findUnique({ where: { id } }); if (!found) return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
  if (found.status !== "PENDING") return NextResponse.json({ error: "Leave request has already been reviewed", status: found.status }, { status: 409 });
  if (reviewer.role === "MANAGER") { const owner = await prisma.user.findUnique({ where: { id: found.userId }, select: { managerId: true } }); if (!owner || owner.managerId !== reviewer.id) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); }
  const result = await prisma.leaveRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", reviewerId: reviewer.id, reviewedAt: new Date() } });
  if (result.count !== 1) return NextResponse.json({ error: "Leave request has already been reviewed", status: found.status }, { status: 409 });
  await prisma.auditLog.create({ data: { userId: reviewer.id, action: "REJECT", entity: "LeaveRequest", entityId: id, metadata: { remark } } });
  let emailSent = false;
  try {
    const employee = await prisma.user.findUnique({ where: { id: found.userId }, select: { name: true, email: true } });
    if (employee) {
      const days = chargedDays(found); const typeName = found.leaveTypeName || `${found.leaveType} leave`;
      const format = (date: Date) => date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
      const rows = detailRows([["Leave type", typeName],["Dates", `${format(found.startDate)} – ${format(found.endDate)}`],["Days", String(days)],["Reviewer", reviewer.name],["Rejection reason", remark]]);
      const body = `<p>Hello ${escapeHtml(employee.name)}, your leave request has been rejected.</p>${rows}`;
      const template = brandedLayout("Leave request rejected", body, `Hello ${employee.name}, your ${typeName} from ${format(found.startDate)} to ${format(found.endDate)} was rejected. Reason: ${remark}`);
      await sendMail({ to: employee.email, subject: "Your leave request was rejected", ...template }); emailSent = true;
    }
  } catch { /* Leave rejection remains successful even if email delivery fails. */ }
  return NextResponse.json({ ok: true, emailSent });
}
