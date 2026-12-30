// v389 (ميلود 2026-12-27): الإشعارات في حساب العامل والأدمن
// ليست متساوية رغم وجود عامل واحد، والإشعار يُسجَّل في قاعدة
// البيانات وعند قراءته يُحذف منها حتى لا يظهر مرة أخرى، في
// الدورين معًا.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createNotification, createNotificationBothRoles, listNotifications, markNotificationsRead } from '../src/crm.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'sara','سارة','CONF-004','CONF-004','confirmation',1,1,NULL,'2026-01-01');
`);
const admin = { id: 1, role: 'admin' };
const worker = { id: 2, role: 'confirmation' };
const titles = (rows) => rows.map((r) => `${r.type}|${r.title}|${r.body}`).sort();

// إشعار مشترك واحد: نسخة أدمن ونسخة عامل بنفس النص حرفيًا
createNotificationBothRoles(db, { workerIds: [2], type: 'new_order', title: 'طلب جديد من الشيت',
  body: 'طلبية #10 — زبون', url: '/orders', entity: 'order', entityId: 10, dedupeKey: 'new-order:10' });
// بلا عامل محدد (طلبية غير مسندة): يصل العامل أيضًا لا الأدمن وحده
createNotificationBothRoles(db, { type: 'carrier_problem', title: 'تعذر التسليم',
  body: 'طلبية #11 · N7040011', url: '/shipments', entity: 'order', entityId: 11, dedupeKey: 'carrier:N7040011:DEX' });
// إعادة نفس الحدث لا تكرر أي نسخة
createNotificationBothRoles(db, { workerIds: [2], type: 'new_order', title: 'طلب جديد من الشيت',
  body: 'طلبية #10 — زبون', url: '/orders', entity: 'order', entityId: 10, dedupeKey: 'new-order:10' });

let a = listNotifications(db, admin, 50);
let w = listNotifications(db, worker, 50);
ok(a.length === 2 && w.length === 2, 'الجرسان متساويان عددًا بعامل واحد');
ok(JSON.stringify(titles(a)) === JSON.stringify(titles(w)),
  'نفس الإشعارات بنفس العنوان والنص في حساب الأدمن وحساب العامل');
ok(db.prepare('SELECT COUNT(*) c FROM notifications').get().c === 4,
  'كل إشعار مسجل في قاعدة البيانات نسخةً لكل دور');

// قراءة الأدمن تحذف نسخته من القاعدة ولا تمس نسخة العامل
const readAdmin = a.find((r) => r.type === 'new_order');
ok(markNotificationsRead(db, admin, [readAdmin.id]) === 1, 'قراءة الأدمن حذفت نسخته');
ok(!db.prepare('SELECT 1 FROM notifications WHERE id=?').get(readAdmin.id),
  'المقروء محذوف من قاعدة البيانات نفسها لا مخفي فقط');
ok(listNotifications(db, admin, 50).length === 1
  && listNotifications(db, worker, 50).length === 2,
  'نسخة العامل باقية لم تُمسّ بقراءة الأدمن');
// إعادة إنشاء نفس الإشعار بعد قراءته وحذفه لا تعيده أبدًا
const again = createNotificationBothRoles(db, { workerIds: [2], type: 'new_order',
  title: 'طلب جديد من الشيت', body: 'طلبية #10 — زبون', url: '/orders',
  entity: 'order', entityId: 10, dedupeKey: 'new-order:10' });
ok(!again.created && listNotifications(db, admin, 50).length === 1,
  'المقروء المحذوف لا يعود ولو أعيد طلب إنشائه بنفس المفتاح');

// قراءة العامل تحذف نسخته من القاعدة كذلك
w = listNotifications(db, worker, 50);
const readWorker = w.find((r) => r.type === 'new_order');
markNotificationsRead(db, worker, [readWorker.id]);
ok(!db.prepare('SELECT 1 FROM notifications WHERE id=?').get(readWorker.id)
  && listNotifications(db, worker, 50).length === 1,
  'قراءة العامل حذفت نسخته من القاعدة ونقص جرّسه');
// قراءة الكل تحذف الباقي من القاعدة في الدورين
markNotificationsRead(db, admin, null);
markNotificationsRead(db, worker, null);
ok(db.prepare('SELECT COUNT(*) c FROM notifications').get().c === 0,
  'قراءة الكل في الدورين تفرّغ جدول الإشعارات حرفيًا');

// كل الإشعارات الحقيقية للأدمن والعامل إلا عامل لا يعمل (v392)
createNotificationBothRoles(db, { type: 'payout', title: 'دفعة مالية جديدة',
  body: 'وصلت دفعة 100 من شركة التوصيل', url: '/payouts', entity: 'payout',
  entityId: 1, dedupeKey: 'payout:1' });
ok(listNotifications(db, admin, 50).length === 1
  && listNotifications(db, worker, 50).length === 1,
  'الدفعة المالية تصل الأدمن والعامل معًا');
createNotificationBothRoles(db, { type: 'worker_idle', title: 'عامل لا يعمل الآن',
  body: 'العامل: سارة · المعرف: CONF-004', url: '/members', entity: 'user',
  entityId: 2, dedupeKey: 'worker-idle:2:test' });
ok(listNotifications(db, admin, 50).some((n) => n.type === 'worker_idle')
  && !listNotifications(db, worker, 50).some((n) => n.type === 'worker_idle'),
  'عامل لا يعمل للأدمن وحده لا يصل العامل');

// موازنة الموجود: إشعار قديم عند الأدمن وحده تنشأ له نسخة عامل
const db2 = new DatabaseSync(':memory:');
db2.exec(`
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'sara','سارة','CONF-004','CONF-004','confirmation',1,1,NULL,'2026-01-01');
INSERT INTO settings VALUES('annoncesBadgePurge20261227','{}'),('notifDupPurge20261227','{}');
CREATE TABLE notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,role TEXT NOT NULL DEFAULT '',type TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',url TEXT NOT NULL DEFAULT '/overview',entity TEXT NOT NULL DEFAULT '',entity_id TEXT NOT NULL DEFAULT '',dedupe_key TEXT NOT NULL DEFAULT '',read_at TEXT,created_at TEXT NOT NULL,user_identity TEXT);
INSERT INTO notifications(user_id,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
  VALUES(NULL,'admin','new_order','طلب جديد من الشيت','طلبية #20','/orders','order','20','new-order:20:admin','2026-12-27T10:00:00.000Z');
INSERT INTO notifications(user_id,role,type,title,body,url,entity,entity_id,dedupe_key,read_at,created_at)
  VALUES(NULL,'admin','order_status','تغيّرت حالة طلب','طلبية #21','/orders','order','21','sheet-confirmed:21:admin','2026-12-27T11:00:00.000Z','2026-12-27T10:00:00.000Z');
`);
const a2 = listNotifications(db2, admin, 50);
const w2 = listNotifications(db2, worker, 50);
ok(a2.length === 1 && w2.length === 1 && w2[0].body === 'طلبية #20',
  'الموجود غير المقروء عند الأدمن وحده وُوزن بنسخة للعامل بنفس النص');
ok(db2.prepare("SELECT COUNT(*) c FROM notifications WHERE body='طلبية #21'").get().c === 0,
  'المقروء القديم حُذف من القاعدة عند الترقية ولم يُنسخ للعامل');

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const monitor = readFileSync(new URL('../src/work-monitor.js', import.meta.url), 'utf8');
ok(/version: 4[7-9][0-9]/.test(server), 'health v389');
ok(server.includes('createNotificationBothRoles(db,')
  && !server.includes('Number(uid) !== Number(event.actorId'),
  'الخادم يسجل النسختين ولا يستبعد صاحب الإجراء');
ok(monitor.includes('createNotificationBothRoles') && !monitor.includes('body(ownRows)'),
  'مراقبة العمل بنفس النص والعدد للدورين');
console.log(`\n${n} ناجح، 0 فاشل`);
