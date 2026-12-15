import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getAdminSessionFromRequest,canReadModule } from "@/lib/rbac";
import { report,xlsx } from "@/lib/report";
import { backup } from "@/lib/backup";
import { syncCalendar,syncSheets } from "@/lib/integrations/google";
import { writeAuditLog } from "@/lib/audit";

export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
const error=(error:string,status=400)=>NextResponse.json({error},{status,headers});
const valid=(s:string)=>/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
export function GET(req:NextRequest) {
  const user=getAdminSessionFromRequest(req);
  if(!user||!canReadModule(user.role,"finance")) return error("Рұқсат жоқ",403);
  const q=req.nextUrl.searchParams,month=q.get("month")||"";
  if(!valid(month+"-01")) return error("Ай қате");
  const values=report(month);
  if(q.get("format")==="xlsx") return new NextResponse(xlsx(values),{headers:{...headers,"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":"attachment; filename=san-"+month+".xlsx"}});
  return NextResponse.json({values},{headers});
}
export async function POST(req:NextRequest) {
  const user=getAdminSessionFromRequest(req);
  if(user?.role!=="owner"||req.headers.get("origin")!==req.nextUrl.origin) return error("Рұқсат жоқ",403);
  const body=await req.json().catch(()=>null);
  if(!body||typeof body.day!=="string"||!valid(body.day)) return error("Күн қате");
  const {day,action,key}=body;
  try {
    let message="";
    const audit=()=>writeAuditLog({actorId:user.userId,actorRole:user.role,action:"operations."+action,entityType:"studio"});
    if(action==="backup"||action==="r2") {
      if(typeof key!=="string"||!/^[a-f0-9]{64}$/i.test(key)) return error("64 таңбалы HEX кілт қажет");
      const bucket=globalThis.getSanStudioStorage?.().backups;
      if(action==="r2"&&!bucket) return error("BACKUPS қоймасы қосылмаған",503);
      const file=backup(key);
      if(action==="backup"){audit();return NextResponse.json(file,{headers});}
      const name="san/"+new Date().toISOString().slice(0,10)+"-"+randomUUID()+".json";
      await bucket!.put(name,JSON.stringify(file));
      message="R2 · "+name;
    } else if(action==="calendar") message=await syncCalendar(day);
    else if(action==="sheets") message=await syncSheets(day.slice(0,7));
    else if(action==="telegram") {
      const token=process.env.TELEGRAM_BOT_TOKEN,secret=process.env.TELEGRAM_WEBHOOK_SECRET;
      if(!token||!process.env.TELEGRAM_ADMIN_CHAT_ID||!secret||!/^[A-Za-z0-9_-]{32,256}$/.test(secret)) return error("Telegram кілттері толық емес",503);
      const res=await fetch("https://api.telegram.org/bot"+token+"/setWebhook",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:"https://san-studio.turkistan.workers.dev/api/telegram",secret_token:secret,allowed_updates:["message"]}),signal:AbortSignal.timeout(10000)});
      if(!res.ok||!(await res.json() as {ok:boolean}).ok) return error("Telegram қатесі",502);
      message="Webhook орнатылды · /today /finance /confirm";
    } else return error("Әрекет қате");
    audit();
    return NextResponse.json({message},{headers});
  } catch {return error("Операция орындалмады. Құпия кілттерді, рұқсат пен лимитті тексеріңіз.",502);}
}
