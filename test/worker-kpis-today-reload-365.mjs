// v365 (ميلود 2026-12-27): خانات العامل الثلاث لليوم فقط لا تظهر
// عنده وما تزال «كل الوقت» — السبب تبويب مفتوح من قبل نشر v363
// والتحديث الصامت يبدّل البيانات لا الواجهة. نبضة الحضور تحمل
// إصدار الخادم، والواجهة تعيد التحميل مرة واحدة عند إصدار أحدث.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src', 'styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const build = readFileSync(join(ROOT, 'scripts', 'build-frontend.mjs'), 'utf8');
let fails = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) fails++; };
const version = Number(server.match(/ok: true, version: (\d+)/)?.[1]);
check('health >= v365', version >= 365, String(version));
check('نبضة الحضور تحمل إصدار الخادم نفسه',
  new RegExp(`version: ${version},\\s+forceRefresh: forceRefreshSignal\\(\\)`).test(server));
check('الواجهة تعرف إصدارها المحمّل ويختمه البناء',
  app.includes("const LOADED_UI_VERSION = Number('__KORVEX_VERSION__') || 0;")
  && build.includes(".replaceAll('__KORVEX_VERSION__', VERSION)"));
check('إعادة تحميل مرة واحدة فقط عند إصدار أحدث',
  app.includes('if (!v || !LOADED_UI_VERSION || v <= LOADED_UI_VERSION || uiReloadPurging) return;')
  && app.includes("sessionStorage.getItem(key)") && app.includes('location.reload();'));
check('لا مقاطعة بوب أب ولا كتابة جارية',
  app.includes("$('#modal-root')?.children.length")
  && app.includes("['INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(document.activeElement?.tagName || '')"));
check('النبضة تستدعي فحص الإصدار', app.includes('reloadIfNewUiVersion(r.version); handleForceRefresh(r.forceRefresh);'));
// خانات اليوم الثلاث للعامل فقط كما هي
check('ثلاث خانات اليوم للعامل فقط',
  app.includes('const workerKpis = isConfirmation() && !scopedProduct ?')
  && app.includes("workerTodayIncoming, 'الطلبات الواردة', '<div class=\"kpi-sub\">اليوم</div>'")
  && app.includes("workerTodayConfirmed, 'الطلبات المؤكدة', '<div class=\"kpi-sub\">اليوم · تشمل المرفوعة</div>'")
  && app.includes("workerTodayUploaded, 'الطلبات المرفوعة', '<div class=\"kpi-sub\">اليوم · فعلًا ويدويًا</div>'"));
check('لا خانة كل الوقت عند العامل', !/workerToday\w+, '[^']+', '<div class="kpi-sub">كل الوقت/.test(app));
check('الخانات الثلاث في صف واحد بأولوية CSS كاملة',
  css.includes('.grid.kpi.worker-orders-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}'));
console.log(fails ? `${fails} فشل` : 'الكل ناجح');
process.exit(fails ? 1 : 0);
