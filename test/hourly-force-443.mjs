// v448 (ميلود): تحديث قسري للمعلومات من الخادم كل ساعة يمسح
// النسخ القديمة ويجلب الجديد، مؤجلًا عند بوب/قائمة/كتابة مفتوحة.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8');
const app = read('frontend-src', 'app.js');
const server = read('server.js');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v448', (server.match(/version: 448/g) || []).length === 2);
check('كل ساعة حرفيًا', app.includes('Date.now() - korvexHourlyAt < 36e5'));
check('فحص كل دقيقة ومع العودة للتبويب والتركيز',
  app.includes('setInterval(korvexHourlyForce, 6e4)')
  && app.includes('"visible" === document.visibilityState && korvexHourlyForce()')
  && app.includes('window.addEventListener("focus", korvexHourlyForce)'));
check('تأجيل عند بوب/قائمة/كتابة/تحديد غير محفوظ',
  app.includes('korvexUiBusy() || Jt()')
  && app.includes('"SELECT" === document.activeElement?.tagName')
  && app.includes('korvexHourlyDue = !0'));
check('فحص ثانٍ بعد حذف الكاش فلا يقاطع تفاعلًا بدأ أثناءه',
  app.includes('await window.__korvexPurgeCacheNow?.()')
  && app.indexOf('__korvexPurgeCacheNow') < app.indexOf('await Ba(!0, null, !0)'));
check('مسح النسخ القديمة: بصمة ومتجر ومناطق ومستخدمون',
  app.includes('ea = "", K.usersCache = null, korvexUsersSig = ""')
  && app.includes('korvexStoreRenderedSig = "", K.storeDataAt = 0')
  && app.includes('window._zonesCache = null'));
check('جلب قسري يتجاوز بصمة لا تغيير',
  app.includes('async function Ba(t = !1, a = null, korvexForce = !1)')
  && app.includes('i = !korvexForce && t && ta && o === ea'));
check('لا إعادة تحميل صفحة في التحديث الساعي',
  !app.slice(app.indexOf('korvexHourlyForce')).includes('location.reload'));
check('الحزمة المنشورة تحمل النظام',
  read('public', 'app.js').includes('36e5')
  && read('public', 'index.html').includes('/app.js?v=448'));

console.log(`hourly-force-443: ${n - bad}/${n}`);
if (bad) process.exit(1);
