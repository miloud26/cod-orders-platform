// v434: أرقام الخانات، إشعار يُقرأ فلا يعود، حذف افتراضي ونهائي،
// تصدير بمعرّف محذوف، وبقاء الحفظ بعد إعادة التشغيل — وهمي فقط.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const tmp = mkdtempSync(join(tmpdir(), 'korvex-434-'));
const PORT = 3661, BASE = `http://localhost:${PORT}`;
let proc, jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 's.db'), APP_SECRET: 'test-secret-434-0123456789abcdef',
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const waitUp = async () => { for (let i = 0; i < 160; i++) {
  try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
  await new Promise((r) => setTimeout(r, 250)); } throw new Error('no boot'); };
const call = async (path, opts = {}, useJar = true) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(useJar && jar ? { Cookie: jar } : {}) } });
  if (useJar) for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  return { status: r.status, data, headers: r.headers };
};
try {
  start(); await waitUp();
  let r = await call('/api/health');
  ok(r.data.version >= 434, 'النسخة 434');
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner434', password: 'Owner-pass-434', fullName: 'مالك وهمي' }) });
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner434', password: 'Owner-pass-434' }) });
  const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Algiers' });
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    ...Array.from({ length: 6 }, (_, i) =>
      `${today},منتج فحص,زبون ${i},095${1000000 + i},طرابلس,طريق المطار,1,,100,15,115`)].join('\n');
  r = await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  ok(r.data.inserted === 6, 'استيراد 6');
  r = await call('/api/bootstrap');
  const ids = r.data.orders.map((o) => o.id);
  ok(r.data.stats.total === 6 && r.data.stats.confirmed === 0, 'خانات قبل التأكيد 6/0');
  // تغيير حالة -> الخانات تتحدث فورًا في bootstrap التالي
  r = await call('/api/orders/bulk-status', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[0], ids[1]], status: 'مؤكدة' }) });
  ok(r.data.count === 2, 'تأكيد طلبيتين');
  r = await call('/api/bootstrap');
  ok(r.data.stats.confirmed === 2 && r.data.stats.byStatus['مؤكدة'] === 2,
    'خانة المؤكدة صارت 2 فورًا');
  // طلب متجر يولّد إشعارًا حقيقيًا
  await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج متجر', code: 'sp434', price: 100, visible: true }) });
  r = await call('/api/storefront/owner434/order', { method: 'POST', body: JSON.stringify({
    productCode: 'sp434', customerName: 'زبون متجر', phone: '0912345678',
    zoneId: 1, subzoneId: 20, quantity: 1 }) }, false);
  ok((r.status === 200 || r.status === 201) && r.data.success === true, 'طلب متجر نجح');
  r = await call('/api/crm/notifications');
  ok(r.data.notifications.length >= 1, 'وصل إشعار طلب المتجر');
  const one = r.data.notifications[0];
  r = await call('/api/crm/notifications/read', { method: 'POST',
    body: JSON.stringify({ ids: [one.id] }) });
  ok(r.data.read >= 1, 'قُرئ الإشعار وحُذف من القاعدة');
  r = await call('/api/presence', { method: 'POST', body: '{}' });
  ok(!r.data.notifications.some((x) => x.id === one.id), 'لا يعود في النبضة');
  r = await call('/api/bootstrap');
  ok(!(r.data.notifications || []).some((x) => x.id === one.id), 'لا يعود بعد رفراش');
  // قراءة الكل ثم خروج ودخول
  r = await call('/api/crm/notifications/read', { method: 'POST',
    body: JSON.stringify({ all: true }) });
  ok(r.data.remaining === 0, 'تعليم الكل: المتبقي صفر');
  await call('/api/logout', { method: 'POST', body: '{}' }); jar = '';
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner434', password: 'Owner-pass-434' }) });
  r = await call('/api/crm/notifications');
  ok(r.data.notifications.length === 0, 'لا إشعارات بعد خروج ودخول');
  // حذف افتراضي ونهائي ثم رفراش
  r = await call('/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[2]], hidden: true }) });
  ok(r.data.count === 1, 'حذف افتراضي');
  r = await call('/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[3]] }) });
  ok(r.data.count === 1, 'حذف نهائي');
  r = await call('/api/bootstrap');
  ok(r.data.orders.find((o) => o.id === ids[2])?.hidden_from_table === 1
    && !r.data.orders.some((o) => o.id === ids[3]), 'المخفي مخفي والمحذوف غائب بعد رفراش');
  // تصدير فيه معرّف محذوف: الموجود يُصدَّر ولا يفشل الكل
  r = await call('/api/export/csv', { method: 'POST',
    body: JSON.stringify({ ids: [ids[0], ids[3]] }) });
  ok(r.status === 200 && r.headers.get('x-exported-count') === '1'
    && r.headers.get('x-missing-count') === '1'
    && String(r.data).includes('0951000005'), 'تصدير الموجود وتخطي المحذوف معلن');
  r = await call('/api/export/csv', { method: 'POST',
    body: JSON.stringify({ ids: [ids[3]] }) });
  ok(r.status === 400, 'تصدير محذوف وحده خطأ واضح');
  // إعادة تشغيل: الحفظ باقٍ
  proc.kill(); await new Promise((x) => setTimeout(x, 600));
  start(); await waitUp(); jar = '';
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner434', password: 'Owner-pass-434' }) });
  r = await call('/api/bootstrap');
  ok(r.data.stats.confirmed === 2
    && !r.data.orders.some((o) => o.id === ids[3])
    && r.data.orders.find((o) => o.id === ids[2])?.hidden_from_table === 1,
    'بعد إعادة التشغيل: مؤكدة 2 والمحذوف غائب والمخفي مخفي');
  r = await call('/api/crm/notifications');
  ok(r.data.notifications.length === 0, 'الإشعارات المقروءة لا تعود بعد إعادة التشغيل');
  // واجهة: تركيز SELECT لا يجمّد الرسم، والبصمة ترى الإحصائيات
  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  ok(app.includes('korvexAe.value !== korvexAe.defaultValue')
    && !app.includes('"INPUT", "TEXTAREA", "SELECT", "SUMMARY" ].includes(document.activeElement')
    && app.includes('JSON.stringify(n.stats || {})')
    && app.includes('X-Exported-Count'),
    'واجهة: لا تجميد بتركيز قائمة وبصمة ترى الخانات وتصدير بعدد حقيقي');
} finally { proc?.kill(); }
console.log(`\n${n} فحصًا ناجحًا`);
