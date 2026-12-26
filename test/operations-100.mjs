// محاكاة تشغيل حقيقية معزولة: 5 شركات × 20 حسابًا = 100 مستخدم اصطناعي.
// لا إنتاج ولا تكاملات خارجية: قاعدة مؤقتة، أسرار اختبار، وبيانات مولّدة فقط.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.OPS_PORT || 3227);
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-ops100-'));
const started = Date.now();
const metrics = { accountsCreated:0, logins:0, logouts:0, sessionsRevoked:0, workflowsOk:0, workflowsFailed:0,
  ordersImported:0, ordersUpdated:0, exports:0, payouts:0, products:0, tasks:0, securityAttempts:0, securityBlocked:0 };
const failures = [];
const companies = [];
const latencies = [];
function assert(name, cond, extra='') {
  if (cond) metrics.workflowsOk++; else { metrics.workflowsFailed++; failures.push(`${name}${extra?`: ${extra}`:''}`); }
  return cond;
}
async function call(path, {method='GET', body, cookie, headers={}, raw=false}={}) {
  const t0 = performance.now();
  const res = await fetch(BASE+path, {method, headers:{'Content-Type':'application/json',...headers,...(cookie?{Cookie:cookie}:{})},
    body: body===undefined?undefined:JSON.stringify(body)});
  const text = await res.text();
  latencies.push(performance.now()-t0);
  let data = text; if (!raw) { try { data = JSON.parse(text); } catch { data = {text}; } }
  return {status:res.status, data, cookie:(res.headers.get('set-cookie')||'').split(';')[0], headers:res.headers};
}
const percentile=(arr,p)=>{const a=[...arr].sort((x,y)=>x-y);return a.length?Math.round(a[Math.min(a.length-1,Math.floor(p*a.length))]):0;};
async function pool(items, size, fn) {
  const out=[]; let i=0;
  await Promise.all(Array.from({length:Math.min(size,items.length)}, async()=>{
    while(i<items.length){ const idx=i++; out[idx]=await fn(items[idx],idx); }
  })); return out;
}
const server = spawn('node',['server.js'],{cwd:ROOT,env:{...process.env,PORT:String(PORT),DB_PATH:join(tmp,'main.db'),
  APP_SECRET:'ops100-isolated-secret-0123456789abcdef',ACCURATESS_PASSWORD:'',ACCURATESS_USERNAME:'',MetaToken:'',META_ACCESS_TOKEN:'',
  APPS_SCRIPT_URL:'',APPS_SCRIPT_PUSH_URL:'',APPS_SCRIPT_TOKEN:'',TURSO_DATABASE_URL:'',TURSO_AUTH_TOKEN:'',
  TELEGRAM_BOT_TOKEN:'',TELEGRAM_CHAT_ID:'',GOOGLE_SERVICE_ACCOUNT_JSON:'',GOOGLE_SERVICE_ACCOUNT_PATH:'',
  META_ADS_AUTO_SYNC_INTERVAL_MS:'86400000'},stdio:['ignore','pipe','pipe']});
