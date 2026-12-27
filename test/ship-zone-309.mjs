// v309: الرسوم نجحت ورفض saveShipment المنطقة بلا أزواج ظاهرة (899).
// v307: رفع 899 رُفض «المنطقة المحددة غير موجودة في قائمة أسعار
// العميل» رغم عرضه طرابلس/طريق المطار. المعرفات المخزنة المتناقضة
// (ضواحي طرابلس 139/488 أو طرابلس 1 مع فرعية الضواحي 488) لا تُرسل؛
// الحسم من أسماء الطلبية في قائمة العميل: طرابلس 1 / طريق المطار 22.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { encryptSecret } from '../src/auth.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3242, MOCK = 3243, BASE = `http://localhost:${PORT}`;
const SECRET = 'zone309-secret-0123456789abcdef0123456789';
const tmp = mkdtempSync(join(tmpdir(), 'korvex-zone309-'));
const dbPath = join(tmp, 'main.db');
let failures = 0;
const check = (n, c, x = '') => {
  console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`);
  if (!c) failures++;
};

const inputs = []; const feeInputs = [];
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) {
      return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    }
    if (query.includes('listShippingServicesDropdown')) {
      return res.end(JSON.stringify({ data: { listShippingServicesDropdown:
        [{ id: 1, name: 'خدمة 1' }, { id: 2, name: 'خدمة الحساب' }] } }));
    }
    if (query.includes('calculateShipmentFees')) {
      feeInputs.push(variables.input || {});
      return res.end(JSON.stringify({ data: { calculateShipmentFees:
        { amount: 15, delivery: 15, weight: 0, collection: 0, total: 314 } } }));
    }
    if (query.includes('saveShipment')) {
      inputs.push(variables.input);
      const i = variables.input || {};
      if (i.serviceId !== 2 || i.recipientZoneId !== 139 || i.recipientSubzoneId !== 488
        || i.senderZoneId !== 151 || i.senderSubzoneId !== 533
        || globalThis.__rejectAll309) {
        // رفض منطقة بلا extensions.validation: كان يصير 502 ويُرمى
        // من أول زوج بلا تجربة خدمة الحساب وباقي الأزواج (899 v308)
        return res.end(JSON.stringify({ errors: [{ message:
          'المنطقة المحددة غير موجودة في قائمة أسعار العميل' }],
          data: { saveShipment: null } }));
      }
      return res.end(JSON.stringify({ data: { saveShipment: {
        id: inputs.length, code: `N704TEST309-${inputs.length}`, trackingUrl: '',
        status: { code: 'PKR', name: 'طلب شحن' } } } }));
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
  return { status: r.status, data,
    cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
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
  check('health v354', r.data.version === 354, JSON.stringify(r.data));
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'zone-admin-309', password: 'Admin-pass-309', fullName: 'مدير منطقة' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);

  const db = new DatabaseSync(dbPath);
  const set = db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  set.run('accuratessEndpoint', `http://127.0.0.1:${MOCK}/graphql`);
  set.run('accuratessUsername', 'fake-zone-user');
  set.run('accuratessPasswordEnc', encryptSecret(SECRET, 'fake-zone-password'));
  // منطقة مرسل داخلية/متناقضة في الإعدادات: لا تُرسل للشركة
  set.run('senderZoneId', '151');
  set.run('senderSubzoneId', '533');
  db.close();

  r = await call('/api/products', { method: 'POST', cookie: admin, body: {
    sheetName: 'حامل تجفيف الملابس',
    variants: [{ variant_name: 'منشر ملابس', sku: '899309' }] } });
  const variant = r.data.product?.variants?.[0];
  check('منتج بمتغير SKU', !!variant, JSON.stringify(r.data).slice(0, 200));
  await call(`/api/products/variants/${variant.id}/stock`,
    { method: 'PATCH', cookie: admin, body: { initial: 15 } });

  const csv = [
    'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب',
    '26/12,حامل تجفيف الملابس,وادي,0930711726,طرابلس,طريق المطار,1,منشر ملابس,299,15,314,مؤكدة',
    '26/12,حامل تجفيف الملابس,وادي ثان,0930711727,طرابلس,طريق المطار,1,منشر ملابس,299,15,314,مؤكدة',
  ].join('\n');
  r = await call('/api/import/csv', { method: 'POST', cookie: admin, body: { csv } });
  check('استيراد طلبيتي طرابلس/طريق المطار', r.data.inserted === 2, JSON.stringify(r.data));
  r = await call('/api/bootstrap', { cookie: admin });
  const orders = r.data.orders.filter((o) => o.product === 'حامل تجفيف الملابس')
    .sort((a, b) => a.id - b.id);
  for (const o of orders) {
    await call(`/api/orders/${o.id}`, { method: 'PATCH', cookie: admin,
      body: { notes: `variant:${variant.id}` } });
  }
  // حالة 899: أسماء معروضة طرابلس/طريق المطار ومعرفات مخزنة متناقضة
  const db2 = new DatabaseSync(dbPath);
  db2.prepare('UPDATE orders SET zone_id=139, subzone_id=488, subzone_name=? WHERE id=?')
    .run('طريق المطار', orders[0].id);
  db2.prepare('UPDATE orders SET zone_id=1, subzone_id=488, subzone_name=? WHERE id=?')
    .run('طريق المطار', orders[1].id);
  db2.close();

  r = await call(`/api/orders/${orders[0].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('899: رفض منطقة بلا validation فجُرّبت خدمة الحساب 2 و139/488 ونجح',
    r.status === 201 && !!r.data.shipment?.code
      && inputs.some((i) => i.recipientZoneId === 1 && i.recipientSubzoneId === 22)
      && inputs.at(-1)?.recipientZoneId === 139 && inputs.at(-1)?.recipientSubzoneId === 488
      && inputs.at(-1)?.serviceId === 2 && inputs.at(-1)?.senderZoneId === 151 && inputs.at(-1)?.senderSubzoneId === 533
      && r.data.shipment.zone_name === 'الضواحي طرابلس',
    `status=${r.status} error=${r.data.error} inputs=${JSON.stringify(inputs.map((i) => [i.serviceId, i.senderZoneId, i.senderSubzoneId, i.recipientZoneId, i.recipientSubzoneId]))}`);

  globalThis.__rejectAll309 = true;
  const before = inputs.length;
  r = await call(`/api/orders/${orders[1].id}/ship`,
    { method: 'POST', cookie: admin, body: {} });
  check('رفض كل الأزواج عند الإنشاء يظهر الأزواج المجرّبة حرفيًا',
    r.status === 400 && /الأزواج المجرّبة/.test(r.data.error || '')
      && (r.data.error || '').includes('139/488') && (r.data.error || '').includes('1/22')
      && inputs.length > before,
    `status=${r.status} error=${r.data.error}`);

  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  check('الواجهة ترسل معرفات المنطقة مفردًا وجماعيًا',
    app.includes('zoneId: orders[0]?.zone_id')
      && app.includes('orderZones') && app.includes('الأسماء المعروضة أولًا'));
} finally {
  server.kill('SIGTERM');
  mock.close();
}
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ منطقة الرفع v309 ناجحة');
process.exit(failures ? 1 : 0);
