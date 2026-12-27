import { getSetting, setSetting } from './db.js';
import { canonicalOrderStatus, createNotification, ensureCrmTables } from './crm.js';
import { escTelegram, tgBold, tgCode, formatTelegramMessage, telegramRefCard } from './telegram.js';

export const WORK_MONITOR_DEFAULTS = Object.freeze({
  start: '09:00', end: '19:00', timezone: 'Africa/Algiers',
});
// الأكثر استعمالًا عند تجار المنصة أولًا، ثم كل المناطق الزمنية العالمية
// التي يعرفها Node/ICU (أكثر من 400 منطقة) حتى يختار كل تاجر منطقته
// مهما كان بلد المؤكدين الذين يعمل معهم، دون قائمة ناقصة تُصان يدويًا.
const COMMON_WORK_MONITOR_TIMEZONES = [
  'Africa/Algiers','Africa/Tripoli','Africa/Tunis','Africa/Casablanca','Africa/Cairo',
  'Europe/Paris','Europe/London','Europe/Berlin','Europe/Madrid','Europe/Rome',
  'Asia/Dubai','Asia/Riyadh','Asia/Qatar','Asia/Kuwait','Asia/Baghdad','Asia/Beirut',
  'America/New_York','America/Chicago','America/Denver','America/Los_Angeles','UTC',
];
export const WORK_MONITOR_TIMEZONES = Object.freeze([...new Set([
  ...COMMON_WORK_MONITOR_TIMEZONES,
  ...(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []),
])]);
const OTHER_STATUSES = ['خارج التغطية','مغلق','خارج الخدمة','لم يتم الرد'];
const parseTime = (v) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim());
  return m ? { text: `${m[1]}:${m[2]}`, minutes: Number(m[1]) * 60 + Number(m[2]) } : null;
};
export function validWorkTimezone(v) {
  try { new Intl.DateTimeFormat('en', { timeZone: String(v || '') }).format(); return true; }
  catch { return false; }
}
export function normalizeWorkMonitorConfig(input = {}) {
  const start = parseTime(input.start ?? input.workStart);
  const end = parseTime(input.end ?? input.workEnd);
  const timezone = String(input.timezone ?? input.workTimezone ?? '').trim();
  if (!start || !end) return { error: 'وقت بداية العمل ونهايته يجب أن يكونا بصيغة HH:MM' };
  if (end.minutes <= start.minutes) return { error: 'نهاية وقت العمل يجب أن تكون بعد بدايته في اليوم نفسه' };
  if (!validWorkTimezone(timezone)) return { error: 'المنطقة الزمنية غير صالحة' };
  return { start: start.text, end: end.text, timezone };
}
export function getWorkMonitorConfig(db) {
  const raw = {
    start: getSetting(db, 'workMonitorStart', WORK_MONITOR_DEFAULTS.start),
    end: getSetting(db, 'workMonitorEnd', WORK_MONITOR_DEFAULTS.end),
    timezone: getSetting(db, 'workMonitorTimezone', WORK_MONITOR_DEFAULTS.timezone),
  };
  const cfg = normalizeWorkMonitorConfig(raw);
  return cfg.error ? { ...WORK_MONITOR_DEFAULTS } : cfg;
}
export function saveWorkMonitorConfig(db, input) {
  const cfg = normalizeWorkMonitorConfig(input);
  if (cfg.error) return cfg;
  setSetting(db, 'workMonitorStart', cfg.start);
  setSetting(db, 'workMonitorEnd', cfg.end);
  setSetting(db, 'workMonitorTimezone', cfg.timezone);
  return cfg;
}

// بطاقة «خصائص التتبع» في الإعدادات (ميلود 2026-12-27): التحكم في
// خصائص التتبع والإشعارات والوقت وأنيميشن الفقاعات من مكان واحد.
// هذه العتبات تحكم المنصة نفسها (أنيميشن/أولوية/إشعار عادي)،
// وعتبات تيليغرام في بوب أب الربط تحكم رسالة تيليغرام وحدها.
export const TRACKING_DEFAULTS = Object.freeze({
  enabled: true, bubbleAnimation: true, rowAnimation: true,
  priorityFirst: true, platformNotifications: true, notificationSound: true,
  thresholds: Object.freeze({
    newIdleMinutes: 60, confirmedMinutes: 30, deferredMinutes: 30,
    otherHours: 3, stuckHours: 48, stuckAttempts: 3, noUpdateHours: 24,
  }),
});
const TRACKING_RANGES = {
  newIdleMinutes: [5, 1440], confirmedMinutes: [5, 1440],
  deferredMinutes: [5, 1440], otherHours: [1, 168],
  stuckHours: [1, 720], stuckAttempts: [1, 20], noUpdateHours: [1, 720],
};
export function normalizeTrackingConfig(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return { error: 'خصائص التتبع غير صالحة' };
  const out = { thresholds: { ...TRACKING_DEFAULTS.thresholds } };
  for (const key of ['enabled', 'bubbleAnimation', 'rowAnimation',
    'priorityFirst', 'platformNotifications', 'notificationSound']) {
    if (input[key] === undefined) out[key] = TRACKING_DEFAULTS[key];
    else if (typeof input[key] === 'boolean') out[key] = input[key];
    else return { error: `خاصية التتبع ${key} يجب أن تكون مفعّلة أو معطّلة` };
  }
  const th = input.thresholds && typeof input.thresholds === 'object' ? input.thresholds : {};
  for (const [key, [min, max]] of Object.entries(TRACKING_RANGES)) {
    if (th[key] === undefined) continue;
    const v = Number(th[key]);
    if (!Number.isFinite(v) || v < min || v > max)
      return { error: `عتبة التتبع ${key} يجب أن تكون بين ${min} و${max}` };
    out.thresholds[key] = Math.round(v);
  }
  return out;
}
export function getTrackingConfig(db) {
  let raw = {};
  try { raw = JSON.parse(getSetting(db, 'trackingFeatures', '{}')) || {}; } catch { raw = {}; }
  const cfg = normalizeTrackingConfig(raw);
  return cfg.error ? normalizeTrackingConfig({}) : cfg;
}
export function saveTrackingConfig(db, input) {
  const cfg = normalizeTrackingConfig(input);
  if (cfg.error) return cfg;
  setSetting(db, 'trackingFeatures', JSON.stringify(cfg));
  return cfg;
}

