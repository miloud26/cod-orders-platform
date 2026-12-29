// v438 ميلود: محذوفة افتراضيًا ونهائيًا تعود ظاهرة والفقاعة تتزايد
// مع التحديث/السحب. الأسباب المثبتة هنا: هاتف مخزن بأرقام عربية
// ومسافات أو بلاحقة .0 يفلت من تجميع الهوية المستهدف فتدخل نسخة
// ظاهرة من المخفية، وترقيم طرفي/لاحقة ×1 في اسم المنتج يفلت من
// شاهد الحذف، وصيغة تاريخ خام مختلفة تعيد ناقصة الهوية. والواجهة
// كانت تبقي المحذوفة ظاهرة حتى يكتمل جلب كل الصفحات. وهمي فقط.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { upsertOrders, deleteOrders } from '../src/orders.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

const base = { phone: '0912345678', product: 'أداة كويرات اللحم', customer_name: 'زبون تجريبي',
  date_raw: '29/12 - 10H : 11M', day: '2026-12-29', hour: 10, sheet_row: 5, quantity: 1,
  price: 100, delevery: 15, total: 115, status: '', wilaya: 'طرابلس', commune: 'جنزور',
  variant: '', offer: '', calls: '', notes: '', signals: '' };
const resync = (db, row, times = 5) => {
  let inserted = 0;
  for (let k = 0; k < times; k++)
    inserted += upsertOrders(db, [{ ...row, sheet_row: (row.sheet_row || 5) + k }],
      { source: 'sheet', insertOnly: true }).inserted;
  return inserted;
};
const visibleCount = (db) =>
  db.prepare('SELECT COUNT(*) c FROM orders WHERE COALESCE(hidden_from_table,0)=0').get().c;

// هاتف مخزن قديم بأرقام عربية ومسافات/دولي/لاحقة .0 + إخفاء افتراضي
for (const storedPhone of ['٠٩١٢ ٣٤٥ ٦٧٨', '+٢١٨٩١٢٣٤٥٦٧٨', '912345678.0']) {
  const tmp = mkdtempSync(join(tmpdir(), 'korvex-438u-'));
  const db = openDb(join(tmp, 'u.db'));
  const now = new Date().toISOString();
  const info = db.prepare(`INSERT INTO orders(dedupe_key,sheet_row,date_raw,day,hour,product,customer_name,phone,quantity,total,status,hidden_from_table,created_at,updated_at)
    VALUES('legacy',5,?,?,?,?,?,?,1,115,'',1,?,?)`)
    .run(base.date_raw, base.day, base.hour, base.product, base.customer_name, storedPhone, now, now);
  ok(info.lastInsertRowid > 0, `زرع طلبية مخفية بهاتف مخزن ${storedPhone}`);
  ok(resync(db, base) === 0 && visibleCount(db) === 0,
    `سحب شيت 5 مرات: لا نسخة ظاهرة من المخفية (${storedPhone})`);
  db.close(); rmSync(tmp, { recursive: true, force: true });
}

// ترقيم طرفي ولاحقة كمية في المنتج: لا عودة بعد إخفاء ولا حذف نهائي
for (const mode of ['hide', 'delete']) {
  for (const product of ['أداة كويرات اللحم.', 'أداة كويرات اللحم ×1']) {
    const tmp = mkdtempSync(join(tmpdir(), 'korvex-438p-'));
    const db = openDb(join(tmp, 'u.db'));
    const id = upsertOrders(db, [{ ...base }], { source: 'sheet', insertOnly: true }).insertedIds[0];
    if (mode === 'hide') db.prepare('UPDATE orders SET hidden_from_table=1 WHERE id=?').run(id);
    else deleteOrders(db, [id], 'test');
    ok(resync(db, { ...base, product }) === 0 && visibleCount(db) === 0,
      `${mode === 'hide' ? 'إخفاء' : 'حذف نهائي'} ثم سحب بمنتج «${product}» 5 مرات: لا عودة`);
    db.close(); rmSync(tmp, { recursive: true, force: true });
  }
}

// ناقصة الهوية (هاتف قصير): صيغة تاريخ ISO ومسافات اسم لا تعيدها
for (const mode of ['hide', 'delete']) {
  const tmp = mkdtempSync(join(tmpdir(), 'korvex-438i-'));
  const db = openDb(join(tmp, 'u.db'));
  const bad = { ...base, phone: '12345' };
  const id = upsertOrders(db, [{ ...bad }], { source: 'sheet', insertOnly: true }).insertedIds[0];
  if (mode === 'hide') db.prepare('UPDATE orders SET hidden_from_table=1 WHERE id=?').run(id);
  else deleteOrders(db, [id], 'test');
  const variant = { ...bad, date_raw: '2026-12-29T10:11:00.000Z', customer_name: 'زبون  تجريبي' };
  ok(resync(db, variant) === 0 && visibleCount(db) === 0,
    `ناقصة هوية ${mode === 'hide' ? 'مخفية' : 'محذوفة'}: تاريخ ISO ومسافات اسم 5 مرات بلا عودة`);
  db.close(); rmSync(tmp, { recursive: true, force: true });
}

// واجهة: نجاح الحذف/الإخفاء يُطبَّق محليًا فورًا قبل جلب التحديث
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(app.includes('K.orders = K.orders.filter(t => !a.includes(t.id))'),
  'الحذف النهائي يخرج من الحالة المحلية والفقاعة فورًا');
