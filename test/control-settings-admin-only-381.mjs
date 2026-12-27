// v381 (ميلود 2026-12-27): إعدادات التحكم كاملة في دور المدير دون
// الآخرين حصرًا، أما ظهور الإشعارات في المنصة وأنيميشن الفقاعات
// فيظهر في لوحة تحكم العامل والمدير معًا.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };

check('health v381', server.includes('version: 390'));

// بطاقات التحكم في الإعدادات للمدير فقط في الواجهة، وبطاقة واحدة
// لخصائص التتبع لا مكررة.
check('بطاقة وقت العمل للمدير فقط', app.includes('${isAdmin() ? `<div class="card account-card" id="work-monitor-card">'));
check('بطاقة تيليغرام للمدير فقط', app.includes('${isAdmin() ? `<div class="card account-card" id="telegram-card">'));
check('بطاقة خصائص التتبع واحدة وللمدير فقط (نظيفة، والتفاصيل في بوب أب التعديل)',
  (app.match(/id="tracking-card"/g) || []).length === 1
  && app.includes('${isAdmin() ? `<div class="card account-card" id="tracking-card">')
  && (app.match(/id="tracking-form"/g) || []).length === 1);

// الخادم يمنع غير المدير من تغيير أي إعداد تحكم.
check('حفظ الإعدادات (وقت العمل/التتبع) للمدير خادميًا',
  /path === '\/api\/settings' && req\.method === 'PUT'\) \{\s*if \(!need\('admin'\)\) return;/.test(server));
check('ربط/إلغاء/حالة تيليغرام للمدير خادميًا',
  (server.match(/path === '\/api\/telegram\/(status|link)'[\s\S]{0,80}need\('admin'\)/g) || []).length >= 3);

// العامل لا تصله إعدادات التحكم في أي حمولة: لا وقت عمل ولا مناطق
// زمنية ولا تيليغرام ولا عتبات تتبع، فقط أثر صوت الإشعارات.
const confSettings = server.slice(server.indexOf('function confirmationSettings()'),
  server.indexOf('const settingsForUser'));
check('إعدادات العامل بلا تحكم: لا وقت عمل/تيليغرام/عتبات',
  !confSettings.includes('workMonitor') && !confSettings.includes('telegram:')
  && confSettings.includes('tracking: { notificationSound:'));
check('حالة المراقبة لغير المدير بلا config/tracking/telegram',
  server.includes("if (user && user.role !== 'admin') {\n      const { config, tracking, ...appearance } = safe;")
  && server.includes("if (user && user.role !== 'admin') return fallback;"));

// الظهور للعامل والمدير: أنيميشن الفقاعات والإشعارات بلا بوابة دور.
check('أنيميشن فقاعات الطلبيات بلا بوابة دور (عامل ومدير)',
  app.includes("const workCountBubbleAlert = (rows) => workMonitorActive()")
  && app.includes("workCountBubbleAlert(represented) ? ' work-monitor-pulse' : ''")
  && !app.includes('isAdmin() && workCountBubbleAlert'));
check('إشعارات المنصة تصل العامل والمدير (حصر العامل بطلبياته فقط)',
  server.includes("const roles = event.roles || ['admin', 'confirmation'];")
  && server.includes('scopedWorkerIds'));
check('حالة المراقبة للعامل تحمل الفقاعات والأولوية والأنيميشن',
  server.includes('const { config, tracking, ...appearance } = safe;')
  && server.includes('priorityOrderIds: [], animatedOrderIds: [], bubbleAlerts: {}'));

console.log(`${n - bad}/${n} control-settings-admin-only-381`);
process.exit(bad ? 1 : 0);
