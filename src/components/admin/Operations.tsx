"use client";
import {useEffect,useState} from "react";
import {todayAlmatyDate} from "@/lib/timezone";

const endpoint="/api/admin/operations";
const btn="rounded-full bg-[#292522] text-white px-4 py-2 disabled:opacity-50";
export function Operations({mode,demo=false}:{demo?:boolean;mode:"backup"|"sync"|"finance"}) {
  const [day,setDay]=useState(todayAlmatyDate);
  const [key,setKey]=useState("");
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [rows,setRows]=useState<(string|number)[][]>([]);
  const month=day.slice(0,7);
  const url=endpoint+"?month="+month;
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    if(mode!=="finance"||!month) return;
    const ctrl=new AbortController();
    setRows([]);setStatus("");
    fetch(url,{cache:"no-store",signal:ctrl.signal}).then(async r=>{
      const data=await r.json();
      if(!r.ok) throw Error(data.error);
      if(!ctrl.signal.aborted) setRows(data.values);
    }).catch(()=>{if(!ctrl.signal.aborted)setStatus("Есеп жүктелмеді");});
    return ()=>ctrl.abort();
  },[mode,month,url,revision]);
  async function run(action:string) {
    if(action==="telegram"&&!confirm("Осы боттың webhook мекенжайын San Studio сайтына ауыстырасыз ба?"))return;
    if(action==="sheets"&&!confirm("San-"+month+" парағының A1:F33 ұяшықтарын жаңартасыз ба?"))return;
    if(action==="calendar"&&!confirm("Таңдалған күндегі San Studio оқиғаларын Google Calendar-мен сәйкестендіресіз бе?"))return;
    setBusy(true);setStatus("");
    try{
      const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({day,action,key})});
      const data=await r.json();
      if(!r.ok)throw Error(data.error);
      if(action==="backup"){
        const link=document.createElement("a");
        link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
        link.download="san-encrypted-"+todayAlmatyDate()+".json";
        link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
        setStatus("Шифрланған көшірме дайын. Кілтті бөлек сақтаңыз.");
      }else setStatus(data.message);
    }catch(e){setStatus(e instanceof Error?e.message:"Қате");}finally{setBusy(false);}
  }
  return <fieldset disabled={busy||(demo&&mode!=="finance")} className="min-w-0 w-full space-y-3 rounded-2xl border border-[#E8D9CA] bg-white p-4 text-sm">
    <legend className="font-bold">{mode==="finance"?"Айлық қаржы есебі":mode==="sync"?"Сыртқы сервистер":"Шифрланған көшірме"}</legend>
    {mode==="finance"?<>
      <div className="flex flex-wrap gap-3"><input aria-label="Есеп айы" type="month" value={month} onChange={e=>{if(e.target.value)setDay(e.target.value+"-01");}}/>
      <button type="button" onClick={()=>refresh(v=>v+1)}>Жаңарту</button>
      {demo?<span className={btn}>Excel (.xlsx) · Демо</span>:<a className={btn} href={url+"&format=xlsx"}>Excel (.xlsx)</a>}</div>
      <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs"><tbody>
      {rows.map((row,i)=><tr key={i} className="border-b first:bg-[#F3EBE2] last:font-bold">{row.map((v,j)=><td className="p-2 first:text-left" key={j}>{typeof v==="number"?v.toLocaleString("kk-KZ"):v}</td>)}</tr>)}
      </tbody></table></div><p>Расталған төлемдер мен тіркелген шығыстар. Демо деректер есептелмейді.</p>
    </>:mode==="sync"?<>
      <p>Күнтізбеге бір күннің жазылулары, кестеге сол айдың қаржы есебі жіберіледі. Күн ауысса, екі күнді де жаңартыңыз.</p>
      <div className="flex flex-wrap gap-2"><input aria-label="Синхрондау күні" type="date" value={day} onChange={e=>setDay(e.target.value||todayAlmatyDate())}/>
      {Object.entries({calendar:"Google Calendar",sheets:"Google Sheets",telegram:"Telegram қосу"}).map(([k,v])=><button key={k} type="button" className={btn} onClick={()=>run(k)}>{v}</button>)}</div>
    </>:<>
      <p>Құпиясөз менеджерінде кездейсоқ 64 HEX таңба жасаңыз (0–9, a–f). Кілтті бөлек сақтаңыз. Онсыз қалпына келтіру мүмкін емес.</p>
      <input className="w-full border rounded p-2" type="password" autoComplete="new-password" placeholder={demo?"Демоға кілт енгізбеңіз":"Көшірме кілті"} value={key} onChange={e=>setKey(e.target.value)}/>
      <div className="flex flex-wrap gap-2">{["backup","r2"].map(k=><button key={k} type="button" disabled={!/^[0-9a-f]{64}$/i.test(key)} className={btn} onClick={()=>run(k)}>{k==="backup"?"Жүктеу":"R2-ге сақтау"}</button>)}</div>
    </>}
    <p role="status" className="break-words">{busy?"Орындалуда…":status}</p>
  </fieldset>;
}
