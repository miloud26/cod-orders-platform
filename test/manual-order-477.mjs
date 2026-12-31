// v477 ميلود: زر «إضافة طلب» في صفحة الطلبيات، بوب أب بنفس تفاصيل
// الجدول/الشيت، المنتج دروب داون من منتجات المنصة المتاحة، وتتسجل
// كأنها جاءت من الشيت نفسه (واردة اليوم، هوية هاتف+منتج، إشعار).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const PORT = 3277; const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-manual-477-'));
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-manual-order-477-0123456789',
}, stdio: ['ignore', 'pipe', 'pipe'] });
function client() {
  let jar = '';
  const call = async (path, opts = {}) => {
    const r = await fetch(BASE + path, { ...opts, headers: {
      'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';'); const [k, v] = pair.split('=');
      jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '='))
        .concat(v ? [pair] : []).join('; ');
    }
    const text = await r.text();
    let data = {}; try { data = JSON.parse(text); } catch { /* html */ }
    return { status: r.status, text, data };
  };
  return call;
}
const post = (c, path, body) => c(path, { method: 'POST', body: JSON.stringify(body) });
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* إقلاع */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const health = await (await fetch(BASE + '/api/health')).json();
  ok(health.version >= 477, `النسخة 477 فأعلى (${health.version})`);

  const admin = client();
  const s = await post(admin, '/api/signup', { fullName: 'مدير وهمي',
    phone: '0912345600', username: 'owner477', password: 'owner-pass-477' });
  ok(s.status === 201, 'تسجيل مدير وهمي');

  // بلا منتجات متاحة: لا إضافة
  let r = await post(admin, '/api/orders/manual', { product: 'منتج وهمي',
    customer_name: 'زبون وهمي', phone: '0912345671', quantity: 1, price: 100 });
  ok(r.status === 400 && /لا منتجات متاحة/.test(r.data.error || ''),
    'بلا منتجات متاحة تُرفض الإضافة بتنبيه واضح');

  const p = await post(admin, '/api/products', { sheetName: 'منتج وهمي',
    purchasePrice: 40, variants: [{ variant_name: 'أسود', sku: '9001' }],
    campaignNames: [] });
  ok(p.status === 201, 'إنشاء منتج وهمي في قسم المنتجات');
  const variantId = p.data.product?.variants?.[0]?.id
    || p.data.productCatalog?.[0]?.variants?.[0]?.id;
  ok(!!variantId, 'للمتج متغير مسجل بمعرف');

  const zones = await admin('/api/delivery/zones?full=1');
  const zone = zones.data.zones?.[0];
  const subzone = zone?.subzones?.[0];
  ok(!!zone && !!subzone, 'مناطق التوصيل متاحة للبوب أب');

  // منتج غير متاح لا يمر
  r = await post(admin, '/api/orders/manual', { product: 'منتج مخترع',
    customer_name: 'زبون وهمي', phone: '0912345671', quantity: 1, price: 100 });
  ok(r.status === 400, 'منتج خارج دروب داون المنصة مرفوض');

  // إضافة كاملة بنفس تفاصيل الشيت
  r = await post(admin, '/api/orders/manual', { product: 'منتج وهمي',
    customer_name: 'زبون وهمي', phone: '+218912345671', quantity: 2,
    zoneId: zone.id, subzoneId: subzone.id, variantId,
    status: '', price: 200, delevery: '', calls: '', notes: 'ملاحظة وهمية' });
  ok(r.status === 201 && r.data.order?.id, `أُضيفت الطلبية (${r.status})`);
  const o = r.data.order;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' })
    .format(new Date());
  ok(o.day === today && !o.status, `واردة اليوم بلا حالة (${o.day} / ${o.status || 'بدون'})`);
  ok(o.phone === '0912345671' && o.quantity === 2 && o.price === 200,
    'الهاتف مطبَّع والكمية والسعر كما أُدخلا');
  ok(o.total === 200 + (o.delevery || 0) && o.delevery === Number(subzone.fee),
    `التوصيل من الفرعية والإجمالي مجموع (${o.delevery} / ${o.total})`);
  ok(o.wilaya === zone.name && (o.commune === subzone.name
    || o.subzone_name === subzone.name), 'المنطقة والفرعية بأسماء القائمة');
  ok(o.variant === 'أسود' && o.notes === `variant:${variantId}`,
    'المتغير محفوظ كنص وكمعرف كما في الجدول');
  ok(o.order_notes === 'ملاحظة وهمية', 'الملاحظات محفوظة');

  // نفس الهاتف والمنتج لا يدخل ثانية
  r = await post(admin, '/api/orders/manual', { product: 'منتج وهمي',
    customer_name: 'زبون وهمي', phone: '0912345671', quantity: 1, price: 100 });
  ok(r.status === 409, 'نفس الهاتف والمنتج مرفوض بهوية هاتف+منتج');

  // حالة مؤكدة مختارة يدويًا تُحترم وتُحسب مؤكدة
  r = await post(admin, '/api/orders/manual', { product: 'منتج وهمي',
    customer_name: 'زبون ثانٍ وهمي', phone: '0912345672', quantity: 1,
    status: 'مؤكدة', price: 100, delevery: 15 });
  ok(r.status === 201 && r.data.order.status === 'مؤكدة'
    && !!r.data.order.confirmed_at && r.data.order.total === 115,
    'المؤكدة المختارة يدويًا مؤكدة بتاريخ تأكيد وإجمالي صحيح');

  // إشعار طلب جديد وصل
  const boot = await admin('/api/bootstrap');
  ok((boot.data.notifications || []).some((x) => /طلب جديد/.test(x.title || '')),
    'إشعار طلب جديد موجود بعد الإضافة اليدوية');
  ok((boot.data.orders || []).filter((x) => x.product === 'منتج وهمي').length === 2,
    'الطلبيتان ظاهرتان في بيانات صفحة الطلبيات');

  // العامل لا يضيف (تعديل جديد للمدير فقط)
  await post(admin, '/api/users', { fullName: 'عامل وهمي', username: 'worker477',
    password: 'worker-pass-477', role: 'confirmation' });
  const worker = client();
  await post(worker, '/api/login', { username: 'worker477',
    password: 'worker-pass-477', roleIntent: 'worker' });
  r = await post(worker, '/api/orders/manual', { product: 'منتج وهمي',
    customer_name: 'زبون وهمي', phone: '0912345673', quantity: 1, price: 100 });
  ok(r.status === 403, 'العامل لا يستطيع الإضافة اليدوية');

  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  ok(app.includes('add-manual-order-btn') && app.includes('korvexManualOrderPopup')
    && app.includes('/api/orders/manual'),
    'الواجهة: زر إضافة طلب وبوب أب يرسل لنقطة الإضافة');
  ok(app.includes('mo-product') && app.includes('K.catalog')
    && app.includes('mo-zone') && app.includes('mo-total'),
    'البوب أب: دروب داون منتج ومنطقة وإجمالي تلقائي');
} finally {
  proc.kill('SIGTERM');
}
console.log(`\nmanual-order-477: ${n}/${n}`);