const dtfCache = new Map();
function formatter(timezone) {
  if (!dtfCache.has(timezone)) dtfCache.set(timezone, new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }));
  return dtfCache.get(timezone);
}
export function zonedParts(date, timezone) {
  const parts = Object.fromEntries(formatter(timezone).formatToParts(date)
    .filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return { year: parts.year, month: parts.month, day: parts.day,
    hour: parts.hour % 24, minute: parts.minute, second: parts.second || 0 };
}
function zonedToUtc({ year, month, day, hour = 0, minute = 0, second = 0 }, timezone) {
  let guess = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(guess), timezone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = Date.UTC(year, month - 1, day, hour, minute, second) - asUtc;
    if (!diff) break;
    guess += diff;
  }
  return new Date(guess);
}
const addLocalDays = ({ year, month, day }, days) => {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};
function workWindow(localDay, cfg) {
  const s = parseTime(cfg.start), e = parseTime(cfg.end);
  return {
    start: zonedToUtc({ ...localDay, hour: Math.floor(s.minutes / 60), minute: s.minutes % 60 }, cfg.timezone),
    end: zonedToUtc({ ...localDay, hour: Math.floor(e.minutes / 60), minute: e.minutes % 60 }, cfg.timezone),
  };
}
export function isWorkTime(now, cfg) {
  const p = zonedParts(now, cfg.timezone);
  const mins = p.hour * 60 + p.minute + p.second / 60;
  return mins >= parseTime(cfg.start).minutes && mins < parseTime(cfg.end).minutes;
}
// أول لحظة عمل تُحتسب منها الطلبية: داخل العمل لحظتها نفسها، قبل
// البداية بداية اليوم نفسه، وبعد النهاية بداية اليوم الموالي. وقت
// الطلبية الأصلي لا يتغير أبدًا، هذا حساب افتراضي للمراقبة فقط.
export function effectiveWorkStart(value, cfg) {
  const at = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(at.getTime())) return null;
  const p = zonedParts(at, cfg.timezone);
  const mins = p.hour * 60 + p.minute + p.second / 60;
  if (mins < parseTime(cfg.start).minutes) return workWindow(p, cfg).start;
  if (mins >= parseTime(cfg.end).minutes) return workWindow(addLocalDays(p, 1), cfg).start;
  return at;
}
// عمر العمل بالدقائق: لا يُحتسب الليل ولا ما بعد النهاية، فيتجمد
// العمر عند نهاية اليوم ويستأنف من بداية اليوم الموالي تلقائيًا.
export function workAgeMinutes(value, now, cfg) {
  const from = effectiveWorkStart(value, cfg);
  if (!from || now <= from) return 0;
  let total = 0;
  let day = zonedParts(from, cfg.timezone);
  for (let i = 0; i < 370; i++) {
    const w = workWindow(day, cfg);
    const a = Math.max(from.getTime(), w.start.getTime());
    const b = Math.min(now.getTime(), w.end.getTime());
    if (b > a) total += b - a;
    if (w.end >= now) break;
    day = addLocalDays(day, 1);
  }
  return total / 60000;
}

const iso = (v) => {
  const t = Date.parse(v || '');
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
};
const ownerId = (o) => Number(o.assigned_to_id || o.worked_by_id || o.confirmed_by_id || 0) || null;
const orderLabel = (o) => `طلبية #${o.id}${o.customer_name ? ` — ${o.customer_name}` : ''}${o.product ? ` · ${o.product}` : ''}`;
// مرجع الطلبية في كل رسالة: معرفها في قاعدة البيانات ورقم هاتفها
// دائمًا، وكود تتبع شركة التوصيل لو متوفر — يتوفر فقط في الشحنات
// بعد الشحن، قبل الشحن غير متوفر فلا يُذكر أبدًا.
export const orderRefLine = (o) => telegramRefCard({ id: o.id, phone: o.phone || '', trackingCode: o.tracking_code || '' });
export const orderRefs = (rows) => rows.map((o) => ({
  id: o.id, phone: o.phone || '', trackingCode: o.tracking_code || '',
}));
// تنبيهات تيليغرام الجماعية (إصلاح 2026-12-27): كانت الرسالة تحمل
// القائمة كاملة ومفتاحها هو عضوية المجموعة كلها، فأي تغيّر صغير
// (شحنة واحدة دخلت/خرجت/زادت محاولاتها) أعاد إرسال 55 شحنة بعد
// 3 دقائق. الآن كل مجموعة لها مفتاح ثابت وعناصر بهويات ثابتة،
// والإرسال بالتغييرات الجديدة فقط (planWorkMonitorTelegram أدناه)
// وبسقف أسطر، فلا قوائم طويلة متكررة ولا متداخلة.
export const TELEGRAM_GROUP_MAX_LINES = 5; // بطاقات مفصلة: 5 تكفي للعين، والباقي «أخرى في المنصة»
export const TELEGRAM_GROUP_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const cappedLines = (lines) => lines.length <= TELEGRAM_GROUP_MAX_LINES
  ? lines.join('\n\n')
  : [...lines.slice(0, TELEGRAM_GROUP_MAX_LINES),
     `… و${tgBold(lines.length - TELEGRAM_GROUP_MAX_LINES)} أخرى في المنصة`].join('\n\n');
const refsText = (rows) => cappedLines(rows.map(orderRefLine));
function telegramGroupEvent({ feature, groupKey, legacyPrefix, icon, title, intro, hint, items, refs }) {
  return { feature, groupKey, legacyPrefix, icon: icon || '⚠️', title, intro, hint: hint || '', items,
    refs: refs || [], key: `work-monitor:telegram:group:${groupKey}`,
    body: formatTelegramMessage({ icon: icon || '⚠️', title, summary: intro,
      lines: [cappedLines(items.map((i) => i.line))], hint: hint || '' }) };
}

