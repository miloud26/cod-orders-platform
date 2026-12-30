// صفحة الاعلانات لإعلانات الشركة فقط (تُنشر لاحقًا من لوحة السوبر
// ادمن)؛ الإشعارات لا تظهر فيها أبدًا — مكانها جرس الإشعارات فقط.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };

const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const bundle = readFileSync(join(ROOT, 'public/app.js'), 'utf8');

check('health v365', /version: 4[7-9][0-9]/.test(serverJs));
check('لا قائمة إشعارات غير مقروءة في الواجهة', !appJs.includes('unreadNotificationsHtml')
  && !appJs.includes('إشعارات غير مقروءة') && !appJs.includes('data-notif-open'));
const annonces = appJs.slice(appJs.indexOf('function renderAnnonces()'),
  appJs.indexOf('function donut('));
check('صفحة الاعلانات بلا أي إشعارات', annonces.length > 0
  && !annonces.includes('notifications') && !annonces.includes('unread'));
check('اعلانات الشركة وحدها باقية', annonces.includes('اعلانات الشركة')
  && annonces.includes('لا اعلانات جديدة حاليًا'));
check('جرس الإشعارات ولوحته باقيان', appJs.includes('openNotificationsPanel')
  && appJs.includes('data-notif-bell') && appJs.includes('data-notif-panel-open'));
check('الحزمة المنشورة بلا قائمة إشعارات في الاعلانات',
  !bundle.includes('إشعارات غير مقروءة') && bundle.includes('اعلانات الشركة'));

console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص v352 ناجحة');
process.exit(failures ? 1 : 0);
