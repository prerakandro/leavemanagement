import "server-only";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { prisma } from "@/lib/server/prisma";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){const user=await requireUser();if(!user)return NextResponse.json({error:"Unauthorized"},{status:401});const{id}=await context.params;const leave=await prisma.leaveRequest.findUnique({where:{id},include:{reviewer:{select:{name:true}}}});if(!leave)return NextResponse.json({error:"Leave request not found"},{status:404});if(user.role!=="ADMIN"&&leave.userId!==user.id)return NextResponse.json({error:"Forbidden"},{status:403});const log=await prisma.auditLog.findFirst({where:{entity:"LeaveRequest",entityId:id,action:{in:["APPROVE","REJECT"]}},orderBy:{createdAt:"desc"}});const metadata=log?.metadata as{remark?:string}|null;return NextResponse.json({request:{...leave,reviewRemark:metadata?.remark||null}});}
