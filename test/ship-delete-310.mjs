// v310/v365: زر أحمر أمام التتبع لحذف الطلبية من شركة التوصيل
// فعليًا مباشرة (للمدير فقط، بتأكيد). الشركة هي الحكم:
// deletable=false يعني لا حذف يُرسل، والحذف الناجح عند الشركة
// يحذف الطلبية نهائيًا من KORVEX — لا رجوع «مؤكدة» ولا ظهور مجددًا.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { encryptSecret } from '../src/auth.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3252, MOCK = 3253, BASE = `http://localhost:${PORT}`;
const SECRET = 'delete310-secret-0123456789abcdef012345';
const tmp = mkdtempSync(join(tmpdir(), 'korvex-delete310-'));
const dbPath = join(tmp, 'main.db');
let failures = 0;
const check = (n, c, x = '') => {
  console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`);
  if (!c) failures++;
};

const deletedIds = [];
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
      deletedIds.push(variables.id);
      return res.end(JSON.stringify({ data: { deleteShipment: true } }));
    }
    if (query.includes('shipment(code')) {
      const code = variables.code;
      const locked = code === 'N704LOCKED310';
      return res.end(JSON.stringify({ data: { shipment: {
        id: locked ? 222 : 111, code, refNumber: locked ? 'ORD-2' : 'ORD-1',
        status: { code: locked ? 'OTD' : 'PKR', name: locked ? 'خارجة للتوصيل' : 'طلب شحن' },
        deletable: !locked, cancellable: !locked, editable: !locked,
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
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  check('health v365', r.data.version === 365, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'delete-admin-310', password: 'Admin-pass-310', fullName: 'مدير حذف' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);

  const db = new DatabaseSync(dbPath);
  const set = db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  set.run('accuratessEndpoint', `http://127.0.0.1:${MOCK}/graphql`);
  set.run('accuratessUsername', 'fake-delete-user');
  set.run('accuratessPasswordEnc', encryptSecret(SECRET, 'fake-delete-password'));
  const now = new Date().toISOString();
  for (const [id, code] of [[1, 'N704DEL310'], [2, 'N704LOCKED310']]) {
    db.prepare(`INSERT INTO orders(id, dedupe_key, product, customer_name, phone, wilaya, commune,
      quantity, price, delevery, total, status, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, `delete310-${id}`, 'حامل تجفيف الملابس', 'وادي', '0930711726', 'طرابلس', 'طريق المطار',
        1, 299, 15, 314, 'مرفوعة لشركة التوصيل', now, now);
    db.prepare(`INSERT INTO shipments(order_id, code, ref_number, status_code, created_at, updated_at)
      VALUES(?,?,?,?,?,?)`).run(id, code, `ORD-${id}`, 'PKR', now, now);
    db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, updated_at)
      VALUES(?,?,?,?)`).run(code, `ORD-${id}`, 'PKR', now);
  }
  db.close();

  // ميلود: التحديثات في حسابات العمال أيضًا — العامل صاحب الطلبية
  // الحالي يحذف شحنتها، وغيره والسابق بعد إعادة الإسناد ممنوعان.
  const mkWorker = async (username) => {
    const created = await call('/api/users', { method: 'POST', cookie: admin, body: {
      fullName: username, username, password: 'Worker-pass-310', role: 'confirmation' } });
    const login = await call('/api/login', { method: 'POST', body: {
      username, password: 'Worker-pass-310' } });
    return { id: created.data.user?.id || created.data.id, cookie: login.cookie };
  };
  const workerA = await mkWorker('delete-worker-a-310');
  const workerB = await mkWorker('delete-worker-b-310');
  // إسناد الطلبية 1 للعامل A: B ممنوع
  r = await call('/api/orders/1/assign', { method: 'POST', cookie: admin,
    body: { workerId: workerA.id } });
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: workerB.cookie,
    body: { code: 'N704DEL310' } });
  check('عامل غير صاحب الطلبية ممنوع من الحذف', r.status === 403 && deletedIds.length === 0,
    `status=${r.status} deleted=${deletedIds}`);
  // إعادة الإسناد إلى B: السابق A ممنوع رغم تاريخه معها
  r = await call('/api/orders/1/assign', { method: 'POST', cookie: admin,
    body: { workerId: workerB.id } });
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: workerA.cookie,
    body: { code: 'N704DEL310' } });
  check('العامل السابق بعد إعادة الإسناد ممنوع من الحذف', r.status === 403 && deletedIds.length === 0,
    `status=${r.status} deleted=${deletedIds}`);

  // deletable=false: لا حذف يُرسل والرسالة بحالة الشحنة
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704LOCKED310' } });
  check('شحنة غير قابلة للحذف عند الشركة تُرفض بلا إرسال حذف',
    r.status === 400 && deletedIds.length === 0 && /خارجة للتوصيل/.test(r.data.error || ''),
    `status=${r.status} ${JSON.stringify(r.data)}`);

  // حذف ناجح: الشركة تحذف بالمعرف الرقمي، والطلبية تُحذف نهائيًا
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: workerB.cookie,
    body: { code: 'N704DEL310' } });
  check('العامل صاحب الطلبية ممنوع من الحذف v342', r.status === 403 && deletedIds.length === 0,
    `status=${r.status} deleted=${deletedIds}`);
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704DEL310' } });
  check('المدير يحذف من الشركة بالمعرف الرقمي',
    r.status === 200 && r.data.ok === true && deletedIds.join() === '111'
      && r.data.orderId === 1 && r.data.orderDeleted === true && r.data.orderStatus === null,
    `status=${r.status} ${JSON.stringify(r.data)} deleted=${deletedIds}`);
  const db2 = new DatabaseSync(dbPath);
  const order = db2.prepare('SELECT status FROM orders WHERE id=1').get();
  const tomb = db2.prepare("SELECT code FROM deleted_company_shipments WHERE code='N704DEL310'").get();
  const left = db2.prepare(`SELECT (SELECT COUNT(*) FROM shipments WHERE code='N704DEL310')
    + (SELECT COUNT(*) FROM company_shipments WHERE code='N704DEL310') AS c`).get();
  const lockedLeft = db2.prepare(
    "SELECT COUNT(*) c FROM company_shipments WHERE code='N704LOCKED310'").get();
  db2.close();
  check('الطلبية حُذفت نهائيًا لا مؤكدة، والنسخ المحلية حُذفت بشاهد، والمقفلة بقيت',
    !order && tomb && left.c === 0 && lockedLeft.c === 1,
    JSON.stringify({ order, tomb, left, lockedLeft }));

  // الواجهة: زر أحمر أمام التتبع مع تأكيد قبل الحذف
  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
  check('زر حذف أحمر أمام التتبع مع تأكيد في الواجهة',
    app.includes('delete-ship-btn') && app.includes('data-delete-ship')
      && app.includes('حذف من الشركة')
      && app.includes("confirmPopup(`حذف الشحنة")
      && app.includes("'/api/delivery/shipment/delete'")
      && /\.delete-ship-btn\{[^}]*background:#DC2626/.test(css));
} finally {
  server.kill('SIGTERM');
  mock.close();
}
console.log(failures ? `\n${failures} فشل` : '\nكل فحوص v310 ناجحة');
process.exit(failures ? 1 : 0);
