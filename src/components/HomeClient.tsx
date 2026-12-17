"use client";

import {TimePicker} from "./TimePicker";
import { useState, useRef, useEffect } from "react";
import { ArrowRight, Plus, Check, X, MessageCircle } from "lucide-react";
import { Locale, UI_COPY } from "@/lib/i18n";
import { formatKzt } from "@/lib/timezone";
import { BodyZoneItem, InteractiveBodyMap, MethodType, getZonePrice } from "./InteractiveBodyMap";
import type { CategoryItem, ServiceItem, StaffItem } from "./BookingWizard";
import { servicePhoto } from "@/lib/servicePhoto";

export interface CatalogPayload {
  branches: Array<{
    id: string;
    name_kk: string;
    name_ru: string;
    address_kk: string;
    address_ru: string;
    phone: string;
    whatsapp_number: string;
    instagram_handle: string;
    open_time: string;
    close_time: string;
  }>;
  categories: CategoryItem[];
  services: Array<
    ServiceItem & {
      prep_rules_kk: string;
      prep_rules_ru: string;
      contraindications_kk: string;
      contraindications_ru: string;
      aftercare_kk: string;
      aftercare_ru: string;
    }
  >;
  bodyZones: BodyZoneItem[];
  staff: StaffItem[];
  packages: Array<{
    id: string;
    slug: string;
    name_kk: string;
    name_ru: string;
    description_kk: string;
    description_ru: string;
    zone_codes_json: string;
    method: MethodType;
    regular_price_kzt: number;
    package_price_kzt: number;
    duration_minutes: number;
  }>;
  promotions: Array<{
    id: string;
    code: string;
    title_kk: string;
    title_ru: string;
    description_kk: string;
    description_ru: string;
    discount_type: "percent" | "fixed";
    discount_value: number;
    min_order_kzt: number;
  }>;
  reviews: Array<{
    id: string;
    author_name: string;
    rating: number;
    comment: string;
    admin_reply: string | null;
    created_at: string;
  }>;
  siteContent: Record<string, { kk: string; ru: string }>;
}

const pill = "inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition cursor-pointer";
const dark = pill + " bg-[#402d25] text-white hover:bg-[#754b37]";
const panel = "rounded-3xl border border-[#e7d9cc] bg-white p-5 sm:p-7";
const title = "text-3xl sm:text-5xl font-semibold tracking-tight";
const row = "flex items-center justify-between gap-3";
const summary = "py-4 cursor-pointer font-semibold";

