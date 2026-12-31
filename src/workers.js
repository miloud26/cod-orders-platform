import { nowIso, getSetting, setSetting, addEvent, normalizeStoredDay } from './db.js';
// «لم يتم التأكيد» و«غير مؤكدة» و«مؤكدة ثم ملغاة» ليست مؤكدة رغم
// احتوائها كلمة التأكيد: النفي والإلغاء يسبقان أي عدّ مؤكدة/أرباح.
const normStatusText = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
const isConfirmedStatus = (st) => {
  const x = normStatusText(st);
  if (!x || x.includes('ملغ') || x.includes('الغاء')) return false;
  if (['مرفوعه لشركه التوصيل','مرفوعه','تم رفعها','تم الرفع','تم الرفع الي شركه التوصيل يدويا','تم التسليم','مسلمه'].includes(x)) return true;
  if (/(^| )(غير|ليس|ليست|لم|لن|لا|بدون|بانتظار|في انتظار|قيد|يحتاج|اعاده)( |$)/.test(x)) return false;
  if (/(^| )(not|unconfirmed|pending|awaiting|waiting|later)( |$)/.test(x)) return false;
  return x.includes('موكد') || x.includes('تاكيد') || /(^| )اكد( |$)/.test(x) || /(^| )confirm(ed|ation)?( |$)/.test(x);
};
export const isCancelledStatusText = (st) => {
  const x = normStatusText(st);
  if (!x || /(^| )(غير|ليس|ليست|لم|لا|not|never)( |$)/.test(x)) return false;
  if (x.startsWith('طلب الغاء') || x.startsWith('طلب الالغاء')) return false;
  return x.includes('ملغ') || x.includes('الغاء') || /(^| )cancel/.test(x);
};

// أرقام عربية مشرقية/مغربية (٠٩…/۰۹…) وبادئات ليبيا (+218/00218/218)
// وصيغة الشيت العشرية (913260203.0) كلها رقم واحد بصيغة 09xxxxxxxx.
export const arabicDigitsToWestern = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
export const normalizePhone = (v) => {
  let d = arabicDigitsToWestern(v).trim().replace(/\.0+$/, '').replace(/\D/g, '');
  if (d.startsWith('00218')) d = d.slice(5);
  else if (d.startsWith('218') && d.length > 10) d = d.slice(3);
  d = d.replace(/^0+/, '');
  if (d.length === 9 && d.startsWith('9')) return '0' + d;
  return d;
};
// معرف خاص ثابت لكل مدير/عامل تأكيد يُحفظ في قاعدة البيانات ولا يتغير
// بتغير الدور أو اسم المستخدم أو الاسم الكامل. عامل التأكيد القديم يحتفظ
// بمعرفه CONF كما هو، والمدير ADM، والحساب القديم بدور آخر USER مؤقتًا.
export function personCodeFor(row) {
  if (row.person_code) return row.person_code;
  if (row.worker_code) return row.worker_code;
  const prefix = row.role === 'admin' ? 'ADM' : row.role === 'confirmation' ? 'CONF' : 'USER';
  return `${prefix}-${String(row.id).padStart(3, '0')}`;
}
export function ensurePersonCodes(db) {
  // v436: بلا ناقص لا عمل؛ الاستعلام الكامل عند كل طلب كان هدرًا.
  const missing = db.prepare(`SELECT COUNT(*) n FROM users
    WHERE (workspace_id IS NULL OR workspace_id=1)
      AND (COALESCE(person_code,'')=''
        OR (role='confirmation' AND COALESCE(worker_code,'')<>COALESCE(person_code,'')))`).get()?.n;
  if (!missing) return;
  const rows = db.prepare('SELECT id, role, worker_code, person_code FROM users WHERE workspace_id IS NULL OR workspace_id=1 ORDER BY id').all();
  const taken = new Set(rows.flatMap((r) => [r.person_code, r.worker_code]).filter(Boolean));
  for (const r of rows) {
    let code = personCodeFor(r);
    if (!r.person_code && taken.has(code)) code = `${code}-${r.id}`;
    taken.add(code);
    if (!r.person_code) db.prepare('UPDATE users SET person_code=? WHERE id=?').run(code, r.id);
    if (r.role === 'confirmation' && r.worker_code !== code)
      db.prepare('UPDATE users SET worker_code=? WHERE id=?').run(code, r.id);
  }
}
export const ensureWorkerCodes = ensurePersonCodes;
export const displayName = (row) => String(row?.full_name || row?.fullName || '').trim()
  || `حساب بلا اسم كامل${row?.person_code || row?.personCode || row?.worker_code ? ' (' + (row.person_code || row.personCode || row.worker_code) + ')' : ''}`;
export const publicPerson = (row) => row ? { ...row, fullName: row.full_name || row.fullName || '',
  personCode: row.person_code || row.personCode || row.worker_code || '', displayName: displayName(row) } : row;
const workerColsEnsuredFor = new WeakSet();
export const activeWorkers = (db) => {
  ensureWorkerCodes(db);
  if (!workerColsEnsuredFor.has(db)) {
    const cols=new Set(db.prepare('PRAGMA table_info(users)').all().map(c=>c.name));
    if(!cols.has('daily_cap'))db.exec("ALTER TABLE users ADD COLUMN daily_cap INTEGER");
    if(!cols.has('assigned_products'))db.exec("ALTER TABLE users ADD COLUMN assigned_products TEXT NOT NULL DEFAULT '[]'");
    workerColsEnsuredFor.add(db); }
  return db.prepare(`SELECT id, username, full_name, person_code, worker_code, product_assignment_enabled, assigned_product, assigned_products, daily_cap
    FROM users WHERE role='confirmation' AND active=1 AND (workspace_id IS NULL OR workspace_id=1) ORDER BY id`).all();
};
export const workerProducts=(w)=>{let list=[];try{list=JSON.parse(w.assigned_products||'[]')}catch{} if(!Array.isArray(list))list=[]; if(w.assigned_product&&!list.includes(w.assigned_product))list.push(w.assigned_product); return list.filter(Boolean);};
// تخصص المنتجات لا يُقبل إلا من كتالوج المنتجات المسجلة (products.sheet_name)
// حرفيًا بعد تطبيع المسافات/الهمزات: منتج مخترع أو محذوف من الكتالوج لا
// يجعل العامل متخصصًا ولا يحرمه من الإسناد العام.
const productKey = (v) => normStatusText(v);
export function catalogProductNames(db) {
  try { return db.prepare('SELECT sheet_name FROM products').all().map((r) => r.sheet_name).filter(Boolean); }
  catch { return []; }
}
export function validateWorkerProducts(db, products) {
  const catalog = new Map(catalogProductNames(db).map((name) => [productKey(name), name]));
  const valid = [], invalid = [];
  for (const p of [...new Set((products || []).map((x) => String(x || '').trim()).filter(Boolean))]) {
    const hit = catalog.get(productKey(p));
    if (hit) { if (!valid.includes(hit)) valid.push(hit); } else invalid.push(p);
  }
  return { valid, invalid };
}
export const validWorkerProducts = (db, w) => validateWorkerProducts(db, workerProducts(w)).valid;
const algiersDayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Algiers',year:'numeric',month:'2-digit',day:'2-digit'});
// v452: datetime مستحيل تقويميًا («2026-02-31T…Z») يُرفض ولا
// يدوّره Date ليوم آخر، فيسقط الحساب لبديله السليم.
export const algiersDay=(value=new Date())=>{if(typeof value==='string'){const raw=value.trim();const isoDay=/^(\d{4}-\d{2}-\d{2})(?=[T ])/.exec(raw);if(isoDay&&normalizeStoredDay(isoDay[1])!==isoDay[1])return'';if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return normalizeStoredDay(raw);}const d=value instanceof Date?value:new Date(value);return Number.isNaN(d.getTime())?'':algiersDayFmt.format(d);};
function assignedToday(db,workerId,now=new Date()){
  // assigned_at مخزن ISO بتوقيت UTC، وحدّ اليوم بتوقيت الجزائر:
  // نحوّل كل لحظة إسناد ليومها الجزائري بدل قصّ تاريخ UTC.
  const day=algiersDay(now);
  return db.prepare("SELECT assigned_at FROM orders WHERE assigned_to_id=? AND COALESCE(assigned_at,'')<>''").all(workerId)
    .filter((r)=>algiersDay(r.assigned_at)===day).length;
}
function nextRoundRobin(db, key, workers) {
  if (!workers.length) return null;
  let cursor = Number(getSetting(db, key) || 0);
  for(let i=0;i<workers.length;i++){
    const worker = workers[((cursor % workers.length) + workers.length) % workers.length]; cursor++;
    // null/فارغ وحده بلا سقف؛ 0 الصريح سقف فعلي صفر: لا إسناد جديد اليوم.
    const rawCap = worker.daily_cap;
    const cap = rawCap === null || rawCap === undefined || rawCap === '' ? null : Number(rawCap);
    if(cap===null||!Number.isFinite(cap)||assignedToday(db,worker.id)<Math.max(0,cap)){setSetting(db,key,String(cursor));return worker;}
  }
  setSetting(db,key,String(cursor)); return null;
}
export function assignOrder(db, order, { sourcePrefix = '', fromWorker = null, workers: givenWorkers = null } = {}) {
  if (!order || order.assigned_to_id) return order?.assigned_to_id || null;
  const workers = givenWorkers || activeWorkers(db);
  if (!workers.length) return null;
  const validProductsOf = (w) => workerProducts(w).map((p) => productKey(p)).filter(Boolean);
  // منتج تخصص غير موجود في الكتالوج (مخترع/محذوف) لا يحرم العامل من
  // الإسناد العام: الاستبعاد من العام فقط لمن له منتج حقيقي في الكتالوج.
  let catalogKeys = new Set();
  try { catalogKeys = new Set(db.prepare('SELECT name FROM products').all().map((r) => productKey(r.name)).filter(Boolean)); } catch { /* بلا كتالوج */ }
  const hasRealSpecialty = (w) => w.product_assignment_enabled && validProductsOf(w).some((k) => catalogKeys.has(k));
  const orderProduct = productKey(order.product);
  const dedicated = orderProduct ? workers.filter((w) => w.product_assignment_enabled
    && validProductsOf(w).includes(orderProduct)) : [];
  const generalWorkers = () => workers.filter((w) => !hasRealSpecialty(w));
  let worker = null, source = '';
  if (dedicated.length) {
    worker = nextRoundRobin(db, `assignCursorProduct:${orderProduct}`, dedicated);
    source = 'product';
    if (!worker) {
      // كل المتخصصين بلغوا سقفهم اليومي (ومنهم سقف 0): تسقط الطلبية
      // للعامين بالدوران بدل بقائها بلا إسناد.
      worker = nextRoundRobin(db, 'assignCursorGeneral', generalWorkers());
      source = 'product-fallback-general';
    }
  } else {
    worker = nextRoundRobin(db, 'assignCursorGeneral', generalWorkers());
    source = 'round-robin';
  }
  if (!worker) return null;
  const info = db.prepare('UPDATE orders SET assigned_to_id=?, assigned_at=?, assignment_source=? WHERE id=? AND assigned_to_id IS NULL')
    .run(worker.id, nowIso(), sourcePrefix + source, order.id);
  if (info.changes) {
    try { addEvent(db, order.id, { type: 'assignment',
      from: fromWorker ? `${displayName(fromWorker)} (${personCodeFor(fromWorker)})` : 'غير مسندة',
      to: `${displayName(worker)} (${personCodeFor(worker)})`, source: 'system', actor: 'النظام',
      note: sourcePrefix + source }); } catch { /* الإسناد لا يكسره سجل الهيستوري */ }
  }
  return worker.id;
}
const isWorkableOrder = (o) => {
  const x = normStatusText(o.status);
  return !o.hidden_from_table && !isCancelledStatusText(o.status)
    && !['مرفوعه لشركه التوصيل', 'مرفوعه', 'تم رفعها', 'تم الرفع',
      'مسلمه', 'تم التسليم', 'مرتجعه', 'تم الارجاع'].includes(x)
    && !((x.includes('رفع') || x.includes('مرفوع')) && x.includes('يدوي'));
};
export function assignUnassignedOrders(db) {
  // فحص رخيص أولًا: bootstrap المتكرر لا يعيد مسح الإسناد بلا حاجة.
  const needsWork = db.prepare(`SELECT EXISTS(
      SELECT 1 FROM orders o LEFT JOIN users u ON u.id=o.assigned_to_id
      WHERE o.assigned_to_id IS NULL
         OR (u.id IS NULL OR u.active <> 1 OR (u.role <> 'confirmation' AND u.role <> 'admin'))) AS n`).get()?.n;
  if (!needsWork) return 0;
  // أي إسناد قديم لعامل معطّل/محذوف/لم يعد عامل تأكيد يُعاد توجيهه
  // وحده أولًا، فلا تبقى طلبية قابلة للعمل عالقة عند من لا يعمل.
  const redistributed = redistributeInactiveWorkerOrders(db).reassigned;
  // v431: العمال يُجلبون مرة واحدة لا لكل طلبية، وبلا عمال لا مسح،
  // والإسناد الجماعي في معاملة واحدة.
  const workers = activeWorkers(db);
  if (!workers.length) return redistributed;
  const rows = db.prepare(`SELECT o.* FROM orders o
    WHERE o.assigned_to_id IS NULL
      AND COALESCE(o.hidden_from_table,0)=0
      AND NOT EXISTS (SELECT 1 FROM shipments s WHERE s.order_id=o.id
        AND COALESCE(s.status_code,'')<>'RJCT')
      AND NOT EXISTS (SELECT 1 FROM company_shipments cs
        WHERE cs.ref_number='ORD-'||o.id AND COALESCE(cs.status_code,'')<>'RJCT')
    ORDER BY o.id ASC`).all().filter(isWorkableOrder);
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const o of rows) if (assignOrder(db, o, { workers })) n++;
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; }
  return n + redistributed;
}
// تعطيل عامل التأكيد (مرض/إيقاف عن العمل): طلبياته غير المنجزة القابلة
// للعمل وحدها تُعاد قسمتها على العمال النشطين الآخرين بنفس القواعد
// (منتج واحد فقط أولًا، ثم الدوري العام). لا تُمسّ الحالات ولا عمله
// السابق worked/confirmed ولا أرباحه، والمرفوعة/الملغاة/المخفية تبقى
// باسمه. بلا عامل نشط آخر تبقى الطلبية بلا إسناد حتى يفعَّل عامل.
export function redistributeWorkerOrders(db, workerId) {
  const rows = db.prepare(`SELECT o.* FROM orders o
    WHERE o.assigned_to_id = ?
      AND COALESCE(o.hidden_from_table, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id
        AND COALESCE(s.status_code,'')<>'RJCT')
      AND NOT EXISTS (SELECT 1 FROM company_shipments cs
        WHERE cs.ref_number = 'ORD-' || o.id
          AND COALESCE(cs.status_code,'')<>'RJCT')
    ORDER BY o.id ASC`).all(workerId).filter(isWorkableOrder);
  let reassigned = 0;
  const byWorker = {};
  db.exec('BEGIN');
  try {
    const clear = db.prepare('UPDATE orders SET assigned_to_id=NULL, assigned_at=NULL, assignment_source=? WHERE id=? AND assigned_to_id=?');
    const fromWorker = db.prepare('SELECT id, username, full_name, person_code, worker_code, role FROM users WHERE id=?').get(workerId);
    for (const o of rows) {
      clear.run('', o.id, workerId);
      const to = assignOrder(db, { ...o, assigned_to_id: null }, { sourcePrefix: 'redistributed-', fromWorker });
      if (to) { reassigned++; byWorker[to] = (byWorker[to] || 0) + 1; }
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة مفتوحة */ } throw e; }
  return { total: rows.length, reassigned, unassigned: rows.length - reassigned, byWorker };
}
export function redistributeInactiveWorkerOrders(db) {
  const stale = db.prepare(`SELECT DISTINCT o.assigned_to_id AS id FROM orders o
    LEFT JOIN users u ON u.id = o.assigned_to_id
    WHERE o.assigned_to_id IS NOT NULL
      AND (u.id IS NULL OR u.active <> 1 OR (u.role <> 'confirmation' AND u.role <> 'admin'))`).all();
  const out = { total: 0, reassigned: 0, unassigned: 0, byWorker: {} };
  for (const { id } of stale) {
    const r = redistributeWorkerOrders(db, id);
    out.total += r.total; out.reassigned += r.reassigned; out.unassigned += r.unassigned;
    for (const [to, n] of Object.entries(r.byWorker)) out.byWorker[to] = (out.byWorker[to] || 0) + n;
  }
  return out;
}
export const orderBelongsToWorker = (o, userId) =>
  [o.assigned_to_id, o.worked_by_id, o.confirmed_by_id].some((x) => Number(x) === Number(userId));
