import { createHash,sign } from "node:crypto";
import { getDb } from "../db";
import { report } from "../report";

function required(name:string) {
  const value=process.env[name];
  if(!value) throw new Error("Missing "+name);
  return value;
}
const encode=(data:object)=>Buffer.from(JSON.stringify(data)).toString("base64url");
async function google(scope:string) {
  const now=Math.floor(Date.now()/1000),aud="https://oauth2.googleapis.com/token";
  const claims={iss:required("GOOGLE_CLIENT_EMAIL"),scope:"https://www.googleapis.com/auth/"+scope,aud,iat:now,exp:now+1800};
  const input=encode({alg:"RS256",typ:"JWT"})+"."+encode(claims);
  const sig=sign("RSA-SHA256",Buffer.from(input),required("GOOGLE_PRIVATE_KEY").replace(/\\n/g,"\n")).toString("base64url");
  const res=await fetch(aud,{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:input+"."+sig}),signal:AbortSignal.timeout(10000)});
  const token=(await res.json() as {access_token?:string}).access_token;
  if(!res.ok||!token) throw new Error("Google authorization");
  return async (url:string,method="GET",data?:object)=>{
    const response=await fetch(url,{method,signal:AbortSignal.timeout(10000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(data)});
    if(!response.ok) throw new Error("Google "+response.status);
    return response;
  };
}

export async function syncSheets(month:string) {
  const root="https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(required("GOOGLE_SHEET_ID"));
  const api=await google("spreadsheets");
  const title="San-"+month;
  const meta=await (await api(root+"?fields=sheets(properties(title))")).json() as {sheets:{properties:{title:string}}[]};
  if(!meta.sheets.some(s=>s.properties.title===title))
    await api(root+":batchUpdate","POST",{requests:[{addSheet:{properties:{title}}}]});
  const values=report(month);
  while(values.length<33) values.push(Array(6).fill(""));
  await api(root+"/values/"+encodeURIComponent("'"+title+"'!A1:F33")+"?valueInputOption=RAW","PUT",{values});
  return "Google Sheets · "+title+" жаңартылды";
}

type EventRow={id:string;start:string;end:string;staff:string};
type Remote={id:string;extendedProperties?:{private?:{hash?:string}}};
export async function syncCalendar(day:string) {
  const root="https://www.googleapis.com/calendar/v3/calendars/"+encodeURIComponent(required("GOOGLE_CALENDAR_ID"))+"/events";
  const api=await google("calendar.events");
  const db=getDb();
  const rows=db.prepare("SELECT 'a'||id id,start_at start,end_at end,staff_id staff FROM appointments WHERE is_demo=0 AND status IN ('confirmed','completed','rescheduled') AND date(start_at,'+5 hours')=? UNION ALL SELECT 'b'||id,block_date||'T'||start_time||':00+05:00',block_date||'T'||end_time||':00+05:00',staff_id FROM blocked_slots WHERE block_date=? AND reason='WhatsApp booking'").all(day,day) as EventRow[];
  const params=new URLSearchParams({privateExtendedProperty:"sanDay="+day,maxResults:"2500"});
  const list=await (await api(root+"?"+params)).json() as {items:Remote[];nextPageToken?:string};
  if(list.nextPageToken) throw new Error("Too many events");
  const existing=new Map(list.items.map(e=>[e.id,e]));
  let changed=0,pending=0;
  const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
  for(const row of rows) {
    const id=digest("san:"+day+":"+row.id),hash=digest(JSON.stringify(row));
    const remote=existing.get(id);
    existing.delete(id);
    if(remote?.extendedProperties?.private?.hash===hash) continue;
    if(changed>=20){pending++;continue;}
    const event={summary:"San Studio · "+row.staff,visibility:"private",start:{dateTime:row.start},end:{dateTime:row.end},extendedProperties:{private:{sanDay:day,hash}}};
    if(remote) await api(root+"/"+id,"PATCH",event);
    else await api(root,"POST",{id,...event});
    changed++;
  }
  for(const id of existing.keys()) {
    if(changed>=20){pending++;continue;}
    await api(root+"/"+encodeURIComponent(id),"DELETE");
    changed++;
  }
  return day+" · Өзгеріс саны "+changed+(pending?". Қалғаны "+pending+". Қайта басыңыз.":"");
}
