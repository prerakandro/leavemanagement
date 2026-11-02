import "server-only";
import { Resend } from "resend";

export async function sendMail({ to, subject, html, text }: { to: string; subject: string; html: string; text: string }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error("Email configuration is incomplete");
  const resend = new Resend(apiKey);
  const result = await resend.emails.send({ from, to, subject, html, text });
  if (result.error) throw new Error("Email provider rejected the message");
}
