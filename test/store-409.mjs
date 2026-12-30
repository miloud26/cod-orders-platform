// v409 ميلود: تاب المتجر فوق نظرة عامة + تحكم فئات/منتجات/تخصيص
// + واجهة زبائن بمناطق موحدة 133/481 + طلب يدخل KORVEX بلا تكرار
// + كرون تيليغرام مستقل + منع تكرار + فقاعة العدد وحدها تتحرك.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const styles = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
const navStore = app.indexOf("view: 'store', icon: 'store'");
const navOverview = app.indexOf("view: 'overview'", navStore);
ok(navStore > 0 && navOverview > navStore, 'تاب المتجر فوق نظرة عامة في الجانب');
ok(app.includes("renderStore") && app.includes('عرض المتجر') && !app.includes('عرض مباشر للمتجر'),
  'واجهة تحكم المتجر وزر عرض المتجر بلا عرض مباشر');
const cronWf = readFileSync(join(ROOT, '.github/workflows/korvex-cron.yml'), 'utf8');
ok(cronWf.includes('/api/cron/tick') && vercel.crons?.[0]?.path === '/api/cron/tick'
  && vercel.rewrites.some((r) => r.source === '/store')
  && vercel.rewrites.some((r) => r.source.startsWith('/shop/')),
  'كرون GitHub Actions كل 5 دقائق وروابط store/shop في النشر');
ok(serverJs.includes('telegram_sent_keys')
  && !serverJs.includes('->${ev.code}:${Date.now()}'),
  'منع تكرار تيليغرام بمفتاح ثابت لا وقت متغير');
ok(styles.includes('.status-pill.work-monitor-pulse .n')
  && styles.includes('.status-pill.work-monitor-pulse { animation: none; }'),
  'فقاعة العدد وحدها تتحرك لا حبة الحالة كلها');
ok(app.includes('if (!workQueue) return'),
  'موثوقية الهاتف في صفحة الطلبيات فقط');

const PORT = 3409 + 100, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-409-'));
const dbPath = join(tmp, 'test.db');
let proc = null; let jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: dbPath,
  APP_SECRET: 'test-secret-store-409-0123456789abcdef',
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
  // مساحة المالك (1): منتجات libya-store منقولة حرفيًا
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner409', password: 'Owner-pass-409', fullName: 'مالك' }) });
  ok(r.status === 200 || r.status === 201, 'إعداد المالك');
  r = await call('/api/store');
  ok(r.data.products.length === 19
    && r.data.products.some((p) => p.code === 'l-10' && p.price === 799)
    && r.data.categories.length >= 10,
    `منتجات libya-store منقولة: ${r.data.products.length} منتجًا بأسعارها`);
  r = await call('/api/storefront/owner409');
  ok(r.data.products.length === 19 && r.data.zones.length === 133
    && r.data.zones.reduce((a, z) => a + z.subzones.length, 0) === 481,
    'واجهة الزبائن بالمنتجات ومناطق موحدة 133/481');
  const tripoli = r.data.zones.find((z) => z.name === 'طرابلس');
  const airport = tripoli.subzones.find((sz) => sz.name === 'طريق المطار');
  // طلب زبون يدخل KORVEX
  const orderBody = { productCode: 'l-11', customerName: 'زبون متجر',
    phone: '0912345678', zoneId: tripoli.id, subzoneId: airport.id, quantity: 1 };
  r = await call('/api/storefront/owner409/order',
    { method: 'POST', body: JSON.stringify(orderBody) });
  ok(r.status === 201 && r.data.orderId && r.data.total > 0,
    `طلب متجر دخل KORVEX برقم ${r.data.orderId} ومجموع ${r.data.total}`);
  r = await call('/api/bootstrap');
  ok(r.data.orders.some((o) => o.phone === '0912345678'),
    'طلب المتجر ظاهر في طلبيات المنصة');
  // مستأجر جديد: متجر فارغ، فئة ومنتج وتخصيص، عزل كامل
  jar = '';
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'بائع جديد', phone: '0922345678', username: 'seller409',
    password: 'Seller-pass-409' }) });
  ok(r.status === 201, 'مستأجر جديد سجل');
  r = await call('/api/store');
  ok(r.data.products.length === 0, 'متجر المستأجر الجديد فارغ قابل للإعداد');
  r = await call('/api/store/categories', { method: 'POST',
    body: JSON.stringify({ name: 'فئة تجريبية' }) });
  const catId = r.data.id;
  ok(r.status === 201 && catId, 'إنشاء فئة في مساحة وهمية');
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج تجريبي', code: 't-1', categoryId: catId, price: 120,
    hashprice: 160, clr: 'أحمر, أزرق', size: 'M, L', featured: true }) });
  ok(r.status === 201 && r.data.product.hashprice === 160
    && r.data.product.clr.length === 2, 'إنشاء منتج بخانات data.js');
  r = await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeName: 'متجر تجريبي', storeMetaTitle: 'عنوان ميتا تجريبي',
    storeLogo: '/store-images/01/th.webp' }) });
  ok(r.data.settings.storeName === 'متجر تجريبي', 'تخصيص اسم/لوغو/ميتا حُفظ');
  r = await call('/api/storefront/seller409');
  ok(r.data.settings.storeName === 'متجر تجريبي'
    && r.data.settings.storeMetaTitle === 'عنوان ميتا تجريبي'
    && r.data.products.length === 1,
    'التخصيص والمنتج ظاهران في العرض المباشر، معزولان عن المالك');
  // عامل لا يتحكم بالمتجر
  await call('/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل متجر', username: 'storeworker409',
    password: 'Worker-pass-409', role: 'confirmation' }) });
  jar = '';
  await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'storeworker409', password: 'Worker-pass-409', roleIntent: 'worker' }) });
  r = await call('/api/store');
  ok(r.status === 403, 'العامل لا يفتح تحكم المتجر');
  // كرون: بلا ترويسة مرفوض، وبترويسة Vercel يعمل بلا متصفح
  jar = '';
  r = await call('/api/cron/tick');
  ok(r.status === 401, 'نبضة الكرون محمية');
  r = await call('/api/cron/tick?force=1', { headers: { 'x-vercel-cron': '1' } });
  ok(r.status === 200 && r.data.ok === true,
    'نبضة الكرون تعمل من الخادم بلا فتح المنصة');
  // صفحات المتجر تفتح
  for (const path of ['/shop/owner409', '/shop/owner409/product/l-10']) {
    const page = await fetch(BASE + path);
    ok(page.status === 200, `صفحة ${path} تفتح`);
  }
} finally {
  if (proc) proc.kill('SIGKILL');
}
console.log(`store-409: ${n}/${n}`);
