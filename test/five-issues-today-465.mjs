// v465: رفراش مرتين/حذف أزرار عكسية/كروس سيل/قالب يثبت/ثقل
// لوحة المتجر + خانات اليوم الناقصة وبطء الفترة. بيانات وهمية.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// كروس سيل: هدف مخفي/محذوف/نفسه مرفوض، ظاهر يعمل، إعادة تسمية تتبع
process.env.KORVEX_DATA_DIR = mkdtempSync(join(tmpdir(), 'korvex465-'));
const { openDb } = await import('../src/db.js');
const { ensureStoreTables, saveStoreProduct, storeData } = await import('../src/store.js');
const db = openDb(join(process.env.KORVEX_DATA_DIR, 't.db'));
ensureStoreTables(db);
const base = { price: 100, hashprice: 140, clr: '', size: '', images: [], descriptionImages: [] };
saveStoreProduct(db, { ...base, name: 'هدف', code: 'x-2', active: true });
saveStoreProduct(db, { ...base, name: 'مصدر', code: 'x-1', active: true, crossSell: true, crossSellCode: 'x-2' });
ok(storeData(db, () => '', { publicOnly: true }).products.find(p => p.code === 'x-1')?.crossSellCode === 'x-2',
  'كروس سيل بهدف ظاهر يصل واجهة الزبائن');
saveStoreProduct(db, { ...base, name: 'هدف', code: 'x-2', active: false },
  db.prepare("SELECT id FROM store_products WHERE code='x-2'").get().id);
assert.throws(() => saveStoreProduct(db,
  { ...base, name: 'مصدر', code: 'x-1', active: true, crossSell: true, crossSellCode: 'x-2' },
  db.prepare("SELECT id FROM store_products WHERE code='x-1'").get().id),
  /مخفي/); ok(true, 'ربط هدف مخفي مرفوض برسالة واضحة لا صمت');
assert.throws(() => saveStoreProduct(db,
  { ...base, name: 'جديد', code: 'x-3', active: true, crossSell: true, crossSellCode: 'nope' }),
  /غير موجود/); ok(true, 'ربط هدف محذوف/غير موجود مرفوض');
saveStoreProduct(db, { ...base, name: 'هدف', code: 'x-2', active: true },
  db.prepare("SELECT id FROM store_products WHERE code='x-2'").get().id);
saveStoreProduct(db, { ...base, name: 'هدف', code: 'x-9', active: true },
  db.prepare("SELECT id FROM store_products WHERE code='x-2'").get().id);
ok(db.prepare("SELECT cross_sell_code c FROM store_products WHERE code='x-1'").get().c === 'x-9',
  'تغيير كود الهدف يتبعه الربط تلقائيًا');
ok(server.includes('quantity === 1 && body.crossSell'), 'الخادم: كروس سيل لقطعة واحدة فقط');
ok(app.includes('مخفي — أظهره أولًا') && app.includes('ربط مكسور'),
  'الواجهة: الهدف المخفي معطّل ومعلّم، والربط المكسور ظاهر');

// أزرار عكسية محذوفة، منصة->متجر باقية
ok(!app.includes('فتح في تاب الطلبيات'), 'زر فتح في تاب الطلبيات محذوف من لوحة المتجر');
ok(readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8')
  .includes('body.store-dashboard-mode #app-footer{display:none}'),
  'فوتر اللوغو الراجع للمنصة مخفي في لوحة المتجر');
ok(app.includes('target="_blank"'), 'من المنصة للمتجر في نافذة جديدة باقٍ');

// رفراش/ثقل/قالب
ok(app.includes('korvexStoreFresh') && app.includes('korvexStoreFetch'),
  'لوحة المتجر: رسم من البيانات الحديثة بلا جلب، وجلب واحد مشترك');
ok(app.includes('fresh.settings = { ...fresh.settings, ...t.settings }'),
  'جلب أقدم لا يمحو قالبًا حُفظ للتو');
ok(server.includes('تعذر تثبيت القالب'), 'الخادم يتحقق من قراءة القالب قبل ادعاء النجاح');
ok(app.includes('korvexParallelDone'), 'صفحات الطلبيات دفعات متوازية لا متسلسلة');
ok(server.includes("day > date('now','+1 hour')"),
  'المستقبلي لا يدفع طلبيات اليوم خارج أول صفحة');

// خانات اليوم: صيغ كرسي الصلاة خانة واحدة
ok(app.includes('"كرسي الصلاة المريح لكبار السن": [ "كرسي الصلاة"')
  && app.includes('korvexYt.includes(Y(korvexKey))'),
  'صيغ اسم كرسي الصلاة تُجمع في خانة واحدة');
const grab = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));
const yCode = grab('Y = e =>', ', F = e =>');
const lCode = grab('L = {', '}, Y = e =>');
const { Y, L } = new Function(`${yCode.replace('Y =', 'const Y =')}; const L = ${lCode.slice(4)}}; return { Y, L };`)();
const ptCode = grab('Vt = b, qt = new Map, pt = e => {', '\n  };\n  g.forEach');
const { qt, pt } = new Function('b', 'L', 'Y', `const ${ptCode}\n  }; return { qt, pt };`)([], L, Y);
['كرسي الصلاة', 'كرسي الصلاة المريح لكبار السن', 'كرسي صلاة مريح',
 'كرسي الصلاة المريح لكبار السن ×1', 'كرسي الصلاة', 'كرسي كبار السن']
  .forEach(p => pt(p).incoming++);
['طقم ليبي ملكي', 'عباية', 'طقم ليبي ملكي ', 'عباية ليبية'].forEach(p => pt(p).incoming++);
['منشر ملابس', 'حامل تجفيف الملابس', 'منشر'].forEach(p => pt(p).incoming++);
const rows = [...qt.values()];
ok(rows.length === 3 && rows.find(r => r.name.includes('كرسي')).incoming === 6,
  `كرسي اليوم 6 في خانة واحدة لا 2 (خانات=${rows.length})`);
ok(rows.find(r => r.name === 'طقم ليبي ملكي').incoming === 4, 'الطقم 4 في خانة واحدة لا 3');
ok(rows.find(r => r.name === 'حامل تجفيف الملابس').incoming === 3, 'المنشر خانة واحدة');
console.log(`\nfive-issues-today-465: ${n} ناجح`);
