import { NextRequest,NextResponse } from "next/server";
import {getAdminSessionFromRequest,canWriteModule} from "@/lib/rbac";
import {getDb,newId} from "@/lib/db";
import {writeAuditLog} from "@/lib/audit";

export const dynamic="force-dynamic";
const error=(error:string,status:number)=>NextResponse.json({error},{status});
const max=2*1024*1024;
export async function POST(req:NextRequest){
 const user=getAdminSessionFromRequest(req);
 if(!user||!canWriteModule(user.role,"services")||req.headers.get("origin")!==req.nextUrl.origin)return error("Рұқсат жоқ",403);
 const bucket=globalThis.getSanStudioStorage?.().backups;
 if(!bucket)return error("R2 қосылмаған",503);
 const size=Number(req.headers.get("content-length"));
 if(size<12||size>max||req.headers.get("content-type")!=="image/webp")return error("WebP, 2 МБ дейін",413);
 const file=await req.arrayBuffer();
 const b=new Uint8Array(file);
 if(b.length!==size||String.fromCharCode(...b.slice(0,4))!=="RIFF"||String.fromCharCode(...b.slice(8,15))!=="WEBPVP8"||new DataView(file).getUint32(4,true)!==size-8)return error("Сурет қате",400);
 const key=newId();
 await bucket.put("services/"+key+".webp",file);
 writeAuditLog({actorRole:user.role,actorId:user.userId,action:"service.upload",entityType:"service_image",entityId:key});
 return NextResponse.json({url:"/api/media?id="+key},{status:201});
}
export async function GET(req:NextRequest){
 const key=req.nextUrl.searchParams.get("id")||"";
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key))return error("Сурет жоқ",404);
 if(!getDb().prepare("SELECT id FROM services WHERE is_active=1 AND image_url=?").get("/api/media?id="+key))return error("Сурет жоқ",404);
 const obj=await globalThis.getSanStudioStorage?.().backups?.get("services/"+key+".webp");
 return obj?new Response(await obj.arrayBuffer(),{headers:{"Content-Type":"image/webp","X-Content-Type-Options":"nosniff","Cache-Control":"public,max-age=300"}}):error("Сурет жоқ",404);
}
