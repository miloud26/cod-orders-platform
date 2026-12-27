// v357: المرفوعة فعلًا أو يدويًا تُحذف افتراضيًا تلقائيًا أول ما تُرفع
// (ميلود 2026-12-27)، لا نهائيًا: لا صفوف في جدول الطلبيات ولا فقاعات
// «مرفوعة»/«تم الرفع يدويًا»، وباقية في القاعدة والحسابات والتتبع.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) fails++; };

check('health >= v357', Number(server.match(/version: (\d+)/)?.[1]) >= 357);
check('جدول الطلبيات يخفي المرفوعة دائمًا', app.includes('if (isUploadedOrder(o)) return false;'));
check('لا مسار إظهار عند فلترة مؤكدة/الرفع', !app.includes('wantUploaded'));
check('طابور العمل بلا مرفوعة دائمًا', app.includes('const queueBase = base;'));
check('لا فقاعة مرفوعة/يدويًا في الطلبيات',
  app.includes("st !== 'مرفوعة لشركة التوصيل' && st !== MANUAL_UPLOADED_STATUS"));
check('لا فقاعة مرفوعة/يدويًا في شريط الرئيسية',
  app.includes("s2 !== 'مرفوعة لشركة التوصيل' && s2 !== MANUAL_UPLOADED_STATUS"));
check('فلتر قديم على الرفع يُصفَّر', app.includes("state.workStatus = '';") && app.includes("f.status = '';"));
// الحذف افتراضي لا نهائي: العدّ والحسابات باقية
check('عدّ المؤكدة شامل المرفوعة باقٍ', app.includes("statusCounts.set('مؤكدة', confirmedAllCount)"));
check('خانة المرفوعة في الرئيسية باقية', app.includes('الطلبات المرفوعة إلى شركة التوصيل'));
check('تعليم الرفع اليدوي باقٍ كإجراء', app.includes("data-status=\"${esc(v)}\"") && app.includes('MANUAL_UPLOADED_STATUS'));
console.log(fails ? `${fails} فشل` : 'الكل ناجح');
process.exit(fails ? 1 : 0);
