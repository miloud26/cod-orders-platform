// v438 (ميلود): رفراش عشوائي بلا أي حدث + اهتزاز لوحة المتجر عند
// بدء التشغيل. الأسباب: serverNow داخل مقارنة workMonitor كل
// نبضة، ومتطايرات في بصمة التحديث الصامت (dbVersion/last_seen_at)
// فلا تتطابق أبدًا، واكتمال جمع الصفحات يعيد الرسم دائمًا، وNs
// يعيد بناء DOM المتجر عند كل رسم صامت، وإعادة تحميل الهوية بلا
// حارس مع مسح sessionStorage كله. هذا الاختبار يثبت غيابها كلها
// ويجرّب دوال البصمة الفعلية من app.js لا نسخة منها.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8');
const app = read('frontend-src', 'app.js');
const server = read('server.js');
const hourly = read('frontend-src', 'cache-hourly.js');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health+presence v443', (server.match(/version: 443/g) || []).length === 2);

// --- منطق البصمات الفعلي المستخرج من app.js ---
const helpers = app.slice(app.indexOf('const korvexWorkMonitorSig'),
  app.indexOf('let korvexPrevRowsSig'));
const { korvexWorkMonitorSig, korvexRowsSig } = new Function(
  helpers + '; return { korvexWorkMonitorSig, korvexRowsSig };')();
const wm = { active: true, workTimeActive: true, priorityOrderIds: [3], counts: { new: 1 } };
check('serverNow وحده لا يغير بصمة workMonitor',
  korvexWorkMonitorSig({ ...wm, serverNow: '2026-12-29T10:00:00Z' })
  === korvexWorkMonitorSig({ ...wm, serverNow: '2026-12-29T10:00:15Z' }));
check('تغيير حقيقي في workMonitor يغير البصمة',
  korvexWorkMonitorSig({ ...wm, serverNow: 'x' })
  !== korvexWorkMonitorSig({ ...wm, counts: { new: 2 }, serverNow: 'x' }));
check('بصمة الصفوف: نفس البيانات نفس البصمة ولو اختلفت حقول خارجها',
  korvexRowsSig([{ id: 1, status: 'a', note: 'x' }], ['id', 'status'])
  === korvexRowsSig([{ id: 1, status: 'a', note: 'y' }], ['id', 'status']));
check('بصمة الصفوف: تغيير حالة يغير البصمة',
  korvexRowsSig([{ id: 1, status: 'a' }], ['id', 'status'])
  !== korvexRowsSig([{ id: 1, status: 'b' }], ['id', 'status']));

// --- نبضة الحضور لا ترسم بلا تغيير ---
check('at() تقارن ببصمة بلا serverNow',
  app.includes('const a = korvexWorkMonitorSig(K.workMonitor);')
  && app.includes('korvexWorkMonitorSig(t) === a'));
check('لا مقارنة workMonitor كاملة في أي مكان',
  !app.includes('JSON.stringify(K.workMonitor'));

// --- بصمة bootstrap الصامتة بلا متطايرات ---
check('بصمة العمال بلا last_seen_at',
  app.includes('s(K.workers || [], [ "id", "username", "full_name", "role", "active" ])'));
check('بصمة bootstrap بلا dbVersion وبلا workMonitor خام',
  !app.includes('K.notificationsTotal ?? "", n.dbVersion')
  && app.includes('JSON.stringify(K.settings), korvexWorkMonitorSig(K.workMonitor),'));
check('بصمة متطابقة: استعادة الطلبيات الكاملة بلا رسم',
  app.includes('korvexPrevOrders.length <= (n.ordersPage?.total ?? 0) && (K.orders = korvexPrevOrders.filter(e => !korvexGoneOrders.has(e.id)))')
  && app.includes('korvexPrevRowsSig = {'));

// --- اكتمال جمع الصفحات لا يرسم بنفس البيانات ---
check('Ca: اكتمال بلا تغيير عدّادات جانب فقط',
  app.includes('if (!korvexOrdersChanged) return void La();'));
check('xa: اكتمال بلا تغيير عدّادات جانب فقط',
  app.includes('if (!korvexShipChanged) return void La();'));

// --- لوحة المتجر ---
check('Ns: بيانات وتبويب بلا تغيير لا إعادة بناء DOM',
  app.includes('korvexStoreSig === korvexStoreRenderedSig')
  && app.includes('document.querySelector(".store-admin")) return;'));
check('Ns: الحفظ/التبويب الصريح يرسمان دائمًا',
  app.includes('if (!explicit && korvexStoreSig === korvexStoreRenderedSig'));

// --- Meta fetchedAt لا يرسم ---
check('Vt: fetchedAt خارج كشف التغيير',
  !app.includes('K.metaFetchedAt !== (e.fetchedAt'));

// --- إعادة تحميل الإصدار والهوية: مرة واحدة، بلا حلقة ---
check('Wt: تهدئة بعد فشل حذف الكاش بدل إعادة كل نبضة',
  app.includes('korvexVersionRetryAt = Date.now() + 3e5;')
  && app.includes('if (Date.now() < korvexVersionRetryAt) return;'));
check('Wt: حارس مرة واحدة لكل إصدار باقٍ',
  app.includes('sessionStorage.getItem(n)') && app.includes('sessionStorage.setItem(n, "1"), location.reload();'));
check('هوية: حارس زوج واحد حتى يعود التطابق',
  app.includes('localStorage.getItem("korvexIdentityReset") === pair')
  && app.includes('localStorage.removeItem("korvexIdentityReset")'));
check('هوية: لا مسح sessionStorage كله (حارس الإصدار وتبويب المتجر يبقيان)',
  !app.slice(app.indexOf('function korvexResetIdentityState'),
    app.indexOf('const korvexIdentityMatched')).includes('sessionStorage.clear()'));

// --- مستبعدة بالأدلة وتبقى مستبعدة ---
check('لا controllerchange يعيد التحميل', !app.includes('controllerchange'));
check('cache-hourly لا يعيد التحميل أبدًا', !hourly.includes('location.reload'));
check('إعادتا تحميل مقصودتان فقط: إصدار أحدث + تبديل هوية',
  (app.match(/location\.reload\(\)/g) || []).length === 2);

// --- الحزمة المنشورة تحمل الإصلاح ---
const pub = read('public', 'index.html');
check('public مختوم v443', pub.includes('/app.js?v=443') && pub.includes('/cache-hourly.js?v=443'));
check('public sw v443', read('public', 'sw.js').includes('korvex-shell-v443'));

console.log(`random-refresh-438: ${n - bad}/${n}`);
if (bad) process.exit(1);
