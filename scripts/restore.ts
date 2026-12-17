import { createDecipheriv } from "node:crypto";
import { readFileSync,openSync,closeSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { initSchema } from "../src/lib/db";

const [source,dest]=process.argv.slice(2);
const key=process.env.SAN_BACKUP_KEY||"";
if(!source||!dest||!/^[0-9a-f]{64}$/i.test(key)) throw Error("Set SAN_BACKUP_KEY and pass backup.json new.db");
const box=JSON.parse(readFileSync(source,"utf8"));
if(box.version!==1) throw Error("Unknown backup version");
const dec=createDecipheriv("aes-256-gcm",Buffer.from(key,"hex"),Buffer.from(box.iv,"base64"));
dec.setAuthTag(Buffer.from(box.tag,"base64"));
const {tables}=JSON.parse(Buffer.concat([dec.update(Buffer.from(box.data,"base64")),dec.final()]).toString());
closeSync(openSync(dest,"wx",0o600));
const db=new DatabaseSync(dest);
try {
  initSchema(db);
  db.exec("PRAGMA foreign_keys=ON; BEGIN; PRAGMA defer_foreign_keys=ON;");
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  for(const {name} of names) {
    const t=String(name);
    if(t==="whatsapp_receipts"&&tables[t]===undefined)continue; // Original 35-table snapshots
    if(!Array.isArray(tables[t])) throw Error("Missing "+t);
    const cols=db.prepare("PRAGMA table_info("+t+")").all().map(c=>String(c.name));
    const insert=db.prepare("INSERT INTO "+t+" ("+cols.join(",")+") VALUES ("+cols.map(()=>"?").join(",")+")");
    for(const row of tables[t]) insert.run(...cols.map(c=>row[c]));
  }
  if(db.prepare("PRAGMA foreign_key_check").all().length || db.prepare("PRAGMA integrity_check").get()?.integrity_check!=="ok") throw Error("Integrity failure");
  db.exec("COMMIT");
  console.log("Restored",names.length,"tables");
} finally { db.close(); }
