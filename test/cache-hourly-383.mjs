// v383 (ميلود 2026-12-27): نظام داخلي في المنصة كلها — مديرين
// وعمالًا وزوارًا — يحذف كاش الواجهة تلقائيًا كل ساعة حتى تصل
// التحديثات الأخيرة، دون أي فقد للبيانات: لا جلسة ولا كوكيز ولا
// تخزين محلي ولا IndexedDB ولا إعادة تحميل تقاطع عملًا غير محفوظ.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8');
const hourly = read('frontend-src', 'cache-hourly.js');
const sw = read('frontend-src', 'sw.js');
const app = read('frontend-src', 'app.js');
const server = read('server.js');
const build = read('scripts', 'build-frontend.mjs');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v383', server.includes('version: 410'));
check('الحذف كل ساعة حرفيًا', hourly.includes('var HOUR_MS = 60 * 60 * 1000;')
  && hourly.includes('Date.now() - lastPurgeAt() >= HOUR_MS'));
check('فحص كل دقيقة ومع العودة للتبويب والشبكة',
  hourly.includes('setInterval(checkHourly, 60 * 1000)')
  && hourly.includes("document.addEventListener('visibilitychange'")
  && hourly.includes("window.addEventListener('online', checkHourly)"));
check('ختم آخر حذف يمنع تكرار تبويبات المدير والعامل',
  hourly.includes("var KEY = 'korvexCachePurgedAt';") && hourly.includes('stamp(Date.now());'));
check('فشل الحذف يسترجع الختم فتُعاد المحاولة',
  hourly.includes('if (!ok) stamp(previous);'));
check('لا مسح تخزين محلي ولا جلسة ولا كوكيز ولا IndexedDB',
  !hourly.includes('localStorage.clear') && !hourly.includes('sessionStorage.clear')
  && !hourly.includes('document.cookie') && !hourly.includes('indexedDB')
  && !sw.includes('indexedDB'));
check('الحذف لكاش الهيكل فقط', hourly.includes('caches.keys()')
  && hourly.includes('caches.delete(k)') && sw.includes('caches.delete(k)'));
check('لا إعادة تحميل في نظام الحذف الساعي', !hourly.includes('location.reload'));
check('العامل يجلب الطازج قبل حذف القديم فلا فقد عند انقطاع الشبكة',
  sw.includes("new Request(url, { cache: 'reload' })")
  && sw.indexOf("cache: 'reload'") < sw.indexOf('await Promise.all(keys.map((k) => caches.delete(k)))')
  && sw.includes('reply(false)'));
check('رسالة الحذف بين الصفحة والعامل', hourly.includes("type: 'KORVEX_PURGE_CACHE'")
  && sw.includes("e.data.type !== 'KORVEX_PURGE_CACHE'"));
check('عامل قديم بلا رد: حذف مباشر بعد مهلة', hourly.includes('purgeDirect().then(resolve)'));
// كل صفحات المنصة تحمل النظام: لوحة المدير والعامل والهبوط والتسعير والتسجيل
for (const page of ['index.html', 'landing.html', 'pricing.html', 'signup.html']) {
  check(`النظام في ${page}`, read('frontend-src', page).includes('/cache-hourly.js?v=312'));
}
check('البناء يبني ويختم إصدار السكربت', build.includes("'cache-hourly.js'")
  && build.includes('cache-hourly|storefront)\\.js\\?v='));
check('الهيكل المخزّن يشمل السكربت', sw.includes("'/cache-hourly.js?v=312'"));
// إعادة تحميل الإصدار الأحدث: حذف أولًا، وتأجيل عند عمل غير محفوظ
check('حذف الكاش قبل إعادة تحميل الإصدار الأحدث',
  app.includes('await window.__korvexPurgeCacheNow()')
  && app.indexOf('__korvexPurgeCacheNow') < app.lastIndexOf('location.reload()'));
check('فشل الحذف يؤجل إعادة التحميل بلا فقد',
  app.includes('if (!purged) return;'));
check('تأجيل عند كتابة غير محفوظة أو تحديد طلبيات',
  app.includes('function hasUnsavedWork()') && app.includes('state.selected?.size')
  && app.includes('el.value !== el.defaultValue') && app.includes('|| hasUnsavedWork()'));
check('الحقول المخفية لا تمنع التحديث أبدًا',
  app.includes('if (!el.getClientRects().length) continue;'));
check('فحص ثانٍ للعمل الجديد أثناء الحذف',
  app.includes("if ($('#modal-root')?.children.length || hasUnsavedWork()) return;"));
check('الحزمة المنشورة تحمل النظام', existsSync(join(ROOT, 'public', 'cache-hourly.js'))
  && read('public', 'index.html').includes('/cache-hourly.js?v=409')
  && read('public', 'sw.js').includes('korvex-shell-v409'));

console.log(`cache-hourly-383: ${n - bad}/${n}`);
if (bad) process.exit(1);
