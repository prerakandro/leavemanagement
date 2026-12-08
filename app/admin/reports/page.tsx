import type { Metadata } from "next";
import HrReports from "@/components/hr-reports";

export const metadata: Metadata = { title: "HR reports | Leave Management" };
export default function AdminReportsPage() { return <HrReports />; }
