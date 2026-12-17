"use client";
import {useState} from "react";
import {servicePhoto} from "@/lib/servicePhoto";
type Row=Record<string,unknown>;
type Save=(p:Row)=>Promise<unknown>;
const field="w-full min-w-0 rounded-xl border border-[#E8D9CA] bg-[#FAF7F2] p-2 text-sm";
const button="rounded-full bg-[#292522] px-4 py-3 text-sm text-white disabled:opacity-50";
const days=["Жексенбі","Дүйсенбі","Сейсенбі","Сәрсенбі","Бейсенбі","Жұма","Сенбі"];
export function WeekEditor({staffId,rows,save}:{staffId:string;rows:Row[];save:Save}){
 const [busy,set]=useState(false);
 return <details className="my-3 rounded-xl border p-3 text-sm">
 <summary className="cursor-pointer font-semibold">Апталық жұмыс кестесі</summary>
 <form onSubmit={async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);
 const week=days.map((_,dow)=>({dow,start:f.get("a"+dow),end:f.get("b"+dow),work:f.has("w"+dow)}));
 set(true);try{await save({module:"staff",action:"staff.schedule",staffId,week})}finally{set(false)}
 }}>
 <p className="my-3 text-xs">Жұмыс күндерін белгілеңіз. Жеке күндер мен үзілістер сақталады.</p>
 {[1,2,3,4,5,6,0].map(d=>{const r=rows.find(x=>x.staff_id===staffId&&x.day_of_week===d&&!x.specific_date);
 return <div key={d} className="my-2 grid grid-cols-2 items-center gap-2 sm:grid-cols-3">
 <label className="col-span-2 sm:col-span-1"><input type="checkbox" name={"w"+d} defaultChecked={!!r?.is_working&&!r?.is_day_off}/> {days[d]}</label>
 {["a","b"].map((n,i)=><input key={n} aria-label={days[d]+(i?" аяқталуы":" басталуы")} type="time" className={field} required name={n+d} defaultValue={String(i?r?.end_time||"21:00":r?.start_time||"09:00")}/>)}</div>})}
 <button className={button} disabled={busy}>Кестені сақтау</button></form></details>
}
async function upload(file:File){
 if(file.size>12*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("JPG, PNG немесе WebP, 12 МБ дейін");
 const bitmap=await createImageBitmap(file);
 const canvas=document.createElement("canvas");
 const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
 canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
 canvas.getContext("2d")!.drawImage(bitmap,0,0,canvas.width,canvas.height);
 bitmap.close();
 const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/webp",0.84));
 if(!blob||blob.type!=="image/webp"||blob.size>2097152)throw Error("Суретті кішірейтіп көріңіз");
 const r=await fetch("/api/media",{method:"POST",body:blob});
 const j=await r.json();if(!r.ok)throw Error(j.error);return j.url;
}
export function ServicesEditor({data,save}:{data?:{staff:Row[];items:Row[];categories:Row[]};save:Save}){
 const [active,choose]=useState(""),[error,fail]=useState(""),[busy,set]=useState(false);
 if(!data)return <p>Жүктелуде…</p>;
 const item=data.items.find(s=>s.id===active);
 return <section className="space-y-3">
 <label className="block">Қызметті таңдаңыз немесе жаңасын қосыңыз
 <select disabled={busy} className={field} value={active} onChange={e=>{choose(e.target.value);fail("")}}>
 <option value="">＋ Жаңа қызмет</option>
 {data.items.map(s=><option value={String(s.id)} key={String(s.id)}>{s.is_active?"":"Жасырын · "}{String(s.name_kk)} · {String(s.price_kzt)} ₸</option>)}</select></label>
 <form key={active} className="grid gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4 text-sm sm:grid-cols-2" onSubmit={async e=>{
 e.preventDefault();fail("");const f=new FormData(e.currentTarget);const file=f.get("file");set(true);
 try{
 const img=file instanceof File&&file.size?await upload(file):f.has("reset")?null:undefined;
 const saved=await save({module:"services",action:"service.upsert",id:active||undefined,staffIds:f.getAll("staff"),categoryId:f.get("category"),nameKk:f.get("name_kk"),nameRu:f.get("name_ru"),descriptionKk:f.get("description_kk"),descriptionRu:f.get("description_ru"),priceKzt:Number(f.get("price_kzt")),durationMinutes:Number(f.get("duration_minutes")),promoPriceKzt:f.get("promo_price_kzt")||null,isActive:f.has("visible"),imageUrl:img}) as {id:string}|null;
 if(saved)choose(saved.id);
 }catch(e){fail(e instanceof Error?e.message:"Сақталмады")}finally{set(false)}
 }}>
 <label>Санат<select className={field} name="category" required defaultValue={String(item?.category_id||"")}><option value="">Таңдаңыз</option>{data.categories.map(c=><option key={String(c.id)} value={String(c.id)}>{String(c.name_kk)}</option>)}</select></label>
 <label className="self-center"><input type="checkbox" name="visible" defaultChecked={!item||!!item.is_active}/> Сайтта көрсету</label>
 {Object.entries({name_kk:"Атауы",name_ru:"Название",description_kk:"Сипаттама",description_ru:"Описание",price_kzt:"Баға, ₸",promo_price_kzt:"Акция бағасы, ₸",duration_minutes:"Ұзақтығы, мин"}).map(([k,label])=><label key={k}>{label}
 <input className={field} type={/kzt|minutes/.test(k)?"number":"text"} min={k==="duration_minutes"?1:0} max={k==="duration_minutes"?720:undefined} name={k} required={!k.startsWith("description")&&k!=="promo_price_kzt"} defaultValue={String(item?.[k]??(k==="duration_minutes"?30:""))}/></label>)}
 <fieldset><legend>Қызмет көрсететін мамандар</legend><small>Белгі қоймасаңыз, барлық маманға қолжетімді.</small>
 {data.staff.map(m=><label className="block my-1" key={String(m.id)}><input type="checkbox" name="staff" value={String(m.id)} defaultChecked={String(item?.specialist_ids_json||"").includes(JSON.stringify(m.id))}/> {String(m.full_name)}</label>)}</fieldset>
 <label className="min-w-0">Сурет<input name="file" type="file" accept="image/jpeg,image/png,image/webp" className={field}/></label>
 {item&&<div className="flex items-center gap-3">{!!item.is_active&&<img src={servicePhoto({slug:String(item.slug),image_url:item.image_url as string|null})} className="h-16 w-16 rounded-xl object-cover" alt="Қазіргі сурет"/>}<label><input name="reset" type="checkbox"/> Әдепкі суретке қайтару</label></div>}
 <button className={button} disabled={busy}>{busy?"Сақталуда…":active?"Өзгерісті сақтау":"Қызмет қосу"}</button>
 {error&&<p role="alert">{error}</p>}</form></section>
}
export function Receipts({rows,save}:{rows:Row[];save:Save}){
 const [busy,set]=useState(false);
 return <details className="rounded-2xl bg-white p-4 text-sm">
 <summary className="font-semibold cursor-pointer">WhatsApp · Төлем тіркеу</summary>
 <p className="my-2">Тек клиент төлеген соң тіркеңіз. Кіріс төлем тіркелген күнге есептеледі.</p>
 {!rows.length&&<p>Бүгінгі және өткен жазылулар жоқ.</p>}
 {rows.map(r=><form key={String(r.id)} className="flex flex-wrap gap-3 border-t py-3 items-center" onSubmit={async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);const amountKzt=Number(f.get("amount"));
 if(busy||!confirm([r.full_name,r.block_date,r.start_time,amountKzt+" ₸",f.get("method")].join(" · ")+" — төлемді растайсыз ба?"))return;
 set(true);try{await save({module:"finance",action:"payment.whatsapp",amountKzt,id:r.id,method:f.get("method")})}finally{set(false)}
 }}>
 <span>{String(r.block_date)} · {String(r.start_time)} · {String(r.full_name)}</span>
 {r.amount_kzt!=null?<strong>{String(r.amount_kzt)} ₸ · {String(r.method)}</strong>:<>
 <input aria-label="Төлем сомасы" required name="amount" min={1} max={100000000} type="number" className="rounded-lg border p-2 w-32" placeholder="Сома ₸"/>
 <select aria-label="Төлем түрі" name="method" className="p-2"><option value="kaspi">Kaspi</option><option value="cash">Қолма-қол</option><option value="card">Карта</option></select>
 <button className={button} disabled={busy}>Төлемді тіркеу</button></>}
 </form>)}</details>
}
