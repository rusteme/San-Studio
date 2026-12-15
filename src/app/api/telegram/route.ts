import { NextRequest,NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getDb,runInTransaction } from "@/lib/db";
import { todayAlmatyDate } from "@/lib/timezone";
import { report } from "@/lib/report";
import { writeAuditLog } from "@/lib/audit";

export async function POST(req:NextRequest) {
  const secret=process.env.TELEGRAM_WEBHOOK_SECRET||"";
  const token=process.env.TELEGRAM_BOT_TOKEN;
  const admin=process.env.TELEGRAM_ADMIN_CHAT_ID;
  const supplied=Buffer.from(req.headers.get("x-telegram-bot-api-secret-token")||"");
  if(!token||!admin||secret.length<32||supplied.length!==Buffer.byteLength(secret)||!timingSafeEqual(supplied,Buffer.from(secret)))
    return new NextResponse(null,{status:403});
  const msg=(await req.json().catch(()=>null))?.message;
  const ok=()=>NextResponse.json({ok:true});
  if(msg?.chat?.type!=="private"||String(msg.chat.id)!==admin||String(msg.from?.id)!==admin||typeof msg.text!=="string"||!Number.isFinite(msg.date)||Math.abs(Date.now()/1000-msg.date)>300) return ok();
  const [cmd,code]=msg.text.trim().split(/\s+/);
  const day=todayAlmatyDate(),db=getDb();
  let text="/today · Бүгін\n/finance · Осы ай\n/confirm КОД · Жазылуды бекіту";
  if(cmd==="/finance") {
    const [,income,cost,net,n]=report(day.slice(0,7)).at(-1)!;
    text=day.slice(0,7)+" · Кіріс "+income+" ₸ · Шығыс "+cost+" ₸ · Таза пайда "+net+" ₸ · Төлем "+n;
  }
  if(cmd==="/today") {
    const rows=db.prepare("SELECT time(start_at,'+5 hours') t,booking_code code,status FROM appointments WHERE is_demo=0 AND date(start_at,'+5 hours')=? AND status IN ('pending','confirmed','rescheduled') UNION ALL SELECT start_time,'WhatsApp','confirmed' FROM blocked_slots WHERE block_date=? AND reason='WhatsApp booking' ORDER BY t LIMIT 61").all(day,day) as {t:string;code:string;status:string}[];
    text=rows.length?rows.slice(0,60).map(r=>r.t.slice(0,5)+" "+r.code+" · "+r.status).join("\n")+(rows.length>60?"\n…":""):"Бүгін жазылу жоқ";
  }
  if(cmd==="/confirm" && code) {
    const changed=runInTransaction(tx=>{
      const row=tx.prepare("UPDATE appointments SET status='confirmed',updated_at=datetime('now') WHERE booking_code=? AND status='pending' AND is_demo=0 AND datetime(start_at)>datetime('now') RETURNING id").get(code) as {id:string}|undefined;
      if(row) writeAuditLog({actorRole:"owner",action:"telegram.confirm",entityType:"appointment",entityId:row.id});
      return !!row;
    });
    text=changed?"Жазылу бекітілді":"Күтіп тұрған жазылу табылмады";
  }
  return NextResponse.json({method:"sendMessage",chat_id:admin,text});
}
