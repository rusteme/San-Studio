import { getDb } from "./db";
export type Matrix=(string|number)[][];
export function report(month:string) {
  const db=getDb();
  const rows=db.prepare(`SELECT day,sum(income) income,sum(cost) cost,sum(n) n FROM (
    SELECT date(coalesce(confirmed_at,created_at),'+5 hours') day,amount_kzt income,0 cost,1 n
    FROM payments WHERE status='confirmed' AND is_demo=0
    UNION ALL SELECT date(confirmed_at,'+5 hours'),amount_kzt,0,1 FROM whatsapp_receipts
    UNION ALL SELECT expense_date,0,amount_kzt,0 FROM expenses WHERE is_demo=0
  ) WHERE substr(day,1,7)=? GROUP BY day ORDER BY day`).all(month) as {day:string;income:number;cost:number;n:number}[];
  const totals={income:0,cost:0,n:0};
  const values:Matrix=[["Күн","Кіріс ₸","Шығыс ₸","Таза пайда ₸","Төлем саны","Орташа төлем ₸"]];
  function line(day:string,{income,cost,n}:typeof totals) {
    values.push([day,income,cost,income-cost,n,n?Math.round(income/n):0]);
  }
  for(const r of rows) {
    line(r.day,r);
    totals.income+=r.income;
    totals.cost+=r.cost;
    totals.n+=r.n;
  }
  line(month+" · Барлығы",totals);
  return values;
}

// Stored ZIP records, one worksheet, literal strings only.
function zip(files:Record<string,string>) {
  const blocks:Buffer[]=[], directory:Buffer[]=[];
  let offset=0;
  for(const [path,xml] of Object.entries(files)) {
    const name=Buffer.from(path),data=Buffer.from(xml);
    let crc=-1;
    for(const byte of data) {
      crc^=byte;
      for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(33,12);
    header.writeUInt32LE(~crc>>>0,14);
    header.writeUInt32LE(data.length,18);
    header.writeUInt32LE(data.length,22);
    header.writeUInt16LE(name.length,26);
    const entry=Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20,4);
    header.copy(entry,6,4);
    entry.writeUInt32LE(offset,42);
    directory.push(entry,name);
    blocks.push(header,name,data);
    offset+=header.length+name.length+data.length;
  }
  const index=Buffer.concat(directory),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length/2,8);
  end.writeUInt16LE(directory.length/2,10);
  end.writeUInt32LE(index.length,12);
  end.writeUInt32LE(offset,16);
  return new Uint8Array(Buffer.concat([...blocks,index,end]));
}
export function xlsx(values:Matrix) {
  const ns="http://schemas.openxmlformats.org/",rel=ns+"officeDocument/2006/relationships",sheet=ns+"spreadsheetml/2006/main";
  const links=(type:string,target:string)=>`<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
  const rows=values.map((row,i)=>`<row r="${i+1}">`+row.map((v,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    return typeof v==="number"?`<c r="${ref}"><v>${v}</v></c>`:`<c r="${ref}" t="inlineStr"><is><t>${v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")}</t></is></c>`;
  }).join("")+"</row>").join("");
  return zip({
    "[Content_Types].xml":`<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels":links("officeDocument","xl/workbook.xml"),
    "xl/workbook.xml":`<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Қаржы" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":links("worksheet","worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml":`<worksheet xmlns="${sheet}"><cols><col min="1" max="6" width="23" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`
  });
}
