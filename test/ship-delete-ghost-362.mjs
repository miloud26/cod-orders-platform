// v362/v365: شحنة حُذفت عند شركة التوصيل فعليًا وبقيت نسختها في
// KORVEX: جلبها يرجع NOT AUTHORIZED. الآن تُحذف من KORVEX نهائيًا
// مع طلبيتها — لا رجوع «مؤكدة» ولا ظهور مجددًا (ميلود 2026-12-27).
// وإن بقيت عند الشركة ورفض الحذف NOT AUTHORIZED لا يُحذف شيء محليًا
// وتظهر رسالة عربية واضحة بدل NOT AUTHORIZED الخام.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { encryptSecret } from '../src/auth.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3262, MOCK = 3263, BASE = `http://localhost:${PORT}`;
const SECRET = 'ghost362-secret-0123456789abcdef0123456';
const tmp = mkdtempSync(join(ROOT, '.tmp-ghost362-'));
const dbPath = join(tmp, 'main.db');
let failures = 0;
const check = (n, c, x = '') => {
  console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`);
  if (!c) failures++;
};

const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) {
      return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    }
    if (query.includes('deleteShipment')) {
      // حساب بلا صلاحية حذف عبر API
      return res.end(JSON.stringify({ errors: [{ message: 'NOT AUTHORIZED' }] }));
    }
    if (query.includes('shipment(code')) {
      const code = variables.code;
      if (code === 'N704GHOST362') { // محذوفة عند الشركة: NOT AUTHORIZED
        return res.end(JSON.stringify({ errors: [{ message: 'NOT AUTHORIZED' }] }));
      }
      if (code === 'N704GONE362') { // محذوفة: لا شيء يرجع
        return res.end(JSON.stringify({ data: { shipment: null } }));
      }
      // N704STILL362 موجودة وقابلة للحذف ظاهريًا لكن الحذف مرفوض
      return res.end(JSON.stringify({ data: { shipment: {
        id: 362, code, refNumber: 'ORD-3',
        status: { code: 'PKR', name: 'طلب شحن' },
        deletable: true, cancellable: true, editable: true,
        trackingUrl: '', recipientName: 'وادي', recipientMobile: '0930711726',
      } } }));
    }
    return res.end(JSON.stringify({ data: {} }));
  });
});
await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));

async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  const setCookie = r.headers.get('set-cookie') || '';
  return { status: r.status, data, cookie: setCookie.split(';')[0] || cookie };
}

const server = spawn('node', ['server.js'], { cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: dbPath, APP_SECRET: SECRET, ALLOW_PRIVATE_INTEGRATION_URLS: '1' },
  stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 300; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  check('health v365', r.data.version === 365, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'ghost-admin-362', password: 'Admin-pass-362', fullName: 'مدير شبح' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);

  const db = new DatabaseSync(dbPath);
  const set = db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  set.run('accuratessEndpoint', `http://127.0.0.1:${MOCK}/graphql`);
  set.run('accuratessUsername', 'fake-ghost-user');
  set.run('accuratessPasswordEnc', encryptSecret(SECRET, 'fake-ghost-password'));
  const now = new Date().toISOString();
  for (const [id, code] of [[1, 'N704GHOST362'], [2, 'N704GONE362'], [3, 'N704STILL362']]) {
    db.prepare(`INSERT INTO orders(id, dedupe_key, product, customer_name, phone, wilaya, commune,
      quantity, price, delevery, total, status, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, `ghost362-${id}`, 'حامل تجفيف الملابس', 'وادي', '0930711726', 'طرابلس', 'طريق المطار',
        1, 299, 15, 314, 'مرفوعة لشركة التوصيل', now, now);
    db.prepare(`INSERT INTO shipments(order_id, code, ref_number, status_code, created_at, updated_at)
      VALUES(?,?,?,?,?,?)`).run(id, code, `ORD-${id}`, 'PKR', now, now);
    db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, updated_at)
      VALUES(?,?,?,?)`).run(code, `ORD-${id}`, 'PKR', now);
  }
  db.close();

  // الشبح: NOT AUTHORIZED عند الشركة + نسخة محلية = تنظيف محلي ونجاح
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704GHOST362' } });
  check('محذوفة عند الشركة (NOT AUTHORIZED) تُحذف من KORVEX نهائيًا',
    r.status === 200 && r.data.ok === true && r.data.alreadyDeleted === true
      && r.data.orderId === 1 && r.data.orderDeleted === true
      && /محذوفة عند شركة التوصيل أصلًا/.test(r.data.message || '')
      && /لن تظهر مجددًا/.test(r.data.message || ''),
    `status=${r.status} ${JSON.stringify(r.data)}`);

  // المحذوفة التي لا يرجع عنها شيء: نفس التنظيف
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704GONE362' } });
  check('محذوفة عند الشركة (لا تفاصيل) تُحذف من KORVEX',
    r.status === 200 && r.data.alreadyDeleted === true && r.data.orderId === 2,
    `status=${r.status} ${JSON.stringify(r.data)}`);

  // بلا نسخة محلية وبلا وجود عند الشركة: 404 لا حذف مخترع
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704GHOST362' } });
  check('إعادة الحذف بعد التنظيف لا تخترع نجاحًا',
    r.status !== 200, `status=${r.status} ${JSON.stringify(r.data)}`);

  // موجودة عند الشركة والحذف NOT AUTHORIZED: تبقى محليًا ورسالة واضحة
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704STILL362' } });
  check('موجودة عند الشركة وبلا صلاحية حذف: رسالة عربية واضحة لا NOT AUTHORIZED خام',
    r.status === 403 && /رفضت حذف/.test(r.data.error || '')
      && /صلاحية الحذف ناقصة/.test(r.data.error || ''),
    `status=${r.status} ${JSON.stringify(r.data)}`);

  const db2 = new DatabaseSync(dbPath);
  const statuses = db2.prepare('SELECT id, status FROM orders ORDER BY id').all();
  const left = db2.prepare('SELECT code FROM company_shipments ORDER BY code').all()
    .map((x) => x.code);
  const leftLocal = db2.prepare('SELECT code FROM shipments ORDER BY code').all()
    .map((x) => x.code);
  db2.close();
  check('الشبحان حُذفا مع طلبيتيهما نهائيًا لا مؤكدة، والموجودة بقيت',
    statuses.length === 1 && statuses[0].id === 3
      && statuses[0].status === 'مرفوعة لشركة التوصيل'
      && left.join() === 'N704STILL362' && leftLocal.join() === 'N704STILL362',
    JSON.stringify({ statuses, left, leftLocal }));
} finally {
  server.kill('SIGTERM');
  mock.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} فشل` : '\nكل فحوص v362 ناجحة');
process.exit(failures ? 1 : 0);
