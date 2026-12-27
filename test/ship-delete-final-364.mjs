// v365 (ميلود 2026-12-27): حذف الطلبية فعليًا من شركة التوصيل عبر
// الزر مباشرة، لا رجوع إلى «مؤكدة»، وعند محوها من الشركة لا تظهر
// مجددًا. حتى لو رجع جلب الشحنة NOT AUTHORIZED، يُرسل deleteShipment
// بالمعرف الرقمي المحفوظ محليًا؛ وبعد نجاحه تُحذف الطلبية نهائيًا
// بشواهد تمنع عودتها من الشيت والمزامنة.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { encryptSecret } from '../src/auth.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3264, MOCK = 3265, BASE = `http://localhost:${PORT}`;
const SECRET = 'final365-secret-0123456789abcdef0123456';
const tmp = mkdtempSync(join(tmpdir(), 'korvex-final365-'));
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
      // جلب الشحنة يرجع NOT AUTHORIZED رغم وجودها عند الشركة
      return res.end(JSON.stringify({ errors: [{ message: 'NOT AUTHORIZED' }] }));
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
    username: 'final-admin-365', password: 'Admin-pass-365', fullName: 'مدير نهائي' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);

  const db = new DatabaseSync(dbPath);
  const set = db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  set.run('accuratessEndpoint', `http://127.0.0.1:${MOCK}/graphql`);
  set.run('accuratessUsername', 'fake-final-user');
  set.run('accuratessPasswordEnc', encryptSecret(SECRET, 'fake-final-password'));
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO orders(id, dedupe_key, product, customer_name, phone, wilaya, commune,
    quantity, price, delevery, total, status, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(1, 'final365-1', 'حامل تجفيف الملابس', 'وادي', '0930711726', 'طرابلس', 'طريق المطار',
      1, 299, 15, 314, 'مرفوعة لشركة التوصيل', now, now);
  db.prepare(`INSERT INTO shipments(order_id, code, ref_number, status_code, raw_json, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?)`).run(1, 'N704FINAL365', 'ORD-1', 'PKR', '{"id":777}', now, now);
  db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, raw_json, updated_at)
    VALUES(?,?,?,?,?)`).run('N704FINAL365', 'ORD-1', 'PKR', '{"id":777}', now);
  db.close();

  r = await call('/api/delivery/shipment/delete', { method: 'POST', cookie: admin,
    body: { code: 'N704FINAL365' } });
  check('الحذف الفعلي أُرسل للشركة بالمعرف المحفوظ رغم NOT AUTHORIZED في الجلب',
    r.status === 200 && r.data.ok === true && deletedIds.join() === '777'
      && r.data.alreadyDeleted === false && r.data.orderDeleted === true
      && r.data.orderStatus === null && /لن تظهر مجددًا/.test(r.data.message || ''),
    `status=${r.status} ${JSON.stringify(r.data)} deleted=${deletedIds}`);

  const db2 = new DatabaseSync(dbPath);
  const order = db2.prepare('SELECT id FROM orders WHERE id=1').get();
  const shipLeft = db2.prepare(`SELECT (SELECT COUNT(*) FROM shipments WHERE code='N704FINAL365')
    + (SELECT COUNT(*) FROM company_shipments WHERE code='N704FINAL365') AS c`).get();
  const shipTomb = db2.prepare(
    "SELECT code FROM deleted_company_shipments WHERE code='N704FINAL365'").get();
  const orderTomb = db2.prepare(
    "SELECT dedupe_key FROM deleted_orders WHERE dedupe_key='final365-1'").get();
  db2.close();
  check('لا طلبية ولا شحنة ولا رجوع مؤكدة، وشاهدا عدم العودة موجودان',
    !order && shipLeft.c === 0 && shipTomb && orderTomb,
    JSON.stringify({ order, shipLeft, shipTomb, orderTomb }));

  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
  check('الواجهة تؤكد الحذف النهائي والمزامنة تتخطى المحذوفة',
    app.includes('لن ترجع مؤكدة ولن تظهر مجددًا')
      && serverJs.includes('deleted_company_shipments WHERE code=?'));
} finally {
  server.kill('SIGTERM');
  mock.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} فشل` : '\nكل فحوص v365 ناجحة');
process.exit(failures ? 1 : 0);
