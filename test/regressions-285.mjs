import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowToOrder } from '../src/orders.js';
const ROOT=join(dirname(fileURLToPath(import.meta.url)),'..');
const PORT=3228, BASE=`http://localhost:${PORT}`, tmp=mkdtempSync(join(tmpdir(),'korvex-reg285-'));
let failures=0; const check=(n,c,x='')=>{console.log(`${c?'✅':'❌'} ${n}${x?' — '+x:''}`); if(!c)failures++;};
async function call(path,{method='GET',body,cookie,headers={}}={}){
 const r=await fetch(BASE+path,{method,headers:{'Content-Type':'application/json',...headers,...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
 const data=await r.json().catch(()=>({})); return {status:r.status,data,cookie:(r.headers.get('set-cookie')||'').split(';')[0]};
}
const decimal=rowToOrder(['26/12','منتج','زبون','0910000001','طرابلس','طرابلس','1','','299,50','30,25','329,75','لم يتم الرد'],2);
check('فاصلة عشرية لا تضخم السعر',decimal.price===299.5&&decimal.delevery===30.25&&decimal.total===329.75,JSON.stringify(decimal));
const gs=readFileSync(join(ROOT,'google-apps-script/Code.gs'),'utf8');
check('Code.gs يكتب L/M/N ويتحقق من الهوية وidempotency',gs.includes('getRange(row, 12)')&&gs.includes('phoneKey_')&&gs.includes('append:')&&gs.includes("SECRET_TOKEN === 'CHANGE_ME'")&&gs.includes('length < 24'));
const server=spawn('node',['server.js'],{cwd:ROOT,env:{PATH:process.env.PATH,HOME:process.env.HOME,PORT:String(PORT),DB_PATH:join(tmp,'main.db'),APP_SECRET:'reg285-secret-0123456789abcdef0123456789',
 ACCURATESS_PASSWORD:'',MetaToken:'',META_ACCESS_TOKEN:'',APPS_SCRIPT_URL:'',APPS_SCRIPT_PUSH_URL:'',TURSO_DATABASE_URL:'',TURSO_AUTH_TOKEN:''},stdio:['ignore','pipe','pipe']});
try{
 for(let i=0;i<80;i++){try{const r=await fetch(BASE+'/api/me');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 let r=await call('/api/setup',{method:'POST',body:{username:'reg-main-285',password:'Main-pass-285',fullName:'مدير رئيسي'}});
 const mainAdmin=r.cookie; check('إعداد مدير مساحة 1',r.status===201,`status=${r.status}`);
 r=await call('/api/signup',{method:'POST',body:{fullName:'مالك اختبار',phone:'0700000001',username:'reg-owner-285',password:'Owner-pass-285'}});
 check('signup مستأجر',r.status===201,`status=${r.status}`);
 const owner=r.cookie;
 r=await call('/api/users',{method:'POST',cookie:owner,body:{fullName:'عامل اختبار',username:'reg-worker-285',password:'Worker-pass-285',role:'confirmation'}});
 check('إنشاء عامل مستأجر',r.status===201,`status=${r.status}`);
 r=await call('/api/login',{method:'POST',body:{username:'reg-worker-285',password:'Worker-pass-285',roleIntent:'worker'}});
 const worker=r.cookie; check('دخول عامل مستأجر',r.status===200);
 r=await call('/api/account/password',{method:'POST',cookie:worker,body:{currentPassword:'Worker-pass-285',newPassword:'Worker-new-285',confirmPassword:'Worker-new-285'}});
 const newCookie=r.cookie; check('تغيير كلمة مرور مستأجر',r.status===200,`status=${r.status}`);
 r=await call('/api/me',{cookie:newCookie}); check('جلسة ما بعد تغيير كلمة المرور صالحة',!!r.data.user,r.data.user?.username||'null');
 r=await call('/api/account',{method:'PATCH',cookie:newCookie,body:{username:'reg-worker-286',currentPassword:'Worker-new-285'}});
 const renamedCookie=r.cookie; check('تغيير اسم عامل مستأجر',r.status===200,`status=${r.status} ${JSON.stringify(r.data)}`);
 r=await call('/api/me',{cookie:renamedCookie}); check('جلسة ما بعد تغيير الاسم صالحة',r.data.user?.username==='reg-worker-286',r.data.user?.username||'null');
 r=await call('/api/signup',{method:'POST',body:{fullName:'اسم طويل',phone:'0700000002',username:'reg-long-285',password:'A1'+'x'.repeat(300)}});
 check('كلمة مرور أطول من 256 مرفوضة قبل الإنشاء',r.status===400,`status=${r.status}`);
 r=await call('/api/account',{method:'PATCH',cookie:renamedCookie,headers:{Origin:'https://evil.example'},body:{fullName:'اسم آخر'}});
 check('Origin أجنبي مع Cookie مرفوض',r.status===403,`status=${r.status}`);
 const csv=['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
 '26/12,منتج رجوع,زبون واحد,0910000101,طرابلس,طرابلس,1,,100,15,115,لم يتم الرد',
 '26/12,منتج رجوع,زبون اثنان,0910000102,طرابلس,طرابلس,1,,100,15,115,لم يتم الرد'].join('\n');
 r=await call('/api/import/csv',{method:'POST',cookie:owner,body:{csv}}); check('استيراد رجوع',r.data.inserted===2,`inserted=${r.data.inserted}`);
 r=await call('/api/bootstrap',{cookie:owner}); const ids=r.data.orders.map(o=>o.id);
 r=await call('/api/orders/bulk-status',{method:'POST',cookie:owner,body:{orderIds:[...ids,999999],status:'مؤكدة'}});
 check('bulk count صادق أول مرة',r.data.count===2,JSON.stringify(r.data));
 r=await call('/api/orders/bulk-status',{method:'POST',cookie:owner,body:{orderIds:[...ids,999999],status:'مؤكدة'}});
 check('bulk count صادق عند التكرار',r.data.count===0&&r.data.skipped.length===3,JSON.stringify(r.data));
 r=await call(`/api/orders/${ids[0]}`,{method:'PATCH',cookie:owner,body:{status:'حالة مخترعة'}});
 check('حالة مخترعة مرفوضة يدويًا',r.status===400,`status=${r.status}`);
 r=await call('/api/users',{cookie:mainAdmin});
 check('مدير مساحة 1 لا يرى مستخدمي الشركات',r.status===200&&r.data.users.every(u=>u.username==='reg-main-285'),JSON.stringify(r.data.users?.map(u=>u.username)));
 r=await call('/api/users',{method:'POST',cookie:mainAdmin,body:{fullName:'سرقة اسم',username:'reg-owner-285',password:'Steal-pass-285',role:'admin'}});
 check('مساحة 1 لا تنشئ اسمًا تملكه شركة',r.status===409,`status=${r.status}`);
 r=await fetch(BASE+'/api/health'); const health=await r.json();
 check('health endpoint',r.status===200&&health.ok===true&&health.version===298,JSON.stringify(health));
 check('ترويسات أمان',r.headers.get('x-content-type-options')==='nosniff'&&r.headers.get('x-frame-options')==='DENY');
 r=await call('/api/import/csv',{method:'POST',cookie:owner,body:{csv:'x'.repeat(11*1024*1024)}});
 check('جسم زائد 413 بلا تعليق القفل',r.status===413,`status=${r.status}`);
 r=await call('/api/me',{cookie:owner});
 check('API يعمل بعد جسم زائد',r.status===200&&!!r.data.user,`status=${r.status}`);
}finally{server.kill('SIGTERM');}
if(failures)process.exitCode=1;
