import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/server/prisma";
import { createPasswordToken } from "@/lib/server/password-tokens";
import { sendMail } from "@/lib/mail";
import { actionButton, brandedLayout } from "@/lib/mail-templates";
import { normalizeEmail } from "@/lib/shared/validation";

const schema = z.object({ email: z.string().trim().email().transform(normalizeEmail) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: "If an account exists for that email, a password reset link has been sent." });

  try {
    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (user?.isActive) {
      const since = new Date(Date.now() - 60 * 60 * 1000);
      const recentRequests = await prisma.passwordToken.count({ where: { userId: user.id, type: "RESET", createdAt: { gte: since } } });
      if (recentRequests < 3) {
        await prisma.passwordToken.updateMany({ where: { userId: user.id, type: "RESET", usedAt: null }, data: { usedAt: new Date() } });
        const { token, tokenHash } = createPasswordToken();
        await prisma.passwordToken.create({ data: { userId: user.id, tokenHash, type: "RESET", expiresAt: new Date(Date.now() + 60 * 60 * 1000) } });
        const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
        const url = `${appUrl}/set-password?token=${encodeURIComponent(token)}`;
        const content = `<p>We received a request to reset the password for your Leave Management System account.</p><p>This link expires in 1 hour. If you did not request it, you can safely ignore this email.</p>${actionButton("Reset password", url)}`;
        const template = brandedLayout("Reset your password", content, `Reset your password: ${url}`);
        await sendMail({ to: user.email, subject: "Reset your Leave Management password", ...template }).catch(() => {});
      }
    }
  } catch {
    // Deliberately preserve the generic response and never expose account state.
  }
  return NextResponse.json({ message: "If an account exists for that email, a password reset link has been sent." });
}
