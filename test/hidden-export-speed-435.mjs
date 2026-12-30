// v435: حذف افتراضي يبقى بعد تغيير الحالة والرفراش، تصدير فلتر/
// منتجات/حسابات بمحتوى متحقق، وقياس زمن الأرقام — وهمي فقط.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const tmp = mkdtempSync(join(tmpdir(), 'korvex-435-'));
const PORT = 3665, BASE = `http://localhost:${PORT}`;
let proc, jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 's.db'), APP_SECRET: 'test-secret-435-0123456789abcdef',
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const waitUp = async () => { for (let i = 0; i < 160; i++) {
  try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
  await new Promise((r) => setTimeout(r, 250)); } throw new Error('no boot'); };
const call = async (path, opts = {}) => {
  const t = Date.now();
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  return { status: r.status, data, headers: r.headers, ms: Date.now() - t };
};
try {
  start(); await waitUp();
  let r = await call('/api/health'); ok(r.data.version >= 435, 'النسخة 435');
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner435', password: 'Owner-pass-435', fullName: 'مالك وهمي' }) });
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner435', password: 'Owner-pass-435' }) });
  const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Algiers' });
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    ...Array.from({ length: 8 }, (_, i) =>
      `${today},منتج ${i % 2 ? 'ب' : 'أ'},زبون ${i},095${2000000 + i},طرابلس,طريق المطار,1,,100,15,115`)].join('\n');
  await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  r = await call('/api/bootstrap'); const ids = r.data.orders.map((o) => o.id);
  // ملغاة ثم حذف افتراضي ثم تغيير حالة جماعي ومفرد: يبقى مخفيًا
  await call('/api/orders/bulk-status', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[0], ids[1]], status: 'ملغاة' }) });
  await call('/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[0], ids[1]], hidden: true }) });
  await call('/api/orders/bulk-status', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[0]], status: 'مؤكدة' }) });
  r = await call(`/api/orders/${ids[1]}`, { method: 'PATCH',
    body: JSON.stringify({ status: 'مؤكدة' }) });
  ok(r.status === 200, 'تعديل مفرد نجح');
  r = await call('/api/bootstrap');
  ok(r.data.orders.find((o) => o.id === ids[0])?.hidden_from_table === 1
    && r.data.orders.find((o) => o.id === ids[1])?.hidden_from_table === 1,
    'المحذوف افتراضيًا يبقى مخفيًا بعد تغيير الحالة والرفراش');
  // إظهار يدوي وحده يعيده
  await call('/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: [ids[0]], hidden: false }) });
  r = await call('/api/bootstrap');
  ok(r.data.orders.find((o) => o.id === ids[0])?.hidden_from_table === 0,
    'الإظهار اليدوي يعيده');
  // تصدير بالفلتر: منتج أ + مؤكدة + فترة اليوم، بلا مخفية
  const iso = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
  r = await call('/api/export/csv', { method: 'POST', body: JSON.stringify({
    filter: { status: 'مؤكدة', from: iso, to: iso } }) });
  ok(r.status === 200 && r.headers.get('x-exported-count') === '1'
    && String(r.data).includes('0952000007'), 'تصدير فلتر مؤكدة اليوم: صف واحد صحيح');
  r = await call('/api/export/csv', { method: 'POST', body: JSON.stringify({
    filter: { product: 'منتج ب', includeHidden: true } }) });
  ok(r.headers.get('x-exported-count') === '4', 'تصدير فلتر منتج ب مع المخفية: 4');
  // منتجات وحسابات
  r = await call('/api/export/products.csv');
  ok(r.status === 200 && String(r.data).includes('SKU')
    && Number(r.headers.get('x-exported-count')) >= 0, 'تصدير منتجات بمحتوى');
  r = await call('/api/export/payouts.csv');
  ok(r.status === 200 && String(r.data).includes('المبلغ'), 'تصدير حسابات بمحتوى');
  // قياس: bootstrap مخزّن سريع ومستقر، وبعد تغيير يحدّث
  const times = [];
  for (let i = 0; i < 5; i++) { r = await call('/api/bootstrap'); times.push(r.ms); }
  console.log('bootstrap ms:', times.join(','));
  ok(Math.max(...times.slice(1)) < 500, 'bootstrap مخزّن تحت 500ms ومستقر');
  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  ok(app.includes('Ea++, Sa++, korvexCompanyPageGen++')
    && app.includes('data-export-filter'),
    'واجهة: إبطال جمع قديم وزر تصدير الفلتر');
} finally { proc?.kill(); }
console.log(`\n${n} فحصًا ناجحًا`);
