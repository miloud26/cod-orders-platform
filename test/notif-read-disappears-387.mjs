// v387 (ميلود 2026-12-27): أي إشعار يُقرأ يختفي وينقص من جرس
// الإشعارات فورًا — من اللوحة والعدّاد والبانر، ولا يعود من
// الخادم، ونسخه المكررة حرفيًا تُقرأ معه فلا تطفو مكانه.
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
// إشعاران مكرران حرفيًا للمدير + واحد مختلف + واحد للعامل
createNotification(db, { role: 'admin', type: 'new_order', title: 'طلبية جديدة', body: 'طلبية #1' });
createNotification(db, { role: 'admin', type: 'new_order', title: 'طلبية جديدة', body: 'طلبية #1' });
createNotification(db, { role: 'admin', type: 'carrier_problem', title: 'تعذر التسليم', body: 'طلبية #2' });
createNotification(db, { userId: 2, type: 'new_order', title: 'طلبية جديدة', body: 'طلبية #1' });

let rows = listNotifications(db, admin, 50);
ok(rows.length === 3, 'المدير يرى إشعاراته الثلاثة غير المقروءة');
const dup = rows.find((r) => r.type === 'new_order');
const changed = markNotificationsRead(db, admin, [dup.id]);
ok(changed === 2, 'قراءة السطر تعلّم نسخته المكررة حرفيًا مقروءة معه');
rows = listNotifications(db, admin, 50);
ok(rows.length === 1 && rows[0].type === 'carrier_problem',
  'المقروء اختفى من قائمة الخادم ولم تطفُ نسخته، والعدّاد نقص');
ok(listNotifications(db, worker, 50).length === 1,
  'إشعار العامل المطابق نصًا لم يُمسّ بقراءة المدير');
markNotificationsRead(db, admin, [rows[0].id]);
ok(listNotifications(db, admin, 50).length === 0,
  'قراءة آخر إشعار تصفّر القائمة فيختفي عدّاد الجرس');
ok(db.prepare('SELECT COUNT(*) c FROM notifications WHERE read_at IS NOT NULL').get().c === 0
  && db.prepare('SELECT COUNT(*) c FROM notifications').get().c === 1,
  'المقروء يُحذف من قاعدة البيانات نفسها (v389) ويبقى إشعار العامل وحده');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(server.includes('version: 406'), 'health v387');
ok(app.includes('state.notifications = (state.notifications || []).filter((x) =>')
  && app.includes("x.id !== n.id && `${x.type}|${x.title}|${x.body}` !== dupKey"),
  'الواجهة تحذف المقروء ونسخه من الحالة فورًا');
ok(app.includes('renderTopbar();\n  const orderId = notifOrderId(n);'),
  'الشريط يُعاد رسمه لحظيًا فينقص عدّاد الجرس عند القراءة');
ok(app.includes('el.dataset.notifBanner = n.id;')
  && app.includes('document.querySelectorAll(`[data-notif-banner="${n.id}"]`)'),
  'بانر الإشعار المقروء يختفي معه');
console.log(`\n${n} ناجح، 0 فاشل`);
