import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes,generateKeyPairSync } from "node:crypto";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import { NextRequest } from "next/server";
import { getDb,resetDbConnectionForTest } from "../src/lib/db";
import { ensureBootstrapped } from "../src/lib/db/seed";
import { signSessionToken } from "../src/lib/security";
import { GET,POST } from "../src/app/api/admin/operations/route";
import { POST as telegram } from "../src/app/api/telegram/route";
import { POST as crud } from "../src/app/api/admin/crud/route";
import { GET as overview } from "../src/app/api/admin/overview/route";
import { report } from "../src/lib/report";
import { syncSheets,syncCalendar } from "../src/lib/integrations/google";
const dir=mkdtempSync(join(tmpdir(),"san-test-"));
process.env.SQLITE_DB_PATH=join(dir,"test.db");
process.env.SESSION_SECRET=randomBytes(32).toString("hex");
const origin="https://example.org";
const day="2031-02-03";
const headers={origin,cookie:"san_admin_session="+signSessionToken({userId:"usr-owner-1",name:"Test",role:"owner"})};
const request=(body:object)=>new NextRequest(origin,{method:"POST",headers,body:JSON.stringify({day,...body})});
test.before(()=>{ensureBootstrapped();});
test.after(()=>{resetDbConnectionForTest();rmSync(dir,{recursive:true,force:true});});
test("Monthly figures exclude demo data, respect Almaty month and return real ZIP",async()=>{
 const db=getDb();
 db.exec("INSERT INTO expenses(id,branch_id,category,title,amount_kzt,expense_date) SELECT 'test',id,'a','a',1500,'2031-02-03' FROM branches LIMIT 1");
 db.exec("INSERT INTO payments(id,customer_id,method,status,amount_kzt,confirmed_at) SELECT 'test',id,'cash','confirmed',4000,'2031-01-31 20:00:00' FROM customers LIMIT 1");
 db.exec("INSERT INTO payments(id,customer_id,method,status,amount_kzt,confirmed_at,is_demo) SELECT 'fake',id,'cash','confirmed',9999,'2031-02-03',1 FROM customers LIMIT 1");
 assert.deepEqual(report("2031-02").at(-1)?.slice(1),[4000,1500,2500,1,4000]);
 const res=GET(new NextRequest(origin+"?month=2031-02&format=xlsx",{headers}));
 const zip=Buffer.from(await res.arrayBuffer());
 assert.equal(zip.readUInt32LE(),0x04034b50);
 assert.equal(zip.readUInt16LE(zip.length-12),5);
 assert.ok(zip.includes("<v>2500</v>"));
 const stats=await (await overview(new NextRequest(origin,{headers}))).json();
 assert.equal(stats.kpis.revenueKzt,4000);
});
test("Authorization, cross-origin denial, module binding, invalid dates", async()=>{
 assert.equal(GET(new NextRequest(origin)).status,403);
 assert.equal(GET(new NextRequest(origin+"?month=2031-13",{headers})).status,400);
 assert.equal((await POST(new NextRequest(origin,{method:"POST",headers:{...headers,origin:"https://other.test"}}))).status,403);
 assert.equal((await crud(request({module:"calendar",action:"expense.create"}))).status,403);
 assert.equal((await POST(request({action:"r2",key:"a".repeat(64)}))).status,503);
});
test("Encrypted snapshot restores to new SQLite only, tampering fails",async()=>{
 const key=randomBytes(32).toString("hex");
 const box=await (await POST(request({action:"backup",key}))).json();
 const file=join(dir,"box.json");
 const restore=(name:string)=>spawnSync(process.execPath,[...process.execArgv,"scripts/restore.ts",file,join(dir,name)],{env:{...process.env,SAN_BACKUP_KEY:key},encoding:"utf8"});
 writeFileSync(file,JSON.stringify(box));
 const result=restore("valid.db");
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stdout,/Restored 36 tables/);
 assert.notEqual(restore("valid.db").status,0);
 box.tag=Buffer.alloc(16).toString("base64");
 writeFileSync(file,JSON.stringify(box));
 assert.notEqual(restore("invalid.db").status,0);
});
test("Telegram header and private admin chat required",async()=>{
 const secret=randomBytes(32).toString("hex");
 Object.assign(process.env,{TELEGRAM_BOT_TOKEN:"test",TELEGRAM_ADMIN_CHAT_ID:"123",TELEGRAM_WEBHOOK_SECRET:secret});
 assert.equal((await telegram(request({}))).status,403);
 const send=(id:number)=>telegram(new NextRequest(origin,{method:"POST",headers:{"x-telegram-bot-api-secret-token":secret},body:JSON.stringify({message:{text:"/finance",date:Date.now()/1000,from:{id},chat:{id,type:"private"}}})}));
 assert.equal((await (await send(124)).json()).method,undefined);
 assert.equal((await (await send(123)).json()).method,"sendMessage");
});
test("Google requests use aggregate rows and private events without customer fields",async()=>{
 const old=global.fetch;
 Object.assign(process.env,{GOOGLE_PRIVATE_KEY:generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"}),GOOGLE_CLIENT_EMAIL:"test@example.org",GOOGLE_SHEET_ID:"test",GOOGLE_CALENDAR_ID:"test"});
 getDb().exec("INSERT INTO blocked_slots(id,staff_id,block_date,start_time,end_time,reason) VALUES('wa','st-owner','2031-02-03','09:00','10:00','WhatsApp booking')");
 const writes:string[]=[];
 global.fetch=async(url,init)=>{
   if(String(url).includes("oauth2")) return Response.json({access_token:"mock"});
   if(init?.body) writes.push(String(init.body));
   return Response.json({items:[],sheets:[]});
 };
 try{
   await syncSheets("2031-02"); await syncCalendar(day);
   assert.equal(JSON.parse(writes[1]).values.length,33);
   assert.equal(JSON.parse(writes[2]).visibility,"private");
   assert.doesNotMatch(writes.join(""),/phone|customer|@example/);
 }finally{global.fetch=old;}
});
