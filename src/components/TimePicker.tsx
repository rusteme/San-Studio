"use client";
import {useEffect,useState} from "react";
import {todayAlmatyDate} from "@/lib/timezone";
type Day={allSlots:{time:string;status:string}[];alternatives?:{nextAvailableDays:{date:string;times:string[]}[]}};
export function TimePicker({staff,minutes,kk,onPick}:{staff:{id:string;full_name:string}[];minutes:number;kk:boolean;onPick:(s:string)=>void}){
 const [id,setId]=useState(""),[day,setDay]=useState(todayAlmatyDate),[time,setTime]=useState(""),[revision,refresh]=useState(0);
 const [data,set]=useState<Day|null>(null),[failed,fail]=useState(false);
 const staffId=staff.find(s=>s.id===id)?.id||staff[0]?.id||"";
 const tr=(k:string,r:string)=>kk?k:r;
 const valid=!!staffId&&minutes>=1&&minutes<=720&&day>=todayAlmatyDate();
 useEffect(()=>{
   if(!valid)return;
   const ctrl=new AbortController();
   set(null);fail(false);
   fetch("/api/availability?"+new URLSearchParams({staffId,date:day,duration:String(minutes),compact:"1"}),{signal:ctrl.signal,cache:"no-store"}).then(async r=>{
    if(!r.ok)throw Error();
    const result=await r.json(); if(!ctrl.signal.aborted)set(result);
   }).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
   return ()=>ctrl.abort();
 },[staffId,day,minutes,revision,valid]);
 function reset(){setTime("");onPick("");set(null);fail(false)}
 if(!staffId||minutes>720)return <p>{tr("Уақытты WhatsApp-та жеке келісіңіз.","Согласуйте время в WhatsApp.")}</p>;
 return <section className="my-4 rounded-2xl bg-white p-4 text-sm">
 <h3 className="mb-3 font-semibold">{tr("Ыңғайлы уақытты таңдаңыз","Выберите удобное время")}</h3>
 <div className="flex flex-wrap items-end gap-3">
 <label className="min-w-0 flex-1">{tr("Маман","Специалист")}<select className="mt-1 block w-full rounded-xl border p-2" value={staffId} onChange={e=>{reset();setId(e.target.value)}}>{staff.map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label>
 <label>{tr("Күн","Дата")}<input type="date" className="mt-1 block max-w-full rounded-xl border p-2" min={todayAlmatyDate()} value={day} onChange={e=>{if(e.target.value!==day){reset();setDay(e.target.value)}}}/></label>
 <button type="button" className="p-2 underline" onClick={()=>{reset();refresh(n=>n+1)}}>{tr("Жаңарту","Обновить")}</button></div>
 <div role="status" className="my-3">{!valid?tr("Бүгінгі немесе алдағы күнді таңдаңыз","Выберите сегодня или будущую дату"):failed?tr("Кесте ашылмады. Уақытты чатта келісуге болады.","Расписание недоступно. Уточните время в чате."):!data?tr("Уақыт тексерілуде…","Проверяем время…"):data.allSlots.some(s=>s.status==="free")?tr("Жасыл уақыт бос. Жазылуды маман WhatsApp-та растайды.","Зелёное время свободно. Мастер подтвердит запись в WhatsApp."):tr("Бұл күні бос уақыт жоқ","В этот день нет свободного времени")}</div>
 <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{data?.allSlots.filter(s=>!["past","ended"].includes(s.status)).map(s=><button type="button" key={s.time} disabled={s.status!=="free"} aria-pressed={s.time===time}
 onClick={()=>{const next=time===s.time?"":s.time;setTime(next);onPick(next?[staff.find(m=>m.id===staffId)?.full_name,day.split("-").reverse().join("."),next].join(" · "):"")}}
 className={"min-h-11 rounded-xl p-2 disabled:bg-stone-100 disabled:text-stone-500 "+(time===s.time?"bg-[#206448] text-white":"bg-emerald-50 text-emerald-900")}>{s.time}{s.status!=="free"&&<small className="block">{s.status==="break"?tr("Үзіліс","Перерыв"):tr("Бос емес","Занято")}</small>}</button>)}</div>
 {data?.alternatives?.nextAvailableDays.map(d=><button className="mt-2 block w-full rounded-xl border p-3 text-left" type="button" key={d.date} onClick={()=>{reset();setDay(d.date)}}>{d.date.split("-").reverse().join(".")} · {d.times.join(", ")} →</button>)}
 </section>
}
