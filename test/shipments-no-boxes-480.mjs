// v480 ميلود: صفحة الطلبات والتتبع بلا فلتر زمن وبلا كل الخانات،
// والجدول والبحث باقيان كما هما.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };
ok(!app.includes('ship-period-bar'), 'فلتر الزمن محذوف نهائيًا من صفحة التتبع');
for (const label of ['المرفوعة إلى الشركة في الفترة', 'مسلّمة في الفترة', 'مسلّمة اليوم',
  'مرتجعة اليوم', 'محصّل من الزبائن', 'المستحق لك عن مسلّمات ومرتجعات الفترة']) {
  ok(!app.includes(label), `خانة محذوفة: ${label}`);
}
ok(app.includes('id="company-search"'), 'البحث العام باقٍ');
ok(app.includes('dorvilo-ship-card'), 'بطاقة جدول التتبع باقية');
ok(app.includes('الطلبات والتتبع —'), 'عنوان جدول التتبع باقٍ');
ok(/version: (48[0-9]|49\d|[5-9]\d\d)/.test(server), 'النسخة 480 فأعلى');
console.log(`shipments-no-boxes-480: ${n}/${n}`);
