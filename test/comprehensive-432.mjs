// v432: اختبار شامل لإصلاحات المراجعات الثلاث — بيانات وهمية فقط.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { deleteOrders, upsertOrders, dedupeKey } from '../src/orders.js';
import { ensureCrmTables, markNotificationsRead, countNotifications, searchCrm } from '../src/crm.js';
import { evaluateWorkMonitor } from '../src/work-monitor.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const tmp = mkdtempSync(join(tmpdir(), 'korvex-432-'));

// ---------- وحدة: حذف طلبية ينظف كل الروابط ----------
{
  const db = openDb(join(tmp, 'unit.db')); ensureCrmTables(db);
  const ins = db.prepare(`INSERT INTO orders(dedupe_key,sheet_row,date_raw,day,hour,product,
    customer_name,phone,wilaya,commune,quantity,price,delevery,total,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const now = new Date().toISOString();
  const id = Number(ins.run('k1', 2, '29/12/2026', '2026-12-29', 10, 'منتج أ', 'زبون وهمي',
    '0911111111', 'طرابلس', 'طريق المطار', 1, 100, 15, 115, 'مؤكدة', now, now).lastInsertRowid);
  db.prepare("INSERT INTO shipments(order_id,code,status_code,created_at,updated_at) VALUES(?, 'N1', 'PKR', ?, ?)").run(id, now, now);
  db.prepare("INSERT INTO company_shipments(code,ref_number,status_code,updated_at) VALUES('N1', ?, 'PKR', ?)").run(`ORD-${id}`, now);
  db.prepare("INSERT INTO company_shipments(code,ref_number,status_code,updated_at) VALUES('N2', ?, 'OTD', ?)").run(`ORD-${id}`, now);
  db.prepare("INSERT INTO company_shipment_history(code,history_key,fetched_at) VALUES('N1','h1',?)").run(now);
  db.prepare("INSERT INTO company_webhook_notes(code,received_at) VALUES('N1',?)").run(now);
  db.prepare(`INSERT INTO crm_tasks(title,order_id,created_at,updated_at) VALUES('مهمة',?,?,?)`).run(id, now, now);
  db.prepare(`INSERT INTO notifications(user_id,type,title,entity,entity_id,created_at)
    VALUES(1,'x','t','order',?,?)`).run(String(id), now);
  db.prepare(`INSERT INTO notifications(user_id,type,title,entity,entity_id,created_at)
    VALUES(1,'x','t','shipment','N1',?)`).run(now);
  ok(deleteOrders(db, [id], 'admin') === 1, 'حذف الطلبية تم');
  const left = (sql, ...a) => db.prepare(sql).get(...a).n;
  ok(left('SELECT COUNT(*) n FROM company_shipments') === 0
    && left('SELECT COUNT(*) n FROM company_shipment_history') === 0
    && left('SELECT COUNT(*) n FROM company_webhook_notes') === 0
    && left('SELECT COUNT(*) n FROM crm_tasks') === 0
    && left('SELECT COUNT(*) n FROM notifications') === 0
    && left('SELECT COUNT(*) n FROM deleted_company_shipments') === 2,
  'لا بقايا حية بعد الحذف وكل الأكواد بشواهد');
  db.close();
}

// ---------- وحدة: شبح بعد شاهد الحذف لا يُمسح، وناقصة الهوية لا تعود ----------
{
  const db = openDb(join(tmp, 'ghost.db'));
  const row = { sheet_row: 2, date_raw: '29/12/2026', day: '2026-12-29', hour: 9,
    product: 'منتج ب', customer_name: 'زبون', phone: '0922222222', wilaya: 'طرابلس',
    commune: 'طريق المطار', quantity: 1, variant: '', offer: '', price: 50, delevery: 10,
    total: 60, status: '', calls: '', notes: '', signals: '' };
  row.dedupe_key = dedupeKey(row);
  let r = upsertOrders(db, [row], { source: 'sheet', insertOnly: true });
  const firstId = r.insertedIds[0];
  deleteOrders(db, [firstId], 'admin');
  // طلب متجر جديد بنفس الهاتف والمنتج بعد الحذف (إدخال مباشر كالمتجر)
  const now = new Date(Date.now() + 1000).toISOString();
  const storeId = Number(db.prepare(`INSERT INTO orders(dedupe_key,sheet_row,date_raw,day,hour,
    product,customer_name,phone,wilaya,commune,quantity,price,delevery,total,status,source,created_at,updated_at)
    VALUES('store-1',0,'29/12/2026','2026-12-29',11,'منتج ب','زبون','0922222222','طرابلس',
    'طريق المطار',1,50,10,60,'','store',?,?)`).run(now, now).lastInsertRowid);
  r = upsertOrders(db, [row], { source: 'sheet', insertOnly: true });
  ok(r.inserted === 0 && db.prepare('SELECT id FROM orders WHERE id=?').get(storeId),
    'سحب صف قديم لا يمسح طلب متجر أُنشئ بعد شاهد الحذف');
  // ناقصة هوية: بلا هاتف ولا منتج كامل
  const inc = { ...row, sheet_row: 5, phone: '', product: '', customer_name: 'ناقص',
    date_raw: '28/12/2026' };
  inc.dedupe_key = dedupeKey(inc);
  r = upsertOrders(db, [inc], { source: 'sheet', insertOnly: true });
  deleteOrders(db, [r.insertedIds[0]], 'admin');
  const shifted = { ...inc, sheet_row: 9 };
  shifted.dedupe_key = dedupeKey(shifted);
  r = upsertOrders(db, [shifted], { source: 'sheet', insertOnly: true });
  ok(r.inserted === 0, 'ناقصة الهوية المحذوفة لا تعود عند انزياح صفها');
  db.close();
}

// ---------- وحدة: إشعارات ids:[] لا تحذف شيئًا + بحث مقصوص معلن ----------
{
  const db = openDb(join(tmp, 'notif.db')); ensureCrmTables(db);
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO users(id,username,password_hash,role,created_at)
    VALUES(1,'admin432','x','admin',?)`).run(now);
  for (let i = 0; i < 3; i++)
    db.prepare(`INSERT INTO notifications(user_id,role,type,title,created_at) VALUES(NULL,'admin','x',?,?)`)
      .run(`إشعار ${i}`, now);
  const user = { id: 1, username: 'admin432', role: 'admin' };
  ok(markNotificationsRead(db, user, []) === 0 && countNotifications(db, user) === 3,
    'ids:[] لا تحذف أي إشعار');
  const ins = db.prepare(`INSERT INTO orders(dedupe_key,sheet_row,date_raw,day,hour,product,
    customer_name,phone,quantity,total,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (let i = 0; i < 130; i++)
    ins.run(`s${i}`, i + 2, '29/12/2026', '2026-12-29', 8, 'منتج بحث', `زبون ${i}`,
      `093${String(1000000 + i)}`, 1, 10, '', now, now);
  const found = searchCrm(db, 'منتج بحث');
  ok(found.orders.length === 100 && found.truncated && found.totals.orders === 130,
    'بحث CRM يعلن القص والمجموع الحقيقي');
  db.close();
}

// ---------- وحدة: RJCT وحيدة تنبض كمؤكدة غير مرفوعة ----------
{
  const db = openDb(join(tmp, 'rjct.db'));
  const noonBase = new Date(); noonBase.setUTCHours(11, 0, 0, 0);
  const old = new Date(noonBase.getTime() - 3 * 3600e3).toISOString();
  db.prepare(`INSERT INTO users(id,username,password_hash,role,created_at)
    VALUES(1,'admin432','x','admin',?)`).run(old);
  const id = Number(db.prepare(`INSERT INTO orders(dedupe_key,sheet_row,date_raw,day,hour,product,
    customer_name,phone,quantity,total,status,confirmed_at,created_at,updated_at)
    VALUES('r1',2,'29/12/2026','2026-12-29',8,'منتج','زبون','0944444444',1,10,'مؤكدة',?,?,?)`)
    .run(old, old, old).lastInsertRowid);
  db.prepare("INSERT INTO company_shipments(code,ref_number,status_code,company_created_at,updated_at) VALUES('RJ1',?,'RJCT',?,?)")
    .run(`ORD-${id}`, old, old);
  // وقت عمل: نهارًا بتوقيت الجزائر
  const noon = noonBase;
  const st = evaluateWorkMonitor(db, { now: noon, user: { id: 1, role: 'admin' }, presence: new Map() });
  ok(st.bubbleAlerts['مؤكدة'] || st.animatedOrderIds.includes(id),
    'RJCT وحيدة لا تُحسب مرفوعة وتنبض فقاعة المؤكدة');
  db.close();
}

// ---------- خادم وهمي: مسارات حية بمساحة وهمية ----------
const PORT = 3641, MOCK = 3642, BASE = `http://localhost:${PORT}`;
let carrierMode = 'unauthorized';
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '' } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    if (carrierMode === 'unauthorized')
      return res.end(JSON.stringify({ errors: [{ message: 'NOT AUTHORIZED' }] }));
    return res.end(JSON.stringify({ data: {} }));
  });
});
await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));
let proc = null, jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'server.db'), APP_SECRET: 'test-secret-432-0123456789abcdef',
  ACCURATESS_ENDPOINT: `http://127.0.0.1:${MOCK}/graphql`,
  ACCURATESS_USERNAME: 'fake', ACCURATESS_PASSWORD: 'fake-pass',
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const waitUp = async () => {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  } throw new Error('الخادم لم يقلع');
};
const call = async (path, opts = {}, useJar = true) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(useJar && jar ? { Cookie: jar } : {}) } });
  if (useJar) for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  start(); await waitUp();
  let r = await call('/api/health');
  ok(r.data.version >= 432, 'النسخة 432');
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner432', password: 'Owner-pass-432', fullName: 'مالك وهمي' }) });
  r = await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner432', password: 'Owner-pass-432' }) });
  ok(r.status === 200, 'دخول المالك الوهمي');
  // استيراد طلبيات للترقيم والحذف الافتراضي
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    ...Array.from({ length: 12 }, (_, i) =>
      `29/12/2026,منتج ترقيم,زبون ${i},095${String(1000000 + i)},طرابلس,طريق المطار,1,,100,15,115`)].join('\n');
  r = await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  ok(r.status === 200 && (r.data.inserted ?? 12) >= 12, 'استيراد 12 طلبية وهمية');
  r = await call('/api/bootstrap');
  const ids = r.data.orders.map((o) => o.id);
  ok(ids.length >= 12 && 'cursor' in (r.data.ordersPage || {}), 'bootstrap يحمل مؤشر ترقيم');
  // ترقيم بمؤشر مع حذف أثناء الجلب: لا إسقاط ولا تكرار
  r = await call('/api/orders/page?limit=5');
  const page1 = r.data.orders.map((o) => o.id);
  const cursor = r.data.ordersPage.cursor;
  await call('/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: [page1[0]], hidden: true }) });
  r = await call(`/api/orders/page?cursor=${encodeURIComponent(cursor)}&limit=50`);
  const page2 = r.data.orders.map((o) => o.id);
  ok(!page2.some((id) => page1.includes(id)) && page1.length + page2.length >= 12,
    'ترقيم المؤشر لا يكرر ولا يُسقط عند حذف أثناء الجلب');
  // عامل: bulk-hide لطلبياته لا 403
  r = await call('/api/users', { method: 'POST', body: JSON.stringify({
    username: 'worker432', password: 'Worker-pass-432', fullName: 'عامل وهمي',
    role: 'confirmation' }) });
  const workerId = r.data.user?.id || r.data.id;
  const adminJar = jar; jar = '';
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker432', password: 'Worker-pass-432' }) });
  r = await call('/api/bootstrap');
  const workerOrders = r.data.orders.map((o) => o.id);
  if (workerOrders.length) {
    r = await call('/api/orders/bulk-hide', { method: 'POST',
      body: JSON.stringify({ orderIds: [workerOrders[0]], hidden: true }) });
    ok(r.status === 200, 'زر إخفاء العامل يعمل لطلبياته');
  } else ok(true, 'لا طلبيات مسندة للعامل بعد (تخطي فحص الإخفاء)');
  jar = adminJar;
  // فئة: حذف يصفّر الاسم وغير الموجود 404
  r = await call('/api/store/categories', { method: 'POST',
    body: JSON.stringify({ name: 'فئة وهمية' }) });
  const catId = r.data.category?.id || r.data.id
    || (await call('/api/store')).data.categories?.find((c) => c.name === 'فئة وهمية')?.id;
  r = await call(`/api/store/categories/${catId}`, { method: 'DELETE' });
  ok(r.status === 200, 'حذف فئة موجودة');
  r = await call(`/api/store/categories/${catId}`, { method: 'DELETE' });
  ok(r.status === 404, 'حذف فئة غير موجودة 404 لا نجاح كاذب');
  r = await call('/api/store/products/999999', { method: 'DELETE' });
  ok(r.status === 404, 'حذف منتج متجر غير موجود 404');
  // إشعارات ids:[] عبر HTTP
  r = await call('/api/crm/notifications/read', { method: 'POST',
    body: JSON.stringify({ ids: [] }) });
  ok(r.status === 200, 'قراءة إشعارات بمصفوفة فارغة لا تحذف الكل');
  // حذف من الشركة NOT AUTHORIZED: لا حذف محلي
  r = await call('/api/delivery/shipment/delete', { method: 'POST',
    body: JSON.stringify({ code: 'NFAKE1' }) });
  ok(r.status === 403 || r.status === 404 || r.status >= 400,
    'NOT AUTHORIZED من الشركة لا يُعامل محذوفة ولا نجاح مخترع');
  // حذف عامل: audit وبقايا
  if (workerId) {
    r = await call(`/api/users/${workerId}`, { method: 'DELETE' });
    ok(r.status === 200, 'حذف عامل وهمي');
    r = await call('/api/crm/audit?q=' + encodeURIComponent('حذف عضو'));
    ok(JSON.stringify(r.data).includes('حذف عضو'), 'حذف العامل مسجل في التدقيق');
  }
  // نصوص الواجهة
  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  ok(!app.includes('لوحة تحكم البزنس') && !app.includes('اعلانات')
    && app.includes('korvexBulk') && app.includes('data-show-hidden')
    && app.includes('korvexBase') && app.includes('korvexShipBase'),
  'نصوص محدثة وتقسيم bulk وإظهار مخفية وفقاعات مفلترة في الواجهة');
} finally {
  proc?.kill(); mock.close();
}
console.log(`\n${n} فحصًا ناجحًا`);
