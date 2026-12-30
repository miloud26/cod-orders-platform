// v323: تنبيهات النظام (فشل نسخ Turso) لا تُعرض أبدًا في الاعلانات
// ولا الإشعارات؛ خانة الاعلانات لإعلانات واستعلامات الشركة فقط عند
// معلومة جيدة أو مستجدات.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCrmTables, createNotification, listNotifications, markNotificationsRead } from '../src/crm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };

const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
check('health v365', /version: 4[7-9][0-9]/.test(serverJs));
check('فشل النسخ بلا إشعار ولا Push', !serverJs.includes("tag: 'db-backup-failed'")
  && !serverJs.includes("type: 'db_backup_failed',\n        title:"));
check('الاعلانات بلا قائمة تنبيهات المنصة', !appJs.includes('تنبيهات المنصة')
  && !appJs.includes('notificationListHtml'));
check('الاعلانات للشركة عند معلومة جيدة أو مستجدات',
  appJs.includes('هنا تظهر فقط إعلانات واستعلامات الشركة عند معلومة جيدة أو مستجدات'));
check('الشارة والبانر يتجاهلان تنبيهات النظام',
  appJs.includes("n.type !== 'db_backup_failed'"));

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, created_at TEXT,
  person_code TEXT, worker_code TEXT);
  INSERT INTO users VALUES(1,'admin323','2026-12-27',NULL,NULL)`);
ensureCrmTables(db);
const admin = { id: 1, role: 'admin' };
const made = createNotification(db, { role: 'admin', type: 'db_backup_failed',
  title: 'فشل نسخ قاعدة البيانات الاحتياطي', body: 'تعذر النسخ إلى Turso' });
check('تنبيه النظام لا يُنشأ أصلًا', made.created === false
  && db.prepare('SELECT COUNT(*) n FROM notifications').get().n === 0);
// تنبيه نظام قديم من قبل التحديث + خبر حقيقي: القديم يبقى محجوبًا
db.prepare(`INSERT INTO notifications(user_id,role,type,title,body,created_at)
  VALUES(NULL,'admin','db_backup_failed','فشل نسخ قاعدة البيانات الاحتياطي','Turso','2026-12-27T08:01:00Z')`).run();
createNotification(db, { role: 'admin', type: 'new_order', title: 'طلب جديد من الشيت', body: 'دخلت 1 طلبية' });
const rows = listNotifications(db, admin, 50);
check('القائمة تحجب القديم وتُبقي خبر الشيت', rows.length === 1 && rows[0].type === 'new_order',
  JSON.stringify(rows.map((r) => r.type)));
markNotificationsRead(db, admin);
const after = db.prepare('SELECT type, read_at FROM notifications ORDER BY id').all();
check('قراءة الكل تحذف المقروء من القاعدة (v389) ولا تمس تنبيه النظام المحجوب',
  after.length === 1 && after[0].type === 'db_backup_failed' && after[0].read_at === null,
  JSON.stringify(after));

console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص v323 ناجحة');
process.exit(failures ? 1 : 0);
