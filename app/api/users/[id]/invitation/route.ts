import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { createPasswordToken } from "@/lib/server/password-tokens";
import { sendMail } from "@/lib/mail";
import { actionButton, brandedLayout, detailRows, escapeHtml } from "@/lib/mail-templates";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const user = await prisma.user.findUnique({ where: { id } }); if (!user) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  await prisma.passwordToken.updateMany({ where: { userId: id, type: "INVITE", usedAt: null }, data: { usedAt: new Date() } });
  const { token, tokenHash } = createPasswordToken();
  await prisma.passwordToken.create({ data: { userId: id, tokenHash, type: "INVITE", expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } });
  await prisma.auditLog.create({ data: { userId: admin.id, action: "RESEND_INVITE", entity: "User", entityId: id } });
  let emailSent = false;
  try {
    const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, ""); const url = `${appUrl}/set-password?token=${encodeURIComponent(token)}`;
    const body = `<p>Hello ${escapeHtml(user.name)}, a new invitation is ready for your account.</p>${detailRows([["Invited by", admin.name],["Role", user.role]])}<p>This link expires in 24 hours.</p>${actionButton("Set your password", url)}`;
    const template = brandedLayout("Your invitation is ready", body, `Set your password: ${url}`);
    await sendMail({ to: user.email, subject: "New invitation: set your password", ...template }); emailSent = true;
  } catch { /* Warning is returned to the UI. */ }
  return NextResponse.json({ ok: true, emailSent });
}
