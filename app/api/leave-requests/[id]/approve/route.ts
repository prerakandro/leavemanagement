import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { sendMail } from "@/lib/mail";
import { brandedLayout, detailRows, escapeHtml } from "@/lib/mail-templates";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const reviewer = await requireUser(["ADMIN", "MANAGER"]); if (!reviewer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const body = await request.json().catch(() => ({})); const remark = typeof body.remark === "string" ? body.remark.trim().slice(0, 500) : null;
  const found = await prisma.leaveRequest.findUnique({ where: { id } }); if (!found) return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
  if (found.status !== "PENDING") return NextResponse.json({ error: "Leave request has already been reviewed", status: found.status }, { status: 409 });
  if (reviewer.role === "MANAGER") { const owner = await prisma.user.findUnique({ where: { id: found.userId }, select: { managerId: true } }); if (!owner || owner.managerId !== reviewer.id) return NextResponse.json({ error: "Forbidden" }, { status: 403 }); }
  const result = await prisma.leaveRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: "APPROVED", reviewerId: reviewer.id, reviewedAt: new Date() } });
  if (result.count !== 1) return NextResponse.json({ error: "Leave request has already been reviewed", status: found.status }, { status: 409 });
  await prisma.auditLog.create({ data: { userId: reviewer.id, action: "APPROVE", entity: "LeaveRequest", entityId: id, metadata: remark ? { remark } : undefined } });
  let emailSent = false;
  try {
    const employee = await prisma.user.findUnique({ where: { id: found.userId }, select: { name: true, email: true } });
    if (employee) {
      const days = Math.max(1, Math.floor((found.endDate.getTime()-found.startDate.getTime())/86400000)+1);
      const format = (date: Date) => date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
      const rows = detailRows([["Leave type", found.leaveType],["Dates", `${format(found.startDate)} – ${format(found.endDate)}`],["Days", String(days)],["Approver", reviewer.name],...(remark ? [["Remark", remark] as [string,string]] : [])]);
      const body = `<p>Hello ${escapeHtml(employee.name)}, your leave request has been approved.</p>${rows}`;
      const template = brandedLayout("Leave request approved", body, `Hello ${employee.name}, your ${found.leaveType} leave from ${format(found.startDate)} to ${format(found.endDate)} was approved.${remark ? ` Remark: ${remark}` : ""}`);
      await sendMail({ to: employee.email, subject: "Your leave request was approved", ...template }); emailSent = true;
    }
  } catch { /* Leave approval remains successful even if email delivery fails. */ }
  return NextResponse.json({ ok: true, emailSent });
}