ok(app.includes('e.hidden_from_table = i ? 0 : 1'),
  'الحذف الافتراضي يُطبَّق محليًا فورًا');
ok((app.match(/await Ba\(\)\.catch\(\(\) => \{\}\)/g) || []).length >= 2,
  'فشل جلب التحديث بعد نجاح الحذف لا يعيد المحذوفة ظاهرة');

// خادم وهمي بمقياس فوق صفحة واحدة: إخفاء/حذف منتشر و5 تحديثات
const tmp = mkdtempSync(join(tmpdir(), 'korvex-438-'));
const PORT = 3687, BASE = `http://localhost:${PORT}`;
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 's.db'), APP_SECRET: 'test-secret-438-0123456789abcdef',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1', TRUST_PROXY: '1',
  TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '',
}, stdio: ['ignore', 'pipe', 'pipe'] });
let jar = '';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: { 'Content-Type': 'application/json',
    ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter(x => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
// سلسلة صفحات الواجهة حرفيًا: من offset 0 بمؤشر، بلا تراكم
const collectChain = async () => {
  const boot = await call('/api/bootstrap');
  const collected = [], seen = new Set();
  let cursor = null, offset = 0;
  for (;;) {
    const e = (await call(cursor
      ? `/api/orders/page?cursor=${encodeURIComponent(cursor)}&limit=1000`
      : `/api/orders/page?offset=${offset}&limit=1000`)).data;
    const rows = e.orders || [];
    for (const row of rows) if (!seen.has(row.id)) { seen.add(row.id); collected.push(row); }
    cursor = e.ordersPage?.cursor || null; offset += rows.length;
    if (!rows.length || !e.ordersPage?.hasMore) break;
  }
  return { boot: boot.data, collected,
    visible: collected.filter(o => !o.hidden_from_table).length };
};
try {
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'مدير حذف', phone: '0910000017', username: 'del438', password: 'Del-pass-438xyz' }) });
  ok(r.status === 201, 'تسجيل مدير وهمي');
  await call('/api/subscription/pay', { method: 'POST', body: JSON.stringify({ plan: 'pro', durationMonths: 12 }) });
  const lines = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total'];
  for (let i = 1; i <= 1300; i++) {
    const day = 20 + (i % 9);
    const date = i % 3 === 0 ? `${day}/12/2026` : `${day}/12 - ${i % 24}H : 11M`;
    lines.push(`${date},منتج تجريبي,زبون ${i},091${String(4000000 + i)},طرابلس,جنزور,1,,100,15,115`);
  }
  r = await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv: lines.join('\n') }) });
  ok(r.data.inserted === 1300, `استيراد 1300 طلبية وهمية (${r.data.inserted})`);
  const first = await collectChain();
  ok(first.collected.length === 1300 && first.visible === 1300, 'سلسلة أولى كاملة 1300 ظاهرة');
  const hideIds = first.collected.filter((_, i) => i % 8 === 0).slice(0, 150).map(o => o.id);
  const delIds = first.collected.filter((_, i) => i % 8 === 4).slice(0, 150).map(o => o.id);
  r = await call('/api/orders/bulk-hide', { method: 'POST', body: JSON.stringify({ orderIds: hideIds, hidden: true }) });
  ok(r.data.count === 150, 'حذف افتراضي 150 منتشرة عبر الصفحات');
  r = await call('/api/orders/bulk-delete', { method: 'POST', body: JSON.stringify({ orderIds: delIds }) });
  ok(r.data.count === 150, 'حذف نهائي 150 منتشرة عبر الصفحات');
  for (let k = 1; k <= 5; k++) {
    const { boot, collected, visible } = await collectChain();
    ok(collected.length === 1150 && visible === 1000 && boot.ordersPage?.total === 1150,
      `تحديث ${k}: المجموع 1150 والفقاعة الظاهرة 1000 ثابتة لا تتزايد`);
    ok(!collected.some(o => delIds.includes(o.id))
      && !collected.some(o => hideIds.includes(o.id) && !o.hidden_from_table),
      `تحديث ${k}: لا محذوفة ظاهرة ولا مخفية ظاهرة`);
  }
  // إعادة سحب/استيراد نفس الصفوف: المحذوفة لا تعود والمخفية لا تتكرر
  r = await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv: lines.join('\n') }) });
  ok(r.data.inserted === 0, `إعادة استيراد نفس الصفوف: صفر جديد (${r.data.inserted})`);
  const after = await collectChain();
  ok(after.collected.length === 1150 && after.visible === 1000,
    'بعد إعادة السحب: المجموع والفقاعة ثابتان حرفيًا');
  // حذف مفرد ثم تحديثات فورية: لا بقايا كاش
  const singleId = after.collected.find(o => !o.hidden_from_table).id;
  r = await call(`/api/orders/${singleId}`, { method: 'DELETE' });
  ok(r.status === 200 && r.data.count === 1, 'حذف نهائي مفرد');
  for (let k = 1; k <= 3; k++) {
    const { collected, visible } = await collectChain();
    ok(collected.length === 1149 && visible === 999
      && !collected.some(o => o.id === singleId),
      `بعد حذف مفرد تحديث ${k}: لا عودة والفقاعة 999 ثابتة`);
  }
} finally {
  proc.kill('SIGTERM');
  await new Promise(r => setTimeout(r, 600));
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`${n} فحصًا ناجحًا`);
