import assert from 'node:assert';
import { readFileSync } from 'node:fs';
// v416: العودة من لوحة المتجر للوحة KORVEX تُظهر السايد بار فورًا بلا رفراش.
// السبب كان: store-dashboard-mode يُضاف في لوحة المتجر (يخفي #sidebar)
// ولا يُزال أبدًا، والتنقل SPA لا يعيد تحميل الصفحة.
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
// الإخفاء مربوط بالكلاس وحده
assert(css.includes('body.store-dashboard-mode #sidebar'), 'sidebar hidden only in store mode');
// كل رسم صفحة يضبط الكلاس حسب العرض الحالي: موجود في المتجر فقط
assert(app.includes('classList.toggle("store-dashboard-mode", "store" === K.view)'),
  'render toggles store mode by view');
// وصفحة منع الوصول تزيله أيضًا
assert(app.includes('classList.remove("store-dashboard-mode")'), 'access-denied clears store mode');
// زر العودة موجود ويرجع لنظرة عامة
assert(app.includes('العودة للوحة KORVEX') && app.includes('/overview'), 'return link');
assert(server.includes('version: 416'), 'server v416');
console.log('✓ العودة من المتجر تُظهر السايد بار فورًا بلا رفراش');
