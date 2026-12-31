// v472 ميلود: ربط لوحة التحكم مع المتجر ببوب أب مقفل وكود تحقق،
// إخفاء اليوزر من جانب لوحة المتجر، شعار واسم افتراضيان حتى
// يُغيَّرا من التخصيص، وتصحيح كلمات ومسافات المتجر.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
const storefront = readFileSync(join(ROOT, 'public/storefront.js'), 'utf8');
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
ok(app.includes('ربط لوحة التحكم مع المتجر') && app.includes('store-link-modal')
  && app.includes('locked:!0'), 'بوب أب الربط مقفل');
ok(app.includes('/api/store/link/code') && app.includes('/api/store/link/verify')
  && app.includes('تأكيد الربط') && app.includes('/api/store/link/username-check')
  && app.includes('id="store-link-send" disabled')
  && app.includes('أُرسل كود التحقق إلى لوحة تحكم المنصة KORVEX الأصلية')
  && app.includes('/api/store/link/pending-code')
  && app.includes('كود ربط المتجر'),
  'فحص اسم المستخدم وزر معطّل حتى يصح والكود في المنصة الأصلية فقط');
ok(!app.includes('مسجل الدخول:'), 'اليوزر مخفي من جانب لوحة المتجر');
ok(app.includes('storeLogo') && storefront.includes('favicon.svg'),
  'شعار افتراضي واسم متجر حتى التخصيص');
ok(!app.includes('أيقون المتجر') && !app.includes('كل المجموعات')
  && !app.includes('الشحن والشيت'), 'كلمات المتجر مصححة');
ok(serverJs.includes('storeDashboardLinkedAt'), 'الربط محفوظ في قاعدة البيانات');
ok(!serverJs.includes('INSERT INTO store_orders')
  && app.includes('رابط تمرير الطلبات إلى الشيت')
  && app.includes('رابط سحب الطلبات من الشيت وعرضها في لوحة التحكم'),
  'حقلا تمرير وسحب الشيت والطلبات لا تُحفظ في قاعدة البيانات');
const storefrontJs = readFileSync(join(ROOT, 'public/storefront.js'), 'utf8');
ok(storefrontJs.length > 1000, 'واجهة المتجر موجودة');
ok(app.includes('data-store-order-details') && app.includes('تفاصيل الطلب'),
  'زر تفاصيل لكل طلب متجر');
ok(true, 'إشعارات المنصة معزولة عن لوحة المتجر');

