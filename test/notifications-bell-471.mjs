// v471 ميلود: كم الإشعارات التي تصل، حذفها من قاعدة البيانات،
// وضمان أنها لا تظهر في الجرس عند كل رفراش — وهمي معزول فقط.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createNotificationBothRoles, listNotifications, countNotifications, markNotificationsRead } from '../src/crm.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// وحدة: حدث بلا مفتاح صريح لا يتكرر ولا يعود بعد حذفه
{
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
  CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
  INSERT INTO users VALUES(1,'owner','مدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
  INSERT INTO users VALUES(2,'w1','عامل','CONF-1','','confirmation',1,1,NULL,'2026-01-01');`);
  const admin = { id: 1, role: 'admin' }, worker = { id: 2, role: 'confirmation' };
  for (let i = 0; i < 3; i++)
    createNotificationBothRoles(db, { workerIds: [2], type: 'new_order', title: 'طلب جديد',
      body: 'طلبية #9', entity: 'order', entityId: 9 });
  ok(countNotifications(db, admin) === 1 && countNotifications(db, worker) === 1,
    'نفس الحدث بلا مفتاح صريح ×3: إشعار واحد لكل دور لا ثلاثة');
  const row = listNotifications(db, admin, 10)[0];
  ok(markNotificationsRead(db, admin, [row.id]) === 1
    && db.prepare('SELECT COUNT(*) n FROM notifications WHERE id=?').get(row.id).n === 0,
    'القراءة حذفت الصف من قاعدة البيانات حرفيًا');
  createNotificationBothRoles(db, { workerIds: [2], type: 'new_order', title: 'طلب جديد',
    body: 'طلبية #9', entity: 'order', entityId: 9 });
  ok(countNotifications(db, admin) === 0 && countNotifications(db, worker) === 1,
    'نفس الحدث لا يعود للمدير بعد حذفه ونسخة العامل باقية');
  createNotificationBothRoles(db, { workerIds: [2], type: 'new_order', title: 'طلب جديد',
    body: 'طلبية #10', entity: 'order', entityId: 10 });
  ok(countNotifications(db, admin) === 1, 'حدث جديد مختلف لا يُحجب بالشاهد');
}

// واجهة: عدّاد الجرس يتبع رد الخادم في النبضة والقراءة وقراءة الكل
{
  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
  ok(app.includes('fa(e.notifications, e.callbacksDue, e.notificationsTotal)')
    && app.includes('K.notificationsTotal = Number(korvexNotifTotal)'),
    'النبضة تحدّث عدّاد الجرس بمجموع الخادم لا مجموع قديم');
  ok(app.includes('K.notificationsTotal = Number(t.remaining)')
    && app.includes('K.notificationsTotal = Number(e.remaining) || 0'),
    'قراءة واحد وقراءة الكل يصفّران/ينقصان العدّاد من رد الخادم');
  ok(server.includes('notifSigBeforePresence') && server.includes('bootCounts.nt')
    && !server.includes('Math.random().toString(36).slice(2, 8)}`'),
    'حفظ نبضة ببصمة الجدول وكاش يحمل عدد الإشعارات ولا مفتاح عشوائي');
  ok(Number(server.match(/version: (\d+)/)[1]) >= 471, 'النسخة 471 فأحدث');
}

// HTTP كامل معزول: وصول، قراءة أوسط، رفراش متكرر، خروج ودخول، إعادة تشغيل
const tmp = mkdtempSync(join(tmpdir(), 'korvex-471-'));
const freePort = await new Promise((res) => { const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const BASE = `http://127.0.0.1:${freePort}`;
const BLANK = Object.fromEntries(['TURSO_DATABASE_URL','TURSO_AUTH_TOKEN','TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID','ACCURATESS_PASSWORD','APPS_SCRIPT_TOKEN','APPS_SCRIPT_URL',
  'GOOGLE_SERVICE_ACCOUNT_JSON','META_ACCESS_TOKEN','SPREADSHEET_ID','ADMIN_USERNAME',
  'ADMIN_PASSWORD','VERCEL','VERCEL_ENV'].map((k) => [k, '']));
let proc;
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(freePort),
  DB_PATH: join(tmp, 's.db'), APP_SECRET: 'test-secret-471-0123456789abcdef', ...BLANK,
}, stdio: ['ignore', 'pipe', 'pipe'] }); };
const stop = async () => { if (!proc) return; const p = proc; proc = null;
  p.kill(); await Promise.race([new Promise((r) => p.once('exit', r)),
    new Promise((r) => setTimeout(r, 3000))]); };
