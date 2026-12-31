// v448 ميلود: حذف/حذف افتراضي يقول غير موجودة في الخادم ثم تعود
// الطلبية في الجدول. كل فقاعة حالة × منتجات متعددة، حذف وإخفاء،
// رفراشات متكررة، عامل بمفقودة وليست من عمله.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { openDb } from '../src/db.js';
import { deleteOrders, upsertOrders, dedupeKey } from '../src/orders.js';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');

ok(app.includes('korvexLoadGuard(korvexIdentity)') && app.includes('localStorage.setItem(korvexGuardKey("Gone")'),
  'المحذوفة محفوظة دائمًا مربوطة بالحساب لا في الذاكرة ولا الجلسة فقط');
ok(app.includes('korvexGuardKey("Hidden")') && app.includes('korvexApplyGoneHidden'),
  'المخفية تُفرض على جلب قديم حتى يؤكد الخادم علمها');
// v452: الآلية الحالية localStorage/korvexGuardKey مربوطة بالهوية،
// وsessionStorage للترحيل القديم فقط لا للحفظ
ok(app.includes('localStorage.setItem(korvexGuardKey("Hidden")')
  && !app.includes('sessionStorage.setItem(korvexGoneKey')
  && !app.includes('sessionStorage.setItem(korvexGuardKey')
  && app.includes("k === `korvexGoneOrders:${identity}`"),
  'الحارس يُحفظ في localStorage بمفتاح korvexGuardKey ويرحّل مفاتيح sessionStorage القديمة فقط');
ok(server.includes('تعذر التأكد من أحدث البيانات الآن'),
  'نسخة خادم فشل فحص Turso عندها لا تخدم طلبيات قديمة');
ok(server.includes('notOwnIds'), 'ليست من عملك تُسمّى صراحة لا غير موجودة');


const tmp = mkdtempSync(join(tmpdir(), 'korvex-ghost446-'));
// عبور اكتمال الهوية وحدة: كاملة يُفرَّغ منتجها وناقصة يُملأ منتجها
{
  const db = openDb(join(tmp, 'cross.db'));
  const base = { date_raw: '29/12/2026', day: '2026-12-29', hour: 9, wilaya: 'طرابلس',
    commune: 'طريق المطار', quantity: 1, variant: '', offer: '', price: 100, delevery: 15,
    total: 115, status: '', calls: '', notes: '', signals: '' };
  const full = { ...base, sheet_row: 2, product: 'منتج عبور', customer_name: 'زبون عبور', phone: '0922222222' };
  full.dedupe_key = dedupeKey(full);
  let r = upsertOrders(db, [full], { source: 'sheet', insertOnly: true });
  deleteOrders(db, [r.insertedIds[0]], 'admin');
  const emptied = { ...full, product: '' }; emptied.dedupe_key = dedupeKey(emptied);
  r = upsertOrders(db, [emptied], { source: 'sheet', insertOnly: true });
  ok(r.inserted === 1, 'v478: محذوفة نهائيًا عادت من الشيت فدخلت عاديًا ولو فُرّغ منتجها');
  const inc = { ...base, sheet_row: 3, product: '', customer_name: 'زبون ناقص', phone: '0933333333' };
  inc.dedupe_key = dedupeKey(inc);
  r = upsertOrders(db, [inc], { source: 'sheet', insertOnly: true });
  deleteOrders(db, [r.insertedIds[0]], 'admin');
  const filled = { ...inc, product: 'منتج عبور' }; filled.dedupe_key = dedupeKey(filled);
  r = upsertOrders(db, [filled], { source: 'sheet', insertOnly: true });
  ok(r.inserted === 1, 'v478: محذوفة نهائيًا ناقصة مُلئ منتجها فدخلت عاديًا');
  db.close();
}

