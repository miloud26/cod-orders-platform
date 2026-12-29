// v448 ميلود: واردة اليوم صفر والمؤكدة صفر رغم مرفوعة 6 ومسلمة 4
// ومرتجعة 6 في لقطة اليوم. السبب: تاريخ شيت بصيغة شهر/يوم
// (12/29/2026) كان يُخزَّن day فاسدًا «2026-29-12» يطابق شكل
// التاريخ لكنه مستحيل تقويميًا، فيخرج من كل فترة، والمؤكدة
// المختومة بلحظة الإدخال تسقط لنفس اليوم الفاسد فتختفي معه.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parseSheetDate, parseSheetTimestamp, normalizeStoredDay } from '../src/orders.js';
import { repairInvalidOrderDays } from '../src/db.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// قراءة تاريخ الشيت بكل الصيغ
check('يوم/شهر 29/12/2026', parseSheetDate('29/12/2026').day === '2026-12-29');
check('شهر/يوم 12/29/2026 لا يفسد', parseSheetDate('12/29/2026').day === '2026-12-29',
  parseSheetDate('12/29/2026').day);
check('شهر/يوم مع ساعة', parseSheetDate('12/29 - 14H : 11M', new Date('2026-12-29T12:00:00Z')).day === '2026-12-29');
check('يوم/شهر مع ساعة كما كان', parseSheetDate('29/12 - 14H : 11M', new Date('2026-12-29T12:00:00Z')).day === '2026-12-29');
check('ISO كما كان', parseSheetDate('2026-12-29T10:11:00.000Z').day === '2026-12-29');
check('مستحيل 31/02 بلا يوم لا يوم فاسد', parseSheetDate('31/02/2026').day === '');
check('مستحيل 02/31 بلا يوم', parseSheetDate('02/31/2026').day === '');
check('أرقام عربية', parseSheetDate('٢٩/١٢/٢٠٢٦').day === '2026-12-29');
check('طابع شهر/يوم كامل', parseSheetTimestamp('12/29 - 14H : 11M', { now: new Date('2026-12-29T12:00:00Z') })?.toISOString() === '2026-12-29T13:11:00.000Z');
check('تطبيع مخزن فاسد', normalizeStoredDay('2026-29-12') === '2026-12-29');
check('تطبيع مستحيل فارغ', normalizeStoredDay('2026-02-31') === '');

// ترميم المخزن: تبديل فقط، السليم لا يُمس
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE orders(id INTEGER PRIMARY KEY, day TEXT)');
const ins = db.prepare('INSERT INTO orders(id, day) VALUES(?, ?)');
ins.run(1, '2026-29-12'); ins.run(2, '2026-12-28'); ins.run(3, '2026-02-31'); ins.run(4, '');
check('ترميم يبدل واحدًا', repairInvalidOrderDays(db).changed === 1);
check('المبدل صار اليوم', db.prepare('SELECT day FROM orders WHERE id=1').get().day === '2026-12-29');
check('السليم لم يُمس', db.prepare('SELECT day FROM orders WHERE id=2').get().day === '2026-12-28');
check('ترميم ثانٍ صفر كتابة', repairInvalidOrderDays(db).changed === 0);

// دوال الواجهة الحقيقية: لقطة ميلود — 6 طلبيات اليوم مؤكدة
// ومرفوعة، day مخزن فاسدًا وختم التأكيد لحظة الإدخال اليوم
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const grab = (start, end) => {
  const i = app.indexOf(start); const j = app.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`لم أجد ${start}`);
  return app.slice(i, j);
};
const E = (s) => String(s || '').includes('مؤكدة') || String(s || '').includes('مرفوعة');
const code = [
  grab('const korvexNormDay = e =>', '\n\n// v419'),
  grab('const korvexIdentityOf', '\nfunction M('),
  grab('function M(', '\n\nconst I ='),
  grab('function Wa(', '\nfunction za('),
].join('\n');
const { M, Wa, x } = new Function('E', 'Pa', 'K', `${code}; return { x, M, Wa };`)(E, () => true, {});
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = fmt.format(new Date());
const [y, mo, d] = today.split('-');
// شهر/يوم مخزنًا بالعكس؛ إن كان اليوم ≤12 فالعكس تاريخ سليم آخر
// لا يُبدَّل، فيُستخدم اليوم نفسه ويبقى فحص التبديل في القراءة فوق
const corruptDay = Number(d) > 12 ? `${y}-${d}-${mo}` : today;
const enteredToday = `${today}T10:00:00.000Z`;
const six = Array.from({ length: 6 }, (_, i) => ({
  id: i + 1, status: 'مرفوعة لشركة التوصيل', day: corruptDay,
  created_at: enteredToday, confirmed_at: enteredToday,
}));
const got = M(six, 'today');
check('واردة اليوم 6 لا صفر', got.incomingCount === 6, `المنصة ${got.incomingCount}`);
check('مؤكدة اليوم 6 لا صفر', got.confirmedCount === 6, `المنصة ${got.confirmedCount}`);
// يوم فاسد مستحيل يسقط لتاريخ الدخول، لا يختفي
const impossible = [{ status: 'مؤكدة', day: `${y}-02-31`, created_at: enteredToday, confirmed_at: enteredToday }];
check('يوم مستحيل يُحسب بدخوله اليوم واردة ومؤكدة',
  M(impossible, 'today').incomingCount === 1 && M(impossible, 'today').confirmedCount === 1);
// القديمة الدفعة لا تعود: day قديم سليم ودخول اليوم لا يدخل واردة اليوم
const oldBatch = [{ status: 'مؤكدة', day: '2026-12-01', created_at: enteredToday, confirmed_at: enteredToday }];
check('دفعة قديمة لا تضخم واردة/مؤكدة اليوم',
  M(oldBatch, 'today').incomingCount === 0 && M(oldBatch, 'today').confirmedCount === 0);
check('Wa يرفض اليوم الفاسد المستحيل', Wa(`${y}-02-31`, 'today') === false);
check('x يبدل الفاسد القابل', x(six[0]) === today, String(x(six[0])));

const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
check('health v448', (server.match(/version: 448/g) || []).length === 2);
if (failures) { console.error(`\n${failures} فشل`); process.exit(1); }
console.log('\nكلها ناجحة');
