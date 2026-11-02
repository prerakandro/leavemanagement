import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/server/prisma";
import { hashPassword } from "@/lib/server/password";
import { hashPasswordToken } from "@/lib/server/password-tokens";

const schema = z.object({ token: z.string().min(32), password: z.string().min(8).max(128).refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), "Password must contain at least one letter and one number") });

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  if (token.length < 32) return NextResponse.json({ valid: false, error: "This password link is invalid or incomplete" }, { status: 400 });
  const passwordToken = await prisma.passwordToken.findFirst({ where: { tokenHash: hashPasswordToken(token), usedAt: null, expiresAt: { gt: new Date() } } });
  return passwordToken ? NextResponse.json({ valid: true }) : NextResponse.json({ valid: false, error: "This password link is invalid, expired, or has already been used" }, { status: 400 });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid password" }, { status: 400 });
  const tokenHash = hashPasswordToken(parsed.data.token);
  const passwordToken = await prisma.passwordToken.findFirst({ where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } }, include: { user: true } });
  if (!passwordToken) return NextResponse.json({ error: "This password link is invalid, expired, or has already been used" }, { status: 400 });
  const passwordHash = await hashPassword(parsed.data.password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: passwordToken.userId }, data: { passwordHash } }),
    prisma.passwordToken.update({ where: { id: passwordToken.id }, data: { usedAt: new Date() } }),
    prisma.passwordToken.updateMany({ where: { userId: passwordToken.userId, usedAt: null, id: { not: passwordToken.id } }, data: { usedAt: new Date() } }),
  ]);
  await prisma.auditLog.create({ data: { userId: passwordToken.userId, action: passwordToken.type === "INVITE" ? "SET_INVITE_PASSWORD" : "RESET_PASSWORD", entity: "User", entityId: passwordToken.userId } });
  return NextResponse.json({ ok: true });
}
