// v436: قاعدة المستأجر تبقى مفتوحة عبر الحفظ (لا إعادة تركيب لكل
// طلبية)، وحد الاحترافية يدعم 12 عاملًا و400 طلبية/يوم لشهر.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const tmp = mkdtempSync(join(tmpdir(), 'korvex-436-'));
const PORT = 3671, BASE = `http://localhost:${PORT}`;
let proc, jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 's.db'), APP_SECRET: 'test-secret-436-0123456789abcdef',
  TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '', TELEGRAM_BOT_TOKEN: '', TRUST_PROXY: '1',
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const waitUp = async () => { for (let i = 0; i < 160; i++) {
  try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
  await new Promise((r) => setTimeout(r, 250)); } throw new Error('no boot'); };
const call = async (path, opts = {}, useJar = true, ip = '') => {
  const t = Date.now();
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(useJar && jar ? { Cookie: jar } : {}), ...(ip ? { 'X-Forwarded-For': ip } : {}) } });
  if (useJar) for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  return { status: r.status, data, ms: Date.now() - t };
};
try {
  start(); await waitUp();
  let r = await call('/api/health'); ok(r.data.version >= 436, 'النسخة 436');
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'مدير وهمي', phone: '0910000001', username: 'owner436',
    password: 'Owner-pass-436' }) });
  ok(r.status === 201, 'تسجيل مدير وهمي');
  r = await call('/api/subscription/pay', { method: 'POST',
    body: JSON.stringify({ plan: 'pro', durationMonths: 12 }) });
  ok(r.status === 200 && r.data.trialNoCard === true, 'اشتراك تجريبي بلا بطاقة');
  const pro = (r.data.plans || []).find((p) => p.id === 'pro');
  ok(pro?.limits?.workers >= 12 && pro?.limits?.ordersPerMonth >= 12000,
    'حد الاحترافية يدعم 12 عاملًا و12,000 طلبية/شهر');
  let workersOk = 0;
  for (let j = 1; j <= 12; j++) {
    r = await call('/api/users', { method: 'POST', body: JSON.stringify({
      fullName: `عامل وهمي ${j}`, username: `w436x${j}`,
      password: `Worker-pass-${j}`, role: 'confirmation' }) });
    if (r.status === 201) workersOk++;
  }
  ok(workersOk === 12, '12 عاملًا أُنشئوا فعلًا');
  await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج قياس', code: 'p436', price: 100, visible: true }) });
  const t0 = Date.now(); let ordersOk = 0;
  for (let k = 0; k < 60; k++) {
    r = await call('/api/storefront/owner436/order', { method: 'POST',
      body: JSON.stringify({ productCode: 'p436', customerName: `زبون ${k}`,
        phone: '09' + String(30000000 + k), zoneId: 1, subzoneId: 20,
        quantity: 1 }) }, false, `172.9.1.${k + 1}`);
    if (r.status === 201) ordersOk++;
  }
  const perOrder = Math.round((Date.now() - t0) / 60);
  console.log('ms/order:', perOrder);
  ok(ordersOk === 60, '60 طلبية متجر دخلت');
  ok(perOrder < 400, `طلبية المتجر تحت 400ms (كانت 583ms في v435)`);
  r = await call('/api/bootstrap');
  ok(r.data.stats.total === 60, 'الخانات ترى 60 فورًا');
  // إعادة تشغيل: البيانات والعمال والمنتج باقون
  proc.kill('SIGKILL'); await new Promise((x) => setTimeout(x, 600));
  start(); await waitUp(); jar = '';
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner436', password: 'Owner-pass-436' }) });
  r = await call('/api/bootstrap');
  ok(r.data.stats.total === 60, 'بعد انهيار SIGKILL وإعادة التشغيل: 60 باقية');
  r = await call('/api/store');
  ok((r.data.products || []).some((p) => p.code === 'p436'),
    'منتج المتجر باقٍ بعد إعادة التشغيل');
  const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
  ok(server.includes('keepTenantId') && server.includes('registryUsersSignature'),
    'كود: مستأجر مفتوح عبر الحفظ وبصمة سجل');
} finally { proc?.kill(); }
console.log(`\n${n} فحصًا ناجحًا`);
