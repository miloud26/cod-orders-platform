// v408 ميلود: حزمة البيع التجريبي بلا بطاقة + المعيار محضّرة +
// سرعة الشحنات بصفحات + إشعارات لا تعود + تاريخ بعد الزبون/المنتج
// + خط عربي فخم + مستأجر غريب يربط شركته ويرفع أول طلبية.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const pricing = readFileSync(join(ROOT, 'frontend-src/pricing.html'), 'utf8');
const styles = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
ok(serverJs.includes('version: 409'), 'health v409');
ok(pricing.includes('69') && pricing.includes('129') && pricing.includes('219')
  && pricing.includes('د.ل') && !pricing.includes('DZD'), 'أسعار ليبية 69/129/219 د.ل في صفحة الأسعار');
ok(app.includes('تم الدفع') && app.includes('/api/subscription/pay'),
  'بوب أب ادفع وزر تم الدفع يفعّل تلقائيًا');
ok(app.includes("prepared: true") && app.includes('بانتظار الربط')
  && app.includes('almayar-form') && app.includes('mk_live_'), 'المعيار بمفتاح API رسمي وحقول ربط');
const fontsCss = readFileSync(join(ROOT, 'public/fonts.css'), 'utf8');
ok(styles.includes('IBM Plex Sans Arabic') && fontsCss.includes('data:font/woff2;base64,'),
  'خط IBM Plex Sans Arabic مضمّن في fonts.css');
const custIdx = app.indexOf("L('الزبون / المنتج'");
const dateIdx = app.indexOf("L('التاريخ', 'Date')", custIdx);
const phoneIdx = app.indexOf("L('الهاتف', 'Phone')", custIdx);
ok(custIdx > 0 && dateIdx > custIdx && dateIdx < phoneIdx,
  'عمود التاريخ مباشرة بعد الزبون/المنتج قبل الهاتف');
ok(app.includes('markNotificationReadOnServer') && app.includes('data-notif-read-all'),
  'قراءة الإشعار تنتظر الخادم وتعليم الكل كمقروء موجود');
ok(app.includes('loadRemainingShipmentsPages') && serverJs.includes('/api/shipments/page'),
  'الشحنات بصفحات وبقيتها بالخلفية');

