// v410 ميلود: «في الاشعارات اعمل كل مقروء ولما اعمل رفراش تظهر ثان»
// السبب: زر الكل كان يرسل معرفات الظاهر فقط (أول 100) فيبقى الباقي،
// وشاهد مجموعة المراقبة كان برقم العتبة فتعود بصيغة العتبة التالية.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNotificationBothRoles, listNotifications, markNotificationsRead } from '../src/crm.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
ok((app.includes('body: { all: true }') || app.includes('all: !0')) && (app.includes('r?.remaining') || app.includes('e?.remaining')),
  'زر الكل يطلب الكل عند الخادم وينتظر تأكيد المتبقي صفرًا');
ok(serverJs.includes('body.all === true') && /version: 4(1[1-9]|[2-9]\d)/.test(serverJs),
  'الخادم يحذف كل نسخ صاحب الطلب وحده، health v411');

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'w1','عامل','CONF-1','','confirmation',1,1,NULL,'2026-01-01');`);
const admin = { id: 1, role: 'admin' }, worker = { id: 2, role: 'confirmation' };
// 130 إشعارًا: أكثر من حد قائمة اللوحة (100)
for (let i = 1; i <= 130; i++)
  createNotificationBothRoles(db, { workerIds: [2], type: 'new_order', title: 'طلب جديد',
    body: 'طلبية #' + i, dedupeKey: 'new-order:' + i });
ok(listNotifications(db, admin, 100).length === 100, 'اللوحة تعرض أول 100 فقط');
// تعليم الكل عند الخادم (ids=null كما يفعل all:true)
ok(markNotificationsRead(db, admin, null) === 130, 'تعليم الكل حذف 130 نسخة أدمن من القاعدة');
ok(listNotifications(db, admin, 200).length === 0, 'بعد الرفراش عدد الأدمن صفر ولا يعود شيء');
ok(listNotifications(db, worker, 200).length === 130, 'نسخة العامل باقية كاملة لم تُمسّ');
// مجموعة مراقبة بصيغة العتبة التالية لا تعود بعد قراءتها
createNotificationBothRoles(db, { workerIds: [2], type: 'work_monitor_confirmed',
  title: 'مؤكدة لم تُرفع منذ 30 دقيقة', body: 'يوجد 3', dedupeKey: 'work-monitor:confirmed', memberKeys: ['confirmed:1@t','confirmed:2@t','confirmed:3@t'] });
const wm = listNotifications(db, admin, 10).find((r) => r.type === 'work_monitor_confirmed');
markNotificationsRead(db, admin, [wm.id]);
createNotificationBothRoles(db, { workerIds: [2], type: 'work_monitor_confirmed',
  title: 'مؤكدة لم تُرفع منذ ساعة', body: 'يوجد 3', dedupeKey: 'work-monitor:confirmed', memberKeys: ['confirmed:1@t','confirmed:2@t','confirmed:3@t'] });
ok(listNotifications(db, admin, 10).filter((r) => r.type === 'work_monitor_confirmed').length === 0,
  'نفس مجموعة المؤكدة بصيغة ساعة لا تعود للأدمن بعد قراءتها');
ok(listNotifications(db, worker, 200).some((r) => r.type === 'work_monitor_confirmed'),
  'نسخة العامل من المجموعة باقية حتى يقرأها بنفسه');
// تعليم الكل للعامل يصفّر نسخته وحده
markNotificationsRead(db, worker, null);
ok(listNotifications(db, worker, 200).length === 0, 'تعليم الكل للعامل صفّر عدده بعد الرفراش');
ok(serverJs.includes("path === '/api/cron/tick'") && !serverJs.includes("return fail(res, 401, 'غير مصرح')")
  && serverJs.includes("skipped: 'recent-tick'"),
  'نبضة كرون خارجية بلا دخول مقبولة وبحد 4 دقائق بلا كشف بيانات');
console.log(`notif-read-all-410: ${n}/${n}`);
