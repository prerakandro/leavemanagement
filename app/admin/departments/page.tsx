import type { Metadata } from "next";
import DepartmentAdmin from "@/components/department-admin";

export const metadata: Metadata = { title: "Departments | Leave Management" };
export default function DepartmentsPage() { return <DepartmentAdmin />; }
