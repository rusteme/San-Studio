"use client";

import React,{useState} from "react";

import {CalendarBoard} from "@/components/admin/CalendarBoard";
import {Operations} from "@/components/admin/Operations";
import {todayAlmatyDate} from "@/lib/timezone";
const staff=[{id:"1",full_name:"Аружан"},{id:"2",full_name:"Мадина"}];
const time=(m:number)=>String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
let holds:{staff:string;day:string;id:string;from:number;to:number;start_time:string;end_time:string}[]=[];
function board(q:URLSearchParams){
 const d=q.get("date")!,v=q.get("view"),id=q.get("staffId"),min=Number(q.get("duration"))+10;
 const start=new Date(d);
 if(v==="week") start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
 if(v==="month") start.setUTCDate(1);
 const schedule=(date:string)=>{
 const off=new Date(date).getUTCDay()===0;
 const busy=holds.filter(h=>h.staff===id&&h.day===date);
 const allSlots=off?[]:Array.from({length:20},(_,i)=>{
 const n=540+i*30;
 const status=date<todayAlmatyDate()?"past":n+min>1140?"ended":n<840&&n+min>780?"break":busy.some(b=>b.from<n+min&&b.to>n)||((i+Number(id)+Number(date.slice(-2)))%7<2)?"busy":"free";
 return {time:time(n),status};
 });
 return {date,allSlots,status:off?"day_off":"working",free:allSlots.filter(s=>s.status==="free").length};
 };
 const days=Array.from({length:v==="month"?new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate():v==="week"?7:1},(_,i)=>schedule(new Date(+start+i*86400000).toISOString().slice(0,10)));
 return {days,calendar:schedule(d),blocks:holds.filter(h=>h.staff===id&&h.day===d)};
}
const demoFetch=async(url:string,options:RequestInit={})=>{
 const q=new URL(url,"https://demo.invalid").searchParams;
 let result;
 if(url.includes("calendar-board")){
 if(options.body){
 const b=JSON.parse(String(options.body));
 if(b.action==="reserve"){let [h,m]=b.startTime.split(":").map(Number),from=h*60+m,to=from+b.duration+10;
 holds.push({staff:b.staffId,day:b.date,id:String(Date.now()),from,to,start_time:b.startTime,end_time:time(to)});}
 else holds=holds.filter(h=>h.id!==b.id);
 result={ok:true};
 }else result=board(q);
 }else if(!options.body){const m=q.get("month");result={values:[["Күн","Кіріс ₸","Шығыс ₸","Таза пайда ₸","Төлем саны","Орташа төлем ₸"],[m+"-01",45000,8000,37000,5,9000],[m+"-02",54000,11000,43000,6,9000],[m+"-03",69000,15000,54000,6,11500],[m+" · Барлығы",168000,34000,134000,17,9882]]};}
 else result={message:"Демо режимі. Дерек жіберілмеді."};
 return Response.json(result);
};
function Demo(){
 const [view,set]=useState<"calendar"|"finance"|"sync"|"backup">("calendar");
 return <main className="max-w-4xl mx-auto p-4 space-y-4"><header className="flex flex-wrap gap-3 items-center justify-between text-xl"><b>SÄN <em>STUDIO</em></b><small>ДЕМО · СЫНАҚ ДЕРЕКТЕРІ</small></header>
 <nav className="flex flex-wrap gap-2">{Object.entries({calendar:"Күнтізбе",finance:"Қаржы",sync:"Интеграциялар",backup:"Резервтік көшірме"}).map(([k,n])=><button className={view===k?"px-4 py-2 rounded-full bg-[#292522] text-white":"px-4 py-2 rounded-full border border-[#E8D9CA]"} key={k} aria-current={view===k} onClick={()=>set(k as typeof view)}>{n}</button>)}</nav>
 {view==="calendar"?<CalendarBoard staff={staff}/>:<Operations key={view} mode={view} demo/>}
 <footer className="text-xs">Көрсетілім үшін жасалған үлгі. Деректер сақталмайды. Сыртқы сервистер өшірулі.</footer></main>
}
export default function Preview(){
 const [ready,set]=useState(false);
 React.useEffect(()=>{const previous=window.fetch;window.fetch=(url,opts)=>typeof url==="string"&&url.startsWith("/api/admin/")?demoFetch(url,opts):previous(url,opts);set(true);return ()=>{window.fetch=previous;};},[]);
 return ready?<Demo/>:null;
}
