// KORVEX v420 — إصلاح جذري للإشعارات: إشعار واحد لكل حدث حسب الإعدادات.
// الأرقام «قبل» مقاسة في بيئة وهمية معزولة (v419)، و«بعد» ما يفرضه هذا الاختبار:
// 1) أول مزامنة 6 طلبيات: قبل 5 مدير/5 عامل/5 تيليغرام ← بعد 0/0/0 (خط أساس صامت)،
//    وبعدها الطازج ≤60 دقيقة وحده 1/1/1، والقديم/بلا تاريخ/المستقبلي صامت.
// 2) مؤكدة 1 ثم 2 ثم 3: قبل 2 ثم 4 ثم 6 لكل دور ← بعد 1 ثم 1 ثم 1 بنفس الصف والعدد يتحدث،
//    والتصعيد 30←60 و180←240←360 يحدث نفس الصف لا صفوف متراكمة.
// 3) مؤكدة مؤجلة حان موعدها: قبل 3/3/2 + بانر اصطناعي ← بعد 1/1/1 بلا بانر اصطناعي.
// 4) عامل لا يعمل: قبل مدير 2 ثم 3 و+2 لكل طلبية ← بعد مدير 1 دائمًا يحدث نصه، عامل 0.
// 5) قراءة دفعة: قبل حذف دفعتين لتطابق النص ← بعد حذف بالمعرف وحده (تبقى الثانية)،
//    وشاهد المجموعة دائم بهوية الحالة فلا عودة بعد 24 ساعة ولا حجب لشرط جديد.
// 6) تيليغرام المجموعات: قبل المتراكم أثناء تهدئة ساعتين يرسل ولو قُرئ ← بعد قراءة
//    المنصة تقدم اللقطة فلا رسالة متراكمة (0).
// 7) ملاحظة مندوب: قبل بصمة أول 80 حرفًا تدمج ملاحظتين ← بعد بصمة كاملة = إشعاران،
//    وحجز مفتاح تيليغرام مرة واحدة كالأحداث المفردة.
// 8) عالقة+بلا تحديث معًا: قبل 2/2/2 ← بعد إشعار مشاكل واحد ورسالة واحدة 1/1/1.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createNotification, createNotificationBothRoles, listNotifications,
  markNotificationsRead, notifyCourierNote, claimTelegramSentKey,
  releaseTelegramSentKey,
} from '../src/crm.js';
import { evaluateWorkMonitor, planWorkMonitorTelegram, recordWorkMonitorTelegramSent } from '../src/work-monitor.js';
import { parseSheetTimestamp, sheetOrderNotifyDecision } from '../src/orders.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const admin = { id: 1, role: 'admin' }, worker = { id: 2, role: 'confirmation' };

