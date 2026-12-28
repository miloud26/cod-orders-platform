// v407 ميلود: وهو مسجل الدخول أي رابط دخول/تسجيل جديد بكل صيغه
// يوجّهه للوحته مباشرة برابط نظيف واحد، والبادئة المكررة لا تبقى
// أبدًا، وبعد الخروج وحده تفتح روابط الدخول/التسجيل عاديًا بلا
// جلسة شبحية (كوكي/توكن/localStorage/sessionStorage).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const signupJs = readFileSync(join(ROOT, 'frontend-src/signup.js'), 'utf8');
const vercel = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
ok(appJs.includes('clearSessionStorageData') && appJs.includes('sessionStorage.clear()')
  && appJs.includes("location.replace('/login')") && appJs.includes('isAuthPath'),
  'الواجهة: خروج يمسح التخزين ويرجع لصفحة دخول نظيفة');
ok(signupJs.includes("fetch('/api/me'") && signupJs.includes('location.replace'),
  'صفحة التسجيل توجّه المسجل للوحته');
ok(vercel.includes('/api/app-page?view=signup') && vercel.includes('&dup=:dup'),
  'rewrites: تسجيل عبر الخادم وبادئة مكررة تُصحَّح');

const PORT = 3247; const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-auth-407-'));
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-auth-redirects-407-0123456789',
}, stdio: ['ignore', 'pipe', 'pipe'] });
function client() {
  let jar = '';
  const call = async (path, opts = {}) => {
    const r = await fetch(BASE + path, { ...opts, redirect: 'manual', headers: {
      'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}), ...(opts.headers || {}) } });
    const setCookies = r.headers.getSetCookie?.() || [];
    for (const c of setCookies) {
      const [pair] = c.split(';'); const [k, v] = pair.split('=');
      jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '='))
        .concat(v ? [pair] : []).join('; ');
    }
    const text = await r.text();
    let data = {}; try { data = JSON.parse(text); } catch { /* html */ }
    return { status: r.status, headers: r.headers, location: r.headers.get('location'),
      setCookies, text, data };
  };
  call.jar = () => jar;
  return call;
}
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* إقلاع */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const health = await (await fetch(BASE + '/api/health')).json();
  ok(health.version === 407, 'health يرد 407');

  const admin = client();
  const s = await admin('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'صاحب الروابط', phone: '0912345678', username: 'owner407',
    password: 'owner-pass-407' }) });
  ok(s.status === 201, 'تسجيل صاحب بزنس جديد');
  const w = await admin('/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل الروابط', username: 'worker407', password: 'worker-pass-407',
    role: 'confirmation' }) });
  ok(w.status === 200 || w.status === 201, 'إنشاء عامل تأكيد');
  const worker = client();
  ok((await worker('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker407', password: 'worker-pass-407', roleIntent: 'worker' }) })).status === 200,
    'دخول العامل من بطاقته');

  // مسجل الدخول: كل صيغ الدخول/التسجيل -> اللوحة برابط نظيف واحد
  for (const p of ['/login', '/login/', '/signup', '/signup/', '/owner407/login',
    '/owner407/signup', '/owner407/owner407/login', '/owner407/owner407/signup',
    '/api/app-page?view=login', '/api/app-page?view=signup',
    '/api/tenant-page?tenant=owner407&view=login',
    '/api/tenant-page?tenant=owner407&view=signup',
    '/api/tenant-page?tenant=owner407&view=login&dup=owner407']) {
    const r = await admin(p);
    ok(r.status === 302 && r.location === '/owner407/overview',
      `مدير مسجل ${p} -> /owner407/overview (${r.status} ${r.location})`);
  }
  for (const p of ['/login', '/signup', '/owner407/login', '/owner407/owner407/login']) {
    const r = await worker(p);
    ok(r.status === 302 && r.location === '/owner407/orders',
      `عامل مسجل ${p} -> /owner407/orders (${r.status} ${r.location})`);
  }
  // بادئة مكررة لأي تبويب -> رابط واحد نظيف
  for (const [p, want] of [['/owner407/owner407/orders', '/owner407/orders'],
    ['/owner407/owner407/members', '/owner407/members'],
    ['/owner407/owner407', '/owner407'],
    ['/api/tenant-page?tenant=owner407&view=orders&dup=owner407', '/owner407/orders']]) {
    const r = await admin(p);
    ok(r.status === 302 && r.location === want, `بادئة مكررة ${p} -> ${want}`);
  }
  const dash = await admin('/owner407/overview');
  ok(dash.status === 200 && dash.text.includes('/app.js?v=407'), 'لوحة المدير تفتح برابطها النظيف');

  // غير مسجل: الفورم عاديًا، والمكرر يُنظَّف أولًا
  const guest = client();
  const gl = await guest('/login');
  ok(gl.status === 200 && gl.text.includes('الدخول كعامل'), 'غير مسجل /login فورم ببطاقتين');
  const gs = await guest('/signup');
  ok(gs.status === 200 && gs.text.includes('signup-form'), 'غير مسجل /signup فورم تسجيل');
  ok((await guest('/owner407/login')).status === 200, 'غير مسجل /owner407/login فورم');
  ok((await guest('/owner407/signup')).status === 200, 'غير مسجل /owner407/signup فورم');
  const gd = await guest('/owner407/owner407/login');
  ok(gd.status === 302 && gd.location === '/owner407/login', 'غير مسجل بادئة مكررة تُنظَّف');
  const go = await guest('/owner407/owner407/orders');
  ok(go.status === 302 && go.location === '/owner407/orders', 'غير مسجل تبويب مكرر يُنظَّف');
  ok((await guest('/owner407/orders')).location === '/login', 'غير مسجل تبويب يحوّل للدخول');

  // الخروج: كوكي ممسوح، توكن قديم ميت، روابط الدخول تفتح عاديًا
  const oldCookie = admin.jar();
  ok(oldCookie.includes('session='), 'جلسة المدير موجودة قبل الخروج');
  const out = await admin('/api/logout', { method: 'POST' });
  ok(out.status === 200 && out.setCookies.some((c) => c.startsWith('session=;') && c.includes('Max-Age=0')),
    'الخروج يمسح كوكي الجلسة Max-Age=0');
  ok(!(await admin('/api/me')).data.user, 'بعد الخروج /api/me بلا مستخدم');
  const afterLogin = await admin('/login');
  ok(afterLogin.status === 200 && afterLogin.text.includes('الدخول كعامل'),
    'بعد الخروج /login فورم لا توجيه للوحة');
  ok((await admin('/signup')).status === 200, 'بعد الخروج /signup فورم');
  const ghost = client();
  const ghostMe = await ghost('/api/me', { headers: { Cookie: oldCookie } });
  ok(!ghostMe.data.user, 'التوكن القديم بعد الخروج ميت لا جلسة شبحية');
  const ghostLogin = await ghost('/login', { headers: { Cookie: oldCookie } });
  ok(ghostLogin.status === 200, 'التوكن القديم لا يوجّه للوحة من /login');
  console.log(`auth-redirects-407: ${n}/${n}`);
} finally { proc.kill('SIGKILL'); }