const PORT = 3419, BASE = `http://localhost:${PORT}`;
let proc = null;
const jars = new Map();
const call = async (who, path, opts = {}) => {
  const jar = jars.get(who) || '';
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  let next = jar;
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    next = next.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  jars.set(who, next);
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const STATUSES = ['', 'مؤكدة', 'لم يتم الرد', 'مغلق', 'خارج التغطية', 'خارج الخدمة',
  'مؤجلة', 'مزال يتشاور', 'تحويل', 'مكرر', 'ملغاة'];
const PRODUCTS = ['منتج أ', 'منتج ب', 'منتج ج'];
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 't.db'), APP_SECRET: 'ghost446-test-secret-0123456789',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('admin', '/api/health');
  ok(r.data.version >= 440, 'النسخة 452');
  r = await call('admin', '/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'مدير وهمي', username: 'boss446', password: 'BossPass123' }) });
  ok(r.status === 201, 'مدير وهمي');
  // كل فقاعة × كل منتج: طلبيتان لكل تركيبة، واحدة حذف نهائي وواحدة افتراضي
  const rows = [];
  let phone = 910000000;
  for (const st of STATUSES) for (const pr of PRODUCTS) for (let k = 0; k < 2; k++) {
    rows.push(`2026-12-29,${pr},زبون ${phone},0${phone++},طرابلس,طريق المطار,1,,100,15,115,${st}`);
  }
  const csv = 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
    + rows.join('\n');
  r = await call('admin', '/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  ok(r.data.inserted === rows.length, `استيراد ${rows.length} طلبية كل الفقاعات والمنتجات`);
  r = await call('admin', '/api/bootstrap');
  const all = r.data.orders;
  ok(all.length === rows.length, 'الكل في الجدول قبل الحذف');
  const delIds = all.filter((_, i) => i % 2 === 0).map((o) => o.id);
  const hideIds = all.filter((_, i) => i % 2 === 1).map((o) => o.id);
  r = await call('admin', '/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: delIds }) });
  ok(r.data.count === delIds.length && !r.data.missingIds.length, 'حذف نهائي نصف كل فقاعة/منتج');
  r = await call('admin', '/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: hideIds, hidden: true }) });
  ok(r.data.count === hideIds.length && !r.data.missingIds.length, 'حذف افتراضي النصف الآخر');
  for (let i = 0; i < 5; i++) {
    r = await call('admin', '/api/bootstrap');
    const ids = new Set(r.data.orders.map((o) => o.id));
    ok(!delIds.some((id) => ids.has(id)), `رفراش ${i + 1}: المحذوفة نهائيًا لا تعود في أي فقاعة/منتج`);
    ok(r.data.orders.filter((o) => hideIds.includes(o.id)).every((o) => o.hidden_from_table),
      `رفراش ${i + 1}: المخفية تبقى مخفية في كل فقاعة/منتج`);
    ok(r.data.orders.filter((o) => !o.hidden_from_table).length === 0,
      `رفراش ${i + 1}: فقاعات الجدول صفر ظاهرة`);
  }
  // حذف القديمة ثانية: مفقودة مسماة، ولا تعود بعده
  r = await call('admin', '/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: delIds }) });
  ok(r.data.count === 0 && r.data.missingIds.length === delIds.length,
    'حذف النسخة القديمة يسمي كل المفقودة');
  r = await call('admin', '/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: delIds, hidden: true }) });
  ok(r.data.missingIds.length === delIds.length, 'إخفاء القديمة يسمي كل المفقودة');
  r = await call('admin', '/api/bootstrap');
  ok(!delIds.some((id) => r.data.orders.some((o) => o.id === id)),
    'بعد قوله غير موجودة لا تعود في الجدول');
  // عامل: مفقودة مسماة (كانت فارغة دائمًا) وليست من عمله مسماة
  r = await call('admin', '/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عاملة وهمية', username: 'worker446', password: 'WorkerPass123',
    role: 'confirmation' }) });
  ok(r.status === 201 || r.status === 200, `عاملة وهمية (${r.status})`);
  r = await call('worker', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker446', password: 'WorkerPass123' }) });
  ok(r.status === 200, 'دخول العاملة');
  r = await call('worker', '/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: delIds.slice(0, 3), hidden: true }) });
  ok(r.data.missingIds.length === 3,
    'عند العاملة المفقودة مسماة لا فارغة (جذر بقاء الشبحية)');
  r = await call('admin', '/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عاملة ثانية', username: 'worker446b', password: 'WorkerPass123',
    role: 'confirmation' }) });
  const worker2Id = r.data.user?.id || r.data.id;
  for (const id of hideIds.slice(0, 3)) {
    await call('admin', `/api/orders/${id}/assign`, { method: 'POST',
      body: JSON.stringify({ workerId: worker2Id }) });
  }
  r = await call('worker', '/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: hideIds.slice(0, 3), hidden: true }) });
  ok((r.data.notOwnIds || []).length === 3 && !r.data.missingIds.length,
    'الموجودة ليست من عملها تُسمّى notOwnIds لا غير موجودة');
} finally { proc?.kill(); }
console.log(`\n✅ ghost-return-446: ${n} فحص ناجح`);
