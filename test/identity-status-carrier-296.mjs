// انحدارات v296: هوية/حالات/شركة — بيانات اصطناعية وقاعدة مؤقتة فقط
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { isConfirmedStatus, isCancelledStatus, isNoAnswerStatus,
  upsertOrders, autoHideCancelledOrders, ordersToCsv } from '../src/orders.js';
import { markWorked, orderWritableByWorker } from '../src/workers.js';
import { Accuratess } from '../src/accuratess.js';
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const tmp = mkdtempSync(join(tmpdir(), 'korvex-296-'));
const db = openDb(join(tmp, 'test.db'));
const row = (over = {}) => ({
  sheet_row: 2, date_raw: '01/01 - 10H : 00M', day: '2026-01-01', hour: 10,
  product: 'منتج اصطناعي', customer_name: 'زبون اصطناعي', phone: '0910000001',
  wilaya: 'طرابلس', commune: 'طرابلس', quantity: 1, variant: '', offer: '',
  price: 100, delevery: 15, total: 115, status: '', calls: '', notes: '',
  signals: '', sheet_status: '', sheet_notes: '', sheet_data: '', ...over,
});

// synonyms
check('not confirmed ليست مؤكدة', !isConfirmedStatus('not confirmed'));
check('confirmation pending ليست مؤكدة', !isConfirmedStatus('confirmation pending'));
check('تأكيد العنوان مطلوب ليست مؤكدة', !isConfirmedStatus('تأكيد العنوان مطلوب'));
check('تم التأكيد مؤكدة', isConfirmedStatus('تم التأكيد'));
check('غير ملغاة ليست ملغاة', !isCancelledStatus('غير ملغاة'));
check('cancelled by customer ملغاة', isCancelledStatus('cancelled by customer'));
check('خارج التغطية لا رد', isNoAnswerStatus('خارج التغطية'));
check('غير مغلق ليست لا رد', !isNoAnswerStatus('غير مغلق'));

// دخول «مرفوعة» بلا شحنة يصير مؤكدة بانتظار الرفع
let r = upsertOrders(db, [row({ status: 'مرفوعة لشركة التوصيل', sheet_status: 'مرفوعة لشركة التوصيل' })],
  { source: 'sheet', actor: 'test', insertOnly: true });
let o = db.prepare('SELECT * FROM orders').get();
check('صف جديد مرفوعة بلا شحنة يدخل مؤكدة', r.inserted === 1 && o.status === 'مؤكدة', o.status);

// إلغاء تأكيد يدوي لا يرتد من نفس قيمة الشيت
db.prepare("UPDATE orders SET status='لم يتم الرد', confirmed_at=NULL WHERE id=?").run(o.id);
r = upsertOrders(db, [row({ status: 'مرفوعة لشركة التوصيل', sheet_status: 'مرفوعة لشركة التوصيل' })],
  { source: 'sheet', actor: 'test', insertOnly: true });
o = db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
check('نفس تأكيد الشيت لا يرتد فوق إلغاء يدوي', o.status === 'لم يتم الرد', o.status);

// تأكيد شيت جديد يمر، ومع شحنة يصير مرفوعة لا مؤكدة
db.prepare("UPDATE orders SET sheet_status='لم يتم الرد' WHERE id=?").run(o.id);
db.prepare(`INSERT INTO shipments(order_id, code, ref_number, status_code, status_name, created_at, updated_at)
  VALUES(?,?,?,?,?,?,?)`).run(o.id, 'TEST296', `ORD-${o.id}`, 'PKR', 'طلب شحن',
  new Date().toISOString(), new Date().toISOString());
r = upsertOrders(db, [row({ status: 'مؤكدة', sheet_status: 'مؤكدة' })],
  { source: 'sheet', actor: 'test', insertOnly: true });
o = db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
check('تأكيد شيت لذات شحنة يصير مرفوعة', o.status === 'مرفوعة لشركة التوصيل', o.status);

