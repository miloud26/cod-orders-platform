// v481 ميلود: تحديث المتجر ولوحة تحكم المتجر فقط (v473/v474)
// لا يضيع عند بناء الواجهة من المصدر.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
const sf = readFileSync(join(ROOT, 'public/storefront.js'), 'utf8');
const sfHtml = readFileSync(join(ROOT, 'public/storefront.html'), 'utf8');
const css = readFileSync(join(ROOT, 'public/styles.css'), 'utf8');
ok(app.includes('ربط لوحة التحكم مع المتجر') && app.includes('store-link-modal')
  && app.includes('locked:!0') && app.includes('id="store-link-send" disabled'),
  'بوب أب ربط المتجر مقفل وزر الكود معطّل حتى اسم صحيح');
ok(app.includes('/api/store/link/username-check')
  && app.includes('/api/store/link/pending-code')
  && app.includes('كود ربط المتجر')
  && app.includes('أُرسل كود التحقق إلى لوحة تحكم المنصة KORVEX الأصلية'),
  'الكود في منصة KORVEX الأصلية فقط');
ok(!app.includes('مسجل الدخول:') && app.includes('كل الفئات')
  && app.includes('أيقونة المتجر') && !app.includes('أيقون المتجر')
  && !app.includes('الشحن والشيت'),
  'اليوزر مخفي وكلمات المتجر مصححة');
ok(app.includes('data-store-order-details') && app.includes('تفاصيل الطلب')
  && app.includes('في الشيت')
  && app.includes('رابط تمرير الطلبات إلى الشيت')
  && app.includes('رابط سحب الطلبات من الشيت وعرضها في لوحة التحكم') && app.includes('store-tpl-preview'),
  'تفاصيل طلب المتجر وحالة الشيت ومعاينة القوالب');
ok(sf.includes('demo-hero') && sf.includes('معاينة القالب')
  && sf.includes('أوزان قابلة للتعديل') && sf.includes('عباية أنيقة مطرزة')
  && sf.includes('فيتامينات يومية شاملة') && sf.includes('brandbar')
  && sf.includes('favicon.svg'),
  'منتجات وفئات افتراضية ستاتيك لكل ثيم وشعار واسم افتراضيان');
ok(sfHtml.includes('.demo-hero-art') && sfHtml.includes('body.tpl-sport')
  && sfHtml.includes('body.tpl-clothing') && sfHtml.includes('body.tpl-supplements'),
  'كل ثيم بعرضه الخاص في واجهة المتجر');
ok(css.includes('.store-link-modal') && css.includes('.store-tpl-preview')
  && css.includes('body.store-dashboard-mode #event-banner-root'),
  'أساليب ربط المتجر وعزل إشعارات المنصة عن لوحة المتجر');
console.log(`store-restore-481: ${n} ok`);