export function evaluateWorkMonitor(db, {
  now = new Date(), user = null, presence = new Map(), workspaceId = 1,
  createPlatformNotifications = true, conditions = {}, tracking = null,
} = {}) {
  const trk = tracking ? (normalizeTrackingConfig(tracking).error ? getTrackingConfig(db) : normalizeTrackingConfig(tracking)) : getTrackingConfig(db);
  // شروط ديناميكية يملؤها صاحب البزنس في بوب أب تيليغرام؛ بلا ضبط
  // تبقى العتبات المتفق عليها (ساعة/نصف ساعة/3-4-6 ساعات/48 ساعة).
  const cond = (feature, param, fallback) => {
    const v = Number(conditions?.[feature]?.[param]);
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  ensureCrmTables(db);
  try { db.exec('ALTER TABLE orders ADD COLUMN callback_at TEXT'); } catch { /* موجود */ }
  const cfg = getWorkMonitorConfig(db);
  const active = isWorkTime(now, cfg);
  const empty = { config: cfg, tracking: trk, active: active && trk.enabled,
    workTimeActive: active, serverNow: now.toISOString(),
    priorityOrderIds: [], animatedOrderIds: [], bubbleAlerts: {},
    bubbleAttentionOrderIds: [], bubbleAttentionShipmentCodes: [],
    orderBubbleAllAlert: false, shipmentBubbleAlerts: {},
    shipmentWorkerBubbleAlerts: {}, animatedShipmentCodes: [],
    telegramEvents: [], counts: {} };
  if (!active || !trk.enabled) return empty;

  const orders = db.prepare(`SELECT o.*,
      (SELECT MAX(e.created_at) FROM order_events e
        WHERE e.order_id=o.id AND e.type='status' AND e.to_value=o.status) AS status_since_event,
      EXISTS(SELECT 1 FROM shipments s WHERE s.order_id=o.id) AS has_shipment,
      EXISTS(SELECT 1 FROM company_shipments cs WHERE cs.ref_number='ORD-'||o.id) AS has_company_shipment,
      COALESCE((SELECT cs.code FROM company_shipments cs WHERE cs.ref_number='ORD-'||o.id ORDER BY cs.company_created_at DESC LIMIT 1),
        (SELECT s.code FROM shipments s WHERE s.order_id=o.id AND s.code<>'' LIMIT 1), '') AS tracking_code
    FROM orders o WHERE COALESCE(o.hidden_from_table,0)=0 ORDER BY o.id ASC`).all();
  const users = new Map(db.prepare(`SELECT id,username,full_name,person_code,worker_code,role,active,last_seen_at
    FROM users WHERE workspace_id IS NULL OR workspace_id=1`).all().map((u) => [u.id, u]));
  const workerName = (id) => {
    const u = users.get(Number(id));
    return u ? (u.full_name || u.username || `#${id}`) : 'غير مسندة لعامل';
  };
  const statusOf = (o) => canonicalOrderStatus(o.status) || 'بدون حالة';
  const statusSince = (o) => iso(o.status_since_event)
    || (statusOf(o) === 'مؤكدة' || statusOf(o) === 'مؤكدة مؤجلة' ? iso(o.confirmed_at) : '')
    || (statusOf(o) === 'ملغاة' ? iso(o.cancelled_at) : '')
    || iso(o.updated_at) || iso(o.created_at);
  const uploaded = (o) => statusOf(o) === 'مرفوعة لشركة التوصيل'
    || o.status === 'تم الرفع إلى شركة التوصيل يدويًا' || o.has_shipment || o.has_company_shipment;
  const visibleToUser = (o) => !user || user.role === 'admin'
    || [o.assigned_to_id, o.worked_by_id, o.confirmed_by_id].some((id) => Number(id) === Number(user.id));
  const result = { ...empty, priorityOrderIds: [], animatedOrderIds: [],
    bubbleAlerts: {}, bubbleAttentionOrderIds: [],
    bubbleAttentionShipmentCodes: [], orderBubbleAllAlert: false,
    shipmentBubbleAlerts: {}, shipmentWorkerBubbleAlerts: {},
    animatedShipmentCodes: [],
    telegramEvents: [], counts: {} };
  const ownerIds = (row) => [...new Set([row.assigned_to_id, row.worked_by_id,
    row.confirmed_by_id, row.attributed_worker_id]
    .map(Number).filter((id) => id > 0))];
  const visibleCount = (rows) => rows.filter((row) => visibleToUser(row.o || row)).length;
  const platform = (event) => {
    if (!createPlatformNotifications || !trk.platformNotifications) return;
    createNotification(db, { role: 'admin', url: '/orders', entity: 'order',
      entityId: event.orderId || '', ...event, entityId: event.orderId || event.entityId || '' });
    const workerIds = event.workerIds || (event.workerId ? [event.workerId] : []);
    for (const workerId of workerIds) createNotification(db, { userId: workerId, url: '/orders',
      entity: 'order', entityId: event.orderId || '', type: event.type, title: event.title,
      body: event.body, dedupeKey: `${event.dedupeKey}:worker:${workerId}` });
  };
  // إشعار جماعي: المدير يرى المجموع كله، وكل عامل تأكيد يرى إشعاره
  // هو بعدد طلبياته/شحناته وحدها وأول طلبية له، لا إشعار أول عامل
  // في المجموعة وحده ولا عدد طلبيات غيره (فحص حساب عامل 2026-12-27).
  const platformGroup = (event) => {
    if (!createPlatformNotifications || !trk.platformNotifications || !event.rows?.length) return;
    const rows = event.rows.map((row) => row.o || row);
    createNotification(db, { role: 'admin', url: '/orders', entity: 'order',
      entityId: rows.find((row) => row.order_id || row.id)?.order_id
        || rows.find((row) => row.order_id || row.id)?.id || '',
      type: event.type, title: event.title, body: event.body(rows),
      dedupeKey: event.dedupeKey });
    const byWorker = new Map();
    for (const row of rows) for (const workerId of ownerIds(row)) {
      if (!byWorker.has(workerId)) byWorker.set(workerId, []);
      byWorker.get(workerId).push(row);
    }
    for (const [workerId, ownRows] of byWorker) createNotification(db, {
      userId: workerId, url: '/orders', entity: 'order',
      entityId: ownRows.find((row) => row.order_id || row.id)?.order_id
        || ownRows.find((row) => row.order_id || row.id)?.id || '',
      type: event.type, title: event.title, body: event.body(ownRows),
      dedupeKey: `${event.dedupeKey}:worker:${workerId}` });
  };
  const bubble = (status, order) => {
    if (!visibleToUser(order)) return;
    if (trk.bubbleAnimation) {
      result.bubbleAlerts[status] = true;
      result.orderBubbleAllAlert = true;
      // v384: معرفات الطلبيات المحتاجة نفسها، حتى تحرّك الواجهة
      // فقاعة العدد التي تحتوي هذه الطلبية حرفيًا فقط — منتجًا
      // وحالةً وعددًا — لا كل فقاعات الموقع بتنبيه عام واحد.
      if (!result.bubbleAttentionOrderIds.includes(order.id))
        result.bubbleAttentionOrderIds.push(order.id);
    }
    if (trk.rowAnimation && !result.animatedOrderIds.includes(order.id)) result.animatedOrderIds.push(order.id);
  };

  // 1) الجديدة بلا عمل: ساعة كاملة من وقت العمل الفعلي.
  const recentWorkerEvents = db.prepare(`SELECT e.actor_id,e.created_at,o.created_at AS order_created_at
    FROM order_events e JOIN orders o ON o.id=e.order_id
    WHERE e.actor_id IS NOT NULL AND e.type IN ('status','calls','notes','order_notes','quantity','variant','zone')
      AND e.created_at>=?`).all(new Date(now.getTime() - 30 * 60000).toISOString());
  const newUntouched = [];
  const idleTelegramItems = [];
  const idleTelegramRefs = [];
  const idleMinutes = cond('new_idle', 'minutes', 60);
  for (const o of orders) {
    if (statusOf(o) !== 'بدون حالة' || o.worked_at || uploaded(o)) continue;
    const age = workAgeMinutes(o.created_at, now, cfg);
    const trackMinutes = trk.thresholds.newIdleMinutes;
    if (age < Math.min(idleMinutes, trackMinutes)) continue;
    newUntouched.push(o);
    const wid = ownerId(o);
    const onlineAt = wid ? Math.max(presence.get(`${workspaceId}:${wid}`) || 0,
      Date.parse(users.get(wid)?.last_seen_at || '') || 0) : 0;
    const online = onlineAt && now.getTime() - onlineAt <= 60000;
    const busyOnNewer = !!wid && online && recentWorkerEvents.some((e) =>
      Number(e.actor_id) === wid && Date.parse(e.order_created_at) > Date.parse(o.created_at));
    if (age >= trackMinutes) {
      // قبل الشحن: فقاعة «بدون حالة» وفقاعة «الكل» في الطلبيات
      // تتحركان مع الصف، بنفس مفتاح أنيميشن الفقاعات في الإعدادات.
      bubble('بدون حالة', o);
      if (trk.priorityFirst && visibleToUser(o)
        && !result.priorityOrderIds.includes(o.id)) result.priorityOrderIds.push(o.id);
    }
    if (age >= trackMinutes) platform({ type: 'work_monitor_new', orderId: o.id, workerIds: ownerIds(o),
      title: `طلبية جديدة بلا عمل منذ ${trackMinutes} دقيقة`,
      body: `${orderLabel(o)} · العامل: ${workerName(wid)} · عمرها في وقت العمل ${Math.floor(age)} دقيقة ولم يتم العمل عليها`,
      dedupeKey: `work-monitor:new${trackMinutes}:${o.id}:${iso(o.created_at)}` });
    if (age >= idleMinutes && !busyOnNewer) {
      idleTelegramItems.push({ id: `${o.id}@${iso(o.created_at)}`,
        line: `${orderRefLine(o)}${o.customer_name ? `\n👤 الزبون: ${escTelegram(o.customer_name)}` : ''}${o.product ? `\n📦 المنتج: ${escTelegram(o.product)}` : ''}\n🧑‍💼 العامل: ${escTelegram(workerName(wid))} · ⏱ ${tgBold(Math.floor(age))} دقيقة بلا عمل` });
      idleTelegramRefs.push(...orderRefs([o]));
    }
    // لا بوب أب وسط الشاشة (ميلود 2026-12-27): عند ضعف العتبة
    // إشعار عادي فقط، وتيليغرام كما كان.
    if (age >= trackMinutes * 2) platform({ type: 'work_monitor_new', orderId: o.id, workerIds: ownerIds(o),
      title: 'يرجى العمل على هذه الطلبية',
      body: `${orderLabel(o)} · عمرها أكثر من ${trackMinutes * 2} دقيقة في وقت العمل (${Math.floor(age)} دقيقة) ولم يتم العمل عليها بعد.`,
      dedupeKey: `work-monitor:new${trackMinutes * 2}:${o.id}:${iso(o.created_at)}` });
  }
  if (idleTelegramItems.length) result.telegramEvents.push(telegramGroupEvent({
    feature: 'new_idle', groupKey: 'new_idle',
    legacyPrefix: 'work-monitor:telegram:new',
    icon: '😴', title: 'عامل لا يعمل الآن على طلبيات جديدة',
    intro: `يوجد ${tgBold(idleTelegramItems.length)} طلبية جديدة بلا عمل منذ أكثر من ${tgBold(idleMinutes)} دقيقة في وقت العمل.`,
    hint: 'راجع العامل المسندة إليه وابدأ بالأقدم.',
    items: idleTelegramItems, refs: idleTelegramRefs }));
  result.counts.newUntouchedOverHour = visibleCount(newUntouched);

  // 2) المؤكدة غير المرفوعة: نصف ساعة أنيميشن، ساعة تيليغرام بالعدد.
  const confirmed = orders.filter((o) => statusOf(o) === 'مؤكدة' && !uploaded(o));
  const confirmedMinutes = cond('confirmed_unuploaded', 'minutes', 60);
  const confirmed30 = confirmed.filter((o) => workAgeMinutes(statusSince(o), now, cfg) >= trk.thresholds.confirmedMinutes);
  const confirmed60 = confirmed.filter((o) => workAgeMinutes(statusSince(o), now, cfg) >= confirmedMinutes);
  confirmed30.forEach((o) => bubble('مؤكدة', o));
  if (confirmed30.length) platformGroup({ type: 'work_monitor_confirmed', rows: confirmed30,
    title: `مؤكدة لم تُرفع منذ ${trk.thresholds.confirmedMinutes} دقيقة`,
    body: (rows) => `يوجد ${rows.length} طلبية مؤكدة عمر أقدمها أكثر من ${trk.thresholds.confirmedMinutes} دقيقة ولم تُرفع بعد`,
    dedupeKey: `work-monitor:confirmed${trk.thresholds.confirmedMinutes}:${confirmed30.map((o) => o.id).join(',')}` });
  if (confirmed60.length) {
    result.telegramEvents.push(telegramGroupEvent({
      feature: 'confirmed_unuploaded', groupKey: 'confirmed_unuploaded',
      legacyPrefix: 'work-monitor:telegram:confirmed',
      icon: '📤', title: 'طلبيات مؤكدة لم تُرفع بعد',
      intro: `يوجد ${tgBold(confirmed60.length)} طلبية مؤكدة لم تُرفع لشركة التوصيل منذ أكثر من ${tgBold(confirmedMinutes)} دقيقة في وقت العمل.`,
      hint: 'ارفعها من صفحة الطلبيات حتى لا يتأخر الشحن.',
      items: confirmed60.map((o) => ({ id: `${o.id}@${statusSince(o)}`, line: orderRefLine(o) })),
      refs: orderRefs(confirmed60) }));
    platformGroup({ type: 'work_monitor_confirmed', rows: confirmed60,
      title: 'مؤكدة لم تُرفع منذ ساعة',
      body: (rows) => `يوجد ${rows.length} طلبية مؤكدة لم يتم رفعها بعد`,
      dedupeKey: `work-monitor:confirmed60:${confirmed60.map((o) => o.id).join(',')}` });
  }
  result.counts.confirmedOver30 = visibleCount(confirmed30);
  result.counts.confirmedOver60 = visibleCount(confirmed60);

  // 3) مؤكدة مؤجلة من تاريخ رفعها، والمؤجلة غير المؤكدة من تاريخ
  // إعادة الاتصال المتفق عليه: نصف ساعة أنيميشن، ساعة تيليغرام.
  const deferredGroups = [
    { status: 'مؤكدة مؤجلة', feature: 'deferred_confirmed', label: 'مؤكدة مؤجلة', at: (o) => o.deferred_upload_at,
      rows: orders.filter((o) => statusOf(o) === 'مؤكدة مؤجلة' && !uploaded(o)) },
    { status: 'مؤجلة', feature: 'callback_due', label: 'مؤجلة لإعادة الاتصال', at: (o) => o.callback_at,
      rows: orders.filter((o) => statusOf(o) === 'مؤجلة' && !uploaded(o)) },
  ];
  for (const group of deferredGroups) {
    const groupMinutes = cond(group.feature, 'minutes', 60);
    const over30 = group.rows.filter((o) => group.at(o) && workAgeMinutes(group.at(o), now, cfg) >= trk.thresholds.deferredMinutes);
    const over60 = group.rows.filter((o) => group.at(o) && workAgeMinutes(group.at(o), now, cfg) >= groupMinutes);
    over30.forEach((o) => bubble(group.status, o));
    if (over30.length) platformGroup({ type: 'work_monitor_deferred', rows: over30,
      title: `${group.label} تحتاج انتباهًا`,
      body: (rows) => `يوجد ${rows.length} طلبية ${group.label} مرّ على موعدها أكثر من ${trk.thresholds.deferredMinutes} دقيقة في وقت العمل`,
      dedupeKey: `work-monitor:${group.status}:${trk.thresholds.deferredMinutes}:${over30.map((o) => `${o.id}@${group.at(o)}`).join(',')}` });
    if (over60.length) {
      result.telegramEvents.push(telegramGroupEvent({
        feature: group.feature, groupKey: group.feature,
        legacyPrefix: `work-monitor:telegram:${group.status}:`,
        icon: group.feature === 'deferred_confirmed' ? '⏰' : '📞',
        title: `طلبيات ${group.label} لم يتم التعامل معها`,
        intro: `يوجد ${tgBold(over60.length)} طلبية ${group.label} مرّ على موعدها أكثر من ${tgBold(groupMinutes)} دقيقة في وقت العمل.`,
        hint: group.feature === 'deferred_confirmed'
          ? 'حان وقت رفعها لشركة التوصيل.' : 'اتصل بالزبائن في الموعد المتفق عليه.',
        items: over60.map((o) => ({ id: `${o.id}@${group.at(o)}`, line: orderRefLine(o) })),
        refs: orderRefs(over60) }));
      platformGroup({ type: 'work_monitor_deferred', rows: over60,
        title: `${group.label} منذ ساعة`,
        body: (rows) => `يوجد ${rows.length} طلبية ${group.label} لم يتم التعامل معها منذ أكثر من ساعة`,
        dedupeKey: `work-monitor:${group.status}:60:${over60.map((o) => `${o.id}@${group.at(o)}`).join(',')}` });
    }
    result.counts[group.status] = { over30: visibleCount(over30), over60: visibleCount(over60) };
  }

  // 4) الحالات الأخرى: 3 ساعات أنيميشن، 4 إشعار عادي، 6 تيليغرام.
  // لا بوب أب وسط الشاشة أبدًا (ميلود 2026-12-27).
  for (const status of OTHER_STATUSES) {
    const rows = orders.filter((o) => statusOf(o) === status && !uploaded(o))
      .map((o) => ({ o, age: workAgeMinutes(statusSince(o), now, cfg) }));
    const otherMinutes = cond('other_statuses', 'hours', 6) * 60;
    const over3 = rows.filter((x) => x.age >= trk.thresholds.otherHours * 60);
    const over4 = rows.filter((x) => x.age >= otherMinutes * 2 / 3);
    const over6 = rows.filter((x) => x.age >= otherMinutes);
    over3.forEach(({ o }) => bubble(status, o));
    if (over3.length) platformGroup({ type: 'work_monitor_other', rows: over3,
      title: `طلبيات «${status}» منذ ${trk.thresholds.otherHours} ساعات`,
      body: (rows) => `يوجد ${rows.length} طلبية «${status}» مرّ على تسجيل حالتها أكثر من ${trk.thresholds.otherHours} ساعات في وقت العمل`,
      dedupeKey: `work-monitor:${status}:${trk.thresholds.otherHours * 60}:${over3.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}` });
    if (over4.length) platformGroup({ type: 'work_monitor_other', rows: over4,
      title: `طلبيات «${status}» تحتاج عملًا الآن`,
      body: (rows) => `يوجد ${rows.length} طلبية «${status}» مرّ على تسجيل حالتها أكثر من 4 ساعات في وقت العمل. يرجى العمل عليها.`,
      dedupeKey: `work-monitor:${status}:240:${over4.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}` });
    if (over6.length) {
      result.telegramEvents.push(telegramGroupEvent({
        feature: 'other_statuses', groupKey: `other_statuses:${status}`,
        legacyPrefix: `work-monitor:telegram:${status}:`,
        icon: '🔕', title: `طلبيات «${status}» بلا انتباه`,
        intro: `يوجد ${tgBold(over6.length)} طلبية «${status}» بلا انتباه منذ أكثر من ${tgBold(otherMinutes / 60)} ساعات في وقت العمل.`,
        hint: 'أعد الاتصال بها أو غيّر حالتها حسب نتيجة المحاولة.',
        items: over6.map(({ o }) => ({ id: `${o.id}@${statusSince(o)}`, line: orderRefLine(o) })),
        refs: orderRefs(over6.map(({ o }) => o)) }));
      platformGroup({ type: 'work_monitor_other', rows: over6,
        title: `طلبيات «${status}» منذ 6 ساعات`,
        body: (rows) => `يوجد ${rows.length} طلبية «${status}» بلا انتباه منذ أكثر من 6 ساعات`,
        dedupeKey: `work-monitor:${status}:360:${over6.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}` });
    }
    result.counts[status] = { over3h: visibleCount(over3), over4h: visibleCount(over4), over6h: visibleCount(over6) };
  }

  // 5) الشحنات بعد الشحن فقط (كود التتبع متوفر هنا دائمًا): عالقة
  // أكثر من ساعات يضبطها صاحب البزنس أو محاولات اتصال يضبطها ولم
  // يتم التسليم، وبلا أي تحديث من الشركة منذ ساعات يضبطها.
  const TERMINAL = ['DTR', 'RTRN', 'RCV', 'RJCT'];
  let companyRows = [];
  try {
    companyRows = db.prepare(`SELECT cs.*,
        COALESCE(lo.id, o.id) AS order_id,
        COALESCE(lo.phone, o.phone) AS order_phone,
        COALESCE(lo.customer_name, o.customer_name) AS order_customer,
        COALESCE(lo.assigned_to_id, o.assigned_to_id) AS assigned_to_id,
        COALESCE(lo.worked_by_id, o.worked_by_id) AS worked_by_id,
        COALESCE(lo.confirmed_by_id, o.confirmed_by_id) AS confirmed_by_id
      FROM company_shipments cs
      LEFT JOIN shipments ls ON ls.id=(SELECT MIN(id) FROM shipments
        WHERE code=cs.code AND code<>'')
      LEFT JOIN orders lo ON lo.id=ls.order_id
      LEFT JOIN orders o ON cs.ref_number='ORD-'||o.id
      WHERE cs.status_code NOT IN (${TERMINAL.map(() => '?').join(',')})`).all(...TERMINAL);
  } catch { companyRows = []; }
  const shipRef = (s) => ({ id: s.order_id || null,
    phone: s.order_phone || s.recipient_mobile || '', tracking_code: s.code });
  const shipLine = (s) => telegramRefCard({ id: s.order_id || null, phone: s.order_phone || s.recipient_mobile || '', trackingCode: s.code });
  const stuckHours = cond('shipment_stuck', 'hours', 48);
  const stuckAttempts = cond('shipment_stuck', 'attempts', 3);
  const stuckAny = cond('shipment_stuck', 'modeAny', 1) >= 1;
  const TOWARD_CUSTOMER = new Set(['PKR','PKM','PKH','PKD','RITS','PRP',
    'PRPD','BMT','BMR','STD','OTD','DEX','HTR']);
  const towardRows = companyRows.filter((s) => TOWARD_CUSTOMER.has(s.status_code));
  const stuck = towardRows.filter((s) => {
    const created = Date.parse(s.company_created_at || '');
    const ageHours = Number.isFinite(created) ? (now.getTime() - created) / 3600000 : 0;
    const byHours = ageHours >= stuckHours;
    const byAttempts = Number(s.attempts || 0) >= stuckAttempts;
    return stuckAny ? (byHours || byAttempts) : (byHours && byAttempts);
  });
  if (stuck.length) {
    result.telegramEvents.push(telegramGroupEvent({
      feature: 'shipment_stuck', groupKey: 'shipment_stuck',
      legacyPrefix: 'work-monitor:telegram:stuck:',
      icon: '🚚', title: 'شحنات عالقة لم يتم تسليمها',
      intro: `يوجد ${tgBold(stuck.length)} شحنة عالقة (أكثر من ${tgBold(stuckHours)} ساعة ${stuckAny ? 'أو' : 'و'} ${tgBold(stuckAttempts)} محاولات اتصال فأكثر).`,
      hint: 'اتصل بالزبائن أو صعّدها لشركة التوصيل قبل أن ترجع.',
      items: stuck.map((s) => ({ id: s.code,
        line: `${shipLine(s)}\n📍 الحالة: ${escTelegram(s.status_name || s.status_code)} · 🔁 محاولات الاتصال: ${tgBold(s.attempts || 0)}` })),
      refs: orderRefs(stuck.map(shipRef)) }));
  }
  // إشعار المنصة للعالقة بعتبات بطاقة خصائص التتبع وحدها.
  const stuckPlatform = towardRows.filter((s) => {
    const created = Date.parse(s.company_created_at || '');
    const ageHours = Number.isFinite(created) ? (now.getTime() - created) / 3600000 : 0;
    return ageHours >= trk.thresholds.stuckHours
      || Number(s.attempts || 0) >= trk.thresholds.stuckAttempts;
  });
  if (stuckPlatform.length) platformGroup({ type: 'work_monitor_stuck', rows: stuckPlatform,
    title: 'شحنات عالقة لم يتم تسليمها',
    body: (rows) => `يوجد ${rows.length} شحنة عالقة أكثر من ${trk.thresholds.stuckHours} ساعة أو ${trk.thresholds.stuckAttempts} محاولات ولم يتم تسليمها`,
    dedupeKey: `work-monitor:stuck:${trk.thresholds.stuckHours}h:${trk.thresholds.stuckAttempts}a:${stuckPlatform.map((s) => s.code).join(',')}` });
  const noUpdateHours = cond('shipment_no_update', 'hours', 24);
  const noUpdate = towardRows.filter((s) => {
    const updated = Date.parse(s.company_updated_at || s.updated_at || '');
    return Number.isFinite(updated) && (now.getTime() - updated) / 3600000 >= noUpdateHours;
  });
  if (noUpdate.length) {
    result.telegramEvents.push(telegramGroupEvent({
      feature: 'shipment_no_update', groupKey: 'shipment_no_update',
      legacyPrefix: 'work-monitor:telegram:no-update:',
      icon: '📡', title: 'شحنات بلا تحديث من شركة التوصيل',
      intro: `يوجد ${tgBold(noUpdate.length)} شحنة بلا أي تحديث منذ أكثر من ${tgBold(noUpdateHours)} ساعة.`,
      hint: 'راجع شركة التوصيل بهذه الأكواد.',
      items: noUpdate.map((s) => ({ id: s.code,
        line: `${shipLine(s)}\n📍 آخر حالة: ${escTelegram(s.status_name || s.status_code)}` })),
      refs: orderRefs(noUpdate.map(shipRef)) }));
  }

  const noUpdatePlatform = towardRows.filter((s) => {
    const updated = Date.parse(s.company_updated_at || s.updated_at || '');
    return Number.isFinite(updated) && (now.getTime() - updated) / 3600000 >= trk.thresholds.noUpdateHours;
  });
  if (noUpdatePlatform.length) platformGroup({ type: 'work_monitor_no_update', rows: noUpdatePlatform,
    title: 'شحنات بلا تحديث من شركة التوصيل',
    body: (rows) => `يوجد ${rows.length} شحنة بلا أي تحديث منذ أكثر من ${trk.thresholds.noUpdateHours} ساعة`,
    dedupeKey: `work-monitor:no-update:${trk.thresholds.noUpdateHours}h:${noUpdatePlatform.map((s) => s.code).join(',')}` });

  // أنيميشن فقاعات التتبع بعد الشحن وأثناء التوصيل (ميلود
  // 2026-12-27): العالقة وبلا تحديث بعتبات بطاقة خصائص التتبع،
  // وتعذّر التسليم DEX/HTR فورًا. تتحرك فقاعة «قيد التوصيل»
  // وفقاعة حالة الشحنة نفسها وفقاعة عامل التتبع المسندة إليه،
  // والصف/البطاقة معها، في صفحة الطلبات والتتبع للمدير والعامل.
  // عتبات تيليغرام أعلاه تحكم رسالته، وهذه تحكم المنصة، والمفتاح
  // الواحد bubbleAnimation/rowAnimation في الإعدادات يوقف كليهما
  // قبل الشحن وبعده معًا.
  const failedPlatform = towardRows.filter((s) =>
    ['DEX', 'HTR'].includes(s.status_code));
  const attentionByCode = new Map();
  for (const s of [...stuckPlatform, ...noUpdatePlatform, ...failedPlatform])
    if (s.code) attentionByCode.set(s.code, s);
  const visibleShipment = (s) => !user || user.role === 'admin'
    || [s.assigned_to_id, s.worked_by_id, s.confirmed_by_id,
      s.attributed_worker_id].some((id) => Number(id) === Number(user.id));
  let shipmentAttention = 0;
  for (const s of attentionByCode.values()) {
    if (!visibleShipment(s)) continue;
    shipmentAttention++;
    if (trk.bubbleAnimation) {
      result.shipmentBubbleAlerts.all = true;
      result.shipmentBubbleAlerts[s.status_code] = true;
      result.shipmentWorkerBubbleAlerts.all = true;
      result.shipmentWorkerBubbleAlerts[String(Number(s.assigned_to_id) || 0)] = true;
      if (!result.bubbleAttentionShipmentCodes.includes(s.code))
        result.bubbleAttentionShipmentCodes.push(s.code);
    }
    if (trk.rowAnimation && !result.animatedShipmentCodes.includes(s.code))
      result.animatedShipmentCodes.push(s.code);
  }
  result.counts.shipmentStuck = stuck.filter((s) => visibleShipment(s)).length;
  result.counts.shipmentNoUpdate = noUpdate.filter((s) => visibleShipment(s)).length;
  result.counts.shipmentAttention = shipmentAttention;
  result.counts.shipmentFailed = failedPlatform.filter((s) => visibleShipment(s)).length;

  // 6) مخزون قليل: الكمية المدخلة للمتغير عند حدّ يضبطه صاحب البزنس.
  const lowStockMax = cond('low_stock', 'maxQty', 1);
  let lowStock = [];
  try {
    lowStock = db.prepare(`SELECT v.variant_name, v.sku, v.stock_initial, p.sheet_name
      FROM product_variants v JOIN products p ON p.id=v.product_id
      WHERE v.stock_initial IS NOT NULL AND v.stock_initial<=? ORDER BY v.stock_initial ASC`).all(lowStockMax);
  } catch { lowStock = []; }
  if (lowStock.length) {
    result.telegramEvents.push(telegramGroupEvent({
      feature: 'low_stock', groupKey: 'low_stock',
      legacyPrefix: 'work-monitor:telegram:low-stock:',
      icon: '📦', title: 'مخزون قليل',
      intro: `يوجد ${tgBold(lowStock.length)} متغير مخزونه المدخل ${tgBold(lowStockMax)} أو أقل.`,
      hint: 'زوّد المخزون أو أوقف الإعلان عنها قبل نفادها.',
      items: lowStock.map((v) => ({ id: v.sku || `${v.sheet_name}:${v.variant_name || ''}`,
        line: `📦 ${tgBold(`${v.sheet_name}${v.variant_name ? ' — ' + v.variant_name : ''}`)}${v.sku ? `\n🏷 SKU: ${tgCode(v.sku)}` : ''}\n🔢 الكمية: ${tgBold(v.stock_initial)}` })),
      refs: [] }));
  }
  result.counts.lowStock = user && user.role !== 'admin' ? 0 : lowStock.length;

  result.priorityOrderIds.sort((a, b) => {
    const oa = orders.find((o) => o.id === a), ob = orders.find((o) => o.id === b);
    return Date.parse(oa?.created_at || 0) - Date.parse(ob?.created_at || 0) || a - b;
  });
  return result;
}

export function claimWorkMonitorTelegram(db, event) {
  ensureCrmTables(db);
  const info = db.prepare(`INSERT OR IGNORE INTO automation_runs
    (rule_key,entity,entity_id,action,details,dedupe_key,created_at)
    VALUES('work_monitor','telegram','',?,?,?,?)`)
    .run(event.title, event.body, event.key, new Date().toISOString());
  return info.changes > 0;
}
export function workMonitorTelegramSent(db, key) {
  ensureCrmTables(db);
  return !!db.prepare('SELECT 1 FROM automation_runs WHERE dedupe_key=?').get(key);
}

// خطة إرسال تنبيه جماعي: التغييرات فقط، لا القائمة كاملة كل مرة.
// لقطة آخر مجموعة أُرسلت محفوظة في إعدادات قاعدة البيانات؛ رسالة
// جديدة فقط إذا دخل عنصر جديد لم يكن في اللقطة، وبتهدئة ساعتين
// بين رسائل المجموعة الواحدة تتجمع فيها التغييرات. خروج عناصر أو
// زيادة محاولات شحنة عالقة وحدها لا يرسل شيئًا. أول مرة بلا لقطة
// وبلا إرسال سابق: ملخص واحد بسقف أسطر. وإن وُجد إرسال سابق
// بالمفاتيح القديمة (قائمة كاملة) تُعتمد المجموعة الحالية خط أساس
// صامتًا فلا تُعاد نفس القائمة بعد هذا الإصلاح.
const telegramSnapshotKey = (groupKey) => `telegramGroupSnapshot:${groupKey}`;
function readTelegramSnapshot(db, groupKey) {
  try {
    const snap = JSON.parse(getSetting(db, telegramSnapshotKey(groupKey), '') || 'null');
    return snap && Array.isArray(snap.ids) ? snap : null;
  } catch { return null; }
}
export function planWorkMonitorTelegram(db, event, now = new Date()) {
  if (!event?.groupKey || !Array.isArray(event.items))
    return { send: !workMonitorTelegramSent(db, event.key),
      text: event.body };
  const currentIds = event.items.map((i) => String(i.id));
  const snap = readTelegramSnapshot(db, event.groupKey);
  if (!snap) {
    ensureCrmTables(db);
    const legacy = event.legacyPrefix && db.prepare(
      "SELECT 1 FROM automation_runs WHERE dedupe_key LIKE ? LIMIT 1")
      .get(`${event.legacyPrefix}%`);
    if (legacy) {
      setSetting(db, telegramSnapshotKey(event.groupKey),
        JSON.stringify({ ids: currentIds, sentAt: now.toISOString() }));
      return { send: false, reason: 'baseline', added: 0 };
    }
    return { send: true, first: true, added: currentIds.length,
      text: event.body };
  }
  const prev = new Set(snap.ids.map(String));
  const added = event.items.filter((i) => !prev.has(String(i.id)));
  if (!added.length) return { send: false, reason: 'no-change', added: 0 };
  const lastSent = Date.parse(snap.sentAt || '');
  if (Number.isFinite(lastSent)
    && now.getTime() - lastSent < TELEGRAM_GROUP_COOLDOWN_MS)
    return { send: false, reason: 'cooldown', added: added.length };
  const current = new Set(currentIds);
  const removed = snap.ids.filter((id) => !current.has(String(id))).length;
  return { send: true, added: added.length,
    text: formatTelegramMessage({ icon: event.icon || '⚠️', title: event.title,
      summary: `🆕 جديد منذ آخر تنبيه: ${tgBold(added.length)} · المجموع الآن: ${tgBold(event.items.length)}`
        + `${removed ? ` · خرج: ${tgBold(removed)}` : ''}`,
      lines: [cappedLines(added.map((i) => i.line))], hint: event.hint || '' }) };
}
export function recordWorkMonitorTelegramSent(db, event, text, now = new Date()) {
  if (event?.groupKey && Array.isArray(event.items)) {
    setSetting(db, telegramSnapshotKey(event.groupKey), JSON.stringify({
      ids: event.items.map((i) => String(i.id)), sentAt: now.toISOString() }));
    claimWorkMonitorTelegram(db, { title: event.title, body: text || event.body,
      key: `${event.key}:${now.toISOString()}` });
    return;
  }
  claimWorkMonitorTelegram(db, event);
}
