// v348: السعر في الجدول زر يفتح بوب أب بسيطًا (مدير وعامل على
// طلبياته)، تغيير الكمية يحسب سعر المنتج الجديد فورًا ويحفظه،
// والرفع يرسل النهائي (منتج + شحن المنطقة) INCLD شامل الشحن،
// والوصف ينتهي بـ«- كمية x<كمية الجدول>».
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { encryptSecret } from '../src/auth.js';
import { buildShipmentInputs } from '../src/products.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3481, MOCK = 3482, BASE = `http://localhost:${PORT}`;
const SECRET = 'price348-secret-0123456789abcdef012345678';
const tmp = mkdtempSync(join(tmpdir(), 'korvex-price348-'));
const dbPath = join(tmp, 'main.db');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };

// وحدة الحمولة: النهائي في المحاولتين والوصف بكمية الجدول
const inputs = buildShipmentInputs({
  serviceId: 1, recipientZoneId: 1, recipientSubzoneId: 22,
  recipientName: 'زبون', recipientMobile: '0911111111',
  recipientAddress: 'طريق المطار - طرابلس', refNumber: 'ORD-1',
  priceTypeCode: 'INCLD', paymentTypeCode: 'COLC', typeCode: 'FDP',
  description: 'منتج سعر', notes: 'اتصل قبل الوصول',
}, { sku: '348', variantName: 'أحمر', productPrice: 330, shipmentPrice: 345, quantity: 3, weight: 1 });
check('حمولة SKU: النهائي 345 INCLD والوصف بكمية x3',
  inputs.withSku.priceTypeCode === 'INCLD'
    && inputs.withSku.shipmentProducts[0].price === 345
    && inputs.withSku.shipmentProducts[0].quantity === 3
    && inputs.withSku.description === 'منتج سعر — أحمر - كمية x3'
    && inputs.withSku.notes === 'اتصل قبل الوصول',
  JSON.stringify(inputs.withSku));
check('حمولة الرجوع: price النهائي 345 والوصف نفسه',
  inputs.fallback.price === 345 && inputs.fallback.priceTypeCode === 'INCLD'
    && inputs.fallback.description === 'منتج سعر — أحمر - كمية x3',
  JSON.stringify(inputs.fallback));

const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
check('السعر زر بوب أب لا خانة مباشرة، للمدير والعامل',
  app.includes('class="cell-main price-edit-btn"')
    && app.includes("id=\"price-edit-input\"")
    && !app.includes('class="price-inp"'));

