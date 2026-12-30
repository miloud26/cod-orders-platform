// v431: أخطاء المحاكاة الخمسة + بقاء منتجات لوحة المتجر
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const PORT = 3631, MOCK = 3632, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-431-'));
const dbPath = join(tmp, 'test.db');
const forsanInputs = [], almayarInputs = [], sheetRows = [];
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.startsWith('/exec')) { sheetRows.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true })); }
    if (req.url.startsWith('/cities')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.includes('/areas')) return res.end(JSON.stringify({ data: [{ id: 7, name: 'طريق المطار' }] }));
      return res.end(JSON.stringify({ data: [{ id: 5, name: 'طرابلس' }] }));
    }
    if (req.url.startsWith('/shipments')) {
      almayarInputs.push(JSON.parse(body || '{}'));
      res.writeHead(201, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: { code: `SHIP${almayarInputs.length}`,
        status: 'new', status_label: 'جديدة', stage: 'pending' } }));
    }
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    if (query.includes('listShippingServicesDropdown'))
      return res.end(JSON.stringify({ data: { listShippingServicesDropdown: [{ id: 1, name: 'شحن' }] } }));
    if (query.includes('calculateShipmentFees'))
      return res.end(JSON.stringify({ data: { calculateShipmentFees: { amount: 15, total: 15 } } }));
    if (query.includes('saveShipment')) {
      forsanInputs.push(variables.input);
      return res.end(JSON.stringify({ data: { saveShipment:
        { id: 4310 + forsanInputs.length, code: `N70443${forsanInputs.length}`,
          trackingUrl: '', status: { code: 'PKR', name: 'طلب شحن' } } } }));
    }
    return res.end(JSON.stringify({ data: {} }));
  });
});
await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));
let proc = null, jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: dbPath,
  APP_SECRET: 'test-secret-431-long-enough', ALLOW_PRIVATE_INTEGRATION_URLS: '1',
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const waitUp = async () => {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  } throw new Error('الخادم لم يقلع');
};
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const csvOf = (count, product, startPhone) => [
  'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
  ...Array.from({ length: count }, (_, i) =>
    `29/12/2026,${product},زبون ${i},09${String(startPhone + i).padStart(8, '0')},طرابلس,طريق المطار,1,,100,15,115`),
].join('\n');
try {
  start(); await waitUp();
  let r = await call('/api/health');
  ok(r.data.version >= 431, 'النسخة 431 فأحدث');
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner431', password: 'Owner-pass-431', fullName: 'مالك وهمي' }) });

  // منتج لوحة المتجر + تكرار افتراضي + مبيعات بلا ملغاة
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج بقاء', code: 'stay-431', price: 57.5 }) });
  ok(r.status === 201, 'منتج أُضيف من لوحة المتجر');
  // v472: قناة واحدة فقط هي الشيت — يُربط قبل أي طلب متجر
  await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeSheetUrl: 'https://docs.google.com/spreadsheets/d/fake',
    storeSheetReceiverUrl: `http://127.0.0.1:${MOCK}/exec` }) });
  const order = (phone) => call('/api/storefront/owner431/order', { method: 'POST',
    body: JSON.stringify({ productCode: 'stay-431', customerName: 'زبون وهمي',
      phone, zoneId: 1, subzoneId: 20, quantity: 2 }) });
  r = await order('0912345678');
  ok(r.status === 201 && r.data.total === 115, 'طلب متجر 115');
  const firstOrderId = r.data.orderId;
  r = await order('0912345678');
  ok(r.status === 409, 'التكرار ممنوع من الخادم افتراضيًا بلا تفعيل يدوي');
  r = await order('0922345678');
  ok(r.status === 201, 'طلب ثانٍ برقم آخر');
  r = await call('/api/store');
  ok(r.data.stats.revenue === 230 && r.data.stats.storeOrders === 2
    && r.data.recentOrders.some((o) => o.id === firstOrderId),
    'مبيعات المتجر 230 في واجهة المتجر وحدها');
  r = await call('/api/bootstrap');
  ok(!(r.data.orders || []).some((o) => o.phone === '0912345678'),
    'طلب المتجر لا يصل لوحة التحكم أبدًا');

  // تكرار مسار الشيت: الحارس يرى ما لا يدخل orders
  await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeSheetUrl: 'https://docs.google.com/spreadsheets/d/fake',
    storeSheetReceiverUrl: `http://127.0.0.1:${MOCK}/exec` }) });
  r = await order('0932345678');
  ok(r.status === 201 && r.data.routed === 'sheet' && sheetRows.length === 3,
    'طلب الشيت وصل مرة');
  r = await order('0932345678');
  ok(r.status === 409 && sheetRows.length === 3,
    'تكرار طلب الشيت ممنوع ولم يصل صف ثانٍ');
  await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeSheetReceiverUrl: '', storeSheetReceiverToken: '' }) });

  // مبلغ التحصيل = المجموع حرفيًا عند الشركتين رغم delevery ≠ رسم المنطقة
  await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    accuratessEndpoint: `http://127.0.0.1:${MOCK}/graphql`,
    accuratessUsername: 'owner-carrier', accuratessPassword: 'carrier-pass',
    almayarEndpoint: `http://127.0.0.1:${MOCK}`,
    almayarUsername: 'owner-almayar', almayarPassword: 'mk_test_fake' }) });
  r = await call('/api/products', { method: 'POST', body: JSON.stringify({
    sheetName: 'منتج تحصيل', variants: [{ variant_name: 'أحمر', sku: '431' }] }) });
  const variant = r.data.product.variants[0];
  const shipCsv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    '29/12/2026,منتج تحصيل,زبون فرسان,0941111111,طرابلس,طريق المطار,1,,299,40,339',
    '29/12/2026,منتج تحصيل,زبون معيار,0942222222,طرابلس,طريق المطار,1,,799,50,849'].join('\n');
  await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv: shipCsv }) });
  r = await call('/api/bootstrap');
  const oF = r.data.orders.find((o) => o.phone === '0941111111');
  const oA = r.data.orders.find((o) => o.phone === '0942222222');
  for (const o of [oF, oA]) await call(`/api/orders/${o.id}`, { method: 'PATCH',
    body: JSON.stringify({ status: 'مؤكدة', notes: `variant:${variant.id}` }) });
  r = await call(`/api/orders/${oF.id}/ship`, { method: 'POST', body: '{}' });
  ok(r.status === 201 && forsanInputs.at(-1)?.shipmentProducts?.[0]?.price === 339,
    'الفرسان تحصّل 339 مجموع الطلب لا 299+رسم منطقة');
  r = await call(`/api/orders/${oA.id}/ship`, { method: 'POST',
    body: JSON.stringify({ deliveryCompanyId: 'almayar' }) });
  ok(r.status === 201 && almayarInputs.at(-1)?.cod_amount === 849,
    'المعيار تحصّل 849 مجموع الطلب حرفيًا');

  // بقاء المنتج بعد إعادة تشغيل كاملة
  proc.kill('SIGKILL'); await new Promise((res) => setTimeout(res, 600));
  jar = ''; start(); await waitUp();
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner431', password: 'Owner-pass-431', roleIntent: 'owner' }) });
  r = await call('/api/store');
  ok(r.data.products.some((p) => p.code === 'stay-431'),
    'منتج لوحة المتجر باقٍ في القاعدة بعد إعادة التشغيل');
  r = await call('/api/storefront/owner431');
  ok(r.data.products.some((p) => p.code === 'stay-431'),
    'والمنتج ظاهر في متجر الزبائن بعد إعادة التشغيل');

  // غير المشترك: حد أدنى لا بلا حدود
  jar = '';
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'غير مشترك', phone: '0912345678', username: 'free431',
    password: 'Free-pass-431' }) });
  r = await call('/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل أول', username: 'free431-w1', password: 'Worker-pass-1',
    role: 'confirmation' }) });
  ok(r.status === 201, 'غير المشترك: عامل أول مسموح');
  r = await call('/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل ثانٍ', username: 'free431-w2', password: 'Worker-pass-1',
    role: 'confirmation' }) });
  ok(r.status === 403, 'غير المشترك: العامل الثاني ممنوع');
  r = await call('/api/import/csv', { method: 'POST',
    body: JSON.stringify({ csv: csvOf(55, 'منتج حر', 10000000) }) });
  ok(r.data.inserted === 50 && r.data.planSkipped === 5,
    `غير المشترك: 50 طلبية دخلت و5 تجاوزت الحد (${r.data.inserted}/${r.data.planSkipped})`);
  r = await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    almayarEndpoint: `http://127.0.0.1:${MOCK}`,
    almayarUsername: '', almayarPassword: 'mk_test_fake' }) });
  ok(r.status === 200, 'غير المشترك: ربط المعيار أولًا بلا اسم حساب');
  r = await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    accuratessEndpoint: `http://127.0.0.1:${MOCK}/graphql`,
    accuratessUsername: 'free-carrier', accuratessPassword: 'carrier-pass' }) });
  ok(r.status === 403, 'المعيار ثم الفرسان: الثانية ممنوعة فوق حد شركة واحدة');

  // الأساسية: 300 طلبية، إعادة تفعيل، الفرسان ثم المعيار
  jar = '';
  await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'أساسية', phone: '0912345678', username: 'basic431',
    password: 'Basic-pass-431' }) });
  await call('/api/subscription/pay', { method: 'POST',
    body: JSON.stringify({ plan: 'basic', durationMonths: 1 }) });
  r = await call('/api/import/csv', { method: 'POST',
    body: JSON.stringify({ csv: csvOf(305, 'منتج أساسي', 20000000) }) });
  ok(r.data.inserted === 300 && r.data.planSkipped === 5,
    `الأساسية: 300 دخلت و5 تجاوزت الحد (${r.data.inserted}/${r.data.planSkipped})`);
  const mkWorker = async (i) => call('/api/users', { method: 'POST',
    body: JSON.stringify({ fullName: `عامل ${i}`, username: `basic431-w${i}`,
      password: 'Worker-pass-1', role: 'confirmation' }) });
  const w1 = await mkWorker(1), w2 = await mkWorker(2);
  ok(w1.status === 201 && w2.status === 201, 'الأساسية: عاملان');
  await call(`/api/users/${w1.data.user.id}`, { method: 'PATCH',
    body: JSON.stringify({ active: false }) });
  const w3 = await mkWorker(3);
  ok(w3.status === 201, 'تعطيل ثم بديل مسموح');
  r = await call(`/api/users/${w1.data.user.id}`, { method: 'PATCH',
    body: JSON.stringify({ active: true }) });
  ok(r.status === 403, 'إعادة تفعيل المعطّل فوق الحد ممنوعة');
  r = await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    accuratessEndpoint: `http://127.0.0.1:${MOCK}/graphql`,
    accuratessUsername: 'basic-carrier', accuratessPassword: 'carrier-pass' }) });
  ok(r.status === 200, 'الأساسية: ربط الفرسان أولًا');
  r = await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    almayarEndpoint: `http://127.0.0.1:${MOCK}`,
    almayarUsername: 'basic-almayar', almayarPassword: 'mk_test_fake' }) });
  ok(r.status === 403, 'الفرسان ثم المعيار: الثانية ممنوعة ' + r.status + ' ' + JSON.stringify(r.data).slice(0,200));
} finally {
  if (proc) proc.kill('SIGKILL');
  mock.close();
}
console.log(`sim-fixes-431: ${n}/${n}`);
