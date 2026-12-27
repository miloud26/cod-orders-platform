// البحث: نفس الطلب حرفيًا نتيجة واحدة سطر واحد. شحنة الشركة
// المربوطة بطلبية (مرجع ORD أو كود محلي أو هاتف+منتج وحيد للشحنة
// اليدوية بلا مرجع) تندمج في سطر طلبيتها بكودها وحالة الشركة،
// ولا تظهر سطرًا ثانيًا. عند اللبس تبقى منفصلة بلا ربط خاطئ.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { searchCrm } from '../src/crm.js';

let n = 0, bad = 0;
const check = (name, ok, x = '') => { n++; if (!ok) { bad++; console.log('❌', name, x); } else console.log('✅', name); };

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY, customer_name TEXT, phone TEXT, product TEXT,
  status TEXT, wilaya TEXT, commune TEXT, subzone_name TEXT, notes TEXT, order_notes TEXT,
  variant TEXT, day TEXT, created_at TEXT);
CREATE TABLE shipments(order_id INTEGER, code TEXT);
CREATE TABLE company_shipments(code TEXT, ref_number TEXT, status_code TEXT, status_name TEXT,
  recipient_name TEXT, recipient_mobile TEXT, recipient_zone TEXT, recipient_subzone TEXT,
  sheet_product_name TEXT, description TEXT, company_created_at TEXT, updated_at TEXT);`);
const order = db.prepare('INSERT INTO orders(id,customer_name,phone,product,status,wilaya,commune,day,created_at) VALUES(?,?,?,?,?,?,?,?,?)');
order.run(866, 'حسين ذهب', '0911365000', 'حامل تجفيف الملابس', 'مرفوعة لشركة التوصيل', 'مصراتة', 'مصراتة', '2026-12-20', '2026-12-20T10:00:00Z');
order.run(867, 'زبون آخر', '0922222222', 'منتج آخر', 'مؤكدة', 'طرابلس', 'طرابلس', '2026-12-20', '2026-12-20T10:00:00Z');
order.run(868, 'مكرر هاتف', '0933333333', 'منتج مكرر', 'مؤكدة', 'طرابلس', 'طرابلس', '2026-12-20', '2026-12-20T10:00:00Z');
order.run(869, 'مكرر هاتف', '0933333333', 'منتج مكرر', 'مؤكدة', 'طرابلس', 'طرابلس', '2026-12-20', '2026-12-20T10:00:00Z');
const ship = db.prepare('INSERT INTO company_shipments(code,ref_number,status_code,status_name,recipient_name,recipient_mobile,sheet_product_name,description,updated_at) VALUES(?,?,?,?,?,?,?,?,?)');
// شحنة يدوية بلا مرجع، نفس الطلبية 866 حرفيًا كما في لقطة ميلود
ship.run('N7041697', '', 'DTR', 'تم التسليم', 'حسين ذهب', '0911365000', 'حامل تجفيف الملابس', '', '2026-12-27T08:00:00Z');
// شحنة بمرجع ORD لطلبية 867
ship.run('N7042000', 'ORD-867', 'OTD', 'قيد التوصيل', 'زبون آخر', '0922222222', 'منتج آخر', '', '2026-12-27T08:00:00Z');
// شحنة ملتبسة: طلبيتان نفس الهاتف+المنتج
ship.run('N7043000', '', 'OTD', 'قيد التوصيل', 'مكرر هاتف', '0933333333', 'منتج مكرر', '', '2026-12-27T08:00:00Z');
// شحنة بلا طلبية أصلًا
ship.run('N7044000', '', 'OTD', 'قيد التوصيل', 'غريب', '0944444444', 'منتج غريب', '', '2026-12-27T08:00:00Z');

const byCode = searchCrm(db, 'N7041697');
check('بحث بالكود: نتيجة واحدة', byCode.orders.length === 1 && byCode.companyShipments.length === 0,
  JSON.stringify({ o: byCode.orders.map((o) => o.id), s: byCode.companyShipments.map((s) => s.code) }));
check('السطر الواحد هو الطلبية 866 بكودها وحالة الشركة',
  byCode.orders[0]?.id === 866 && byCode.orders[0]?.tracking_code === 'N7041697'
  && byCode.orders[0]?.carrier_status_name === 'تم التسليم');

const byPhone = searchCrm(db, '0911365000');
check('بحث بالهاتف: سطر واحد لا سطران', byPhone.orders.length === 1 && byPhone.companyShipments.length === 0);

const byRef = searchCrm(db, 'N7042000');
check('شحنة بمرجع ORD تندمج في طلبيتها', byRef.orders.length === 1 && byRef.orders[0]?.id === 867
  && byRef.companyShipments.length === 0 && byRef.orders[0]?.carrier_status_name === 'قيد التوصيل');

const ambiguous = searchCrm(db, 'N7043000');
check('اللبس لا يربط خطأ: الشحنة تبقى منفصلة', ambiguous.companyShipments.length === 1
  && ambiguous.companyShipments[0]?.code === 'N7043000');

const orphan = searchCrm(db, 'N7044000');
check('شحنة بلا طلبية تبقى سطر شركة واحدًا', orphan.orders.length === 0 && orphan.companyShipments.length === 1);

const scopedOut = searchCrm(db, 'N7041697', { orderIds: new Set([867]) });
check('عامل لا يرى شحنة طلبية غيره', scopedOut.orders.length === 0 && scopedOut.companyShipments.length === 0);
const scopedIn = searchCrm(db, 'N7041697', { orderIds: new Set([866]) });
check('العامل صاحبها يراها سطرًا واحدًا', scopedIn.orders.length === 1 && scopedIn.companyShipments.length === 0);

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const searchFn = app.slice(app.indexOf('function searchResultsHtml'), app.indexOf('function renderDashboard'));
check('الواجهة تعرض حالة الشركة في سطر الطلبية', searchFn.includes('o.carrier_status_name'));
check('عنوان النتائج بلا صفر شحنة', searchFn.includes("ships.length?`${ships.length} شحنة شركة`:''"));

console.log(`\n${n - bad}/${n} ناجح`);
process.exit(bad ? 1 : 0);
