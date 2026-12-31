// v483 ميلود: حذف فقاعات كل بيانات الشركة/تم التسليم/تم الارتجاع
// للراسل، نتيجة هاتف مسجلة دائمًا للتقييم، مسار زمني لطلبات السيت
// فقط، والمبلغ المستحق: المتاح للسحب كبيرًا والكلي حسب الفترة صغيرًا.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { syncPhoneOutcomeHistory, refreshPhoneProfiles } from '../src/workers.js';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) throw new Error(m); n++; };
ok(!app.includes('كل بيانات الشركة'), 'فقاعة كل بيانات الشركة محذوفة');
ok(app.includes('"DTR" !== e && "RTRN" !== e'), 'فقاعتا تم التسليم وتم الارتجاع للراسل محذوفتان');
ok(app.includes('korvexDueAvailRows') && app.includes('!e.paid_to_customer'),
  'المتاح للسحب = مستحق مسلمة/مرتجعة غير مدفوع');
ok(app.includes('kpi-num-small">${Pe(Oe)}'), 'الكلي حسب الفترة صغيرًا تحت المتاح');
ok(server.includes("['sheet', 'channel'].includes(siteOrder.source)"),
  'المسار الزمني لطلبات السيت فقط');
ok(/version: 486/.test(server), 'النسخة 486');
// نتيجة الهاتف تبقى بعد غياب الشحنة/رجوعها لحالة وسيطة
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY, phone TEXT, customer_name TEXT, product TEXT,
  status TEXT, day TEXT, created_at TEXT, wilaya TEXT, commune TEXT,
  assigned_to_id INTEGER, worked_by_id INTEGER, confirmed_by_id INTEGER);
  CREATE TABLE shipments(id INTEGER PRIMARY KEY, order_id INTEGER, code TEXT, status_code TEXT, updated_at TEXT);
  CREATE TABLE company_shipments(code TEXT PRIMARY KEY, ref_number TEXT, status_code TEXT,
  recipient_mobile TEXT, recipient_name TEXT, sheet_product_name TEXT, description TEXT,
  company_created_at TEXT, delivered_or_returned_date TEXT, updated_at TEXT);
  CREATE TABLE phone_profiles(phone TEXT PRIMARY KEY, names TEXT, total_orders INTEGER,
  delivered INTEGER, returned INTEGER, cancelled INTEGER, confirmed INTEGER,
  delivery_rate REAL, flag TEXT, duplicates TEXT, history TEXT, last_order_at TEXT, updated_at TEXT);`);
db.prepare("INSERT INTO company_shipments(code,status_code,recipient_mobile) VALUES('N1','DTR','0911111111')").run();
db.prepare("INSERT INTO company_shipments(code,status_code,recipient_mobile) VALUES('N2','RTRN','0911111111')").run();
syncPhoneOutcomeHistory(db);
db.prepare("UPDATE company_shipments SET status_code='OTD'").run();
syncPhoneOutcomeHistory(db);
const rows = db.prepare('SELECT outcome FROM phone_outcome_history ORDER BY outcome').all();
ok(rows.length === 2, 'نتيجتا الهاتف محفوظتان بعد تغير الحالة');
const prof = refreshPhoneProfiles(db).get('0911111111');
ok(prof && prof.delivered === 1 && prof.returned === 1 && prof.rate === 50,
  'تقييم الرقم من النتائج المسجلة');
console.log(`bubbles-due-483: ${n}/${n}`);
