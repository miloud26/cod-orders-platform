// v343: هيستوري الطلبية في جدول الطلبات (مدير أو عامل) مثل سجل
// البحث حرفيًا: معلومات بسيطة وخط زمني واحد، بلا أقسام مفصلة.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v365', server.includes('version: 373'));

// زر الهيستوري في جدول الطلبات يفتح openOrderDetail
check('زر الهيستوري في الجدول', app.includes('work-icon-btn detail-btn')
  && app.includes("document.querySelectorAll('.detail-btn')")
  && app.includes('openOrderDetail(Number(el.dataset.id), el)'));

// openOrderDetail يفوض لنفس دالة سجل البحث حرفيًا
const fnStart = app.indexOf('async function openOrderDetail');
const fn = app.slice(fnStart, app.indexOf('// ---------- مودال عام ----------', fnStart));
check('نفس دالة سجل البحث', fn.includes('return openSearchOrderDetail(id, opener);'));
check('لا أقسام مفصلة قديمة', !fn.includes('الطلبية الآن')
  && !fn.includes('كل ما مرت به في قاعدة البيانات')
  && !fn.includes('هيستوري شركة التوصيل المحفوظ')
  && !fn.includes('السحبات المالية المرتبطة')
  && !fn.includes('عمليات مسجلة في التدقيق')
  && !fn.includes('order-history-body'));

// الدالة المشتركة: معلومات بسيطة + خط زمني (كما في البحث)
const searchFn = app.slice(app.indexOf('async function openSearchOrderDetail'),
  app.indexOf('function renderDashboard'));
for (const label of ['الزبون', 'رقم الهاتف', 'المنتج', 'الكمية', 'SKU', 'المنطقة والمنطقة الفرعية'])
  check('معلومة بسيطة: ' + label, searchFn.includes(`field('${label}'`));
check('خط زمني واحد', searchFn.includes('history-timeline search-detail-timeline')
  && searchFn.includes('إنشاء الطلب في الشيت') && searchFn.includes('دخول المنصة')
  && searchFn.includes('الإسناد إلى عامل التأكيد') && searchFn.includes('غيّرها: ')
  && searchFn.includes('companyHistory'));

// للمدير والعامل معًا: لا حجب بالدور حول زر الهيستوري/الدالة،
// والخادم يقيّد العامل بطلبياته في نفس نقطة الأحداث
check('لا حجب دور عن الهيستوري', !fn.includes('isAdmin') && !fn.includes('isConfirmation'));
check('أحداث الخادم مقيدة للعامل بطلبياته',
  server.includes('/events') && server.includes('assignedWorker'));

console.log(`\n${n - bad}/${n} ناجح`);
process.exit(bad ? 1 : 0);