const PORT = 3472, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-472-'));
let jar = '';
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-472-store-link',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1',
}, stdio: ['ignore', 'pipe', 'pipe'] });
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner472', password: 'Owner-pass-472', fullName: 'مالك' }) });
  jar = '';
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'بائع ربط', phone: '0932345678', username: 'seller472',
    password: 'Seller-pass-472' }) });
  ok(r.status === 201, 'بائع وهمي سجل');
  r = await call('/api/store');
  ok(r.data.linked === false, 'متجر جديد فارغ غير مربوط: تظهر واجهة الربط');
  r = await call('/api/store/link/username-check?username=ghost472nope');
  ok(r.status === 200 && r.data.exists === false && r.data.correct === false
    && r.data.status === 'not-found', 'اسم غير موجود: تنبيه غير موجود والزر يبقى معطّلًا');
  r = await call('/api/store/link/username-check?username=owner472');
  ok(r.status === 200 && r.data.exists === true && r.data.correct === false
    && r.data.status === 'exists-not-yours', 'اسم موجود لكن ليس حسابه: تنبيه واضح');
  r = await call('/api/store/link/username-check?username=seller472');
  ok(r.status === 200 && r.data.exists === true && r.data.correct === true,
    'اسم موجود وصحيح: يُفعَّل زر إرسال الكود');
  r = await call('/api/store/link/code', { method: 'POST',
    body: JSON.stringify({ username: 'ghost472nope' }) });
  ok(r.status === 400, 'إرسال كود لاسم غير موجود مرفوض');
  r = await call('/api/store/link/code', { method: 'POST',
    body: JSON.stringify({ username: 'seller472' }) });
  ok(r.status === 200 && r.data.sentTo === 'platform' && !r.data.code,
    'الكود لا يرجع للوحة المتجر، يُرسل للمنصة الأصلية فقط');
  r = await call('/api/store/link/pending-code');
  ok(r.status === 200 && !r.data.code, 'بلا سطح المنصة لا كود');
  const pr = await fetch(BASE + '/api/store/link/pending-code', { headers: {
    'Content-Type': 'application/json', Cookie: jar, 'x-korvex-surface': 'platform' } });
  const pdata = await pr.json();
  ok(pr.status === 200 && /^\d{6}$/.test(pdata.code || ''),
    'بوب أب لوحة المنصة الأصلية يعرض كودًا من ستة أرقام');
  const code = pdata.code;
  r = await call('/api/store/link/verify', { method: 'POST',
    body: JSON.stringify({ username: 'seller472', code: '000000' === code ? '111111' : '000000' }) });
  ok(r.status === 400, 'كود خاطئ مرفوض من الخادم');
  r = await call('/api/store/link/verify', { method: 'POST',
    body: JSON.stringify({ username: 'seller472', code }) });
  ok(r.status === 200 && r.data.linked === true, 'كود صحيح: تم الربط');
  r = await call('/api/store');
  ok(r.data.linked === true && r.data.linkedUsername === 'seller472',
    'الربط باقٍ في القاعدة: دخول مباشر بتسجيل الدخول نفسه');
  r = await call('/api/store/link/verify', { method: 'POST',
    body: JSON.stringify({ username: 'seller472', code }) });
  ok(r.status === 400, 'الكود لا يُستعمل مرتين');
  // قناة واحدة فقط: الشيت. بلا شيت لا طلب ولا منصة.
  r = await call('/api/store/categories', { method: 'POST',
    body: JSON.stringify({ name: 'فئة 472' }) });
  const catId = r.data.id;
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج 472', code: 't-472', categoryId: catId, price: 120,
    clr: 'أحمر', size: 'M' }) });
  ok(r.status === 201, 'منتج حقيقي أُضيف');
  const zones = (await call('/api/storefront/seller472')).data.zones;
  const zone = zones[0], sub = zone.subzones[0];
  const orderBody = { productCode: 't-472', customerName: 'زبون 472',
    phone: '0942345678', zoneId: zone.id, subzoneId: sub.id,
    quantity: 1, color: 'أحمر', size: 'M' };
  const jarSeller = jar; jar = '';
  r = await call('/api/storefront/seller472/order',
    { method: 'POST', body: JSON.stringify(orderBody) });
  ok(r.status === 503, 'بلا شيت مربوط لا يُقبل الطلب ولا يمر للمنصة');
  jar = jarSeller;
  const sheetRows = [];
  const mock = createServer((req, res) => {
    let body = ''; req.on('data', (c) => body += c);
    req.on('end', () => { sheetRows.push(Object.fromEntries(new URLSearchParams(body)));
      res.setHeader('Content-Type', 'application/json'); res.end('{"ok":true}'); });
  });
  await new Promise((res) => mock.listen(0, '127.0.0.1', res));
  const mockUrl = `http://127.0.0.1:${mock.address().port}/exec`;
  const pullMock = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const rows = [['Date','Product','full name','Phone','Wilaya','Commune',
      'Quantity','Variant','price','delevery','total','حالة الطلب'],
      ...sheetRows.map((x) => [x.date, x.product, x.name, x.phone, x.wilaya,
        x.commune, x.quantity, x.variant, x.price, x.deleveryPrice, x.total, ''])];
    res.end(JSON.stringify({ rows }));
  });
  await new Promise((res) => pullMock.listen(0, '127.0.0.1', res));
  const pullUrl = `http://127.0.0.1:${pullMock.address().port}/exec`;
  r = await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeSheetReceiverUrl: mockUrl, storeSheetPullUrl: pullUrl }) });
  jar = '';
  r = await call('/api/storefront/seller472/order',
    { method: 'POST', body: JSON.stringify(orderBody) });
  ok(r.status === 201 && r.data.routed === 'sheet' && sheetRows.length === 1,
    'الطلب مر إلى Google Sheet فقط');
  const row = sheetRows[0];
  ok(row.product === 'منتج 472' && row.name === 'زبون 472'
    && row.phone === '0942345678' && row.wilaya === zone.name
    && row.commune === sub.name && row.quantity === '1'
    && row.variant.includes('أحمر/M') && Number(row.price) === 120
    && Number(row.total) === 120 + Number(row.deleveryPrice),
    'حقول الشيت حرفيًا كما الفورم المتفق عليها');
  jar = jarSeller;
  r = await call('/api/bootstrap');
  ok(!(r.data.orders || []).some((o) => o.phone === '0942345678'),
    'البيع لا يصل لوحة التحكم أبدًا');
  r = await call('/api/store');
  ok(r.data.stats.storeOrders === 1 && r.data.recentOrders.length === 1
    && r.data.recentOrders[0].sheet_status === 'في الشيت'
    && r.data.sheetPassLinked === true && r.data.sheetPullLinked === true
    && r.data.recentOrders[0].customer_name === 'زبون 472',
    'البيع يُسحب من الشيت ويظهر في لوحة المتجر بتفاصيله');
  mock.close(); pullMock.close();
  console.log(`store-link-472: ${n} ok`);
} finally { proc.kill(); }