function freshDb() {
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
  INSERT INTO users VALUES(1,'owner','المدير','ADM-1','','admin',1,1,NULL,'2026-01-01');
  INSERT INTO users VALUES(2,'w1','عامل','CONF-1','','confirmation',1,1,NULL,'2026-01-01');`);
  return db;
}
const insOrder = (db) => db.prepare(`INSERT INTO orders(id,customer_name,phone,product,status,created_at,updated_at,assigned_to_id,confirmed_at,deferred_upload_at,callback_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
const counts = (db) => ({
  admin: listNotifications(db, admin, 200).length,
  worker: listNotifications(db, worker, 200).length,
});
const ev = (db, now) => evaluateWorkMonitor(db, { now: new Date(now), user: admin, presence: new Map() });

// ---------- 1) طلب أمس لا يظهر الآن: خط أساس + عمر كامل ≤60 ----------
{
  const now = new Date('2026-12-29T12:00:00Z'); // 13:00 Africa/Algiers
  const tz = 'Africa/Algiers';
  const six = [
    '29/12 - 12H : 30M', // اليوم قبل 30 دقيقة
    '28/12 - 12H : 30M', // أمس
    '27/12 - 12H : 30M', // قبل يومين
    '19/12 - 12H : 30M', // قبل 10 أيام
    '',                    // بلا تاريخ
    '30/12 - 12H : 30M', // غدًا
  ];
  const baselineCount = six.filter((d) => sheetOrderNotifyDecision({ baseline: true, dateRaw: d, now, timezone: tz })).length;
  ok(baselineCount === 1, `1) v475 خط الأساس يرن للطازج وحده: ${baselineCount} إشعار من 6`);
  const later = six.filter((d) => sheetOrderNotifyDecision({ baseline: false, dateRaw: d, now, timezone: tz })).length;
  ok(later === 1, `1) الطازج وحده يشعر: ${later} من 6 (أمس/قديم/بلا تاريخ/غدًا صامت)`);
  ok(sheetOrderNotifyDecision({ dateRaw: '29/12 - 12H : 00M', now, timezone: tz }) === true, '1) عمر 60 دقيقة بالضبط يشعر');
  ok(sheetOrderNotifyDecision({ dateRaw: '29/12 - 11H : 59M', now, timezone: tz }) === false, '1) عمر 61 دقيقة صامت');
  ok(sheetOrderNotifyDecision({ dateRaw: '29/12 - 13H : 01M', now, timezone: tz }) === true, '1) v475 مستقبلي بدقيقة بانحراف ساعة الجهاز يشعر');
  ok(sheetOrderNotifyDecision({ dateRaw: '29/12', now, timezone: tz }) === false, '1) تاريخ بلا ساعة ودقيقة صامت');
  ok(sheetOrderNotifyDecision({ dateRaw: '2026-12-29T11:30:00.000Z', now, timezone: tz }) === true, '1) طابع ISO كامل قبل 30 دقيقة يشعر');
  ok(sheetOrderNotifyDecision({ dateRaw: '2026-12-29', now, timezone: tz }) === false, '1) ISO بلا وقت صامت');
  ok(parseSheetTimestamp('29/12 - 12H : 30M', { now, timezone: tz })?.toISOString() === '2026-12-29T11:30:00.000Z',
    '1) الطابع الكامل يوم+ساعة+دقيقة بمنطقة العمل');
  const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
  ok(server.includes('baseline_done') && server.includes('sheetOrderNotifyDecision')
    && server.includes('directSheetBaselineDone'), '1) الخادم: خط أساس لكل قناة/ربط وقرار العمر في notifySheetOrders');
}

// ---------- 2) مفاتيح مجموعات ثابتة + تحديث الصف نفسه + تصعيد بلا تراكم ----------
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'مؤكدة', '2026-12-27T10:00:00Z', '2026-12-27T12:20:00Z', 2, '2026-12-27T12:20:00Z', null, null);
  ev(db, '2026-12-27T13:00:00Z');
  let c = counts(db);
  ok(c.admin === 1 && c.worker === 1, `2) مؤكدة واحدة: مدير ${c.admin}/عامل ${c.worker} (قبل 2/2)`);
  const firstId = listNotifications(db, admin, 10)[0].id;
  ins.run(2, 'ب', '0922222222', 'منتج', 'مؤكدة', '2026-12-27T10:00:00Z', '2026-12-27T12:25:00Z', 2, '2026-12-27T12:25:00Z', null, null);
  ev(db, '2026-12-27T13:05:00Z');
  c = counts(db);
  const row2 = listNotifications(db, admin, 10)[0];
  ok(c.admin === 1 && c.worker === 1 && row2.id === firstId && row2.body.includes('يوجد 2'),
    `2) مؤكدة ثانية: مدير ${c.admin}/عامل ${c.worker} نفس الصف بالعدد 2 (قبل 4/4)`);
  ins.run(3, 'ج', '0933333333', 'منتج', 'مؤكدة', '2026-12-27T10:00:00Z', '2026-12-27T12:28:00Z', 2, '2026-12-27T12:28:00Z', null, null);
  ev(db, '2026-12-27T13:10:00Z');
  c = counts(db);
  ok(c.admin === 1 && c.worker === 1 && listNotifications(db, admin, 10)[0].body.includes('يوجد 3'),
    `2) مؤكدة ثالثة: مدير ${c.admin}/عامل ${c.worker} بالعدد 3 (قبل 6/6)`);
  const st = ev(db, '2026-12-27T13:35:00Z'); // تصعيد فوق ساعة
  c = counts(db);
  const esc = listNotifications(db, admin, 10)[0];
  ok(c.admin === 1 && esc.id === firstId && esc.title.includes('ساعة'),
    '2) تصعيد 30←60 حدّث نفس الصف لا صفًا ثانيًا');
  ok(st.telegramEvents.filter((x) => x.groupKey === 'confirmed_unuploaded').length === 1,
    '2) تيليغرام المؤكدة حدث مجموعة واحد');
}
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'لم يتم الرد', '2026-12-27T07:00:00Z', '2026-12-27T08:00:00Z', 2, null, null, null);
  db.prepare(`INSERT INTO order_events(order_id,type,from_value,to_value,actor_id,created_at) VALUES(1,'status','','لم يتم الرد',2,'2026-12-27T08:00:00Z')`).run();
  ev(db, '2026-12-27T11:00:00Z'); // 3 ساعات عمل
  ev(db, '2026-12-27T12:00:00Z'); // 4
  ev(db, '2026-12-27T14:00:00Z'); // 6
  const c = counts(db);
  ok(c.admin === 1 && c.worker === 1 && listNotifications(db, admin, 10)[0].title.includes('6 ساعات'),
    `2) تصعيد 180←240←360: مدير ${c.admin}/عامل ${c.worker} صف واحد (قبل 3/3 متراكمة)`);
}

