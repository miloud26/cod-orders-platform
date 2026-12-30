// v433: أخطاء المحاكاة المضاعفة الجديدة
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const PORT = 3643, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-433-'));
const dbPath = join(tmp, 'test.db');
let jar = '';
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: dbPath,
  APP_SECRET: 'test-secret-433-long-enough-value', ALLOW_PRIVATE_INTEGRATION_URLS: '1',
}, stdio: ['ignore', 'pipe', 'pipe'] });
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, headers: r.headers, data: await r.json().catch(() => ({})) };
};
try {
  for (let i = 0; ; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    if (i > 160) throw new Error('الخادم لم يقلع');
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/health');
  ok(r.data.version >= 433, 'النسخة 433 فأحدث');
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner433', password: 'Owner-pass-433', fullName: 'مالك وهمي' }) });
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج اختبار', code: 'p433', price: 100, clr: 'أحمر - أزرق', size: 'M - L' }) });
  ok(r.status === 201, 'منتج المتجر أُنشئ');
  const zones = (await call('/api/storefront/owner433')).data.zones;
  const zone = zones[0], sub = zone.subzones[0];
  const order = (extra = {}) => call('/api/storefront/owner433/order', { method: 'POST',
    body: JSON.stringify({ productCode: 'p433', customerName: 'زبون حقيقي',
      phone: '0912345678', zoneId: zone.id, subzoneId: sub.id, quantity: 1,
      color: 'أحمر', size: 'M', ...extra }) });
  r = await order({ quantity: 1000000 });
  ok(r.status === 400, 'كمية مليون تُرفض بسقف 100');
  r = await order({ color: 'بنفسجي' });
  ok(r.status === 400, 'لون غير موجود يُرفض');
  r = await order({ customerName: 'test' });
  ok(r.status === 400, 'اسم test رفض صريح لا نجاح بلا طلبية');
  r = await order({ deliveryMethod: 'office' });
  ok(r.status === 400, 'توصيل مكتب غير مفعّل يُرفض');
  r = await order();
  ok(r.status === 201 && r.data.orderId, 'طلب صحيح يدخل المنصة');
  // إعداد مرفوض لا يبقى مخزنًا
  r = await call('/api/store/settings', { method: 'PUT',
    body: JSON.stringify({ storeName: 'اسم مرفوض', storeTemplate: 'bogus' }) });
  ok(r.status === 400, 'قالب غير معروف يُرفض');
  r = await call('/api/store');
  ok(r.data.settings.storeName !== 'اسم مرفوض', 'القيمة المرفوضة لم تُخزن');
  // رابط الشيت لا يتسرب للعام
  await call('/api/store/settings', { method: 'PUT',
    body: JSON.stringify({ storeSheetUrl: 'https://script.google.com/secret-exec' }) });
  r = await call('/api/storefront/owner433');
  ok(!('storeSheetUrl' in r.data.settings), 'رابط الشيت لا يخرج في رد المتجر العام');
  // CSP البكسل في المتجر فقط
  const shopPage = await fetch(BASE + '/shop/owner433');
  ok((shopPage.headers.get('content-security-policy') || '').includes('connect.facebook.net'),
    'CSP المتجر يسمح ببكسل Meta/TikTok');
  const dashPage = await fetch(BASE + '/login');
  ok(!(dashPage.headers.get('content-security-policy') || '').includes('connect.facebook.net'),
    'CSP المنصة يبقى مغلقًا');
  // كود المصدر: مفاتيح شيت منفصلة، RJCT upsert، مؤجلة بلا حد 50
  const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
  ok(server.includes('storeSheetReceiverUrlEnc'), 'مستقبِل شيت المتجر بمفاتيح منفصلة');
  ok(server.includes('ON CONFLICT(order_id) DO UPDATE'), 'إعادة رفع RJCT تستبدل لا تصطدم UNIQUE');
  ok(!server.includes('deferred_upload_at ASC, id ASC LIMIT 50`'), 'مؤجلة مستحقة بلا حد أول 50');
  ok(server.includes('allWorkspaceIds()'), 'المزامنة لكل المساحات');
  console.log(`\n${n} فحصًا ناجحًا`);
} finally { proc.kill(); }
