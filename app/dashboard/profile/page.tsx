import { redirect } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import type { Metadata } from "next";
import Profile from "@/components/profile";
export const metadata: Metadata = { title: "My profile | Leave Management" }; 
export default async function ProfilePage(){const user=await requireUser();if(!user)redirect("/login");return <Profile initial={{name:user.name,email:user.email,role:user.role}}/>;}
