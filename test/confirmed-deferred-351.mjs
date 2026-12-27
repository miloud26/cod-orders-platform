// v351: حالة «مؤكدة مؤجلة» — مؤكدة رفعها مؤجل لموعد يُختار في
// بوب أب ويُخزن في قاعدة البيانات، وعند وصول الموعد إشعار داخل
// المنصة عند فتحها وأنيميشن خفيف على الحالة ما دامت مستحقة،
// ويختفي عند رفعها إن لم تبقَ أخرى مستحقة.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { canonicalStatus, isConfirmedStatus, MANUAL_ORDER_STATUSES } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3511, BASE = `http://localhost:${PORT}`;
const SECRET = 'deferred351-secret-0123456789abcdef012345';
const tmp = mkdtempSync(join(tmpdir(), 'korvex-deferred351-'));
const dbPath = join(tmp, 'main.db');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };

check('الحالة مستقلة لا تُطوى في مؤكدة', canonicalStatus('مؤكدة مؤجلة') === 'مؤكدة مؤجلة'
  && canonicalStatus('مؤكد مؤجل') === 'مؤكدة مؤجلة');
check('مؤكدة مؤجلة تُحسب مؤكدة', isConfirmedStatus('مؤكدة مؤجلة') === true);
check('قابلة للتعيين يدويًا', MANUAL_ORDER_STATUSES.includes('مؤكدة مؤجلة'));

const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
check('بوب أب موعد الرفع عند تغيير الحالة', app.includes('askDeferredUploadAt')
  && app.includes('id="deferred-upload-at"') && app.includes('متى يجب رفعها إلى شركة التوصيل'));
check('إشعار عند فتح المنصة للمستحقة', app.includes('showDeferredDueBanners()')
  && app.includes('حان وقت رفع طلبية مؤكدة مؤجلة'));
check('أنيميشن خفيف على فقاعة الحالة المستحقة', app.includes("value === 'مؤكدة مؤجلة' && deferredDueCount")
  && css.includes('@keyframes deferredDuePulse') && css.includes('.deferred-due-pulse'));
check('فقاعة مؤكدة مؤجلة في شريط الحالات', app.includes("'مؤكدة','مؤكدة مؤجلة',"));

async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
const server = spawn('node', ['server.js'], { cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: dbPath, APP_SECRET: SECRET, ALLOW_PRIVATE_INTEGRATION_URLS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  check('health v363', r.data.version === 363, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'deferred-admin-351', password: 'Admin-pass-351', fullName: 'مدير مؤجلة' } });
  const admin = r.cookie;
  const db = new DatabaseSync(dbPath);
  const now = new Date().toISOString();
  const ins = db.prepare(`INSERT INTO orders(id, dedupe_key, product, customer_name, phone,
    wilaya, commune, quantity, price, delevery, total, status, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  ins.run(1, 'def351-1', 'منتج', 'زبون أول', '0911111111', 'طرابلس', 'طريق المطار', 1, 100, 15, 115, 'مؤكدة', now, now);
  ins.run(2, 'def351-2', 'منتج', 'زبون ثانٍ', '0922222222', 'طرابلس', 'طريق المطار', 1, 100, 15, 115, '', now, now);
  db.close();

  // بلا موعد لا تُحفظ مؤكدة مؤجلة
  r = await call('/api/orders/1', { method: 'PATCH', cookie: admin, body: { status: 'مؤكدة مؤجلة' } });
  check('مؤكدة مؤجلة بلا موعد مرفوضة', r.status === 400, `status=${r.status}`);

  const future = new Date(Date.now() + 864e5).toISOString();
  r = await call('/api/orders/1', { method: 'PATCH', cookie: admin,
    body: { status: 'مؤكدة مؤجلة', deferred_upload_at: future } });
  check('تُحفظ بالحالة والموعد في القاعدة', r.status === 200
    && r.data.order.status === 'مؤكدة مؤجلة'
    && r.data.order.deferred_upload_at === future,
    `status=${r.status} ${JSON.stringify(r.data.order)}`);
  check('تاريخ التأكيد لا يضيع بالتأجيل', !!r.data.order.confirmed_at);

  // موعد مضى = مستحقة: إشعار داخل المنصة عند فتحها (bootstrap)
  const past = new Date(Date.now() - 36e5).toISOString();
  r = await call('/api/orders/2', { method: 'PATCH', cookie: admin,
    body: { status: 'مؤكدة مؤجلة', deferred_upload_at: past } });
  check('ثانية مؤكدة مؤجلة بموعد مضى', r.status === 200
    && r.data.order.status === 'مؤكدة مؤجلة' && !!r.data.order.confirmed_at);
  r = await call('/api/bootstrap', { cookie: admin });
  const notifs = (r.data.notifications || []).filter((n) => n.type === 'deferred_due');
  check('إشعار استحقاق عند فتح المنصة', notifs.length === 1
    && String(notifs[0].body || '').includes('#2'), JSON.stringify(notifs));
  check('الموعد يصل الواجهة للأنيميشن', (r.data.orders || [])
    .some((o) => o.id === 2 && o.deferred_upload_at === past));
  check('الحالة في قائمة حالات الواجهة', (r.data.statuses || []).includes('مؤكدة مؤجلة'));

  // الخروج من الحالة يمسح الموعد
  r = await call('/api/orders/1', { method: 'PATCH', cookie: admin, body: { status: 'مؤكدة' } });
  check('الرجوع لمؤكدة يمسح موعد التأجيل', r.status === 200
    && !r.data.order.deferred_upload_at, JSON.stringify(r.data.order));

  // جماعي بلا موعد مرفوض، وبموعد يُحفظ للكل
  r = await call('/api/orders/bulk-status', { method: 'POST', cookie: admin,
    body: { orderIds: [1], status: 'مؤكدة مؤجلة' } });
  check('جماعي بلا موعد مرفوض', r.status === 400, `status=${r.status}`);
  r = await call('/api/orders/bulk-status', { method: 'POST', cookie: admin,
    body: { orderIds: [1], status: 'مؤكدة مؤجلة', deferred_upload_at: future } });
  check('جماعي بموعد يُحفظ', r.status === 200 && r.data.count === 1, JSON.stringify(r.data));
} finally {
  server.kill('SIGTERM');
}
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص مؤكدة مؤجلة v351 ناجحة');
process.exit(failures ? 1 : 0);
