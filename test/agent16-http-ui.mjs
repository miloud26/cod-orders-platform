// الوكيل 16 — اختبار HTTP/UI محلي معزول تمامًا، بلا متصفح حي.
// يُقلع server.js على منفذ حر بقاعدة SQLite مؤقتة وبيانات اصطناعية
// فقط، ويوجّه كل التكاملات الخارجية إلى محاكاة localhost تُعدّ
// ضرباتها ومساراتها. لا يعدّل أي كود مشترك ولا يلمس قاعدة
// الإنتاج ولا أي حساب حقيقي.
// التشغيل: node test/agent16-http-ui.mjs
import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

// محاكاة التكاملات: أي اتصال خارجي مزعوم يصل هنا ويُعدّ، ولا يخرج شيء
let integrationHits = 0;
const integrationPaths = [];
const mock = createServer((req, res) => {
  integrationHits++;
  integrationPaths.push(`${req.method} ${req.url}`);
  req.resume();
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rows: [], data: [] }));
  });
});
const mockPort = await freePort();
await new Promise((r) => mock.listen(mockPort, '127.0.0.1', r));
const mockBase = `http://127.0.0.1:${mockPort}`;

const port = await freePort();
const BASE = `http://127.0.0.1:${port}`;
const tmp = mkdtempSync(join(tmpdir(), 'agent16-http-ui-'));
// تصفير صريح لكل سر/تكامل: server.js لا يقرأ .env فوق متغير موجود
// أصلًا في البيئة، فالتصفير هنا يعزل الاختبار حتى لو وُجد .env محلي.
const BLANK = ['ACCURATESS_PASSWORD', 'ADMIN_USERNAME', 'ADMIN_PASSWORD',
  'ADMIN_FULL_NAME', 'APPS_SCRIPT_TOKEN', 'GOOGLE_SERVICE_ACCOUNT_JSON',
  'GOOGLE_SERVICE_ACCOUNT_PATH', 'META_ACCESS_TOKEN', 'MetaToken',
  'SPREADSHEET_ID', 'SHEET_NAME', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID',
  'TURSO_AUTH_TOKEN', 'TURSO_DATABASE_URL', 'VERCEL', 'WILDCARD_DOMAIN_ACTIVE'];
const env = { ...process.env, PORT: String(port), DB_PATH: join(tmp, 'test.db'),
  APP_SECRET: randomBytes(32).toString('hex'),
  ACCURATESS_ENDPOINT: `${mockBase}/graphql`, ACCURATESS_USERNAME: 'agent16-synthetic',
  APPS_SCRIPT_URL: `${mockBase}/exec`, APPS_SCRIPT_PUSH_URL: `${mockBase}/exec`,
  META_GRAPH_BASE_URL: mockBase, ALLOW_PRIVATE_INTEGRATION_URLS: '1',
  META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000' };
for (const k of BLANK) env[k] = '';
const server = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function timed(path, opts = {}) {
  const t0 = performance.now();
  const res = await fetch(BASE + path, opts);
  const buf = Buffer.from(await res.arrayBuffer());
  return { res, buf, text: buf.toString('utf8'), ms: Math.round(performance.now() - t0) };
}
async function api(path, { method = 'GET', body, cookie } = {}) {
  const { res, text, ms } = await timed(path, { method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = JSON.parse(text); } catch { /* يبقى فارغًا */ }
  return { status: res.status, data, ms,
    cookie: (res.headers.get('set-cookie') || '').split(';')[0],
    setCookie: res.headers.get('set-cookie') || '' };
}
const rawPath = (path, headers = {}) => new Promise((resolve, reject) => {
  const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET', headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      const buf = Buffer.concat(chunks);
      resolve({ status: res.statusCode, headers: res.headers, buf, body: buf.toString('utf8') });
    });
  });
  req.on('error', reject);
  req.end();
});

