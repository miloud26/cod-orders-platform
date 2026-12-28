// v346: رفراش يدوي واحد فقط — لا إعادة تحميل ثانية عند تولي
// Service Worker جديد التحكم بعد النشر.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v365+', /version: 3[5-9]\d|version: [4-9]\d\d/.test(server));
check('لا مستمع controllerchange يعيد التحميل', !app.includes("addEventListener('controllerchange'"));
check('لا swReloaded', !app.includes('swReloaded'));
check('تسجيل Service Worker باقٍ', app.includes("navigator.serviceWorker.register('/sw.js')"));
// v365: إعادة تحميل وحيدة عند إصدار واجهة أحدث من المحمّلة
// (تبويب قديم)، مرة واحدة لكل إصدار — لا رفراش مزدوج عند النشر.
// v404 حذف السوق الجزائري وتبديله، فبقيت إعادتان مقصودتان فقط.
// v407 الخروج صار انتقالًا نظيفًا لصفحة الدخول لا إعادة تحميل،
// فبقيت إعادة واحدة: إصدار أحدث مرة واحدة.
check('إعادة واحدة فقط: إصدار أحدث مرة واحدة، والخروج لصفحة الدخول',
  (app.match(/location\.reload\(\)/g) || []).length === 1
  && app.includes("location.replace('/login')")
  && app.includes('sessionStorage.getItem(key)'));

console.log(`single-refresh-346: ${n - bad}/${n}`);
if (bad) process.exit(1);