const PORT = 3408, MOCK = 3409, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-408-'));
const dbPath = join(tmp, 'test.db');
const createInputs = []; const almayarInputs = [];
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.startsWith('/cities')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.includes('/areas')) return res.end(JSON.stringify({ data: [{ id: 7, name: 'طريق المطار' }] }));
      return res.end(JSON.stringify({ data: [{ id: 5, name: 'طرابلس' }] }));
    }
    if (req.url.startsWith('/shipments')) {
      almayarInputs.push(JSON.parse(body || '{}'));
      res.writeHead(201, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: { code: 'SHIP000408', status: 'new',
        status_label: 'جديدة', stage: 'pending' } }));
    }
    const { query = '', variables = {} } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    if (query.includes('listShippingServicesDropdown'))
      return res.end(JSON.stringify({ data: { listShippingServicesDropdown: [{ id: 1, name: 'شحن عادى' }] } }));
    if (query.includes('calculateShipmentFees'))
      return res.end(JSON.stringify({ data: { calculateShipmentFees:
        { amount: 15, delivery: 15, weight: 0, collection: 0, post: 0, tax: 0, return: 0, total: 15 } } }));
    if (query.includes('saveShipment')) {
      createInputs.push(variables.input);
      return res.end(JSON.stringify({ data: { saveShipment:
        { id: 4080, code: 'N704408', trackingUrl: '', status: { code: 'PKR', name: 'طلب شحن' } } } }));
    }
    return res.end(JSON.stringify({ data: {} }));
  });
});
await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));
let proc = null; let jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: dbPath,
  APP_SECRET: 'test-secret-package-408-0123456789abcdef',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1',
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const waitUp = async () => {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('الخادم لم يقلع');
};
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}), ...(opts.headers || {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  start(); await waitUp();
  // مستأجر غريب يسجل وحده
  const signup = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'بائع غريب', phone: '0912345678', username: 'stranger408',
    password: 'Stranger-pass-408' }) });
  ok(signup.status === 201, 'مستأجر غريب سجّل وحده');
  let r = await call('/api/bootstrap');
  ok(r.data.user?.workspaceId > 1, 'مساحته المستقلة جاهزة');
  // اشتراك تجريبي بلا بطاقة: تم الدفع يفعّل فورًا
  r = await call('/api/subscription');
  ok(r.data.plans?.length === 3 && r.data.plans[1].monthlyLyd === 129
    && r.data.current.status === 'pending', 'خطط بأسعار ليبية واشتراك غير مفعّل أولًا');
  r = await call('/api/subscription/pay', { method: 'POST',
    body: JSON.stringify({ plan: 'growth', durationMonths: 12 }) });
  ok(r.status === 200 && r.data.current.status === 'active'
    && r.data.paid === 1290 && r.data.current.daysLeft > 360,
    `تم الدفع فعّل النمو 12 شهرًا بـ1290 د.ل (ادفع 10)`);
  // حد العمال على مساحته وحده: النمو 5 عمال
  for (let i = 1; i <= 5; i++) {
    const w = await call('/api/users', { method: 'POST', body: JSON.stringify({
      fullName: `عامل ${i}`, username: `worker408-${i}`,
      password: 'Worker-pass-408', role: 'confirmation' }) });
    assert.equal(w.status, 201, `عامل ${i}`);
  }
  r = await call('/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل سادس', username: 'worker408-6',
    password: 'Worker-pass-408', role: 'confirmation' }) });
  ok(r.status === 403 && String(r.data.error || '').includes('حد باقة'),
    'العامل السادس فوق حد النمو يُمنع برسالة واضحة');
  // يربط شركة التوصيل بنفسه (محاكاة الفرسان) والمعيار محضّرة
  r = await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    accuratessEndpoint: `http://127.0.0.1:${MOCK}/graphql`,
    accuratessUsername: 'stranger-carrier', accuratessPassword: 'carrier-pass' }) });
  ok(r.status === 200 && r.data.settings.deliveryConfigured === true,
    'ربط شركة التوصيل بنفسه نجح بعد اختبار دخولها');
  r = await call('/api/settings', { method: 'PUT', body: JSON.stringify({
    almayarEndpoint: `http://127.0.0.1:${MOCK}`,
    almayarUsername: 'stranger-almayar', almayarPassword: 'mk_test_fake' }) });
  ok(r.status === 200 && r.data.settings.almayarCredentialsSet === true
    && r.data.settings.almayarStatus === 'linked'
    && (r.data.settings.linkedDeliveryCompanies || []).some((c) => c.id === 'almayar'),
    'مفتاح المعيار اختُبر عند الشركة وصارت مربوطة تظهر للرفع ' + JSON.stringify(r.data).slice(0,300));
  // منتج + طلبية من CSV + تأكيد + اختيار متغير + رفع أول طلبية
  r = await call('/api/products', { method: 'POST', body: JSON.stringify({
    sheetName: 'منتج غريب', variants: [{ variant_name: 'أحمر', sku: '408' }] }) });
  const variant = r.data.product.variants[0];
  const csv = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    '28/12/2026,منتج غريب,زبون غريب,0911111111,طرابلس,طريق المطار,1,,100,15,115'].join('\n');
  r = await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv }) });
  ok(r.data.inserted === 1, 'أول طلبية دخلت');
  r = await call('/api/bootstrap');
  const order = r.data.orders[0];
  await call(`/api/orders/${order.id}`, { method: 'PATCH',
    body: JSON.stringify({ status: 'مؤكدة', notes: `variant:${variant.id}` }) });
  r = await call(`/api/orders/${order.id}/ship`, { method: 'POST', body: '{}' });
  ok(r.status === 201 && r.data.shipment?.code === 'N704408'
    && createInputs[0]?.shipmentProducts?.[0]?.price === 115,
    'أول طلبية رُفعت من الطرف للطرف بكود N704408');
  // رفع طلبية ثانية للمعيار عبر API الرسمي (محاكاة)
  const csvA = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    '28/12/2026,منتج غريب,زبون معيار,0933333333,طرابلس,طريق المطار,1,,100,15,115'].join('\n');
  await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv: csvA }) });
  r = await call('/api/bootstrap');
  const orderA = r.data.orders.find((o) => o.phone === '0933333333');
  await call(`/api/orders/${orderA.id}`, { method: 'PATCH',
    body: JSON.stringify({ status: 'مؤكدة', notes: `variant:${variant.id}` }) });
  r = await call(`/api/orders/${orderA.id}/ship`, { method: 'POST',
    body: JSON.stringify({ deliveryCompanyId: 'almayar' }) });
  ok(r.status === 201 && r.data.shipment?.code === 'SHIP000408'
    && almayarInputs[0]?.cod_amount === 115
    && almayarInputs[0]?.recipient?.city_id === 5
    && almayarInputs[0]?.recipient?.area_id === 7
    && almayarInputs[0]?.reference === `ORD-${orderA.id}`,
    'طلبية رُفعت للمعيار بكودها ومدينتها ومنطقتها والنهائي شامل الشحن');
  // إشعارات: طلبية جديدة تصنع إشعارًا حقيقيًا، قراءته تحذفه،
  // وبعد إعادة الإقلاع/جلسة جديدة لا يعود ولا يبقى عدده
  const csv2 = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total',
    '28/12/2026,منتج غريب,زبون ثانٍ,0922222222,طرابلس,جنزور,1,,100,15,115'].join('\n');
  await call('/api/import/csv', { method: 'POST', body: JSON.stringify({ csv: csv2 }) });
  r = await call('/api/bootstrap');
  const order2 = r.data.orders.find((o) => o.phone === '0922222222');
  await call(`/api/orders/${order2.id}`, { method: 'PATCH', body: JSON.stringify({
    status: 'مؤكدة مؤجلة',
    deferred_upload_at: new Date(Date.now() - 3600e3).toISOString() }) });
  // إعادة إقلاع تصفّر مهلة فحص المؤجلة (30 ثانية) فيُنشأ إشعارها
  proc.kill('SIGKILL'); await new Promise((res) => setTimeout(res, 600));
  jar = ''; start(); await waitUp();
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'stranger408', password: 'Stranger-pass-408', roleIntent: 'owner' }) });
  await call('/api/bootstrap');
  r = await call('/api/crm/notifications');
  const notifs = r.data.notifications || [];
  if (notifs.length) {
    const ids = notifs.map((x) => x.id);
    const read = await call('/api/crm/notifications/read',
      { method: 'POST', body: JSON.stringify({ ids }) });
    ok(read.data.read >= 1, 'الإشعارات قُرئت وحُذفت عند الخادم');
    const after = await call('/api/crm/notifications');
    ok((after.data.notifications || []).length === 0,
      'بعد القراءة العدد صفر فورًا');
  } else ok(false, 'إشعار الطلبية الجديدة لم يصل أصلًا');
  proc.kill('SIGKILL'); await new Promise((res) => setTimeout(res, 600));
  jar = ''; start(); await waitUp();
  const login = await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'stranger408', password: 'Stranger-pass-408', roleIntent: 'owner' }) });
  ok(login.status === 200, 'جلسة جديدة بعد إعادة الإقلاع');
  r = await call('/api/crm/notifications');
  ok((r.data.notifications || []).length === 0,
    'المقروء لا يعود بعد الرفراش/إعادة الإقلاع');
  r = await call('/api/subscription');
  ok(r.data.current.status === 'active' && r.data.current.planId === 'growth',
    'الاشتراك باقٍ مفعّلًا بعد إعادة الإقلاع');
  r = await call('/api/shipments/page?kind=local&offset=0&limit=1000');
  ok(r.status === 200 && r.data.page.total >= 1, 'صفحة الشحنات تعمل');
} finally {
  if (proc) proc.kill('SIGKILL');
  mock.close();
}
console.log(`package-408: ${n}/${n}`);
