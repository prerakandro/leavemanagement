import type { Metadata } from "next";
import ApprovalQueue from "@/components/approval-queue";

export const metadata: Metadata = { title: "Leave requests | Leave Management" };
export default function AdminLeavesPage() { return <ApprovalQueue isHr title="Leave requests" />; }
