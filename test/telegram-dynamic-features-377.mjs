import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { normalizeTelegramFeatures, TELEGRAM_FEATURES } from '../src/telegram.js';
import { evaluateWorkMonitor } from '../src/work-monitor.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// شروط ديناميكية يملؤها صاحب البزنس، لا ثابتة، وتُحصر في حدود آمنة
const f = normalizeTelegramFeatures({
  shipment_stuck: { enabled: true, hours: 24, attempts: 5, modeAny: 0 },
  shipment_failed: { enabled: true },
  new_idle: false,
  confirmed_unuploaded: { enabled: true, minutes: 99999 },
  bogus: { enabled: true },
});
ok(f.shipment_stuck.hours === 24 && f.shipment_stuck.attempts === 5 && f.shipment_stuck.modeAny === 0,
  'شروط الشحنة العالقة كما ملأها صاحب البزنس');
ok(f.shipment_failed.enabled === true && !('minAttempts' in f.shipment_failed) && f.new_idle.enabled === false,
  'تعذر التسليم بلا شرط زائد والتوافق مع القيمة المنطقية القديمة');
ok(f.confirmed_unuploaded.minutes === 1440 && !('minCount' in f.confirmed_unuploaded) && !('bogus' in f),
  'الشروط تُحصر في حدودها ولا خاصية مخترعة');
for (const key of ['shipment_failed', 'shipment_delivered', 'shipment_returned',
  'shipment_pickup_deferred', 'shipment_received', 'shipment_stuck', 'shipment_no_update'])
  ok(TELEGRAM_FEATURES.includes(key), `خاصية ${key} موجودة في بوب أب تيليغرام`);

const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY,customer_name TEXT,phone TEXT,product TEXT,status TEXT DEFAULT '',
  created_at TEXT,updated_at TEXT,assigned_to_id INTEGER,worked_by_id INTEGER,confirmed_by_id INTEGER,
  worked_at TEXT,confirmed_at TEXT,cancelled_at TEXT,deferred_upload_at TEXT,callback_at TEXT,
  hidden_from_table INTEGER DEFAULT 0);
CREATE TABLE order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER,type TEXT,from_value TEXT,to_value TEXT,actor_id INTEGER,created_at TEXT);
CREATE TABLE shipments(id INTEGER PRIMARY KEY,order_id INTEGER,code TEXT DEFAULT '');
CREATE TABLE company_shipments(code TEXT PRIMARY KEY,ref_number TEXT,status_code TEXT DEFAULT '',status_name TEXT DEFAULT '',
  attempts INTEGER,company_created_at TEXT,company_updated_at TEXT,updated_at TEXT,recipient_mobile TEXT DEFAULT '');
