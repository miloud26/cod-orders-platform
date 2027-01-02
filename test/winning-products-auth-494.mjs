// v494: المنتجات المربحة مربوطة بجلسة المستخدم واشتراك مساحته، لا رابط عام.
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3494;
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-winning-auth-'));
assert.equal(existsSync(join(ROOT, 'public', 'winning-products.html')), false, 'لا ملف عام');
assert.equal(existsSync(join(ROOT, 'private', 'winning-products.html')), true, 'الملف خاص');
const child = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_PATH: join(tmp, 'app.db') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
const wait = async () => {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start: ' + log);
};
const call = async (path, { method = 'GET', body, cookie = '' } = {}) => {
  const r = await fetch(BASE + path, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, location: r.headers.get('location') || '',
    cache: r.headers.get('cache-control') || '',
    cookie: (r.headers.get('set-cookie') || '').split(';')[0],
    text: await r.text() };
};
try {
  await wait();
  let r = await call('/winning-products');
  assert.equal(r.status, 302); assert.equal(r.location, '/login');
  assert.ok(!r.text.includes('المنتجات المربحة'), 'لا بيانات بلا جلسة');
  r = await call('/winning-products.html');
  assert.equal(r.status, 404, 'الملف الثابت المباشر محظور');
  r = await call('/api/app-page?view=winning-products');
  assert.equal(r.status, 302, 'مسار Vercel الداخلي محظور بلا جلسة');

  r = await call('/api/signup', { method: 'POST',
    body: { fullName: 'صاحب المنصة', username: 'owner494', phone: '0910000494', password: 'owner-pass-494' } });
  assert.ok([200, 201].includes(r.status), 'signup owner ' + r.status + r.text.slice(0, 200));
  const ownerCookie = r.cookie; assert.ok(ownerCookie, 'جلسة المالك');
  r = await call('/owner494/winning-products', { cookie: ownerCookie });
  assert.equal(r.status, 200, 'رابط المالك الشخصي يفتح');
  assert.ok(r.text.includes('المنتجات المربحة'));
  assert.ok(r.cache.includes('no-store'), 'لا كاش عام');

  r = await call('/api/signup', { method: 'POST',
    body: { fullName: 'مستخدم ثان', username: 'tenant494', phone: '0910000495', password: 'tenant-pass-494' } });
  assert.ok([200, 201].includes(r.status), 'signup tenant ' + r.status + r.text.slice(0, 200));
  const tenantCookie = r.cookie; assert.ok(tenantCookie, 'جلسة المستأجر');
  r = await call('/tenant494/winning-products', { cookie: tenantCookie });
  assert.equal(r.status, 403, 'غير المشترك محظور');
  assert.ok(!r.text.includes('رابط المورد'), 'لا بيانات منتجات لغير المشترك');
  r = await call('/owner494/winning-products', { cookie: tenantCookie });
  assert.equal(r.status, 403, 'رابط مستخدم آخر محظور');
  r = await call('/winning-products', { cookie: tenantCookie });
  assert.equal(r.status, 403, 'الرابط العام لا يتجاوز اشتراك صاحب الجلسة');
  r = await call('/api/subscription/pay', { method: 'POST', cookie: tenantCookie,
    body: { plan: 'basic', durationMonths: 1 } });
  assert.equal(r.status, 200, 'تفعيل اشتراك المستأجر ' + r.text.slice(0, 200));
  r = await call('/tenant494/winning-products', { cookie: tenantCookie });
  assert.equal(r.status, 200, 'المشترك يفتح رابطه الشخصي');
  assert.ok(r.text.includes('المنتجات المربحة'));
  console.log('winning-products-auth-494 ok');
} finally {
  child.kill('SIGTERM');
}
