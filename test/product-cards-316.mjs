// v316: بطاقة كل منتج منفصلة بمسافات واضحة وجدول مقروء.
// تحديث ميلود: البطاقة والجدول ستاتيكيّان فقط، بلا أي حساب ديناميكي.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const bundle = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
const pubCss = readFileSync(join(ROOT, 'public/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const products = app.slice(app.indexOf('function renderProducts()'), app.indexOf('function renderInventory()'));
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? '✅' : '❌'} ${name}`); if (!ok) failures++; };
check('قائمة منتجات بلا حاوية بطاقة واحدة', app.includes('class="catalog-list"') && app.includes('catalog-list-title'));
check('عنوان وعدد متغيرات لكل منتج بلا ملخص حسابات', app.includes('catalog-card-head') && app.includes('catalog-variant-count') && !products.includes('catalog-card-summary'));
check('لا مرفوعة/مسلّمة/مرتجعة/قيد التوصيل في بطاقة المنتج', !/مرفوعة|مسلّمة|مرتجعة|قيد التوصيل/.test(products));
check('جدول ستاتيكي فقط: متغير وSKU وسعر شراء', products.includes('catalog-static-table')
  && products.includes('<th scope="col">المتغير</th><th scope="col">المعرف SKU</th><th scope="col">سعر الشراء</th>')
  && !products.includes('v.stats') && !products.includes('pr.unassigned')
  && !products.includes('نسبة التوصيل') && !products.includes('المستحق'));
check('SKU لا يلتف واسم المتغير واضح', app.includes('catalog-sku') && app.includes('catalog-variant-name') && css.includes('.catalog-sku{white-space:nowrap'));
check('مسافات وفصل واضح بين البطاقات', css.includes('.catalog-list{display:grid;gap:22px') && css.includes('.catalog-list .catalog-card{margin:0;padding:20px'));
check('الحزمة المنشورة فيها البطاقات الستاتيكية', bundle.includes('catalog-list') && bundle.includes('catalog-static-table') && !bundle.includes('catalog-card-summary') && pubCss.includes('.catalog-list{display:grid;gap:22px'));
check('health v337', server.includes('version: 337'));
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ بطاقات المنتجات الستاتيكية ناجح');
process.exit(failures ? 1 : 0);