try {
  let ready = false;
  for (let i = 0; i < 75 && !ready; i++) {
    try { ready = (await fetch(BASE + '/api/me')).ok; } catch { /* انتظر الإقلاع */ }
    if (!ready) await new Promise((r) => setTimeout(r, 200));
  }
  check('إقلاع الخادم المعزول', ready, ready ? `port=${port}` : serverLog.slice(-400));
  if (!ready) throw new Error('server did not start');

  // صفحات عامة وهيكل SPA
  const landing = await timed('/');
  check('GET / صفحة هبوط بروابط دخول/تسجيل/أسعار',
    landing.res.status === 200 && landing.text.includes('/login')
      && landing.text.includes('/signup') && landing.text.includes('/pricing'),
    `${landing.ms}ms ${landing.buf.length}B`);
  for (const [path, marker] of [['/pricing', 'الأسعار'], ['/signup', 'id="signup-form"']]) {
    const r = await timed(path);
    check(`GET ${path}`, r.res.status === 200 && r.text.includes(marker), `${r.ms}ms`);
  }
  const spaRoutes = ['login', 'overview', 'orders', 'search', 'earnings', 'products',
    'shipments', 'fees', 'inventory', 'payouts', 'channels', 'apps', 'members',
    'subscriptions', 'settings'];
  const spaResults = await Promise.all(spaRoutes.map((r) => timed('/' + r, { redirect: 'manual' })));
  check('مسارات SPA المحمية بلا جلسة تحوّل للدخول و/login وحده يخدم الهيكل',
    spaResults[0].res.status === 200 && spaResults[0].text.includes('id="auth-form"')
      && spaResults.slice(1).every((r) => r.res.status === 302 && r.res.headers.get('location') === '/login'),
    `${spaRoutes.length} routes, max ${Math.max(...spaResults.map((r) => r.ms))}ms`);
  const loginPage = spaResults[0];
  check('هيكل الدخول: بطاقتان + نموذج + هيكل تحميل، وكاش no-cache',
    loginPage.text.includes('data-auth-role="worker"')
      && loginPage.text.includes('data-auth-role="owner"')
      && loginPage.text.includes('id="boot"')
      && (loginPage.res.headers.get('cache-control') || '').includes('no-cache'));
  console.log('ℹ️ ترويسات أمان على /login (رصد فقط): '
    + ['content-security-policy', 'x-content-type-options', 'x-frame-options',
      'referrer-policy', 'strict-transport-security']
      .map((h) => `${h}=${loginPage.res.headers.get(h) || '—'}`).join(' | '));

  // أصول مربوطة من index.html فعلًا
  const assetPaths = [...new Set([...loginPage.text.matchAll(/(?:src|href)="(\/[^"#]+)"/g)]
    .map((m) => m[1]).filter((p) => /\.(js|css|svg|webmanifest|ico|png)/.test(p)))];
  const assets = await Promise.all(assetPaths.map(async (p) => ({ p, r: await timed(p) })));
  check('كل أصول index.html المحلية تُخدم 200', assets.every((a) => a.r.res.status === 200),
    assets.map((a) => `${a.p}:${a.r.res.status}`).join(' '));
  const versioned = assets.find((a) => a.p.includes('?v='));
  check('أصل بإصدار ?v= كاشه immutable',
    !!versioned && (versioned.r.res.headers.get('cache-control') || '').includes('immutable'),
    versioned?.p || 'لا أصل مُصدَّر');
  const appAsset = assets.find((a) => a.p.startsWith('/app.js'));
  // طلب خام: fetch يفك gzip تلقائيًا فلا يرى بايتات السلك المضغوطة
  const gz = await rawPath(appAsset.p, { 'Accept-Encoding': 'gzip' });
  check('app.js مضغوط gzip على السلك ويُفك لنفس البايتات',
    gz.headers['content-encoding'] === 'gzip'
      && gunzipSync(gz.buf).equals(appAsset.r.buf),
    `${appAsset.r.buf.length}B -> ${gz.buf.length}B gzip`);

  // حدود المسارات: مجهول، مستأجر وهمي، وتسلل مسار
  const unknown = await timed('/agent16-no-such-tenant/overview');
  check('رابط مستأجر وهمي 404 صريح لا لوحة', unknown.res.status === 404, `status=${unknown.res.status}`);
  const missing = await timed('/agent16-missing-asset.js');
  check('أصل مجهول 404', missing.res.status === 404);
  for (const p of ['/%2e%2e/server.js', '/..%2fserver.js', '/%2e%2e%2fpackage.json']) {
    const r = await rawPath(p);
    check(`منع تسلل المسار ${p}`, r.status === 404 && !r.body.includes('createServer'),
      `status=${r.status}`);
  }

  // تدفق API اصطناعي كامل: إعداد، دخول، عامل، استيراد، حالة، حضور، خروج
  let r = await api('/api/me');
  check('قاعدة فارغة تطلب إعداد أول مدير', r.data.setupRequired === true && !r.data.user);
  r = await api('/api/setup', { method: 'POST',
    body: { fullName: 'مدير اصطناعي', username: 'agent16admin', password: 'agent16-pass-1' } });
  check('إنشاء مدير اصطناعي + كوكي جلسة HttpOnly SameSite=Lax',
    r.status === 201 && r.data.user?.role === 'admin'
      && r.setCookie.includes('HttpOnly') && r.setCookie.includes('SameSite=Lax'),
    `status=${r.status}`);
  const admin = r.cookie;
  r = await api('/api/login', { method: 'POST', body: { username: 'agent16admin', password: 'wrong-pass' } });
  check('رفض كلمة مرور خاطئة 401', r.status === 401);
  r = await api('/api/users', { method: 'POST', cookie: admin,
    body: { fullName: 'عامل اصطناعي', username: 'agent16worker', password: 'agent16-pass-2', role: 'confirmation' } });
  check('إضافة عامل تأكيد اصطناعي', r.status === 201, `status=${r.status}`);
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب,عدد الاتصالات,ملاحظات',
    '01/01 - 10H : 00M,منتج اصطناعي,زبون اصطناعي 1,0900000011,طرابلس,طرابلس,1,أسود,100,15,115,لم يتم الرد,,',
    '01/01 - 11H : 00M,منتج اصطناعي,زبون اصطناعي 2,0900000012,طرابلس,طرابلس,1,أبيض,100,15,115,مؤكدة,,'].join('\n');
  r = await api('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد CSV اصطناعي (صفان)', r.data.inserted === 2, `inserted=${r.data.inserted}`);
  r = await api('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('إعادة الاستيراد لا تضاعف', r.data.inserted === 0, `inserted=${r.data.inserted}`);
  const boot = await api('/api/bootstrap', { cookie: admin });
  check('bootstrap: طلبيتان وإحصائيات متسقة',
    boot.status === 200 && boot.data.orders?.length === 2 && boot.data.stats?.total === 2,
    `${boot.ms}ms total=${boot.data.stats?.total}`);
  const target = boot.data.orders.find((o) => o.status === 'لم يتم الرد');
  r = await api('/api/login', { method: 'POST', body: { username: 'agent16worker', password: 'agent16-pass-2' } });
  const worker = r.cookie;
  check('دخول العامل الاصطناعي', r.status === 200 && !!worker);
  r = await api(`/api/orders/${target.id}`, { method: 'PATCH', cookie: worker, body: { status: 'مؤكدة', calls: '' } });
  check('العامل يغيّر حالة طلبية', r.status === 200 && r.data.order?.status === 'مؤكدة');
  r = await api('/api/users', { cookie: worker });
  check('العامل ممنوع من قائمة الأعضاء 403', r.status === 403);
  r = await api('/api/presence', { method: 'POST', cookie: worker, body: {} });
  check('نبضة حضور العامل', r.status === 200 && r.data.ok === true);
  r = await api('/api/bootstrap');
  check('bootstrap بلا جلسة مرفوض', [401, 403].includes(r.status), `status=${r.status}`);

  // تزامن خفيف: نفس الأرقام تحت طلبات متوازية
  const parallel = await Promise.all(Array.from({ length: 20 },
    () => api('/api/bootstrap', { cookie: admin })));
  check('20 bootstrap متوازية: كلها 200 وبنفس العدد',
    parallel.every((x) => x.status === 200 && x.data.orders?.length === 2),
    `max ${Math.max(...parallel.map((x) => x.ms))}ms`);

  r = await api('/api/logout', { method: 'POST', cookie: admin, body: {} });
  const afterLogout = await api('/api/me', { cookie: admin });
  check('خروج المدير يلغي جلسته', r.status === 200 && !afterLogout.data.user,
    `logout=${r.status} me.user=${JSON.stringify(afterLogout.data.user || null)}`);

  // تغيير حالة طلبية له sheet_row يدفع تحديثًا للشيت في الخلفية
  // (سلوك مقصود في server.js)؛ هنا يجب أن يصل للمحاكاة المحلية
  // وحدها، وألا يصل أي طلب لشركة توصيل/Meta/Turso إطلاقًا.
  for (let i = 0; i < 20 && integrationHits === 0; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  check('التكامل الوحيد: دفع شيت واحد للمحاكاة المحلية، لا خارجي',
    integrationHits === 1 && integrationPaths[0] === 'POST /exec',
    `hits=${integrationHits} ${integrationPaths.join(' ; ')}`);
} finally {
  server.kill('SIGTERM');
  await Promise.race([new Promise((r) => server.once('exit', r)),
    new Promise((r) => setTimeout(r, 3000))]);
  if (!server.killed) server.kill('SIGKILL');
  mock.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n❌ فشل ${failures} فحص` : '\n✅ كل فحوص HTTP/UI المحلية المعزولة ناجحة');
process.exit(failures ? 1 : 0);
