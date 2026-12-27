// أمر ميلود 2026-12-27: شارة «اعلانات» أظهرت 50 والاعلانات لم تُدرج
// بعد، فتُحذف الإشعارات غير المقروءة من قاعدة البيانات نفسها مرة
// واحدة، والشارة بعدها لاعلانات الشركة فقط.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCrmTables, createNotification, listNotifications } from '../src/crm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };

const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
check('الشارة تعدّ اعلانات الشركة فقط',
  appJs.includes("!n.read_at && n.type === 'company_announcement'"));
check('الشارة لا تعدّ أخبار الشيت/الشركة/الحالة',
  !appJs.includes("!n.read_at && n.type !== 'db_backup_failed'"));

// قاعدة موجودة قبل التحديث: 50 غير مقروءة كما في لقطة ميلود،
// زائد مقروءة واحدة واعلان شركة حقيقي غير مقروء.
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, created_at TEXT,
  person_code TEXT, worker_code TEXT);
  INSERT INTO users VALUES(1,'miloud26','2026-12-16',NULL,NULL);
  CREATE TABLE notifications(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, role TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '/overview',
    entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '', dedupe_key TEXT NOT NULL DEFAULT '',
    read_at TEXT, created_at TEXT NOT NULL)`);
const ins = db.prepare(`INSERT INTO notifications(user_id,role,type,title,read_at,created_at)
  VALUES(NULL,'admin',?,?,?,'2026-12-27T08:00:00Z')`);
for (let i = 0; i < 50; i++)
  ins.run(i % 3 ? 'new_order' : 'db_backup_failed', 'خبر ' + i, null);
ins.run('new_order', 'مقروءة تبقى سجلًا', '2026-12-27T08:05:00Z');
ins.run('company_announcement', 'اعلان شركة حقيقي', null);

ensureCrmTables(db);
const left = db.prepare('SELECT type, read_at FROM notifications ORDER BY id').all();
check('الـ50 غير المقروءة حُذفت من القاعدة', left.length === 2, JSON.stringify(left));
check('المقروءة واعلان الشركة بقيا',
  left.some((r) => r.type === 'new_order' && r.read_at)
  && left.some((r) => r.type === 'company_announcement' && !r.read_at),
  JSON.stringify(left));
const flag = db.prepare('SELECT value FROM settings WHERE key=?')
  .get('annoncesBadgePurge20261227');
check('الحذف مسجل مرة واحدة بعدده', !!flag && JSON.parse(flag.value).purged === 50,
  JSON.stringify(flag));

// خبر جديد بعد الحذف يعيش للبانر والصوت، وإعادة الإقلاع لا تحذفه.
createNotification(db, { role: 'admin', type: 'new_order', title: 'طلب جديد من الشيت' });
ensureCrmTables(db);
const rows = listNotifications(db, { id: 1, role: 'admin' }, 50);
check('خبر الشيت الجديد باقٍ للبانر ولا يُحذف ثانية',
  rows.some((r) => r.type === 'new_order' && !r.read_at),
  JSON.stringify(rows.map((r) => r.type)));
check('شارة الاعلانات تعدّ الاعلان الحقيقي وحده',
  rows.filter((r) => !r.read_at && r.type === 'company_announcement').length === 1);

console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص حذف شارة الاعلانات ناجحة');
process.exit(failures ? 1 : 0);
