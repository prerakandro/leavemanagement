import type { Metadata } from "next";
import LeaveTypeAdmin from "@/components/leave-type-admin";

export const metadata: Metadata = { title: "Leave Types | Leave Management" };
export default function LeaveTypesPage() { return <LeaveTypeAdmin />; }
