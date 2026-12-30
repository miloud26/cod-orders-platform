import { createHash } from 'node:crypto';
import { nowIso, getSetting, setSetting, addEvent, actorSnapshot } from './db.js';
import { normalizePhone, arabicDigitsToWestern, displayName, personCodeFor, redistributeWorkerOrders, orderBelongsToWorker } from './workers.js';

export const ORDER_STATUSES = ['مؤكدة','مؤكدة مؤجلة','خارج التغطية','مؤجلة','مرفوعة لشركة التوصيل','مغلق','ملغاة','لم يتم الرد','مكرر','مزال يتشاور','تحويل','خارج الخدمة','بدون حالة'];
export const CALLBACK_EXCLUDED = new Set(['مؤكدة','مؤكدة مؤجلة','ملغاة','مؤجلة','مرفوعة لشركة التوصيل']);
export const CALLBACK_DELAY_HOURS = {'لم يتم الرد':2,'مغلق':2,'خارج التغطية':4,'خارج الخدمة':24,'مزال يتشاور':24,'تحويل':4,'مكرر':24,'بدون حالة':2,'':2};
const canonical = (s)=>{const x=String(s||'').trim(); if(!x)return 'بدون حالة';
  const n=x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\u064b-\u065f\u0670\u0640]/g,'')
    .replace(/[إأآٱ]/g,'ا').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/ة/g,'ه').replace(/ى/g,'ي');
  if(!/(^|\s)(غير|ليس|ليست|لم|لا|not)(\s|$)/.test(n.toLowerCase())&&(n.includes('ملغ')||n.includes('الغاء')||/(^|\s)cancel/.test(n.toLowerCase())))return 'ملغاة';
  if(['مرفوعه لشركه التوصيل','مرفوعه','تم رفعها','تم الرفع'].includes(n))return 'مرفوعة لشركة التوصيل';
  // «لم يتم التأكيد/غير مؤكدة» ليست مؤكدة ولو احتوت كلمة التأكيد
  if(/(^|\s)(غير|ليس|ليست|لم|لن|لا|بدون|بانتظار|قيد|يحتاج)(\s|$)/.test(n))return x;
  if(/(^|\s)(not|unconfirmed|pending|awaiting|waiting|later)(\s|$)/.test(n.toLowerCase()))return x;
  if(['موكده موجله','موكد موجل'].includes(n))return 'مؤكدة مؤجلة';
  if(n.includes('موكد')||n.includes('تاكيد')||/(^|\s)اكد(\s|$)/.test(n)||/(^|\s)confirm(ed|ation)?(\s|$)/.test(n.toLowerCase()))return 'مؤكدة'; return x;};
export { canonical as canonicalOrderStatus };