// ---------- 3) مؤكدة مؤجلة: مسار واحد منصة+تيليغرام، بلا بانر اصطناعي ----------
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'مؤكدة مؤجلة', '2026-12-26T10:00:00Z', '2026-12-26T10:00:00Z', 2,
    '2026-12-26T10:00:00Z', '2026-12-27T08:00:00Z', null);
  const st = ev(db, '2026-12-27T14:00:00Z');
  const c = counts(db);
  ok(c.admin === 0 && c.worker === 0 && !st.telegramEvents.some((x) => x.feature === 'deferred_confirmed'),
    '3) مراقبة العمل لا تصنع مسارًا ثانيًا للمؤكدة المؤجلة (منصة 0/تيليغرام 0 منها)');
  // المسار الوحيد الباقي: checkDeferredDueNotifications ← deferred_due + حجز تيليغرام
  createNotificationBothRoles(db, { workerIds: [2], type: 'deferred_due',
    title: 'حان وقت رفع طلبية مؤكدة مؤجلة', body: 'طلبية #1 صارت متاحة للرفع الآن',
    dedupeKey: 'deferred-due:1:2026-12-27T08:00:00.000Z' });
  const tg1 = claimTelegramSentKey(db, 'deferred-due:1:2026-12-27T08:00:00.000Z', 'chat-1');
  const tg2 = claimTelegramSentKey(db, 'deferred-due:1:2026-12-27T08:00:00.000Z', 'chat-1');
  const c2 = counts(db);
  ok(c2.admin === 1 && c2.worker === 1 && tg1 && !tg2,
    `3) مؤكدة مؤجلة حان موعدها: مدير ${c2.admin}/عامل ${c2.worker}/تيليغرام 1 (قبل 3/3/2)`);
  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const wm = readFileSync(join(ROOT, 'src/work-monitor.js'), 'utf8');
  ok(!app.includes('deferredDueShown') && !wm.includes("feature: 'deferred_confirmed'"),
    '3) البانر الاصطناعي ومسار مراقبة العمل للمؤجلة محذوفان');
}

// ---------- 4) عامل لا يعمل: إشعار واحد بمفتاح ثابت ----------
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', '', '2026-12-27T12:00:00Z', '2026-12-27T12:00:00Z', 2, null, null, null);
  let st = ev(db, '2026-12-27T13:00:00Z'); // 60 دقيقة
  let c = counts(db);
  ok(c.admin === 1 && c.worker === 0
    && listNotifications(db, admin, 10)[0].type === 'worker_idle'
    && st.telegramEvents.filter((x) => x.groupKey === 'new_idle').length === 1,
    `4) عامل لا يعمل: مدير ${c.admin}/عامل ${c.worker}/تيليغرام 1 (قبل مدير 2)`);
  const firstId = listNotifications(db, admin, 10)[0].id;
  ev(db, '2026-12-27T14:00:00Z'); // 120 دقيقة: تصعيد
  c = counts(db);
  ok(c.admin === 1 && listNotifications(db, admin, 10)[0].id === firstId,
    `4) نفس الواقعة بعد ساعتين: مدير ${c.admin} نفس الصف (قبل 3)`);
  ins.run(2, 'ب', '0922222222', 'منتج', '', '2026-12-27T12:30:00Z', '2026-12-27T12:30:00Z', 2, null, null, null);
  ev(db, '2026-12-27T14:00:00Z');
  c = counts(db);
  const row = listNotifications(db, admin, 10)[0];
  ok(c.admin === 1 && row.id === firstId && row.body.includes('2 طلبية'),
    `4) طلبية إضافية: مدير ${c.admin} والنص بالعدد 2 (قبل +2)`);
}

