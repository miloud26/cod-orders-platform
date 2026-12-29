// v437 ميلود: حذف يقول صفر وطلبيات تظهر بعد التحديث وفقاعة تتزايد.
// الرد يسمّي المفقود، الواجهة لا تدّعي نجاح صفر، تجميع الصفحات من
// سلسلة خادم واحدة، وسحب شيت لا يكرر هاتفًا مخزنًا بمسافات.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { upsertOrders } from '../src/orders.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// وحدة: هاتف مخزن بمسافات لا يدخل مكررًا عند سحب الشيت
{
  const tmp = mkdtempSync(join(tmpdir(), 'korvex-437u-'));
  const db = openDb(join(tmp, 'u.db'));
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO orders(dedupe_key,sheet_row,date_raw,day,hour,product,customer_name,phone,quantity,total,status,created_at,updated_at)
    VALUES('old',2,'29/12/2026','2026-12-29',9,'منتج','زبون','0912 345 678',1,115,'',?,?)`).run(now, now);
  const row = { phone: '0912345678', product: 'منتج', customer_name: 'زبون', date_raw: '29/12/2026',
    day: '2026-12-29', hour: 9, sheet_row: 5, quantity: 1, price: 100, delevery: 15, total: 115,
    status: '', wilaya: '', commune: '', variant: '', offer: '', calls: '', notes: '', signals: '' };
  for (let k = 0; k < 5; k++) upsertOrders(db, [{ ...row, sheet_row: 5 + k }], { source: 'sheet', insertOnly: true });
  ok(db.prepare('SELECT COUNT(*) c FROM orders').get().c === 1,
    'سحب شيت 5 مرات بهاتف مخزن بمسافات وصف منزلق: لا تكرار والعدد ثابت');
  db.close(); rmSync(tmp, { recursive: true, force: true });
}

// واجهة: لا نجاح صفر، وتجميع من سلسلة صفحات واحدة
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(app.includes('missingIds') && app.includes('لم يُحذف شيء'),
  'الواجهة تعلن صفر الحذف والمفقود صراحة لا نجاحًا صامتًا');
ok(app.includes('const collected = [], seen = new Set()'),
  'تجميع الطلبيات يبدأ من صفحة الخادم لا من لقطة قديمة متراكمة');

// خادم وهمي: حذف/إخفاء، مفقود مسمّى، 5 تحديثات ثابتة
const tmp = mkdtempSync(join(tmpdir(), 'korvex-437-'));
const PORT = 3672, BASE = `http://localhost:${PORT}`;
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 's.db'), APP_SECRET: 'test-secret-437-0123456789abcdef',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1', TRUST_PROXY: '1',
  TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '', TELEGRAM_BOT_TOKEN: '' },
  stdio: ['ignore', 'pipe', 'pipe'] });
let jar = '';
const call = async (path, opts = {}, ip = '') => {
  const r = await fetch(BASE + path, { ...opts, headers: { 'Content-Type': 'application/json',
    ...(jar ? { Cookie: jar } : {}), ...(ip ? { 'X-Forwarded-For': ip } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter(x => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  let r = await call('/api/health');
  ok(r.data.version >= 437, 'health v437');
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'مدير حذف', phone: '0910000007', username: 'del437', password: 'Del-pass-437xyz' }) }, '10.7.3.1');
  ok(r.status === 201, 'تسجيل مدير وهمي');
  await call('/api/subscription/pay', { method: 'POST', body: JSON.stringify({ plan: 'pro', durationMonths: 12 }) });
  await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج حذف', code: 'del437', price: 100, clr: 'أحمر', size: 'M', active: true }) });
  const ids = [];
  for (let i = 0; i < 6; i++) {
    const saved = jar; jar = '';
    r = await call('/api/storefront/del437/order', { method: 'POST', body: JSON.stringify({
      productCode: 'del437', customerName: `زبون ${i}`, phone: '09' + String(31000000 + i),
      zoneId: 1, subzoneId: 20, quantity: 1, color: 'أحمر', size: 'M' }) }, `172.7.3.${i}`);
    jar = saved;
    if (r.data.orderId) ids.push(r.data.orderId);
  }
  ok(ids.length === 6, '6 طلبيات متجر');
  // حذف معرّفات ميتة: صفر مسمّى بالمفقود
  r = await call('/api/orders/bulk-delete', { method: 'POST', body: JSON.stringify({ orderIds: [999901, 999902] }) });
  ok(r.data.count === 0 && r.data.missingIds?.length === 2, 'حذف ميت: count=0 والمفقود مسمّى');
  // إخفاء افتراضي ثم إعادة إخفاء: alreadyIds
  r = await call('/api/orders/bulk-hide', { method: 'POST', body: JSON.stringify({ orderIds: ids, hidden: true }) });
  ok(r.data.count === 6 && !r.data.missingIds?.length, 'حذف افتراضي 6');
  r = await call('/api/orders/bulk-hide', { method: 'POST', body: JSON.stringify({ orderIds: ids, hidden: true }) });
  ok(r.data.count === 0 && r.data.alreadyIds?.length === 6, 'إعادة إخفاء: صفر مع alreadyIds لا نجاح وهمي');
  for (let k = 1; k <= 5; k++) {
    r = await call('/api/bootstrap');
    const visible = (r.data.orders || []).filter(o => !o.hidden_from_table).length;
    ok(visible === 0 && r.data.stats?.total === 6, `تحديث ${k} بعد إخفاء: ظاهر 0 والعدد ثابت`);
  }
  // حذف نهائي ثم 5 تحديثات: لا عودة والفقاعة صفر ثابتة
  r = await call('/api/orders/bulk-delete', { method: 'POST', body: JSON.stringify({ orderIds: ids }) });
  ok(r.data.count === 6 && !r.data.missingIds?.length, 'حذف نهائي 6');
  for (let k = 1; k <= 5; k++) {
    r = await call('/api/bootstrap');
    ok((r.data.orders || []).length === 0 && r.data.stats?.total === 0,
      `تحديث ${k} بعد حذف نهائي: لا عودة والعدد 0 ثابت`);
  }
  r = await call('/api/orders/bulk-delete', { method: 'POST', body: JSON.stringify({ orderIds: ids }) });
  ok(r.data.count === 0 && r.data.missingIds?.length === 6, 'إعادة حذف نفس المعرّفات: صفر والمفقود 6 مسمّى');
} finally {
  proc.kill('SIGTERM');
  await new Promise(r => setTimeout(r, 600));
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`${n} فحصًا ناجحًا`);