export function HomeClient({data}: {data: CatalogPayload}) {
  const [locale, setLocale] = useState<Locale>("kk");
  const [filter, setFilter] = useState("");
  const [selected, select] = useState<string[]>([]);
  const [method, setMethod] = useState<MethodType>("sugaring");
  const [zones, setZones] = useState<string[]>([]);
  const name = useRef<HTMLInputElement>(null);
  const kk = locale === "kk";
  const tr = (k:string,r:string) => kk ? k : r;
  const sc = (key:string, fallback="") => data.siteContent[key]?.[locale] || fallback;
  const label = (s:{name_kk:string;name_ru:string}) => tr(s.name_kk,s.name_ru);
  const branch = data.branches[0];
  const phone = (branch?.whatsapp_number || sc("contact_whatsapp","77074042006")).replace(/\D/g,"");
  const nav = UI_COPY[locale].nav;
  const toggle = (items:string[],id:string) => items.includes(id) ? items.filter(v=>v!==id) : [...items,id];
  useEffect(()=>{
    const slug = new URLSearchParams(location.search).get("service");
    const service = data.services.find(s=>s.slug===slug);
    if(service) select([service.id]);
  },[data.services]);

  useEffect(()=>setPreference({key:"",text:""}),[selected,zones,method]);
  const products = [...data.services,...data.packages];
  const price = (s:typeof products[number]) => "package_price_kzt" in s ? s.package_price_kzt : s.promo_price_kzt ?? s.price_kzt;
  const methodLabel = {sugaring:"Шугаринг", wax:tr("Балауыз","Воск"),laser:"Лазер",skincare:tr("Күтім","Уход")}[method];
  const parts = data.bodyZones.filter(z=>zones.includes(z.id)).map(z=>({
    id:z.id, text:methodLabel+" · "+label(z), cost:getZonePrice(z,method), minutes:z.duration_minutes, zone:true
  }));
  const discount = parts.length>=3 ? Math.round(parts.reduce((a,z)=>a+z.cost,0)*0.1) : 0;
  const cart = [...products.filter(s=>selected.includes(s.id)).map(s=>({
    id:s.id,text:label(s),cost:price(s),minutes:s.duration_minutes,zone:false
  })),...parts];
  const total = formatKzt(cart.reduce((a,s)=>a+s.cost,0)-discount);
  const minutes=cart.reduce((a,s)=>a+s.minutes,0);
  const duration=minutes+" мин";
  const availableStaff=data.staff.filter(person=>data.services.filter(s=>selected.includes(s.id)).every(s=>{
    try{const ids=JSON.parse(s.specialist_ids_json||"[]");return Array.isArray(ids)&&(!ids.length||ids.includes(person.id)||(person.id==="st-owner"&&ids.every(id=>["st-aliya","st-zarina","st-kamila"].includes(id)&&!data.staff.some(m=>m.id===id))))}catch{return false}
  }));
  const cartKey=JSON.stringify([selected,zones,method,minutes]);
  const [preference,setPreference]=useState({key:"",text:""});
  const savings = tr("Жеңілдік","Скидка")+" −"+formatKzt(discount);
  const result = total+" · "+duration;
  function openChat(){
    const fullName=name.current?.value.trim();
    const message=[
      tr("Сәлеметсіз бе, SAN STUDIO!","Здравствуйте, SAN STUDIO!"),
      fullName && tr("Менің аты-жөнім — ","Меня зовут ")+fullName+".",
      tr("Мына қызметтерге жазылғым келеді","Хочу записаться на следующие услуги"),
      ...cart.map(s=>"• "+s.text+" — "+formatKzt(s.cost)),
      discount ? savings : "",
      tr("Барлығы ","Итого ")+result,
      preference.key===cartKey&&preference.text?preference.text+" · "+tr("Осы уақытты растай аласыз ба?","Подтвердите это время, пожалуйста."):tr("Қай күні, қай уақытта бос орын бар?","В какие дни и часы можно записаться?")
    ].filter(Boolean).join("\n");
    window.open("https://wa.me/"+phone+"?text="+encodeURIComponent(message),"_blank","noopener,noreferrer");
  }
  function choice(s:typeof products[number]){
    const on=selected.includes(s.id);
    return <button type="button" aria-pressed={on} aria-label={label(s)} onClick={()=>select(v=>toggle(v,s.id))}
      className={pill+" max-sm:px-3 max-sm:text-xs "+(on?"bg-[#35634b] text-white":"bg-[#f4e9de] hover:bg-[#ead1bd]")}>
      {on?<Check size={16}/>:<Plus size={16}/>}{on?tr("Таңдалды","Выбрано"):tr("Қосу","Добавить")}
    </button>
  }
  return <main id="top" lang={locale} className="mx-auto max-w-6xl px-4 pb-28 text-[#402d25] sm:px-8 [&_section]:scroll-mt-6">
    <header className={row+" py-5"}>
      <a href="#top" className="font-serif-display inline-flex items-center gap-1.5 whitespace-nowrap text-base font-bold tracking-wider min-[375px]:text-xl sm:gap-2.5 sm:text-3xl sm:tracking-widest">
        <img src="/icon.png" alt="" width={40} height={40} className="size-7 shrink-0 min-[375px]:size-8 sm:size-10" />
        {sc("studio_name","SAN STUDIO")}
      </a>
      <nav className="hidden gap-7 text-sm md:flex">
        <a href="#services">{nav.services}</a><a href="#about">{nav.about}</a><a href="#contacts">{nav.contacts}</a>
      </nav>
      <div className="flex items-center gap-2 sm:gap-3">
        <button className="cursor-pointer text-sm font-bold" onClick={()=>setLocale(kk?"ru":"kk")}>{tr("RU","ҚАЗ")}</button>
        <a className={dark+" max-sm:px-3 max-sm:text-xs"} href={cart.length?"#booking":"#services"}>{tr("Жазылу","Запись")}</a>
      </div>
    </header>
    <section className="grid overflow-hidden rounded-[2rem] bg-[#f0e4d7] md:grid-cols-2">
      <div className="self-center p-7 sm:p-12">
        <p className="text-xs font-bold tracking-[.14em] text-[#875737]">{sc("hero_eyebrow","SAN STUDIO")}</p>
        <h1 className="mt-5 text-[2.6rem] font-semibold leading-[1.05] sm:text-6xl">{sc("hero_title","SAN STUDIO")}</h1>
        <p className="my-6 leading-relaxed">{tr("Шугаринг, балауыз, лазерлік эпиляция және тері күтімі.","Шугаринг, восковая и лазерная эпиляция, уход за кожей.")}</p>
        <a href="#services" className={dark}>{tr("Қызмет таңдау","Выбрать услуги")} <ArrowRight size={18}/></a>
      </div>
      <img src="/studio/welcome.webp" alt="" className="h-56 w-full object-cover md:h-full"/>
    </section>
    <section id="services" className="my-12">
      <h2 className={title}>{tr("Қызметтер мен бағалар","Услуги и цены")}</h2>
      <div className="my-5 flex flex-wrap gap-2">
        {[{id:"",name_kk:"Барлығы",name_ru:"Все"},...data.categories].map(c=>
          <button key={c.id} onClick={()=>setFilter(c.id)} aria-pressed={filter===c.id} className={filter===c.id?dark:pill+" bg-white"}>{label(c)}</button>)}
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.services.filter(s=>!filter||s.category_id===filter).map(s=>
          <article key={s.id} className="grid grid-cols-[28%_1fr] overflow-hidden rounded-3xl border border-[#eadfd4] bg-white sm:block">
            <img loading="lazy" src={servicePhoto(s)} alt={label(s)} className="h-full min-h-36 w-full object-cover sm:h-48"/>
            <div className="p-3 sm:p-5">
              <h3 className="text-xl font-semibold leading-tight sm:min-h-16 sm:text-2xl">{label(s)}</h3>
              <div className={row+" mt-3 flex-wrap"}>
                <div><strong>{formatKzt(price(s))}</strong><p className="text-sm">{s.duration_minutes} мин</p></div>{choice(s)}
              </div>
              <details className="mt-3 text-sm leading-relaxed">
                <summary className="cursor-pointer text-[#8c553c]">{tr("Толығырақ","Подробнее")}</summary>
                <p>{tr(s.description_kk,s.description_ru)}</p>
                <strong>{tr("Дайындық","Подготовка")}</strong><p>{tr(s.prep_rules_kk,s.prep_rules_ru)}</p>
                <strong>{tr("Қарсы көрсетілімдер","Противопоказания")}</strong><p>{tr(s.contraindications_kk,s.contraindications_ru)}</p>
                <strong>{tr("Кейінгі күтім","После процедуры")}</strong><p>{tr(s.aftercare_kk,s.aftercare_ru)}</p>
              </details>
            </div>
          </article>)}
      </div>
      <details className="my-5 rounded-3xl bg-white px-5">
        <summary className={summary}>{tr("Дене аймағы бойынша таңдау","Выбрать по зонам тела")}</summary>
        <InteractiveBodyMap locale={locale} zones={data.bodyZones} selectedZoneIds={zones} method={method}
          onToggleZone={id=>setZones(v=>toggle(v,id))} onClearZones={()=>setZones([])} onChangeMethod={setMethod}
          onProceedToBook={()=>document.getElementById("booking")?.scrollIntoView()}/>
      </details>
      <details className="rounded-3xl bg-white px-5">
        <summary className={summary}><img loading="lazy" src="/studio/offers.webp" alt="" className="mx-3 inline size-16 rounded-2xl object-cover"/>{tr("Пакеттер мен акциялар","Пакеты и акции")}</summary>
        {data.packages.map(s=><div className={row+" border-t border-stone-200 py-4"} key={s.id}>
          <div><strong>{label(s)}</strong><p className="my-1 text-sm">{tr(s.description_kk,s.description_ru)}</p>{formatKzt(price(s))} · {s.duration_minutes} мин</div>{choice(s)}
        </div>)}
        {data.promotions.map(p=><div key={p.id} className="py-3"><b>{tr(p.title_kk,p.title_ru)} · {p.code}</b><p>{tr(p.description_kk,p.description_ru)}</p></div>)}
      </details>
    </section>
    <section id="booking" className="grid overflow-hidden rounded-3xl bg-[#ede4d8] md:grid-cols-[2fr_3fr]">
      <img loading="lazy" src="/studio/booking.webp" alt="" className="h-36 w-full object-cover md:h-full"/>
      <div className="self-center p-6 sm:p-9">
        <h2 className={title}>{tr("WhatsApp арқылы жазылу","Запись в WhatsApp")}</h2>
        <p className="my-4">{tr("Күні мен уақытын маманмен чатта келісесіз. Маман растаған соң жазылуыңыз күшіне енеді.","Договоритесь о дате и времени в чате. Мастер подтвердит запись.")}</p>
        {cart.length?<>{cart.map(s=><div key={s.id} className={row+" border-b border-stone-300 py-2 text-sm"}>
          <span>{s.text}</span><span className="ml-auto whitespace-nowrap">{formatKzt(s.cost)}</span>
          <button aria-label={tr("Алып тастау ","Убрать ")+s.text} className="cursor-pointer p-2" onClick={()=>(s.zone?setZones:select)(v=>v.filter(id=>id!==s.id))}><X size={17}/></button>
        </div>)}
        {discount>0 && <p>{savings}</p>}
        <div className={row+" my-4 flex-wrap"}><strong>{result}</strong><a className="text-sm underline" href="#services">{tr("Тағы қосу","Добавить ещё")}</a></div>
        <TimePicker key={cartKey} staff={availableStaff} minutes={minutes} kk={kk} onPick={text=>setPreference({key:cartKey,text})}/>
        <label className="block text-sm">{tr("Аты-жөніңіз (міндетті емес)","Имя и фамилия (по желанию)")}
          <input ref={name} maxLength={80} autoComplete="off" className="my-2 block w-full rounded-xl bg-white p-3 text-base"/>
        </label>
        <p className="mb-4 text-xs">{tr("Сайт аты-жөніңізді сақтамайды. Ол тек WhatsApp хабарламасына қосылады.","Сайт не сохраняет имя. Оно попадёт только в текст сообщения WhatsApp.")}</p>
        <button className={pill+" w-full bg-[#206448] text-white hover:bg-[#164b36]"} onClick={openChat}><MessageCircle size={18}/>{tr("WhatsApp-та уақытты келісу","Согласовать время в WhatsApp")}</button>
        </>:<a className={dark} href="#services">{tr("Қызмет таңдау","Выбрать услуги")}</a>}
      </div>
    </section>
    <section id="about" className="my-10 grid items-start gap-5 md:grid-cols-2">
      <img src="/studio/studio.webp" loading="lazy" alt="" className="h-64 w-full rounded-3xl object-cover md:h-96"/>
      <div className={panel}>
        <h2 className={title}>{nav.about}</h2>
        <details><summary className={summary}>{tr("Мамандар","Мастера")}</summary>
          {data.staff.map(s=><p className="mb-3" key={s.id}><strong>{s.full_name}</strong> · {tr(s.role_title_kk,s.role_title_ru)}<br/>{tr(s.bio_kk,s.bio_ru)}</p>)}</details>
        <details><summary className={summary}>{tr("Жиі қойылатын сұрақтар","Частые вопросы")}</summary>
          {UI_COPY[locale].faqs.map((f,i)=><div key={f.q} className="mb-3 text-sm"><b>{f.q}</b><p>{i===0?tr("Тіркелу қажет емес. Қызметті таңдап, WhatsApp арқылы маманмен келісіңіз.","Регистрация не нужна. Выберите услуги и согласуйте время в WhatsApp."):f.a}</p></div>)}</details>
        {!!data.reviews.length&&<details><summary className={summary}>{nav.reviews}</summary>
          {data.reviews.map(r=><div className="mb-3 text-sm" key={r.id}><b>{r.author_name} · {r.rating}/5</b><p>{r.comment}</p><p>{r.admin_reply}</p></div>)}</details>}
      </div>
    </section>
    <section id="contacts" className="rounded-3xl bg-[#402d25] p-7 text-white">
      <h2 className="text-3xl">{nav.contacts}</h2>
      <p className="my-3">{branch?tr(branch.address_kk,branch.address_ru):sc("contact_address")} · {sc("working_hours","09:00 – 21:00")}</p>
      <div className="flex flex-wrap gap-5 underline">
        <a href={"tel:+"+phone}>{branch?.phone||phone}</a><a href={"https://wa.me/"+phone}>WhatsApp</a>
        <a href={sc("contact_instagram_url","https://www.instagram.com/sarsembaeeva/")}>Instagram</a><a href={sc("contact_2gis_url","https://2gis.kz/turkestan")}>2GIS</a>
      </div>
    </section>
    {!!cart.length&&<a href="#booking" className={dark+" fixed bottom-4 left-1/2 z-40 w-[92%] max-w-md -translate-x-1/2 shadow-xl"}>
      {tr("Таңдауым","Мой выбор")} ({cart.length}) · {total}<ArrowRight size={18}/>
    </a>}
  </main>
}
