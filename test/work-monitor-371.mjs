import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  getWorkMonitorConfig, saveWorkMonitorConfig, effectiveWorkStart,
  workAgeMinutes, evaluateWorkMonitor,
} from '../src/work-monitor.js';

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
const cfg = getWorkMonitorConfig(db);
ok(cfg.start === '09:00' && cfg.end === '19:00' && cfg.timezone === 'Africa/Algiers', 'الافتراضي 9 صباحًا–7 مساءً Africa/Algiers');
ok(saveWorkMonitorConfig(db, { start: '19:00', end: '09:00', timezone: 'Africa/Algiers' }).error, 'نهاية قبل البداية مرفوضة');
ok(saveWorkMonitorConfig(db, { start: '09:00', end: '19:00', timezone: 'No/Such' }).error, 'منطقة زمنية خاطئة مرفوضة');
saveWorkMonitorConfig(db, cfg);

// Algiers = UTC+1: 08:00Z = 09:00 local.
const night = '2026-12-27T01:00:00.000Z'; // 02:00 local
ok(effectiveWorkStart(night, cfg).toISOString() === '2026-12-27T08:00:00.000Z',
  'طلبية الليل تُحتسب افتراضيًا من 9 صباحًا دون تغيير وقتها');
ok(workAgeMinutes(night, new Date('2026-12-27T09:00:00Z'), cfg) === 60,
  'عمر طلبية الليل ساعة عند 10 صباحًا محليًا');
ok(workAgeMinutes('2026-12-27T17:00:00Z', new Date('2026-12-28T08:30:00Z'), cfg) === 90,
  'العمر يتجمد بعد 7 مساءً ويستأنف 9 اليوم الموالي (60+30)');

