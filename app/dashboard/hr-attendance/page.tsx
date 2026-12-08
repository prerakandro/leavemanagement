import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/auth";
import AttendanceAdmin from "@/components/attendance-admin";

export const metadata: Metadata = { title: "Attendance | Leave Management" };
export default async function HrAttendancePage() {
  const user = await requireUser(["HR", "ADMIN"]);
  if (!user) redirect("/dashboard");
  if (user.role === "ADMIN") redirect("/admin/attendance");
  return <AttendanceAdmin />;
}
