import { redirect } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { AppShell } from "@/components/app-shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(["ADMIN"]);
  if (!user) redirect("/dashboard");
  return <AppShell name={user.name} role={user.role}>{children}</AppShell>;
}
