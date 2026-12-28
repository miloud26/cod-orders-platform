import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  getTrackingConfig, saveTrackingConfig, normalizeTrackingConfig, evaluateWorkMonitor,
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
INSERT INTO orders(id,customer_name,phone,product,status,created_at,updated_at,assigned_to_id,confirmed_at)
  VALUES(1,'أ','0911111111','منتج','مؤكدة','2026-12-27T10:00:00Z','2026-12-27T13:20:00Z',2,'2026-12-27T13:20:00Z');
INSERT INTO orders(id,customer_name,phone,product,status,created_at,updated_at,assigned_to_id)
  VALUES(2,'ب','0922222222','منتج','','2026-12-27T12:00:00Z','2026-12-27T12:00:00Z',2);
`);
const now = new Date('2026-12-27T14:00:00.000Z'); // 15:00 Algiers, inside work

const def = getTrackingConfig(db);
ok(def.enabled && def.bubbleAnimation && def.rowAnimation && def.priorityFirst
  && def.platformNotifications && def.notificationSound, 'الافتراضي: كل خصائص التتبع مفعّلة');
ok(def.thresholds.newIdleMinutes === 60 && def.thresholds.confirmedMinutes === 30
  && def.thresholds.otherHours === 3 && def.thresholds.stuckHours === 48
  && def.thresholds.stuckAttempts === 3 && def.thresholds.noUpdateHours === 24,
  'العتبات الافتراضية كما اتفقنا');
ok(normalizeTrackingConfig({ bubbleAnimation: 'yes' }).error, 'مفتاح غير منطقي مرفوض');
ok(normalizeTrackingConfig({ thresholds: { stuckHours: 99999 } }).error, 'عتبة خارج الحد مرفوضة');

let st = evaluateWorkMonitor(db, { now });
ok(st.bubbleAlerts['مؤكدة'] === true, 'أنيميشن فقاعة المؤكدة يعمل افتراضيًا بعد 30 دقيقة');
ok(st.priorityOrderIds.includes(2) && st.animatedOrderIds.includes(2),
  'الجديدة بلا عمل أول سطر وبأنيميشن صف افتراضيًا');

saveTrackingConfig(db, { bubbleAnimation: false, rowAnimation: false, priorityFirst: false });
st = evaluateWorkMonitor(db, { now });
ok(!st.bubbleAlerts['مؤكدة'], 'تعطيل أنيميشن الفقاعات يوقفها فعلًا');
ok(!st.animatedOrderIds.length && !st.priorityOrderIds.length,
  'تعطيل أنيميشن الصفوف والأولوية يوقفهما فعلًا');
ok(getTrackingConfig(db).bubbleAnimation === false, 'الاختيارات محفوظة في قاعدة البيانات وتُقرأ كما هي');

saveTrackingConfig(db, { thresholds: { confirmedMinutes: 120, newIdleMinutes: 300 } });
st = evaluateWorkMonitor(db, { now });
ok(!st.bubbleAlerts['مؤكدة'] && !st.priorityOrderIds.includes(2),
  'رفع عتبات الوقت يؤجل التنبيه فعلًا');

saveTrackingConfig(db, { enabled: false });
st = evaluateWorkMonitor(db, { now });
ok(st.active === false && st.workTimeActive === true && !st.telegramEvents.length,
  'تعطيل المراقبة كلها يوقفها ووقت العمل نفسه يبقى معروفًا');
saveTrackingConfig(db, {});

const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
ok(app.includes('📡 خصائص التتبع') && app.includes('id="tracking-form"')
  && app.includes('أنيميشن فقاعات الحالات') && app.includes('حفظ خصائص التتبع'),
  'بطاقة خصائص التتبع في الإعدادات بأنيميشن الفقاعات وحفظها');
ok(app.includes('data-tracking-toggle') && app.includes('data-tracking-threshold')
  && app.includes("body: { tracking }"), 'المفاتيح والعتبات تُرسل للحفظ');
ok(app.includes("state.settings?.tracking?.notificationSound === false"),
  'صوت الإشعارات تحت تحكم البطاقة');
ok(server.includes('tracking: getTrackingConfig(db)') && server.includes('saveTrackingConfig(db, trackingCfg)')
  && server.includes('version: 409'), 'الخادم يحفظ خصائص التتبع ويعرضها، health v381');
console.log(`\n${n}/${n} ناجح`);
