import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/server/auth";
import ApprovalQueue from "@/components/approval-queue";

export const metadata: Metadata = { title: "Approvals | Leave Management" };
export default async function ApprovalsPage() {
  const user = await requireUser(["MANAGER", "HR", "ADMIN"]);
  if (!user) redirect("/dashboard");
  if (user.role === "ADMIN") redirect("/admin/leaves");
  return <ApprovalQueue isHr={user.role === "HR"} title={user.role === "HR" ? "HR approvals" : "Team approvals"} />;
}
