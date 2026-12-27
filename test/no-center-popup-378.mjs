import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { evaluateWorkMonitor } from '../src/work-monitor.js';

// ميلود 2026-12-27: إخفاء البوب أب وسط الشاشة لمراقبة العمل والطلبات
// غير المنجزة؛ يكفي تيليغرام والإشعارات العادية.
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); console.log('✓', msg); n++; };
const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,full_name TEXT,person_code TEXT,worker_code TEXT,role TEXT,active INTEGER DEFAULT 1,workspace_id INTEGER,last_seen_at TEXT,created_at TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY,customer_name TEXT,phone TEXT,product TEXT,status TEXT DEFAULT '',
  created_at TEXT,updated_at TEXT,assigned_to_id INTEGER,worked_by_id INTEGER,confirmed_by_id INTEGER,
  worked_at TEXT,confirmed_at TEXT,cancelled_at TEXT,deferred_upload_at TEXT,callback_at TEXT,
  hidden_from_table INTEGER DEFAULT 0);
CREATE TABLE order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER,type TEXT,from_value TEXT,to_value TEXT,actor_id INTEGER,created_at TEXT);
CREATE TABLE shipments(id INTEGER PRIMARY KEY,order_id INTEGER,code TEXT DEFAULT '');
CREATE TABLE company_shipments(code TEXT PRIMARY KEY,ref_number TEXT,status_code TEXT DEFAULT '',status_name TEXT DEFAULT '',attempts INTEGER,company_created_at TEXT,company_updated_at TEXT,updated_at TEXT,recipient_mobile TEXT DEFAULT '');
INSERT INTO users VALUES(1,'owner','صاحب الشغل','ADM-1','','admin',1,1,NULL,'2026-01-01');
INSERT INTO users VALUES(2,'sara','Sara','CONF-004','CONF-004','confirmation',1,1,NULL,'2026-01-01');
`);
const ins = db.prepare(`INSERT INTO orders(id,customer_name,phone,product,status,created_at,updated_at,assigned_to_id,confirmed_at,deferred_upload_at,callback_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
// now = 15:00 Algiers. Order 1: new untouched 2h (old center popup).
// Order 6: لم يتم الرد since 09:00 local = 6h (old center popup at 4h).
ins.run(1, 'أ', '0911111111', 'منتج', '', '2026-12-27T12:00:00Z', '2026-12-27T12:00:00Z', 2, null, null, null);
ins.run(6, 'و', '0966666666', 'منتج', 'لم يتم الرد', '2026-12-27T07:00:00Z', '2026-12-27T08:00:00Z', 2, null, null, null);
db.prepare(`INSERT INTO order_events(order_id,type,from_value,to_value,actor_id,created_at) VALUES(6,'status','','لم يتم الرد',2,'2026-12-27T08:00:00Z')`).run();

const st = evaluateWorkMonitor(db, {
  now: new Date('2026-12-27T14:00:00.000Z'),
  user: { id: 1, role: 'admin' }, presence: new Map(),
});
ok(st.active && !('popups' in st), 'الحالة بلا أي بوب أب وسط الشاشة');
ok(st.priorityOrderIds[0] === 1 && st.animatedOrderIds.includes(1)
  && st.bubbleAlerts['لم يتم الرد'], 'الأولوية والأنيميشن باقية كما هي');
ok(st.telegramEvents.some((x) => x.body.includes('#1'))
  && st.telegramEvents.some((x) => x.body.includes('<b>6</b> ساعات')),
  'إشعارات تيليغرام باقية للجديدة وللحالات الأخرى');
const titles = db.prepare("SELECT title FROM notifications WHERE type LIKE 'work_monitor%'").all().map((r) => r.title);
ok(titles.includes('يرجى العمل على هذه الطلبية'),
  'عتبة الساعتين صارت إشعارًا عاديًا بدل البوب أب الوسطي');
ok(titles.some((t) => t.includes('تحتاج عملًا الآن')),
  'عتبة 4 ساعات للحالات الأخرى صارت إشعارًا عاديًا بدل البوب أب الوسطي');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const wm = readFileSync(new URL('../src/work-monitor.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(!app.includes('showWorkMonitorPopups') && !app.includes('workMonitorPopup')
  && !app.includes('العمل عليها الآن'), 'الواجهة بلا دالة بوب أب مراقبة العمل ولا زرها');
ok(!wm.includes('popups') && !server.includes('popups:'),
  'الخادم لا يولّد ولا يرسل أي بوب أب مراقبة عمل');
ok(server.includes('version: 386'), 'الإصدار 378');
console.log(`\n${n} فحصًا ناجحًا`);
