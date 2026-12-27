// v392: نسبة موثوقية الرقم تحت الهاتف بتنسيق الصورة (حبة ملوّنة
// بالنسبة وتحتها ✓ المستلمة و× المرتجعة)، من سجل نتائج دائم في
// قاعدة البيانات يبدأ تتبع المستلمة/المرتجعة من الآن؛ الرقم الجديد
// بلا نتيجة سابقة لا يظهر له أي شيء.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { refreshPhoneProfiles, syncPhoneOutcomeHistory } from '../src/workers.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const styles = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
check('health v392', serverJs.includes('version: 395'));
check('شارة بتنسيق الصورة: حبة نسبة وتحتها ✓ و×',
  appJs.includes('phone-rel-pill rel-${level}') && appJs.includes('✓ ${delivered}')
  && appJs.includes('× ${returned}') && styles.includes('.phone-rel-pill.rel-low{background:#E31B23}')
  && styles.includes('.phone-rel-pill.rel-mid{background:#F59E0B}')
  && styles.includes('.phone-rel-pill.rel-high{background:#16A34A}'));
check('الرقم الجديد بلا نتيجة لا يظهر له شيء',
  appJs.includes('if (!delivered && !returned) return \'\';'));
check('الشارة تحت الهاتف مباشرة في الجدول',
  appJs.includes('${phoneCell(o)}${phoneProfileBadge(o)}'));

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
  CREATE TABLE orders(id INTEGER PRIMARY KEY, phone TEXT, customer_name TEXT, product TEXT,
    status TEXT, day TEXT, created_at TEXT, wilaya TEXT, commune TEXT,
    assigned_to_id INTEGER, worked_by_id INTEGER, confirmed_by_id INTEGER);
  CREATE TABLE shipments(id INTEGER PRIMARY KEY, order_id INTEGER, code TEXT,
    status_code TEXT, updated_at TEXT);
  CREATE TABLE company_shipments(code TEXT PRIMARY KEY, ref_number TEXT, status_code TEXT,
    recipient_mobile TEXT, recipient_name TEXT, sheet_product_name TEXT, description TEXT,
    company_created_at TEXT, delivered_or_returned_date TEXT, updated_at TEXT);
  CREATE TABLE phone_profiles(phone TEXT PRIMARY KEY, names TEXT, total_orders INTEGER,
    delivered INTEGER, returned INTEGER, cancelled INTEGER, confirmed INTEGER,
    delivery_rate REAL, flag TEXT, duplicates TEXT, history TEXT, last_order_at TEXT, updated_at TEXT);`);
const insO = db.prepare('INSERT INTO orders(id,phone,customer_name,product,status,day,created_at) VALUES(?,?,?,?,?,?,?)');
const insS = db.prepare('INSERT INTO shipments(order_id,code,status_code,updated_at) VALUES(?,?,?,?)');
// رقم معروف: مستلمتان ومرتجعة واحدة محليًا + مرتجعة شركة بلا طلبية
insO.run(1, '0911111111', 'أ', 'منتج', 'مؤكدة', '2026-12-20', '2026-12-20');
insO.run(2, '+218911111111', 'أ', 'منتج', 'مؤكدة', '2026-12-21', '2026-12-21');
insO.run(3, '0911111111', 'أ', 'منتج', 'مؤكدة', '2026-12-22', '2026-12-22');
insS.run(1, 'N1', 'DTR', '2026-12-20');
insS.run(2, 'N2', 'DTR', '2026-12-21');
insS.run(3, 'N3', 'RTRN', '2026-12-22');
db.prepare(`INSERT INTO company_shipments(code,ref_number,status_code,recipient_mobile,recipient_name,delivered_or_returned_date,updated_at)
  VALUES('N4','','RCV','0911111111','أ','2026-12-23','2026-12-23'),
         ('N1','ORD-1','DTR','0911111111','أ','2026-12-20','2026-12-20')`).run();
// رقم جديد لم يكن من قبل في النظام
insO.run(4, '0922222222', 'ب', 'منتج', '', '2026-12-27', '2026-12-27');

let profiles = refreshPhoneProfiles(db);
const known = profiles.get('0911111111');
check('النسبة من قاعدة البيانات: ✓2 ×2 = 50%',
  known?.delivered === 2 && known?.returned === 2 && known?.rate === 50,
  JSON.stringify(known));
check('الشحنة الواحدة لا تُحسب مرتين (محلية+شركة)',
  db.prepare('SELECT COUNT(*) c FROM phone_outcome_history').get().c === 4);
const fresh = profiles.get('0922222222');
check('الرقم الجديد بلا مستلمة/مرتجعة', fresh?.delivered === 0 && fresh?.returned === 0 && fresh?.rate === null);
// حذف الشحنة والطلبية لا يمحو نتيجة الرقم من السجل
db.exec("DELETE FROM shipments WHERE code='N1'; DELETE FROM company_shipments WHERE code='N1'; DELETE FROM orders WHERE id=1");
profiles = refreshPhoneProfiles(db);
check('النتيجة تبقى في السجل بعد حذف الشحنة والطلبية',
  profiles.get('0911111111')?.delivered === 2
  && db.prepare("SELECT COUNT(*) c FROM phone_outcome_history WHERE outcome='delivered'").get().c === 2);
// نتيجة جديدة من الآن تُسجَّل وتدخل النسبة
insO.run(5, '0922222222', 'ب', 'منتج', 'مؤكدة', '2026-12-27', '2026-12-27');
insS.run(5, 'N5', 'DTR', '2026-12-27');
check('مزامنة السجل تسجل النتيجة الجديدة', syncPhoneOutcomeHistory(db) >= 1);
profiles = refreshPhoneProfiles(db);
check('الرقم صار له تاريخ: ✓1 ×0 = 100%',
  profiles.get('0922222222')?.delivered === 1 && profiles.get('0922222222')?.rate === 100);
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص v392 ناجحة');
process.exit(failures ? 1 : 0);
