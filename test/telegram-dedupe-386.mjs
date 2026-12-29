import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { normalizeTelegramFeatures } from '../src/telegram.js';
import { evaluateWorkMonitor, planWorkMonitorTelegram,
  recordWorkMonitorTelegramSent } from '../src/work-monitor.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// حالة ميلود الحقيقية 2026-12-27: 8 رسائل في 34 دقيقة، وقائمة
// 55 شحنة عالقة مكررة بعد 3 دقائق. السبب كان مفتاح التنبيه =
// عضوية المجموعة كلها؛ أي تغيّر صغير أعاد القائمة كاملة.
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
CREATE TABLE company_shipments(code TEXT PRIMARY KEY,ref_number TEXT,status_code TEXT DEFAULT '',status_name TEXT DEFAULT '',
  attempts INTEGER,company_created_at TEXT,company_updated_at TEXT,updated_at TEXT,recipient_mobile TEXT DEFAULT '');
CREATE TABLE products(id INTEGER PRIMARY KEY,sheet_name TEXT);
CREATE TABLE product_variants(id INTEGER PRIMARY KEY,product_id INTEGER,variant_name TEXT,sku TEXT,stock_initial INTEGER);
INSERT INTO users VALUES(1,'owner','صاحب الشغل','ADM-1','','admin',1,1,NULL,'2026-01-01');
`);
const insShip = db.prepare(`INSERT INTO company_shipments VALUES(?,'','OTD','خارجة للتوصيل',3,
  '2026-12-24T10:00:00Z','2026-12-27T13:00:00Z','2026-12-27T13:00:00Z','0912345678')`);
for (let i = 1; i <= 55; i++) insShip.run(`N70000${String(i).padStart(2, '0')}`);

const conditions = normalizeTelegramFeatures({
  shipment_stuck: { enabled: true, hours: 48, attempts: 3, modeAny: 1 } });
const stuckEvent = (now) => evaluateWorkMonitor(db,
  { now, user: { id: 1, role: 'admin' }, presence: new Map(), conditions })
  .telegramEvents.find((x) => x.features?.includes('shipment_stuck'));

const t0 = new Date('2026-12-27T14:00:00.000Z');
let ev = stuckEvent(t0);
ok(ev && ev.items.length === 55 && ev.groupKey === 'shipment_problems',
  '55 شحنة عالقة في حدث جماعي واحد بمفتاح ثابت');
let plan = planWorkMonitorTelegram(db, ev, t0);
ok(plan.send && plan.first, 'أول مرة: ملخص واحد يُرسل');
ok(plan.text.includes('<b>55</b> شحنة') && plan.text.includes('و<b>50</b> أخرى في المنصة')
  && (plan.text.match(/كود التتبع/g) || []).length === 5,
  'الملخص بسقف 5 بطاقات مفصلة لا قائمة 55 شحنة');
recordWorkMonitorTelegramSent(db, ev, plan.text, t0);

// بعد 3 دقائق: محاولات شحنة زادت وواحدة سُلّمت — لا رسالة ثانية.
db.exec(`UPDATE company_shipments SET attempts=4 WHERE code='N7000001';
  UPDATE company_shipments SET status_code='DTR' WHERE code='N7000002';`);
const t3 = new Date(t0.getTime() + 3 * 60000);
ev = stuckEvent(t3);
plan = planWorkMonitorTelegram(db, ev, t3);
ok(!plan.send && plan.reason === 'no-change',
  'بعد 3 دقائق وتغيّر صغير: لا تكرار للقائمة');

// شحنة جديدة دخلت العالقة داخل التهدئة: تتجمع ولا تُرسل فورًا.
insShip.run('N7000099');
ev = stuckEvent(t3);
plan = planWorkMonitorTelegram(db, ev, t3);
ok(!plan.send && plan.reason === 'cooldown' && plan.added === 1,
  'دخول جديد داخل ساعتين: تهدئة وتجميع لا رسالة فورية');

// بعد التهدئة: رسالة بالتغيير فقط، لا بالـ55 كلها.
const t2h = new Date(t0.getTime() + 2 * 3600000 + 60000);
ev = stuckEvent(t2h);
plan = planWorkMonitorTelegram(db, ev, t2h);
ok(plan.send && plan.added === 1 && plan.text.includes('N7000099')
  && plan.text.includes('جديد منذ آخر تنبيه: <b>1</b>')
  && plan.text.includes('المجموع الآن: <b>55</b>') && plan.text.includes('خرج: <b>1</b>'),
  'بعد ساعتين: الجديد فقط مع المجموع ومن خرج');
ok(!plan.text.includes('N7000003') && !plan.text.includes('N7000055'),
  'القائمة القديمة لا تُعاد في رسالة التغيير');
recordWorkMonitorTelegramSent(db, ev, plan.text, t2h);
plan = planWorkMonitorTelegram(db, stuckEvent(t2h), t2h);
ok(!plan.send && plan.reason === 'no-change', 'إعادة التقييم فورًا: لا رسالة');

// خط أساس صامت عند الترقية: إرسال سابق بالمفتاح القديم (قائمة
// كاملة) لا يعيد إرسال نفس المجموعة بعد الإصلاح.
db.exec(`DELETE FROM settings WHERE key LIKE 'telegramGroupSnapshot:%';
  INSERT INTO automation_runs(rule_key,entity,entity_id,action,details,dedupe_key,created_at)
  VALUES('work_monitor','telegram','','عالقة','','work-monitor:telegram:stuck:48h:3a:any:N7000001:OTD:3','2026-12-27T13:30:00Z')`);
plan = planWorkMonitorTelegram(db, stuckEvent(t2h), t2h);
ok(!plan.send && plan.reason === 'baseline',
  'بعد الإصلاح: المجموعة المرسلة سابقًا خط أساس صامت لا تُكرر');

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(server.includes('planWorkMonitorTelegram(db, event)')
  && server.includes('recordWorkMonitorTelegramSent(eventDb, event, plan.text)')
  && server.includes('sendTelegramNotification(plan.text'),
  'الخادم يرسل خطة التغييرات ويسجل اللقطة بعد النجاح فقط');
console.log(`\n${n} فحصًا ناجحًا`);