// الكتابة للمسندة إليه حاليًا فقط: بعد إعادة الإسناد يبقى السابق
// صاحب تاريخ/أرباح لا صاحب تعديل/رفع. بلا مسند، العامل الذي عملها يبقى.
export const orderWritableByWorker = (o, userId) =>
  Number(o.assigned_to_id) === Number(userId)
  || (!o.assigned_to_id && orderBelongsToWorker(o, userId));
export function markWorked(db, orderId, user, status = '', confirmTransition = false) {
  if (!user || user.role !== 'confirmation') return;
  // نسبة التأكيد عند انتقال فعلي من غير مؤكدة إلى مؤكدة فقط: لمسة
  // ملاحظات على مؤكدة من الشيت/المدير لا تسرق confirmed_by/الأرباح.
  if (confirmTransition && isConfirmedStatus(status))
    // أول مؤكِّد يبقى صاحب التأكيد/الأرباح: عامل آخر يلمس الطلبية
    // لاحقًا لا يسرق confirmed_by ولا تُحسب المسلمة لعاملين.
    db.prepare(`UPDATE orders SET worked_by_id=?, worked_at=?,
      confirmed_by_id=COALESCE(confirmed_by_id,?), confirmed_at=COALESCE(confirmed_at,?) WHERE id=?`)
      .run(user.id, nowIso(), user.id, nowIso(), orderId);
  // v433: لمسة ملاحظة بعد إعادة الإسناد لا تسرق worked_by/الأرباح؛
  // أول عامل عليها يبقى، والمؤكِّد صاحب الأرباح أصلًا.
  else db.prepare(`UPDATE orders SET worked_by_id=COALESCE(worked_by_id,?),
    worked_at=CASE WHEN worked_by_id IS NULL THEN ? ELSE worked_at END WHERE id=?`)
    .run(user.id, nowIso(), orderId);
}