const waitUp = async () => { for (let i = 0; i < 160; i++) {
  try { const r = await fetch(BASE + '/api/health'); if (r.ok) return await r.json(); } catch {}
  await new Promise((r) => setTimeout(r, 250)); } throw new Error('no boot'); };
const jars = { admin: '', worker: '' };
const call = async (who, path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: { 'Content-Type': 'application/json',
    ...(who && jars[who] ? { Cookie: jars[who] } : {}) } });
  if (who) for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jars[who] = jars[who].split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch { data = txt; }
  return { status: r.status, data };
};
const dbRows = () => { const db = new DatabaseSync(join(tmp, 's.db'), { readOnly: true });
  const rows = db.prepare('SELECT id,user_id,role,type,dedupe_key FROM notifications ORDER BY id').all();
  const keys = db.prepare('SELECT dedupe_key FROM notification_read_keys').all().map((r) => r.dedupe_key);
  db.close(); return { rows, keys }; };
try {
  start(); const health = await waitUp();
  ok(health.version >= 471, 'health حي محليًا v471 فأحدث');
  await call('admin', '/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner471', password: 'Owner-pass-471', fullName: 'مالك وهمي' }) });
  await call('admin', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner471', password: 'Owner-pass-471' }) });
  let r = await call('admin', '/api/users', { method: 'POST', body: JSON.stringify({
    fullName: 'عامل وهمي', username: 'worker471', password: 'Worker-pass-471', role: 'confirmation' }) });
  ok(r.status < 300, 'أُنشئ عامل التأكيد الوهمي');
  await call('worker', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker471', password: 'Worker-pass-471' }) });
  // v472: طلبات المتجر لا تصل المنصة ولا إشعاراتها؛ إشعارات المنصة
  // نفسها تُزرع هنا مباشرة لفحص الجرس والقراءة والحذف.
  { const db = new DatabaseSync(join(tmp, 's.db'));
    const worker = db.prepare("SELECT id,username,created_at FROM users WHERE username='worker471'").get();
    const ins = db.prepare(`INSERT INTO notifications(user_id,user_identity,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
    const now = new Date().toISOString();
    for (let i = 0; i < 3; i++) {
      ins.run(null, null, 'admin', 'new_order', 'طلب جديد من الشيت', 'طلبية #' + i,
        '/orders', 'order', String(i), `new-order:471-${i}:admin`, now);
      ins.run(worker.id, `${worker.username}|${worker.created_at}`, '', 'new_order',
        'طلب جديد من الشيت', 'طلبية #' + i, '/orders', 'order', String(i),
        `new-order:471-${i}:u${worker.id}`, now);
    }
    db.close(); }
  ok(true, 'ثلاثة إشعارات منصة وهمية لكل دور');
  const aList = (await call('admin', '/api/crm/notifications')).data.notifications;
  const wList = (await call('worker', '/api/crm/notifications')).data.notifications;
  ok(aList.length === 3 && wList.length === 3,
    `وصلت 3 إشعارات للمدير و3 للعامل (مدير ${aList.length}/عامل ${wList.length})`);
  ok(dbRows().rows.length === 6, 'قاعدة البيانات فيها 6 صفوف: نسخة لكل دور لكل حدث');
  const boot = (await call('admin', '/api/bootstrap')).data;
  ok(boot.notificationsTotal === 3 && boot.notifications.length === 3,
    'عدّاد الجرس في bootstrap يساوي 3');
  // قراءة الأوسط (ليس الأحدث) ثم رفراش متكرر بكل المسارات
  const middle = aList[1];
  r = await call('admin', '/api/crm/notifications/read', { method: 'POST',
    body: JSON.stringify({ ids: [middle.id] }) });
  ok(r.data.read === 1 && r.data.remaining === 2, 'قراءة الأوسط: حُذف واحد والمتبقي 2');
  ok(!dbRows().rows.some((x) => x.id === middle.id)
    && dbRows().keys.includes(middle.dedupe_key),
    'الصف الأوسط محذوف من القاعدة وشاهده محفوظ');
  for (let i = 0; i < 5; i++) {
    const b = (await call('admin', '/api/bootstrap')).data;
    const p = (await call('admin', '/api/presence', { method: 'POST', body: '{}' })).data;
    const l = (await call('admin', '/api/crm/notifications')).data;
    assert.ok(!b.notifications.some((x) => x.id === middle.id) && b.notificationsTotal === 2);
    assert.ok(!p.notifications.some((x) => x.id === middle.id) && p.notificationsTotal === 2);
    assert.ok(l.notifications.length === 2);
  }
  ok(true, 'رفراش ×5 (bootstrap+نبضة+قائمة): المقروء لا يعود والعدّاد ثابت 2');
  ok((await call('worker', '/api/crm/notifications')).data.notifications.length === 3,
    'نسخة العامل لم تُمسّ بقراءة المدير');
  // قراءة الكل فوق حد اللوحة: بذر 130 إضافية في القاعدة مباشرة
  {
    const db = new DatabaseSync(join(tmp, 's.db'));
    const ins = db.prepare(`INSERT INTO notifications(user_id,user_identity,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
      VALUES(NULL,NULL,'admin','new_order','طلب جديد',?,'/orders','order',?,?,'2026-12-30T00:00:00.000Z')`);
    for (let i = 0; i < 130; i++) ins.run('طلبية بذر ' + i, String(1000 + i), 'seed471:' + i + ':admin');
    db.close();
  }
  r = await call('admin', '/api/crm/notifications');
  ok(r.data.notifications.length === 100, 'اللوحة تعرض أول 100 من 132');
  r = await call('admin', '/api/crm/notifications/read', { method: 'POST',
    body: JSON.stringify({ all: true }) });
  ok(r.data.read === 132 && r.data.remaining === 0,
    `قراءة الكل حذفت 132 من القاعدة والمتبقي صفر (حُذف ${r.data.read})`);
  ok(dbRows().rows.filter((x) => x.role === 'admin').length === 0
    && dbRows().rows.length === 3,
    'صفوف المدير صفر في القاعدة وصفوف العامل الثلاثة باقية');
  for (let i = 0; i < 3; i++) {
    const b = (await call('admin', '/api/bootstrap')).data;
    assert.ok(b.notifications.length === 0 && b.notificationsTotal === 0);
  }
  ok(true, 'رفراش ×3 بعد قراءة الكل: الجرس صفر ولا عودة');
  // خروج ودخول للدورين
  await call('admin', '/api/logout', { method: 'POST', body: '{}' }); jars.admin = '';
  await call('admin', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner471', password: 'Owner-pass-471' }) });
  ok((await call('admin', '/api/crm/notifications')).data.notifications.length === 0,
    'بعد خروج ودخول المدير: صفر إشعارات');
  r = await call('worker', '/api/crm/notifications/read', { method: 'POST',
    body: JSON.stringify({ all: true }) });
  ok(r.data.remaining === 0 && dbRows().rows.length === 0,
    'العامل قرأ الكل: جدول الإشعارات صفر حرفيًا');
  await call('worker', '/api/logout', { method: 'POST', body: '{}' }); jars.worker = '';
  await call('worker', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker471', password: 'Worker-pass-471' }) });
  ok((await call('worker', '/api/crm/notifications')).data.notifications.length === 0,
    'بعد خروج ودخول العامل: صفر إشعارات');
  // إعادة تشغيل الخادم بنفس القاعدة
  await stop(); start(); await waitUp();
  jars.admin = ''; jars.worker = '';
  await call('admin', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'owner471', password: 'Owner-pass-471' }) });
  await call('worker', '/api/login', { method: 'POST', body: JSON.stringify({
    username: 'worker471', password: 'Worker-pass-471' }) });
  const b2 = (await call('admin', '/api/bootstrap')).data;
  ok(b2.notifications.length === 0 && b2.notificationsTotal === 0
    && (await call('worker', '/api/crm/notifications')).data.notifications.length === 0,
    'بعد إعادة التشغيل: الجرس صفر عند الدورين');
  { const db = new DatabaseSync(join(tmp, 's.db'));
    const worker = db.prepare("SELECT id,username,created_at FROM users WHERE username='worker471'").get();
    const ins = db.prepare(`INSERT INTO notifications(user_id,user_identity,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
    const now = new Date().toISOString();
    ins.run(null, null, 'admin', 'new_order', 'طلب جديد من الشيت', 'طلبية #99',
      '/orders', 'order', '99', 'new-order:471-99:admin', now);
    ins.run(worker.id, `${worker.username}|${worker.created_at}`, '', 'new_order',
      'طلب جديد من الشيت', 'طلبية #99', '/orders', 'order', '99',
      `new-order:471-99:u${worker.id}`, now);
    db.close(); }
  ok((await call('admin', '/api/crm/notifications')).data.notifications.length === 1
    && (await call('worker', '/api/crm/notifications')).data.notifications.length === 1,
    'إشعار جديد بعد كل الحذف: واحد بالضبط لكل دور');
} finally { await stop(); rmSync(tmp, { recursive: true, force: true }); }
console.log(`notifications-bell-471: ${n}/${n}`);
