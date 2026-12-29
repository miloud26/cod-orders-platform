// v422: بوب منتج جديد — حقول، داش، صور متعددة، وصف، باندل، كروس سيل، قفل
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
ok(!app.includes('sp-delevery') && !app.includes('سعر توصيل خاص'), 'لا خانة سعر توصيل في البوب');
ok(app.includes('افصل بين كل لون وآخر بعلامة داش'), 'الألوان بفاصل داش');
ok(app.includes('افصل بين كل مقاس وآخر بعلامة داش'), 'المقاسات بفاصل داش');
ok(app.includes('locked: !0') && app.includes('store-product-modal'), 'البوب مقفل لا يختفي إلا إغلاق/حفظ');
ok(app.includes('sp-bundle-calc') && app.includes('التخفيض:'), 'حساب تخفيض الباندل مباشرة');
ok(app.includes('sp-crossSellCode') && app.includes('اختر المنتج'), 'دروب داون منتجات الكروس سيل');
ok(app.includes('contenteditable') && app.includes('sp-desc-file'), 'وصف مثل الوورد مع رفع صور');
ok(css.includes('.sp-check input[type=checkbox]') && css.includes('appearance:none'),
  'تشيك بوكس أنيق بستايل KORVEX');
ok(app.includes('class="sp-check"><input type="checkbox" id="cat-active"'),
  'تشيك بوكس الفئة محاذٍ مع نصه');

const PORT = 3622, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-422-'));
let jar = '';
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-422-long-enough',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const img = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/setup', { method: 'POST', body: JSON.stringify({
    username: 'owner422', password: 'Owner-pass-422', fullName: 'مالك وهمي' }) });
  ok(r.status === 200 || r.status === 201, 'مساحة وهمية جاهزة');
  r = await call('/api/store/categories', { method: 'POST',
    body: JSON.stringify({ name: 'فئة وهمية', active: true }) });
  const catId = r.data.id;
  ok(catId > 0, 'فئة أُنشئت');
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج إضافي', code: 'x-1', price: 50 }) });
  ok(r.status === 201, 'منتج كروس سيل أُنشئ');
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج رئيسي', code: 'x-2', categoryId: catId, price: 100, hashprice: 140,
    delevery: 999, clr: 'أحمر - أزرق - أسود', size: 'M - L - XL',
    images: [img, img, img], descriptionImages: [img, img],
    description: '<p><b>وصف</b> جميل</p><script>alert(1)</script>',
    bundleEnabled: true, bundleName: 'قطعتان بسعر خاص', bundleQuantity: 2,
    bundleNotes: 'ملاحظة العرض', bundlePrice: 150,
    crossSell: true, crossSellCode: 'x-1', active: true, featured: true }) });
  ok(r.status === 201, 'منتج رئيسي حُفظ');
  const p = r.data.product;
  ok(p.category === 'فئة وهمية' && p.hashprice === 140, 'الفئة والسعر السابق محفوظان');
  ok(p.delevery === null, 'سعر التوصيل محذوف من الحفظ');
  ok(JSON.stringify(p.clr) === JSON.stringify(['أحمر', 'أزرق', 'أسود']), 'ألوان مفصولة بالداش');
  ok(JSON.stringify(p.size) === JSON.stringify(['M', 'L', 'XL']), 'مقاسات مفصولة بالداش');
  ok(p.images.length === 3 && p.thumbImage === img, 'ثلاث صور والثامبنيل الأولى');
  ok(p.descriptionImages.length === 2, 'صورتا وصف محفوظتان');
  ok(p.bundleEnabled && p.bundleDiscount === 50 && p.bundleDiscountPercent === 25,
    'باندل: تخفيض 50 د.ل = 25٪');
  ok(p.crossSell && p.crossSellCode === 'x-1', 'كروس سيل مربوط من الدروب داون');
  ok(!p.description.includes('script') && p.description.includes('<b>وصف</b>'),
    'الوصف منسّق ومنظّف من السكربت');
  r = await call('/api/storefront/owner422');
  const shown = r.data.products.find((x) => x.code === 'x-2');
  ok(shown && shown.images.length === 3 && shown.bundlePrice === 150,
    'يظهر مباشرة في المتجر بصوره وباندله');
  r = await call('/api/store');
  ok(r.data.zones.length === 133, 'كل المناطق الأساسية 133 في الشحن والشيت');
  const zone0 = r.data.zones.find((z) => z.name !== 'طرابلس');
  r = await call('/api/store/shipping', { method: 'PUT', body: JSON.stringify({
    deliveryHome: true, deliveryOffice: true,
    fees: [{ zoneId: zone0.id, fee: 77 }] }) });
  ok(r.status === 200 && r.data.zoneFees[zone0.id] === 77, 'سعر المنطقة حُفظ في قاعدة اليوزر');
  ok(r.data.settings.storeDeliveryHome === '1' && r.data.settings.storeDeliveryOffice === '1',
    'تفعيل مكتب ومنزل محفوظ');
  r = await call('/api/storefront/owner422');
  const zShown = r.data.zones.find((z) => z.id === zone0.id);
  ok(zShown.subzones.every((sz) => sz.fee === 77), 'السعر المعدل انعكس في فورم المتجر');
  r = await call('/api/storefront/owner422/order', { method: 'POST', body: JSON.stringify({
    productCode: 'x-2', customerName: 'زبون وهمي', phone: '0912345678',
    zoneId: zone0.id, subzoneId: zShown.subzones[0].id, quantity: 1 }) });
  ok(r.status === 201 && r.data.delevery === 77 && r.data.total === 177,
    'طلب فعلي بالسعر المعدل 77 والمجموع 177');
  console.log(`\n${n}/${n} ناجح`);
} finally { proc.kill(); }