// إعادة تعيين حساب عامل التأكيد: خط بداية جديد في قاعدة البيانات لحساب
// أرباحه وإحصائياته من لحظة التفعيل، دون حذف أي طلبية أو عملية أو مفاهمة.
export function latestWorkerReset(db, workerId) {
  try { return db.prepare('SELECT * FROM worker_account_resets WHERE user_id=? ORDER BY reset_at DESC, id DESC LIMIT 1').get(workerId) || null; }
  catch { return null; }
}
export function resetWorkerAccount(db, workerId, actor = null) {
  ensurePersonCodes(db);
  const worker = db.prepare("SELECT id, username, full_name, person_code, worker_code, role FROM users WHERE id=?").get(workerId);
  if (!worker || worker.role !== 'confirmation') return null;
  const at = nowIso();
  const actorCode = actor?.person_code || actor?.personCode || actor?.worker_code || '';
  const actorName = String(actor?.full_name || actor?.fullName || '').trim()
    || (actor?.id ? `حساب بلا اسم كامل${actorCode ? ' (' + actorCode + ')' : ''}` : '');
  const info = db.prepare(`INSERT INTO worker_account_resets(user_id,user_code,user_name,reset_at,reset_by_id,reset_by_code,reset_by_name)
    VALUES(?,?,?,?,?,?,?)`).run(worker.id, personCodeFor(worker), displayName(worker), at,
    actor?.id || null, actorCode, actorName);
  return { id: Number(info.lastInsertRowid), userId: worker.id, userCode: personCodeFor(worker),
    userName: displayName(worker), resetAt: at };
}
// نسبة كل الطلبات المستلمة/المؤكدة الحالية إلى CONF-004 مرة واحدة عند
// أول إقلاع يوجد فيه هذا العامل (طلب ميلود 2026-12-25): تُنسب باسمه
// الكامل ومعرفه في الحساب، دون تغيير حالات الطلبات أو مبالغها. إن لم
// يوجد العامل لا يُخترع ولا يُضبط شاهد الإتمام، فتُعاد المحاولة عند
// الإقلاع التالي.
export const CONF004_ATTRIBUTION_KEY = 'attributeReceivedToConf00420261225';
export function attributeReceivedOrdersToConf004(db) {
  if (getSetting(db, CONF004_ATTRIBUTION_KEY)) return { done: true, already: true, count: 0 };
  ensurePersonCodes(db);
  const worker = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='confirmation' AND (person_code='CONF-004' OR worker_code='CONF-004') ORDER BY id LIMIT 1`).get();
  if (!worker) return { done: false, found: false, count: 0 };
  const deliveredIds = new Set();
  for (const r of db.prepare("SELECT order_id FROM shipments WHERE status_code='DTR'").all()) deliveredIds.add(r.order_id);
  try { for (const r of db.prepare("SELECT ref_number FROM company_shipments WHERE status_code='DTR' AND ref_number LIKE 'ORD-%'").all()) {
    const id = Number(/^ORD-([1-9]\d*)$/.exec(String(r.ref_number))?.[1] || 0); if (id) deliveredIds.add(id); } } catch { /* لا جدول شركة */ }
  const orders = db.prepare('SELECT id, status, day, created_at, updated_at, confirmed_at, assigned_at FROM orders ORDER BY id').all()
    .filter((o) => isConfirmedStatus(o.status) || deliveredIds.has(o.id));
  const upd = db.prepare(`UPDATE orders SET assigned_to_id=?, assigned_at=COALESCE(assigned_at,?),
    assignment_source='conf-004-attribution', worked_by_id=?, worked_at=COALESCE(worked_at,?),
    confirmed_by_id=?, confirmed_at=COALESCE(confirmed_at,?) WHERE id=?`);
  for (const o of orders) {
    // لا updated_at أبدًا: آخر تحديث/مزامنة ليس تاريخ تأكيد (v294)
    const korvexDay = normalizeStoredDay(o.day);
    const at = o.confirmed_at || (korvexDay ? `${korvexDay}T00:00:00.000Z` : o.created_at) || nowIso();
    upd.run(worker.id, at, worker.id, at, worker.id, at, o.id);
  }
  try { db.prepare(`INSERT INTO audit_log(actor_id,actor,actor_code,actor_name,actor_username,role,action,entity,entity_id,details,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(worker.id, displayName(worker), 'CONF-004', displayName(worker),
    worker.username || '', 'confirmation', 'نسبة الطلبات المستلمة والمؤكدة الحالية', 'user', String(worker.id),
    `${orders.length} طلبية باسم ${displayName(worker)} (CONF-004)`, nowIso()); } catch { /* التدقيق لا يكسر النسبة */ }
  setSetting(db, CONF004_ATTRIBUTION_KEY, JSON.stringify({ workerId: worker.id, count: orders.length, at: nowIso() }));
  return { done: true, found: true, workerId: worker.id, userName: displayName(worker), count: orders.length };
}
// طلب ميلود 2026-12-26: كل الطلبات المسلمة كليًا باسم CONF-004 حتى
// تظهر في أرباحه. النسبة القديمة كانت مرة واحدة، فالمسلمة بعدها أو
// شحنات الشركة المسلمة بلا طلبية محلية مرتبطة لم تكن تظهر له. هنا
// تُنسب كل مسلمة حالية مرة واحدة: الطلبية المحلية المرتبطة بشحنة DTR
// (برقمها أو كود التتبع) باسمه، وكل شحنة شركة DTR موسومة باسمه،
// دون تغيير أي حالة أو مبلغ. إن لم يوجد العامل لا يُخترع ولا يُضبط
// شاهد الإتمام.
export const CONF004_DELIVERED_KEY = 'attributeAllDeliveredToConf00420261226';
export const CONF004_DELIVERED_SOURCE = 'conf-004-delivered-20261226';
// طلب ميلود 2026-12-26 لاحقًا: كل الطلبيات المسلمة مسنودة إليه هو
// ADM-001، ويُغيَّر معرف العامل فيها إلى ADM-001، دون تغيير حالات أو
// أموال. تُعاد عند كل إقلاع بلا كتابة إن كانت كلها باسمه أصلًا، فالمسلمة
// الجديدة أيضًا تصير باسمه.
export const ADM001_DELIVERED_KEY = 'attributeAllDeliveredToAdm00120261226';
export const ADM001_DELIVERED_SOURCE = 'adm-001-delivered-20261226';
// طلب ميلود 2026-12-26 أخيرًا: في قاعدة البيانات 85 طلبًا مسلمًا
// لـCONF-004، وباقي المسلمة له ADM-001، ومن الآن يبدأ العد له مباشرة:
// أي مسلمة جديدة بعد التصحيح تُسند إلى ADM-001 ولا تُضاف إلى CONF-004.
export const CONF004_DELIVERED_LIMIT = 85;
export const DELIVERED_85_KEY = 'fixDelivered85Conf004RestAdm00120261226';
export const CONF004_DELIVERED_85_SOURCE = 'delivered-85-conf-004-20261226';
export const ADM001_DELIVERED_REST_SOURCE = 'delivered-rest-adm-001-20261226';
function attributeAllDelivered(db, { key, source, code, role, everyBoot = false }) {
  if (!everyBoot && getSetting(db, key)) return { done: true, already: true, count: 0 };
  ensurePersonCodes(db);
  try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
  const worker = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role=? AND (person_code=? OR worker_code=?) ORDER BY id LIMIT 1`).get(role, code, code);
  if (!worker) return { done: false, found: false, count: 0 };
  const localShips = db.prepare('SELECT order_id, code, status_code, created_at, updated_at FROM shipments').all();
  const deliveredAtByOrder = new Map();
  const orderByCode = new Map();
  for (const sh of localShips) {
    if (sh.code) orderByCode.set(sh.code, sh.order_id);
    if (sh.status_code === 'DTR') deliveredAtByOrder.set(sh.order_id, sh.updated_at || sh.created_at || '');
  }
  let companyDelivered = [];
  try { companyDelivered = db.prepare(`SELECT code, ref_number, delivered_or_returned_date,
      delivery_date, company_created_at, updated_at, attributed_worker_id FROM company_shipments WHERE status_code='DTR'`).all(); } catch { /* لا جدول شركة */ }
  for (const cs of companyDelivered) {
    const at = cs.delivered_or_returned_date || cs.delivery_date || cs.updated_at || cs.company_created_at || '';
    const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(cs.ref_number || ''))?.[1] || 0);
    const orderId = refId || orderByCode.get(cs.code) || 0;
    if (orderId && !deliveredAtByOrder.has(orderId)) deliveredAtByOrder.set(orderId, at);
  }
  const orders = db.prepare(`SELECT id, day, created_at, updated_at, confirmed_at, assigned_at, worked_at,
      assigned_to_id, worked_by_id, confirmed_by_id, assignment_source FROM orders ORDER BY id`).all()
    .filter((o) => deliveredAtByOrder.has(o.id));
  const upd = db.prepare(`UPDATE orders SET assigned_to_id=?, assigned_at=COALESCE(assigned_at,?),
    assignment_source=?, worked_by_id=?, worked_at=COALESCE(worked_at,?),
    confirmed_by_id=?, confirmed_at=COALESCE(confirmed_at,?) WHERE id=?`);
  let changedOrders = 0;
  for (const o of orders) {
    if (o.assigned_to_id === worker.id && o.worked_by_id === worker.id
      && o.confirmed_by_id === worker.id && o.assignment_source === source) continue;
    const korvexDay = normalizeStoredDay(o.day);
    const at = o.confirmed_at || o.worked_at || o.assigned_at
      || (korvexDay ? `${korvexDay}T00:00:00.000Z` : o.created_at) || nowIso();
    upd.run(worker.id, at, source, worker.id, at, worker.id, at, o.id);
    changedOrders++;
  }
  let companyCount = 0;
  try { companyCount = db.prepare(`UPDATE company_shipments SET attributed_worker_id=?
      WHERE status_code='DTR' AND COALESCE(attributed_worker_id,0)<>?`).run(worker.id, worker.id).changes; } catch { /* لا جدول شركة */ }
  const linkedOrderIds = new Set(orders.map((o) => o.id));
  const unlinkedCompany = companyDelivered.filter((cs) => {
    const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(cs.ref_number || ''))?.[1] || 0);
    const orderId = refId || orderByCode.get(cs.code) || 0;
    return !orderId || !linkedOrderIds.has(orderId);
  }).length;
  const result = { done: true, found: true, workerId: worker.id, userName: displayName(worker),
    count: orders.length, deliveredOrders: orders.length, changedOrders,
    deliveredCompanyShipments: companyDelivered.length, changedCompanyShipments: companyCount,
    unlinkedCompanyShipments: unlinkedCompany,
    totalDelivered: orders.length + unlinkedCompany };
  if (changedOrders || companyCount) {
    try { db.prepare(`INSERT INTO audit_log(actor_id,actor,actor_code,actor_name,actor_username,role,action,entity,entity_id,details,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(worker.id, displayName(worker), code, displayName(worker),
      worker.username || '', role, 'نسبة كل الطلبات المسلمة كليًا', 'user', String(worker.id),
      `${orders.length} طلبية مسلمة و${companyDelivered.length} شحنة شركة مسلمة باسم ${displayName(worker)} (${code})`, nowIso()); } catch { /* التدقيق لا يكسر النسبة */ }
  }
  if (changedOrders || companyCount || !getSetting(db, key))
    setSetting(db, key, JSON.stringify({ ...result, at: nowIso() }));
  return result;
}
export function attributeAllDeliveredToConf004(db) {
  return attributeAllDelivered(db, { key: CONF004_DELIVERED_KEY, source: CONF004_DELIVERED_SOURCE,
    code: 'CONF-004', role: 'confirmation' });
}
export function attributeAllDeliveredToAdm001(db) {
  // بعد تصحيح الـ85 صارت المسلمة محكومة به وحده، فلا تعود هذه النسبة
  // الجماعية لتمسح الـ85 عند كل إقلاع.
  if (getSetting(db, DELIVERED_85_KEY)) return { done: true, already: true, count: 0, supersededByDelivered85: true };
  return attributeAllDelivered(db, { key: ADM001_DELIVERED_KEY, source: ADM001_DELIVERED_SOURCE,
    code: 'ADM-001', role: 'admin', everyBoot: true });
}
// طلب ميلود 2026-12-26 لاحقًا: المؤكدة المسنودة إلى CONF-004 هي
// المؤكدة من 2026-12-05 فقط، والمؤكدة قبل ذلك مسنودة إلى ADM-001.
// ثم أكد أن الطلبيات المسلمة من المؤكدة بداية من 2026-12-05 كلها
// إلى CONF-004، وباقي المسلمة إلى ADM-001. تاريخ الطلبية المؤكدة هو
// day الذي تُحسب به إحصائيات/أرباح العامل، وعند غيابه confirmed_at ثم
// created_at. المؤكدة غير المسلمة تُسوّى فقط إن كانت منسوبة سابقًا
// بأوامر النسبة الجماعية أو لأحد المعرفين أو غير مسندة، فلا يُسرق عمل
// عامل تأكيد آخر؛ أما المسلمة فتُسوّى كلها حرفيًا مهما كان مسندها
// الحالي، وشحنة الشركة المسلمة غير المرتبطة بطلبية محلية من «باقي
// المسلمة» فتبقى ADM-001. تُعاد عند كل إقلاع بعد نسبة كل المسلمة إلى
// ADM-001 حتى تبقى الحدود ثابتة للمسلمة الجديدة أيضًا، دون تغيير أي
// حالة أو مبلغ، وبلا كتابة إن كانت النسبة صحيحة أصلًا.
export const CONFIRMED_ATTRIBUTION_CUTOFF = '2026-12-05';
export const CONF004_CONFIRMED_FROM_SOURCE = 'confirmed-from-20261205-conf-004';
export const ADM001_CONFIRMED_BEFORE_SOURCE = 'confirmed-before-20261205-adm-001';
export const CONFIRMED_ATTRIBUTION_KEY = 'splitConfirmedAttribution20261205';
export function splitConfirmedAttributionByDate(db, { skipDelivered = false } = {}) {
  ensurePersonCodes(db);
  try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
  const conf = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='confirmation' AND (person_code='CONF-004' OR worker_code='CONF-004') ORDER BY id LIMIT 1`).get();
  const adm = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='admin' AND (person_code='ADM-001' OR worker_code='ADM-001') ORDER BY id LIMIT 1`).get();
  if (!conf || !adm) return { done: false, found: false, foundConf004: !!conf, foundAdm001: !!adm,
    cutoff: CONFIRMED_ATTRIBUTION_CUTOFF, count: 0, conf004: 0, adm001: 0, changedOrders: 0 };
  const localShips = db.prepare('SELECT order_id, code, status_code FROM shipments').all();
  const deliveredIds = new Set(localShips.filter((s) => s.status_code === 'DTR').map((s) => s.order_id));
  const orderByCode = new Map(localShips.filter((s) => s.code).map((s) => [s.code, s.order_id]));
  let companyDelivered = [];
  try { companyDelivered = db.prepare(`SELECT code, ref_number, attributed_worker_id,
      delivered_or_returned_date, delivery_date, company_created_at, updated_at
    FROM company_shipments WHERE status_code='DTR'`).all(); } catch { /* لا جدول شركة */ }
  const companyOrderId = (cs) => {
    const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(cs.ref_number || ''))?.[1] || 0);
    return refId || orderByCode.get(cs.code) || 0;
  };
  for (const cs of companyDelivered) {
    const orderId = companyOrderId(cs);
    if (orderId) deliveredIds.add(orderId);
  }
  const blanketSources = new Set(['conf-004-attribution', CONF004_DELIVERED_SOURCE,
    ADM001_DELIVERED_SOURCE, CONF004_CONFIRMED_FROM_SOURCE, ADM001_CONFIRMED_BEFORE_SOURCE]);
  const targetIds = new Set([conf.id, adm.id]);
  const orders = db.prepare(`SELECT id, status, day, created_at, updated_at, assigned_at, worked_at, confirmed_at,
      assigned_to_id, worked_by_id, confirmed_by_id, assignment_source FROM orders ORDER BY id`).all()
    .filter((o) => !skipDelivered || !deliveredIds.has(o.id))
    .filter((o) => isConfirmedStatus(o.status) || deliveredIds.has(o.id))
    .filter((o) => blanketSources.has(o.assignment_source)
      || (!o.assigned_to_id && !o.worked_by_id && !o.confirmed_by_id));
  const dateOf = (o) => {
    const day = normalizeStoredDay(o.day);
    if (day) return day;
    return algiersDay(o.confirmed_at || o.created_at || '');
  };
  const upd = db.prepare(`UPDATE orders SET assigned_to_id=?, assigned_at=COALESCE(assigned_at,?),
    assignment_source=?, worked_by_id=?, worked_at=COALESCE(worked_at,?),
    confirmed_by_id=?, confirmed_at=COALESCE(confirmed_at,?) WHERE id=?`);
  const updCompany = db.prepare('UPDATE company_shipments SET attributed_worker_id=? WHERE code=? AND status_code=\'DTR\'');
  let conf004 = 0, adm001 = 0, changedOrders = 0, changedToConf004 = 0, changedToAdm001 = 0;
  let deliveredConf004 = 0, deliveredAdm001 = 0, unlinkedCompanyAdm001 = 0;
  let changedCompanyShipments = 0, unknownDate = 0;
  const targetByOrder = new Map();
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      const date = dateOf(o);
      const delivered = deliveredIds.has(o.id);
      if (!date && !delivered) { unknownDate++; continue; }
      if (!date) unknownDate++;
      const toConf = !!date && date >= CONFIRMED_ATTRIBUTION_CUTOFF;
      const worker = toConf ? conf : adm;
      const source = toConf ? CONF004_CONFIRMED_FROM_SOURCE : ADM001_CONFIRMED_BEFORE_SOURCE;
      targetByOrder.set(o.id, worker.id);
      if (toConf) conf004++; else adm001++;
      if (delivered && toConf) deliveredConf004++;
      if (delivered && !toConf) deliveredAdm001++;
      if (o.assigned_to_id === worker.id && o.worked_by_id === worker.id
        && o.confirmed_by_id === worker.id && o.assignment_source === source) continue;
      const at = o.confirmed_at || o.worked_at || o.assigned_at
        || (date ? `${date}T00:00:00.000Z` : nowIso());
      const confirmedAt = o.confirmed_at || (date ? `${date}T00:00:00.000Z` : null);
      upd.run(worker.id, at, source, worker.id, at, worker.id, confirmedAt, o.id);
      changedOrders++;
      if (toConf) changedToConf004++; else changedToAdm001++;
    }
    for (const cs of (skipDelivered ? [] : companyDelivered)) {
      const orderId = companyOrderId(cs);
      const workerId = targetByOrder.get(orderId) || adm.id;
      if (!targetByOrder.has(orderId)) unlinkedCompanyAdm001++;
      if (Number(cs.attributed_worker_id) === Number(workerId)) continue;
      changedCompanyShipments += updCompany.run(workerId, cs.code).changes;
    }
    const result = { done: true, found: true, cutoff: CONFIRMED_ATTRIBUTION_CUTOFF,
      count: conf004 + adm001, conf004, adm001, changedOrders, changedToConf004,
      changedToAdm001, deliveredConf004, deliveredAdm001, unlinkedCompanyAdm001,
      changedCompanyShipments, unknownDate };
    if (changedOrders || changedCompanyShipments) {
      try { db.prepare(`INSERT INTO audit_log(actor_id,actor,actor_code,actor_name,actor_username,role,action,entity,entity_id,details,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(adm.id, displayName(adm), 'ADM-001', displayName(adm),
        adm.username || '', 'admin', 'تقسيم نسبة المؤكدة حسب التاريخ', 'user', String(adm.id),
        `${conf004} مؤكدة من ${CONFIRMED_ATTRIBUTION_CUTOFF} باسم CONF-004 و${adm001} قبلها باسم ADM-001؛ منها مسلمة ${deliveredConf004} إلى CONF-004 و${deliveredAdm001} إلى ADM-001`, nowIso()); } catch { /* التدقيق لا يكسر النسبة */ }
    }
    if (changedOrders || changedCompanyShipments || !getSetting(db, CONFIRMED_ATTRIBUTION_KEY))
      setSetting(db, CONFIRMED_ATTRIBUTION_KEY, JSON.stringify({ ...result, at: nowIso() }));
    db.exec('COMMIT');
    return result;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة مفتوحة */ } throw e; }
}

// تصحيح الـ85 حرفيًا: تُثبَّت قائمة 85 مسلمة باسم CONF-004 في
// الإعدادات (الأقدم من مؤكدة 2026-12-05 فما بعد، ويُستكمل من باقي
// المسلمة الأقدم إن نقصت)، وباقي المسلمة كلها باسم ADM-001. صورة
// ميلود الحية 2026-12-26 أظهرت مستلمة 0 رغم v250: أغلب المسلمة عند
// شركة التوصيل شحنات DTR غير مرتبطة بطلبية محلية برقم ORD أو كود
// تتبع محفوظ، فالقائمة المثبتة عند أول تشغيل نقصت عن 85 ولم تكن
// تُكمل أبدًا، وكلها بقيت ADM-001. لذلك يُكمل النقص دائمًا حتى 85
// وحدة مسلمة فعلية: طلبيات محلية مسلمة مرتبطة أولًا، ثم شحنات شركة
// مسلمة غير مرتبطة بأكوادها المثبتة. بعد بلوغ 85 القائمة ثابتة: كل
// مسلمة ليست فيها — موجودة أو جديدة — إلى ADM-001 مباشرة ولا تُضاف
// إلى CONF-004 أبدًا. لا تغيير في أي حالة أو مبلغ، وبلا كتابة إن
// كانت النسبة صحيحة أصلًا.
export function fixDeliveredAttribution85(db) {
  ensurePersonCodes(db);
  try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
  const conf = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='confirmation' AND (person_code='CONF-004' OR worker_code='CONF-004') ORDER BY id LIMIT 1`).get();
  const adm = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='admin' AND (person_code='ADM-001' OR worker_code='ADM-001') ORDER BY id LIMIT 1`).get();
  if (!conf || !adm) return { done: false, found: false, foundConf004: !!conf, foundAdm001: !!adm,
    limit: CONF004_DELIVERED_LIMIT, deliveredConf004: 0, deliveredAdm001: 0, totalDelivered: 0, changedOrders: 0 };
  const localShips = db.prepare('SELECT order_id, code, status_code FROM shipments').all();
  const deliveredIds = new Set(localShips.filter((x) => x.status_code === 'DTR').map((x) => x.order_id));
  const orderByCode = new Map(localShips.filter((x) => x.code).map((x) => [x.code, x.order_id]));
  let companyDelivered = [];
  try { companyDelivered = db.prepare(`SELECT code, ref_number, attributed_worker_id,
      delivered_or_returned_date, delivery_date, company_created_at, updated_at
    FROM company_shipments WHERE status_code='DTR'`).all(); } catch { /* لا جدول شركة */ }
  const companyOrderId = (cs) => {
    const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(cs.ref_number || ''))?.[1] || 0);
    return refId || orderByCode.get(cs.code) || 0;
  };
  for (const cs of companyDelivered) { const id = companyOrderId(cs); if (id) deliveredIds.add(id); }
  const orders = db.prepare(`SELECT id, status, day, created_at, updated_at, assigned_at, worked_at, confirmed_at,
      assigned_to_id, worked_by_id, confirmed_by_id, assignment_source FROM orders ORDER BY id`).all()
    .filter((o) => deliveredIds.has(o.id));
  const dateOf = (o) => {
    const day = normalizeStoredDay(o.day);
    if (day) return day;
    return algiersDay(o.confirmed_at || o.created_at || '');
  };
  let saved = null;
  try { saved = JSON.parse(getSetting(db, DELIVERED_85_KEY) || 'null'); } catch { saved = null; }
  const deliveredOrderIds = new Set(orders.map((o) => o.id));
  const unlinkedCompany = companyDelivered.filter((cs) => {
    const orderId = companyOrderId(cs);
    return !orderId || !deliveredOrderIds.has(orderId);
  });
  const unlinkedCodes = new Set(unlinkedCompany.map((cs) => cs.code));
  // القائمة المثبتة سابقًا قد تكون ناقصة عن 85 (مسلمة الشركة غير
  // المرتبطة لم تكن تُحسب فيها) أو تحمل معرفات لم تعد مسلمة؛ نُبقي
  // الصالح منها ونكمل النقص حتى 85 وحدة مسلمة فعلية، ولا نتجاوزها.
  let frozenIds = Array.isArray(saved?.frozenIds)
    ? [...new Set(saved.frozenIds.map(Number).filter((id) => deliveredOrderIds.has(id)))] : [];
  let frozenCompanyCodes = Array.isArray(saved?.frozenCompanyCodes)
    ? [...new Set(saved.frozenCompanyCodes.map(String).filter((code) => unlinkedCodes.has(code)))] : [];
  const firstFix = !saved;
  if (frozenIds.length + frozenCompanyCodes.length > CONF004_DELIVERED_LIMIT) {
    frozenIds = frozenIds.slice(0, CONF004_DELIVERED_LIMIT);
    frozenCompanyCodes = frozenCompanyCodes.slice(0, CONF004_DELIVERED_LIMIT - frozenIds.length);
  }
  let toppedUp = 0;
  if (frozenIds.length + frozenCompanyCodes.length < CONF004_DELIVERED_LIMIT) {
    const byDate = [...orders].sort((a, b) => {
      const da = dateOf(a) || '9999-12-31', db2 = dateOf(b) || '9999-12-31';
      return da < db2 ? -1 : da > db2 ? 1 : a.id - b.id;
    });
    const fromCutoff = byDate.filter((o) => { const d = dateOf(o); return d && d >= CONFIRMED_ATTRIBUTION_CUTOFF; });
    const rest = byDate.filter((o) => !fromCutoff.includes(o));
    for (const o of [...fromCutoff, ...rest]) {
      if (frozenIds.length + frozenCompanyCodes.length >= CONF004_DELIVERED_LIMIT) break;
      if (!frozenIds.includes(o.id)) { frozenIds.push(o.id); toppedUp++; }
    }
    const companyByDate = [...unlinkedCompany].sort((a, b) => {
      const da = String(a.delivered_or_returned_date || a.delivery_date || a.company_created_at || a.updated_at || '9999-12-31');
      const db2 = String(b.delivered_or_returned_date || b.delivery_date || b.company_created_at || b.updated_at || '9999-12-31');
      return da < db2 ? -1 : da > db2 ? 1 : String(a.code).localeCompare(String(b.code));
    });
    for (const cs of companyByDate) {
      if (frozenIds.length + frozenCompanyCodes.length >= CONF004_DELIVERED_LIMIT) break;
      if (!frozenCompanyCodes.includes(cs.code)) { frozenCompanyCodes.push(cs.code); toppedUp++; }
    }
  }
  const frozen = new Set(frozenIds);
  const frozenCodes = new Set(frozenCompanyCodes);
  const upd = db.prepare(`UPDATE orders SET assigned_to_id=?, assigned_at=COALESCE(assigned_at,?),
    assignment_source=?, worked_by_id=?, worked_at=COALESCE(worked_at,?),
    confirmed_by_id=?, confirmed_at=COALESCE(confirmed_at,?) WHERE id=?`);
  const updCompany = db.prepare("UPDATE company_shipments SET attributed_worker_id=? WHERE code=? AND status_code='DTR'");
  let deliveredConf004 = 0, deliveredAdm001 = 0, changedOrders = 0;
  let changedToConf004 = 0, changedToAdm001 = 0, changedCompanyShipments = 0;
  let unlinkedCompanyAdm001 = 0, unlinkedCompanyConf004 = 0;
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      const toConf = frozen.has(o.id);
      const worker = toConf ? conf : adm;
      const source = toConf ? CONF004_DELIVERED_85_SOURCE : ADM001_DELIVERED_REST_SOURCE;
      if (toConf) deliveredConf004++; else deliveredAdm001++;
      if (o.assigned_to_id === worker.id && o.worked_by_id === worker.id
        && o.confirmed_by_id === worker.id && o.assignment_source === source) continue;
      const date = dateOf(o);
      const at = o.confirmed_at || o.worked_at || o.assigned_at
        || (date ? `${date}T00:00:00.000Z` : nowIso());
      const confirmedAt = o.confirmed_at || (date ? `${date}T00:00:00.000Z` : null);
      upd.run(worker.id, at, source, worker.id, at, worker.id, confirmedAt, o.id);
      changedOrders++;
      if (toConf) changedToConf004++; else changedToAdm001++;
    }
    for (const cs of companyDelivered) {
      const orderId = companyOrderId(cs);
      const linked = orderId && deliveredOrderIds.has(orderId);
      const toConf = linked ? frozen.has(orderId) : frozenCodes.has(cs.code);
      const workerId = toConf ? conf.id : adm.id;
      if (!linked && toConf) { unlinkedCompanyConf004++; deliveredConf004++; }
      if (!linked && !toConf) { unlinkedCompanyAdm001++; deliveredAdm001++; }
      if (Number(cs.attributed_worker_id) === Number(workerId)) continue;
      changedCompanyShipments += updCompany.run(workerId, cs.code).changes;
    }
    const totalDeliveredUnits = orders.length + unlinkedCompany.length;
    const result = { done: true, found: true, limit: CONF004_DELIVERED_LIMIT, firstFix, toppedUp,
      frozenCount: frozenIds.length + frozenCompanyCodes.length,
      frozenOrderCount: frozenIds.length, frozenCompanyCount: frozenCompanyCodes.length,
      totalDelivered: totalDeliveredUnits, linkedDelivered: orders.length,
      unlinkedDelivered: unlinkedCompany.length,
      deliveredConf004, deliveredAdm001, unlinkedCompanyAdm001, unlinkedCompanyConf004,
      changedOrders, changedToConf004, changedToAdm001, changedCompanyShipments };
    if (changedOrders || changedCompanyShipments || firstFix) {
      try { db.prepare(`INSERT INTO audit_log(actor_id,actor,actor_code,actor_name,actor_username,role,action,entity,entity_id,details,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(adm.id, displayName(adm), 'ADM-001', displayName(adm),
        adm.username || '', 'admin', 'تصحيح المسلمة 85 لـCONF-004 والباقي لـADM-001', 'user', String(adm.id),
        `${deliveredConf004} مسلمة باسم CONF-004 و${deliveredAdm001} باسم ADM-001 من أصل ${totalDeliveredUnits} مسلمة، ومن الآن كل مسلمة جديدة باسم ADM-001`, nowIso()); } catch { /* التدقيق لا يكسر التصحيح */ }
    }
    const countsChanged = !saved || toppedUp > 0 || saved.totalDelivered !== result.totalDelivered
      || saved.deliveredConf004 !== deliveredConf004 || saved.deliveredAdm001 !== deliveredAdm001
      || saved.unlinkedCompanyAdm001 !== unlinkedCompanyAdm001
      || saved.unlinkedCompanyConf004 !== unlinkedCompanyConf004
      || JSON.stringify(saved.frozenIds || []) !== JSON.stringify(frozenIds)
      || JSON.stringify(saved.frozenCompanyCodes || []) !== JSON.stringify(frozenCompanyCodes);
    if (firstFix || countsChanged)
      setSetting(db, DELIVERED_85_KEY, JSON.stringify({ frozenIds, frozenCompanyCodes,
        limit: CONF004_DELIVERED_LIMIT,
        totalDelivered: result.totalDelivered, deliveredConf004, deliveredAdm001,
        unlinkedCompanyAdm001, unlinkedCompanyConf004,
        at: saved?.at || nowIso(), updatedAt: nowIso() }));
    db.exec('COMMIT');
    return result;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة مفتوحة */ } throw e; }
}
// طلب ميلود 2026-12-26 أخيرًا (يلغي قاعدة الـ85): Sara CONF-004
// تصبح صفر طلبات مستلمة ويبدأ العد من اليوم 2026-12-26، ويُحذف
// معرفها من كل الطلبات المستلمة السابقة حتى لا تُعرض لها، وتُعرض
// طلبياتها وبياناتها لاحقًا فقط من اليوم. عمليًا: كل مسلمة سابقة
// لليوم (أو بلا تاريخ تسليم معروف) منسوبة إليها تُنقل إلى ADM-001
// في assigned/worked/confirmed وشحنات الشركة، دون تغيير أي حالة أو
// مبلغ؛ والمسلمة من اليوم فصاعدًا المنسوبة إليها تبقى لها وتُحسب.
// تُعاد عند الإقلاع ومزامنة الشركة وwebhook وقبل حساب أرباحها، وبلا
// كتابة إن لم يبقَ لها مسلمة سابقة.
export const CONF004_ZERO_FROM_DAY = '2026-12-26';
// حد عرض بيانات Sara: الخادم يفلتر طلبياتها/بحثها/إشعاراتها بهذا اليوم
// فلا ترى أي بيانات قبل 2026-12-26 (الأرباح مفلترة هنا أصلًا).
export const workerVisibleFromDay = (row, workspaceId = 1) => (Number(workspaceId) <= 1
  && (row?.person_code === 'CONF-004' || row?.personCode === 'CONF-004'
    || row?.worker_code === 'CONF-004')) ? CONF004_ZERO_FROM_DAY : '';
