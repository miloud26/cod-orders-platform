// v336: شحنة يدوية عند الشركة بلا ORD تُربط بهاتف+منتج وحيد لا لبس
// فيه فقط: تظهر للعامل صاحبها بإسنادها، تفاصيلها وحذفها له وللمدير،
// والحذف يحذف الطلبية نهائيًا لا يرجعها «مؤكدة» (v365). عند اللبس (طلبيتان نفس الهاتف+المنتج)
// لا ربط ولا إسناد خاطئ. وإشعارات العامل محصورة بطلبياته.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { encryptSecret } from '../src/auth.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3362, MOCK = 3363, BASE = `http://localhost:${PORT}`;
const SECRET = 'manual336-secret-0123456789abcdef0123456';
const tmp = mkdtempSync(join(tmpdir(), 'korvex-manual336-'));
const dbPath = join(tmp, 'main.db');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };

const SHIPS = {
  N704MAN336: { id: 901, recipientMobile: '0911111111' },
  N704AMB336: { id: 902, recipientMobile: '0922222222' },
};
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    if (query.includes('deleteShipment')) return res.end(JSON.stringify({ data: { deleteShipment: true } }));
    if (query.includes('shipment(code')) {
      const code = variables.code, ship = SHIPS[code];
      return res.end(JSON.stringify({ data: { shipment: ship ? {
        id: ship.id, code, refNumber: '', status: { code: 'PKR', name: 'طلب شحن' },
        deletable: true, cancellable: true, editable: true, trackingUrl: '',
        recipientName: 'زبون يدوي', recipientMobile: ship.recipientMobile, history: [],
      } : null } }));
    }
    return res.end(JSON.stringify({ data: {} }));
  });
});
await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));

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
  check('health v365', r.data.version >= 374, JSON.stringify(r.data));
  r = await call('/api/signup', { method: 'POST', body: {
    username: 'manual-admin-336', password: 'Admin-pass-336', fullName: 'مدير ربط' } });
  const admin = r.cookie;
  const mkWorker = async (username) => {
    const created = await call('/api/users', { method: 'POST', cookie: admin, body: {
      fullName: username, username, password: 'Worker-pass-336', role: 'confirmation' } });
    const login = await call('/api/login', { method: 'POST', body: { username, password: 'Worker-pass-336' } });
    return { id: created.data.user?.id || created.data.id, cookie: login.cookie };
  };
  const workerA = await mkWorker('manual-worker-a-336');
  const workerB = await mkWorker('manual-worker-b-336');

  const db = new DatabaseSync(dbPath);
  const set = db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  set.run('accuratessEndpoint', `http://127.0.0.1:${MOCK}/graphql`);
  set.run('accuratessUsername', 'fake-manual-user');
  set.run('accuratessPasswordEnc', encryptSecret(SECRET, 'fake-manual-password'));
  const now = new Date().toISOString();
  const insOrder = db.prepare(`INSERT INTO orders(id, dedupe_key, product, customer_name, phone,
    wilaya, commune, quantity, price, delevery, total, status, assigned_to_id, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  // 1: وحيدة هاتف+منتج مسندة للعامل A، مرفوعة يدويًا
  insOrder.run(1, 'manual336-1', 'منتج يدوي', 'زبون يدوي', '0911111111', 'طرابلس', 'طرابلس',
    1, 100, 15, 115, 'تم الرفع إلى شركة التوصيل يدويًا', workerA.id, now, now);
  // 2 و3: نفس الهاتف+المنتج = لبس، لا ربط
  insOrder.run(2, 'manual336-2', 'منتج ملتبس', 'زبون ملتبس', '0922222222', 'طرابلس', 'طرابلس',
    1, 100, 15, 115, 'مرفوعة لشركة التوصيل', workerA.id, now, now);
  insOrder.run(3, 'manual336-3', 'منتج ملتبس', 'زبون ملتبس', '0922222222', 'طرابلس', 'طرابلس',
    1, 100, 15, 115, 'مرفوعة لشركة التوصيل', workerB.id, now, now);
  const insShip = db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code,
    recipient_mobile, sheet_product_name, updated_at) VALUES(?,?,?,?,?,?)`);
  insShip.run('N704MAN336', '', 'PKR', '0911111111', 'منتج يدوي', now);
  insShip.run('N704AMB336', '', 'PKR', '0922222222', 'منتج ملتبس', now);
  db.close();

  // تظهر للعامل صاحبها مربوطة بإسنادها، ولا تظهر لغيره؛ الملتبسة لأحد
  r = await call('/api/bootstrap', { cookie: workerA.cookie });
  const manA = (r.data.companyShipments || []).find((x) => x.code === 'N704MAN336');
  check('اليدوية بلا ORD تظهر لصاحبها مربوطة بإسنادها',
    manA && Number(manA.order_id) === 1 && Number(manA.assigned_to_id) === Number(workerA.id),
    JSON.stringify(manA));
  check('الملتبسة لا تُربط ولا تظهر للعامل',
    !(r.data.companyShipments || []).some((x) => x.code === 'N704AMB336'));
  r = await call('/api/bootstrap', { cookie: workerB.cookie });
  check('اليدوية لا تظهر لعامل آخر',
    !(r.data.companyShipments || []).some((x) => x.code === 'N704MAN336'));

  // التفاصيل: صاحبها 200 وغيره 403
  r = await call('/api/delivery/shipment?code=N704MAN336', { cookie: workerB.cookie });
  check('تفاصيل اليدوية ممنوعة لغير صاحبها', r.status === 403, `status=${r.status}`);
  r = await call('/api/delivery/shipment?code=N704MAN336', { cookie: workerA.cookie });
  check('تفاصيل اليدوية لصاحبها', r.status === 200, `status=${r.status}`);

  // تغيير حالة الطلبية لا يصنع إشعارًا لأي عامل (v390)
  r = await call('/api/orders/1', { method: 'PATCH', cookie: admin, body: { status: 'مؤكدة' } });
  const notifA = await call('/api/crm/notifications', { cookie: workerA.cookie });
  const notifB = await call('/api/crm/notifications', { cookie: workerB.cookie });
  const hasOrder1 = (d) => (d.data.notifications || []).some((n) => String(n.body || '').includes('#1'));
  check('تغيير الحالة بلا إشعار لأي عامل (v390)', !hasOrder1(notifA) && !hasOrder1(notifB),
    `A=${hasOrder1(notifA)} B=${hasOrder1(notifB)}`);
  // إرجاعها مرفوعة يدويًا لفحص الحذف
  const db1 = new DatabaseSync(dbPath);
  db1.prepare("UPDATE orders SET status='تم الرفع إلى شركة التوصيل يدويًا' WHERE id=1").run();
  db1.close();

  // الحذف: غير صاحبها 403، والمدير يحذف نهائيًا
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: workerB.cookie,
    body: { code: 'N704MAN336' } });
  check('حذف اليدوية ممنوع لغير صاحبها', r.status === 403, `status=${r.status}`);
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: workerA.cookie,
    body: { code: 'N704MAN336' } });
  check('صاحبها ممنوع من حذف اليدوية v342', r.status === 403, `status=${r.status}`);
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704MAN336' } });
  check('المدير يحذف اليدوية نهائيًا لا مؤكدة',
    r.status === 200 && Number(r.data.orderId) === 1 && r.data.orderDeleted === true && r.data.orderStatus === null,
    `status=${r.status} ${JSON.stringify(r.data)}`);

  // الملتبسة: حذف المدير لا ينسبها لأي طلبية ولا يغيّر حالتيهما
  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704AMB336' } });
  const db2 = new DatabaseSync(dbPath);
  const amb = db2.prepare('SELECT id, status FROM orders WHERE id IN (2,3) ORDER BY id').all();
  const order1 = db2.prepare('SELECT status FROM orders WHERE id=1').get();
  db2.close();
  check('اللبس: لا ربط ولا تغيير حالة عند الحذف',
    r.status === 200 && !r.data.orderId
      && amb.every((o) => o.status === 'مرفوعة لشركة التوصيل')
      && !order1,
    `status=${r.status} ${JSON.stringify(r.data)} ${JSON.stringify(amb)}`);
} finally {
  server.kill('SIGTERM');
  mock.close();
}
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص الربط اليدوي v336 ناجحة');
process.exit(failures ? 1 : 0);