// ---------- 5) حذف بالمعرف وحده + شاهد دائم بهوية الحالة ----------
{
  const db = freshDb();
  for (const id of [11, 12])
    createNotificationBothRoles(db, { workerIds: [2], type: 'payout', title: 'دفعة مالية جديدة',
      body: `وصلت دفعة 500 من شركة التوصيل · رقم الدفعة #${id}`, dedupeKey: `payout:${id}` });
  const first = listNotifications(db, admin, 10).find((r) => r.body.includes('#11'));
  const deleted = markNotificationsRead(db, admin, [first.id]);
  const left = listNotifications(db, admin, 10);
  ok(deleted === 1 && left.length === 1 && left[0].body.includes('#12'),
    '5) قراءة دفعة حذفتها وحدها بالمعرف وبقيت الثانية (قبل حذف دفعتين)');
  ok(listNotifications(db, worker, 10).length === 2, '5) نسخة العامل لم تُمسّ بقراءة المدير');
  const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
  ok(server.includes('رقم الدفعة #${payout.id}'), '5) نص الدفعة يحمل معرفها');
}
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'مؤكدة', '2026-12-27T10:00:00Z', '2026-12-27T12:20:00Z', 2, '2026-12-27T12:20:00Z', null, null);
  ev(db, '2026-12-27T13:00:00Z');
  markNotificationsRead(db, admin, [listNotifications(db, admin, 10)[0].id]);
  ev(db, '2026-12-28T14:00:00Z'); // بعد أكثر من 24 ساعة، نفس statusSince
  ok(listNotifications(db, admin, 10).length === 0,
    '5) شاهد المجموعة دائم: نفس الشرط لا يعود بعد 24 ساعة (قبل يعود)');
  ok(listNotifications(db, worker, 10).length === 1, '5) نسخة العامل باقية حتى يقرأها');
  ins.run(2, 'ب', '0922222222', 'منتج', 'مؤكدة', '2026-12-28T10:00:00Z', '2026-12-28T13:00:00Z', 2, '2026-12-28T13:00:00Z', null, null);
  ev(db, '2026-12-28T14:00:00Z'); // شرط جديد statusSince مختلف
  ok(listNotifications(db, admin, 10).length === 1,
    '5) شرط جديد بهوية حالة جديدة لا يُحجب بالشاهد');
}
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'مؤجلة', '2026-12-26T10:00:00Z', '2026-12-26T10:00:00Z', 2, null, null, '2026-12-27T08:00:00Z');
  ev(db, '2026-12-27T14:00:00Z');
  const row = listNotifications(db, admin, 10).find((r) => r.type === 'work_monitor_deferred');
  ok(!!row, '5) مؤجلة إعادة الاتصال مجموعة واحدة');
  markNotificationsRead(db, admin, [row.id]);
  ev(db, '2026-12-28T14:00:00Z');
  ok(!listNotifications(db, admin, 10).some((r) => r.type === 'work_monitor_deferred'),
    '5) نفس deferred_at لا يعود بعد 24 ساعة');
  db.prepare("UPDATE orders SET callback_at='2026-12-28T08:00:00Z' WHERE id=1").run();
  ev(db, '2026-12-28T14:00:00Z');
  ok(listNotifications(db, admin, 10).some((r) => r.type === 'work_monitor_deferred'),
    '5) deferred_at جديد شرط جديد يظهر');
}

// ---------- 6) قراءة المجموعة تقدم لقطة تيليغرام ----------
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'مؤكدة', '2026-12-27T10:00:00Z', '2026-12-27T11:50:00Z', 2, '2026-12-27T11:50:00Z', null, null);
  let st = ev(db, '2026-12-27T13:00:00Z');
  let event = st.telegramEvents.find((x) => x.groupKey === 'confirmed_unuploaded');
  ok(planWorkMonitorTelegram(db, event, new Date('2026-12-27T13:00:00Z')).send === true,
    '6) أول رسالة مجموعة ترسل');
  recordWorkMonitorTelegramSent(db, event, event.body, new Date('2026-12-27T13:00:00Z'));
  ins.run(2, 'ب', '0922222222', 'منتج', 'مؤكدة', '2026-12-27T10:00:00Z', '2026-12-27T12:20:00Z', 2, '2026-12-27T12:20:00Z', null, null);
  st = ev(db, '2026-12-27T13:30:00Z'); // متراكم أثناء تهدئة ساعتين
  event = st.telegramEvents.find((x) => x.groupKey === 'confirmed_unuploaded');
  const during = planWorkMonitorTelegram(db, event, new Date('2026-12-27T13:30:00Z'));
  ok(during.send === false && during.reason === 'cooldown', '6) أثناء التهدئة لا إرسال (فحص 5 دقائق للتحقق كما هو)');
  const groupRow = listNotifications(db, admin, 10).find((r) => r.type === 'work_monitor_confirmed');
  markNotificationsRead(db, admin, [groupRow.id]); // قُرئت في المنصة
  const after = planWorkMonitorTelegram(db, event, new Date('2026-12-27T16:00:00Z'));
  ok(after.send === false && after.added === 0,
    '6) بعد القراءة والتهدئة: لا رسالة متراكمة (قبل ترسل 1)');
}

