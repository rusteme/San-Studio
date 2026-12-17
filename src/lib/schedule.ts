import { getDb,newId,runInTransaction } from "./db";
import { BookingError,getStudioSchedulingSettings } from "./booking-engine";
import { todayAlmatyDate,timeToMinutes } from "./timezone";
export const clock=(t:unknown):t is string=>typeof t==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export const dateOK=(d:unknown):d is string=>typeof d==="string"&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
type Shift={dow:number;work:boolean;start:string;end:string};
export function commitments(id:string|null,day?:string){
 const buffer=getStudioSchedulingSettings().prepBufferMinutes;
 return getDb().prepare(`SELECT * FROM (
 SELECT staff_id,date(start_at,'+5 hours') day,strftime('%H:%M',start_at,'+5 hours') start,strftime('%H:%M',end_at,'+5 hours') finish,? buffer
 FROM appointments WHERE status IN ('pending','confirmed','rescheduled')
 UNION ALL SELECT staff_id,block_date,start_time,end_time,0 FROM blocked_slots WHERE reason='WhatsApp booking'
 ) WHERE (? IS NULL OR staff_id=?) AND day>=? AND (? IS NULL OR day=?) ORDER BY day`).all(buffer,id,id,todayAlmatyDate(),day??null,day??null) as {day:string;start:string;finish:string;buffer:number}[];
}
export function saveWeek(id:string,week:Shift[]){
 const valid=Array.isArray(week)&&week.length===7&&week.every(s=>s&&Number.isInteger(s.dow)&&s.dow>=0&&s.dow<=6&&typeof s.work==="boolean"&&clock(s.start)&&clock(s.end)&&s.start<s.end)&&new Set(week.map(s=>s.dow)).size===7;
 if(!valid)throw new BookingError("Жеті күннің уақытын тексеріңіз",400,"INVALID_SHIFT");
 return runInTransaction(db=>{
 const branch=db.prepare("SELECT b.open_time,b.close_time FROM branches b JOIN staff s ON s.branch_id=b.id WHERE s.id=? AND s.is_active=1").get(id) as {open_time:string;close_time:string}|undefined;
 if(!branch)throw new BookingError("Маман табылмады",404,"STAFF_NOT_FOUND");
 if(week.some(s=>s.work&&(s.start<branch.open_time||s.end>branch.close_time)))throw new BookingError("Студияның жұмыс уақыты "+branch.open_time+"–"+branch.close_time,400,"OUTSIDE_SCHEDULE");
 const exceptions=new Set((db.prepare("SELECT specific_date FROM staff_schedules WHERE staff_id=? AND specific_date IS NOT NULL").all(id) as {specific_date:string}[]).map(s=>s.specific_date));
 for(const b of commitments(id)){
 if(exceptions.has(b.day))continue;
 const shift=week.find(s=>s.dow===new Date(b.day).getUTCDay())!;
 if(!shift.work||b.start<shift.start||timeToMinutes(b.finish)+b.buffer>timeToMinutes(shift.end))throw new BookingError(b.day+" · "+b.start+" жазылуын алдымен ауыстырыңыз",409,"SCHEDULE_CONFLICT");
 }
 db.prepare("DELETE FROM staff_schedules WHERE staff_id=? AND specific_date IS NULL").run(id);
 for(const s of week)db.prepare("INSERT INTO staff_schedules(id,staff_id,day_of_week,is_working,start_time,end_time,is_day_off) VALUES(?,?,?,?,?,?,?)").run(newId(),id,s.dow,+s.work,s.start,s.end,+!s.work);
 });
}
