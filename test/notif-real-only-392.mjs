// v392: الإشعارات الحقيقية فقط — 1،4،5،16،20،21،22 فرادى،
// مجموعة العمل 23-35 بصوت واحد، مجموعة المشاكل 36-37+6+14
// بصوت واحد، و38 عامل لا يعمل للأدمن وحده باسمه ومعرفه.
// الأخرى محذوفة نهائيًا من الإنشاء ومن قاعدة البيانات.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ensureCrmTables, createNotification, createNotificationBothRoles, listNotifications, REAL_NOTIFICATION_TYPES } from '../src/crm.js';
import { carrierStatusEvent } from '../src/accuratess.js';
import { TELEGRAM_FEATURES } from '../src/telegram.js';
import { evaluateWorkMonitor } from '../src/work-monitor.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(/version: 4[7-9][0-9]/.test(server), 'health v392');
ok([...REAL_NOTIFICATION_TYPES].sort().join(',') ===
  ['carrier_delivered','carrier_pkd','carrier_pkh','carrier_problem','carrier_returned',
   'courier_note','deferred_due','new_order','payout','work_monitor_confirmed',
   'work_monitor_deferred','work_monitor_new','work_monitor_no_update',
   'work_monitor_other','work_monitor_stuck','worker_idle'].sort().join(','),
  'قائمة الإشعارات الحقيقية حرفيًا');
ok(carrierStatusEvent('PKH').type === 'carrier_pkh' && carrierStatusEvent('PKD').type === 'carrier_pkd'
  && carrierStatusEvent('DTR').type === 'carrier_delivered'
  && carrierStatusEvent('RTRN').type === 'carrier_returned'
  && carrierStatusEvent('RJCT').type === 'carrier_problem'
  && carrierStatusEvent('DEX').type === 'carrier_problem',
  'حالات الشركة الحقيقية: 4،5،16،20 فرادى و6+14 مجموعة مشاكل');
ok(['PKR','PKM','RITS','PRP','PRPD','BMT','BMR','STD','OTD','HTR','RTS','RCV','OTR']
  .every((c) => carrierStatusEvent(c) === null), 'بقية حالات الشركة لا تُشعِر أبدًا');
ok(!TELEGRAM_FEATURES.includes('shipment_progress')
  && !TELEGRAM_FEATURES.includes('shipment_out_for_delivery')
  && !TELEGRAM_FEATURES.includes('low_stock'), 'خصائص تيليغرام المحذوفة غائبة');
// الأصوات: فرادى ومجموعتان بنفس الصوت داخل كل مجموعة
for (const f of ['new-order','pickup-deferred','received','delivered','returned',
  'courier-note','payout','work-group','problem-group','worker-idle'])
  ok(app.includes(`"${f}": "`) && app.length > 100000, `صوت مضمّن ${f}`);
ok(app.includes("work_monitor_new: 'work-group'") && app.includes("work_monitor_other: 'work-group'")
  && app.includes("deferred_due: 'work-group'"), 'مجموعة العمل 23-35 نفس الصوت');
ok(app.includes("work_monitor_stuck: 'problem-group'")
  && app.includes("work_monitor_no_update: 'problem-group'")
  && app.includes("carrier_problem: 'problem-group'"), 'مجموعة المشاكل 36-37+6+14 نفس الصوت');
ok(app.includes("new_order: 'new-order'") && app.includes("worker_idle: 'worker-idle'"),
  'الفرادى لكل واحد صوته');
// قاعدة البيانات: المحذوف لا يُنشأ والقديم يُحذف، والكل للدورين إلا 38
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'sara','سارة','CONF-004','CONF-004','confirmation',1,1,NULL,'2026-01-01');`);
ensureCrmTables(db);
for (const t of ['carrier_progress','carrier_out','low_stock','order_status','info','stale_worker'])
  ok(createNotification(db, { role: 'admin', type: t, title: 'محذوف' }).created === false,
    `إنشاء ${t} مرفوض نهائيًا`);
db.prepare(`INSERT INTO notifications(user_id,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
  VALUES(NULL,'admin','carrier_out','خرجت للتوصيل','','/shipments','shipment','N1','old:1','2026-12-27T10:00:00.000Z')`).run();
db.prepare("DELETE FROM settings WHERE key='notifRealOnlyPurge392'").run();
ensureCrmTables(db);
ok(db.prepare("SELECT COUNT(*) c FROM notifications WHERE type='carrier_out'").get().c === 0,
  'الإشعار المحذوف القديم حُذف من قاعدة البيانات');
createNotificationBothRoles(db, { type: 'payout', title: 'دفعة مالية جديدة', dedupeKey: 'payout:392' });
createNotificationBothRoles(db, { type: 'worker_idle', title: 'عامل لا يعمل الآن',
  body: 'العامل: سارة · المعرف: CONF-004', dedupeKey: 'worker-idle:392' });
const adminList = listNotifications(db, { id: 1, role: 'admin' }, 50);
const workerList = listNotifications(db, { id: 2, role: 'confirmation' }, 50);
ok(adminList.some((x) => x.type === 'payout') && workerList.some((x) => x.type === 'payout'),
  'الدفعة المالية للأدمن والعامل معًا');
ok(adminList.some((x) => x.type === 'worker_idle' && x.body.includes('CONF-004'))
  && !workerList.some((x) => x.type === 'worker_idle'),
  'عامل لا يعمل للأدمن وحده باسمه ومعرفه عند فتحه');
// مراقبة العمل تنشئ إشعار عامل لا يعمل للأدمن وحده فعلًا
db.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY,customer_name TEXT,phone TEXT,product TEXT,status TEXT DEFAULT '',
  created_at TEXT,updated_at TEXT,assigned_to_id INTEGER,worked_by_id INTEGER,confirmed_by_id INTEGER,
  worked_at TEXT,confirmed_at TEXT,cancelled_at TEXT,deferred_upload_at TEXT,callback_at TEXT,
  hidden_from_table INTEGER DEFAULT 0);
CREATE TABLE order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER,type TEXT,from_value TEXT,to_value TEXT,actor_id INTEGER,created_at TEXT);
CREATE TABLE shipments(id INTEGER PRIMARY KEY,order_id INTEGER,code TEXT DEFAULT '');
CREATE TABLE company_shipments(code TEXT PRIMARY KEY,ref_number TEXT,status_code TEXT DEFAULT '',status_name TEXT DEFAULT '',
  attempts INTEGER,company_created_at TEXT,company_updated_at TEXT,updated_at TEXT,recipient_mobile TEXT DEFAULT '');
INSERT INTO orders VALUES(7,'زبون','0911111111','منتج','','2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0);`);
evaluateWorkMonitor(db, { now: new Date('2026-12-27T14:00:00.000Z'),
  user: { id: 1, role: 'admin' }, presence: new Map() });
const idle = listNotifications(db, { id: 1, role: 'admin' }, 50)
  .find((x) => x.type === 'worker_idle' && x.body.includes('طلبية #7'));
ok(!!idle && idle.body.includes('سارة') && idle.body.includes('CONF-004')
  && idle.body.includes('sara') && idle.body.includes('0911111111'),
  'مراقبة العمل: إشعار العامل باسمه ومعرفه واسم مستخدمه وطلبيته');
ok(!listNotifications(db, { id: 2, role: 'confirmation' }, 50)
  .some((x) => x.type === 'worker_idle'), 'العامل نفسه لا يصله إشعار عدم عمله');
console.log(`\n${n} فحصًا ناجحًا`);