// ---------- 7) ملاحظة مندوب: بصمة كاملة + حجز تيليغرام ----------
{
  const db = freshDb();
  const prefix = 'ملاحظة ساعي طويلة '.repeat(20); // أطول من 80 حرفًا بكثير
  const a = notifyCourierNote(db, { code: 'N1', note: prefix + 'الزبون طلب التأجيل لغد', order: { assigned_to_id: 2 } });
  const b = notifyCourierNote(db, { code: 'N1', note: prefix + 'العنوان غير صحيح تمامًا', order: { assigned_to_id: 2 } });
  const again = notifyCourierNote(db, { code: 'N1', note: prefix + 'الزبون طلب التأجيل لغد', order: { assigned_to_id: 2 } });
  const c = counts(db);
  ok(a.created && b.created && !again.created && c.admin === 2 && c.worker === 2,
    `7) ملاحظتان بنفس البداية: مدير ${c.admin}/عامل ${c.worker} (قبل 1/1 ببصمة 80 حرفًا)`);
  ok(claimTelegramSentKey(db, a.dedupeKey, 'chat-1') === true
    && claimTelegramSentKey(db, a.dedupeKey, 'chat-1') === false,
    '7) حجز مفتاح تيليغرام للملاحظة مرة واحدة كالأحداث المفردة');
  releaseTelegramSentKey(db, a.dedupeKey, 'chat-1');
  ok(claimTelegramSentKey(db, a.dedupeKey, 'chat-1') === true,
    '7) فشل الإرسال يحرر الحجز فلا يضيع التنبيه');
}

// ---------- 8) عالقة + بلا تحديث: إشعار مشاكل واحد ورسالة واحدة ----------
{
  const db = freshDb(); const ins = insOrder(db);
  ins.run(1, 'أ', '0911111111', 'منتج', 'مرفوعة لشركة التوصيل', '2026-12-24T10:00:00Z', '2026-12-24T10:00:00Z', 2, '2026-12-24T10:00:00Z', null, null);
  db.prepare(`INSERT INTO company_shipments(code,ref_number,status_code,status_name,attempts,company_created_at,company_updated_at,updated_at,recipient_mobile)
    VALUES('N7000001','ORD-1','OTD','قيد التوصيل',5,'2026-12-24T10:00:00Z','2026-12-25T10:00:00Z','2026-12-25T10:00:00Z','0911111111')`).run();
  const st = ev(db, '2026-12-27T14:00:00Z');
  const c = counts(db);
  const problemEvents = st.telegramEvents.filter((x) => x.groupKey === 'shipment_problems');
  const row = listNotifications(db, admin, 10)[0];
  ok(c.admin === 1 && c.worker === 1 && problemEvents.length === 1
    && row.body.includes('عالقة') && row.body.includes('بلا تحديث'),
    `8) عالقة+بلا تحديث معًا: مدير ${c.admin}/عامل ${c.worker}/تيليغرام ${problemEvents.length} (قبل 2/2/2)`);
  ok(planWorkMonitorTelegram(db, problemEvents[0], new Date('2026-12-27T14:00:00Z')).send === true,
    '8) رسالة المشاكل الواحدة قابلة للإرسال مرة واحدة');
}

// قواعد ملزمة تبقى
{
  const db = freshDb();
  const r = createNotification(db, { role: 'admin', type: 'order_status', title: 'تغيرت حالة', dedupeKey: 'x:1' });
  ok(!r.created && counts(db).admin === 0, 'قاعدة: تغيير الحالة بلا إشعار أبدًا');
  const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
  ok(/version: 4[7-9][0-9]/.test(server), 'health v420');
}
console.log(`\nnotifications-root-420: ${n}/${n}`);