CREATE TABLE products(id INTEGER PRIMARY KEY,sheet_name TEXT);
CREATE TABLE product_variants(id INTEGER PRIMARY KEY,product_id INTEGER,variant_name TEXT,sku TEXT,stock_initial INTEGER);
INSERT INTO users VALUES(1,'owner','صاحب الشغل','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO orders VALUES(10,'زبون','0912345678','منتج','مرفوعة لشركة التوصيل','2026-12-24T10:00:00Z','2026-12-24T10:00:00Z',1,NULL,NULL,'2026-12-24T10:00:00Z',NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(11,'جديد','0987654321','منتج','','2026-12-27T13:20:00Z','2026-12-27T13:20:00Z',1,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
-- شحنة عالقة: أُنشئت قبل 3 أيام، 3 محاولات، لم تُسلّم، بلا تحديث منذ يومين
INSERT INTO company_shipments VALUES('N7049999','ORD-10','OTD','خارجة للتوصيل',3,'2026-12-24T10:00:00Z','2026-12-25T10:00:00Z','2026-12-25T10:00:00Z','0912345678');
-- شحنة مسلمة لا تدخل العالقة أبدًا
INSERT INTO company_shipments VALUES('N7048888','ORD-99','DTR','تم التسليم',5,'2026-12-20T10:00:00Z','2026-12-21T10:00:00Z','2026-12-21T10:00:00Z','0900000000');
INSERT INTO products VALUES(1,'منتج');
INSERT INTO product_variants VALUES(1,1,'أسود','SKU-1',1);
`);
const now = new Date('2026-12-27T14:00:00.000Z'); // 15:00 Algiers
const conditions = normalizeTelegramFeatures({
  new_idle: { enabled: true, minutes: 30 },
  shipment_stuck: { enabled: true, hours: 48, attempts: 3, modeAny: 1 },
  shipment_no_update: { enabled: true, hours: 24 },
});
const st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(), conditions });
const stuck = st.telegramEvents.find((x) => x.items?.some((i) => i.facets?.includes('shipment_stuck')));
ok(stuck && stuck.body.includes('#10') && stuck.body.includes('0912345678')
  && stuck.body.includes('كود التتبع: <code>N7049999</code>') && !stuck.body.includes('N7048888'),
  'العالقة >48 ساعة أو 3 محاولات بمعرف الطلبية والهاتف وكود التتبع، والمسلمة خارجها');
ok(stuck.refs[0].id === 10 && stuck.refs[0].trackingCode === 'N7049999',
  'مرجع الشحنة يحمل المعرف والهاتف وكود التتبع');
const noUpdate = st.telegramEvents.find((x) => x.items?.some((i) => i.facets?.includes('shipment_no_update')));
ok(noUpdate && noUpdate.body.includes('N7049999'), 'بلا تحديث منذ شرط صاحب البزنس');
ok(!st.telegramEvents.some((x) => x.feature === 'low_stock'),
  'مخزون قليل محذوف نهائيًا (v392)');
const idle = st.telegramEvents.find((x) => x.feature === 'new_idle');
ok(idle && idle.body.includes('#11') && idle.body.includes('0987654321')
  && !idle.body.includes('كود التتبع'),
  'قبل الشحن: المعرف والهاتف فقط، كود التتبع غير متوفر فلا يُذكر');
ok(idle.body.includes('<b>30</b> دقيقة'), 'عتبة الجديدة ديناميكية كما ضبطها صاحب البزنس لا ثابتة');

// شرط أشدّ يغيّر النتيجة فعلًا: عالقة 100 ساعة و5 محاولات معًا = لا حدث
const strict = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(),
  conditions: normalizeTelegramFeatures({
    shipment_stuck: { enabled: true, hours: 100, attempts: 5, modeAny: 0 } }) });
ok(!strict.telegramEvents.some((x) => x.items?.some((i) => i.facets?.includes('shipment_stuck'))),
  'تغيير الشروط يغيّر الإرسال فعلًا');

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
ok(server.includes("carrier_delivered: 'shipment_delivered'")
  && server.includes("carrier_problem: 'shipment_failed'")
  && server.includes("carrier_returned: 'shipment_returned'")
  && server.includes("carrier_pkh: 'shipment_pickup_deferred'"),
  'التسليم والتعذر والرجوع وتأجيل الاستلام خصائص مستقلة في الخادم');
ok(server.includes('conditions: telegramFeaturesForWorkspace')
  && !server.includes('cond.minAttempts') && !server.includes('cond.minAmount')
  && !server.includes('carrier_updates'),
  'شروط صاحب البزنس تصل المراقبة، والشروط الزائدة محذوفة');
ok(app.includes('data-telegram-param') && app.includes('shipment_stuck')
  && app.includes('رُفضت شحنة أو تعذّر تسليمها') && app.includes('شحنة تم تسليمها'),
  'بوب أب تيليغرام فيه كل الخصائص وحقول شروطها');
ok(server.includes('version: 420'), 'health v420');
console.log(`\n${n} فحصًا ناجحًا`);
