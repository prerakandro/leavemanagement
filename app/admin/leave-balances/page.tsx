import type { Metadata } from "next";
import LeaveBalanceAdmin from "@/components/leave-balance-admin";

export const metadata: Metadata = { title: "Leave Balances | Leave Management" };
export default function LeaveBalancesPage() { return <LeaveBalanceAdmin />; }
