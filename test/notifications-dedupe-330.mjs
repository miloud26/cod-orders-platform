// إشعارات بلا تكرار (2026-12-27): نفس الطلبية لا تظهر «جديدة»
// عشر مرات، وتغيّر الحالة لا يتكرر كل مزامنة، والألوان بأمر ميلود.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCrmTables, createNotification } from '../src/crm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const ordersJs = readFileSync(join(ROOT, 'src/orders.js'), 'utf8');
const accuratessJs = readFileSync(join(ROOT, 'src/accuratess.js'), 'utf8');

check('إشعار جديد بمفتاح ثابت لكل طلبية', serverJs.includes("dedupeKey: `new-order:${id}`"));
check('تأكيد الشيت بمفتاح ثابت لكل طلبية', serverJs.includes("dedupeKey: `sheet-confirmed:${id}`"));
check('حالة الشركة بمفتاح انتقال لا يتكرر بنفس المزامنة', serverJs.includes('existingCompany.status_code || \'\'')
  && serverJs.includes('whPrevCode !== body.shipmentStatusCode')
  && !serverJs.includes('carrier-wh:'));
check('المكرر لا Push ثانية', serverJs.includes('if (event.dedupeKey && !createdAny) return;'));
check('upsert يرجع معرفات الجديد والمؤكد', ordersJs.includes('insertedIds, statusChangedIds'));
check('اختفاء 8 ثوانٍ والعنوان فقط', appJs.includes('8000 + index * 160') && appJs.includes("animationDuration = '8s'"));
check('الضغط يوصل للطلبية', appJs.includes('openNotification(n)') && appJs.includes('openOrderDetail(orderId)'));
check('غير المقروء في لوحة الجرس لا في الاعلانات', appJs.includes('openNotificationsPanel')
  && !appJs.includes('unreadNotificationsHtml') && !appJs.includes('إشعارات غير مقروءة'));
check('ألوان: جديد أخضر/حالة أزرق/تسليم مشبع/مرتجع أحمر',
  css.includes('.event-banner.new::before') && css.includes('#16A34A')
  && css.includes('.event-banner.status::before') && css.includes('#2563EB')
  && css.includes('.event-banner.delivered::before') && css.includes('#00A152')
  && css.includes('.event-banner.bad::before') && css.includes('#DC2626'));
check('أنواع التسليم والمرتجع والتعذر', accuratessJs.includes("'carrier_delivered'")
  && accuratessJs.includes("'carrier_returned'") && accuratessJs.includes("'carrier_failed'")
  && accuratessJs.includes('تعذر التسليم'));
check('المعروض محفوظ ولا ينقص', appJs.includes('seenNotifIds:${state.user'));

// قاعدة فيها نفس الإشعار غير المقروء عشر مرات كما رأى ميلود
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, created_at TEXT,
  person_code TEXT, worker_code TEXT);
  INSERT INTO users VALUES(1,'miloud26','2026-12-16',NULL,NULL);
  CREATE TABLE notifications(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, role TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '/overview',
    entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '', dedupe_key TEXT NOT NULL DEFAULT '',
    read_at TEXT, created_at TEXT NOT NULL)`);
for (let i = 0; i < 10; i++) {
  db.prepare(`INSERT INTO notifications(role,type,title,body,created_at)
    VALUES('admin','new_order','طلب جديد من الشيت','دخلت 1 طلبية جديدة من الشيت',?)`)
    .run(`2026-12-27T07:0${i}:00.000Z`);
}
db.prepare(`INSERT INTO notifications(role,type,title,body,read_at,created_at)
  VALUES('admin','new_order','طلب جديد من الشيت','دخلت 1 طلبية جديدة من الشيت','2026-12-27T08:00:00.000Z','2026-12-27T07:00:00.000Z')`).run();
// حذف شارة الاعلانات تم سابقًا في الإنتاج، فالتنظيف الجديد وحده يعمل
db.exec(`CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
  INSERT INTO settings VALUES('annoncesBadgePurge20261227','done')`);
ensureCrmTables(db);
const unread = db.prepare("SELECT COUNT(*) c FROM notifications WHERE read_at IS NULL").get().c;
check('العشر المكررة صارت واحدة', unread === 1, `unread=${unread}`);
const read = db.prepare("SELECT COUNT(*) c FROM notifications WHERE read_at IS NOT NULL").get().c;
check('المقروءة بقيت سجلًا', read === 1, `read=${read}`);
// مفتاح ثابت: نفس الحدث مرتين = إشعار واحد
const a = createNotification(db, { role: 'admin', type: 'new_order', title: 'طلب جديد من الشيت', body: 'طلبية #5', dedupeKey: 'new-order:5:admin' });
const b = createNotification(db, { role: 'admin', type: 'new_order', title: 'طلب جديد من الشيت', body: 'طلبية #5', dedupeKey: 'new-order:5:admin' });
check('نفس المفتاح لا ينشئ ثانية', a.created && !b.created);

console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص الإشعارات بلا تكرار ناجحة');
process.exit(failures ? 1 : 0);
