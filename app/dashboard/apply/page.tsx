import { redirect } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import type { Metadata } from "next";
import ApplyLeave from "@/components/apply-leave";
export const metadata: Metadata = { title: "Apply for leave | Leave Management" }; 
export default async function ApplyPage(){const user=await requireUser(["EMPLOYEE", "MANAGER", "HR"]);if(!user)redirect("/dashboard");return <ApplyLeave/>;}