const ins = db.prepare(`INSERT INTO orders(id,customer_name,phone,product,status,created_at,updated_at,assigned_to_id,confirmed_at,deferred_upload_at,callback_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
const ev = db.prepare(`INSERT INTO order_events(order_id,type,from_value,to_value,actor_id,created_at) VALUES(?,?,?,?,?,?)`);
// now = 15:00 local (14:00Z), inside work.
const now = new Date('2026-12-27T14:00:00.000Z');
// 1 new untouched 2h, worker offline -> telegram + priority + popup
ins.run(1,'أ','0911111111','منتج','', '2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',2,null,null,null);
// 2 confirmed 40m -> bubble; 3 confirmed 70m -> telegram count
ins.run(2,'ب','0922222222','منتج','مؤكدة','2026-12-27T10:00:00Z','2026-12-27T13:20:00Z',2,'2026-12-27T13:20:00Z',null,null);
ins.run(3,'ج','0933333333','منتج','مؤكدة','2026-12-27T10:00:00Z','2026-12-27T12:50:00Z',2,'2026-12-27T12:50:00Z',null,null);
// 4 deferred confirmed due 08:00Z (09 local) -> over60; 5 postponed callback same
ins.run(4,'د','0944444444','منتج','مؤكدة مؤجلة','2026-12-26T10:00:00Z','2026-12-26T10:00:00Z',2,'2026-12-26T10:00:00Z','2026-12-27T08:00:00Z',null);
ins.run(5,'هـ','0955555555','منتج','مؤجلة','2026-12-26T10:00:00Z','2026-12-26T10:00:00Z',2,null,null,'2026-12-27T08:00:00Z');
// 6 other status since 08:00Z = 6h work age -> bubble+popup+telegram
ins.run(6,'و','0966666666','منتج','لم يتم الرد','2026-12-27T07:00:00Z','2026-12-27T08:00:00Z',2,null,null,null);
ev.run(6,'status','','لم يتم الرد',2,'2026-12-27T08:00:00Z');

let st = evaluateWorkMonitor(db, { now, user: { id: 1, role: 'admin' }, presence: new Map() });
ok(st.active, 'المراقبة نشطة داخل وقت العمل');
ok(st.priorityOrderIds[0] === 1 && st.animatedOrderIds.includes(1), 'الجديدة بلا عمل أول سطر وبأنيميشن');
ok(!('popups' in st), 'لا بوب أب وسط الشاشة للجديدة بعد ساعتين (v378)');
ok(st.telegramEvents.some((x) => x.body.includes('لا يعمل الآن') && x.body.includes('#1')), 'تيليغرام: العامل لا يعمل والطلبية أكثر من ساعة');
ok(st.bubbleAlerts['مؤكدة'] && st.counts.confirmedOver30 === 2, 'أنيميشن فقاعة المؤكدة بعد نصف ساعة');
ok(st.telegramEvents.some((x) => x.body.includes('<b>1</b> طلبية مؤكدة لم تُرفع')), 'تيليغرام بعدد المؤكدة غير المرفوعة بعد ساعة');
ok(st.bubbleAlerts['مؤكدة مؤجلة'] && st.bubbleAlerts['مؤجلة'], 'أنيميشن مؤكدة مؤجلة والمؤجلة بعد نصف ساعة من موعدهما');
ok(!st.telegramEvents.some((x) => x.feature === 'deferred_confirmed')
  && st.telegramEvents.some((x) => x.title.includes('مؤجلة لإعادة الاتصال')),
  'تيليغرام مؤجلة الاتصال بعد ساعة، والمؤكدة المؤجلة مسارها الوحيد deferred_due (v420)');
ok(st.bubbleAlerts['لم يتم الرد'] && !('popups' in st)
  && st.telegramEvents.some((x) => x.body.includes('<b>6</b> ساعات')), 'لم يتم الرد: 3 ساعات أنيميشن و4 إشعار عادي و6 تيليغرام بلا بوب أب');
const notifs = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type LIKE 'work_monitor%'").get().n;
ok(notifs >= 5, 'إشعارات المنصة تُنشأ كذلك');

// Worker busy on a newer order + online: no telegram for order 1.
ins.run(7,'ز','0977777777','منتج','مؤكدة','2026-12-27T13:50:00Z','2026-12-27T13:55:00Z',2,'2026-12-27T13:55:00Z',null,null);
ev.run(7,'status','','مؤكدة',2,'2026-12-27T13:55:00Z');
st = evaluateWorkMonitor(db, { now, user: { id: 2, role: 'confirmation' },
  presence: new Map([['1:2', now.getTime()]]) });
ok(!st.telegramEvents.some((x) => x.body.includes('#1')), 'العامل يعمل على أحدث منها: لا رسالة تيليغرام');
ok(st.priorityOrderIds[0] === 1, 'الأولوية أول سطر تبقى مع الأنيميشن');

// After 19:00 local everything stops.
st = evaluateWorkMonitor(db, { now: new Date('2026-12-27T18:30:00Z'),
  user: { id: 1, role: 'admin' }, presence: new Map() });
ok(!st.active && !st.telegramEvents.length && !('popups' in st)
  && !Object.keys(st.bubbleAlerts).length && !st.priorityOrderIds.length,
  'بعد 7 مساءً يتوقف التيليغرام والأنيميشن والأولوية');

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(app.includes('id="work-monitor-card"') && app.includes('work-monitor-edit-btn') && app.includes('id="work-monitor-form"') && app.includes('work-monitor-timezone'), 'بطاقة وقت العمل نظيفة وخصائص المنطقة الزمنية في بوب أب التعديل');
ok(app.includes('askCallbackAt') && server.includes('اختر تاريخ إعادة الاتصال المتفق عليه مع الزبون'), 'بوب أب تاريخ إعادة الاتصال للمؤجلة مفردًا وجماعيًا وخادمًا');
ok(app.includes('isCancelledExpired') && app.includes('24 * 3600000'), 'الملغاة تختفي من الواجهة والفقاعة بعد 24 ساعة');
ok(server.includes('workMonitor: bootWorkMonitor') && server.includes('workMonitor: presenceWorkMonitor') && server.includes('version: 411'), 'الحالة تصل bootstrap ونبضة الحضور');
console.log(`\n${n} فحصًا ناجحًا`);
