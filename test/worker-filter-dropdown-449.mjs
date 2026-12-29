// v449 ميلود: خانة بحث دروب داون أنيقة في الأعلى في الطلبيات
// والتتبع لفلترة الطلبيات حسب العامل المسندة إليه، والأولوية في
// ترتيب خانات البحث: العامل ثم البحث العام ثم المنتج.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) fails++;
};

check('النسخة 452', (server.match(/version: 464/g) || []).length === 2);

// ترتيب الخانات في الطلبيات: عامل، بحث عام، منتج، منطقة
const gridAt = app.indexOf('korvex-top-search-grid');
const grid = app.slice(gridAt, app.indexOf('dorvilo-work-bubbles', gridAt));
check('طلبيات: العامل أولًا', grid.indexOf('work-worker') > -1
  && grid.indexOf('work-worker') < grid.indexOf('id="work-search"'));
check('طلبيات: البحث العام قبل المنتج', grid.indexOf('id="work-search"') < grid.indexOf('id="work-product"'));
check('طلبيات: فلتر العامل يطبق على القاعدة والجدول',
  (app.match(/korvexWorkerHit\(t\)/g) || []).length >= 2);
check('طلبيات: فلتر العامل للمدير فقط', app.includes('korvexWorkWorker = Me() ?'));
check('طلبيات: حالة العامل محفوظة عبر التحديث الصامت',
  app.includes('worker: K.workWorker') && app.includes('K.workWorker = t.work.worker'));

// ترتيب الخانات في التتبع: عامل، بحث عام، منتج
const shipAt = app.indexOf('korvexShipTopSearch =');
const shipRow = app.slice(shipAt, app.indexOf('e("#content").innerHTML', shipAt));
check('تتبع: العامل أولًا', shipRow.indexOf('ship-worker') > -1
  && shipRow.indexOf('ship-worker') < shipRow.indexOf('id="company-search"'));
check('تتبع: البحث العام قبل المنتج',
  shipRow.indexOf('id="company-search"') < shipRow.indexOf('ship-product'));
check('تتبع: صف البحث في الأعلى في بطاقتي المدير والعامل',
  (app.match(/\$\{korvexShipTopSearch\}/g) || []).length === 2);
check('تتبع: فلتر المنتج يطبق على المعروض والفقاعات',
  app.includes('korvexShipProductHit(e)') && app.includes('return korvexHit && korvexShipProductHit(e)'));
check('تتبع: فقاعات العمال المكررة أزيلت لصالح الدروب داون',
  !app.includes('</div>${X}`'));
check('ربط اختيار العامل والمنتج في التتبع',
  app.includes('"ship-worker": v =>') && app.includes('"ship-product": v =>'));

// الدروب داون نفسه: بحث داخلي وعدّادات وبلا إسناد
const start = app.indexOf('function korvexSearchDropdown');
const end = app.indexOf('\nfunction Ge(', start);
const code = app.slice(start, end);
const a = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const K = { workers: [
  { id: 4, username: 'sara', full_name: 'Sara', person_code: 'CONF-004', active: 1 },
  { id: 8, username: 'omar', full_name: 'Omar', person_code: 'CONF-008', active: 0 },
] };
const Ye = (w) => w.full_name;
const Fe = (w) => w.person_code || '';
const korvexWorkerNameOnly = (w) => w.full_name || w.username;
const k = (q, text) => !q || String(text).toLowerCase().includes(String(q).toLowerCase());
const { korvexSearchDropdown, korvexWorkerFilterOptions } =
  new Function('a', 'K', 'Ye', 'Fe', 'korvexWorkerNameOnly', 'k',
    `${code}; return { korvexSearchDropdown, korvexWorkerFilterOptions };`)(a, K, Ye, Fe, korvexWorkerNameOnly, k);

const counts = new Map([[4, 12], [8, 3], [0, 2]]);
const options = korvexWorkerFilterOptions(counts, '4');
check('خيارات العمال بعدّاداتهم', options[0].label === 'Sara' && options[0].count === 12
  && options[1].count === 3 && options[1].sub.includes('موقوف'));
check('بلا إسناد خيار صريح بعدّاده',
  options.some((o) => o.value === 'none' && o.count === 2));
const html = korvexSearchDropdown({
  scope: 'work-worker', label: 'العامل المسندة إليه', placeholder: 'ابحث عن عامل…',
  value: '4', allValue: 'all', allLabel: 'كل العمال', allCount: 17, options,
});
check('المختار ظاهر في الزر مع عدّاده', html.includes('korvex-dd-btn-text">Sara<')
  && html.includes('korvex-dd-count">12<'));
check('بحث داخل القائمة', html.includes('korvex-dd-input') && html.includes('ابحث عن عامل…'));
check('كل العمال وبلا إسناد في القائمة', html.includes('كل العمال') && html.includes('بلا إسناد'));
check('المختار معلّم بصح', html.includes('is-active') && html.includes('korvex-dd-check'));
check('بحث بالمعرف واسم المستخدم', html.includes('CONF-004') && html.includes('@sara'));

// التنسيق بستايل KORVEX ووضع ليلي وهاتف
check('تنسيق الدروب داون كحلي/برتقالي', css.includes('.korvex-dd-btn')
  && css.includes('#FE5905') && css.includes('.korvex-dd-menu'));
check('وضع ليلي وهاتف', css.includes('body.dark .korvex-dd-menu')
  && css.includes('@media(max-width:560px){.korvex-top-search-grid'));

if (fails) process.exit(1);
console.log('worker-filter-dropdown-449: كل الفحوص ناجحة');
