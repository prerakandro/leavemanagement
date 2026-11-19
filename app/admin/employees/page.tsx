import type { Metadata } from "next";
import UserAdmin from "@/components/user-admin";

export const metadata: Metadata = { title: "Employees | Leave Management" };
export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { department } = await searchParams;
  const initialDepartment = typeof department === "string" && department.length <= 64 ? department : "all";
  // key forces a fresh filter state when navigating between department links
  return <UserAdmin key={initialDepartment} initialDepartment={initialDepartment} />;
}
