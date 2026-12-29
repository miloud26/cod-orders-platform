// v442: (1) طلبيتان شبحيتان في السايد بار لا توجد في الخادم،
// وحذف يقول «غير موجودة عند الخادم» لكنها تبقى معروضة.
// (2) اسم عامل التأكيد فقط تحت رقم الطلبية، والضغط يفتح بوب تغيير العامل.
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

// --- اسم العامل فقط تحت الرقم + بوب تغيير ---
ok(app.includes('korvexWorkerNameOnly'), 'اسم العامل فقط بلا CONF ولا نشط ولا username');
ok(!app.includes('korvexWorkerLabel(o, t)') && !app.includes('korvexWorkerLabel(n, t)'),
  'الصف لا يعرض التسمية الكاملة للعامل');
ok(app.includes('تغيير العامل'), 'بوب الضغط على الاسم عنوانه تغيير العامل');
ok(!app.includes('}</div>${Ne(e, n)}</td>') && app.includes('Ne(e, n)}</div></div>'),
  'الاسم تحت رقم الطلبية لا في خلية الزبون/المنتج');

// --- الأشباح: لا استعادة قائمة أقدم فوق حقيقة خادم كاملة ---
ok(app.includes('korvexGoneOrders'), 'قائمة محذوفة/مفقودة عند الخادم تُصفّى من كل جلب');
ok(app.includes('n.ordersPage?.hasMore') && app.includes('korvexPrevOrders.length <= (n.ordersPage?.total'),
  'استعادة القائمة الكاملة فقط عند اقتطاع الخادم وبحد مجموعه');
ok((app.match(/korvexGoneOrders\.add/g) || []).length >= 2,
  'الحذف النهائي والافتراضي يسجلان المفقودة حتى لا تعود من جلب قديم');

const PORT = 3418, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-ghost442-'));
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
const sidebarCount = (orders) => orders.filter((e) => !e.hidden_from_table).length;
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 't.db'), APP_SECRET: 'ghost442-test-secret-0123456789',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('admin', '/api/setup', { method: 'POST', body: JSON.stringify({
    fullName: 'مدير وهمي', username: 'boss442', password: 'BossPass123' }) });
  ok(r.status === 201, 'مدير وهمي');
  const csv = 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
    + '2026-12-29,منتج وهمي,زبون أول,0912345678,طرابلس,طريق المطار,1,,100,15,115,\n'
    + '2026-12-29,منتج وهمي,زبون ثان,0912345679,طرابلس,طريق المطار,1,,100,15,115,';
  r = await call('admin', '/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  ok(r.data.inserted === 2, 'طلبيتان وهميتان');
  r = await call('admin', '/api/bootstrap');
  const ids = r.data.orders.map((o) => o.id);
  ok(r.data.ordersPage.total === 2 && sidebarCount(r.data.orders) === 2,
    `قبل الحذف: خادم=${r.data.ordersPage.total} سايدبار=${sidebarCount(r.data.orders)} جدول=${r.data.orders.length}`);
  r = await call('admin', '/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: ids }) });
  ok(r.data.count === 2 && !r.data.missingIds.length, 'حُذفت الطلبيتان من الخادم');
  r = await call('admin', '/api/bootstrap');
  ok(r.data.ordersPage.total === 0 && sidebarCount(r.data.orders) === 0 && r.data.orders.length === 0,
    'بعد الحذف: خادم=0 سايدبار=0 جدول=0');
  // الحذف الثاني لنسخة قديمة معروضة: الخادم يقول غير موجودة
  r = await call('admin', '/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: ids }) });
  ok(r.data.count === 0 && r.data.missingIds.length === 2,
    'حذف النسخة القديمة يرد: غير موجودة عند الخادم (وهي التي كانت تبقى معروضة)');
  r = await call('admin', '/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: ids, hidden: true }) });
  ok(r.data.missingIds.length === 2, 'الحذف الافتراضي للقديمة يرد أيضًا غير موجودة');
} finally { proc?.kill(); }
console.log(`\n✅ ghost-orders-442: ${n} فحص ناجح`);
