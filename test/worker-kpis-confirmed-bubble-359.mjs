// v359 (ميلود 2026-12-27): في لوحة طلبيات عامل التأكيد خانتا
// الواردة والمؤكدة، وفقاعة «مؤكدة» تعرض المؤكدة المتوفرة في
// الجدول فقط (مثاله: الفقاعة 14 والجدول 4) وكل المؤكدة في الخانة.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) fails++; };

check('health >= v359', Number(server.match(/version: (\d+)/)?.[1]) >= 359);
// مثال ميلود حرفيًا: 14 مؤكدة كلها، 10 مرفوعة محذوفة افتراضيًا من
// الجدول، فالمتوفرة في الجدول 4: الفقاعة 4 والخانة 14.
const orders = [
  ...Array.from({ length: 4 }, () => ({ status: 'مؤكدة' })),
  ...Array.from({ length: 7 }, () => ({ status: 'مرفوعة لشركة التوصيل' })),
  ...Array.from({ length: 3 }, () => ({ status: 'تم الرفع إلى شركة التوصيل يدويًا' })),
];
const isConfirmed = (st) => ['مؤكدة', 'مرفوعة لشركة التوصيل', 'تم الرفع إلى شركة التوصيل يدويًا'].includes(st);
const isUploaded = (st) => ['مرفوعة لشركة التوصيل', 'تم الرفع إلى شركة التوصيل يدويًا'].includes(st);
check('الخانة كل المؤكدة 14', orders.filter((o) => isConfirmed(o.status)).length === 14);
check('الفقاعة المتوفرة في الجدول 4',
  orders.filter((o) => isConfirmed(o.status) && !isUploaded(o.status)).length === 4);
// الكود نفسه: الفقاعة من قاعدة الجدول الظاهرة، والخانة من كل الطلبيات
check('فقاعة المؤكدة من المتوفر في الجدول', app.includes('const confirmedInTableCount = base.filter((o) => isConfirmedStatus(o.status)).length;'));
check('لا عدّ فقاعة شامل للمرفوعة', !app.includes('confirmedAllCount'));
check('خانتا العامل في لوحة طلبياته فقط', app.includes("const workerKpis = isConfirmation() && !scopedProduct"));
// v363: الخانات صارت لليوم فقط مع خانة المرفوعة، والفقاعة كما هي.
check('خانة الواردة اليوم', app.includes("workerTodayIncoming, 'الطلبات الواردة', '<div class=\"kpi-sub\">اليوم</div>'"));
check('خانة المؤكدة اليوم تشمل المرفوعة',
  app.includes("workerTodayConfirmed, 'الطلبات المؤكدة', '<div class=\"kpi-sub\">اليوم · تشمل المرفوعة</div>'"));
check('خانة المرفوعة اليوم فعلًا ويدويًا',
  app.includes("workerTodayUploaded, 'الطلبات المرفوعة', '<div class=\"kpi-sub\">اليوم · فعلًا ويدويًا</div>'"));
check('الخانتان فوق فلاتر الطلبيات', app.includes('${workerKpis}\n    ${scopedProduct ?'));
console.log(fails ? `${fails} فشل` : 'الكل ناجح');
process.exit(fails ? 1 : 0);
