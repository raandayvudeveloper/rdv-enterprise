const FORMULA_PREFIX=/^[=+\-@\t\r]/;
const EMAIL_RE=/([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const PHONE_RE=/(\+?\d{2,4})[\s-]?\d{3,4}[\s-]?(\d{3,4})/g;

export function csvCell(value){
 const raw=value===null||value===undefined?'':String(value);
 const neutralized=FORMULA_PREFIX.test(raw.trimStart())?`'${raw}`:raw;
 return `"${neutralized.replace(/"/g,'""')}"`;
}

export function toCsv(headers,rows){
 const lines=[headers.map(csvCell).join(',')];
 for(const row of rows)lines.push(row.map(csvCell).join(','));
 return lines.join('\r\n')+'\r\n';
}

export function sendCsv(res,filename,headers,rows){
 const safeName=String(filename||'export.csv').replace(/[^a-zA-Z0-9._-]/g,'_');
 const body=toCsv(headers,rows);
 res.writeHead(200,{
  'content-type':'text/csv; charset=utf-8',
  'content-disposition':`attachment; filename="${safeName}"`,
  'cache-control':'no-store'
 });
 res.end(body);
 return true;
}

const SECRET_KEYS=new Set(['pinhash','password','secret','token','rdv_session','demoOtp']);

export function redactPii(value){
 if(value===null||value===undefined)return value;
 if(typeof value==='string'){
  return value
   .replace(EMAIL_RE,'$1***$2')
   .replace(PHONE_RE,'$1***$2');
 }
 if(Array.isArray(value))return value.map(redactPii);
 if(typeof value==='object'){
  const out={};
  for(const [k,v] of Object.entries(value)){
   if(SECRET_KEYS.has(k.toLowerCase()))out[k]='[REDACTED]';
   else if(['phone','email','maskedphone'].includes(k.toLowerCase())&&typeof v==='string')out[k]=redactPii(v);
   else out[k]=redactPii(v);
  }
  return out;
 }
 return value;
}