const createInputs = [];
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    if (query.includes('listShippingServicesDropdown')) {
      return res.end(JSON.stringify({ data: { listShippingServicesDropdown: [{ id: 1, name: 'شحن عادى' }] } }));
    }
    if (query.includes('calculateShipmentFees')) {
      return res.end(JSON.stringify({ data: { calculateShipmentFees:
        { amount: 15, delivery: 15, weight: 0, collection: 0, post: 0, tax: 0, return: 0, total: 15 } } }));
    }
    if (query.includes('saveShipment')) {
      createInputs.push(variables.input);
      return res.end(JSON.stringify({ data: { saveShipment:
        { id: 3480, code: 'N704348', trackingUrl: '', status: { code: 'PKR', name: 'طلب شحن' } } } }));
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
  check('health v352', r.data.version === 352, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'price-admin-348', password: 'Admin-pass-348', fullName: 'مدير سعر' } });
  const admin = r.cookie;
  const mkWorker = async (username) => {
    const created = await call('/api/users', { method: 'POST', cookie: admin, body: {
      fullName: username, username, password: 'Worker-pass-348', role: 'confirmation' } });
    const login = await call('/api/login', { method: 'POST', body: { username, password: 'Worker-pass-348' } });
    return { id: created.data.user?.id || created.data.id, cookie: login.cookie };
  };
  const workerA = await mkWorker('price-worker-a-348');
  const workerB = await mkWorker('price-worker-b-348');
  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'منتج سعر', variants: [{ variant_name: 'أحمر', sku: '348' }] } });
  const variant = r.data.product.variants[0];

  const db = new DatabaseSync(dbPath);
  const set = db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  set.run('accuratessEndpoint', `http://127.0.0.1:${MOCK}/graphql`);
  set.run('accuratessUsername', 'fake-price-user');
  set.run('accuratessPasswordEnc', encryptSecret(SECRET, 'fake-price-password'));
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO orders(id, dedupe_key, product, customer_name, phone,
    wilaya, commune, subzone_name, zone_id, subzone_id, quantity, price, delevery, total,
    status, notes, order_notes, assigned_to_id, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(1, 'price348-1', 'منتج سعر', 'زبون سعر', '0911111111',
      'طرابلس', 'طريق المطار', 'طريق المطار', 1, 22, 2, 200, 15, 215,
      'مؤكدة', `variant:${variant.id}`, 'اتصل قبل الوصول', workerA.id, now, now);
  db.close();

  // عامل آخر لا يعدّل سعر طلبيات غيره، وصاحبها يعدّل ويُحسب الإجمالي
  r = await call('/api/orders/1', { method: 'PATCH', cookie: workerB.cookie, body: { price: 220 } });
  check('عامل آخر ممنوع من سعر غيره', r.status === 403, `status=${r.status}`);
  r = await call('/api/orders/1', { method: 'PATCH', cookie: workerA.cookie, body: { price: 220 } });
  check('العامل يعدّل سعر المنتج والإجمالي 220+15=235',
    r.status === 200 && r.data.order.price === 220 && r.data.order.total === 235,
    `status=${r.status} ${JSON.stringify(r.data.order)}`);
  r = await call('/api/orders/1', { method: 'PATCH', cookie: workerA.cookie, body: { delevery: 1 } });
  check('العامل لا يعدّل الشحن مباشرة', r.status === 403, `status=${r.status}`);

  // تغيير الكمية 2←3: سعر القطعة 110 فيصير المنتج 330 والإجمالي 345 فورًا
  r = await call('/api/orders/1', { method: 'PATCH', cookie: workerA.cookie, body: { quantity: 3 } });
  check('تغيير الكمية يحسب السعر الجديد ويحفظه مباشرة',
    r.status === 200 && r.data.order.quantity === 3
      && r.data.order.price === 330 && r.data.order.total === 345,
    `status=${r.status} ${JSON.stringify(r.data.order)}`);

  // الرفع: النهائي 345 شامل شحن طريق المطار 15، INCLD، وصف بكمية x3
  r = await call('/api/orders/1/ship', { method: 'POST', cookie: admin, body: {} });
  const sent = createInputs[0] || {};
  check('الرفع يرسل النهائي شامل الشحن INCLD',
    r.status === 201 && sent.priceTypeCode === 'INCLD'
      && sent.shipmentProducts?.[0]?.price === 345
      && sent.shipmentProducts?.[0]?.quantity === 3
      && !('price' in sent),
    `status=${r.status} ${JSON.stringify(sent)}`);
  check('وصف الرفع ينتهي بكمية الجدول والملاحظات للملاحظة فقط',
    sent.description === 'منتج سعر — أحمر - كمية x3'
      && sent.notes === 'اتصل قبل الوصول',
    JSON.stringify({ description: sent.description, notes: sent.notes }));
  check('الحفظ المحلي بسعر الشحنة النهائي ورسم المنطقة',
    Number(r.data.shipment?.price) === 345 && Number(r.data.shipment?.shipping_fee) === 15,
    JSON.stringify(r.data.shipment));

  // بعد الرفع الفعلي لا يتغير السعر ولا الكمية
  r = await call('/api/orders/1', { method: 'PATCH', cookie: admin, body: { price: 1 } });
  check('المرفوعة فعليًا سعرها ثابت', r.status === 409, `status=${r.status}`);
} finally {
  server.kill('SIGTERM');
  mock.close();
}
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص السعر/الكمية/INCLD v348 ناجحة');
process.exit(failures ? 1 : 0);