export const CONF004_ZERO_KEY = 'zeroConf004DeliveredFrom20261226';
export const ADM001_PREVIOUS_DELIVERED_SOURCE = 'previous-delivered-adm-001-20261226';
export function zeroConf004DeliveredBeforeToday(db) {
  if (Number(getSetting(db, 'workspaceId') || 1) > 1) return { done: false, found: false, tenant: true };
  ensurePersonCodes(db);
  try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
  const conf = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='confirmation' AND (person_code='CONF-004' OR worker_code='CONF-004') ORDER BY id LIMIT 1`).get();
  const adm = db.prepare(`SELECT id, username, full_name, person_code, worker_code, role FROM users
    WHERE role='admin' AND (person_code='ADM-001' OR worker_code='ADM-001') ORDER BY id LIMIT 1`).get();
  if (!conf || !adm) return { done: false, found: false, foundConf004: !!conf, foundAdm001: !!adm,
    fromDay: CONF004_ZERO_FROM_DAY, strippedOrders: 0, strippedCompanyShipments: 0, deliveredFromToday: 0 };
  const localShips = db.prepare('SELECT order_id, code, status_code, created_at, updated_at FROM shipments').all();
  const deliveredDayByOrder = new Map();
  const orderByCode = new Map();
  for (const sh of localShips) {
    if (sh.code) orderByCode.set(sh.code, sh.order_id);
    if (sh.status_code === 'DTR')
      deliveredDayByOrder.set(sh.order_id, algiersDay(sh.updated_at || sh.created_at || ''));
  }
  let companyDelivered = [];
  try { companyDelivered = db.prepare(`SELECT code, ref_number, attributed_worker_id,
      delivered_or_returned_date, delivery_date, company_created_at, updated_at
    FROM company_shipments WHERE status_code='DTR'`).all(); } catch { /* لا جدول شركة */ }
  const companyOrderId = (cs) => {
    const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(cs.ref_number || ''))?.[1] || 0);
    return refId || orderByCode.get(cs.code) || 0;
  };
  const companyDay = (cs) => {
    const raw = String(cs.delivered_or_returned_date || cs.delivery_date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    return algiersDay(cs.updated_at || cs.company_created_at || '');
  };
  const companyDatedOrders = new Set();
  for (const cs of companyDelivered) {
    const orderId = companyOrderId(cs);
    if (!orderId) continue;
    const day = companyDay(cs);
    // تاريخ تسليم الشركة أدق من تحديث الصف المحلي إن وُجد.
    if (day) { deliveredDayByOrder.set(orderId, day); companyDatedOrders.add(orderId); }
    else if (!deliveredDayByOrder.has(orderId)) deliveredDayByOrder.set(orderId, '');
  }
  const orders = db.prepare(`SELECT id, day, created_at, confirmed_at,
      assigned_to_id, worked_by_id, confirmed_by_id, assignment_source FROM orders ORDER BY id`).all()
    .filter((o) => deliveredDayByOrder.has(o.id));
  // بلا تاريخ تسليم من الشركة، يوم الطلبية هو المرجع لا تحديث الصف
  // المحلي الذي قد يكون مزامنة اليوم لمسلمة سابقة.
  for (const o of orders) {
    if (companyDatedOrders.has(o.id)) continue;
    const day = normalizeStoredDay(o.day);
    if (day) deliveredDayByOrder.set(o.id, day);
  }
  const upd = db.prepare(`UPDATE orders SET assigned_to_id=?, assignment_source=?,
    worked_by_id=?, confirmed_by_id=? WHERE id=?`);
  const updCompany = db.prepare("UPDATE company_shipments SET attributed_worker_id=? WHERE code=? AND status_code='DTR'");
  let strippedOrders = 0, strippedCompanyShipments = 0, deliveredFromToday = 0;
  const deliveredOrderIds = new Set(orders.map((o) => o.id));
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      const hers = [o.assigned_to_id, o.worked_by_id, o.confirmed_by_id].includes(conf.id);
      const day = deliveredDayByOrder.get(o.id) || '';
      if (hers && day >= CONF004_ZERO_FROM_DAY) { deliveredFromToday++; continue; }
      if (!hers) continue;
      upd.run(adm.id, ADM001_PREVIOUS_DELIVERED_SOURCE, adm.id, adm.id, o.id);
      strippedOrders++;
    }
    for (const cs of companyDelivered) {
      if (Number(cs.attributed_worker_id) !== Number(conf.id)) continue;
      const orderId = companyOrderId(cs);
      const linked = orderId && deliveredOrderIds.has(orderId);
      const day = linked ? (deliveredDayByOrder.get(orderId) || '') : companyDay(cs);
      if (day >= CONF004_ZERO_FROM_DAY) { if (!linked) deliveredFromToday++; continue; }
      strippedCompanyShipments += updCompany.run(adm.id, cs.code).changes;
    }
    const result = { done: true, found: true, fromDay: CONF004_ZERO_FROM_DAY,
      strippedOrders, strippedCompanyShipments, deliveredFromToday };
    if (strippedOrders || strippedCompanyShipments) {
      try { db.prepare(`INSERT INTO audit_log(actor_id,actor,actor_code,actor_name,actor_username,role,action,entity,entity_id,details,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(adm.id, displayName(adm), 'ADM-001', displayName(adm),
        adm.username || '', 'admin', 'تصفير مسلمة CONF-004 والعد من اليوم', 'user', String(conf.id),
        `حُذف معرف CONF-004 من ${strippedOrders} طلبية مسلمة سابقة و${strippedCompanyShipments} شحنة شركة مسلمة سابقة ونُقلت إلى ADM-001، والعد لها من ${CONF004_ZERO_FROM_DAY}`, nowIso()); } catch { /* التدقيق لا يكسر التصفير */ }
    }
    if (strippedOrders || strippedCompanyShipments || !getSetting(db, CONF004_ZERO_KEY))
      setSetting(db, CONF004_ZERO_KEY, JSON.stringify({ ...result, at: nowIso() }));
    db.exec('COMMIT');
    return result;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة مفتوحة */ } throw e; }
}
// ملف حرفي لكل هاتف: يُعاد حسابه من الطلبات والشحنات ويُحفظ، فيتحدث
// كلما ظهر الرقم نفسه أو تغيرت حالة شحنته. القاعدة المعلنة للتنبيه:
// غير موثوق إن مرتجعات>=2 ونسبة الاستلام<50% أو ملغاة>=3؛
// وفي إن مستلمة>=3 ونسبة الاستلام>=80%.
const phoneProfileCache = new WeakMap();
// سجل نتائج التوصيل الدائم لكل رقم (v391): المستلمة DTR والمرتجعة
// RTS/OTR/RCV/RTRN/RJCT تُسجَّل في phone_outcome_history بمفتاح
// الشحنة مرة واحدة، من الشحنات المحلية وشحنات الشركة معًا، فلا
// تتكرر الشحنة الواحدة ولا تضيع نتيجتها إن حُذفت لاحقًا. يُزامَن
// عند كل حساب ملفات، فما كان موجودًا في القاعدة يُبنى عليه من الآن.
export const RETURNED_SHIP_CODES = ['RTS', 'OTR', 'RCV', 'RTRN']; // v419: RJCT مرفوضة لا مرتجعة
export const shipOutcome = (code) => code === 'DTR' ? 'delivered'
  : RETURNED_SHIP_CODES.includes(code || '') ? 'returned' : '';
