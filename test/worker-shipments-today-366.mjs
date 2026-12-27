// v366 (ميلود 2026-12-27): في لوحة عامل التأكيد صفحة التتبع
// والطلبيات: لا فلتر وقت نهائيًا، لا خانة مرفوعة (تظهر في
// الطلبيات)، والمسلمة والمرتجعة لليوم فقط لا أي وقت آخر.
// المدير يبقى بفلتره وخاناته كما هي.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) fails++; };
const version = Number(server.match(/ok: true, version: (\d+)/)?.[1]);
check('health >= v366', version >= 366, String(version));
// فترة خانات التتبع: اليوم قسرًا عند العامل، فترة المدير عنده
check('فترة خانات التتبع اليوم عند العامل فقط',
  app.includes("const shipKpiPeriod = confirmationView ? 'today' : state.shipPeriod;"));
check('المسلمة والمرتجعة بتلك الفترة لا بفترة محفوظة',
  app.includes("x.status_code === 'DTR' && inPeriod(x.delivered_or_returned_date, shipKpiPeriod)")
  && app.includes("RETURNED_CODES.includes(x.status_code)\n    && inPeriod(x.delivered_or_returned_date, shipKpiPeriod)"));
check('لا عدّ تتبع بفترة الشحنات المحفوظة مباشرة',
  !app.includes('inPeriod(x.delivered_or_returned_date, state.shipPeriod)'));
check('فلتر الوقت محذوف عند العامل وباقٍ عند المدير',
  app.includes("${confirmationView ? '' : periodBar(state.shipPeriod, 'ship-period-bar')}"));
check('خانة المرفوعة محذوفة عند العامل وباقية عند المدير',
  app.includes("${confirmationView ? '' : kpi('🏢', 'rgba(16,36,62,.08)', cUploadedCount, 'المرفوعة إلى الشركة في الفترة',"));
check('تسميتا اليوم عند العامل والفترة عند المدير',
  app.includes("confirmationView ? 'مسلّمة اليوم' : 'مسلّمة في الفترة'")
  && app.includes("confirmationView ? 'مرتجعة اليوم' : `مرتجعة في الفترة"));
console.log(fails ? `${fails} فشل` : 'الكل ناجح');
process.exit(fails ? 1 : 0);
