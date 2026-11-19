"use client";
import { useState } from "react";
import Link from "next/link";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";

export default function ForgotPasswordPage() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setMessage("");
    const form = new FormData(event.currentTarget);
    await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: String(form.get("email") || "") }) }).catch(() => null);
    setMessage("If an account exists for that email, a password reset link has been sent."); setLoading(false);
  }
  return <main className="flex min-h-screen animate-fade-up items-center justify-center bg-slate-50 p-5"><div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"><div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Mail className="h-5 w-5"/></div><h1 className="text-2xl font-bold text-slate-900">Forgot password?</h1><p className="mt-2 text-sm text-slate-500">Enter your email and we’ll send you a secure reset link if an account exists.</p>{message && <div role="status" className="mt-5 rounded-lg border border-green-200 bg-green-50 px-3 py-3 text-sm text-green-700">{message}</div>}<form onSubmit={submit} className="mt-6 space-y-5"><Input label="Email address" name="email" type="email" required autoComplete="email" placeholder="you@company.com"/><Button type="submit" loading={loading} className="w-full">{loading ? "Sending..." : "Send reset link"}</Button></form><Link href="/login" className="mt-5 block text-center text-sm font-semibold text-indigo-600">Back to sign in</Link></div></main>;
}