// markWorked: لمسة بلا انتقال لا تنسب التأكيد
const info = db.prepare(`INSERT INTO users(username, password_hash, role, full_name, created_at)
  VALUES('w296','x','confirmation','عامل اصطناعي',?)`).run(new Date().toISOString());
const worker = { id: Number(info.lastInsertRowid), role: 'confirmation' };
db.prepare('UPDATE orders SET confirmed_by_id=NULL WHERE id=?').run(o.id);
markWorked(db, o.id, worker, 'مؤكدة', false);
o = db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
check('لمسة ملاحظات لا تسرق نسبة التأكيد', o.confirmed_by_id === null);
check('بعد إعادة الإسناد لا كتابة للسابق',
  !orderWritableByWorker({ assigned_to_id: 999, worked_by_id: worker.id, confirmed_by_id: worker.id }, worker.id));

// auto-hide يحترم الإظهار اليدوي
const old = new Date(Date.now() - 48 * 3600e3).toISOString();
db.prepare("UPDATE orders SET status='ملغاة', cancelled_at=?, hidden_from_table=0 WHERE id=?").run(old, o.id);
db.prepare(`INSERT INTO order_events(order_id,type,from_value,to_value,source,actor,created_at)
  VALUES(?,'status','مؤكدة','ملغاة','manual','test',?)`).run(o.id, old);
db.prepare(`INSERT INTO order_events(order_id,type,from_value,to_value,source,actor,created_at)
  VALUES(?,'unhide','مخفية من الجدول','ظاهرة في الجدول','bulk','test',?)`)
  .run(o.id, new Date().toISOString());
autoHideCancelledOrders(db);
o = db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
check('إظهار يدوي للملغاة لا يعيده المسح', o.hidden_from_table === 0);

// تصدير CSV بالحالة الحالية لا حالة الشيت القديمة
const csv = ordersToCsv([{ ...o, status: 'ملغاة', sheet_status: 'مؤكدة' }]);
check('CSV يصدّر الحالة الحالية', csv.includes('ملغاة') && !csv.split('\n')[1].includes('مؤكدة'));

// بيانات شركة التوصيل من البيئة وحدها مضبوطة، والمسافات لا تكسرها
check('عميل الشركة مضبوط ببيانات نظيفة من مسافات زائدة',
  new Accuratess({ username: ' user ', password: ' pass ' }).configured);
const serverSrc = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
check('كلمة مرور البيئة تصل عميل الشحن لا مؤشر الإعدادات فقط',
  serverSrc.includes('process.env.ACCURATESS_PASSWORD') && serverSrc.includes('deliveryCredentials()'));

check('v298: بيانات البيئة لمساحة صاحب المنصة أو حساب مطابق فقط',
  serverSrc.includes('platformOwnerWorkspace') && serverSrc.includes('envPasswordApplies'));
check('v298: محاولة غير مضبوطة لا تحجب والحسم التلقائي قبل الرفع',
  serverSrc.includes("غير مضبوطة/.test") && serverSrc.includes('await syncCompanyShipments(actor)'));
const accSrc = readFileSync(new URL('../src/accuratess.js', import.meta.url), 'utf8');
check('v298: فشل تسجيل دخول الشركة مرحلة قبل إنشاء الشحنة',
  accSrc.includes("phase: 'login'") && serverSrc.includes("e.phase === 'login'"));

check('v299: تاب شركات التوصيل واختبار ربط فعلي قبل الحفظ',
  serverSrc.includes("'/api/delivery-companies/accuratess/test'")
  && serverSrc.includes('await testClient.login()')
  && readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8').includes('renderDeliveryCompanies')
  && readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8').includes('شركات التوصيل'));

console.log(failures ? `\n❌ فشل ${failures} فحص v296` : '\n✅ كل فحوص v296 ناجحة');
process.exit(failures ? 1 : 0);
