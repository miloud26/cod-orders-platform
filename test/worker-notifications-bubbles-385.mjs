// v385 (فحص حساب عامل تأكيد 2026-12-27): إشعارات المراقبة تصل كل
// عامل بعدد طلبياته/شحناته وحده، وأول Bootstrap يحملها، ونبضة
// الحضور تحمل الإشعارات لحظيًا مع الفقاعات.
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
CREATE TABLE shipments(id INTEGER PRIMARY KEY,order_id INTEGER,code TEXT DEFAULT '',status_code TEXT DEFAULT '');
CREATE TABLE company_shipments(code TEXT PRIMARY KEY,ref_number TEXT,status_code TEXT DEFAULT '',status_name TEXT DEFAULT '',
  attempts INTEGER,company_created_at TEXT,company_updated_at TEXT,updated_at TEXT,recipient_mobile TEXT DEFAULT '');
CREATE TABLE products(id INTEGER PRIMARY KEY,sheet_name TEXT);
CREATE TABLE product_variants(id INTEGER PRIMARY KEY,product_id INTEGER,variant_name TEXT,sku TEXT,stock_initial INTEGER);
INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'workera','عامل أ','CONF-002','CONF-002','confirmation',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(3,'workerb','عامل ب','CONF-003','CONF-003','confirmation',1,1,NULL,'2026-01-01');
INSERT INTO orders VALUES(1,'أ','0911111111','منتج أ','مؤكدة','2026-12-27T11:00:00Z','2026-12-27T12:00:00Z',2,NULL,2,NULL,'2026-12-27T12:00:00Z',NULL,NULL,NULL,0);
INSERT INTO orders VALUES(2,'ب','0922222222','منتج ب','مؤكدة','2026-12-27T11:00:00Z','2026-12-27T12:00:00Z',3,NULL,3,NULL,'2026-12-27T12:00:00Z',NULL,NULL,NULL,0);
INSERT INTO orders VALUES(3,'جديد أ','0933333333','منتج أ','','2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(4,'جديد ب','0944444444','منتج ب','','2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',3,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);
INSERT INTO orders VALUES(5,'شحنة ب','0955555555','منتج ب','مرفوعة لشركة التوصيل','2026-12-24T10:00:00Z','2026-12-24T10:00:00Z',3,NULL,3,'2026-12-24T10:00:00Z',NULL,NULL,NULL,NULL,0);
INSERT INTO company_shipments VALUES('N7049999','ORD-5','DEX','فشل التسليم',3,'2026-12-24T10:00:00Z','2026-12-24T10:00:00Z','2026-12-24T10:00:00Z','0955555555');
`);
const now = new Date('2026-12-27T14:00:00.000Z'); // 15:00 Algiers
const st = evaluateWorkMonitor(db, { now, user: { id: 3, role: 'confirmation' }, presence: new Map() });
ok(st.bubbleAttentionOrderIds.join() === '4,2'
  && st.bubbleAttentionShipmentCodes.join() === 'N7049999'
  && st.priorityOrderIds.join() === '4',
  'فقاعات العامل ب وأولويته من طلبياته وشحنته وحدهما');
ok(st.counts.newUntouchedOverHour === 1 && st.counts.confirmedOver30 === 1
  && st.counts.confirmedOver60 === 1 && st.counts.shipmentStuck === 1
  && st.counts.shipmentNoUpdate === 1 && st.counts.shipmentFailed === 1,
  'عدادات المراقبة للعامل بعدد طلبياته وحده، لا مجموع كل العمال');
const mine = db.prepare('SELECT type,title,body,entity_id FROM notifications WHERE user_id=3 ORDER BY id').all();
ok(!mine.some((x) => x.type === 'work_monitor_new' || x.type === 'worker_idle'),
  'جديدة بلا عمل مسندة: لا إشعار طلبية للعامل، إشعار العامل الواحد للمدير (v420)');
ok(mine.filter((x) => x.type === 'work_monitor_confirmed').length === 1
  && mine.every((x) => x.type !== 'work_monitor_confirmed' || x.body.includes('يوجد 2')),
  'إشعار المؤكدة الواحد يصل العامل ب بنفس نص وعدد الأدمن حرفيًا (v420)');
ok(mine.filter((x) => x.type === 'work_monitor_stuck' || x.type === 'work_monitor_no_update').length === 1
  && mine.some((x) => x.body.includes('عالقة') && x.body.includes('بلا تحديث')),
  'إشعار مشاكل الشحنة الواحد (عالقة+بلا تحديث) يصل عاملها، لا المدير وحده (v420)');
const admin = db.prepare("SELECT type,body FROM notifications WHERE role='admin'").all();
ok(admin.some((x) => x.type === 'work_monitor_confirmed' && x.body.includes('يوجد 2')),
  'المدير والعامل يريان المجموع نفسه في الإشعار (v389)');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(server.indexOf('const bootWorkMonitor = workMonitorState(user);')
    < server.indexOf('notifications: listNotifications(db,user,50)'),
  'Bootstrap يقيّم المراقبة قبل قراءة الإشعارات فأول تحميل يحملها');
ok(server.includes('notifications: listNotifications(db, user, 50), notificationsTotal: countNotifications(db, user), callbacksDue: dueCallbacks(db, user)')
  && app.includes('fa(e.notifications, e.callbacksDue)')
  && app.includes('ka(e), Gt()'),
  'نبضة الحضور تحمل الإشعارات والواجهة تعرض البانر والصوت والجرس لحظيًا');
ok(/version: 4[7-9][0-9]/.test(server), 'health v420');
console.log(`\n${n} فحصًا ناجحًا`);
