"use client";
import { useEffect, useState } from "react";
import { todayAlmatyDate } from "@/lib/timezone";
type Staff={id:string;full_name:string};
type Board={days:{date:string;status:string;free:number;busy:number}[];calendar:{allSlots:{time:string;endTime:string;status:string}[]};blocks:{id:string;start_time:string;end_time:string}[]};
export function CalendarBoard({staff,revisionKey=0}:{staff:Staff[];revisionKey?:number}) {
 const [view,setView]=useState("month");
 const [id,setId]=useState("");
 const [date,setDate]=useState(todayAlmatyDate);
 const [duration,setDuration]=useState(30);
 const [board,setBoard]=useState<Board|null>(null);
 const [error,setError]=useState("");
 const [revision,setRevision]=useState(0);
 const [saving,setSaving]=useState(false);
 const [selected,setSelected]=useState("");
 const staffId=id||staff[0]?.id||"";
 useEffect(()=>{
  if(!staffId||!date||duration<1||duration>720||!Number.isInteger(duration)){setBoard(null);setSelected("");return;}
  const controller=new AbortController();
  setBoard(null);setSelected("");setError("");
  const q=new URLSearchParams({staffId,view,month:date.slice(0,7),date,duration:String(duration)});
  fetch("/api/admin/calendar-board?"+q,{signal:controller.signal,cache:"no-store"}).then(async r=>{
   const j=await r.json();if(!r.ok)throw new Error(j.error||"Қате");if(!controller.signal.aborted)setBoard(j);
  }).catch(e=>{if(!controller.signal.aborted)setError(String(e.message));});
  return ()=>controller.abort();
 },[staffId,date,duration,revision,view,revisionKey]);
 async function save(action:string,blockId?:string){
  setSaving(true);setError("");
  try{
   const r=await fetch("/api/admin/calendar-board",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,id:blockId,staffId,date,startTime:selected,duration})});
   const j=await r.json();if(!r.ok)throw new Error(j.error||"Қате");
   setSelected("");setRevision(v=>v+1);
  }catch(e){setError(e instanceof Error?e.message:"Қате");}finally{setSaving(false);}
 }
 const labels:Record<string,string>={free:"Бос",busy:"Бос емес",break:"Үзіліс",past:"Өткен",ended:"Жабық"};
 const colors:Record<string,string>={free:"bg-emerald-100 text-emerald-900",busy:"bg-rose-100 text-rose-900",break:"bg-amber-100 text-amber-900",past:"bg-gray-100 text-gray-600",ended:"bg-gray-100 text-gray-600"};
 const offset=date? (new Date(date.slice(0,7)+"-01T00:00:00Z").getUTCDay()+6)%7:0;
 return <section className="rounded-2xl border border-[#E8D9CA] bg-white p-4 space-y-4">
  <h2 className="text-lg font-bold">Маман күнтізбесі</h2>
  <div className="flex flex-wrap gap-2 text-sm">
   {Object.entries({day:"Күн",week:"Апта",month:"Ай"}).map(([key,label])=><button type="button" key={key} aria-pressed={view===key} className={"rounded-full px-4 py-2 "+(view===key?"bg-[#292522] text-white":"bg-[#F3EBE2]")} onClick={()=>setView(key)}>{label}</button>)}
   <button type="button" className="underline" onClick={()=>setDate(todayAlmatyDate())}>Бүгін</button>
  </div>
  <p className="text-xs text-gray-600">WhatsApp арқылы келісілген уақытты жеке деректерсіз бекітіңіз. Жасыл — қызметке бос уақыт бар; қызыл — бос уақыт жоқ.</p>
  <div className="flex flex-wrap gap-3 text-sm">
   <label>Маман <select className="border rounded p-2" value={staffId} onChange={e=>setId(e.target.value)}>{staff.map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label>
   <label>Күн <input className="border rounded p-2" type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value);}}/></label>
   <label>Ұзақтығы, мин <input className="w-24 border rounded p-2" type="number" min="1" max="720" value={duration||""} onChange={e=>setDuration(Number(e.target.value))}/></label>
   <button className="border rounded px-3" onClick={()=>setRevision(v=>v+1)}>Жаңарту</button>
  </div>
  {error&&<p role="alert" className="text-rose-700">{error}</p>}
  {!staffId?<p>Маман қосыңыз.</p>:!Number.isInteger(duration)||duration<1||duration>720?<p>1–720 минут енгізіңіз</p>:!board?(error?null:<p>Кесте жүктелуде…</p>):<>
  {view!=="day"&&<div className="grid grid-cols-7 gap-1 text-[10px] sm:text-xs">
   {["Дс","Сс","Ср","Бс","Жм","Сб","Жс"].map(d=><span key={d} className="text-center font-semibold">{d}</span>)}
   {Array.from({length:view==="week"?0:offset},(_,i)=><span key={"blank"+i}/>)}
   {board.days.map(d=><button key={d.date} onClick={()=>setDate(d.date)} className={"rounded px-0.5 min-w-0 break-words min-h-14 "+(d.status!=="working"||d.date<todayAlmatyDate()?"bg-gray-100":d.free?"bg-emerald-100":"bg-rose-100")+(d.date===date?" ring-2 ring-[#292522]":"")}><strong>{view==="week"?d.date.slice(5).split("-").reverse().join("."):Number(d.date.slice(-2))}</strong><br/><span>{d.date<todayAlmatyDate()?"Өткен":d.status!=="working"?"Дем.":d.free?d.free+" бос":"Жабық"}</span></button>)}
  </div>}
  <h3 className="font-semibold">{date} · Бастау уақыттары</h3>
  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">{board.calendar.allSlots.map(s=><button key={s.time} disabled={s.status!=="free"||saving} onClick={()=>setSelected(s.time)} className={"rounded p-2 text-xs "+(colors[s.status]||"bg-gray-100")+(selected===s.time?" ring-2 ring-[#292522]":"")}><strong>{s.time}</strong><br/>{labels[s.status]||s.status}</button>)}</div>
  {!board.calendar.allSlots.length&&<p>Жұмыс уақыты жоқ.</p>}
  <button disabled={!selected||saving} className="rounded-full bg-[#292522] px-5 py-2 text-white disabled:opacity-40" onClick={()=>save("reserve")}>{selected?selected+" · WhatsApp жазылуын бекіту":"Бос уақытты таңдаңыз"}</button>
  <h3 className="font-semibold">WhatsApp арқылы бекітілген уақыттар</h3>
  {board.blocks.map(b=><div key={b.id} className="flex justify-between items-center rounded bg-rose-50 p-2 text-sm"><span>{b.start_time}–{b.end_time} (дайындықпен)</span><button disabled={saving} className="underline text-rose-800" onClick={()=>{if(window.confirm("Уақытты қайта ашу керек пе?"))save("cancel",b.id);}}>Босату</button></div>)}
  {!board.blocks.length&&<p className="text-xs text-gray-600">Бұл күні қолмен бекітілген жазылу жоқ.</p>}
  </>}
 </section>;
}
