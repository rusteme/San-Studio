import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb, newId, runInTransaction } from "@/lib/db";
import { canReadModule, canWriteModule, getAdminSessionFromRequest } from "@/lib/rbac";
import {writeAuditLog} from "@/lib/audit";
import { getSmartDayCalendar } from "@/lib/booking-engine";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, {status, headers: {"Cache-Control":"no-store"}});
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
const validTime = (s: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const minutes = (s: string) => Number(s.slice(0,2))*60 + Number(s.slice(3));
const time = (n: number) => String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");

function authorized(staffId:string, session:{userId:string;role:string}) {
  const db=getDb();
  if (!db.prepare("SELECT id FROM users WHERE id=? AND role=? AND is_active=1").get(session.userId, session.role)) return false;
  return session.role!=="specialist" || !!db.prepare("SELECT id FROM staff WHERE id=? AND user_id=? AND is_active=1").get(staffId,session.userId);
}

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session || !canReadModule(session.role,"calendar")) return reply({error:"Рұқсат жоқ"},403);
  const q = req.nextUrl.searchParams;
  const staffId = q.get("staffId") || "";
  const month = q.get("month") || "";
  const duration = Number(q.get("duration") || 30);
  if (!validDate(month+"-01") || !Number.isInteger(duration) || duration<1 || duration>720) return reply({error:"Күн немесе ұзақтық қате"},400);
  const db = getDb();
  if (!db.prepare("SELECT id FROM staff WHERE id = ? AND is_active = 1").get(staffId)) return reply({error:"Маман табылмады"},404);
  if (!authorized(staffId, session)) return reply({error:"Рұқсат жоқ"},403);
  const view=q.get("view")||"month";
  if (!["day","week","month"].includes(view)) return reply({error:"Көрініс қате"},400);
  const date=q.get("date") || month+"-01";
  if (!validDate(date) || !date.startsWith(month+"-")) return reply({error:"Күн қате"},400);
  const first=new Date(date+"T00:00:00Z");
  if(view==="week") first.setUTCDate(first.getUTCDate()-(first.getUTCDay()+6)%7);
  const [y,m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y,m,0)).getUTCDate();
  const days = Array.from({length:view==="month"?count:view==="week"?7:1},(_,i)=>{
    const date=view==="month"?month+"-"+String(i+1).padStart(2,"0"):new Date(first.getTime()+i*86400000).toISOString().slice(0,10);
    const cal=getSmartDayCalendar({staffId,date,durationMinutes:duration});
    return {date,status:cal.dayStatus,free:cal.freeSlots.length,busy:cal.allSlots.filter(s=>s.status==="busy").length};
  });
  const calendar=getSmartDayCalendar({staffId,date,durationMinutes:duration});
  const blocks=db.prepare("SELECT id,start_time,end_time,reason FROM blocked_slots WHERE staff_id=? AND block_date=? AND reason='WhatsApp booking' ORDER BY start_time").all(staffId,date);
  return reply({days,calendar,blocks});
}
export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const session=getAdminSessionFromRequest(req);
  if (!session || !canWriteModule(session.role,"calendar")) return reply({error:"Рұқсат жоқ"},403);
  if (req.headers.get("origin") !== req.nextUrl.origin) return reply({error:"Рұқсат жоқ"},403);
  const body=await req.json().catch(()=>null);
  if (!body) return reply({error:"Деректер қате"},400);
  const {staffId,date,startTime,duration}=body;
  if(typeof staffId!=="string" || typeof date!=="string" || !validDate(date)) return reply({error:"Деректер қате"},400);
  if(!authorized(staffId,session)) return reply({error:"Рұқсат жоқ"},403);
  if (body.action==="cancel") {
    if(typeof body.id!=="string") return reply({error:"ID қате"},400);
    if(getDb().prepare("SELECT block_id FROM whatsapp_receipts WHERE block_id=?").get(body.id))return reply({error:"Төлемі тіркелген жазылуды босатуға болмайды"},409);
    const removed=runInTransaction(tx=>tx.prepare("DELETE FROM blocked_slots WHERE id=? AND staff_id=? AND block_date=? AND reason='WhatsApp booking' AND block_type='manual_block' RETURNING id").get(body.id,staffId,date));
    if(removed)writeAuditLog({actorId:session.userId,actorRole:session.role,action:"whatsapp.cancel",entityType:"blocked_slot",entityId:body.id});
    return removed ? reply({ok:true}) : reply({error:"Жазылу табылмады"},404);
  }
  if (body.action!=="reserve" || typeof staffId!=="string" || typeof date!=="string" || typeof startTime!=="string" || !validDate(date) || !validTime(startTime) || !Number.isInteger(duration) || duration<1 || duration>720) return reply({error:"Деректер қате"},400);
  const result=runInTransaction(tx=>{
    const cal=getSmartDayCalendar({staffId,date,durationMinutes:duration});
    if (!cal.freeSlots.some(s=>s.time===startTime)) return false;
    const end=minutes(startTime)+duration+cal.prepBufferMinutes;
    if(end>=1440) return false;
    const blockId=newId();
    tx.prepare("INSERT INTO blocked_slots (id,staff_id,block_date,start_time,end_time,block_type,reason) VALUES (?,?,?,?,?,'manual_block','WhatsApp booking')").run(blockId,staffId,date,startTime,time(end));
    writeAuditLog({actorId:session.userId,actorRole:session.role,action:"whatsapp.reserve",entityType:"blocked_slot",entityId:blockId});
    return true;
  });
  return result ? reply({ok:true},201) : reply({error:"Бұл уақыт бос емес. Басқа уақытты таңдаңыз."},409);
}
