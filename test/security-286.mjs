// KORVEX v286 — إعادة استغلال بعد الإصلاح في بيئة معزولة اصطناعية.
// لا إنتاج ولا أسرار حقيقية ولا شبكة خارجية: خوادم mock على localhost.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

process.env.ALLOW_PRIVATE_INTEGRATION_URLS = '1';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0; let total = 0;
const check = (n, c, x = '') => { total++; console.log(`${c ? '✅' : '❌'} ${n}${x ? ' — ' + x : ''}`); if (!c) failures++; };

// ---------- وحدات: SSRF / redirect / تشفير / جلسة ----------
const { isPrivateIp, safeFetch, safeTrackingUrl, readLimitedResponse } = await import('../src/url-safety.js');
for (const ip of ['127.0.0.1','10.0.0.5','172.16.0.1','192.168.1.1','169.254.169.254','100.64.0.1','198.18.0.1','192.0.0.1','0.0.0.0','224.0.0.1','::1','fe80::1','fd00::1','::ffff:127.0.0.1','::ffff:7f00:1','2001:db8::1','64:ff9b::a9fe:a9fe']) {
  check(`SSRF يحجب ${ip}`, isPrivateIp(ip) === true);
}
for (const ip of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111']) check(`SSRF يسمح بالعام ${ip}`, isPrivateIp(ip) === false);
check('tracking javascript محجوب وhttps يمر',
  safeTrackingUrl('javascript:alert(1)') === '' && safeTrackingUrl('data:text/html,x') === ''
  && safeTrackingUrl('https://track.example/abc') === 'https://track.example/abc'
  && safeTrackingUrl('https://user:pass@track.example/') === '');

const seen = [];
const mockB = createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
    seen.push({ method: req.method, url: req.url, body, auth: req.headers.authorization || '', cookie: req.headers.cookie || '' });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
  });
});
await new Promise((r) => mockB.listen(0, '127.0.0.1', r));
const portB = mockB.address().port;
const mockA = createServer((req, res) => {
  req.resume(); req.on('end', () => {
    const code = Number(new URL(req.url, 'http://x').searchParams.get('code') || 302);
    res.writeHead(code, { Location: `http://localhost:${portB}/target?token=SECRETQ&keep=1` });
    res.end();
  });
});
await new Promise((r) => mockA.listen(0, '127.0.0.1', r));
const portA = mockA.address().port;
const secretBody = JSON.stringify({ password: 'synthetic-secret-body', token: 'synthetic-token' });
for (const code of [301, 302, 303]) {
  seen.length = 0;
  const r = await safeFetch(`http://127.0.0.1:${portA}/redir?code=${code}`,
    { method: 'POST', body: secretBody, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer synthetic', Cookie: 'session=synthetic' } });
  check(`redirect ${code} عبر نطاق: GET بلا جسم/رؤوس/سر query`,
    r.status === 200 && seen.length === 1 && seen[0].method === 'GET' && seen[0].body === ''
    && !seen[0].auth && !seen[0].cookie && !seen[0].url.includes('SECRETQ') && seen[0].url.includes('keep=1'),
    JSON.stringify(seen[0] || {}));
}
for (const code of [307, 308]) {
  seen.length = 0;
  let refused = false;
  try {
    await safeFetch(`http://127.0.0.1:${portA}/redir?code=${code}`,
      { method: 'POST', body: secretBody, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer synthetic' } });
  } catch { refused = true; }
  check(`redirect ${code} عبر نطاق بجسم حساس مرفوض ولا يصل الهدف`, refused && seen.length === 0);
}
const big = new Response(new ReadableStream({
  pull(controller) { controller.enqueue(new Uint8Array(600 * 1024)); },
}), { status: 200 });
let limited = false;
try { await readLimitedResponse(big, 1024 * 1024, 'اختبار'); } catch { limited = true; }
check('حد حجم الرد streaming يقطع قبل استهلاك الكل', limited);
mockA.close(); mockB.close();

const { encryptSecret, decryptSecret, createSession, userFromSession } = await import('../src/auth.js');
const SECRET = 'security-286-synthetic-secret-0123456789abcdef';
const enc = encryptSecret(SECRET, 'synthetic-value');
check('enc2 roundtrip ونص صريح مرفوض وسر خاطئ فارغ',
  enc.startsWith('enc2:') && decryptSecret(SECRET, enc) === 'synthetic-value'
  && decryptSecret(SECRET, 'synthetic-value') === '' && decryptSecret('wrong-secret-0123456789abcdef0123', enc) === '');
const tmpUnit = mkdtempSync(join(tmpdir(), 'korvex-sec286-unit-'));
const unitDb = new DatabaseSync(join(tmpUnit, 'u.db'));
unitDb.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, role TEXT, active INTEGER, session_epoch INTEGER, workspace_id INTEGER, created_at TEXT);
  CREATE TABLE sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER, expires_at TEXT, created_at TEXT, user_identity TEXT, session_epoch INTEGER);
  CREATE TABLE revoked_sessions(token_hash TEXT PRIMARY KEY, expires_at TEXT, created_at TEXT);
  INSERT INTO users VALUES(1,'unit-admin','admin',1,0,1,'2026-12-26T00:00:00.000Z');`);
const s1 = createSession(unitDb, { id: 1, username: 'unit-admin', role: 'admin' }, SECRET);
const s2 = createSession(unitDb, { id: 1, username: 'unit-admin', role: 'admin' }, SECRET);
check('jti يجعل كل جلسة فريدة', s1.token !== s2.token && !!userFromSession(unitDb, s1.token, SECRET));
unitDb.exec('DELETE FROM sessions');
check('v406: غياب صف الجلسة بعد استعادة/نسخة أخرى لا يطرد الدخول الصحيح', userFromSession(unitDb, s1.token, SECRET)?.username === 'unit-admin');
unitDb.exec("UPDATE users SET session_epoch=1 WHERE id=1");
check('v406: رفع session_epoch يبطل التوكن الموقّع', userFromSession(unitDb, s1.token, SECRET) === null);
unitDb.exec("UPDATE users SET session_epoch=0, active=0 WHERE id=1");
check('v406: تعطيل الحساب يبطل التوكن الموقّع', userFromSession(unitDb, s1.token, SECRET) === null);
unitDb.exec("UPDATE users SET active=1 WHERE id=1");
unitDb.close();

// سر ضعيف: v287 لا يسقط الإنتاج (انهيار v286)، يحذّر ويقلع
const weak = spawn('node', ['server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME,
  PORT: '3299', DB_PATH: join(tmpUnit, 'weak.db'), APP_SECRET: 'abc123' }, stdio: ['ignore', 'pipe', 'pipe'] });
let weakLog = ''; weak.stdout.on('data', (d) => { weakLog += d; }); weak.stderr.on('data', (d) => { weakLog += d; });
const weakExit = await new Promise((r) => { weak.once('exit', r); setTimeout(() => { weak.kill('SIGKILL'); r('timeout'); }, 8000); });
check('APP_SECRET قصير يحذّر ولا يسقط الإقلاع', weakExit === 'timeout' && weakLog.includes('تحذير أمني: APP_SECRET'), `exit=${weakExit}`);

// ---------- HTTP معزول ----------
const PORT = 3236, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-sec286-'));
const BLANK = ['ACCURATESS_PASSWORD','ACCURATESS_USERNAME','ADMIN_USERNAME','ADMIN_PASSWORD','APPS_SCRIPT_URL',
  'APPS_SCRIPT_PUSH_URL','APPS_SCRIPT_TOKEN','GOOGLE_SERVICE_ACCOUNT_JSON','GOOGLE_SERVICE_ACCOUNT_PATH',
  'META_ACCESS_TOKEN','MetaToken','SPREADSHEET_ID','TELEGRAM_BOT_TOKEN','TELEGRAM_CHAT_ID',
  'TURSO_AUTH_TOKEN','TURSO_DATABASE_URL','VERCEL','WILDCARD_DOMAIN_ACTIVE'];
const env = { ...process.env, PORT: String(PORT), DB_PATH: join(tmp, 'main.db'),
  APP_SECRET: SECRET, ALLOW_PRIVATE_INTEGRATION_URLS: '1', META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000' };
for (const k of BLANK) env[k] = '';
const server = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = ''; server.stdout.on('data', (d) => { serverLog += d; }); server.stderr.on('data', (d) => { serverLog += d; });
async function call(path, { method = 'GET', body, cookie, headers = {}, redirect } = {}) {
  const r = await fetch(BASE + path, { method, redirect,
    headers: { 'Content-Type': 'application/json', ...headers, ...(cookie ? { Cookie: cookie } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* html */ }
  return { status: r.status, data, text, headers: r.headers,
    cookie: (r.headers.get('set-cookie') || '').split(';')[0], setCookie: r.headers.get('set-cookie') || '' };
}
try {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  let r = await fetch(BASE + '/api/health');
  check('health v294 + CSP صارم + ترويسات',
    r.status === 200 && (await r.json()).version >= 374
    && (r.headers.get('content-security-policy') || '').includes("script-src 'self'")
    && r.headers.get('x-content-type-options') === 'nosniff'
    && !!r.headers.get('permissions-policy'));
  for (const page of ['index.html', 'signup.html', 'pricing.html', 'landing.html']) {
    const html = readFileSync(join(ROOT, 'public', page), 'utf8');
    check(`${page}: لا script مضمّن ولا معالج inline`,
      !/<script(?![^>]*\bsrc=)/i.test(html) && !/\son(click|load|error|submit)=/i.test(html));
  }
  r = await call('/api/signup', { method: 'POST', body: { username: 'sec-admin', password: 'Admin-pass-286', fullName: 'مدير أمن' } });
  const admin = r.cookie;
  check('setup: كوكي HttpOnly فقط بلا sessionToken في JSON',
    r.status === 201 && !!admin && !('sessionToken' in r.data) && /HttpOnly/i.test(r.setCookie) && /SameSite=Lax/i.test(r.setCookie),
    `status=${r.status}`);
  r = await call('/api/users', { method: 'POST', cookie: admin,
    body: { fullName: 'عامل أمن', username: 'sec-worker', password: 'Worker-pass-286', role: 'confirmation' } });
  check('إنشاء عامل', r.status === 201, `status=${r.status}`);
  r = await call('/api/login', { method: 'POST', body: { username: 'sec-worker', password: 'Worker-pass-286', roleIntent: 'worker' } });
  const worker = r.cookie;
  check('دخول عامل: بلا sessionToken', r.status === 200 && !!worker && !('sessionToken' in r.data));
  r = await call('/api/login', { method: 'POST', body: { username: 'sec-worker', password: ['Worker-pass-286'] } });
  check('كلمة مرور مصفوفة مرفوضة (لا String coercion)', r.status === 401, `status=${r.status}`);
  r = await call('/api/signup', { method: 'POST', body: { fullName: 'مالك ثان', phone: '0700000286', username: 'sec-owner', password: 'Password123' } });
  check('كلمة مرور شائعة Password123 مرفوضة في signup', r.status === 400, `status=${r.status}`);
  r = await call('/api/signup', { method: 'POST', body: { fullName: 'مالك ثان', phone: '0700000286', username: 'sec-owner', password: 'Owner-pass-286' } });
  const owner = r.cookie;
  check('signup مستأجر بلا sessionToken', r.status === 201 && !!owner && !('sessionToken' in r.data), `status=${r.status}`);

  // CSRF / content-type / Sec-Fetch-Site
  r = await call('/api/login', { method: 'POST', headers: { Origin: 'https://evil.example' },
    body: { username: 'sec-admin', password: 'Admin-pass-286' } });
  check('login CSRF بـOrigin أجنبي مرفوض', r.status === 403, `status=${r.status}`);
  const plain = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ username: 'sec-admin', password: 'Admin-pass-286' }) });
  check('login بـtext/plain مرفوض', plain.status === 403 || plain.status === 415, `status=${plain.status}`);
  r = await call('/api/account', { method: 'PATCH', cookie: admin, headers: { 'Sec-Fetch-Site': 'cross-site' }, body: { fullName: 'اختراق' } });
  check('Sec-Fetch-Site cross-site مرفوض', r.status === 403, `status=${r.status}`);
  r = await call('/api/account', { method: 'PATCH', cookie: admin, headers: { Origin: 'https://evil.example' }, body: { fullName: 'اختراق' } });
  check('Origin أجنبي مع كوكي مرفوض', r.status === 403, `status=${r.status}`);

  // روابط بلا حق: تحويل/403/404 وروابط آمنة
  r = await call('/overview', { redirect: 'manual' });
  check('بلا جلسة /overview يحوّل للدخول', r.status === 302 && r.headers.get('location') === '/login', `status=${r.status}`);
  r = await call('/sec-admin/members', { cookie: worker });
  check('عامل على رابط مدير 403 بصفحة خطأ ورابط آمن', r.status === 403 && r.text.includes('ليس لديك حق الوصول') && r.text.includes('/orders'), `status=${r.status}`);
  r = await call('/sec-owner/overview', { cookie: admin });
  check('رابط بزنس آخر 403', r.status === 403 && r.text.includes('لبزنس آخر'), `status=${r.status}`);
  r = await call('/no-such-tenant-286/overview', { cookie: admin });
  check('رابط وهمي 404', r.status === 404 && r.text.includes('الرابط غير موجود'), `status=${r.status}`);
  r = await call('/index.html');
  check('هيكل مباشر /index.html محجوب 404', r.status === 404, `status=${r.status}`);
  r = await call('/orders', { cookie: worker });
  check('عامل على رابطته يصل 200', r.status === 200 && r.text.includes('id="app"'), `status=${r.status}`);
  r = await call('/api/app-page?view=members', { cookie: worker });
  check('app-page عامل على members ‏403', r.status === 403, `status=${r.status}`);
  r = await call('/api/app-page?view=overview', { redirect: 'manual' });
  check('app-page بلا جلسة يحوّل للدخول', r.status === 302, `status=${r.status}`);
  r = await call('/api/tenant-page?tenant=sec-owner&view=members', { cookie: owner });
  check('tenant-page مالك على members ‏200', r.status === 200, `status=${r.status}`);

  // worker dueOnly: لا تفاصيل قنوات
  r = await call('/api/channels/sync-all', { method: 'POST', cookie: worker, body: { dueOnly: true } });
  check('عامل dueOnly بلا نتائج قنوات', r.status === 200 && !('results' in r.data) && !('channels' in r.data), JSON.stringify(r.data));
  r = await call('/api/channels/sync-all', { method: 'POST', cookie: worker, body: {} });
  check('عامل مزامنة يدوية 403', r.status === 403, `status=${r.status}`);

  // حذف غير موجود
  r = await call('/api/orders/999999', { method: 'DELETE', cookie: admin });
  check('حذف طلبية غير موجودة 404', r.status === 404, `status=${r.status}`);

  // webhook: سر قصير مرفوض، غلط/مجهول 401 موحّد، صحيح يعمل، تكرار آمن
  r = await call('/api/settings', { method: 'PUT', cookie: admin, body: { webhookSecret: 'short' } });
  check('سر webhook قصير مرفوض', r.status === 400, `status=${r.status}`);
  const whSecret = 'webhook-secret-286-0123456789abcdef';
  r = await call('/api/settings', { method: 'PUT', cookie: admin, body: { webhookSecret: whSecret, appsScriptUrl: 'https://evil.example/exec' } });
  check('Apps Script على مضيف غير Google مرفوض', r.status === 400, `status=${r.status}`);
  r = await call('/api/settings', { method: 'PUT', cookie: admin, body: { webhookSecret: whSecret } });
  check('حفظ سر webhook', r.status === 200 && !JSON.stringify(r.data).includes(whSecret), `status=${r.status}`);
  const wh = (headers, body) => call('/api/webhooks/accuratess', { method: 'POST', headers, body });
  r = await wh({ 'x-webhook-secret': 'wrong-secret-0123456789abcdef012345' }, { shipmentCode: 'N704286', shipmentStatusCode: 'DTR', notes: 'ملاحظة' });
  const wrongStatus = r.status;
  r = await wh({ 'x-webhook-secret': whSecret, 'x-workspace-username': 'no-such-owner-286' }, { shipmentCode: 'N704286', shipmentStatusCode: 'DTR' });
  check('webhook سر غلط وworkspace مجهول كلاهما 401 موحّد', wrongStatus === 401 && r.status === 401);
  r = await wh({ 'x-webhook-secret': whSecret }, { shipmentCode: 'N704286', shipmentStatusCode: 'DTR', notes: 'تم التسليم' });
  check('webhook صحيح 200', r.status === 200, `status=${r.status} ${JSON.stringify(r.data)}`);
  r = await wh({ 'x-webhook-secret': whSecret }, { shipmentCode: 'N704286', shipmentStatusCode: 'DTR', notes: 'تم التسليم' });
  check('webhook مكرر idempotent ‏200', r.status === 200, `status=${r.status}`);

  // Push: سرقة اشتراك
  const endpoint = 'https://push.example.test/sub286';
  r = await call('/api/push/subscribe', { method: 'POST', cookie: worker, body: { endpoint, keys: { p256dh: 'k1', auth: 'a1' } } });
  check('Push اشتراك عامل', r.status === 201, `status=${r.status}`);
  r = await call('/api/push/subscribe', { method: 'POST', cookie: admin, body: { endpoint, keys: { p256dh: 'k2', auth: 'a2' } } });
  check('Push سرقة endpoint عامل من مدير مرفوضة 409', r.status === 409, `status=${r.status}`);
  r = await call('/api/push/subscribe', { method: 'POST', cookie: admin, body: { endpoint: 'https://evil.example/push', keys: { p256dh: 'k', auth: 'a' } } });
  check('Push endpoint غير مسموح مرفوض', r.status === 400, `status=${r.status}`);

  // جسم بطيء لا يحجز API + malformed
  const slow = fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"username":"sec-admin"')); } }),
    duplex: 'half' }).catch(() => null);
  await new Promise((res) => setTimeout(res, 300));
  const t0 = Date.now();
  r = await call('/api/me', { cookie: admin });
  check('جسم بطيء لا يحجز طلبًا شرعيًا', r.status === 200 && !!r.data.user && Date.now() - t0 < 5000, `${Date.now() - t0}ms`);
  const malformed = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
  check('JSON تالف 400', malformed.status === 400, `status=${malformed.status}`);
  void slow;

  // logout يبطل الكوكي
  r = await call('/api/logout', { method: 'POST', cookie: worker, body: {} });
  check('logout 200 وحذف كوكي مطابق', r.status === 200 && /Max-Age=0/.test(r.setCookie) && /SameSite=Lax/i.test(r.setCookie));
  r = await call('/api/me', { cookie: worker });
  check('توكن بعد logout ميت', r.status === 200 && !r.data.user);
} finally {
  server.kill('SIGTERM');
}
if (failures) console.log(serverLog.slice(-2000));
console.log(`\n${failures ? '❌' : '✅'} security-286: ${total - failures}/${total} ناجح`);
process.exitCode = failures ? 1 : 0;
