// v421 ميلود: تنظيف رئيسية لوحة المتجر وسايد بارها + فلتر أداء زمني
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
for (const gone of ['إجراءات سريعة', 'إعداد متجرك', 'عرض مباشر للمتجر',
  'العودة للوحة KORVEX', '["offers","العروض"',
  'data-store-tab="products">+ منتج</button>'])
  ok(!app.includes(gone), `محذوف: ${gone}`);
ok(app.includes('>عرض المتجر</a>'), 'زر عرض المتجر باقٍ كما هو');
ok(!app.includes('${a(location.host+i)}'), 'رابط المتجر محذوف من الشريط والسايد بار');
ok(app.includes('data-store-period') && app.includes('storePerfPeriod')
  && app.includes('dailyOrders'), 'فلتر فترة الأداء مربوط بالبيانات اليومية');
ok(server.includes('dailyOrders') && server.includes("isCancelledStatus(o.status)"),
  'الخادم يرجع طلبات المتجر يومًا بيوم');
ok(/version: (42[1-9]|43\d)/.test(server), 'النسخة 421 فأحدث');
console.log(`store-home-clean-421: ${n}/${n}`);