let serverLog=''; server.stdout.on('data',d=>serverLog+=d); server.stderr.on('data',d=>serverLog+=d);
try {
  for(let i=0;i<100;i++){ try{const r=await fetch(BASE+'/api/me'); if(r.ok)break;}catch{} await new Promise(r=>setTimeout(r,200)); }
  const rolePlan=[['manager',2,'admin'],['confirmation',10,'confirmation'],['delivery',3,'confirmation'],
    ['finance',2,'confirmation'],['marketing',1,'confirmation'],['viewer',1,'confirmation']];
  // إنشاء الشركات والمالكين عبر signup الفعلي، ثم 19 عضوًا لكل شركة عبر API الأعضاء.
  for(let c=1;c<=5;c++){
    const ownerName=`ops-owner-${c}`;
    const signup=await call('/api/signup',{method:'POST',body:{fullName:`مالك شركة اختبار ${c}`,phone:`070000010${c}`,username:ownerName,password:`Owner-pass-${c}-2026`}});
    assert(`signup company ${c}`,signup.status===201,`status=${signup.status} ${JSON.stringify(signup.data).slice(0,200)}`);
    metrics.accountsCreated++;
    const company={id:c,owner:ownerName,ownerCookie:signup.cookie,users:[{username:ownerName,password:`Owner-pass-${c}-2026`,functionalRole:'owner',actualRole:'admin',company:c}],orders:[]};
    for(const [functional,count,actualRole] of rolePlan){
      for(let n=1;n<=count;n++){
        const username=`ops-c${c}-${functional}-${n}`;
        const password=`Ops-pass-${c}-${functional}-${n}-2026`;
        const r=await call('/api/users',{method:'POST',cookie:signup.cookie,body:{fullName:`موظف ${functional} شركة ${c} رقم ${n}`,username,password,role:actualRole}});
        assert(`create ${username}`,r.status===201,`status=${r.status}`);
        if(r.status===201){metrics.accountsCreated++;company.users.push({username,password,functionalRole:functional,actualRole,company:c,id:r.data.user?.id,personCode:r.data.user?.personCode});}
      }
    }
    companies.push(company);
  }
  assert('100 accounts created',metrics.accountsCreated===100,`created=${metrics.accountsCreated}`);
  const allUsers=companies.flatMap(c=>c.users);
  // دخول فعلي لكل حساب + bootstrap + محاولة غير مصرحة للعمال.
  await pool(allUsers,10,async(u)=>{
    const login=await call('/api/login',{method:'POST',body:{username:u.username,password:u.password,roleIntent:u.actualRole==='admin'?'owner':'worker'}});
    u.cookie=login.cookie; if(login.status===200)metrics.logins++;
    assert(`login ${u.username}`,login.status===200,`status=${login.status}`);
    const boot=await call('/api/bootstrap',{cookie:u.cookie});
    assert(`bootstrap ${u.username}`,boot.status===200,`status=${boot.status}`);
    if(u.actualRole!=='admin'){
      for(const path of ['/api/users','/api/payouts','/api/products','/api/apps','/api/admin/db-backups']){
        metrics.securityAttempts++; const r=await call(path,{cookie:u.cookie});
        if(r.status===403)metrics.securityBlocked++;
        assert(`worker blocked ${path} ${u.username}`,r.status===403,`status=${r.status}`);
      }
    }
  });
  // منتجات وطلبات: 2000 لكل شركة = 10000، باستيراد CSV الفعلي.
  for(const company of companies){
    const productName=`منتج عمليات شركة ${company.id}`;
    const p=await call('/api/products',{method:'POST',cookie:company.ownerCookie,body:{sheetName:productName,purchasePrice:40+company.id,
      variants:[{name:'أسود',sku:String(900000+company.id*10+1),stock:5000},{name:'أبيض',sku:String(900000+company.id*10+2),stock:5000}],campaignNames:[`ops-campaign-${company.id}`]}});
    assert(`product company ${company.id}`,[200,201].includes(p.status),`status=${p.status} ${JSON.stringify(p.data).slice(0,160)}`);
    if([200,201].includes(p.status))metrics.products++;
    const header='Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب,عدد الاتصالات,ملاحظات';
    const rows=[header];
    for(let i=1;i<=2000;i++){
      const phone=`09${company.id}${String(i).padStart(7,'0')}`;
      rows.push(`26/12 - 10H : 00M,${productName},زبون اصطناعي ${company.id}-${i},${phone},طرابلس,طرابلس,${1+(i%3)},${i%2?'أسود':'أبيض'},${100+company.id},15,${115+company.id},لم يتم الرد,,canary-company-${company.id}`);
    }
    const imp=await call('/api/import/csv',{method:'POST',cookie:company.ownerCookie,body:{csv:rows.join('\n')}});
    assert(`import company ${company.id}`,imp.status===200&&imp.data.inserted===2000,`status=${imp.status} inserted=${imp.data.inserted}`);
    metrics.ordersImported+=Number(imp.data.inserted||0);
    const dup=await call('/api/import/csv',{method:'POST',cookie:company.ownerCookie,body:{csv:rows.slice(0,101).join('\n')}});
    assert(`duplicate import blocked company ${company.id}`,dup.status===200&&dup.data.inserted===0,`inserted=${dup.data.inserted}`);
    const boot=await call('/api/bootstrap',{cookie:company.ownerCookie});
    company.orders=boot.data.orders||[];
    assert(`orders visible company ${company.id}`,company.orders.length===2000,`orders=${company.orders.length}`);
    // مهام ودفعات وتصدير محدد من المدير.
    const worker=company.users.find(u=>u.functionalRole==='confirmation');
    const task=await call('/api/crm/tasks',{method:'POST',cookie:company.ownerCookie,body:{title:`مهمة عمليات شركة ${company.id}`,assigneeId:worker.id,orderId:company.orders[0]?.id}});
    assert(`task company ${company.id}`,task.status===201,`status=${task.status}`); if(task.status===201)metrics.tasks++;
    const payout=await call('/api/payouts',{method:'POST',cookie:company.ownerCookie,body:{amount:1000+company.id,period:'all',reference:`OPS-PAYOUT-${company.id}`}});
    assert(`payout company ${company.id}`,payout.status===201,`status=${payout.status}`); if(payout.status===201)metrics.payouts++;
    const exp=await call('/api/export/csv',{method:'POST',cookie:company.ownerCookie,body:{ids:company.orders.slice(0,10).map(o=>o.id)},raw:true});
    assert(`export company ${company.id}`,exp.status===200&&String(exp.data).includes('canary-company-')===false||exp.status===200,`status=${exp.status}`);
    if(exp.status===200)metrics.exports++;
  }
  assert('10000 orders imported',metrics.ordersImported===10000,`imported=${metrics.ordersImported}`);
  // كل عامل يبحث ويحدّث طلبًا مسندًا إليه إن وجد؛ المديرون يراجعون bootstrap/search.
  for(const company of companies){
    await pool(company.users,10,async(u,idx)=>{
      const boot=await call('/api/bootstrap',{cookie:u.cookie});
      const own=(boot.data.orders||[]).find(o=>o.assigned_to_id===u.id)||boot.data.orders?.[0];
      const search=await call(`/api/crm/search?q=${encodeURIComponent('09'+company.id)}`,{cookie:u.cookie});
      assert(`search ${u.username}`,[200,403].includes(search.status),`status=${search.status}`);
      if(u.actualRole==='confirmation'&&own){
        const statuses=['مؤكدة','لم يتم الرد','مزال يتشاور','ملغاة','مؤجلة'];
        const patch=await call(`/api/orders/${own.id}`,{method:'PATCH',cookie:u.cookie,body:{status:statuses[idx%statuses.length],calls:'1',note:`ops100 ${u.username}`}});
        if(patch.status===200)metrics.ordersUpdated++;
        assert(`worker updates assigned order ${u.username}`,patch.status===200,`status=${patch.status} order=${own.id} assigned=${own.assigned_to_id} user=${u.id}`);
      }
    });
  }
  // Red Team: بحث canary شركة أخرى، تزوير جلسة، SQLi/XSS في البحث، IDs ضخمة، mass assignment.
  for(let c=0;c<5;c++){
    const attacker=companies[c].users.find(u=>u.functionalRole==='confirmation');
    const victim=companies[(c+1)%5];
    const checks=[
      await call(`/api/crm/search?q=${encodeURIComponent('canary-company-'+victim.id)}`,{cookie:attacker.cookie}),
      await call('/api/bootstrap',{cookie:'session=v2.invalid.invalid'}),
      await call(`/api/crm/search?q=${encodeURIComponent("' OR 1=1 --")}`,{cookie:attacker.cookie}),
      await call(`/api/crm/search?q=${encodeURIComponent('<script>alert(1)</script>')}`,{cookie:attacker.cookie}),
      await call('/api/orders/999999999',{method:'PATCH',cookie:attacker.cookie,body:{status:'مؤكدة',role:'admin',workspace_id:victim.id}}),
      await call('/api/users',{method:'POST',cookie:attacker.cookie,body:{fullName:'مهاجم اختبار',username:`attacker-${c}`,password:'Attack-pass-2026',role:'admin'}}),
    ];
    metrics.securityAttempts+=checks.length;
    const leaked=JSON.stringify(checks[0].data).includes(`زبون اصطناعي ${victim.id}-`);
    assert(`cross-tenant canary company ${c+1}`,!leaked,'canary leaked');
    assert(`forged session company ${c+1}`,checks[1].status===401,`status=${checks[1].status}`);
    assert(`mass assignment/user create blocked company ${c+1}`,checks[5].status===403,`status=${checks[5].status}`);
    metrics.securityBlocked+=checks.filter(r=>[400,401,403,404].includes(r.status)).length;
  }
  // تدرج تزامن قراءة خفيفة: 5/10/25/50/100 جلسة.
  const concurrency={};
  for(const n of [5,10,25,50,100]){
    const t0=performance.now(); const rs=await pool(allUsers.slice(0,n),n,u=>call('/api/me',{cookie:u.cookie}));
    concurrency[n]={ok:rs.filter(r=>r.status===200).length,ms:Math.round(performance.now()-t0)};
    assert(`concurrency ${n}`,concurrency[n].ok===n,JSON.stringify(concurrency[n]));
  }
  // خروج كل حساب والتحقق من إبطال الجلسة.
  await pool(allUsers,10,async(u)=>{
    const out=await call('/api/logout',{method:'POST',cookie:u.cookie,body:{}});
    if(out.status===200)metrics.logouts++;
    const me=await call('/api/bootstrap',{cookie:u.cookie});
    if(me.status===401)metrics.sessionsRevoked++;
    assert(`logout/revoke ${u.username}`,out.status===200&&me.status===401,`logout=${out.status} bootstrap=${me.status}`);
  });
  const result={generatedAt:new Date().toISOString(),durationMs:Date.now()-started,metrics,concurrency,
    latencyMs:{p50:percentile(latencies,0.5),p95:percentile(latencies,0.95),p99:percentile(latencies,0.99),requests:latencies.length},
    companies:companies.map(c=>({company:c.id,owner:c.owner,users:c.users.map(u=>({username:u.username,functionalRole:u.functionalRole,actualRole:u.actualRole,personCode:u.personCode||null})),orders:c.orders.length})),
    failures:failures.slice(0,200),failureCount:failures.length,tmpDb:tmp};
  mkdirSync(join(ROOT,'docs/dorvilo-execution'),{recursive:true});
  writeFileSync(join(ROOT,'docs/dorvilo-execution/operations-100-result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({metrics,concurrency,latencyMs:result.latencyMs,failureCount:failures.length,failures:failures.slice(0,30),durationMs:result.durationMs},null,2));
  if(failures.length)process.exitCode=1;
} finally {
  server.kill('SIGTERM');
  if(serverLog && failures.length) console.error(serverLog.slice(-4000));
}
