import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/auth";
import MyAttendance from "@/components/my-attendance";

export const metadata: Metadata = { title: "My attendance | Leave Management" };
export default async function MyAttendancePage() {
  const user = await requireUser();
  if (!user) redirect("/login");
  // Administrator accounts are not tracked; they manage everyone's attendance instead.
  if (user.role === "ADMIN") redirect("/admin/attendance");
  return <MyAttendance />;
}
