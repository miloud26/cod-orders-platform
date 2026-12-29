// KORVEX v425 — أرقام الفترات: الواردة بتاريخ الطلبية لا بتاريخ إدخالها دفعة واحدة.
// سيناريو ميلود: اليوم 0، أمس يوجد، قبل أمس يوجد، وآخر أسبوع 495.
// توزيع وهمي معروف بتاريخ الطلبية (day):
//   اليوم 0، أمس 3، قبل أمس 4، -3:5، -4:6، -5:7، -6:8  => آخر 3 أيام 7، آخر أسبوع 33
//   -7:100، -20:50 => آخر شهر 183، -40:312 => الكل 495
// لكن كل القديمة دخلت المنصة دفعة واحدة قبل 6 أيام (created_at واحد داخل الأسبوع)،
// فالحساب بتاريخ الإدخال يعطي آخر أسبوع 495 = الكل، وهو الخلل.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// استخراج دوال الفترة الحقيقية من الواجهة وتشغيلها كما هي
const grab = (start, end) => {
  const i = app.indexOf(start); const j = app.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`لم أجد ${start}`);
  return app.slice(i, j);
};
const E = (s) => String(s || '').includes('مؤكدة');
const code = [
  grab('const korvexNormDay = e =>', '\n\n// v419'),
  grab('const korvexIdentityOf', '\nfunction M('),
  grab('function M(', '\n\nconst I ='),
  grab('function Wa(', '\nfunction za('),
].join('\n');
const { x, B, M, Wa } = new Function('E', 'Pa', 'K', `${code}; return { x, B, M, Wa };`)(E, () => false, {});

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = fmt.format(new Date());
const shift = (n) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dist = [[-1, 3], [-2, 4], [-3, 5], [-4, 6], [-5, 7], [-6, 8], [-7, 100], [-20, 50], [-40, 312]];
const orders = [];
for (const [off, n] of dist) for (let i = 0; i < n; i++) {
  const day = shift(off);
  // القديمة (قبل الأسبوع) دخلت دفعة واحدة قبل 6 أيام، والمؤكدة منها خُتمت بلحظة الإدخال
  const entered = off >= -6 ? `${day}T10:00:00.000Z` : `${shift(-6)}T10:00:00.000Z`;
  orders.push({ status: 'مؤكدة', day, created_at: entered, confirmed_at: entered });
}
const manual = { today: 0, yesterday: 3, '3d': 7, week: 33, month: 183, all: 495 };
for (const [period, want] of Object.entries(manual)) {
  const got = M(orders, period);
  check(`واردة ${period} = ${want} بالحساب اليدوي`, got.incomingCount === want,
    `المنصة ${got.incomingCount}، اليدوي ${want}`);
  check(`مؤكدة ${period} = ${want} بالحساب اليدوي`, got.confirmedCount === want,
    `المنصة ${got.confirmedCount}، اليدوي ${want}`);
}
// قبل أمس وحده عبر Wa مباشرة
check('قبل أمس وحده = 4', orders.filter((o) => Wa(x(o), 'custom') === false
  && shift(-2) === String(x(o)).slice(0, 10)).length === 4);
// طلبية بلا day تسقط لتاريخ إدخالها، لا تختفي
const noDay = [{ status: 'جديد', day: '', created_at: `${today}T09:00:00.000Z` }];
check('بلا تاريخ طلبية تُحسب بتاريخ إدخالها اليوم', M(noDay, 'today').incomingCount === 1);
// مؤكدة تأكيدها الحقيقي اليوم وطلبيتها قديمة تبقى مؤكدة اليوم
const realConf = [{ status: 'مؤكدة', day: shift(-20), created_at: `${shift(-20)}T10:00:00.000Z`, confirmed_at: `${today}T11:00:00.000Z` }];
check('تأكيد حقيقي اليوم يُحسب اليوم ولو الطلبية قديمة',
  M(realConf, 'today').confirmedCount === 1 && M(realConf, 'today').incomingCount === 0);
check('نص الواردة يقول بتاريخ الطلبية لا بتاريخ دخول النظام',
  app.includes('بتاريخ الطلبية') && !app.includes('لا بتاريخ تسجيلها في الشيت'));

console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل اختبارات أرقام الفترات ناجحة');
process.exit(failures ? 1 : 0);
