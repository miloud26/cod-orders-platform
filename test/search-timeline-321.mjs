// v321: تاب البحث سطر طلب + زر عرض التفاصيل فقط، والتفاصيل خانات
// عمودية وخط زمني كامل (شيت، منصة، إسناد، حالات ومن غيّرها، شركة).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v365', server.includes('version: 410'));
const searchFn = app.slice(app.indexOf('function searchResultsHtml'), app.indexOf('function renderDashboard'));
check('سطر طلب واحد', searchFn.includes('search-order-line'));
check('زر عرض التفاصيل في الأخير', searchFn.includes('search-detail-btn') && searchFn.includes('عرض التفاصيل'));
check('لا بطاقة مفصلة ولا تاريخ كله في النتائج',
  !searchFn.includes('order-card') && !searchFn.includes('تاريخ الطلب كله') && !searchFn.includes('crm_risk'));
check('التفاصيل تفتح الدرج المخصص', searchFn.includes('openSearchOrderDetail'));
for (const label of ['الزبون', 'رقم الهاتف', 'المنتج', 'الكمية', 'SKU', 'المنطقة والمنطقة الفرعية'])
  check('خانة ' + label, searchFn.includes(`field('${label}'`));
check('كل خانة في سطر', css.includes('.search-detail-fields{display:grid') && css.includes('.search-detail-field{'));
check('خط زمني عمودي', searchFn.includes('history-timeline search-detail-timeline'));
check('إنشاء الشيت ودخول المنصة',
  searchFn.includes('إنشاء الطلب في الشيت') && searchFn.includes('دخول المنصة'));
check('الإسناد بالاسم والمعرف',
  searchFn.includes('الإسناد إلى عامل التأكيد') && searchFn.includes('aw.name') && searchFn.includes('aw.code'));
check('كل حالة وحدها ومن غيّرها',
  searchFn.includes("e.type === 'status'") && searchFn.includes('غيّرها: '));
check('حالات شركة التوصيل حتى آخر حالة',
  searchFn.includes('companyHistory') && searchFn.includes('شركة التوصيل'));
check('الخادم يرسل عامل الإسناد', server.includes('assignedWorker') && server.includes('assignedAt: evOrder.assigned_at'));
console.log(`\n${n - bad}/${n} ناجح`);
process.exit(bad ? 1 : 0);