export function ensurePhoneOutcomeHistory(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS phone_outcome_history (
    outcome_key TEXT PRIMARY KEY, phone TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL, status_code TEXT NOT NULL DEFAULT '',
    shipment_code TEXT NOT NULL DEFAULT '', order_id INTEGER,
    attributed_worker_id INTEGER, event_at TEXT,
    recorded_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_phone_outcome_phone ON phone_outcome_history(phone)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_phone_outcome_order ON phone_outcome_history(order_id)');
}
export function syncPhoneOutcomeHistory(db) {
  ensurePhoneOutcomeHistory(db);
  try { db.prepare("DELETE FROM phone_outcome_history WHERE status_code='RJCT'").run(); } catch {}
  const now = nowIso();
  const up = db.prepare(`INSERT INTO phone_outcome_history
    (outcome_key,phone,outcome,status_code,shipment_code,order_id,attributed_worker_id,event_at,recorded_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(outcome_key) DO UPDATE SET
      phone=CASE WHEN excluded.phone<>'' THEN excluded.phone ELSE phone_outcome_history.phone END,
      outcome=excluded.outcome, status_code=excluded.status_code,
      order_id=COALESCE(excluded.order_id, phone_outcome_history.order_id),
      attributed_worker_id=COALESCE(excluded.attributed_worker_id, phone_outcome_history.attributed_worker_id),
      event_at=COALESCE(excluded.event_at, phone_outcome_history.event_at),
      updated_at=excluded.updated_at
    WHERE phone_outcome_history.outcome<>excluded.outcome
       OR phone_outcome_history.status_code<>excluded.status_code
       OR (excluded.phone<>'' AND phone_outcome_history.phone<>excluded.phone)`);
  let recorded = 0;
  const existingOutcomes = new Map();
  try {
    for (const r of db.prepare('SELECT outcome_key, phone, outcome, status_code FROM phone_outcome_history').all())
      existingOutcomes.set(r.outcome_key, r);
  } catch { /* جدول جديد */ }
  // مرشح واحد لكل شحنة: صف الشركة يغلب المحلي لنفس الكود، فلا
  // تتأرجح النتيجة بين مسلمة/مرتجعة مع كل تحديث. شحنة حاضرة
  // بحالة غير نتيجة تعني سحب النتيجة القديمة (تصحيح شركة).
  const candidates = new Map();
  const presentNonOutcome = new Set();
  const orderKeysToMerge = new Set();
  try {
    for (const s of db.prepare(`SELECT s.code, s.order_id, s.status_code, s.updated_at, o.phone
      FROM shipments s LEFT JOIN orders o ON o.id=s.order_id`).all()) {
      const outcome = shipOutcome(s.status_code);
      const key = s.code ? `ship:${s.code}` : `order:${s.order_id}`;
      if (s.code && s.order_id) orderKeysToMerge.add(`order:${s.order_id}`);
      if (!outcome) { presentNonOutcome.add(key); continue; }
      const phone = normalizePhone(s.phone); if (!phone && !s.code) continue;
      candidates.set(key, [key, phone, outcome, s.status_code, s.code || '',
        s.order_id || null, null, s.updated_at || null, now, now]);
    }
  } catch { /* لا جدول شحنات في قاعدة قديمة */ }
  try {
    try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
    for (const s of db.prepare(`SELECT code, ref_number, status_code, recipient_mobile,
      attributed_worker_id, delivered_or_returned_date, updated_at FROM company_shipments`).all()) {
      if (!s.code) continue;
      const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(s.ref_number || ''))?.[1] || 0) || null;
      if (refId) orderKeysToMerge.add(`order:${refId}`);
      const outcome = shipOutcome(s.status_code);
      if (!outcome) {
        candidates.delete(`ship:${s.code}`);
        presentNonOutcome.add(`ship:${s.code}`);
        continue;
      }
      presentNonOutcome.delete(`ship:${s.code}`);
      // v466 ميلود: التعرف بالهاتف لكل طلب — شحنة شركة بلا هاتف
      // مستلم كانت نتيجتها تضيع من موثوقية الرقم؛ هاتف طلبيتها
      // المرتبطة (مرجع ORD أو شحنة محلية بنفس الكود) هو هاتفها.
      let phone = normalizePhone(s.recipient_mobile);
      if (!phone) {
        try {
          const linked = refId
            ? db.prepare('SELECT phone FROM orders WHERE id=?').get(refId)
            : db.prepare(`SELECT o.phone FROM shipments sh JOIN orders o
                ON o.id=sh.order_id WHERE sh.code=?`).get(s.code);
          phone = normalizePhone(linked?.phone);
        } catch { /* لا ربط */ }
      }
      candidates.set(`ship:${s.code}`, [`ship:${s.code}`, phone, outcome,
        s.status_code, s.code, refId, s.attributed_worker_id || null,
        s.delivered_or_returned_date || s.updated_at || null, now, now]);
    }
  } catch { /* لا جدول شركة في قاعدة قديمة */ }
  const del = db.prepare('DELETE FROM phone_outcome_history WHERE outcome_key=?');
  for (const key of orderKeysToMerge) {
    if (existingOutcomes.has(key)) recorded += del.run(key).changes;
  }
  // v483 ميلود: نتيجة الهاتف المسجلة (مسلّمة/مرتجعة) تبقى محفوظة
  // لتقييم الرقم فيما بعد، حتى لو حذفت فقاعتها أو غابت الشحنة أو
  // رجعت لحالة وسيطة؛ تصحيح الشركة لنتيجة أخرى يحدّثها فقط.
  for (const args of candidates.values()) {
    const [key, phone, outcome, statusCode] = args;
    const old = existingOutcomes.get(key);
    if (old && old.outcome === outcome && old.status_code === statusCode
        && (!phone || old.phone === phone)) continue;
    recorded += up.run(...args).changes;
  }
  return recorded;
}
function phoneProfileSignature(db) {
  try {
    const o = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(id),0) ids, COALESCE(MAX(updated_at),'') maxu,
      COALESCE(SUM(COALESCE(assigned_to_id,0)+COALESCE(worked_by_id,0)+COALESCE(confirmed_by_id,0)),0) owners,
      COALESCE(SUM(LENGTH(COALESCE(status,''))+LENGTH(COALESCE(phone,''))+LENGTH(COALESCE(product,''))
        +LENGTH(COALESCE(customer_name,''))+LENGTH(COALESCE(day,''))+LENGTH(COALESCE(wilaya,''))
        +LENGTH(COALESCE(commune,''))),0) lens FROM orders`).get();
    const sh = db.prepare(`SELECT COUNT(*) n, COALESCE(MAX(updated_at),'') maxu,
      COALESCE(SUM(LENGTH(COALESCE(status_code,''))+LENGTH(COALESCE(code,''))),0) lens FROM shipments`).get();
    const cs = db.prepare(`SELECT COUNT(*) n, COALESCE(MAX(updated_at),'') maxu,
      COALESCE(SUM(LENGTH(COALESCE(status_code,''))+LENGTH(COALESCE(recipient_mobile,''))
        +LENGTH(COALESCE(recipient_name,''))+LENGTH(COALESCE(sheet_product_name,''))
        +LENGTH(COALESCE(description,''))+LENGTH(COALESCE(company_created_at,''))),0) lens
      FROM company_shipments`).get();
    // v431: total_changes خارج البصمة؛ كتابة مشتقة لا تبطل الكاش.
    let ledger = '';
    try { const l = db.prepare(`SELECT COUNT(*) n, COALESCE(MAX(updated_at),'') maxu FROM phone_outcome_history`).get();
      ledger = `${l.n}|${l.maxu}`; } catch { /* الجدول يُنشأ عند أول مزامنة */ }
    return [o.n,o.ids,o.maxu,o.owners,o.lens,sh.n,sh.maxu,sh.lens,cs.n,cs.maxu,cs.lens,ledger].join('|');
  } catch { return ''; }
}
export function refreshPhoneProfiles(db, { workerId = null } = {}) {
  // workerId: مجاميع هاتف العامل من طلبياته وحده، بلا كتابة فوق ملف
  // الهاتف العام وبلا تسريب مجاميع/تاريخ طلبيات غيره إليه.
  const scoped = workerId !== null && workerId !== undefined && workerId !== '';
  // bootstrap قراءة متكررة: بلا تغير حقيقي لا إعادة حساب ولا كتابة،
  // فلا تُفعَّل نسخة Turso كاملة قبل كل رد تحميل.
  // v438 أرقام: ملفات العامل كانت بلا كاش إطلاقًا — كل صفحة طلبيات
  // تعيد مسح كل الطلبيات/الشحنات ومزامنة سجل النتائج من الصفر.
  const signature = phoneProfileSignature(db);
  const cacheKey = scoped ? `w:${workerId}` : 'all';
  let byKey = phoneProfileCache.get(db);
  if (!byKey) { byKey = new Map(); phoneProfileCache.set(db, byKey); }
  const cached = byKey.get(cacheKey);
  if (signature && cached?.signature === signature) return cached.profiles;
  // تتبع النتائج من الآن: كل مستلمة/مرتجعة تُسجَّل في سجل الرقم
  // الدائم قبل الحساب، والنسبة تُحسب من السجل وحده فلا تتكرر ولا تضيع.
  syncPhoneOutcomeHistory(db);
  const orders = db.prepare(`SELECT id, phone, customer_name, product, status, day, created_at, wilaya, commune,
      assigned_to_id, worked_by_id, confirmed_by_id
    FROM orders ORDER BY id ASC`).all()
    .filter((o) => !scoped || orderBelongsToWorker(o, workerId));
  const ships = db.prepare('SELECT order_id, status_code, code FROM shipments').all();
  const shipByOrder = new Map(ships.map((x) => [x.order_id, x]));
  const shipCodes = new Set(ships.map((x) => x.code).filter(Boolean));
  const by = new Map();
  const get = (phone) => {
    if (!by.has(phone)) by.set(phone, { phone, names: new Set(), total: 0, delivered: 0, returned: 0,
      cancelled: 0, confirmed: 0, lastAt: '', history: [], products: {} });
    return by.get(phone);
  };
  for (const o of orders) {
    const phone = normalizePhone(o.phone); if (!phone) continue;
    const c = get(phone); c.total++;
    if (o.customer_name) c.names.add(o.customer_name);
    const ship = shipByOrder.get(o.id);
    if (isCancelledStatusText(o.status)) c.cancelled++;
    if (isConfirmedStatus(o.status)) c.confirmed++;
    c.products[o.product] = (c.products[o.product] || 0) + 1;
    const at = o.day || o.created_at || '';
    if (at > c.lastAt) c.lastAt = at;
    c.history.push({ id: o.id, product: o.product, status: o.status || '', day: o.day || '',
      wilaya: o.wilaya || '', commune: o.commune || '', shipStatus: ship?.status_code || '', code: ship?.code || '' });
  }
  // شحنات شركة بلا طلبية محلية مرتبطة: تُحسب لهاتفها مرة واحدة بالكود
  try {
    for (const s of db.prepare('SELECT code, ref_number, attributed_worker_id, status_code, recipient_mobile, recipient_name, sheet_product_name, description, company_created_at FROM company_shipments').all()) {
      if (!s.code || shipCodes.has(s.code)) continue;
      if (scoped && Number(s.attributed_worker_id) !== Number(workerId)) continue;
      const phone = normalizePhone(s.recipient_mobile); if (!phone) continue;
      if (!shipOutcome(s.status_code)) continue;
      const c = get(phone);
      if (s.recipient_name) c.names.add(s.recipient_name);
      c.history.push({ id: null, product: s.sheet_product_name || s.description || '', status: '',
        day: String(s.company_created_at || '').slice(0, 10), wilaya: '', commune: '',
        shipStatus: s.status_code, code: s.code });
    }
  } catch { /* جدول شركة غير موجود في قاعدة قديمة */ }
  // المستلمة/المرتجعة من سجل الرقم الدائم وحده: كل نتيجة مسجلة مرة
  // واحدة، والعامل يرى نتائج طلبياته/شحناته وحده بلا تسريب غيره.
  const workerOrderIds = scoped ? new Set(orders.map((o) => o.id)) : null;
  const seenOutcomes = new Set();
  for (const r of db.prepare('SELECT phone, outcome, order_id, attributed_worker_id, shipment_code FROM phone_outcome_history').all()) {
    // v433: نفس الشحنة بمفتاحين (كود/طلبية) تُحسب مرة واحدة لا تتضاعف
    const outcomeKey = r.shipment_code ? `ship:${r.shipment_code}`
      : r.order_id ? `order:${r.order_id}` : '';
    if (outcomeKey && seenOutcomes.has(outcomeKey)) continue;
    if (outcomeKey) seenOutcomes.add(outcomeKey);
    const phone = normalizePhone(r.phone); if (!phone) continue;
    if (scoped && Number(r.attributed_worker_id) !== Number(workerId)
      && !(r.order_id && workerOrderIds.has(r.order_id))) continue;
    const c = get(phone);
    if (r.outcome === 'delivered') c.delivered++;
    else if (r.outcome === 'returned') c.returned++;
  }
  const up = db.prepare(`INSERT INTO phone_profiles(phone,names,total_orders,delivered,returned,cancelled,confirmed,delivery_rate,flag,duplicates,history,last_order_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET names=excluded.names,total_orders=excluded.total_orders,
    delivered=excluded.delivered,returned=excluded.returned,cancelled=excluded.cancelled,confirmed=excluded.confirmed,
    delivery_rate=excluded.delivery_rate,flag=excluded.flag,duplicates=excluded.duplicates,history=excluded.history,
    last_order_at=excluded.last_order_at,updated_at=excluded.updated_at`);
  const existing = new Map(db.prepare('SELECT * FROM phone_profiles').all().map((r) => [r.phone, r]));
  const out = new Map();
  for (const c of by.values()) {
    const decided = c.delivered + c.returned;
    const rate = decided ? Math.round((c.delivered / decided) * 100) : null;
    const duplicates = Object.entries(c.products).filter(([, n]) => n > 1).map(([product, n]) => ({ product, n }));
    const flag = (c.returned >= 2 && rate !== null && rate < 50) || c.cancelled >= 3 ? 'غير موثوق'
      : c.delivered >= 3 && rate !== null && rate >= 80 ? 'وفي' : '';
    const history = c.history.sort((a, b) => String(b.day).localeCompare(String(a.day)) || (b.id || 0) - (a.id || 0)).slice(0, 100);
    const row = { phone: c.phone, names: JSON.stringify([...c.names]), total_orders: c.total,
      delivered: c.delivered, returned: c.returned, cancelled: c.cancelled, confirmed: c.confirmed,
      delivery_rate: rate, flag, duplicates: JSON.stringify(duplicates),
      history: JSON.stringify(history), last_order_at: c.lastAt };
    const oldRow = existing.get(c.phone);
    const unchanged = oldRow && Object.keys(row).every((k) => String(oldRow[k] ?? '') === String(row[k] ?? ''));
    if (!scoped && !unchanged) up.run(row.phone, row.names, row.total_orders, row.delivered, row.returned,
      row.cancelled, row.confirmed, row.delivery_rate, row.flag, row.duplicates, row.history,
      row.last_order_at, nowIso());
    out.set(c.phone, { phone: c.phone, name: [...c.names][0] || '', names: [...c.names], total: c.total,
      delivered: c.delivered, returned: c.returned, cancelled: c.cancelled, confirmed: c.confirmed,
      rate, flag, duplicates, lastAt: c.lastAt, orders: history });
  }
  if (!scoped) {
    for (const phone of existing.keys()) {
      if (!by.has(phone)) db.prepare('DELETE FROM phone_profiles WHERE phone=?').run(phone);
    }
  }
  if (signature) byKey.set(cacheKey, { signature, profiles: out });
  return out;
}
export function workerStats(db, workerId, from = '', to = '') {
  // Sara CONF-004: صفر قبل 2026-12-26 والعد من ذلك اليوم مهما كان
  // فلتر الفترة. كل عدّاد بيوم حدثه هو لا بيوم الطلبية: المسلمة بيوم
  // التسليم عند الشركة، والمؤكدة بيوم التأكيد، والمسندة بيوم الإسناد؛
  // فطلبية قديمة سُلّمت من 2026-12-26 تُحسب، وطلبية جديدة لم تُسلّم بعد لا تُحسب مسلمة.
  const workerCode = db.prepare('SELECT person_code, worker_code FROM users WHERE id=?').get(workerId);
  const isConf004 = Number(getSetting(db, 'workspaceId') || 1) <= 1
    && (workerCode?.person_code === 'CONF-004' || workerCode?.worker_code === 'CONF-004');
  const effectiveFrom = isConf004 && (!from || from < CONF004_ZERO_FROM_DAY) ? CONF004_ZERO_FROM_DAY : from;
  const dayOf = (value, fallbackDay = '') => {
    const raw = String(value || '').trim();
    // v452: يوم/طابع مستحيل تقويميًا يسقط للبديل السليم لا ليوم مدوَّر
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return normalizeStoredDay(raw) || fallbackDay || '';
    if (/^\d{4}-\d{2}-\d{2}[T ]/.test(raw)) return algiersDay(raw) || fallbackDay || '';
    return fallbackDay || '';
  };
  const inRange = (day) => !!day && (!effectiveFrom || day >= effectiveFrom) && (!to || day <= to);
  // خط بداية إعادة التعيين: كل عدّاد يُحسب من حدثه هو بعد لحظة التفعيل،
  // فطلبية أُكّدت قبلها وسُلّمت بعدها تُحسب مستلمة لا مؤكدة، والعكس.
  const baseline = latestWorkerReset(db, workerId)?.reset_at || '';
  const afterReset = (ts, fallback = '') => {
    if (!baseline) return true;
    const t = String(ts || fallback || '');
    return !!t && t >= baseline;
  };
  const orders = db.prepare('SELECT * FROM orders WHERE assigned_to_id=? OR worked_by_id=? OR confirmed_by_id=?')
    .all(workerId, workerId, workerId);
  const localShips = db.prepare('SELECT order_id,status_code,code,created_at,updated_at FROM shipments').all();
  const shipByOrder = new Map(localShips.map((s) => [s.order_id, s]));
  const orderByCode = new Map(localShips.filter((s) => s.code).map((s) => [s.code, s.order_id]));
  const companyByRef = new Map(); const companyByCode = new Map(); let companyShips = [];
  try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
  try { companyShips = db.prepare('SELECT ref_number,status_code,code,company_created_at,delivered_or_returned_date,delivery_date,updated_at,attributed_worker_id FROM company_shipments').all();
    for (const s of companyShips) { if (s.ref_number) companyByRef.set(s.ref_number, s); if (s.code) companyByCode.set(s.code, s); } } catch {}
  const allOrderIds = new Set(db.prepare('SELECT id FROM orders').all().map((o) => o.id));
  let assigned = 0, confirmed = 0, delivered = 0, returned = 0, uploaded = 0, cancelled = 0;
  for (const o of orders) {
    const localShip = shipByOrder.get(o.id);
    const candidates = [localShip, companyByRef.get(`ORD-${o.id}`),
      localShip?.code ? companyByCode.get(localShip.code) : null].filter(Boolean);
    // المسلمة عند الشركة قد تكون DTR في company_shipments بينما صف
    // الشحنة المحلي أقدم؛ نأخذ DTR إن وجدت حتى لا تختفي من الأرباح.
    const ship = candidates.find((x) => x.status_code === 'DTR')
      || candidates.find((x) => x.status_code !== 'RJCT') || candidates[0] || null;
    const companyShip = candidates.find((x) => x.delivered_or_returned_date || x.delivery_date) || ship;
    const orderDay = normalizeStoredDay(o.day) || dayOf(o.created_at) || dayOf(o.confirmed_at);
    // تاريخ تسليم/رجوع الشركة وحده يوم التسليم؛ تحديث صف المزامنة ليس
    // تسليمًا، وعند غيابه يبقى يوم الطلبية مرجعًا محافظًا (لا يخلق
    // مسلمة لـSara قبل 2026-12-26 من مزامنة لاحقة).
    const deliveredDay = dayOf(companyShip?.delivered_or_returned_date || companyShip?.delivery_date, orderDay);
    const shipAt = companyShip?.delivered_or_returned_date || companyShip?.delivery_date || '';
    // v419: المرفوعة = شحنة غير RJCT بتاريخ إنشائها عند الشركة، أو
    // يدوية بتاريخها اليدوي وبديله confirmed_at ثم created_at (لا updated_at).
    const uploadShip = candidates.filter((x) => x.status_code !== 'RJCT')
      .find((x) => x.company_created_at) || candidates.find((x) => x.status_code !== 'RJCT') || null;
    const isManual = normStatusText(o.status) === 'تم الرفع الي شركه التوصيل يدويا';
    const uploadAt = uploadShip?.company_created_at || uploadShip?.created_at
      || (isManual ? (o.manual_uploaded_at || o.confirmed_at || o.created_at || '') : '');
    const uploadDay = dayOf(uploadAt, dayOf(o.created_at));
    // مالك واحد للأرباح: المؤكِّد أولًا ثم العامل عليها ثم المسندة إليه.
    // طلبية أكّدها عامل وأُسندت لآخر لا تُحسب مؤكدة/مسلمة للاثنين.
    const ownerId = o.confirmed_by_id || o.assigned_to_id || o.worked_by_id;
    const isOwner = Number(ownerId) === Number(workerId);
    const isAssigned = Number(o.assigned_to_id) === Number(workerId);
    // المسلمة المنسوبة بأمر ميلود تُحسب ولو سبقت إعادة تعيين الحساب،
    // لكنها لا تتجاوز أبدًا حد Sara 2026-12-26 ولا فلتر الفترة.
    const allDelivered = [CONF004_DELIVERED_SOURCE, ADM001_DELIVERED_SOURCE,
      CONF004_CONFIRMED_FROM_SOURCE, ADM001_CONFIRMED_BEFORE_SOURCE,
      CONF004_DELIVERED_85_SOURCE, ADM001_DELIVERED_REST_SOURCE, ADM001_PREVIOUS_DELIVERED_SOURCE].includes(o.assignment_source) && ship?.status_code === 'DTR';
    const assignedDay = dayOf(o.assigned_at, orderDay);
    // كل عدّاد بيوم حدثه وحده (ميلود 2026-12-27): المؤكدة بتاريخ
    // تأكيدها لا تاريخ دخول الطلبية، فطلبية دخلت بالأمس وأُكّدت اليوم
    // تُحسب مؤكدة اليوم. حد Sara 2026-12-26 يطبق على يوم الحدث نفسه
    // عبر effectiveFrom، فلا بوابة بيوم دخول الطلبية تحجب حدثًا لاحقًا.
    // والمرفوعة للشركة فعلًا أو يدويًا تبقى مؤكدة في العدد للحساب.
    if (isAssigned && inRange(assignedDay) && (allDelivered || afterReset(o.assigned_at, o.created_at))) assigned++;
    // v425: مؤكدة مختومة بلحظة إدخالها دفعة واحدة وطلبيتها أقدم
    // تُحسب بتاريخ طلبيتها، لا بيوم الدفعة (495 في آخر أسبوع).
    const entryStamped = o.confirmed_at && o.created_at
      && o.confirmed_at === o.created_at && orderDay < dayOf(o.created_at);
    const confirmedDay = entryStamped ? orderDay
      : dayOf(o.confirmed_at, dayOf(o.created_at, orderDay));
    // مؤكدة ثم ملغاة لا تُحسب مؤكدة أبدًا ولو بقي confirmed_by عليها.
    if (isOwner && !isCancelledStatusText(o.status)
      && (isConfirmedStatus(o.status) || !!uploadShip)
      && inRange(confirmedDay)
      && (allDelivered || afterReset(o.confirmed_at || o.created_at, o.created_at))) confirmed++;
    const cancelledDay = dayOf(o.cancelled_at, orderDay);
    if (isOwner && isCancelledStatusText(o.status) && inRange(cancelledDay)
      && afterReset(o.cancelled_at || o.updated_at, o.created_at)) cancelled++;
    if (isOwner && (uploadShip || isManual) && inRange(uploadDay) && (allDelivered || afterReset(uploadAt, o.created_at))) uploaded++;
    if (isOwner && ship?.status_code === 'DTR' && inRange(deliveredDay)
      && (allDelivered || afterReset(shipAt, o.updated_at || o.created_at))) delivered++;
    if (isOwner && ['RTS','OTR','RCV','RTRN'].includes(ship?.status_code || '')
      && inRange(deliveredDay) && afterReset(shipAt, o.updated_at || o.created_at)) returned++;
  }
  // شحنات شركة مسلمة منسوبة للعامل بلا طلبية محلية مرتبطة: تُحسب
  // مسلمة له مرة واحدة بيوم تسليمها، والمرتبطة محسوبة أعلاه لمالكها
  // وحده فلا ازدواج بين عاملين.
  for (const cs of companyShips) {
    if (cs.status_code !== 'DTR' || Number(cs.attributed_worker_id) !== Number(workerId)) continue;
    const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(cs.ref_number || ''))?.[1] || 0);
    const linkedId = refId || orderByCode.get(cs.code) || 0;
    if (linkedId && allOrderIds.has(linkedId)) continue;
    const day = dayOf(cs.delivered_or_returned_date || cs.delivery_date,
      dayOf(cs.company_created_at || cs.updated_at));
    if (!inRange(day)) continue;
    if (!afterReset(cs.delivered_or_returned_date || cs.delivery_date || cs.updated_at, cs.company_created_at)) continue;
    assigned++; confirmed++; uploaded++; delivered++;
  }
  return { assigned, confirmed, delivered, returned, uploaded, cancelled,
    confirmationRate: assigned ? Math.min(100, Math.round((confirmed / assigned) * 100)) : null,
    deliveryRate: uploaded ? Math.min(100, Math.round((delivered / uploaded) * 100)) : null,
    resetAt: baseline || null };
}
export function workerEarnings(db, workerId, from = '', to = '') {
  ensureWorkerCodes(db);
  const user = publicPerson(db.prepare('SELECT id,username,full_name,person_code,role,active,worker_code,product_assignment_enabled,assigned_product,last_seen_at,created_at FROM users WHERE id=?').get(workerId));
  if (!user) return null;
  // طلب ميلود 2026-12-26 أخيرًا: Sara CONF-004 صفر مستلمة والعد من
  // اليوم، فيُحذف معرفها من كل مسلمة سابقة قبل حساب أرباحها مباشرة
  // حتى لا تعود للظهور ولو أعادتها نسخة أقدم أو استعادة قاعدة.
  if (user.personCode === 'CONF-004') {
    try { zeroConf004DeliveredBeforeToday(db); } catch (e) { console.warn('تعذر تصفير مسلمة CONF-004 قبل حساب الأرباح:', e.message); }
  }
  const comp = db.prepare('SELECT * FROM worker_compensation WHERE user_id=?').get(workerId)
    || { type: 'commission', basis: 'delivered', amount: 0, currency: 'LYD' };
  const stats = workerStats(db, workerId, from, to);
  const basisCount = comp.basis === 'confirmed' ? stats.confirmed : stats.delivered;
  const due = comp.type === 'salary' ? Number(comp.amount) || 0 : basisCount * (Number(comp.amount) || 0);
  return { user, compensation: { type: comp.type, basis: comp.basis, amount: Number(comp.amount) || 0,
      currency: comp.currency || 'LYD' },
    stats, basisCount, due, resetAt: stats.resetAt || null,
    deliveredEarnings: stats.delivered * (comp.type === 'commission' ? Number(comp.amount) || 0 : 0),
    confirmedEarnings: stats.confirmed * (comp.type === 'commission' ? Number(comp.amount) || 0 : 0),
    from, to };
}
