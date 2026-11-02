import "server-only";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { hashPassword } from "@/lib/server/password";
import { normalizeEmail } from "@/lib/shared/validation";
import { sendMail } from "@/lib/mail";
import { actionButton, brandedLayout, detailRows, escapeHtml } from "@/lib/mail-templates";
import { createPasswordToken } from "@/lib/server/password-tokens";

const createSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().transform(normalizeEmail),
  role: z.enum(["EMPLOYEE", "ADMIN"]),
});

export async function GET(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const search = params.get("search")?.trim() || "";
  const role = params.get("role")?.toUpperCase() || "ALL";
  const status = params.get("status")?.toLowerCase() || "all";
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(params.get("pageSize") || "10", 10) || 10));
  if (!["ALL", "ADMIN", "MANAGER", "EMPLOYEE"].includes(role)) return NextResponse.json({ error: "Invalid role filter" }, { status: 400 });
  if (!["all", "active", "inactive"].includes(status)) return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });
  const where: any = {};
  if (search) where.OR = [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }];
  if (role !== "ALL") where.role = role;
  if (status !== "all") where.isActive = status === "active";
  const [users,total] = await Promise.all([
    prisma.user.findMany({ where, select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true, passwordTokens: { where: { type: "INVITE", usedAt: null }, select: { id: true }, take: 1 } }, orderBy: { createdAt: "desc" }, skip: (page-1)*pageSize, take: pageSize }),
    prisma.user.count({ where }),
  ]);
  return NextResponse.json({ users: users.map(user => ({ ...user, invitationPending: user.passwordTokens.length > 0, passwordTokens: undefined })), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total/pageSize)) });
}

export async function POST(request: Request) {
  const admin = await requireUser(["ADMIN"]); if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = createSchema.safeParse(await request.json()); if (!parsed.success) return NextResponse.json({ error: "Invalid employee data", issues: parsed.error.issues }, { status: 400 });
  const email = normalizeEmail(parsed.data.email);
  const existing = await prisma.user.findUnique({ where: { email } }); if (existing) return NextResponse.json({ error: "An employee with this email already exists" }, { status: 409 });
  const temporarySecret = randomBytes(32).toString("hex");
  const passwordHash = await hashPassword(temporarySecret);
  const { token, tokenHash } = createPasswordToken();
  try {
    const user = await prisma.user.create({ data: { name: parsed.data.name, email, passwordHash, role: parsed.data.role, isActive: true, passwordTokens: { create: { tokenHash, type: "INVITE", expiresAt: new Date(Date.now()+24*60*60*1000) } } }, select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true } });
    await prisma.auditLog.create({ data: { userId: admin.id, action: "CREATE_INVITE", entity: "User", entityId: user.id } });
    let emailSent = false;
    try {
      const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
      const url = `${appUrl}/set-password?token=${encodeURIComponent(token)}`;
      const rows = detailRows([["Invited by", admin.name], ["Role", user.role]]);
      const body = `<p>Welcome, ${escapeHtml(user.name)}. An account has been created for you.</p>${rows}<p>Set your password to activate your account.</p>${actionButton("Set your password", url)}`;
      const template = brandedLayout("Welcome to Leave Management System", body, `Welcome, ${user.name}. Set your password: ${url}`);
      await sendMail({ to: user.email, subject: "Set your Leave Management System password", ...template }); emailSent = true;
    } catch { /* Main account creation must not fail because email delivery failed. */ }
    return NextResponse.json({ user: { ...user, invitationPending: true }, emailSent }, { status: 201 });
  } catch (error: any) { if (error?.code === "P2002") return NextResponse.json({ error: "An employee with this email already exists" }, { status: 409 }); throw error; }
}
