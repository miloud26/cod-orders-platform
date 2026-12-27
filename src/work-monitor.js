import { getSetting, setSetting } from './db.js';
import { canonicalOrderStatus, createNotification, ensureCrmTables } from './crm.js';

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
export const orderRefLine = (o) => `#${o.id} · هاتف: ${o.phone || '—'}${o.tracking_code ? ` · كود التتبع: ${o.tracking_code}` : ''}`;
export const orderRefs = (rows) => rows.map((o) => ({
  id: o.id, phone: o.phone || '', trackingCode: o.tracking_code || '',
}));
const refsText = (rows) => rows.map(orderRefLine).join('\n');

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
  const platform = (event) => {
    if (!createPlatformNotifications || !trk.platformNotifications) return;
    createNotification(db, { role: 'admin', url: '/orders', entity: 'order',
      entityId: event.orderId || '', ...event, entityId: event.orderId || event.entityId || '' });
    if (event.workerId) createNotification(db, { userId: event.workerId, url: '/orders',
      entity: 'order', entityId: event.orderId || '', type: event.type, title: event.title,
      body: event.body, dedupeKey: `${event.dedupeKey}:worker:${event.workerId}` });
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
  for (const o of orders) {
    if (statusOf(o) !== 'بدون حالة' || o.worked_at || uploaded(o)) continue;
    const age = workAgeMinutes(o.created_at, now, cfg);
    const idleMinutes = cond('new_idle', 'minutes', 60);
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
    if (age >= trackMinutes) platform({ type: 'work_monitor_new', orderId: o.id, workerId: wid,
      title: `طلبية جديدة بلا عمل منذ ${trackMinutes} دقيقة`,
      body: `${orderLabel(o)} · العامل: ${workerName(wid)} · عمرها في وقت العمل ${Math.floor(age)} دقيقة ولم يتم العمل عليها`,
      dedupeKey: `work-monitor:new${trackMinutes}:${o.id}:${iso(o.created_at)}` });
    if (age >= idleMinutes && !busyOnNewer) {
      result.telegramEvents.push({ feature: 'new_idle', key: `work-monitor:telegram:new${idleMinutes}:${o.id}:${iso(o.created_at)}`,
        refs: orderRefs([o]),
        title: '⚠️ عامل لا يعمل الآن على طلبية جديدة',
        body: `العامل الموكلة إليه الطلبية لا يعمل الآن.\n${orderLabel(o)}\n${orderRefLine(o)}\nالعامل: ${workerName(wid)}\nالسبب: عمر الطلبية أكثر من ${idleMinutes} دقيقة في وقت العمل (${Math.floor(age)} دقيقة) ولم يتم التعامل معها.` });
    }
    // لا بوب أب وسط الشاشة (ميلود 2026-12-27): عند ضعف العتبة
    // إشعار عادي فقط، وتيليغرام كما كان.
    if (age >= trackMinutes * 2) platform({ type: 'work_monitor_new', orderId: o.id, workerId: wid,
      title: 'يرجى العمل على هذه الطلبية',
      body: `${orderLabel(o)} · عمرها أكثر من ${trackMinutes * 2} دقيقة في وقت العمل (${Math.floor(age)} دقيقة) ولم يتم العمل عليها بعد.`,
      dedupeKey: `work-monitor:new${trackMinutes * 2}:${o.id}:${iso(o.created_at)}` });
  }
  result.counts.newUntouchedOverHour = newUntouched.length;

  // 2) المؤكدة غير المرفوعة: نصف ساعة أنيميشن، ساعة تيليغرام بالعدد.
  const confirmed = orders.filter((o) => statusOf(o) === 'مؤكدة' && !uploaded(o));
  const confirmedMinutes = cond('confirmed_unuploaded', 'minutes', 60);
  const confirmed30 = confirmed.filter((o) => workAgeMinutes(statusSince(o), now, cfg) >= trk.thresholds.confirmedMinutes);
  const confirmed60 = confirmed.filter((o) => workAgeMinutes(statusSince(o), now, cfg) >= confirmedMinutes);
  confirmed30.forEach((o) => bubble('مؤكدة', o));
  if (confirmed30.length) platform({ type: 'work_monitor_confirmed', orderId: confirmed30[0].id,
    workerId: ownerId(confirmed30[0]), title: `مؤكدة لم تُرفع منذ ${trk.thresholds.confirmedMinutes} دقيقة`,
    body: `يوجد ${confirmed30.length} طلبية مؤكدة عمر أقدمها أكثر من ${trk.thresholds.confirmedMinutes} دقيقة ولم تُرفع بعد`,
    dedupeKey: `work-monitor:confirmed${trk.thresholds.confirmedMinutes}:${confirmed30.map((o) => o.id).join(',')}` });
  if (confirmed60.length) {
    result.telegramEvents.push({ feature: 'confirmed_unuploaded', key: `work-monitor:telegram:confirmed${confirmedMinutes}:${confirmed60.map((o) => o.id).join(',')}`,
      refs: orderRefs(confirmed60),
      title: '⚠️ طلبيات مؤكدة لم تُرفع بعد',
      body: `يوجد ${confirmed60.length} طلبية مؤكدة لم يتم رفعها بعد، وعمر أقدمها أكثر من ${confirmedMinutes} دقيقة في وقت العمل.\n${refsText(confirmed60)}` });
    platform({ type: 'work_monitor_confirmed', orderId: confirmed60[0].id,
      workerId: ownerId(confirmed60[0]), title: 'مؤكدة لم تُرفع منذ ساعة',
      body: `يوجد ${confirmed60.length} طلبية مؤكدة لم يتم رفعها بعد`,
      dedupeKey: `work-monitor:confirmed60:${confirmed60.map((o) => o.id).join(',')}` });
  }
  result.counts.confirmedOver30 = confirmed30.length;
  result.counts.confirmedOver60 = confirmed60.length;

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
    if (over30.length) platform({ type: 'work_monitor_deferred', orderId: over30[0].id,
      workerId: ownerId(over30[0]), title: `${group.label} تحتاج انتباهًا`,
      body: `يوجد ${over30.length} طلبية ${group.label} مرّ على موعدها أكثر من ${trk.thresholds.deferredMinutes} دقيقة في وقت العمل`,
      dedupeKey: `work-monitor:${group.status}:${trk.thresholds.deferredMinutes}:${over30.map((o) => `${o.id}@${group.at(o)}`).join(',')}` });
    if (over60.length) {
      result.telegramEvents.push({ feature: group.feature, key: `work-monitor:telegram:${group.status}:${groupMinutes}:${over60.map((o) => `${o.id}@${group.at(o)}`).join(',')}`,
        refs: orderRefs(over60),
        title: `⚠️ طلبيات ${group.label} لم يتم التعامل معها`,
        body: `يوجد ${over60.length} طلبية ${group.label} مرّ على موعدها أكثر من ${groupMinutes} دقيقة في وقت العمل.\n${refsText(over60)}` });
      platform({ type: 'work_monitor_deferred', orderId: over60[0].id,
        workerId: ownerId(over60[0]), title: `${group.label} منذ ساعة`,
        body: `يوجد ${over60.length} طلبية ${group.label} لم يتم التعامل معها منذ أكثر من ساعة`,
        dedupeKey: `work-monitor:${group.status}:60:${over60.map((o) => `${o.id}@${group.at(o)}`).join(',')}` });
    }
    result.counts[group.status] = { over30: over30.length, over60: over60.length };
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
    if (over3.length) platform({ type: 'work_monitor_other', orderId: over3[0].o.id,
      workerId: ownerId(over3[0].o), title: `طلبيات «${status}» منذ ${trk.thresholds.otherHours} ساعات`,
      body: `يوجد ${over3.length} طلبية «${status}» مرّ على تسجيل حالتها أكثر من ${trk.thresholds.otherHours} ساعات في وقت العمل`,
      dedupeKey: `work-monitor:${status}:${trk.thresholds.otherHours * 60}:${over3.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}` });
    if (over4.length) platform({ type: 'work_monitor_other', orderId: over4[0].o.id,
      workerId: ownerId(over4[0].o), title: `طلبيات «${status}» تحتاج عملًا الآن`,
      body: `يوجد ${over4.length} طلبية «${status}» مرّ على تسجيل حالتها أكثر من 4 ساعات في وقت العمل. يرجى العمل عليها.`,
      dedupeKey: `work-monitor:${status}:240:${over4.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}` });
    if (over6.length) {
      result.telegramEvents.push({ feature: 'other_statuses', key: `work-monitor:telegram:${status}:${otherMinutes}:${over6.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}`,
        refs: orderRefs(over6.map(({ o }) => o)),
        title: `⚠️ طلبيات «${status}» بلا انتباه منذ ${otherMinutes / 60} ساعات`,
        body: `يوجد ${over6.length} طلبية «${status}» مرّ على تسجيل حالتها أكثر من ${otherMinutes / 60} ساعات في وقت العمل ولم ينتبه لها العامل.\n${refsText(over6.map(({ o }) => o))}` });
      platform({ type: 'work_monitor_other', orderId: over6[0].o.id,
        workerId: ownerId(over6[0].o), title: `طلبيات «${status}» منذ 6 ساعات`,
        body: `يوجد ${over6.length} طلبية «${status}» بلا انتباه منذ أكثر من 6 ساعات`,
        dedupeKey: `work-monitor:${status}:360:${over6.map(({ o }) => `${o.id}@${statusSince(o)}`).join(',')}` });
    }
    result.counts[status] = { over3h: over3.length, over4h: over4.length, over6h: over6.length };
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
  const shipLine = (s) => `${s.order_id ? `#${s.order_id} · ` : ''}هاتف: ${s.order_phone || s.recipient_mobile || '—'} · كود التتبع: ${s.code}`;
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
    result.telegramEvents.push({ feature: 'shipment_stuck',
      key: `work-monitor:telegram:stuck:${stuckHours}h:${stuckAttempts}a:${stuckAny ? 'any' : 'all'}:${stuck.map((s) => `${s.code}:${s.status_code}:${s.attempts || 0}`).join(',')}`,
      refs: orderRefs(stuck.map(shipRef)),
      title: '⚠️ شحنات عالقة لم يتم تسليمها',
      body: `يوجد ${stuck.length} شحنة لم يتم تسليمها (${stuckAny ? 'أكثر من' : 'أكثر من'} ${stuckHours} ساعة ${stuckAny ? 'أو' : 'و'} ${stuckAttempts} محاولات اتصال فأكثر).\n${stuck.map((s) => `${shipLine(s)} · ${s.status_name || s.status_code} · محاولات: ${s.attempts || 0}`).join('\n')}` });
  }
  // إشعار المنصة للعالقة بعتبات بطاقة خصائص التتبع وحدها.
  const stuckPlatform = towardRows.filter((s) => {
    const created = Date.parse(s.company_created_at || '');
    const ageHours = Number.isFinite(created) ? (now.getTime() - created) / 3600000 : 0;
    return ageHours >= trk.thresholds.stuckHours
      || Number(s.attempts || 0) >= trk.thresholds.stuckAttempts;
  });
  if (stuckPlatform.length) platform({ type: 'work_monitor_stuck',
    orderId: stuckPlatform.find((s) => s.order_id)?.order_id || '',
    title: 'شحنات عالقة لم يتم تسليمها',
    body: `يوجد ${stuckPlatform.length} شحنة عالقة أكثر من ${trk.thresholds.stuckHours} ساعة أو ${trk.thresholds.stuckAttempts} محاولات ولم يتم تسليمها`,
    dedupeKey: `work-monitor:stuck:${trk.thresholds.stuckHours}h:${trk.thresholds.stuckAttempts}a:${stuckPlatform.map((s) => s.code).join(',')}` });
  result.counts.shipmentStuck = stuck.length;
  const noUpdateHours = cond('shipment_no_update', 'hours', 24);
  const noUpdate = towardRows.filter((s) => {
    const updated = Date.parse(s.company_updated_at || s.updated_at || '');
    return Number.isFinite(updated) && (now.getTime() - updated) / 3600000 >= noUpdateHours;
  });
  if (noUpdate.length) {
    result.telegramEvents.push({ feature: 'shipment_no_update',
      key: `work-monitor:telegram:no-update:${noUpdateHours}h:${noUpdate.map((s) => `${s.code}:${s.status_code}`).join(',')}`,
      refs: orderRefs(noUpdate.map(shipRef)),
      title: '⚠️ شحنات بلا تحديث من شركة التوصيل',
      body: `يوجد ${noUpdate.length} شحنة بلا أي تحديث منذ أكثر من ${noUpdateHours} ساعة.\n${noUpdate.map((s) => `${shipLine(s)} · ${s.status_name || s.status_code}`).join('\n')}` });
  }
  result.counts.shipmentNoUpdate = noUpdate.length;
  const noUpdatePlatform = towardRows.filter((s) => {
    const updated = Date.parse(s.company_updated_at || s.updated_at || '');
    return Number.isFinite(updated) && (now.getTime() - updated) / 3600000 >= trk.thresholds.noUpdateHours;
  });
  if (noUpdatePlatform.length) platform({ type: 'work_monitor_no_update',
    orderId: noUpdatePlatform.find((s) => s.order_id)?.order_id || '',
    title: 'شحنات بلا تحديث من شركة التوصيل',
    body: `يوجد ${noUpdatePlatform.length} شحنة بلا أي تحديث منذ أكثر من ${trk.thresholds.noUpdateHours} ساعة`,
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
  result.counts.shipmentAttention = shipmentAttention;
  result.counts.shipmentFailed = failedPlatform.length;

  // 6) مخزون قليل: الكمية المدخلة للمتغير عند حدّ يضبطه صاحب البزنس.
  const lowStockMax = cond('low_stock', 'maxQty', 1);
  let lowStock = [];
  try {
    lowStock = db.prepare(`SELECT v.variant_name, v.sku, v.stock_initial, p.sheet_name
      FROM product_variants v JOIN products p ON p.id=v.product_id
      WHERE v.stock_initial IS NOT NULL AND v.stock_initial<=? ORDER BY v.stock_initial ASC`).all(lowStockMax);
  } catch { lowStock = []; }
  if (lowStock.length) {
    result.telegramEvents.push({ feature: 'low_stock',
      key: `work-monitor:telegram:low-stock:${lowStockMax}:${lowStock.map((v) => `${v.sku}:${v.stock_initial}`).join(',')}`,
      refs: [],
      title: '⚠️ مخزون قليل',
      body: `يوجد ${lowStock.length} متغير مخزونه المدخل ${lowStockMax} أو أقل.\n${lowStock.map((v) => `${v.sheet_name}${v.variant_name ? ' — ' + v.variant_name : ''}${v.sku ? ` · SKU: ${v.sku}` : ''} · الكمية: ${v.stock_initial}`).join('\n')}` });
  }
  result.counts.lowStock = lowStock.length;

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