const crmEnsuredFor=new WeakSet();
export function ensureCrmTables(db){
  if(crmEnsuredFor.has(db))return;
  for(const [col,type] of [['daily_cap','INTEGER'],['assigned_products',"TEXT NOT NULL DEFAULT '[]'"]])
    try{db.exec(`ALTER TABLE users ADD COLUMN ${col} ${type}`)}catch{}
  db.exec(`CREATE TABLE IF NOT EXISTS notifications(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, role TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '/overview',
    entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '', dedupe_key TEXT NOT NULL DEFAULT '',
    read_at TEXT, created_at TEXT NOT NULL)`);
  try{db.exec('ALTER TABLE notifications ADD COLUMN user_identity TEXT')}catch{}
  // v420: إشعار المجموعة صف واحد بمفتاح ثابت يحمل هويات أعضاء
  // شرطه (طلبية@statusSince/deferred_at) ومجموعة تيليغرام المقابلة
  // وأعضاءها، فقراءته تترك شاهدًا دائمًا بهوية الشرط وتقدّم لقطة
  // تيليغرام، لا شاهد بادئة يموت بعد 24 ساعة فيعود نفس الشرط.
  for(const col of ['member_keys','telegram_group','telegram_member_ids'])
    try{db.exec(`ALTER TABLE notifications ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`)}catch{}
  db.exec(`CREATE TABLE IF NOT EXISTS notification_read_members(
    scope_key TEXT NOT NULL, member_key TEXT NOT NULL, deleted_at TEXT NOT NULL,
    PRIMARY KEY(scope_key, member_key))`);
  // إشعارات قديمة بلا هوية تُربط بصاحبها الحالي مرة واحدة، فحذف حساب
  // وإعادة إنشائه بنفس المعرف لا يورّثه إشعارات سلفه.
  try{db.exec(`UPDATE notifications SET user_identity=(SELECT username||'|'||created_at FROM users WHERE users.id=notifications.user_id)
    WHERE user_id IS NOT NULL AND (user_identity IS NULL OR user_identity='')`)}catch{}
  // مفاتيح مكررة قديمة تمنع الفهرس الفريد بصمت؛ يبقى الأحدث وحده.
  try{db.exec(`DELETE FROM notifications WHERE dedupe_key<>'' AND id NOT IN (
    SELECT MAX(id) FROM notifications WHERE dedupe_key<>'' GROUP BY dedupe_key)`)}catch{}
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(dedupe_key) WHERE dedupe_key<>''`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at, created_at)`);
  // أمر ميلود 2026-12-27: شارة «اعلانات» أظهرت 50 والاعلانات لم تُدرج
  // بعد، فتُحذف الإشعارات غير المقروءة الموجودة من قاعدة البيانات
  // نفسها مرة واحدة في كل قاعدة (رئيسية وكل شركة)، لا تُخفى فقط.
  // المقروءة تبقى سجلًا، واعلان شركة حقيقي إن وُجد لا يُمس. أخبار
  // الشيت/الشركة/الحالة بعدها تبقى بانرًا وصوتًا بلا شارة اعلانات.
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
    const done=db.prepare('SELECT value FROM settings WHERE key=?').get('annoncesBadgePurge20261227');
    if(!done){
      const purged=db.prepare(`DELETE FROM notifications
        WHERE read_at IS NULL AND type<>'company_announcement'`).run().changes;
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
        .run('annoncesBadgePurge20261227',JSON.stringify({purged,at:new Date().toISOString()}));
    }
  }catch{/* الحذف لا يكسر الإقلاع؛ يعاد في المحاولة التالية */}
  // تنظيف مرة واحدة (2026-12-27): نفس الطلبية ظهرت «جديدة» عشر مرات
  // لأن إشعارات الشيت/الحالة كانت بلا مفتاح ثابت. تُحذف النسخ غير
  // المقروءة المكررة حرفيًا (نفس صاحبها ونوعها وعنوانها ونصها)
  // ويبقى أحدثها واحدًا فقط.
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
    const doneDup=db.prepare('SELECT value FROM settings WHERE key=?').get('notifDupPurge20261227');
    if(!doneDup){
      const purged=db.prepare(`DELETE FROM notifications WHERE read_at IS NULL AND id NOT IN (
        SELECT MAX(id) FROM notifications WHERE read_at IS NULL
        GROUP BY COALESCE(user_id,-1), role, type, title, body)`).run().changes;
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
        .run('notifDupPurge20261227',JSON.stringify({purged,at:new Date().toISOString()}));
    }
  }catch{/* التنظيف لا يكسر الإقلاع */}
  // أمر ميلود 2026-12-27 (v390): تغيير حالة الطلب لا يُرسل إشعارًا
  // أبدًا؛ الإشعارات من الخارج أو خصائص التتبع فقط. إشعارات
  // «تغيّرت حالة طلب» القديمة تُحذف من قاعدة البيانات مرة واحدة
  // في كل قاعدة حتى يفرغ الجرس منها ولا تعود.
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
    const doneStatus=db.prepare('SELECT value FROM settings WHERE key=?').get('notifOrderStatusPurge390');
    if(!doneStatus){
      const purged=db.prepare(`DELETE FROM notifications WHERE type='order_status'`).run().changes;
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
        .run('notifOrderStatusPurge390',JSON.stringify({purged,at:new Date().toISOString()}));
    }
  }catch{/* الحذف لا يكسر الإقلاع؛ يعاد في المحاولة التالية */}
  // أمر ميلود 2026-12-27 (v389): الإشعارات في حساب العامل والأدمن
  // ليست متساوية رغم وجود عامل واحد، والإشعار يُسجَّل في قاعدة
  // البيانات وعند قراءته يُحذف منها حتى لا يظهر مرة أخرى، في
  // الدورين. الحذف وحده كان سيحرّر مفتاح منع التكرار فيعيد تقييم
  // المراقبة إنشاء نفس الإشعار، فمفتاح المقروء يبقى شاهدًا في
  // جدول صغير وحده والإشعار نفسه يُحذف من القاعدة حرفيًا.
  db.exec(`CREATE TABLE IF NOT EXISTS notification_read_keys(
    dedupe_key TEXT PRIMARY KEY, deleted_at TEXT NOT NULL)`);
  // v408 ميلود: إشعارات مراقبة العمل الجماعية مفتاحها يحمل قائمة
  // المعرفات، فتغيّر القائمة قليلًا كان يصنع مفتاحًا جديدًا ويعيد
  // نفس الإشعار المقروء بعد الرفراش بنفس العدد. شاهد بادئة لكل
  // صاحب نسخة يمنع عودة نفس مجموعة المراقبة 24 ساعة بعد قراءتها.
  db.exec(`CREATE TABLE IF NOT EXISTS notification_read_prefixes(
    scope_key TEXT NOT NULL, prefix TEXT NOT NULL, deleted_at TEXT NOT NULL,
    PRIMARY KEY(scope_key, prefix))`);
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
    const doneEq=db.prepare('SELECT value FROM settings WHERE key=?').get('notifEqualDeleteRead389');
    if(!doneEq){
      // المقروء القديم يُحذف من القاعدة ومفاتيحه شواهد لا تعود.
      db.prepare(`INSERT OR IGNORE INTO notification_read_keys(dedupe_key,deleted_at)
        SELECT dedupe_key,? FROM notifications WHERE read_at IS NOT NULL AND dedupe_key<>''`)
        .run(new Date().toISOString());
      const purgedRead=db.prepare('DELETE FROM notifications WHERE read_at IS NOT NULL').run().changes;
      // موازنة الموجود غير المقروء: كل إشعار مشترك تنقصه نسخة
      // الأدمن أو نسخة عامل تأكيد تُنشأ له بنفس النص ووقت الإنشاء
      // الأصلي، فيتساوى الجرسان من أول دخول بعد التحديث. الأنواع
      // الخاصة بالمدير وحده (دفعة مالية/مخزون/عامل متوقف) لا تُنسخ
      // للعامل: مال البزنس ومخزونه ليسا من إشعارات التأكيد.
      let workers=[];try{workers=db.prepare(`SELECT id,username,created_at FROM users
        WHERE role='confirmation' AND COALESCE(active,1)=1`).all();}catch{}
      const rows=db.prepare(`SELECT * FROM notifications WHERE read_at IS NULL
        AND type NOT IN ('worker_idle','db_backup_failed')
        ORDER BY id ASC`).all();
      const baseOf=(r)=>r.dedupe_key
        ? r.dedupe_key.replace(/:(admin|u\d+|worker:\d+)$/,'')
        : `txt:${r.type}|${r.title}|${r.body}`;
      const groups=new Map();
      for(const r of rows){const b=baseOf(r);
        if(!groups.has(b))groups.set(b,{tpl:r,admin:false,workerIds:new Set()});
        const g=groups.get(b);
        if(r.user_id==null&&(r.role===''||r.role==='admin'))g.admin=true;
        else if(r.user_id!=null)g.workerIds.add(Number(r.user_id));}
      let mirrored=0;
      const ins=db.prepare(`INSERT OR IGNORE INTO notifications
        (user_id,user_identity,role,type,title,body,url,entity,entity_id,dedupe_key,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
      for(const [base,g] of groups){
        const t=g.tpl, keyBase=base.startsWith('txt:')?'':base;
        if(!g.admin)mirrored+=ins.run(null,null,'admin',t.type,t.title,t.body,t.url,
          t.entity,t.entity_id,keyBase?`${keyBase}:admin`:'',t.created_at).changes;
        for(const w of workers)if(!g.workerIds.has(Number(w.id)))
          mirrored+=ins.run(w.id,`${w.username}|${w.created_at}`,'',t.type,t.title,t.body,t.url,
            t.entity,t.entity_id,keyBase?`${keyBase}:u${w.id}`:'',t.created_at).changes;
      }
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
        .run('notifEqualDeleteRead389',JSON.stringify({purgedRead,mirrored,at:new Date().toISOString()}));
    }
  }catch{/* الموازنة لا تكسر الإقلاع؛ تعاد في المحاولة التالية */}
  // v392: الإشعارات غير الحقيقية القديمة تُحذف من قاعدة البيانات
  // نهائيًا مرة واحدة في كل قاعدة، فلا تبقى في الجرس ولا تعود.
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
    const doneReal=db.prepare('SELECT value FROM settings WHERE key=?').get('notifRealOnlyPurge392');
    if(!doneReal){
      const real=[...REAL_NOTIFICATION_TYPES];
      const purged=db.prepare(`DELETE FROM notifications WHERE type NOT IN (${real.map(()=>'?').join(',')})`).run(...real).changes;
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
        .run('notifRealOnlyPurge392',JSON.stringify({purged,at:new Date().toISOString()}));
    }
  }catch{/* الحذف لا يكسر الإقلاع؛ يعاد في المحاولة التالية */}
  // v420: إشعارات المجموعات القديمة مفاتيحها تحمل قائمة الأعضاء
  // فتراكمت صفوفًا لنفس الشرط (مؤكدة 2 ثم 4 ثم 6). تُحذف غير
  // المقروءة منها مرة واحدة في كل قاعدة، وأول تقييم مراقبة بعدها
  // يعيد إنشاء صف واحد بمفتاح ثابت إن بقي الشرط قائمًا فعلًا.
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
    const doneGroups=db.prepare('SELECT value FROM settings WHERE key=?').get('notifGroupFixedKeyPurge420');
    if(!doneGroups){
      const purged=db.prepare(`DELETE FROM notifications WHERE read_at IS NULL
        AND type IN ('work_monitor_new','work_monitor_confirmed','work_monitor_deferred',
          'work_monitor_other','work_monitor_stuck','work_monitor_no_update','worker_idle')`).run().changes;
      db.prepare('INSERT INTO settings(key,value) VALUES(?,?)')
        .run('notifGroupFixedKeyPurge420',JSON.stringify({purged,at:new Date().toISOString()}));
    }
  }catch{/* الحذف لا يكسر الإقلاع؛ يعاد في المحاولة التالية */}
  db.exec(`CREATE TABLE IF NOT EXISTS callback_reminders(
    id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    assignee_id INTEGER, status TEXT NOT NULL DEFAULT '', due_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending', notified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_callbacks_due ON callback_reminders(state,due_at,assignee_id)`);
  db.exec(`CREATE TABLE IF NOT EXISTS automation_rules(
    id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, config TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS automation_runs(
    id INTEGER PRIMARY KEY AUTOINCREMENT, rule_key TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '',
    entity_id TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
    dedupe_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_automation_dedupe ON automation_runs(dedupe_key) WHERE dedupe_key<>''`);
  const defaults=[
    ['no_answer_postpone','إذا لم يرد 3 مرات نبّه المسؤول (بلا تغيير حالة)',{attempts:3}],
    ['stuck_shipment_task','إذا تعثر الطرد أنشئ مهمة متابعة',{hours:48,attempts:3}],
    ['callback_due','تنبيه إعادة الاتصال عند حلوله',{}],
    ['confirmed_no_upload','تنبيه مؤكدة بلا رفع',{hours:24}],
    ['low_stock','تنبيه مخزون عند بقاء قطعة واحدة',{remaining:1}],
    ['stale_worker','عامل متوقف وطلباته عالقة يعاد توزيعها',{hours:24}],
    ['courier_note','تنبيه ملاحظة الساعي فورًا',{}],
  ];
  const ins=db.prepare(`INSERT OR IGNORE INTO automation_rules(key,name,enabled,config,created_at,updated_at) VALUES(?,?,1,?,?,?)`);
  for(const [key,name,config] of defaults) ins.run(key,name,JSON.stringify(config),nowIso(),nowIso());
  crmEnsuredFor.add(db);
}
export function automationRules(db){ensureCrmTables(db);return db.prepare('SELECT * FROM automation_rules ORDER BY id').all().map(r=>({...r,enabled:!!r.enabled,config:JSON.parse(r.config||'{}')}));}
export function updateAutomationRule(db,key,{enabled,config}={}){
  ensureCrmTables(db); const row=db.prepare('SELECT * FROM automation_rules WHERE key=?').get(key); if(!row)return null;
  const cfg={...JSON.parse(row.config||'{}'),...(config&&typeof config==='object'?config:{})};
  db.prepare('UPDATE automation_rules SET enabled=?,config=?,updated_at=? WHERE key=?').run(enabled===undefined?row.enabled:(enabled?1:0),JSON.stringify(cfg),nowIso(),key);
  return automationRules(db).find(r=>r.key===key);
}
const ruleMap=(db)=>new Map(automationRules(db).map(r=>[r.key,r]));

const userIdentityOf=(db,userId)=>{try{const r=db.prepare('SELECT username,created_at FROM users WHERE id=?').get(userId);
  return r?`${r.username}|${r.created_at}`:null;}catch{return null;}};
// نطاق رؤية الإشعار: صاحبه بهويته وحده؛ البث العام (role فارغ) ونداءات
// الدور للمدير وحده، فعامل التأكيد لا يرى إشعارات غيره ولا بثًا يحمل
// بيانات طلبيات ليست له، ولا يعلّمها مقروءة عن صاحبها.
const notificationScope=(db,user)=>{
  const identity=userIdentityOf(db,user.id);
  // Sara CONF-004 لا ترى بيانات قبل 2026-12-26 حتى في إشعاراتها
  let fromDay='';try{const r=db.prepare('SELECT person_code,worker_code FROM users WHERE id=?').get(user.id);
    if(r?.person_code==='CONF-004'||r?.worker_code==='CONF-004')fromDay='2026-12-26';}catch{}
  const daySql=fromDay?` AND created_at>=?`:'';
  const dayArgs=fromDay?[fromDay]:[];
  if(user.role==='admin')return{sql:`((user_id=? AND user_identity=?) OR (user_id IS NULL AND (role='' OR role='admin')))${daySql}`,args:[user.id,identity,...dayArgs]};
  return{sql:`(user_id=? AND user_identity=?)${daySql}`,args:[user.id,identity,...dayArgs]};
};
// تنبيهات النظام الداخلية (فشل نسخ Turso وما شابه) لا تُعرض أبدًا:
// لا في الاعلانات ولا في الإشعارات ولا الشارة ولا البانر ولا الصوت.
// مكانها سجل الخادم فقط، فلا تُنشأ هنا أصلًا، والقديم منها يُحجب
// من القائمة حتى لا يظهر بعد التحديث.
export const SYSTEM_NOTIFICATION_TYPES = new Set(['db_backup_failed']);
// أنواع خاصة بالمدير وحده لا تُنسخ لعامل التأكيد أبدًا: دفعة
// مالية بمبلغها، مخزون البزنس، وعامل متوقف أُعيد توزيع طلباته.
export const ADMIN_ONLY_NOTIFICATION_TYPES = new Set(['worker_idle']);
// الإشعارات الحقيقية فقط (ميلود 2026-12-27 v392): 1،4،5،16،20،21،22
// فرادى، ومجموعة العمل 23-35، ومجموعة المشاكل 36-37+6+14، و38 عامل
// لا يعمل للأدمن وحده. كل ما عداها محذوف نهائيًا لا يُنشأ أبدًا.
export const REAL_NOTIFICATION_TYPES = new Set(['new_order','carrier_pkh','carrier_pkd',
  'carrier_delivered','carrier_returned','courier_note','payout',
  'work_monitor_new','work_monitor_confirmed','deferred_due','work_monitor_deferred',
  'work_monitor_other','work_monitor_stuck','work_monitor_no_update','carrier_problem',
  'worker_idle']);
// v420: إشعار المجموعة مفتاحه ثابت بلا قائمة أعضاء (كان تغيّر
// العضوية يصنع إشعارًا جديدًا ويبقى القديم: مؤكدة 2 ثم 4 ثم 6).
// الصف غير المقروء نفسه يُحدَّث بالعدد/العتبة الجديدة، وقراءته
// تترك شاهدًا دائمًا بهوية كل شرط فيه (طلبية@statusSince أو
// @deferred_at) لصاحب النسخة وحده: نفس الشرط لا يعود ولو بعد
// 24 ساعة، وشرط جديد بهوية جديدة لا يُحجب. شاهد البادئة القديم
// (24 ساعة) لم يعد يُستعمل في القرار.
export function notificationGroupPrefix(dedupeKey){
  const key=String(dedupeKey||'');
  if(key.startsWith('worker-idle:'))return key.split(':').slice(0,2).join(':');
  if(key.startsWith('deferred-due:'))return key.split(':').slice(0,2).join(':');
  if(!key.startsWith('work-monitor:'))return '';
  const seg=key.split(':')[1]||'';
  const base=seg.replace(/^(new|confirmed)\d+$/,'$1');
  return `work-monitor:${base}`;
}
const parseJsonList=(v)=>{try{const x=JSON.parse(v||'[]');return Array.isArray(x)?x.map(String):[];}catch{return[];}};
// حجز مفتاح تيليغرام لحدث مفرد قبل الإرسال: نسختا خادم/مزامنتان
// لا ترسلان نفس الرسالة، والفشل يحرر الحجز فلا يضيع التنبيه.
export function claimTelegramSentKey(db,key,chatId){
  if(!key||!chatId)return false;
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS telegram_sent_keys(
      dedupe_key TEXT NOT NULL, chat_id TEXT NOT NULL, sent_at TEXT,
      PRIMARY KEY(dedupe_key, chat_id))`);
    return db.prepare(`INSERT OR IGNORE INTO telegram_sent_keys
      (dedupe_key, chat_id, sent_at) VALUES(?,?,?)`)
      .run(String(key),String(chatId),nowIso()).changes>0;
  }catch{return true;}
}
export function releaseTelegramSentKey(db,key,chatId){
  try{db.prepare('DELETE FROM telegram_sent_keys WHERE dedupe_key=? AND chat_id=?')
    .run(String(key),String(chatId));}catch{}
}
// قراءة مجموعة في المنصة تقدّم لقطة تيليغرام بأعضاء المجموعة
// المقروءة، فالمتراكم أثناء تهدئة الساعتين لا يُرسل بعدها ولو
// انتهت التهدئة. sentAt لا يتغير: تهدئة الرسائل تحسب من آخر
// إرسال فعلي، لا من لحظة القراءة.
export function advanceTelegramGroupSnapshot(db,groupKey,memberIds){
  if(!groupKey||!memberIds?.length)return;
  try{
    const key=`telegramGroupSnapshot:${groupKey}`;
    let snap=null;try{snap=JSON.parse(getSetting(db,key,'')||'null');}catch{snap=null;}
    const ids=[...new Set([...(Array.isArray(snap?.ids)?snap.ids.map(String):[]),
      ...memberIds.map(String)])];
    setSetting(db,key,JSON.stringify({ids,sentAt:snap?.sentAt||''}));
  }catch{/* اللقطة لا تكسر القراءة */}
}
// v471 ميلود: إشعار بلا مفتاح صريح كان يُولَّد بمفتاح عشوائي فيتكرر
// عند كل إعادة تقييم/مزامنة، وحذفه لا يترك شاهدًا يمنع عودته. المفتاح
// المشتق ثابت من هوية الحدث نفسه: نفس الحدث صف واحد، وبعد قراءته
// وحذفه من القاعدة يمنع الشاهد إعادة إنشائه، وحدث مختلف بهوية أو نص
// مختلف لا يُحجب. إشعار المجموعة مفتاحه من نوعه وكيانه لا من نص
// العدد المتغير، فيُحدَّث صفه نفسه ولا تتراكم صفوف.
const derivedNotificationKey=({scopeKey,type,title,bodyText,url,entity,entityId,members,telegramGroup})=>{
  const identity=members?.length||telegramGroup
    ? [type,entity,String(entityId),telegramGroup||''].join('|')
    : [type,title,bodyText,url,entity,String(entityId)].join('|');
  return `auto:${scopeKey}:${createHash('sha256').update(identity).digest('hex')}`;
};
export function createNotification(db,{userId=null,role='',type,title,body='',url='/overview',entity='',entityId='',dedupeKey='',memberKeys=null,telegramGroup='',telegramMemberIds=null}) {
  if (SYSTEM_NOTIFICATION_TYPES.has(type)) return { created: false, id: null };
  // v392: غير الإشعارات الحقيقية لا يُنشأ أبدًا، من أي مسار جاء.
  if (!REAL_NOTIFICATION_TYPES.has(type)) return { created: false, id: null };
  ensureCrmTables(db);
  const identity=userId?userIdentityOf(db,userId):null;
  const scopeKey=userId?`u:${identity||userId}`:'admin';
  const members=Array.isArray(memberKeys)?[...new Set(memberKeys.map(String).filter(Boolean))]:null;
  const tgMembers=Array.isArray(telegramMemberIds)?[...new Set(telegramMemberIds.map(String).filter(Boolean))]:null;
  const bodyText=String(body).slice(0,1000);
  if(!dedupeKey)dedupeKey=derivedNotificationKey({scopeKey,type,title,bodyText,url,entity,entityId,members,telegramGroup});
  if(dedupeKey){
    const existing=db.prepare('SELECT * FROM notifications WHERE dedupe_key=?').get(dedupeKey);
    if(existing){
      // صف المجموعة غير المقروء نفسه يُحدَّث بالعدد/التصعيد الجديد
      // بدل صف متراكم ثانٍ؛ الحدث المفرد المكرر نصه نفسه فلا كتابة.
      const changed=existing.type!==type||existing.title!==title||existing.body!==bodyText
        ||existing.url!==url||existing.entity!==entity||existing.entity_id!==String(entityId)
        ||(members&&existing.member_keys!==JSON.stringify(members))
        ||(telegramGroup&&existing.telegram_group!==telegramGroup)
        ||(tgMembers&&existing.telegram_member_ids!==JSON.stringify(tgMembers));
      if(changed)db.prepare(`UPDATE notifications SET type=?,title=?,body=?,url=?,entity=?,entity_id=?,
          member_keys=?,telegram_group=?,telegram_member_ids=?,created_at=? WHERE id=?`)
        .run(type,title,bodyText,url,entity,String(entityId),
          members?JSON.stringify(members):(existing.member_keys||''),
          telegramGroup||existing.telegram_group||'',
          tgMembers?JSON.stringify(tgMembers):(existing.telegram_member_ids||''),nowIso(),existing.id);
      return {created:false,updated:changed,id:existing.id};
    }
    // مجموعة قُرئت: إن كانت كل شروطها الحالية مشهودة لهذا الصاحب
    // فهي نفس الشرط لا تعود أبدًا؛ عضو شرط جديد واحد يكفي لعودتها.
    if(members&&members.length){
      try{
        const seen=new Set(db.prepare(`SELECT member_key FROM notification_read_members
          WHERE scope_key=?`).all(scopeKey).map((r)=>r.member_key));
        if(members.every((m)=>seen.has(m)))return {created:false,id:null};
      }catch{/* جدول الشواهد لا يكسر إنشاء إشعار */}
    }else if(db.prepare('SELECT 1 FROM notification_read_keys WHERE dedupe_key=?').get(dedupeKey)){
      // حدث مفرد قُرئ وحُذف لا يُعاد إنشاؤه بنفس المفتاح أبدًا.
      return {created:false,id:null};
    }
  }
  const info=db.prepare(`INSERT OR IGNORE INTO notifications(user_id,user_identity,role,type,title,body,url,entity,entity_id,dedupe_key,member_keys,telegram_group,telegram_member_ids,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(userId,identity,role,type,title,bodyText,url,entity,String(entityId),dedupeKey,
      members?JSON.stringify(members):'',telegramGroup||'',tgMembers?JSON.stringify(tgMembers):'',nowIso());
  return {created:info.changes>0,id:info.changes?Number(info.lastInsertRowid):null};
}
// إشعار مشترك واحد يُسجَّل في قاعدة البيانات نسخةً للأدمن ونسخةً
// لكل عامل تأكيد معني بنفس العنوان والنص حرفيًا، فيتساوى حسابا
// الأدمن والعامل (بعامل واحد: نفس الإشعارات ونفس العدد). بلا
// عامل معني محدد يصل كل عمال التأكيد النشطين، فلا يضيع إشعار
// طلبية غير مسندة عن العامل ولا يبقى عند الأدمن وحده.
export function createNotificationBothRoles(db,{workerIds=null,type,title,body='',url='/overview',entity='',entityId='',dedupeKey='',memberKeys=null,telegramGroup='',telegramMemberIds=null}) {
  if (SYSTEM_NOTIFICATION_TYPES.has(type) || !REAL_NOTIFICATION_TYPES.has(type)) return { created: false, id: null };
  // v471: بلا مفتاح صريح لا عشوائية؛ createNotification يشتق مفتاحًا
  // ثابتًا لكل صاحب نسخة من هوية الحدث، فإعادة نفس الحدث لا تكرر.
  const base=String(dedupeKey||'').replace(/:(admin|u\d+|worker:\d+)$/,'');
  const shared={type,title,body,url,entity,entityId,memberKeys,telegramGroup,telegramMemberIds};
  const admin=createNotification(db,{...shared,role:'admin',dedupeKey:base?`${base}:admin`:''});
  let created=admin.created, updated=!!admin.updated;
  if(!ADMIN_ONLY_NOTIFICATION_TYPES.has(type)){
    let ids=Array.isArray(workerIds)?[...new Set(workerIds.map(Number).filter(Boolean))]:[];
    if(!ids.length){ensureCrmTables(db);
      try{ids=db.prepare(`SELECT id FROM users WHERE role='confirmation' AND COALESCE(active,1)=1`)
        .all().map((r)=>Number(r.id));}catch{ids=[];}}
    for(const wid of ids){
      const r=createNotification(db,{...shared,userId:wid,dedupeKey:base?`${base}:u${wid}`:''});
      created=r.created||created; updated=!!r.updated||updated;
    }
  }
  return {created,updated,id:admin.id};
}
export function listNotifications(db,user,limit=100){
  ensureCrmTables(db); const scope=notificationScope(db,user);
  const hidden=[...SYSTEM_NOTIFICATION_TYPES,'order_status'];
  const hiddenSql=hidden.length?` AND type NOT IN (${hidden.map(()=>'?').join(',')})`:'';
  // أمر ميلود 2026-12-27: أي إشعار يُقرأ يختفي وينقص من جرس
  // الإشعارات. القائمة لغير المقروء فقط، فالمقروء لا يعود في
  // Bootstrap ولا نبضة الحضور ولا يحجز مكانًا في حد الخمسين.
  return db.prepare(`SELECT * FROM notifications WHERE ${scope.sql}${hiddenSql} AND read_at IS NULL
    ORDER BY id DESC LIMIT ?`).all(...scope.args,...hidden,Math.min(200,limit));
}
export function countNotifications(db,user){
  ensureCrmTables(db); const scope=notificationScope(db,user);
  const hidden=[...SYSTEM_NOTIFICATION_TYPES,'order_status','company_announcement'];
  const hiddenSql=hidden.length?` AND type NOT IN (${hidden.map(()=>'?').join(',')})`:'';
  return db.prepare(`SELECT COUNT(*) n FROM notifications WHERE ${scope.sql}${hiddenSql} AND read_at IS NULL`)
    .get(...scope.args,...hidden).n;
}
export function markNotificationsRead(db,user,ids=null){
  ensureCrmTables(db); const scope=notificationScope(db,user);
  // تنبيهات النظام محجوبة أصلًا؛ قراءة الكل لا تمسّها ولا تُحسب
  // في أي عدّاد ظاهر.
  const hidden=[...SYSTEM_NOTIFICATION_TYPES];
  const hiddenSql=hidden.length?` AND type NOT IN (${hidden.map(()=>'?').join(',')})`:'';
  // أمر ميلود 2026-12-27 (v389): الإشعار المقروء يُحذف من قاعدة
  // البيانات نفسها حتى نتأكد أنه لن يظهر مرة أخرى، في حساب الأدمن
  // وحساب العامل معًا، ونسخة الدور الآخر لا تُمسّ بقراءة صاحبه.
  // v420: الحذف بالمعرف وحده — كان تطابق النص يحذف دفعة ثانية
  // بنفس المبلغ لم يقرأها أحد. شاهد المجموعة هويات شروطها الدائمة،
  // وقراءة المدير للمجموعة تقدّم لقطة تيليغرام فلا رسالة متراكمة.
  const deleteRows=(rows)=>{
    if(!rows.length)return 0;
    const identity=userIdentityOf(db,user.id);
    const scopeKey=user.role==='admin'?'admin':`u:${identity||user.id}`;
    const tomb=db.prepare('INSERT OR IGNORE INTO notification_read_keys(dedupe_key,deleted_at) VALUES(?,?)');
    for(const r of rows)if(r.dedupe_key)tomb.run(r.dedupe_key,nowIso());
    try{
      const mem=db.prepare(`INSERT OR IGNORE INTO notification_read_members(scope_key,member_key,deleted_at)
        VALUES(?,?,?)`);
      for(const r of rows)for(const m of parseJsonList(r.member_keys))mem.run(scopeKey,m,nowIso());
    }catch{/* الشاهد لا يكسر القراءة */}
    if(user.role==='admin')
      for(const r of rows)if(r.telegram_group)
        advanceTelegramGroupSnapshot(db,r.telegram_group,parseJsonList(r.telegram_member_ids));
    const q=rows.map(()=>'?').join(',');
    return db.prepare(`DELETE FROM notifications WHERE id IN (${q})`)
      .run(...rows.map((r)=>r.id)).changes;
  };
  const cols='id,dedupe_key,member_keys,telegram_group,telegram_member_ids';
  if(Array.isArray(ids)){ if(!ids.length)return 0;
    const q=ids.map(()=>'?').join(',');
    const rows=db.prepare(`SELECT ${cols} FROM notifications
      WHERE id IN (${q}) AND ${scope.sql}${hiddenSql}`)
      .all(...ids.map(Number),...scope.args,...hidden);
    return deleteRows(rows);
  }
  const rows=db.prepare(`SELECT ${cols} FROM notifications WHERE ${scope.sql}${hiddenSql}`)
    .all(...scope.args,...hidden);
  return deleteRows(rows);
}
export async function sendTelegramNotification(text,env=process.env,chatIdOverride=''){
  const token=env.TELEGRAM_BOT_TOKEN||'', chatId=String(chatIdOverride||env.TELEGRAM_CHAT_ID||'');
  if(!token)return {configured:false,sent:false,reason:'TELEGRAM_BOT_TOKEN غير مضبوط في بيئة الخادم'};
  if(!chatId)return {configured:true,sent:false,reason:'حساب تيليغرام غير مربوط بعد'};
  // القوالب HTML (عنوان عريض، هاتف/كود داخل <code> يُنسخ بضغطة).
  // إن رفض تيليغرام التنسيق (وسم مقطوع عند حد الطول مثلًا) يُعاد
  // الإرسال نصًا عاديًا بلا وسوم فلا يضيع التنبيه أبدًا بسبب شكل.
  const plain=(s)=>String(s).replace(/<\/?(?:b|i|u|s|code|pre|blockquote)>/g,'')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  // v436: قاعدة API قابلة للتجاوز للاختبار المحلي فقط؛ الافتراضي
  // تيليغرام الرسمي، وhttp لا يُقبل إلا localhost مع علم الاختبار.
  const apiBase=(()=>{const v=String(env.TELEGRAM_API_BASE_URL||'').trim().replace(/\/$/,'');
    if(/^https:\/\//.test(v))return v;
    if(env.ALLOW_PRIVATE_INTEGRATION_URLS==='1'&&/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(v))return v;
    return 'https://api.telegram.org';})();
  const send=async(body)=>{
    const r=await fetch(`${apiBase}/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),redirect:'error'});
    let payload=null; try{payload=await r.json();}catch{/* رد غير JSON */}
    return {r,payload,description:String(payload?.description||'').split(token).join('[redacted]').slice(0,300)};
  };
  try{
    const html=String(text).slice(0,3900);
    let {r,payload,description}=await send({chat_id:chatId,text:html,parse_mode:'HTML',link_preview_options:{is_disabled:true}});
    if(!r.ok&&r.status===400&&/parse|entit/i.test(description))
      ({r,payload,description}=await send({chat_id:chatId,text:plain(html).slice(0,3900),link_preview_options:{is_disabled:true}}));
    // v433: فشل عابر (شبكة/5xx/429) يُعاد حتى 3 مرات بانتظار قصير؛
    // الحظر 403 لا يُعاد. الفاشل لا يضيع بصمت.
    for(let attempt=0;attempt<3&&!r.ok&&r.status!==403&&r.status!==400;attempt++){
      await new Promise((res)=>setTimeout(res,800*(attempt+1)));
      ({r,payload,description}=await send({chat_id:chatId,text:html,parse_mode:'HTML',link_preview_options:{is_disabled:true}}));
    }
    return {configured:true,sent:r.ok&&payload?.ok!==false,status:r.status,chatId,
      blocked:r.status===403||/blocked|deactivated|chat not found/i.test(description),
      reason:r.ok?'':(description||`Telegram HTTP ${r.status}`)};
  }catch(e){return {configured:true,sent:false,chatId,reason:String(e.message||e).split(token).join('[redacted]').slice(0,300)};}
}

export function scheduleCallback(db,order,status,now=new Date()){
  ensureCrmTables(db); const st=canonical(status);
  if(CALLBACK_EXCLUDED.has(st)){
    db.prepare(`UPDATE callback_reminders SET state='cancelled',updated_at=? WHERE order_id=? AND state='pending'`).run(nowIso(),order.id);
    return null;
  }
  const hours=CALLBACK_DELAY_HOURS[st]??4;
  const due=new Date(now.getTime()+hours*3600000).toISOString();
  const assignee=order.assigned_to_id||order.worked_by_id||null;
  db.prepare(`INSERT INTO callback_reminders(order_id,assignee_id,status,due_at,state,notified_at,created_at,updated_at)
    VALUES(?,?,?,?, 'pending',NULL,?,?) ON CONFLICT(order_id) DO UPDATE SET assignee_id=excluded.assignee_id,
    status=excluded.status,due_at=excluded.due_at,state='pending',notified_at=NULL,updated_at=excluded.updated_at`)
    .run(order.id,assignee,st,due,nowIso(),nowIso());
  return db.prepare('SELECT * FROM callback_reminders WHERE order_id=?').get(order.id);
}
export function dueCallbacks(db,user=null,now=new Date()){
  ensureCrmTables(db);
  const rows=db.prepare(`SELECT c.*,o.customer_name,o.phone,o.product,o.status AS order_status
    FROM callback_reminders c JOIN orders o ON o.id=c.order_id
    WHERE c.state='pending' AND c.due_at<=? ORDER BY c.due_at`).all(now.toISOString());
  return user?.role==='confirmation'?rows.filter(r=>r.assignee_id===user.id):rows;
}

function outcomeStats(rows){let d=0,r=0;for(const x of rows){if(x.status_code==='DTR')d++;else if(['RTS','OTR','RCV','RTRN','RJCT'].includes(x.status_code))r++;}return{delivered:d,returned:r,decided:d+r,rate:d+r?d/(d+r):null};}
// v438 أرقام: مجاميع المخاطر (ملفات الهواتف + شحنات الشركة كلها)
// كانت تُحمَّل وتُجمَّع من الصفر مع كل صفحة طلبيات (15 صفحة = 15
// مسحًا كاملًا). تُخزَّن ببصمة عدّادات/أختام، وأي تغير حقيقي يبطلها.
const orderRiskCache=new WeakMap();
function orderRiskAggregates(db){
  let signature='';
  try{
    const c=db.prepare(`SELECT COUNT(*) n,COALESCE(MAX(updated_at),'') maxu,
      COALESCE(SUM(status_code='DTR'),0) d,
      COALESCE(SUM(status_code IN ('RTS','OTR','RCV','RTRN','RJCT')),0) r,
      COALESCE(SUM(LENGTH(COALESCE(recipient_mobile,''))+LENGTH(COALESCE(recipient_zone,''))
        +LENGTH(COALESCE(sheet_product_name,''))+LENGTH(COALESCE(description,''))),0) lens
      FROM company_shipments`).get();
    let pr={n:0,maxu:'',s:0};
    try{pr=db.prepare(`SELECT COUNT(*) n,COALESCE(MAX(updated_at),'') maxu,
      COALESCE(SUM(COALESCE(delivered,0)+COALESCE(returned,0)),0) s FROM phone_profiles`).get();}catch{}
    signature=[c.n,c.maxu,c.d,c.r,c.lens,pr.n,pr.maxu,pr.s].join('|');
  }catch{signature='';}
  const hit=orderRiskCache.get(db);
  if(signature&&hit?.signature===signature)return hit.data;
  let profiles=new Map(); try{profiles=new Map(db.prepare('SELECT * FROM phone_profiles').all().map(p=>[p.phone,p]));}catch{}
  let company=[]; try{company=db.prepare(`SELECT status_code,recipient_mobile,recipient_zone,sheet_product_name,description FROM company_shipments`).all();}catch{}
  const byPhone=new Map(),byRegion=new Map(),byProduct=new Map();
  const bump=(m,k,code)=>{if(!k)return;let s=m.get(k);if(!s){s={delivered:0,returned:0,decided:0,rate:null};m.set(k,s);}
    if(code==='DTR')s.delivered++;else if(['RTS','OTR','RCV','RTRN','RJCT'].includes(code))s.returned++;
    s.decided=s.delivered+s.returned;s.rate=s.decided?s.delivered/s.decided:null;};
  for(const s of company){bump(byPhone,normalizePhone(s.recipient_mobile),s.status_code);bump(byRegion,s.recipient_zone,s.status_code);bump(byProduct,s.sheet_product_name||s.description,s.status_code);}
  const data={profiles,byPhone,byRegion,byProduct};
  if(signature)orderRiskCache.set(db,{signature,data});
  return data;
}
export function attachOrderRisk(db,orders,user=null){
  if(!orders?.length)return orders;
  const {profiles,byPhone,byRegion,byProduct}=orderRiskAggregates(db);
  const emptyStats={delivered:0,returned:0,decided:0,rate:null};
  // عامل التأكيد: مجاميع الهاتف من طلبياته وحده لا من كل طلبيات الرقم
  // عند غيره. بلا user (مدير/داخلي) تبقى المجاميع العامة كما هي.
  const ownPhoneStats=new Map();
  if(user?.role==='confirmation'){
    let own=[];try{own=db.prepare(`SELECT o.phone,s.status_code FROM orders o
      LEFT JOIN shipments s ON s.order_id=o.id
      WHERE o.assigned_to_id=? OR o.worked_by_id=? OR o.confirmed_by_id=?`).all(user.id,user.id,user.id);}catch{}
    const grouped=new Map();
    for(const r of own){const ph=normalizePhone(r.phone);if(!ph)continue;
      if(!grouped.has(ph))grouped.set(ph,[]);grouped.get(ph).push(r);}
    for(const [ph,rows] of grouped)ownPhoneStats.set(ph,outcomeStats(rows));
  }
  return orders.map(o=>{
    const phone=normalizePhone(o.phone),profile=profiles.get(phone);
    const phoneStats=user?.role==='confirmation'?(ownPhoneStats.get(phone)||emptyStats)
      :profile?{delivered:profile.delivered||0,returned:profile.returned||0,decided:(profile.delivered||0)+(profile.returned||0),rate:profile.delivery_rate==null?null:profile.delivery_rate/100}:(byPhone.get(phone)||emptyStats);
    const regionStats=byRegion.get(o.wilaya||o.commune)||emptyStats;
    const productStats=byProduct.get(o.product)||emptyStats;
    const parts=[[phoneStats,.6],[regionStats,.2],[productStats,.2]].filter(([s])=>s.decided>=3&&s.rate!==null);
    const weight=parts.reduce((a,[,w])=>a+w,0);
    const delivery=weight?Math.round(parts.reduce((a,[s,w])=>a+s.rate*w,0)/weight*100):null;
    const trust=phoneStats.decided?Math.round(phoneStats.rate*100):null;
    const label=(user?.role==='confirmation'?'':profile?.flag)||(trust===null?'لا هيستوري كافٍ':trust>=80?'موثوق':trust>=50?'متوسط':'خطر');
    const unclear=!['مؤكدة','ملغاة','مرفوعة لشركة التوصيل'].includes(canonical(o.status));
    return {...o,crm_risk:{trustScore:trust,trustLabel:label,delivered:phoneStats.delivered,returned:phoneStats.returned,
      sample:phoneStats.decided,deliveryProbability:unclear?delivery:null,returnProbability:unclear&&delivery!==null?100-delivery:null,
      basis:parts.length?`هاتف ${phoneStats.decided} · منطقة ${regionStats.decided} · منتج ${productStats.decided}`:'بيانات غير كافية (يلزم 3 نتائج محسومة على الأقل في مصدر واحد)'}};
  });
}

export function financeDiscrepancies(db){
  const out=[]; const money=v=>v===null||v===undefined?null:Number(v);
  let rows=[];try{rows=db.prepare('SELECT * FROM company_shipments ORDER BY code').all();}catch{}
  const payoutByCode=new Map();try{for(const p of db.prepare('SELECT code,SUM(amount) total,COUNT(*) n FROM payout_shipments GROUP BY code').all())payoutByCode.set(p.code,p);}catch{}
  for(const s of rows){
    const add=(type,details,expected=null,actual=null)=>out.push({type,code:s.code,refNumber:s.ref_number||'',status:s.status_code,details,expected,actual,difference:expected!==null&&actual!==null?Math.round((actual-expected)*100)/100:null});
    if(s.status_code==='DTR'&&(money(s.customer_due)===null&&money(s.collected_amount)===null))add('مسلّمة بلا مال','لا مستحق ولا محصّل مسجل من الشركة');
    if(['RTS','OTR','RCV','RTRN'].includes(s.status_code)&&money(s.return_fees)===null)add('مرتجعة بلا رسم روتور','رسم الإرجاع غير مسجل من الشركة');
    const price=money(s.price),due=money(s.customer_due),fees=money(s.all_due_fees);
    if(price!==null&&due!==null&&fees!==null&&Math.abs(price-(due+fees))>1)
      add('فرق سعر/مستحق/رسوم','سعر المنتج لا يساوي المستحق + كل الرسوم المستحقة',price,due+fees);
    const components=['delivery_fees','extra_weight_fees','collection_fees','post_fees','tax'].map(k=>money(s[k]));
    if(fees!==null&&components.every(v=>v!==null)&&Math.abs(fees-components.reduce((a,b)=>a+b,0))>1)
      add('فرق بنود الرسوم','كل الرسوم المستحقة لا تساوي مجموع بنودها المسجلة',components.reduce((a,b)=>a+b,0),fees);
    if(s.paid_to_customer&&!payoutByCode.has(s.code))add('مدفوعة بلا ربط سحب','الشركة تقول مدفوعة ولا توجد في تفاصيل أي سحب');
    const linked=payoutByCode.get(s.code);
    if(linked&&due!==null&&Math.abs(linked.total-due)>1)add('فرق ربط السحب','مجموع المخصص في السحبات لا يساوي مستحق الشحنة',due,linked.total);
  }
  return out;
}

export function searchCrm(db,q,{orderIds=null,fromDay=''}={}){
  const query=String(q||'').trim(); if(!query)return{orders:[],companyShipments:[]};
  // بحث واحد يطابق كما يكتب الإنسان: الهاتف بـ09 أو 9 أو +218،
  // والعربية بلا همزات/تاء مربوطة، وكود التتبع بأي حالة أحرف.
  // LIKE وحده كان يفشل في كل ذلك فبدا البحث لا يعمل.
  const norm=(v)=>arabicDigitsToWestern(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[\u064b-\u065f\u0670\u0640]/g,'')
    .replace(/[إأآٱ]/g,'ا').replace(/ؤ/g,'و').replace(/ئ/g,'ي')
    .replace(/ة/g,'ه').replace(/ى/g,'ي')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
  const digitsOf=(v)=>arabicDigitsToWestern(v).replace(/\.0+$/,'').replace(/\D/g,'');
  // 00218/+218/218/09/9 وأرقام عربية كلها قلب هاتف واحد بلا بادئة
  const phoneCore=(v)=>{let d=digitsOf(v);
    if(d.startsWith('00218'))d=d.slice(5);
    else if(d.startsWith('218')&&d.length>10)d=d.slice(3);
    return d.replace(/^0+/,'');};
  const nq=norm(query), dq=digitsOf(query), core=phoneCore(query);
  const hit=(...vals)=>{
    const text=norm(vals.filter(Boolean).join(' '));
    if(nq&&text.includes(nq))return true;
    if(core.length>=3&&vals.some((v)=>phoneCore(v).includes(core)))return true;
    if(dq&&vals.some((v)=>digitsOf(v).includes(dq)))return true;
    return false;
  };
  const idQuery=arabicDigitsToWestern(query).replace(/^#/,'');
  const allOrders=db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  let orders=allOrders
    .filter((o)=>!orderIds||orderIds.has(o.id))
    .filter((o)=>!fromDay||String(o.day||String(o.created_at||'').slice(0,10))>=fromDay)
    .filter((o)=>String(o.id)===idQuery
      ||hit(o.customer_name,o.phone,o.product,o.status,o.wilaya,o.commune,o.subzone_name,o.notes,o.order_notes,o.variant))
  ;
  const ordersTotal=orders.length; orders=orders.slice(0,100);
  const localCodeOrder=new Map();
  try{for(const r of db.prepare('SELECT order_id,code FROM shipments').all())
    if(r.code&&r.order_id)localCodeOrder.set(String(r.code).toUpperCase(),Number(r.order_id));}catch{}
  const productMatch=(a,b)=>{const x=norm(a),y=norm(b);
    return !!x&&!!y&&(x===y||(Math.min(x.length,y.length)>=4&&(x.includes(y)||y.includes(x))));};
  const linkedOrderId=(s)=>{
    const refId=Number(/^ORD-([1-9]\d*)$/.exec(String(s.ref_number||''))?.[1]||0);
    if(refId)return refId;
    const localId=localCodeOrder.get(String(s.code||'').toUpperCase());
    if(localId)return localId;
    const coreS=phoneCore(s.recipient_mobile);
    if(coreS.length<9)return 0;
    const candidates=allOrders.filter((o)=>phoneCore(o.phone)===coreS
      &&productMatch(o.product,s.sheet_product_name||s.description));
    return candidates.length===1?candidates[0].id:0;
  };
  let scopedCodes=null;
  if(orderIds){scopedCodes=new Set();try{
    for(const r of db.prepare('SELECT order_id,code FROM shipments').all())
      if(orderIds.has(r.order_id)&&r.code)scopedCodes.add(r.code);}catch{}}
  let company=[];try{company=db.prepare(`SELECT code,ref_number,status_code,status_name,recipient_name,recipient_mobile,recipient_zone,recipient_subzone,sheet_product_name,description,company_created_at,updated_at
    FROM company_shipments ORDER BY updated_at DESC`).all()
    .filter((x)=>!orderIds||orderIds.has(Number(/^ORD-([1-9]\d*)$/.exec(String(x.ref_number||''))?.[1] || 0))||scopedCodes.has(x.code)||orderIds.has(linkedOrderId(x)))
    .filter((x)=>hit(x.code,x.ref_number,x.recipient_name,x.recipient_mobile,x.recipient_zone,x.recipient_subzone,x.sheet_product_name,x.description,x.status_name,x.status_code));
  }catch{}
  const companyTotal=company.length; company=company.slice(0,100);
  const byId=new Map(orders.map(o=>[o.id,o]));
  // نفس الطلب حرفيًا نتيجة واحدة سطر واحد: شحنة الشركة المربوطة
  // بطلبية (مرجع ORD، أو كود شحنة محلية، أو هاتف+منتج وحيد لا لبس
  // فيه للشحنة اليدوية بلا مرجع) تندمج في سطر طلبيتها بكودها وحالة
  // الشركة، ولا تظهر سطرًا ثانيًا. عند اللبس تبقى منفصلة.
  const seenCodes=new Set();
  const standalone=[];
  for(const s of company){
    const codeKey=String(s.code||'').toUpperCase();
    if(codeKey&&seenCodes.has(codeKey))continue;
    if(codeKey)seenCodes.add(codeKey);
    const id=linkedOrderId(s);
    if(id&&(!orderIds||orderIds.has(id))){
      let o=byId.get(id);
      if(!o){o=allOrders.find((x)=>x.id===id);if(o)byId.set(id,o);}
      if(o){
        if(!o.code)o.code=s.code;
        if(!o.tracking_code)o.tracking_code=s.code;
        if(!o.carrier_status_name)o.carrier_status_name=s.status_name||s.status_code||'';
        if(!o.carrier_status_code)o.carrier_status_code=s.status_code||'';
        continue;
      }
    }
    if(id&&orderIds&&!orderIds.has(id))continue;
    standalone.push(s);
  }
  let all=[...byId.values()]; let result=all.slice(0,100);
  return {orders:result,companyShipments:standalone,
    totals:{orders:Math.max(ordersTotal,all.length),company:companyTotal},
    truncated:ordersTotal>100||all.length>100||companyTotal>100};
}

function automationLog(db,ruleKey,entity,entityId,action,details,dedupeKey){
  const info=db.prepare(`INSERT OR IGNORE INTO automation_runs(rule_key,entity,entity_id,action,details,dedupe_key,created_at) VALUES(?,?,?,?,?,?,?)`)
    .run(ruleKey,entity,String(entityId),action,details,dedupeKey,nowIso());
  return info.changes>0;
}
export function runAutomations(db,{now=new Date(),inventory=[]}={}){
  ensureCrmTables(db);const rules=ruleMap(db),actions=[];
  const enabled=k=>rules.get(k)?.enabled, cfg=k=>rules.get(k)?.config||{};
  if(enabled('callback_due')){
    for(const c of dueCallbacks(db,null,now)){
      const key=`callback:${c.id}:${c.due_at}`;
      if(createNotificationBothRoles(db,{workerIds:c.assignee_id?[c.assignee_id]:null,type:'callback_due',title:'حان وقت إعادة الاتصال',
        body:`طلبية #${c.order_id} · ${c.customer_name||''} · ${c.phone||''} · ${c.status}`,url:'/orders',entity:'order',entityId:c.order_id,dedupeKey:key}).created){
        db.prepare('UPDATE callback_reminders SET notified_at=?,updated_at=? WHERE id=?').run(nowIso(),nowIso(),c.id);
        automationLog(db,'callback_due','order',c.order_id,'تنبيه إعادة اتصال',c.status,key);actions.push({rule:'callback_due',orderId:c.order_id});
      }
    }
  }
  if(enabled('no_answer_postpone')){
    const attempts=Number(cfg('no_answer_postpone').attempts)||3;
    const rows=db.prepare(`SELECT * FROM orders WHERE COALESCE(hidden_from_table,0)=0 AND status IN ('لم يتم الرد','مغلق','خارج التغطية','خارج الخدمة')`).all()
      .filter(o=>{const n=Number(String(o.calls||'').match(/\d+/)?.[0]||0);return n>=attempts;});
    for(const o of rows){
      // قاعدة ثابتة: لا مسار تلقائي يغيّر حالة طلبية أبدًا. الأتمتة
      // تنبّه المسؤول فقط، والحالة لا تتغير إلا بفعل عضو مخوّل.
      const key=`no-answer:${o.id}:${o.calls}:${o.updated_at}`;
      if(automationLog(db,'no_answer_postpone','order',o.id,'تنبيه عدم رد بلا تغيير حالة',`${attempts} محاولات`,key)){
        createNotificationBothRoles(db,{workerIds:[o.assigned_to_id,o.worked_by_id].filter(Boolean),type:'no_answer',
          title:'طلبية بلا رد تحتاج قرارك',body:`طلبية #${o.id} · ${o.customer_name||''} · ${o.phone||''} · ${o.calls||''} — حالتها كما هي (${o.status})`,
          url:'/orders',entity:'order',entityId:o.id,dedupeKey:key+':notify'});
        actions.push({rule:'no_answer_postpone',orderId:o.id});
      }
    }
  }
  if(enabled('confirmed_no_upload')){
    const hours=Number(cfg('confirmed_no_upload').hours)||24,cutoff=new Date(now-hours*3600000).toISOString();
    const rows=db.prepare(`SELECT o.* FROM orders o WHERE o.status='مؤكدة' AND COALESCE(o.hidden_from_table,0)=0
      AND COALESCE(o.confirmed_at,o.created_at)<? AND NOT EXISTS(SELECT 1 FROM shipments s WHERE s.order_id=o.id AND COALESCE(s.status_code,'')<>'RJCT')
      AND NOT EXISTS(SELECT 1 FROM company_shipments cs WHERE cs.ref_number='ORD-'||o.id AND COALESCE(cs.status_code,'')<>'RJCT')`).all(cutoff);
    for(const o of rows){const key=`confirmed-no-upload:${o.id}:${String(o.confirmed_at||o.created_at).slice(0,10)}`;
      if(createNotificationBothRoles(db,{workerIds:[o.assigned_to_id,o.worked_by_id,o.confirmed_by_id].filter(Boolean),type:'confirmed_no_upload',title:'مؤكدة بلا رفع',body:`طلبية #${o.id} مؤكدة منذ أكثر من ${hours} ساعة ولم تُرفع`,url:'/orders',entity:'order',entityId:o.id,dedupeKey:key}).created){
        automationLog(db,'confirmed_no_upload','order',o.id,'تنبيه مؤكدة بلا رفع',`${hours} ساعة`,key);actions.push({rule:'confirmed_no_upload',orderId:o.id});}}
  }
  if(enabled('stuck_shipment_task')){
    const hours=Number(cfg('stuck_shipment_task').hours)||48,attempts=Number(cfg('stuck_shipment_task').attempts)||3;
    const cutoff=new Date(now-hours*3600000).toISOString();
    let rows=[];try{rows=db.prepare(`SELECT cs.*,o.id AS order_id,o.assigned_to_id,o.customer_name,o.phone FROM company_shipments cs
      LEFT JOIN orders o ON cs.ref_number='ORD-'||o.id
      WHERE cs.status_code IN ('PKR','PKM','PKH','PKD','RITS','PRP','PRPD','BMT','BMR','STD','OTD','OFD','DEX','HTR')
      AND (COALESCE(cs.company_updated_at,cs.updated_at)<? OR COALESCE(cs.attempts,0)>=?)`).all(cutoff,attempts);}catch{}
    for(const s of rows){const key=`stuck:${s.code}:${s.status_code}:${String(s.company_updated_at||s.updated_at||'').slice(0,10)}`;
      if(automationLog(db,'stuck_shipment_task','shipment',s.code,'إنشاء مهمة متابعة طرد متعثر',`${s.status_name||s.status_code} · محاولات ${s.attempts||0}`,key)){
        db.prepare(`INSERT INTO crm_tasks(title,type,status,due_at,assignee_id,assignee_name,order_id,phone,customer_name,note,created_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(`متابعة طرد متعثر ${s.code}`,'متابعة توصيل','مفتوحة',nowIso(),s.assigned_to_id||null,'',s.order_id||null,s.phone||s.recipient_mobile||'',s.customer_name||s.recipient_name||'',s.company_notes||'','النظام',nowIso(),nowIso());
        createNotificationBothRoles(db,{workerIds:s.assigned_to_id?[s.assigned_to_id]:null,type:'stuck_shipment',title:'طرد متعثر يحتاج متابعة',body:`${s.code} · ${s.status_name||s.status_code}`,url:'/shipments',entity:'shipment',entityId:s.code,dedupeKey:key+':notify'});
        actions.push({rule:'stuck_shipment_task',code:s.code});}}
  }
  if(enabled('low_stock')){
    const threshold=Number(cfg('low_stock').remaining);const limit=Number.isFinite(threshold)?threshold:1;
    for(const p of inventory||[]){
      const variants=p.variants?.length?p.variants:[p];
      for(const v of variants){const remaining=v.inventory?.remaining??v.remaining;if(remaining===null||remaining===undefined||remaining>limit)continue;
        const label=`${p.sheet_name||p.name||''}${v.variant_name?' · '+v.variant_name:''}${v.sku?' · SKU '+v.sku:''}`;
        const key=`low-stock:${v.sku||p.id||label}:${remaining}:${now.toISOString().slice(0,10)}`;
        if(createNotification(db,{role:'admin',type:'low_stock',title:remaining===0?'المخزون صفر — الرفع موقوف':'المخزون قرب النفاد',body:`${label}: باقي ${remaining} قطعة`,url:'/inventory',entity:'product',entityId:v.sku||p.id||label,dedupeKey:key}).created){
          automationLog(db,'low_stock','product',v.sku||p.id||label,'تنبيه مخزون',label,key);actions.push({rule:'low_stock',product:label,remaining});}}
    }
  }
  if(enabled('stale_worker')){
    const hours=Number(cfg('stale_worker').hours)||24,cutoff=new Date(now-hours*3600000).toISOString();
    const workers=db.prepare(`SELECT u.* FROM users u WHERE u.role='confirmation' AND u.active=1 AND (u.workspace_id IS NULL OR u.workspace_id=1)
      AND COALESCE(u.last_seen_at,'')<>'' AND u.last_seen_at<?
      AND EXISTS(SELECT 1 FROM orders o WHERE o.assigned_to_id=u.id AND COALESCE(o.hidden_from_table,0)=0
        AND o.status NOT LIKE '%ملغ%' AND o.status<>'مرفوعة لشركة التوصيل')`).all(cutoff);
    for(const w of workers){const key=`stale-worker:${w.id}:${now.toISOString().slice(0,10)}`;
      if(automationLog(db,'stale_worker','user',w.id,'إعادة توزيع طلبات عامل متوقف',`${displayName(w)} (${personCodeFor(w)}) بلا نشاط منذ ${hours} ساعة`,key)){
        const r=redistributeWorkerOrders(db,w.id);
        createNotification(db,{role:'admin',type:'stale_worker',title:'عامل متوقف أُعيد توزيع طلباته',body:`${displayName(w)}: أُعيدت قسمة ${r.reassigned} وبقيت ${r.unassigned} بلا إسناد`,url:'/members',entity:'user',entityId:w.id,dedupeKey:key+':notify'});
        actions.push({rule:'stale_worker',workerId:w.id,...r});}}
  }
  return {actions,count:actions.length,ranAt:now.toISOString()};
}
export function notifyCourierNote(db,{code,note,order=null}){
  if(!note)return{created:false};
  // ملاحظة الساعي معلومة من شركة التوصيل تظهر إشعارًا وبوب أب
  // جانبيًا بمعلومات الطلب، لا قاعدة أتمتة بمفتاح.
  ensureCrmTables(db);
  // v420: بصمة كاملة للنص — أول 80 حرفًا كانت تدمج ملاحظتين
  // مختلفتين بنفس البداية في إشعار واحد وتضيع الثانية.
  const key=`courier-note:${code}:${createHash('sha256').update(String(note)).digest('hex')}`;
  const r=createNotificationBothRoles(db,{workerIds:[order?.assigned_to_id,order?.worked_by_id].filter(Boolean),type:'courier_note',title:'ملاحظة ساعي جديدة',
    body:`${code}: ${String(note).slice(0,300)}`,url:'/shipments',entity:'shipment',entityId:code,dedupeKey:key});
  return {...r,dedupeKey:key};
}
