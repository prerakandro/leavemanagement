import { redirect } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import type { Metadata } from "next";
import LeaveHistory from "@/components/leave-history";
export const metadata: Metadata = { title: "Leave history | Leave Management" }; 
export default async function HistoryPage(){const user=await requireUser(["EMPLOYEE", "MANAGER", "HR"]);if(!user)redirect("/dashboard");return <LeaveHistory/>;}
