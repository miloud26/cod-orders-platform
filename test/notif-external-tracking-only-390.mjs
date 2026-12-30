// v390: تغيير حالة الطلب لا يُرسل إشعارًا أبدًا (مفرد/جماعي/شيت/
// تيليغرام) وكل الحالات لها نفس الصوت المحلي؛ الإشعارات التي تصل
// هي التي تأتي من الخارج أو خصائص التتبع ومراقبة العمل فقط.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ensureCrmTables, createNotification, createNotificationBothRoles, listNotifications } from '../src/crm.js';
import { TELEGRAM_FEATURES } from '../src/telegram.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (n, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${n}${c ? '' : ' — ' + x}`); if (!c) failures++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
check('health v390', /version: 4[7-9][0-9]/.test(serverJs));
check('لا إشعار order_status في الخادم', !serverJs.includes("type: 'order_status'"));
check('لا خاصية تيليغرام لتغيّر حالة طلبية', !TELEGRAM_FEATURES.includes('status_changes')
  && !appJs.includes("'status_changes'") && !serverJs.includes('status_changes'));
check('نفس الصوت لكل تغيير حالة', appJs.includes('function playStatusChangeSound()')
  && (appJs.match(/playStatusChangeSound\(\)/g) || []).length >= 3);
check('إشعارات الخارج باقية: طلب جديد/شركة/دفعة/ساعي',
  serverJs.includes("type: 'new_order'") && serverJs.includes('carrierStatusEvent')
  && serverJs.includes("type: 'payout'") && serverJs.includes('notifyCourierNote'));
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, created_at TEXT, role TEXT, active INTEGER DEFAULT 1);
  CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');`);
db.prepare("INSERT INTO users VALUES(1,'admin390','2026-12-27','admin',1),(2,'worker390','2026-12-27','confirmation',1)").run();
ensureCrmTables(db);
// إشعار حالة قديم في القاعدة يُحذف عند أول إقلاع بعد التحديث
db.prepare(`INSERT INTO notifications(user_id,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
  VALUES(NULL,'admin','order_status','تغيّرت حالة طلب','طلبية #1','/orders','order','1','old-status:1','2026-12-27T10:00:00.000Z')`).run();
db.prepare("DELETE FROM settings WHERE key='notifOrderStatusPurge390'").run();
ensureCrmTables(db);
check('إشعار الحالة القديم حُذف من القاعدة',
  db.prepare("SELECT COUNT(*) c FROM notifications WHERE type='order_status'").get().c === 0);
check('إنشاء إشعار حالة مرفوض من أي مسار',
  createNotification(db, { role: 'admin', type: 'order_status', title: 'تغيّرت حالة طلب' }).created === false
  && createNotificationBothRoles(db, { type: 'order_status', title: 'تغيّرت حالة طلب' }).created === false);
check('إشعار خارجي يُنشأ ويصل الأدمن والعامل',
  createNotificationBothRoles(db, { type: 'new_order', title: 'طلب جديد من الشيت', dedupeKey: 'new-order:390' }).created === true
  && listNotifications(db, { id: 1, role: 'admin' }).some((n) => n.type === 'new_order')
  && listNotifications(db, { id: 2, role: 'confirmation' }).some((n) => n.type === 'new_order'));
console.log(failures ? `\n❌ ${failures} فشل` : '\n✅ كل فحوص v390 ناجحة');
process.exit(failures ? 1 : 0);
