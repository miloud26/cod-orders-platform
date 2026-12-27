import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const bundle = readFileSync(join(ROOT, 'public', 'app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'public', 'styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let fails = 0;
const check = (name, ok) => { console.log(`${ok ? '✅' : '❌'} ${name}`); if (!ok) fails++; };
check('health v341', server.includes('version: 341'));
check('فقاعات عمال التتبع في المصدر', app.includes('عمال التتبع:') && app.includes('data-ship-worker'));
check('كل العمال وبلا إسناد', app.includes("'كل العمال'") && app.includes("'بلا إسناد'"));
check('الفلتر يعمل مع الحالة والبحث', app.includes('const aShownAll = aBase.filter(shipWorkerHit)')
  && app.includes('const csShown = csBase.filter(shipWorkerHit)'));
check('العدّاد من مجموعة الحالة الحالية', app.includes('workerBubblesHtml(aBase, aWorkerBubble)')
  && app.includes('workerBubblesHtml(csBase,'));
check('العامل المتاح فقط بطلبيات مسندة', app.includes('w.active && (counts.get(Number(w.id)) || 0) > 0'));
check('الضغط ثانية يلغي الفلتر', app.includes("state.shipWorkerFilter === v ? 'all' : v"));
check('الحزمة المنشورة فيها الفقاعات', bundle.includes('عمال التتبع') && bundle.includes('data-ship-worker'));
check('تنسيق فقاعات العمال منشور', css.includes('.dorvilo-worker-bubbles') && css.includes('.ship-worker-chip.active'));
if (fails) process.exit(1);
