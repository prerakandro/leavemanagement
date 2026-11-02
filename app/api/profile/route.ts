import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
import { verifyPassword, hashPassword } from "@/lib/server/password";
export async function GET(){const user=await requireUser();if(!user)return NextResponse.json({error:"Unauthorized"},{status:401});return NextResponse.json({user:{name:user.name,email:user.email,role:user.role}});}
const schema=z.object({currentPassword:z.string().min(1),newPassword:z.string().min(8,"New password must be at least 8 characters").max(128).refine(v=>/[A-Za-z]/.test(v)&&/\d/.test(v),"New password must contain a letter and a number")});
export async function POST(request:Request){const user=await requireUser();if(!user)return NextResponse.json({error:"Unauthorized"},{status:401});const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message||"Invalid password"},{status:400});const account=await prisma.user.findUnique({where:{id:user.id},select:{passwordHash:true}});if(!account||!(await verifyPassword(parsed.data.currentPassword,account.passwordHash)))return NextResponse.json({error:"Current password is incorrect"},{status:400});await prisma.user.update({where:{id:user.id},data:{passwordHash:await hashPassword(parsed.data.newPassword)}});await prisma.passwordToken.updateMany({where:{userId:user.id,usedAt:null},data:{usedAt:new Date()}});await prisma.auditLog.create({data:{userId:user.id,action:"CHANGE_PASSWORD",entity:"User",entityId:user.id}});return NextResponse.json({ok:true});}
