import { redirect } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import type { Metadata } from "next";
import Profile from "@/components/profile";
export const metadata: Metadata = { title: "My profile | Leave Management" }; 
export default async function ProfilePage(){const user=await requireUser();if(!user)redirect("/login");const department=user.departmentId?await prisma.department.findUnique({where:{id:user.departmentId},select:{name:true}}):null;return <Profile initial={{name:user.name,email:user.email,role:user.role,employeeId:user.employeeId,phone:user.phone,designation:user.designation,department:department?.name??null,joiningDate:user.joiningDate?user.joiningDate.toISOString().slice(0,10):null}}/>;}
