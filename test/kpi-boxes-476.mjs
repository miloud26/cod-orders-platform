// v476 ميلود: خانات اللوحة بأسمائها فقط دون أي زيادات نص،
// وثلاث خانات كوست غريد بجنب بعضها: الإعلان، التأكيد
// (الإنفاق ÷ الطلبات المؤكدة)، النهائي.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

const labels = ['الطلبات المرفوعة', 'الطلبات الواردة', 'الطلبات المؤكدة',
  'الطلبات المسلمة', 'الطلبات قيد التوصيل', 'المبلغ المستحق',
  'الطلبات المرتجعة', 'إنفاق إعلانات ميتا'];
const itStart = app.indexOf('It = i ? `');
const it = app.slice(itStart, app.indexOf('` : "", Dt =', itStart));
let pos = -1; let ordered = true;
for (const label of labels) {
  const at = it.indexOf(`A("${label}"`);
  if (at <= pos) ordered = false;
  pos = at;
}
ok(ordered, 'خانات المدير بالترتيب المطلوب حرفيًا');
ok(!it.includes('kpi-sub') && !it.includes('اضغط لعرض')
  && !it.includes('الآن') && !it.includes('الفترة'),
  'لا زيادات نص في خانات المدير');

const xtStart = app.indexOf('xt = `');
const xt = app.slice(xtStart, app.indexOf('`, Bt =', xtStart));
ok(!xt.includes('kpi-sub') && !xt.includes('إلى شركة التوصيل')
  && xt.includes('"الطلبات قيد التوصيل"'),
  'خانات العامل نظيفة أيضًا');

const costStart = app.indexOf('<div class="kpi-cost-row">');
const cost = app.slice(costStart, app.indexOf('kpi-wide kpi-profit', costStart));
ok(cost.indexOf('كوست الإعلان') > -1
  && cost.indexOf('كوست الإعلان') < cost.indexOf('كوست التأكيد')
  && cost.indexOf('كوست التأكيد') < cost.indexOf('الكوست النهائي'),
  'ترتيب الكوست: إعلان ثم تأكيد ثم نهائي');
ok(cost.includes('kpi-confirmation-cost') && cost.includes('null !== St'),
  'خانة كوست التأكيد موجودة');
ok(app.includes('St = !t && Ct && me ? ue / Ct : null')
  && app.includes('Ct = b.length'),
  'كوست التأكيد = الإنفاق ÷ الطلبات المؤكدة');
ok(!cost.includes('تكلفة الإعلان') && !cost.includes('التكلفة النهائية'),
  'الأسماء القديمة للكوست محذوفة من الخانات');

ok(css.includes('.dashboard-top .kpi-cost-row{display:grid;'
  + 'grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)'),
  'صف الكوست غريد 3 بطاقات');
ok(css.includes('.drovia-home .dashboard-top .kpi-cost-row{'
  + 'grid-template-columns:repeat(3,minmax(0,1fr))'),
  'الغريد ثلاثي بجنب بعضه في الهاتف أيضًا');
ok(/version: (47[6-9]|4[8-9]\d|[5-9]\d\d)/.test(server), 'النسخة 476 فأعلى');
console.log(`\nkpi-boxes-476: ${n}/${n}`);
