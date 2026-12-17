import { createCipheriv, randomBytes } from "node:crypto";
import { runInTransaction } from "./db";

const tables=["users","profiles","branches","staff","staff_schedules","staff_breaks","service_categories","services","body_zones","customers","appointments","appointment_items","payments","expenses","packages","memberships","customer_memberships","loyalty_transactions","promotions","gift_certificates","reviews","inventory","inventory_transactions","crm_leads","crm_notes","automation_workflows","automation_jobs","notifications","integrations","site_content","consent_records","audit_logs","otp_codes","holidays","blocked_slots","whatsapp_receipts"];
export function backup(key:string) {
  if(!/^[0-9a-f]{64}$/i.test(key)) throw new Error("Invalid key");
  const iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",Buffer.from(key,"hex"),iv);
  const data=runInTransaction(db=>Object.fromEntries(tables.map(t=>[t,db.prepare("SELECT * FROM "+t).all()])));
  const raw=Buffer.from(JSON.stringify({tables:data,createdAt:new Date().toISOString()}));
  if(raw.length>8*1024*1024) throw new Error("Use Durable Object recovery");
  const ciphertext=Buffer.concat([cipher.update(raw),cipher.final()]);
  return {version:1,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:ciphertext.toString("base64")};
}
