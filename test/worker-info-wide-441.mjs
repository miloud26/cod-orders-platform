// v447: معلومات عامل التأكيد كاملة وفي المكان الأوسع (خلية
// الزبون/المنتج وخلية المستلم/المنتج)، لا مضغوطة تحت الرقم/الإجراءات.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
ok(app.includes('korvexWorkerNameOnly') && app.includes('assigned_worker') && app.includes('تغيير العامل'),
  'الواجهة تعرض اسم العامل فقط والضغط يفتح بوب تغيير العامل');
ok(app.includes('Ne(e, n)}</div></div>') && !app.includes('}</div>${Ne(e, n)}</td>'),
  'اسم العامل تحت رقم الطلبية لا في خلية الزبون');
ok(css.includes('.dorvilo-sel-wrap .assign-box'),
  'تنسيق الاسم تحت الرقم وبوب التغيير');

const PORT = 3417, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-worker441-'));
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
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 't.db'), APP_SECRET: 'worker441-test-secret-0123456789',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('admin', '/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'مدير وهمي', username: 'boss441', password: 'BossPass123' }) });
  ok(r.status === 201, 'مدير وهمي');
  r = await call('admin', '/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'Sara', username: 'sara441', password: 'SaraPass123', role: 'confirmation' }) });
  ok(r.status === 201 && /^CONF-/.test(r.data.user.personCode), 'عاملة تأكيد Sara بمعرف');
  const sara = r.data.user;
  const csv = 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
    + '2026-12-29,منتج وهمي,زبون وهمي,0912345678,طرابلس,طريق المطار,1,,100,15,115,';
  r = await call('admin', '/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  ok(r.data.inserted === 1, 'طلبية وهمية واحدة');
  r = await call('admin', '/api/bootstrap');
  const order = r.data.orders[0];
  ok(order.assigned_to_id === sara.id, 'الطلبية مسندة إلى Sara');
  ok(order.assigned_worker?.fullName === 'Sara'
    && order.assigned_worker?.username === 'sara441'
    && order.assigned_worker?.personCode === sara.personCode
    && order.assigned_worker?.active === true,
  `معلومات العاملة كاملة على الطلبية (${JSON.stringify(order.assigned_worker)})`);
  ok((r.data.workers || []).some((w) => w.id === sara.id && w.username === 'sara441'),
    'قائمة العمال عند المدير فيها Sara');

  // شحنة شركة مرتبطة بالطلبية: معلومات العاملة تصل معها أيضًا
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(tmp, 't.db'));
  const cols = db.prepare('PRAGMA table_info(company_shipments)').all().map((c) => c.name);
  const vals = { code: 'N7040879', ref_number: `ORD-${order.id}`, recipient_name: 'زبون وهمي',
    recipient_mobile: '0912345678', status_code: 'OTD', status_name: 'قيد التوصيل',
    company_created_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  const use = Object.keys(vals).filter((c) => cols.includes(c));
  db.prepare(`INSERT INTO company_shipments(${use.join(',')}) VALUES(${use.map(() => '?').join(',')})`)
    .run(...use.map((c) => vals[c]));
  db.close();
  r = await call('admin', '/api/bootstrap');
  const ship = (r.data.companyShipments || []).find((x) => x.code === 'N7040879');
  ok(ship?.assigned_worker?.fullName === 'Sara' && ship?.assigned_to_id === sara.id,
    `معلومات العاملة على الشحنة (${JSON.stringify(ship?.assigned_worker)})`);

  r = await call('sara', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'sara441', password: 'SaraPass123' }) });
  ok(r.status === 200, 'دخول العاملة');
  r = await call('sara', '/api/bootstrap');
  ok(r.data.orders[0]?.assigned_worker?.fullName === 'Sara'
    && (r.data.workers || []).some((w) => w.id === sara.id),
  'العاملة ترى معلوماتها وطلبيتها');
  ok((r.data.companyShipments || []).some((x) => x.assigned_worker?.id === sara.id),
    'العاملة ترى معلوماتها على الشحنة');
} finally { proc?.kill(); }
console.log(`\n✅ worker-info-wide-441: ${n} فحص ناجح`);
