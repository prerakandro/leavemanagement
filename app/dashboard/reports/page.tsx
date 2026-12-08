import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/auth";
import HrReports from "@/components/hr-reports";

export const metadata: Metadata = { title: "HR reports | Leave Management" };
export default async function HrReportsPage() {
  const user = await requireUser(["HR", "ADMIN"]);
  if (!user) redirect("/dashboard");
  if (user.role === "ADMIN") redirect("/admin/reports");
  return <HrReports />;
}
