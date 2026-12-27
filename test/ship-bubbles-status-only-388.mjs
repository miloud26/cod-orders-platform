// v388 (ميلود 2026-12-27): فقاعات صفحة الطلبات والتتبع لا تعمل
// أنيميشن عشوائيًا؛ كل فقاعة حالة حسب حالتها وعدد الشحنات داخلها
// وشروط الإعدادات، وفقاعات العمال والإسناد غير معنية فلا تعمل.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { evaluateWorkMonitor } from '../src/work-monitor.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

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
INSERT INTO users VALUES(2,'sara','Sara','CONF-004','CONF-004','confirmation',1,1,NULL,'2026-01-01');
INSERT INTO orders VALUES(10,'أ','0911111111','منتج','مرفوعة لشركة التوصيل','2026-12-24T10:00:00Z','2026-12-24T10:00:00Z',2,NULL,NULL,'2026-12-24T10:00:00Z',NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(11,'ب','0922222222','منتج','مرفوعة لشركة التوصيل','2026-12-27T10:00:00Z','2026-12-27T10:00:00Z',NULL,NULL,NULL,'2026-12-27T10:00:00Z',NULL,NULL,NULL,NULL,0);
-- PKR عالقة 3 أيام عند سارة: تتجاوز شرط 48 ساعة.
INSERT INTO company_shipments VALUES('N1','ORD-10','PKR','طلب شحن',0,'2026-12-24T10:00:00Z','2026-12-27T13:00:00Z','2026-12-27T13:00:00Z','0911111111');
-- PRP وOTD حديثتان بتحديث حديث ومحاولات قليلة: لا تتجاوزان أي شرط.
INSERT INTO company_shipments VALUES('N2','ORD-10','PRP','جارٍ التحضير',0,'2026-12-27T12:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0911111111');
INSERT INTO company_shipments VALUES('N3','ORD-11','OTD','خارجة للتوصيل',1,'2026-12-27T11:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0922222222');
-- DEX تعذّر تسليمها: حالة محتاجة بذاتها.
INSERT INTO company_shipments VALUES('N4','ORD-11','DEX','تعذر التسليم',1,'2026-12-27T10:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0922222222');
`);
const now = new Date('2026-12-27T14:00:00.000Z'); // 15:00 Algiers

let st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map() });
ok(st.bubbleAttentionShipmentCodes.sort().join() === 'N1,N4',
  'الخادم يرسل أكواد الشحنات المتجاوزة الشروط حرفيًا فقط');
ok(st.shipmentBubbleAlerts.all && st.shipmentBubbleAlerts.PKR && st.shipmentBubbleAlerts.DEX,
  'فقاعتا PKR وDEX تعملان لأن داخل عددهما شحنة محتاجة');
ok(!st.shipmentBubbleAlerts.PRP && !st.shipmentBubbleAlerts.OTD,
  'فقاعتا PRP وOTD لا تعملان بسبب شحنة في حالة أخرى');
ok(!Object.keys(st.shipmentWorkerBubbleAlerts).length,
  'فقاعات العمال والإسناد فارغة دائمًا: غير معنية بالأنيميشن');

// شروط الإعدادات تحكم: رفع عتبة العالقة فوق عمر N1 يوقف PKR وحدها.
st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(),
  tracking: { bubbleAnimation: true, thresholds: { stuckHours: 720, stuckAttempts: 20, noUpdateHours: 720 } } });
ok(!st.shipmentBubbleAlerts.PKR && st.shipmentBubbleAlerts.DEX
  && !Object.keys(st.shipmentWorkerBubbleAlerts).length,
  'عتبات الإعدادات تحكم كل حالة على حدة، والعمال بلا أنيميشن');

// إيقاف أنيميشن الفقاعات من الإعدادات يوقف فقاعات الحالات كلها.
st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(),
  tracking: { bubbleAnimation: false } });
ok(!st.bubbleAttentionShipmentCodes.length
  && !Object.keys(st.shipmentBubbleAlerts).length
  && !Object.keys(st.shipmentWorkerBubbleAlerts).length,
  'مفتاح إعدادات الفقاعات يوقف أنيميشن حالات التتبع كلها');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const workerBubble = app.slice(app.indexOf('const aWorkerBubble'),
  app.indexOf('const aWorkerBubbles'));
ok(workerBubble.includes('dorvilo-worker-bubble')
  && !workerBubble.includes('work-monitor-pulse')
  && !workerBubble.includes('workShipmentCountBubbleAlert'),
  'واجهة فقاعات العمال والإسناد بلا كلاس أنيميشن إطلاقًا');
ok(app.includes("workShipmentCountBubbleAlert(value === 'in-transit' ? cs : cs.filter((x) => x.status_code === value))")
  && app.includes('workShipmentCountBubbleAlert(cs.filter((x) => x.status_code === c))'),
  'فقاعة كل حالة تتبع تحكم من شحنات حالتها داخل عددها فقط');
ok(server.includes('version: 393'), 'health v388');
console.log(`\n${n} فحصًا ناجحًا`);
