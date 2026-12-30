// v387 (ميلود 2026-12-27): أي إشعار يُقرأ يختفي وينقص من جرس
// الإشعارات فورًا — من اللوحة والعدّاد والبانر، ولا يعود من
// الخادم. v420: الحذف بالمعرف وحده، فمطابق النص لا يُحذف معه.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createNotification, listNotifications, markNotificationsRead } from '../src/crm.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'workera','عامل أ','CONF-002','CONF-002','confirmation',1,1,NULL,'2026-01-01');
`);
const admin = { id: 1, role: 'admin' };
const worker = { id: 2, role: 'confirmation' };
// v471: إشعاران مكرران حرفيًا بلا مفتاح صريح صارا واحدًا بمفتاح مشتق ثابت + واحد مختلف + واحد للعامل
createNotification(db, { role: 'admin', type: 'new_order', title: 'طلبية جديدة', body: 'طلبية #1' });
createNotification(db, { role: 'admin', type: 'new_order', title: 'طلبية جديدة', body: 'طلبية #1' });
createNotification(db, { role: 'admin', type: 'carrier_problem', title: 'تعذر التسليم', body: 'طلبية #2' });
createNotification(db, { userId: 2, type: 'new_order', title: 'طلبية جديدة', body: 'طلبية #1' });

let rows = listNotifications(db, admin, 50);
ok(rows.length === 2, 'المدير يرى إشعاريه: المكرر حرفيًا واحد لا اثنان (v471)');
const dup = rows.find((r) => r.type === 'new_order');
const changed = markNotificationsRead(db, admin, [dup.id]);
ok(changed === 1, 'قراءة السطر تحذفه وحده بالمعرف (v420)');
rows = listNotifications(db, admin, 50);
ok(rows.length === 1 && rows.some((r) => r.type === 'carrier_problem'),
  'المقروء اختفى والمختلف بقي، والعدّاد نقص واحدًا');
ok(listNotifications(db, worker, 50).length === 1,
  'إشعار العامل المطابق نصًا لم يُمسّ بقراءة المدير');
markNotificationsRead(db, admin, rows.map((r) => r.id));
ok(listNotifications(db, admin, 50).length === 0,
  'قراءة آخر إشعار تصفّر القائمة فيختفي عدّاد الجرس');
ok(db.prepare('SELECT COUNT(*) c FROM notifications WHERE read_at IS NOT NULL').get().c === 0
  && db.prepare('SELECT COUNT(*) c FROM notifications').get().c === 1,
  'المقروء يُحذف من قاعدة البيانات نفسها (v389) ويبقى إشعار العامل وحده');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(/version: 4[7-9][0-9]/.test(server), 'health v420');
ok(app.includes('K.notifications = (K.notifications || []).filter(a => a.id !== e.id)'),
  'الواجهة تحذف المقروء وحده بالمعرف من الحالة فورًا (v420)');
ok(app.includes('document.querySelectorAll(`[data-notif-banner="${e.id}"]`)'),
  'بانر المقروء يختفي معه');
ok(app.includes('s.dataset.notifBanner = e.id'),
  'بانر الإشعار مربوط بمعرفه');
console.log(`\n${n} ناجح، 0 فاشل`);
