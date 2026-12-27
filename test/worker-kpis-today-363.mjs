// v363 (ميلود 2026-12-27): لوحة طلبيات عامل التأكيد كل شيء كما هو،
// والخانات ثلاث لليوم فقط: الواردة والمؤكدة والمرفوعة اليوم، كل
// واحدة بتاريخ حدثها، والجدول كل الطلبيات المتاحة للعمل عليها.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src', 'styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) fails++; };

check('health >= v363', Number(server.match(/version: (\d+)/)?.[1]) >= 363);
// مثال عددي: واردة دخلت اليوم 5 وأمس 11 فالخانة 5؛ مؤكدة اليوم 4
// (منها مرفوعة ومؤجلة) ومؤكدة أمس 6 فالخانة 4؛ مرفوعة اليوم
// شحنتا شركة + يدوية واحدة = 3، ومرفوعة أمس لا تدخل.
const today = new Date(); today.setHours(10, 0, 0, 0);
const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
const iso = (d) => d.toISOString();
const orders = [
  ...Array.from({ length: 3 }, () => ({ created_at: iso(today), status: 'بدون حالة' })),
  ...Array.from({ length: 5 }, () => ({ created_at: iso(yesterday), status: 'بدون حالة' })),
  { created_at: iso(yesterday), confirmed_at: iso(today), status: 'مؤكدة' },
  { created_at: iso(yesterday), confirmed_at: iso(today), status: 'مرفوعة لشركة التوصيل' },
  { created_at: iso(today), confirmed_at: iso(today), status: 'مؤكدة مؤجلة' },
  { created_at: iso(today), confirmed_at: iso(today), status: 'تم الرفع إلى شركة التوصيل يدويًا', manual_uploaded_at: iso(today) },
  ...Array.from({ length: 6 }, () => ({ created_at: iso(yesterday), confirmed_at: iso(yesterday), status: 'مؤكدة' })),
];
const ships = [
  { ref_number: 'ORD-1', status_code: 'PKH', company_created_at: iso(today) },
  { ref_number: 'ORD-2', status_code: 'DTR', company_created_at: iso(today) },
  { ref_number: 'ORD-3', status_code: 'RJCT', company_created_at: iso(today) },
  { ref_number: 'ORD-4', status_code: 'PKH', company_created_at: iso(yesterday) },
];
const dayOf = (v) => new Date(v).toDateString();
const isToday = (v) => v && dayOf(v) === dayOf(today);
const isConf = (st) => ['مؤكدة', 'مؤكدة مؤجلة', 'مرفوعة لشركة التوصيل', 'تم الرفع إلى شركة التوصيل يدويًا'].includes(st);
check('واردة اليوم 5 لا كلها', orders.filter((o) => isToday(o.created_at)).length === 5);
check('مؤكدة اليوم 4 شاملة المرفوعة والمؤجلة',
  orders.filter((o) => isConf(o.status) && isToday(o.confirmed_at)).length === 4);
check('مرفوعة اليوم 3: شحنتا شركة بلا RJCT + يدوية',
  ships.filter((x) => x.status_code !== 'RJCT' && isToday(x.company_created_at)).length
  + orders.filter((o) => o.status === 'تم الرفع إلى شركة التوصيل يدويًا' && isToday(o.manual_uploaded_at)).length === 3);
// الكود نفسه
check('الواردة بتاريخ دخولها اليوم', app.includes("const workerTodayIncoming = state.orders.filter((o) => inPeriod(incomingAt(o), 'today')).length;"));
check('المؤكدة بتاريخ تأكيدها اليوم', app.includes("const workerTodayConfirmed = state.orders.filter((o) => confirmedAt(o) && inPeriod(confirmedAt(o), 'today')).length;"));
check('المرفوعة الفعلية بتاريخ الشركة اليوم بلا RJCT',
  app.includes("x.status_code !== 'RJCT' && inPeriod(x.company_created_at, 'today')"));
check('المرفوعة اليدوية اليوم بلا شحنة شركة',
  app.includes("isManualUploaded(o) && inPeriod(manualUploadedAt(o), 'today')"));
check('ثلاث خانات اليوم فوق الجدول',
  app.includes("workerTodayIncoming, 'الطلبات الواردة'") && app.includes("workerTodayConfirmed, 'الطلبات المؤكدة'")
  && app.includes("workerTodayUploaded, 'الطلبات المرفوعة'") && app.includes('${workerKpis}\n    ${scopedProduct ?'));
check('لا خانة كل الوقت عند العامل', !app.includes("kpi-sub\">كل الوقت</div>')}\n      ${kpi('✅'"));
check('الجدول كل المتاحة كل الوقت كما هو',
  app.includes('const visibleAll = baseAll.filter((o) => !isUploadedOrder(o));')
  && app.includes("bubble('', L('الكل (كل الوقت)', 'All (all time)'), base.length"));
check('ثلاث خانات في صف واحد', css.includes('.grid.kpi.worker-orders-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}'));
console.log(fails ? `${fails} فشل` : 'الكل ناجح');
process.exit(fails ? 1 : 0);
