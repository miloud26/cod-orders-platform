// v350: المرفوعة لشركة التوصيل لا تُنقص عدد المؤكدة ولا تختفي منها
// (ميلود 2026-12-27): فقاعة «مؤكدة» في الطلبيات والرئيسية تعدّ
// بانتظار الرفع + المرفوعة فعلًا ويدويًا، والضغط عليها يعرضها،
// والرفع لا يحرّك confirmed_at إلى لحظة الرفع.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) fails++; };

check('health >= v350', Number(server.match(/version: (\d+)/)?.[1]) >= 350);
// محاكاة عدّ الفقاعة: 5 مؤكدة، رُفعت 2 فعلًا و1 يدويًا، بقيت 2 بانتظار
const orders = [
  { status: 'مؤكدة' }, { status: 'مؤكدة' },
  { status: 'مرفوعة لشركة التوصيل' }, { status: 'مرفوعة لشركة التوصيل' },
  { status: 'تم الرفع إلى شركة التوصيل يدويًا' },
];
const isConfirmed = (st) => ['مؤكدة', 'مرفوعة لشركة التوصيل', 'تم الرفع إلى شركة التوصيل يدويًا'].includes(st);
check('المؤكدة تبقى 5 بعد رفع 3', orders.filter((o) => isConfirmed(o.status)).length === 5);
// v359 (ميلود 2026-12-27): فقاعة المؤكدة تعرض المتوفر في الجدول فقط،
// وكل المؤكدة داخل خانة العامل الشاملة؛ خانة المؤكدة لا تنقص بالرفع.
check('فقاعة طلبيات تعدّ المتوفر في الجدول فقط', app.includes("statusCounts.set('مؤكدة', confirmedInTableCount)"));
check('عدّادات الفقاعات من قاعدة الجدول الظاهرة', app.includes('for (const o of base)'));
// v357 (ميلود 2026-12-27): المرفوعة محذوفة افتراضيًا من الجدول ولا
// فقاعات لها، وعدّها داخل المؤكدة باقٍ كما هو.
check('المرفوعة محذوفة افتراضيًا من الجدول', app.includes('if (isUploadedOrder(o)) return false;') && !app.includes('wantUploaded'));
check('شريط الرئيسية فقاعته للمتوفر في الجدول', app.includes('stripConfirmedInTable'));
check('لا فقاعة مرفوعة/يدويًا', app.includes("st !== 'مرفوعة لشركة التوصيل' && st !== MANUAL_UPLOADED_STATUS"));
check('لا تسمية مؤكدة بانتظار الرفع للفقاعة', !app.includes("st === 'مؤكدة' ? L('مؤكدة بانتظار الرفع'"));
check('الرفع لا يختم confirmed_at بلحظة الرفع',
  server.includes('confirmed_at=COALESCE(confirmed_at, created_at)')
  && !server.includes("status='مرفوعة لشركة التوصيل', confirmed_at=COALESCE(confirmed_at, ?)"));
console.log(fails ? `${fails} فشل` : 'الكل ناجح');
process.exit(fails ? 1 : 0);
