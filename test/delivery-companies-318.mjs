// v318: تاب شركات التوصيل — 10 شركات ليبية ببطاقات ولوغوات، بوب أب
// مقفل لا يُغلق إلا بزر X، الفرسان وحدها بخانات API وزر حفظ وربط،
// والباقيات Coming Soon، بلا زر اختبار ولا مزامنة ولا عنصر وصفي.
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert';

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const companies = ['forsan','almayar','darb-assabil','vanex','alnuwras','codex','turbo','fares','amyal','camex'];
for (const id of companies) {
  assert.ok(app.includes(`logo: '/companies/${id}.svg'`), `company card ${id}`);
  const logo = new URL(`../public/companies/${id}.svg`, import.meta.url);
  assert.ok(existsSync(logo), `logo file ${id}`);
  assert.ok(readFileSync(logo, 'utf8').includes('data:image/webp;base64,'), `logo image ${id}`);
}
assert.equal((app.match(/active: true/g) || []).length >= 1, true);
assert.ok(app.includes('Coming Soon'), 'coming soon popup');
assert.ok(app.includes('✓ تم الربط'), 'linked badge');
assert.ok(app.includes('delivery-popup-x'), 'popup X button');
assert.ok(app.includes("{ locked: true }"), 'locked popup');
assert.ok(app.includes('data-locked'), 'locked scrim');
assert.ok(app.includes('حفظ وربط'), 'save and link button');
assert.ok(!app.includes('اختبار الاتصال'), 'no test button');
assert.ok(!app.includes('مزامنة شركة التوصيل الآن'), 'no sync button');
assert.ok(!app.includes('كل شركة تُربط حسب API الخاص بها. كلمة المرور'), 'no descriptive block');
assert.ok(app.includes("api('/api/settings', { method: 'PUT', body })"), 'forsan saves to DB settings');
console.log('delivery-companies-318 ok');
