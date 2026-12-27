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
INSERT INTO users VALUES(3,'other','عامل آخر','CONF-009','CONF-009','confirmation',1,1,NULL,'2026-01-01');
-- قبل الشحن: جديدة بلا عمل منذ ساعتين عند سارة
INSERT INTO orders VALUES(1,'أ','0911111111','منتج','','2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
-- طلبيات الشحنات
INSERT INTO orders VALUES(10,'ب','0922222222','منتج','مرفوعة لشركة التوصيل','2026-12-24T10:00:00Z','2026-12-24T10:00:00Z',2,NULL,NULL,'2026-12-24T10:00:00Z',NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(11,'ج','0933333333','منتج','مرفوعة لشركة التوصيل','2026-12-26T10:00:00Z','2026-12-26T10:00:00Z',3,NULL,NULL,'2026-12-26T10:00:00Z',NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(12,'د','0944444444','منتج','مرفوعة لشركة التوصيل','2026-12-27T10:00:00Z','2026-12-27T10:00:00Z',NULL,NULL,NULL,'2026-12-27T10:00:00Z',NULL,NULL,NULL,NULL,0);
-- بعد الشحن قبل الخروج: PKR عالقة 3 أيام عند سارة
INSERT INTO company_shipments VALUES('N1','ORD-10','PKR','طلب شحن',0,'2026-12-24T10:00:00Z','2026-12-27T13:00:00Z','2026-12-27T13:00:00Z','0922222222');
-- أثناء التوصيل: DEX تعذّر تسليمها عند عامل آخر، حديثة لكن التعذر وحده يكفي
INSERT INTO company_shipments VALUES('N2','ORD-11','DEX','فشل التسليم',1,'2026-12-27T10:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0933333333');
-- أثناء التوصيل بلا إسناد: OTD بلا تحديث منذ يومين
INSERT INTO company_shipments VALUES('N3','ORD-12','OTD','خارجة للتوصيل',0,'2026-12-25T10:00:00Z','2026-12-25T10:00:00Z','2026-12-25T10:00:00Z','0944444444');
-- طبيعية حديثة: لا أنيميشن
INSERT INTO company_shipments VALUES('N4','ORD-12','PRP','جارٍ التحضير',0,'2026-12-27T12:00:00Z','2026-12-27T13:30:00Z','2026-12-27T13:30:00Z','0944444444');
-- مرتجعة في الطريق قديمة: ليست قيد توصيل نحو الزبون، لا فقاعة لها
INSERT INTO company_shipments VALUES('N5','ORD-10','RTS','راجعة',9,'2026-12-20T10:00:00Z','2026-12-20T10:00:00Z','2026-12-20T10:00:00Z','0922222222');
-- مسلمة قديمة: خارج التتبع أصلًا
INSERT INTO company_shipments VALUES('N6','ORD-10','DTR','تم التسليم',9,'2026-12-20T10:00:00Z','2026-12-20T10:00:00Z','2026-12-20T10:00:00Z','0922222222');
`);
const now = new Date('2026-12-27T14:00:00.000Z'); // 15:00 Algiers

let st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map() });
ok(st.bubbleAlerts['بدون حالة'] && st.orderBubbleAllAlert,
  'قبل الشحن: فقاعة «بدون حالة» وفقاعة «الكل» في الطلبيات تتحركان');
ok(st.shipmentBubbleAlerts.all && st.shipmentBubbleAlerts.PKR
  && st.shipmentBubbleAlerts.DEX && st.shipmentBubbleAlerts.OTD,
  'بعد الشحن وأثناء التوصيل: «قيد التوصيل» وحالات PKR/DEX/OTD تتحرك');
ok(!st.shipmentBubbleAlerts.PRP && !st.shipmentBubbleAlerts.RTS
  && !st.shipmentBubbleAlerts.DTR,
  'الطبيعية والمرتجعة والمسلمة بلا أنيميشن فقاعة');
ok(st.shipmentWorkerBubbleAlerts.all && st.shipmentWorkerBubbleAlerts['2']
  && st.shipmentWorkerBubbleAlerts['3'] && st.shipmentWorkerBubbleAlerts['0'],
  'فقاعات عمال التتبع: الكل وسارة والعامل الآخر وبلا إسناد');
ok(['N1', 'N2', 'N3'].every((c) => st.animatedShipmentCodes.includes(c))
  && !st.animatedShipmentCodes.includes('N4')
  && st.counts.shipmentAttention === 3,
  'صفوف/بطاقات الشحنات المحتاجة انتباهًا تتحرك مع فقاعاتها');

// نطاق العامل: سارة ترى شحنتها وحدها، لا شحنة غيرها ولا بلا إسناد
st = evaluateWorkMonitor(db, { now, user: { id: 2, role: 'confirmation' }, presence: new Map() });
ok(st.shipmentBubbleAlerts.PKR && !st.shipmentBubbleAlerts.DEX
  && !st.shipmentBubbleAlerts.OTD && st.animatedShipmentCodes.join() === 'N1',
  'العامل يرى أنيميشن شحناته وحده، بلا تسريب شحنات غيره');

// مفتاح الإعدادات الواحد يوقف الجهتين معًا
st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map(),
  tracking: { bubbleAnimation: false, rowAnimation: false } });
ok(!Object.keys(st.bubbleAlerts).length && !st.orderBubbleAllAlert
  && !Object.keys(st.shipmentBubbleAlerts).length
  && !st.animatedOrderIds.length && !st.animatedShipmentCodes.length,
  'إيقاف أنيميشن الفقاعات والصفوف من الإعدادات يوقف قبل الشحن وبعده معًا');

// الواجهة: الطلبيات والتتبع للمدير والعامل
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(app.includes("workShipmentCountBubbleAlert(value === 'in-transit' ? cs : cs.filter((x) => x.status_code === value))")
  && app.includes('workShipmentCountBubbleAlert(cs)')
  && app.includes('workShipmentCountBubbleAlert(cs.filter((x) => x.status_code === c))'),
  'فقاعات التتبع للمدير والعامل مربوطة بالأنيميشن حسب شحنات عددها');
ok(app.includes('workShipmentCountBubbleAlert(rows)')
  && app.includes('workAnimatedShipment(x)'),
  'فقاعة عامل التتبع وصف/بطاقة الشحنة مربوطتان');
ok(app.includes("['orders', 'product', 'overview', 'shipments']"),
  'نبضة الحضور تحدّث صفحة التتبع في مكانها عند تغيّر الأنيميشن');
ok(css.includes('.status-pill.work-monitor-pulse') && css.includes('opacity: 1'),
  'الفقاعة المحتاجة انتباهًا واضحة ولو غير مختارة');
ok(server.includes('version: 386'), 'health v381');
console.log(`\n${n} فحصًا ناجحًا`);
