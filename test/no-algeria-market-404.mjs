// v404 ميلود: حذف السوق الجزائري كاملًا من المنصة والرجوع لليبيا
// فقط كما قبل الدمج — بلا اختيار سوق في التسجيل، بلا مفتاح تبديل،
// بلا شركات جزائرية ولا E-com Delivery، وبيانات ليبيا كما هي.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const signupHtml = readFileSync(join(ROOT, 'frontend-src/signup.html'), 'utf8');
const signupJs = readFileSync(join(ROOT, 'frontend-src/signup.js'), 'utf8');
ok(server.includes('version: 407'), 'health v404');
ok(!signupHtml.includes('markets') && !signupHtml.includes('السوق الجزائري')
  && !signupJs.includes('markets'), 'التسجيل بلا اختيار سوق');
ok(!appJs.includes('data-market') && !appJs.includes('/api/market')
  && !appJs.includes('DELIVERY_COMPANIES_DZ') && !appJs.includes('ecomConfigured')
  && !appJs.includes('dz-'), 'الواجهة بلا مفتاح سوق ولا شركات جزائرية');
ok(!server.includes("'/api/market'") && !server.includes('ecomApiKey')
  && !server.includes('shipOrderEcom') && !server.includes('syncEcomShipments')
  && !existsSync(join(ROOT, 'src/ecom.js')), 'الخادم بلا مسار سوق ولا E-com Delivery');
ok(!readdirSync(join(ROOT, 'public/companies')).some((f) => f.startsWith('dz-')),
  'شعارات الشركات الجزائرية محذوفة');
ok(appJs.includes('DELIVERY_COMPANIES_LY') && appJs.includes('الفرسان'),
  'شركات ليبيا والفرسان كما هي');

const PORT = 3244; const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-no-dz-404-'));
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-no-algeria-404-0123456789',
}, stdio: ['ignore', 'pipe', 'pipe'] });
function client() {
  let jar = '';
  return async (path, opts = {}) => {
    const r = await fetch(BASE + path, { ...opts, redirect: 'manual', headers: {
      'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';'); const [k] = pair.split('=');
      jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
    }
    return { status: r.status, headers: r.headers,
      data: await r.json().catch(() => ({})) };
  };
}
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* إقلاع */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const health = await (await fetch(BASE + '/api/health')).json();
  ok(health.version === 407, 'health يرد 407');
  const me0 = await (await fetch(BASE + '/api/me')).json();
  ok(me0.setupRequired === true && !me0.user, 'قاعدة جديدة فارغة تطلب الإعداد الأول');
  const admin = client();
  const s = await admin('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'صاحب ليبيا', phone: '0912345678', username: 'libyaonly404',
    password: 'libya-pass-404' }) });
  ok(s.status === 201 && !('market' in (s.data.user || {}))
    && !('markets' in (s.data.user || {})), 'تسجيل جديد بلا اختيار سوق يدخل مباشرة');
  const me = await admin('/api/me');
  ok(me.data.setupRequired === false && me.data.user?.username === 'libyaonly404',
    '/api/me بعد التسجيل: لا إعداد أول');
  ok((await admin('/api/market', { method: 'POST',
    body: JSON.stringify({ market: 'DZ' }) })).status === 404,
    'مسار تبديل السوق محذوف 404');
  const cz = await admin('/api/delivery/canonical-zones?market=DZ');
  ok(cz.status === 200 && cz.data.market === 'LY' && cz.data.zones === 133
    && cz.data.subzones === 481, 'المناطق الموحدة ليبيا فقط 133/481 حتى لو طُلب DZ');
  const boot = await admin('/api/bootstrap');
  ok(boot.status === 200 && !('ecomConfigured' in (boot.data.settings || {}))
    && Array.isArray(boot.data.settings?.linkedDeliveryCompanies),
    'bootstrap بلا E-com وشركات الربط ليبية');
  // دخول الأدمن من بطاقة صاحب البزنس، ورفضه من بطاقة العامل
  const ownerLogin = client();
  ok((await ownerLogin('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'libyaonly404', password: 'libya-pass-404', roleIntent: 'owner' }) })).status === 200,
    'دخول الأدمن من بطاقة صاحب البزنس');
  const wrongCard = client();
  ok((await wrongCard('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'libyaonly404', password: 'libya-pass-404', roleIntent: 'worker' }) })).status === 403,
    'الأدمن يُرفض من بطاقة العامل');
  // عامل تأكيد يدخل من بطاقته ويرفض من بطاقة صاحب البزنس
  const w = await admin('/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل ليبيا', username: 'worker404', password: 'worker-pass-404',
    role: 'confirmation' }) });
  ok(w.status === 200 || w.status === 201, 'إنشاء عامل تأكيد');
  const workerLogin = client();
  const wl = await workerLogin('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker404', password: 'worker-pass-404', roleIntent: 'worker' }) });
  ok(wl.status === 200 && wl.data.user?.role === 'confirmation',
    'دخول العامل من بطاقة العامل');
  const workerWrong = client();
  ok((await workerWrong('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker404', password: 'worker-pass-404', roleIntent: 'owner' }) })).status === 403,
    'العامل يُرفض من بطاقة صاحب البزنس');
  // الرابط الشخصي يعمل (تحويل للدخول بلا جلسة، لا 404)
  const personal = await fetch(BASE + '/libyaonly404/orders', { redirect: 'manual' });
  ok(personal.status === 302, 'رابط /libyaonly404/orders يحوّل للدخول لا 404');
  const loginHtml = await (await fetch(BASE + '/login')).text();
  ok(loginHtml.includes('الدخول كعامل') && loginHtml.includes('الدخول كصاحب بزنس'),
    'بطاقتا الدخول كعامل وكصاحب بزنس موجودتان');
  console.log(`no-algeria-market-404: ${n}/${n}`);
} finally { proc.kill('SIGKILL'); }
