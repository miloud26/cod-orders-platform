import { createHash } from 'node:crypto';
import { nowIso, addEvent, actorSnapshot, getSetting, validCalendarDay, normalizeStoredDay } from './db.js';
export { normalizeStoredDay };
import { assignOrder, normalizePhone, algiersDay } from './workers.js';

// الحالات القابلة للتعيين يدويًا/جماعيًا فقط. «مرفوعة لشركة التوصيل»
// ليست منها: لا تُضبط إلا برفع فعلي عند الشركة أو مزامنة شحنة حقيقية،
// وإلا حُبست الطلبية مؤكدة مخفية بلا شحنة ولا يمكن رفعها بعدها.
// «تم الرفع إلى شركة التوصيل يدويًا» حالة مستقلة بأمر ميلود: تعني أن
// الرفع تم خارج المنصة، فلا تخلط بشحنة شركة حقيقية ولا تبقى بانتظار الرفع.
export const MANUAL_UPLOADED_STATUS = 'تم الرفع إلى شركة التوصيل يدويًا';
export const CONFIRMED_DEFERRED_STATUS = 'مؤكدة مؤجلة';
export const MANUAL_ORDER_STATUSES = ['مؤكدة', CONFIRMED_DEFERRED_STATUS, MANUAL_UPLOADED_STATUS, 'خارج التغطية', 'مؤجلة', 'مغلق', 'ملغاة', 'لم يتم الرد', 'مكرر', 'مزال يتشاور', 'تحويل', 'خارج الخدمة'];
export const PRE_SHIPMENT_STATUSES = MANUAL_ORDER_STATUSES;
export const UPLOADED_STATUS = 'مرفوعة لشركة التوصيل';
export const CALL_OPTIONS = ['', '1 لا يرد', '2 لا يرد', '3 لا يرد', '4 لا يرد', '5 لا يرد'];

// حالة الطلب تأتي حرفيًا من عمود L «حالة الطلب» في الشيت وتُخزَّن كما هي،
// لكن كل صيغ التأكيد شيء واحد حرفيًا: «مؤكدة» و«طلب مؤكدة» و«تأكيدهما»
// و«تم التأكيد» وأي صيغة قريبة تُعرض وتُفلتر وتُحسب كلها «مؤكدة» واحدة
// (canonicalStatus) في العرض والفلاتر ونسبة التأكيد وأفضل المنتجات وكل
// الإحصائيات، دون تغيير نص الشيت الأصلي المخزَّن. «غير مؤكدة» وأخواتها
// (لم/ليس/بدون/بانتظار التأكيد) ليست مؤكدة رغم احتوائها الكلمة، والملغاة
// ليست مؤكدة. المرفوعة لشركة التوصيل مؤكدة أصلًا وتبقى باسمها.
const normStatus = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
export function isConfirmedStatus(status) {
  const st = normStatus(status);
  if (!st) return false;
  if (['مرفوعه لشركه التوصيل', 'مرفوعه', 'تم رفعها', 'تم الرفع', 'تم الرفع الي شركه التوصيل يدويا', 'تم التسليم', 'مسلمه'].includes(st)) return true;
  if (/(^| )(غير|ليس|ليست|لم|لن|لا|بدون|بانتظار|في انتظار|قيد|يحتاج|اعاده)( |$)/.test(st)) return false;
  if (/(^| )(not|unconfirmed|pending|awaiting|waiting|later|to confirm)( |$)/.test(st)) return false;
  if (st.includes('ملغ') || st.includes('الغاء') || st.includes('cancel')) return false;
  // «تأكيد العنوان مطلوب»/«أكد الرفض» ليست تأكيد طلبية
  if (/(العنوان|الرفض|البيانات|الهويه)/.test(st) && !st.includes('موكد')) return false;
  return st.includes('موكد') || st.includes('تاكيد') || /(^| )اكد( |$)/.test(st)
    || /(^| )confirm(ed|ation)?( |$)/.test(st);
}
export function canonicalStatus(status) {
  const raw = String(status ?? '').trim();
  if (!raw) return raw;
  if (normStatus(raw) === 'تم الرفع الي شركه التوصيل يدويا') return MANUAL_UPLOADED_STATUS;
  // «مؤكدة مؤجلة» حالة مستقلة: مؤكدة لكن رفعها مؤجل لموعد محدد،
  // فلا تُطوى في «مؤكدة» العادية عند العرض/الفلترة/العدّ.
  if (['موكده موجله', 'موكد موجل'].includes(normStatus(raw))) return CONFIRMED_DEFERRED_STATUS;
  if (['مرفوعه لشركه التوصيل', 'مرفوعه', 'تم رفعها', 'تم الرفع'].includes(normStatus(raw))) return 'مرفوعة لشركة التوصيل';
  return isConfirmedStatus(raw) ? 'مؤكدة' : raw;
}
export function isNoAnswerStatus(status) {
  const st = normStatus(status);
  if (/(^| )غير( |$)/.test(st)) return false;
  return ['لم يتم الرد', 'لا يرد', 'لا يجيب', 'مغلق', 'خارج التغطيه', 'لا رد', 'no answer']
    .some((k) => st.includes(normStatus(k)));
}
export function isCancelledStatus(status) {
  const st = normStatus(status);
  if (!st) return false;
  if (/(^| )(غير|ليس|ليست|لم|لا|not|never)( |$)/.test(st)) return false;
  if (st.startsWith('طلب الغاء') || st.startsWith('طلب الالغاء')) return false;
  return st.includes('ملغ') || st.includes('الغاء') || /(^| )cancel/.test(st);
}

// أي طلبية ملغاة تُخفى افتراضيًا من الواجهة وحدها أوتوماتيكيًا بعد 24
// ساعة من إدراجها ملغاة، دون أي تدخل بشري ودون حذف حقيقي: تبقى في
// قاعدة البيانات ومحسوبة في كل الإحصائيات كما في الحذف الافتراضي.
// لحظة الإلغاء تُختم في cancelled_at من أحدث حدث حالة إلى ملغاة (تعديل
// يدوي/جماعي/CSV أو إنشاء ملغاة من الشيت)، فلا يصفّرها تعديل ملاحظات
// لاحق؛ وبلا حدث (ملغاة قديمة قبل الميزة) تُؤخذ من آخر تحديث للطلبية.
// إن خرجت من الإلغاء مُسح الختم، فإلغاؤها من جديد يبدأ 24 ساعة جديدة.
export const CANCELLED_AUTO_HIDE_MS = 24 * 60 * 60 * 1000;
export function autoHideCancelledOrders(db, now = new Date()) {
  try { db.exec('ALTER TABLE orders ADD COLUMN cancelled_at TEXT'); } catch { /* موجود */ }
  const nowMs = now.getTime();
  const orders = db.prepare(
    'SELECT id, status, hidden_from_table, cancelled_at, updated_at FROM orders').all();
  const cancelledIds = new Set(orders.filter((o) => isCancelledStatus(o.status)).map((o) => o.id));
  const latestCancelEvent = new Map();
  const latestUnhideEvent = new Map();
  if (cancelledIds.size) {
    // ختم الإلغاء الحالي: أحدث انتقال إلى ملغاة بعد آخر خروج منها، لا
    // أحدث إلغاء في العمر — وإلا أُخفيت إعادة إلغاء بلا حدث فورًا بختم قديم.
    const rows = db.prepare(
      "SELECT order_id, type, from_value, to_value, created_at FROM order_events WHERE type IN ('status','created','unhide') ORDER BY id").all();
    for (const e of rows) {
      if (!cancelledIds.has(e.order_id)) continue;
      if (e.type === 'unhide') { latestUnhideEvent.set(e.order_id, e.created_at); continue; }
      if (isCancelledStatus(e.to_value)) latestCancelEvent.set(e.order_id, e.created_at);
      else if (isCancelledStatus(e.from_value)) latestCancelEvent.delete(e.order_id);
    }
  }
  let stamped = 0, cleared = 0, hidden = 0;
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      if (!isCancelledStatus(o.status)) {
        if (o.cancelled_at) {
          db.prepare('UPDATE orders SET cancelled_at=NULL WHERE id=?').run(o.id);
          cleared++;
        }
        continue;
      }
      const stamp = latestCancelEvent.get(o.id) || o.cancelled_at || o.updated_at;
      if (stamp !== o.cancelled_at) {
        db.prepare('UPDATE orders SET cancelled_at=? WHERE id=?').run(stamp, o.id);
        stamped++;
      }
      // إظهار يدوي أحدث من الإلغاء يحترمه المسح: لا إعادة إخفاء فورية
      const unhiddenManually = latestUnhideEvent.get(o.id)
        && Date.parse(latestUnhideEvent.get(o.id)) > Date.parse(stamp);
      if (!o.hidden_from_table && !unhiddenManually && Date.parse(stamp) <= nowMs - CANCELLED_AUTO_HIDE_MS) {
        db.prepare('UPDATE orders SET hidden_from_table=1, updated_at=? WHERE id=?')
          .run(now.toISOString(), o.id);
        addEvent(db, o.id, { type: 'hide', from: 'ظاهرة في الجدول', to: 'مخفية من الجدول',
          source: 'auto', actor: 'النظام',
          note: 'إخفاء افتراضي تلقائي: ملغاة منذ أكثر من 24 ساعة' });
        hidden++;
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { stamped, cleared, hidden };
}

// صيغة تاريخ الشيت: 15/12 - 14H : 11M (يوم/شهر - ساعة:دقيقة، بلا سنة)
// وقد يصل ISO (خلية تاريخ في الشيت تُسلسل من Apps Script getValues)
// مثل 2026-12-20T09:11:00.000Z أو 20/12/2026 — بدون دعمهما يضيع
// اليوم فتخرج الطلبية من كل فلتر زمني رغم وصولها.
// v448 ميلود: واردة/مؤكدة اليوم صفر رغم طلبيات اليوم. تاريخ شيت
// بصيغة شهر/يوم (12/29/2026 من عرض الشيت) كان يُقرأ يومًا=12
// وشهرًا=29 فيُخزَّن day فاسدًا «2026-29-12» لا يدخل أي فترة،
// والمؤكدة تسقط لنفس اليوم الفاسد. الآن: تبديل عند استحالة الشهر،
// وتحقق تقويمي حقيقي، والفاسد بلا يوم فيسقط الحساب لتاريخ الدخول.
const latinDigits = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
export function parseSheetDate(raw, ref = new Date()) {
  const s = latinDigits(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?/i);
  if (iso) {
    // v452: مستحيل تقويميًا («2026-02-31T…Z») بلا يوم، ولا يدوّره
    // Date ليوم آخر؛ والمبدَّل شهر/يوم يسقط لتطبيع اليوم أدناه.
    if (iso[6] && normalizeStoredDay(`${iso[1]}-${iso[2]}-${iso[3]}`)
      === `${iso[1]}-${iso[2]}-${iso[3]}`) {
      const at = new Date(s.replace(' ', 'T'));
      if (Number.isFinite(at.getTime())) {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit',
          day: '2-digit', hour: '2-digit', hourCycle: 'h23',
        }).formatToParts(at).filter((x) => x.type !== 'literal')
          .map((x) => [x.type, x.value]));
        return { day: `${parts.year}-${parts.month}-${parts.day}`,
          hour: Number(parts.hour) % 24 };
      }
    }
    const day = normalizeStoredDay(`${iso[1]}-${iso[2]}-${iso[3]}`);
    return { day, hour: day && iso[4] !== undefined ? Number(iso[4]) : null };
  }
  const m = s.match(/(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?(?:\s*-\s*(\d{1,2})H\s*:\s*(\d{1,2})M)?/);
  if (!m) return { day: '', hour: null };
  let [, d, mo] = m.map(Number);
  const [, , , y, h] = m;
  if (mo > 12 && d <= 12) [d, mo] = [mo, d];
  let year = y ? Number(y) : ref.getFullYear();
  if (!validCalendarDay(year, mo, d)) return { day: '', hour: null };
  if (!y) {
    const candidate = new Date(year, mo - 1, d);
    // تاريخ في المستقبل بأكثر من شهر يعني غالبًا من السنة الماضية
    if (candidate.getTime() - ref.getTime() > 31 * 864e5) year -= 1;
  }
  const day = `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { day, hour: h === undefined ? null : Number(h) };
}

// v420: طابع الشيت الكامل يوم+ساعة+دقيقة لحظة واحدة، لا يومًا
// وحده بظهر UTC. بلا ساعة ودقيقة صالحتين لا طابع أصلًا (null)
// فلا يُشعِر طلب بلا تاريخ كأنه وصل الآن. الصيغ: «15/12 - 14H :
// 11M» بمنطقة عمل المنصة، وISO بوقت (بمنطقته إن حملها، وإلا
// بمنطقة العمل). تاريخ مستحيل (31/02، ساعة 25) مرفوض كاملًا.
const sheetTzFormatters = new Map();
function sheetZonedToUtc({ year, month, day, hour, minute }, timezone) {
  let fmt = sheetTzFormatters.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric',
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      second: '2-digit', hourCycle: 'h23' });
    sheetTzFormatters.set(timezone, fmt);
  }
  let guess = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(fmt.formatToParts(new Date(guess))
      .filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day,
      parts.hour % 24, parts.minute, parts.second || 0);
    const diff = Date.UTC(year, month - 1, day, hour, minute) - asUtc;
    if (!diff) break;
    guess += diff;
  }
  return new Date(guess);
}
export function parseSheetTimestamp(raw, { now = new Date(), timezone = 'Africa/Algiers' } = {}) {
  const s = String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).trim();
  if (!s) return null;
  const valid = (y, mo, d, h, mi) => {
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return false;
    const c = new Date(Date.UTC(y, mo - 1, d));
    return c.getUTCFullYear() === y && c.getUTCMonth() === mo - 1 && c.getUTCDate() === d;
  };
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
  if (iso) {
    const [, y, mo, d, h, mi, sec, zone] = iso;
    if (!valid(+y, +mo, +d, +h, +mi) || (sec && +sec > 59)) return null;
    if (zone) {
      const t = Date.parse(s.replace(' ', 'T'));
      return Number.isFinite(t) ? new Date(t) : null;
    }
    const at = sheetZonedToUtc({ year: +y, month: +mo, day: +d, hour: +h, minute: +mi }, timezone);
    return new Date(at.getTime() + (Number(sec) || 0) * 1000);
  }
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\s*-\s*(\d{1,2})H\s*:\s*(\d{1,2})M$/i)
    || s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?[ ]+(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  let [, d, mo] = m.map(Number);
  const [, , , yRaw, h, mi] = m;
  // v448: صيغة شهر/يوم كما في parseSheetDate
  if (mo > 12 && d <= 12) [d, mo] = [mo, d];
  let year = yRaw ? Number(yRaw) : now.getFullYear();
  if (!yRaw) {
    const candidate = new Date(year, mo - 1, d);
    if (candidate.getTime() - now.getTime() > 31 * 864e5) year -= 1;
  }
  if (!valid(year, mo, d, +h, +mi)) return null;
  return sheetZonedToUtc({ year, month: mo, day: d, hour: +h, minute: +mi }, timezone);
}
// قرار إشعار «طلب جديد من الشيت» وحده: يشعر فقط طابع كامل حديث
// (قبل 60 دقيقة كحد أقصى، أو مستقبلي حتى ساعتين لانحراف ساعة جهاز
// الزبون/السيت)؛ القديم وبلا تاريخ صالح يدخل بصمت. v475 ميلود:
// خط الأساس الأول لم يعد يصمت الطازج — طلبية السيت التي دخلت مع
// أول سحب بعد الربط/التصفير لم ترن، وفلتر الحداثة وحده يمنع فيضان
// التاريخي فلا حاجة لصمت شامل.
export function sheetOrderNotifyDecision({ baseline = false, dateRaw = '', now = new Date(), timezone = 'Africa/Algiers' } = {}) {
  const at = parseSheetTimestamp(dateRaw, { now, timezone });
  if (!at) return false;
  const ageMs = now.getTime() - at.getTime();
  return ageMs >= -2 * 60 * 60 * 1000 && ageMs <= 60 * 60 * 1000;
}

// الأرقام العربية (٠١٢٣) تُحوَّل لغربية حتى لا تصفّر الأسعار/الكمية
// ولا يضيع الهاتف من بصمة الحذف والتكرار.
const clean = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .trim();
// مال صارم: رقم واحد فقط مع عملة معروفة اختياريًا وفواصل آلاف.
// «abc» أو «خصم 50 ثم 299» أو سالب أو ضخم = غير صالح (NaN/null)،
// لا صفر ولا التصاق أرقام يخترع مبلغًا.
const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) <= 1000000 ? v : NaN;
  if (typeof v === 'boolean' || v == null || typeof v === 'object') return NaN;
  let text = clean(v).replace(/٫/g, '.')
    .replace(/(د\.ل|دينار|LYD|LD)$/i, '').trim();
  if (!text) return NaN;
  if (/^-?\d{1,3}([ ,]\d{3})+(\.\d{1,2})?$/.test(text)) {
    text = text.replace(/[ ,]/g, '');
  } else if (/^-?\d+,\d{1,2}$/.test(text)) {
    text = text.replace(',', '.');
  }
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return NaN;
  const n = Number(text);
  return Number.isFinite(n) && Math.abs(n) <= 1000000 ? n : NaN;
};
const moneyOrNull = (v) => Number.isFinite(v) && v >= 0 ? v : null;
// الكمية أول رقم في الخلية فقط: «1+1» أو «2 قطعة» لا تلتصق أرقامها
// فتصير 11 قطعة وهمية تضخّم سعر الشراء في الفايدة.
const qtyNum = (v) => { const m = clean(v).match(/\d+(?:\.\d+)?/);
  return m ? Math.max(1, Math.round(parseFloat(m[0])) || 1) : 1; };

// هاتف ليبي بصيغة واحدة 09xxxxxxxx مهما كُتب (+218/00218/9 أرقام/
// أرقام عربية/913260203.0)؛ غير الليبي يبقى كما كُتب بعد تحويل أرقامه.
const canonicalPhone = (v) => {
  const cleaned = clean(v);
  const normalized = normalizePhone(cleaned);
  return /^09\d{8}$/.test(normalized) ? normalized : cleaned;
};

// صف الشيت بالترتيب الحالي: A Date, B Product, C full name, D Phone, E Wilaya,
// F Commune, G Quantity, H Variant, I price, J delevery, K total
// (L حالة الطلب، M عدد الاتصالات، N ملاحظات إن وُجدت بعدها)
export function rowToOrder(row, sheetRow) {
  const { day, hour } = parseSheetDate(row[0]);
  const price = clean(row[8]) === '' ? null : moneyOrNull(num(row[8]));
  const delevery = clean(row[9]) === '' ? null : moneyOrNull(num(row[9]));
  const parsedTotal = moneyOrNull(num(row[10]));
  const total = parsedTotal !== null ? parsedTotal
    : price !== null ? price + (delevery || 0) : 0;
  return {
    sheet_row: sheetRow,
    date_raw: clean(row[0]), day, hour,
    product: clean(row[1]), customer_name: clean(row[2]), phone: canonicalPhone(row[3]),
    wilaya: clean(row[4]), commune: clean(row[5]),
    quantity: qtyNum(row[6]),
    variant: clean(row[7]), offer: '',
    price, delevery, total,
    // عمود L «حالة الطلب» حرفيًا: هي حالة الطلب قبل الشحن وتُعرض كما هي
    status: clean(row[11]), sheet_status: clean(row[11]), sheet_status_present: row.length > 11,
    calls: clean(row[12]), sheet_calls_present: row.length > 12,
    sheet_notes: clean(row[13]),
    // كل خلايا الصف كما هي في الشيت، بلا إسقاط أي عمود
    sheet_data: JSON.stringify((Array.isArray(row) ? row : []).slice(0, 26).map((c) => String(c ?? '').slice(0, 2000))),
    notes: '', signals: '', // خانة «المنتج» فارغة دائمًا حتى يملأها شخص ما
  };
}

// ربط أسماء أعمدة السطر الأول بالحقول (السطر الأول دائمًا أسماء الأعمدة)
const HEADER_FIELDS = [
  ['date_raw', ['date','التاريخ','تاريخ']],
  ['product', ['product','product name','المنتج','منتج']],
  ['customer_name', ['full name','customer name','name','الاسم الكامل','الاسم','اسم الزبون','الزبون']],
  ['phone', ['phone','الهاتف','رقم الهاتف','الجوال']],
  ['wilaya', ['wilaya','الولاية','المحافظة','المنطقة']],
  ['commune', ['commune','المدينة','البلدية','العنوان','city','address','المنطقة الفرعية']],
  ['quantity', ['quantity','الكمية','كمية']],
  ['variant', ['variant','المتغير','النوع','المقاسات والألوان']],
  ['offer', ['offre','offer','العرض']],
  ['price', ['price','سعر المنتج']],
  ['delevery', ['deleveryprice','delevery price','delevery','deliveryprice','delivery price','delivery','shipping','سعر التوصيل','سعر الشحن','التوصيل','الشحن']],
  ['total', ['total','prix','الإجمالي','الاجمالي','المجموع','السعر الإجمالي']],
  ['status', ['حالة الطلب','الحالة','status']],
  ['calls', ['عدد الاتصالات','الاتصالات','calls']],
  ['notes', ['ملاحظات','notes','الملاحظات']],
  ['color', ['color','couleur','اللون','لون']],
  ['size', ['size','taille','المقاس','مقاس']],
];
export function headerIndexMap(headerRow) {
  const norm = (v) => clean(v).toLowerCase();
  const headers = (Array.isArray(headerRow) ? headerRow : []).map(norm);
  const map = {};
  const usedCols = new Set();
  // مرور أول: تطابق تام فقط. بدونه كان عمود deleveryPrice يُحسب
  // price أيضًا (يحتوي price) وproduct name يُحسب اسم الزبون (يحتوي name).
  headers.forEach((hn, i) => {
    if (!hn) return;
    for (const [field, names] of HEADER_FIELDS) {
      if (!names.includes(hn)) continue;
      if (map[field] === undefined) { map[field] = i; usedCols.add(i); }
      // الاسم الأساسي للحقل (total مثلًا) يتغلب على مرادف أسبق (prix)
      else if (hn === names[0] && headers[map[field]] !== names[0]) {
        usedCols.delete(map[field]); map[field] = i; usedCols.add(i);
      }
      break;
    }
  });
  // مرور ثانٍ: احتواء، عمود واحد لحقل واحد، وأطول اسم مطابق يفوز
  // (المنطقة الفرعية لا تُحسب المنطقة، وعدد الاتصالات لا تُحسب الاتصالات فقط).
  headers.forEach((hn, i) => {
    if (!hn || usedCols.has(i)) return;
    let best = null;
    for (const [field, names] of HEADER_FIELDS) {
      if (map[field] !== undefined) continue;
      for (const n of names) {
        if (hn.includes(n) && (!best || n.length > best.len)) best = { field, len: n.length };
      }
    }
    if (best) { map[best.field] = i; usedCols.add(i); }
  });
  return map;
}
// طلبات قناة بيع: السطر الأول أسماء الأعمدة، والسحب يبدأ من startRow
export function channelRowsToOrders(rows, channel) {
  if (!rows?.length) return [];
  // بعض سكريبتات Apps Script تعيد صفوفًا ككائنات {Date:…, Product:…}
  // بدل مصفوفات — نحوّلها لمصفوفات بمفاتيح أول كائن كصف عناوين.
  if (rows[0] && typeof rows[0] === 'object' && !Array.isArray(rows[0])) {
    const keys = Object.keys(rows[0]);
    rows = [keys, ...rows.map((o) => keys.map((k) => (o && typeof o === 'object' ? o[k] : '')))];
  }
  const map = headerIndexMap(rows[0]);
  const hasHeader = Object.keys(map).length >= 3;
  const startRow = Math.max(2, Number(channel.start_row) || 2);
  const out = [];
  for (let r = startRow - 1; r < rows.length; r++) {
    if (!Array.isArray(rows[r])) continue;
    const row = rows[r].slice(0, 26).map((c) => (
      c == null || ['string', 'number', 'boolean'].includes(typeof c) ? c : ''));
    let o;
    if (hasHeader) {
      const get = (f, fb) => (map[f] !== undefined ? row[map[f]] : fb);
      const { day, hour } = parseSheetDate(get('date_raw',''));
      // أعمدة الشيت: … Quantity, Variant, price, delevery, total
      const priceRaw = clean(get('price',''));
      const deleveryRaw = clean(get('delevery',''));
      const totalRaw = clean(get('total',''));
      const price = priceRaw === '' ? null : moneyOrNull(num(priceRaw));
      const delevery = deleveryRaw === '' ? null : moneyOrNull(num(deleveryRaw));
      const parsedTotal = moneyOrNull(num(totalRaw));
      const total = parsedTotal !== null ? parsedTotal
        : price !== null ? price + (delevery || 0) : 0;
      // variant من عموده، أو من اللون/المقاس إن جاءا منفصلين من المتجر
      const variant = clean(get('variant',''))
        || [clean(get('color','')), clean(get('size',''))].filter(Boolean).join('/');
      // عمود L «حالة الطلب» بعنوانه أينما كان، وإن غاب العنوان فالعمود L نفسه
      const statusRaw = map.status !== undefined ? row[map.status] : row[11];
      const callsRaw = map.calls !== undefined ? row[map.calls] : row[12];
      o = { sheet_row: r + 1, date_raw: clean(get('date_raw','')), day, hour,
        product: clean(get('product','')), customer_name: clean(get('customer_name','')),
        phone: canonicalPhone(get('phone','')), wilaya: clean(get('wilaya','')), commune: clean(get('commune','')),
        quantity: qtyNum(get('quantity',1)),
        variant, offer: clean(get('offer','')), price, delevery, total,
        status: clean(statusRaw), sheet_status: clean(statusRaw),
        sheet_status_present: map.status !== undefined || row.length > 11,
        calls: clean(callsRaw), sheet_calls_present: map.calls !== undefined || row.length > 12,
        // ملاحظات الشيت تُحفظ وحدها؛ خانة «المنتج» فارغة حتى يملأها شخص ما
        sheet_notes: clean(map.notes !== undefined ? row[map.notes] : row[13]),
        sheet_data: JSON.stringify((Array.isArray(row) ? row : []).slice(0, 26).map((c) => String(c ?? '').slice(0, 2000))),
        notes: '',
        signals: '' };
    } else o = rowToOrder(row, r + 1);
    if (!o.date_raw && !o.phone && !o.product) continue;
    o.channel_id = channel.id; o.channel_name = channel.name;
    // مفتاح عدم تكرار واحد لكل مسارات السحب، بلا رقم قناة: نفس صف
    // الشيت من قناة أو من مزامنة الشيت المباشرة أو CSV طلبية واحدة.
    o.dedupe_key = dedupeKey(o);
    out.push(o);
  }
  return out;
}

// المفتاح الموحّد الوحيد لعدم التكرار في كل مسارات الإدخال (قنوات
// البيع، مزامنة Google Sheet المباشرة، CSV): صف + هاتف + تاريخ + منتج،
// بلا ربط برقم القناة أبدًا حتى لا تدخل نفس الطلبية مرة لكل مسار.
export function dedupeKey(o) {
  return createHash('sha256')
    .update(`${o.sheet_row ?? ''}|${o.phone}|${o.date_raw}|${o.product}`).digest('hex');
}

// شواهد الحذف (tombstone): عند حذف طلبية تُمسح نهائيًا من orders/events/shipments،
// ويبقى فقط بصمة مفتاحها (hash) هنا حتى لا يعيد سحب قنوات البيع إدخالها من الشيت.
// لا تُحفظ أي بيانات زبون في الشاهد.
export function ensureDeletedOrdersTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS deleted_orders (
    dedupe_key TEXT PRIMARY KEY,
    channel_id INTEGER,
    sheet_row INTEGER,
    deleted_by TEXT NOT NULL DEFAULT '',
    deleted_by_id INTEGER,
    deleted_by_code TEXT NOT NULL DEFAULT '',
    deleted_by_name TEXT NOT NULL DEFAULT '',
    deleted_at TEXT NOT NULL
  )`);
  for (const [col,type] of [['deleted_by_id','INTEGER'],['deleted_by_code',"TEXT NOT NULL DEFAULT ''"],['deleted_by_name',"TEXT NOT NULL DEFAULT ''"]]) {
    try { db.exec(`ALTER TABLE deleted_orders ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
  }
}

// بصمة ثانوية بلا قناة ولا رقم صف: تمنع عودة المحذوفة حتى لو تغيّر موضع صفها
// في الشيت أو حُذفت القناة وأُعيد ربطها بمعرّف جديد (حينها يتغيّر مفتاح dedupe).
// تطبيع اسم المنتج لهوية الطلبية وحدها: همزات/ة/مسافات، وترقيم
// طرفي (نقطة أخيرة من الشيت) ولاحقة كمية «×1» لا تصنع منتجًا
// ثانيًا — كانت نسخة بترقيم مختلف تفلت من شاهد الحذف ومن تجميع
// الهوية فتعود المحذوفة/المخفية ظاهرة وتكبر الفقاعة مع كل سحب.
// الترقيم الداخلي يبقى: A-1 وA 1 منتجان مختلفان كما كانا.
function normalizeProductIdentity(product) {
  return String(product ?? '').normalize('NFD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/\s*[×x]\s*\d+$/i, '')
    .replace(/^[\s.,،؛;:!?؟\-–—_()[\]{}«»"']+|[\s.,،؛;:!?؟\-–—_()[\]{}«»"']+$/g, '')
    .trim();
}
export function orderFingerprint(o) {
  // نفس تطبيع phoneMatchKey: أرقام عربية و00218/+218 لا تصنع بصمة ثانية
  const phone = phoneMatchKey(o.phone);
  const product = normalizeProductIdentity(o.product);
  if (!phone || !product || !o.date_raw) return '';
  return 'fp:' + createHash('sha256')
    .update(`${phone}|${product}|${String(o.date_raw).trim()}`).digest('hex');
}

// معرف الطلبية عند ميلود هو رقم الهاتف مع المنتج: نفس الهاتف ونفس
// المنتج طلبية واحدة تمر مرة واحدة فقط أبدًا، مهما اختلف التاريخ أو
// الصف أو باقي المعلومات؛ ونفس الهاتف مع منتج مختلف طلبية عادية
// تدخل. الهاتف يُطبَّع (09… أو 9 أرقام أو +218… شيء واحد) والمنتج
// يُطبَّع (همزات/ة/مسافات) حتى لا تمر النسخة بصيغة كتابة مختلفة.
export function phoneProductKey(o) {
  const phone = phoneMatchKey(o?.phone);
  const product = normalizeProductIdentity(o?.product);
  if (!phone || !product) return '';
  return 'pp:' + createHash('sha256').update(`${phone}|${product}`).digest('hex');
}

// حذف فعلي نهائي: شاهد بمفتاح dedupe + مسح الطلبية وأحداثها وشحنتها في transaction واحدة.
// يرجع عدد ما حُذف فعلًا (المعرّفات غير الموجودة أو المكررة لا تُحتسب).
const collapseSpaces = (v) => String(v || '').trim().replace(/\s+/g, ' ');
const phoneDigitsOnly = (v) => String(v || '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/\.0+$/, '').replace(/\D/g, '');
// بصمة الناقصة الهوية: صيغة التاريخ الخام (ISO مقابل 29/12) ومسافات
// الاسم المزدوجة لا تصنع طلبية ثانية — كانت المحذوفة/المخفية ناقصة
// الهاتف تعود ظاهرة عند تغيّر صيغة تاريخها في الشيت. اليوم والساعة
// المفسَّران وحدهما في البصمة، والخام المنهار المسافات عند تعذّرهما.
export function incompleteOrderKey(o) {
  const { day, hour } = parseSheetDate(o?.date_raw || '');
  const dateKey = day ? `${day}|${hour ?? ''}` : collapseSpaces(o?.date_raw);
  return 'inc:' + createHash('sha256').update(
    `${phoneDigitsOnly(o?.phone)}|${normalizeProductIdentity(o?.product)}|${collapseSpaces(o?.customer_name)}|${dateKey}`).digest('hex');
}
// صيغة ما قبل هذا التطبيع: شواهد حذف قديمة بها تبقى معروفة فلا
// يضيع منع العودة عند ترقية البصمة.
// v447 ميلود: عبور حد اكتمال الهوية كان يفلت من الشاهد — كاملة
// يُفرَّغ منتجها أو ناقصة يُصحَّح هاتفها فتعود ظاهرة. مفاتيح عبور
// مربوطة بصف الشيت نفسه مع الهاتف/الاسم والتاريخ تُكتب وتُفحص
// دائمًا معًا، فتغيّر الاكتمال لا يصنع هوية جديدة لنفس الصف.
function crossIdentityKeys(o) {
  const keys = [];
  const row = o?.sheet_row ?? '';
  const { day, hour } = parseSheetDate(o?.date_raw || '');
  const dateKey = day ? `${day}|${hour ?? ''}` : collapseSpaces(o?.date_raw);
  if (row !== '' && dateKey) {
    const phone = phoneDigitsOnly(o?.phone);
    if (phone) keys.push('xrow:' + createHash('sha256')
      .update(`${row}|${phone}|${dateKey}`).digest('hex'));
    const name = collapseSpaces(o?.customer_name);
    if (name) keys.push('xrown:' + createHash('sha256')
      .update(`${row}|${name}|${dateKey}`).digest('hex'));
  }
  return keys;
}
function incompleteOrderKeyLegacy(o) {
  return 'inc:' + createHash('sha256').update(
    `${String(o.phone || '').replace(/\D/g, '')}|${String(o.product || '').trim()}|${String(o.customer_name || '').trim()}|${String(o.date_raw || '').trim()}`).digest('hex');
}
export function deleteOrders(db, ids, actor = '') {
  ensureDeletedOrdersTable(db);
  const unique = [...new Set((ids || []).map(Number).filter(Boolean))];
  if (!unique.length) return 0;
  const find = db.prepare('SELECT id, dedupe_key, channel_id, sheet_row, phone, product, date_raw, customer_name FROM orders WHERE id = ?');
  const a = actorSnapshot(actor);
  const tombstone = db.prepare(`INSERT INTO deleted_orders(dedupe_key, channel_id, sheet_row, deleted_by, deleted_by_id, deleted_by_code, deleted_by_name, deleted_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO UPDATE SET deleted_by=excluded.deleted_by, deleted_by_id=excluded.deleted_by_id, deleted_by_code=excluded.deleted_by_code, deleted_by_name=excluded.deleted_by_name, deleted_at=excluded.deleted_at`);
  const delEvents = db.prepare('DELETE FROM order_events WHERE order_id = ?');
  const delShipments = db.prepare('DELETE FROM shipments WHERE order_id = ?');
  const delOrder = db.prepare('DELETE FROM orders WHERE id = ?');
  let deleted = 0;
  db.exec('BEGIN');
  try {
    for (const id of unique) {
      const order = find.get(id);
      if (!order) continue;
      if (order.dedupe_key) tombstone.run(order.dedupe_key, order.channel_id ?? null, order.sheet_row ?? null, a.name, a.id, a.code, a.name, nowIso());
      const fp = orderFingerprint(order);
      if (fp) tombstone.run(fp, order.channel_id ?? null, order.sheet_row ?? null, a.name, a.id, a.code, a.name, nowIso());
      const pp = phoneProductKey(order);
      if (pp) tombstone.run(pp, order.channel_id ?? null, order.sheet_row ?? null, a.name, a.id, a.code, a.name, nowIso());
      // ناقصة الهوية شاهدها بصمتها الناقصة، فانزياح صفها لا يعيدها؛
      // والصيغة القديمة معها حتى تبقى الشواهد متبادلة الاعتراف
      // v447: شواهد الناقصة والعبور تُكتب دائمًا لا عند غياب pp فقط
      for (const k of new Set([incompleteOrderKey(order), incompleteOrderKeyLegacy(order),
        ...crossIdentityKeys(order)]))
        tombstone.run(k, order.channel_id ?? null,
          order.sheet_row ?? null, a.name, a.id, a.code, a.name, nowIso());
      // لا بقايا حية: شحنات الشركة وتاريخها وملاحظاتها ومهامها
      // وإشعاراتها ومحاولاتها تُمحى معها، وأكوادها بشواهد تمنع
      // عودتها بالمزامنة. لقطة الدفع وحدها تبقى منفصلة الرابط.
      const codes = new Set();
      try { for (const r of db.prepare('SELECT code FROM shipments WHERE order_id=?').all(id)) if (r.code) codes.add(r.code); } catch { /* */ }
      try { for (const r of db.prepare('SELECT code FROM company_shipments WHERE ref_number=?').all(`ORD-${id}`)) if (r.code) codes.add(r.code); } catch { /* */ }
      for (const code of codes) {
        try { db.exec(`CREATE TABLE IF NOT EXISTS deleted_company_shipments (
          code TEXT PRIMARY KEY, deleted_by TEXT NOT NULL DEFAULT '', deleted_at TEXT NOT NULL)`);
          db.prepare(`INSERT INTO deleted_company_shipments(code, deleted_by, deleted_at)
            VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET deleted_by=excluded.deleted_by,
            deleted_at=excluded.deleted_at`).run(code, a.name, nowIso()); } catch { /* */ }
        for (const t of ['company_shipments','company_shipment_history','company_webhook_notes','company_payout_pending'])
          try { db.prepare(`DELETE FROM ${t} WHERE code=?`).run(code); } catch { /* جدول اختياري */ }
        try { db.prepare("DELETE FROM notifications WHERE entity='shipment' AND entity_id=?").run(code); } catch { /* */ }
      }
      for (const [t, col] of [['crm_tasks','order_id'],['callback_reminders','order_id'],
        ['shipment_attempts','order_id']])
        try { db.prepare(`DELETE FROM ${t} WHERE ${col}=?`).run(id); } catch { /* جدول اختياري */ }
      try { db.prepare("DELETE FROM notifications WHERE entity='order' AND entity_id=?").run(String(id)); } catch { /* */ }
      delEvents.run(id);
      delShipments.run(id);
      // لقطة السحب المالي تبقى كاملة، وينفصل رابطها بالطلبية المحذوفة
      try { db.prepare('UPDATE payout_shipments SET order_id=NULL WHERE order_id=?').run(id); } catch { /* لا جدول سحبات */ }
      deleted += Number(delOrder.run(id).changes || 0);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return deleted;
}

// تنظيف الطلبات المكررة الموجودة أصلًا (دخلت قبل توحيد مسارات السحب):
// تجميع النسخ بنفس البصمة ونفس رقم الصف فقط، فالمتماثلة في صفوف مختلفة
// طلبيات مستقلة لا تُمسّ. الباقية: المرفوعة لشركة التوصيل أولًا، ثم التي
// عليها اختيار متغير/ملاحظات، ثم الأقدم. يُدمج الناقص في الباقية، ولا
// تُحذف إلا النسخة الفارغة (لا شحنة، ولا اختيار/ملاحظات أو بيانات
// تختلف عما في الباقية بعد الدمج)، والمرفوعة لا تُمسّ ولا تُحذف أبدًا.
// بلا شواهد حذف: النسخة الباقية يجب أن تبقى قابلة للتحديث من الشيت.
const DEDUPE_MERGE_TEXT = ['date_raw', 'day', 'product', 'customer_name', 'phone', 'wilaya',
  'commune', 'subzone_name', 'variant', 'offer', 'status', 'calls', 'notes', 'signals',
  'sheet_status', 'sheet_notes', 'sheet_data', 'channel_name', 'order_notes'];
const DEDUPE_MERGE_NUM = ['hour', 'quantity', 'price', 'delevery', 'total',
  'zone_id', 'subzone_id', 'channel_id'];
const DEDUPE_CONFLICT_TEXT = ['customer_name', 'wilaya', 'commune', 'subzone_name',
  'variant', 'offer', 'notes', 'signals', 'order_notes'];
const DEDUPE_CONFLICT_NUM = ['quantity', 'price', 'delevery', 'total', 'zone_id', 'subzone_id'];
function duplicateCleanupGroups(db) {
  const tableExists = (name) => !!db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const shipmentOrderIds = tableExists('shipments')
    ? new Set(db.prepare('SELECT order_id FROM shipments').all().map((r) => r.order_id)) : new Set();
  const companyRefs = tableExists('company_shipments')
    ? new Set(db.prepare("SELECT ref_number FROM company_shipments WHERE ref_number <> ''").all()
      .map((r) => r.ref_number)) : new Set();
  const isUploaded = (o) => shipmentOrderIds.has(o.id)
    || o.status === 'مرفوعة لشركة التوصيل' || companyRefs.has(`ORD-${o.id}`);
  const manualScore = (o) => (String(o.notes || '').trim() ? 2 : 0)
    + (String(o.order_notes || '').trim() ? 2 : 0)
    + (String(o.signals || '').trim() ? 1 : 0);
  const byKey = new Map();
  for (const o of db.prepare('SELECT * FROM orders ORDER BY id ASC').all()) {
    const fp = orderFingerprint(o);
    if (!fp || o.sheet_row === null || o.sheet_row === undefined || o.sheet_row === '') continue;
    const k = `${fp}|row:${o.sheet_row}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(o);
  }
  const groups = [];
  for (const copies of byKey.values()) {
    if (copies.length < 2) continue;
    const sorted = [...copies].sort((a, b) =>
      Number(isUploaded(b)) - Number(isUploaded(a))
      || manualScore(b) - manualScore(a) || a.id - b.id);
    const keeper = sorted[0];
    const keeperUploaded = isUploaded(keeper);
    // محاكاة دمج الناقص في الباقية قبل الحكم على فراغ النسخ؛ المرفوعة
    // لا تُمسّ فلا دمج فيها، ونسخة تحمل ما ينقصها ليست فارغة عندها.
    const merged = { ...keeper };
    if (!keeperUploaded) {
      for (const dup of sorted.slice(1)) {
        for (const f of DEDUPE_MERGE_TEXT) {
          if (!String(merged[f] ?? '').trim() && String(dup[f] ?? '').trim()) merged[f] = dup[f];
        }
        for (const f of DEDUPE_MERGE_NUM) {
          const empty = merged[f] === null || merged[f] === undefined || merged[f] === ''
            || ((f === 'quantity' || f === 'total') && !Number(merged[f]));
          if (empty && dup[f] !== null && dup[f] !== undefined && dup[f] !== '') merged[f] = dup[f];
        }
      }
    }
    const isEmptyCopy = (dup) => {
      if (isUploaded(dup)) return false;
      for (const f of DEDUPE_CONFLICT_TEXT) {
        const dv = String(dup[f] ?? '').trim(), mv = String(merged[f] ?? '').trim();
        if (dv && mv && dv !== mv) return false;
        if (keeperUploaded && dv && !mv) return false;
      }
      for (const f of DEDUPE_CONFLICT_NUM) {
        const dv = dup[f], mv = merged[f];
        const dHas = dv !== null && dv !== undefined && dv !== '' && Number(dv) !== 0;
        const mHas = mv !== null && mv !== undefined && mv !== '' && Number(mv) !== 0;
        if (dHas && mHas && Number(dv) !== Number(mv)) return false;
        if (keeperUploaded && dHas && !mHas) return false;
      }
      return true;
    };
    const deletable = sorted.slice(1).filter(isEmptyCopy);
    const keptDuplicates = sorted.slice(1).filter((o) => !deletable.includes(o));
    const mergedFields = {};
    if (!keeperUploaded) {
      for (const f of [...DEDUPE_MERGE_TEXT, ...DEDUPE_MERGE_NUM]) {
        if (f in keeper && String(merged[f] ?? '') !== String(keeper[f] ?? '')) mergedFields[f] = merged[f];
      }
    }
    groups.push({ keeper, keeperUploaded, deletable, keptDuplicates, mergedFields });
  }
  return groups;
}
export function planDuplicateOrderCleanup(db) {
  const groups = duplicateCleanupGroups(db);
  return {
    groups: groups.length,
    deletable: groups.reduce((a, g) => a + g.deletable.length, 0),
    keptDuplicates: groups.reduce((a, g) => a + g.keptDuplicates.length, 0),
  };
}
export function cleanupDuplicateOrders(db, actor = 'system-dedupe') {
  let deleted = 0, mergedGroups = 0;
  const groups = duplicateCleanupGroups(db);
  db.exec('BEGIN');
  try {
    for (const g of groups) {
      if (!g.deletable.length) continue;
      const fields = Object.keys(g.mergedFields);
      if (fields.length && !g.keeperUploaded) {
        db.prepare(`UPDATE orders SET ${fields.map((f) => `${f}=?`).join(', ')}, updated_at=? WHERE id=?`)
          .run(...fields.map((f) => g.mergedFields[f]), nowIso(), g.keeper.id);
        mergedGroups++;
      }
      if (g.mergedFields.status && g.mergedFields.status !== g.keeper.status) {
        addEvent(db, g.keeper.id, { type: 'status', from: g.keeper.status || '',
          to: g.mergedFields.status, source: 'system', actor,
          note: 'حالة مدمجة من نسخة مكررة فارغة' });
        if (isConfirmedStatus(g.mergedFields.status)) {
          db.prepare('UPDATE orders SET confirmed_at=COALESCE(confirmed_at, ?) WHERE id=?')
            .run(g.keeper.created_at || nowIso(), g.keeper.id);
        }
        if (isCancelledStatus(g.mergedFields.status)) {
          db.prepare('UPDATE orders SET cancelled_at=COALESCE(cancelled_at, ?) WHERE id=?')
            .run(nowIso(), g.keeper.id);
        }
      }
      for (const dup of g.deletable) {
        // أحداث النسخة دليل تاريخي: تنتقل للباقية لا تُمسح معها
        db.prepare('UPDATE order_events SET order_id = ? WHERE order_id = ?').run(g.keeper.id, dup.id);
        deleted += Number(db.prepare('DELETE FROM orders WHERE id = ?').run(dup.id).changes || 0);
      }
      if (!g.keeperUploaded) {
        // توحيد مفتاح الباقية إن صار حرًا بعد حذف النسخ الفارغة
        const key = dedupeKey(g.keeper);
        if (g.keeper.dedupe_key !== key
          && !db.prepare('SELECT id FROM orders WHERE dedupe_key = ?').get(key)) {
          db.prepare('UPDATE orders SET dedupe_key=? WHERE id=?').run(key, g.keeper.id);
        }
        addEvent(db, g.keeper.id, { type: 'dedupe', source: 'system', actor,
          note: `حُذفت ${g.deletable.length} نسخة مكررة فارغة من نفس صف الشيت` });
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return {
    groups: groups.length,
    deleted,
    keptDuplicates: groups.reduce((a, g) => a + g.keptDuplicates.length, 0),
    mergedGroups,
  };
}

// إعادة وتأكيد مرة واحدة (2026-12-24) بأمر ميلود: طلبية رقم الهاتف
// 913260203 تعود لتظهر في جدول الطلبات وتصير «مؤكدة» من قاعدة
// البيانات عند أول إقلاع بعد النشر، فيُلغى حذفها الافتراضي إن كانت
// مخفية، فيصير عدد المؤكدة الظاهرة في جدول منتجها 2 بسطرين (المؤكدة
// الموجودة وطلبية هذا الرقم). علامة v6 جديدة غير علامات التأكيد
// والإعادة السابقة حتى تعمل الإعادة من جديد ولو كانت منجزة، والحماية
// من سحب الشيت تقرأ العلامات كلها. علامة الإنجاز في settings تحمل أرقام
// الطلبيات وحالاتها قبل التغيير، حتى لا يعيد سحب الشيت الحالة القديمة
// نفسها فوق التأكيد؛ وإن تغيّرت حالة الشيت لاحقًا لقيمة جديدة مختلفة
// تسري الجديدة كالمعتاد.
//
// سبب بقائها خارج الشريط والجدول رغم حسابها مؤكدة: حالتها «مرفوعة
// لشركة التوصيل»؛ نسبة التأكيد تعدّ المرفوعة مؤكدة، بينما أسطورتها
// والشريط يعرضان «مؤكدة» وحدها، والجدول يستثني المرفوعة. وكان الترحيل
// يعامل اسم الحالة وحده كرفع فعلي فيتخطاها حتى لو لا شحنة عندنا ولا
// مرجع شركة مرتبط بها. لذلك الرفع الفعلي هنا بشحنة/مرجع شركة فقط،
// وتُستهدف نسخ كرسي الصلاة لهذا الرقم كلها أولًا ولا تُختار نسخة منتج
// آخر مكانها. المخفية افتراضيًا أيضًا تدخل الإحصائيات وتخرج من العرض.
export const CONFIRM_PHONE_ONCE_KEY = 'restorePhone913260203ToTable_20261224_v6';
export const CONFIRM_PHONE_ONCE_PREV_KEY = 'restorePhone913260203ToTable_20261224_v5';
export const CONFIRM_PHONE_ONCE_PREV2_KEY = 'restorePhone913260203ToTable_20261224_v4';
export const CONFIRM_PHONE_ONCE_PREV3_KEY = 'restorePhone913260203ToTable_20261224_v3';
export const CONFIRM_PHONE_ONCE_PREV4_KEY = 'confirmPhone913260203_20261224_v2';
export const CONFIRM_PHONE_ONCE_PREV5_KEY = 'confirmPhone0913260203_20261224';
export const CONFIRM_PHONE_ONCE_PHONE = '913260203';
function phoneMatchKey(phone) {
  let digits = String(phone ?? '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\.0+$/, '').replace(/[^\d]/g, '');
  if (digits.startsWith('00218')) digits = digits.slice(5);
  else if (digits.startsWith('218') && digits.length > 10) digits = digits.slice(3);
  digits = digits.replace(/^0+/, '');
  // هوية ليبية صارمة: رقم بلد آخر أو قصير لا يطابق رقمًا ليبيًا بآخر 9
  return /^9\d{8}$/.test(digits) ? digits : '';
}
function uploadedOrderIds(db) {
  const tableExists = (name) => !!db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const ids = tableExists('shipments')
    ? new Set(db.prepare('SELECT order_id FROM shipments').all().map((r) => r.order_id)) : new Set();
  if (tableExists('company_shipments')) {
    for (const r of db.prepare("SELECT ref_number FROM company_shipments WHERE ref_number LIKE 'ORD-%'").all()) {
      const id = Number(/^ORD-([1-9]\d*)$/.exec(String(r.ref_number))?.[1] || 0);
      if (id) ids.add(id);
    }
  }
  return ids;
}
const isPrayerChairOrder = (o) => {
  const product = normStatus(o?.product);
  return product.includes('كرسي') && product.includes('صلاه');
};
// الطلبية المقصودة هي نسخة كرسي الصلاة لهذا الرقم، مهما كانت صيغة الرقم
// المخزنة (09… أو 9 أرقام أو +218…). إن تعددت نسخ كرسي الصلاة بلا شحنة
// فعلية عولجت كلها حتى لا تختار نسخة ظاهرة مكان المقصودة. المرفوعة
// فعلًا بشحنة عندنا أو مرجع شركة لا تُرجع إلى «مؤكدة» ولا تُمسّ؛ أما
// حالة «مرفوعة» وحدها بلا شحنة/مرجع فتُعاد «مؤكدة» ظاهرة بأمر ميلود.
// وإن لم توجد نسخة كرسي صلاة أصلًا بقي السلوك السابق: أحدث طلبية بلا
// شحنة فعلية لهذا الرقم.
export function planConfirmOrderByPhone(db, phone = CONFIRM_PHONE_ONCE_PHONE) {
  const key = phoneMatchKey(phone);
  const matches = key ? db.prepare('SELECT * FROM orders').all()
    .filter((o) => phoneMatchKey(o.phone) === key) : [];
  if (!matches.length) {
    return { found: false, matched: 0, chairMatched: 0, orderIds: [], targets: [], needsChange: false, changed: false };
  }
  const uploadedIds = uploadedOrderIds(db);
  const byRecency = (a, b) => String(b.day || '').localeCompare(String(a.day || ''))
    || (Number(b.hour ?? -1) - Number(a.hour ?? -1)) || (b.id - a.id);
  const isPending = (o) => !uploadedIds.has(o.id);
  const chairMatches = matches.filter(isPrayerChairOrder).sort(byRecency);
  const pendingChair = chairMatches.filter(isPending);
  const pending = matches.filter(isPending).sort(byRecency);
  const targets = pendingChair.length ? pendingChair
    : chairMatches.length ? []
      : pending.slice(0, 1);
  const target = targets[0] || chairMatches[0] || [...matches].sort(byRecency)[0];
  const uploaded = !targets.length;
  const targetPlans = targets.map((o) => ({
    orderId: o.id,
    product: o.product || '',
    fromStatus: o.status || '',
    fromSheetStatus: o.sheet_status || '',
    hiddenFromTable: !!o.hidden_from_table,
    needsChange: !!o.hidden_from_table
      || o.status !== 'مؤكدة' || (o.sheet_status || '') !== 'مؤكدة',
  }));
  return {
    found: true,
    matched: matches.length,
    chairMatched: chairMatches.length,
    orderId: target.id,
    orderIds: targets.map((o) => o.id),
    targets: targetPlans,
    uploaded,
    alreadyConfirmed: targets.length
      ? targets.every((o) => isConfirmedStatus(o.status))
      : isConfirmedStatus(target.status),
    hiddenFromTable: targets.length
      ? targets.some((o) => !!o.hidden_from_table)
      : !!target.hidden_from_table,
    needsChange: targetPlans.some((o) => o.needsChange),
    changed: false,
    fromStatus: target.status || '',
    fromSheetStatus: target.sheet_status || '',
  };
}
export function confirmOrderByPhone(db, phone = CONFIRM_PHONE_ONCE_PHONE, actor = 'system-confirm') {
  const plan = planConfirmOrderByPhone(db, phone);
  if (!plan.found || !plan.needsChange) return plan;
  db.exec('BEGIN');
  try {
    const update = db.prepare(
      "UPDATE orders SET status='مؤكدة', sheet_status='مؤكدة', hidden_from_table=0, confirmed_at=?, updated_at=? WHERE id=?");
    for (const target of plan.targets.filter((o) => o.needsChange)) {
      const at = nowIso(); update.run(at, at, target.orderId);
      addEvent(db, target.orderId, {
        type: 'status', from: target.fromStatus, to: 'مؤكدة', source: 'system', actor,
        note: 'أُعيدت الطلبية لتظهر في الجدول وغُيّرت حالتها إلى مؤكدة من قاعدة البيانات بأمر ميلود (مرة واحدة)',
      });
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { ...plan, changed: true };
}

// ضبط مرة واحدة (2026-12-24) بأمر ميلود: حساب اليوم فقط — لا كل
// الوقت — يجب أن يكون 26 واردة و1 مؤكدة، والنقص من المكررات وحدها
// لا من طلبيات حقيقية. الواردة بتاريخ الطلبية (day، أو لحظة دخولها إن
// غاب) كما في خانات الإحصائيات، والمؤكدة بصيغ التأكيد كلها ومنها
// المرفوعة. لا تُحذف إلا نسخة زائدة داخل مجموعة مكررة (نفس البصمة
// هاتف+منتج+تاريخ، أو نفس الهاتف والمنتج والدقيقة بصيغة تاريخ مختلفة،
// أو نفس صف الشيت والهاتف والمنتج واليوم)، وتبقى من كل مجموعة نسخة
// واحدة: المرفوعة أولًا ثم المؤكدة ثم صاحبة الاختيار/الملاحظات ثم
// الأقدم. المرفوعة لا تُحذف ولا تُمسّ أبدًا، والفريدة لا تُمسّ، ولا
// تُغيَّر حالة أي طلبية لضبط العدد. إن تعذّر بلوغ 26/1 بحذف نسخ مكررة
// فقط (المرفوعة أو الحقيقية وحدها تتجاوز العدد، أو المكررات لا تكفي،
// أو الواردة/المؤكدة أقل من الهدف أصلًا) لا يُحذف شيء ويُذكر السبب،
// ولا تُعلَّم العملية منجزة فتُعاد المحاولة عند الإقلاع التالي.
export const TODAY_COUNTS_ONCE_KEY = 'fixTodayCounts20261224_26incoming1confirmed';
export const TODAY_COUNTS_TARGET = { day: '2026-12-24', incoming: 26, confirmed: 1 };
const incomingDayOf = (o) => normalizeStoredDay(o.day)
  || String(o.created_at || '').slice(0, 10);
function duplicateGroupKeys(o) {
  const keys = [];
  const fp = orderFingerprint(o);
  if (fp) keys.push(fp);
  const phone = phoneMatchKey(o.phone);
  const product = String(o.product || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const day = incomingDayOf(o);
  if (!phone || !day) return keys;
  // نفس الدقيقة بصيغ تاريخ مختلفة (شيت «24/12 - 10H: 00M» أو ISO)
  const raw = String(o.date_raw || '');
  const time = raw.match(/T(\d{1,2}):(\d{2})/) || raw.match(/(\d{1,2})H\s*:\s*(\d{1,2})M/i)
    || raw.match(/(?:^|\s)(\d{1,2}):(\d{2})(?:\s|$)/);
  const hour = o.hour !== null && o.hour !== undefined && o.hour !== ''
    ? Number(o.hour) : (time ? Number(time[1]) : null);
  const minute = time ? Number(time[2]) : null;
  if (product && hour !== null && minute !== null) keys.push(`ts|${phone}|${product}|${day}|${hour}|${minute}`);
  if (o.sheet_row !== null && o.sheet_row !== undefined && o.sheet_row !== '') {
    if (product) keys.push(`row|${o.sheet_row}|${phone}|${product}|${day}`);
    // نفس صف الشيت والهاتف واليوم نسخة واحدة ولو اختلف اسم المنتج
    // بين مسارَي السحب (اسم الشيت مقابل اسم الشركة مثلًا).
    keys.push(`rowphone|${o.sheet_row}|${phone}|${day}`);
  }
  return keys;
}
function todayDuplicateAnalysis(db, { day, incoming: targetIncoming, confirmed: targetConfirmed }) {
  const uploadedIds = uploadedOrderIds(db);
  const isUploaded = (o) => o.status === 'مرفوعة لشركة التوصيل' || uploadedIds.has(o.id);
  const today = db.prepare('SELECT * FROM orders ORDER BY id ASC').all()
    .filter((o) => incomingDayOf(o) === day);
  const confirmedToday = today.filter((o) => isConfirmedStatus(o.status));
  // تجميع المكررات باتحاد مفاتيحها: نسختان تتشاركان أي مفتاح قوي
  // (بصمة/دقيقة/صف) مجموعة واحدة، ولو اختلف رقم الصف بين المسارين.
  const parent = new Map(today.map((o) => [o.id, o.id]));
  const findRoot = (id) => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(id) !== root) { const next = parent.get(id); parent.set(id, root); id = next; }
    return root;
  };
  const byKey = new Map();
  for (const o of today) {
    for (const k of duplicateGroupKeys(o)) {
      if (byKey.has(k)) {
        const a = findRoot(o.id), b = findRoot(byKey.get(k));
        if (a !== b) parent.set(a, b);
      } else byKey.set(k, o.id);
    }
  }
  const groupsMap = new Map();
  for (const o of today) {
    const root = findRoot(o.id);
    if (!groupsMap.has(root)) groupsMap.set(root, []);
    groupsMap.get(root).push(o);
  }
  const manualScore = (o) => (String(o.notes || '').trim() ? 2 : 0)
    + (String(o.order_notes || '').trim() ? 2 : 0)
    + (String(o.signals || '').trim() ? 1 : 0);
  const completeness = (o) => ['customer_name', 'wilaya', 'commune', 'variant']
    .filter((f) => String(o[f] ?? '').trim()).length
    + (o.price !== null && o.price !== undefined ? 1 : 0)
    + (Number(o.total) ? 1 : 0);
  const groups = [...groupsMap.values()].filter((g) => g.length > 1).map((copies) => {
    const sorted = [...copies].sort((a, b) =>
      Number(isUploaded(b)) - Number(isUploaded(a))
      || Number(isConfirmedStatus(b.status)) - Number(isConfirmedStatus(a.status))
      || manualScore(b) - manualScore(a)
      || completeness(b) - completeness(a)
      || a.id - b.id);
    return { keeper: sorted[0], copies: sorted.slice(1) };
  });
  // النسخة القابلة للحذف: زائدة في مجموعتها وغير مرفوعة. الأفرغ أولًا
  // ثم الأحدث، فتبقى صاحبة البيانات والأقدم من النسخ.
  const deletable = groups.flatMap((g) => g.copies
    .filter((o) => !isUploaded(o))
    .map((o) => ({ order: o, keeper: g.keeper })))
    .sort((a, b) => manualScore(a.order) - manualScore(b.order)
      || completeness(a.order) - completeness(b.order)
      || b.order.id - a.order.id);
  const deletableConfirmed = deletable.filter((d) => isConfirmedStatus(d.order.status));
  const deletableUnconfirmed = deletable.filter((d) => !isConfirmedStatus(d.order.status));
  const excessIncoming = today.length - targetIncoming;
  const excessConfirmed = confirmedToday.length - targetConfirmed;
  const needConfirmed = excessConfirmed;
  const needUnconfirmed = excessIncoming - excessConfirmed;
  const feasible = excessIncoming >= 0 && excessConfirmed >= 0 && needUnconfirmed >= 0
    && deletableConfirmed.length >= needConfirmed
    && deletableUnconfirmed.length >= needUnconfirmed;
  const uploadedToday = today.filter(isUploaded);
  let reason = '';
  if (!feasible) {
    if (excessIncoming < 0 || excessConfirmed < 0) {
      reason = `واردة اليوم ${today.length} ومؤكدته ${confirmedToday.length} أقل من الهدف ${targetIncoming}/${targetConfirmed}، والحذف لا يزيد العدد`;
    } else if (uploadedToday.filter((o) => isConfirmedStatus(o.status)).length > targetConfirmed
      || uploadedToday.length > targetIncoming) {
      reason = `المرفوعة لشركة التوصيل وحدها في واردة اليوم ${uploadedToday.length} ومؤكدتها ${uploadedToday.filter((o) => isConfirmedStatus(o.status)).length}، ولا تُحذف مرفوعة`;
    } else {
      reason = `المكررات القابلة للحذف لا تكفي: يلزم حذف ${needConfirmed} مؤكدة مكررة و${needUnconfirmed} غير مؤكدة مكررة، والمتاح ${deletableConfirmed.length} و${deletableUnconfirmed.length}، ولا تُحذف طلبية حقيقية`;
    }
  }
  const selected = feasible
    ? [...deletableConfirmed.slice(0, needConfirmed),
      ...deletableUnconfirmed.slice(0, needUnconfirmed)] : [];
  return {
    day, targetIncoming, targetConfirmed,
    incoming: today.length, confirmed: confirmedToday.length,
    excessIncoming, excessConfirmed,
    duplicateGroups: groups.length,
    deletableDuplicates: deletable.length,
    deletableConfirmed: deletableConfirmed.length,
    deletableUnconfirmed: deletableUnconfirmed.length,
    uploadedToday: uploadedToday.length,
    feasible, reason,
    needsChange: feasible && excessIncoming > 0,
    selected, isUploaded,
    leftoverDuplicates: deletable.length - selected.length,
  };
}
export function planTodayDuplicateCounts(db, target = TODAY_COUNTS_TARGET) {
  const { selected, isUploaded, ...plan } = todayDuplicateAnalysis(db, target);
  return { ...plan, deleteIds: selected.map((d) => d.order.id) };
}
export function fixTodayDuplicateCounts(db, actor = 'system-today-counts', target = TODAY_COUNTS_TARGET) {
  const analysis = todayDuplicateAnalysis(db, target);
  const { selected, isUploaded, ...plan } = analysis;
  if (!analysis.feasible || !analysis.needsChange) {
    return { ...plan, deleteIds: [], deleted: 0, changed: false,
      afterIncoming: analysis.incoming, afterConfirmed: analysis.confirmed };
  }
  const deletedByKeeper = new Map();
  db.exec('BEGIN');
  try {
    for (const { order: dup, keeper } of selected) {
      // دمج الناقص في الباقية قبل حذف النسخة، دون حالة/حالة شيت حتى
      // لا يتغيّر حساب المؤكدة، والمرفوعة لا تُمسّ ولا يُدمج فيها شيء.
      if (!isUploaded(keeper)) {
        const current = db.prepare('SELECT * FROM orders WHERE id=?').get(keeper.id);
        const sets = [], vals = [];
        for (const f of ['customer_name', 'wilaya', 'commune', 'subzone_name', 'variant',
          'offer', 'notes', 'signals', 'calls']) {
          if (f in current && !String(current[f] ?? '').trim() && String(dup[f] ?? '').trim()) {
            sets.push(`${f}=?`); vals.push(dup[f]);
          }
        }
        for (const f of ['quantity', 'price', 'delevery', 'total', 'zone_id', 'subzone_id']) {
          const empty = current[f] === null || current[f] === undefined || current[f] === ''
            || ((f === 'quantity' || f === 'total') && !Number(current[f]));
          if (f in current && empty && dup[f] !== null && dup[f] !== undefined && dup[f] !== '') {
            sets.push(`${f}=?`); vals.push(dup[f]);
          }
        }
        const dupNotes = String(dup.order_notes || '').trim();
        const keeperNotes = String(current.order_notes || '').trim();
        if (dupNotes && dupNotes !== keeperNotes && !keeperNotes.includes(dupNotes)) {
          sets.push('order_notes=?');
          vals.push(keeperNotes ? `${keeperNotes} | ${dupNotes}` : dupNotes);
        }
        if (sets.length) {
          db.prepare(`UPDATE orders SET ${sets.join(', ')}, updated_at=? WHERE id=?`)
            .run(...vals, nowIso(), keeper.id);
        }
      }
      // بلا شواهد حذف: الباقية بنفس البصمة يجب أن تبقى قابلة لتحديث
      // الشيت، وبصمة بعدّادها في السحب تمنع عودة النسخة المحذوفة.
      db.prepare('DELETE FROM order_events WHERE order_id = ?').run(dup.id);
      db.prepare('DELETE FROM orders WHERE id = ?').run(dup.id);
      deletedByKeeper.set(keeper.id, (deletedByKeeper.get(keeper.id) || 0) + 1);
    }
    for (const [keeperId, n] of deletedByKeeper) {
      const keeper = db.prepare('SELECT * FROM orders WHERE id=?').get(keeperId);
      if (keeper && !isUploaded(keeper)) {
        addEvent(db, keeperId, { type: 'dedupe', source: 'system', actor,
          note: `حُذفت ${n} نسخة مكررة من واردة اليوم بأمر ميلود ليصح حساب اليوم ${target.incoming} واردة و${target.confirmed} مؤكدة` });
      }
    }
    // تحقق قبل الالتزام: الحساب بعد الحذف هو الهدف حرفيًا، وإلا تراجع كلي.
    const after = db.prepare('SELECT * FROM orders').all()
      .filter((o) => incomingDayOf(o) === target.day);
    const afterConfirmed = after.filter((o) => isConfirmedStatus(o.status)).length;
    if (after.length !== target.incoming || afterConfirmed !== target.confirmed) {
      throw new Error(`حساب اليوم بعد حذف المكررات ${after.length}/${afterConfirmed} لا يساوي الهدف ${target.incoming}/${target.confirmed}`);
    }
    db.exec('COMMIT');
    return { ...plan, deleteIds: selected.map((d) => d.order.id),
      deleted: selected.length, changed: true,
      afterIncoming: after.length, afterConfirmed };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// طلبات التجربة باسم الزبون «test» بأمر ميلود (2026-12-26): لا تمر
// للنظام نهائيًا، تُتجاهل عند السحب/الاستيراد فقط فلا تدخل قاعدة
// البيانات ولا أي إحصائية. «test» كلمة مستقلة في الاسم بأي حالة
// أحرف أو مسافات/ترقيم حولها (test / TEST / Ahmed test / test1)،
// واسم حقيقي يحويها داخل كلمة أخرى (Testa) لا يُمسّ. الموجود أصلًا
// في قاعدة البيانات لا يُحذف بهذه القاعدة؛ التجاهل عند الدخول فقط.
export function isTestCustomerName(name) {
  const tokens = String(name ?? '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return tokens.some((t) => /^test\d*$/.test(t));
}

// إدخال الطلبات من الشيت/قنوات البيع وCSV دون تكرار، مع أحداث دورة حياة.
// قاعدة ميلود حرفيًا: مصدر بيانات الطلبات هو قاعدة البيانات فقط. الشيت
// يُستعمل أول مرة فقط لإدخال الطلبات غير المكررة وتنتهي مهمته: عند أي
// سحب جديد تبقى قاعدة البيانات كما هي، لا تتأثر بأي حقل في الشيت
// (اتصالات/ملاحظات/سعر/منطقة…) — باستثناء واحد أمر به ميلود
// 2026-12-26: الطلبية المؤكدة في عمود حالة الطلب بالشيت تُحفظ مؤكدة
// في قاعدة البيانات، فلا تبقى مؤكدة في الشيت وحده وغائبة عن خانة
// الطلبات المؤكدة بالرئيسية. التأكيد وحده يمر، وباقي الحقول لا تُلمس،
// والملغاة/المرفوعة لا تُرجعها حالة الشيت. ومعرف الطلبية
// هو رقم الهاتف مع المنتج: نفس الهاتف ونفس المنتج لا يمر أبدًا مرة
// ثانية ولا يدخل قاعدة البيانات، ونفس الهاتف مع منتج مختلف عادي.
// CSV اليدوي لغير المدير يحدّث بيانات الموجودة لكنه لا يغيّر حالتها
// أبدًا؛ واستيراد المدير الخارجي insertOnly كسحب الشيت حرفيًا:
// الموجود (هاتف+منتج) لا يُلمس إطلاقًا ولا تتغير حالته.
export function upsertOrders(db, orders, { source = 'sheet', actor = '', insertOnly = false, monthlyOrderLimit = null, monthStartIso = null } = {}) {
  ensureDeletedOrdersTable(db);
  const sheetPull = insertOnly || source === 'sheet' || source === 'channel';
  let inserted = 0, updated = 0, statusChanged = 0, skipped = 0, deletedSkipped = 0, duplicateSkipped = 0, testSkipped = 0, planSkipped = 0;
  // v431: حد الباقة الشهري عند نقطة الإدخال الوحيدة؛ الإدخال الحقيقي
  // وحده يستهلك، والمكرر/الموجود لا يُمنع ولا يستهلك، والزائد يُتخطى
  // بلا شاهد حذف فيدخل بعد الترقية أو الشهر التالي عند السحب التالي.
  let planRemaining = null;
  if (monthlyOrderLimit != null && monthStartIso) {
    try {
      const used = Number(db.prepare('SELECT COUNT(*) n FROM orders WHERE created_at>=?')
        .get(monthStartIso)?.n || 0);
      planRemaining = Math.max(0, monthlyOrderLimit - used);
    } catch { planRemaining = null; }
  }
  const insertedIds = [];
  const statusChangedIds = [];
  const duplicateFresh = [];
  const find = db.prepare('SELECT * FROM orders WHERE dedupe_key = ?');
  const findDeleted = db.prepare('SELECT dedupe_key, deleted_at FROM deleted_orders WHERE dedupe_key = ?');
  const insert = db.prepare(`INSERT INTO orders
    (dedupe_key, sheet_row, date_raw, day, hour, product, customer_name, phone, wilaya, commune,
     quantity, variant, offer, price, delevery, total, status, calls, notes, signals, source, channel_id, channel_name, created_at, updated_at,
     sheet_status, sheet_notes, sheet_data, confirmed_at, cancelled_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const update = db.prepare(`UPDATE orders SET dedupe_key=?, sheet_row=?, date_raw=?, day=?, hour=?, product=?,
    customer_name=?, phone=?, wilaya=?, commune=?, quantity=?, variant=?, offer=?, price=?, delevery=?, total=?, status=?,
    calls=?, signals=?, sheet_status=?, sheet_notes=?, sheet_data=?,
    channel_id=COALESCE(channel_id, ?),
    channel_name=CASE WHEN COALESCE(channel_name, '') = '' THEN ? ELSE channel_name END,
    updated_at=? WHERE id=?`);
  const hasShipment = db.prepare("SELECT id FROM shipments WHERE order_id = ? AND COALESCE(status_code,'')<>'RJCT'");
  // هويات هاتف+منتج الموجودة أصلًا في قاعدة البيانات، وتُضاف إليها كل
  // طلبية تدخل في هذه الدفعة نفسها فلا تمر نسختها الثانية داخلها.
  const identityPool = new Map();
  const fpPool = new Map();
  // صف ناقص (هاتف غير صالح أو منتج فارغ) لا هوية هاتف+منتج له،
  // فكان انزياح صفه في الشيت يعيد إدخاله طلبًا وهميًا جديدًا كل مرة.
  // بصمة ناقصة ثابتة بلا رقم صف تمنع عودته مهما تحرك موضعه.
  const incompleteKey = incompleteOrderKey;
  const incompletePool = new Set();
  // v436: التجميع يُستشار بهواتف الدفعة الواردة وحدها؛ تحميل كل
  // الطلبيات عند كل طلبية متجر كان O(n) لكل إدخال وO(n²) للشهر.
  // دفعة ضخمة (سحب شيت كامل) تبقى بالتحميل الكامل مرة واحدة.
  const poolRows = (() => {
    if (orders.length > 2000) return db.prepare('SELECT * FROM orders ORDER BY id ASC').all();
    const variants = new Set();
    const digitForms = new Set();
    const arabic = (s) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    for (const o of orders) {
      if (o.phone) variants.add(String(o.phone).trim());
      const d = phoneMatchKey(o.phone);
      if (d) {
        for (const v of [d, '0' + d, '+218' + d, '00218' + d, '218' + d,
          arabic(d), arabic('0' + d), arabic('218' + d)])
          variants.add(v);
        // v437: هاتف مخزن بمسافات/شرطات كان يفلت من التجميع
        // المستهدف فيدخل مكررًا عند سحب الشيت؛ المطابقة بالأرقام
        // وحدها بعد نزع الفواصل من العمود نفسه. والصيغ بلاحقة
        // «.0» من خلايا الشيت الرقمية معها حتى لا تفلت المخفية.
        for (const v of [d, '0' + d, '218' + d, '00218' + d,
          d + '0', '0' + d + '0', '218' + d + '0', '00218' + d + '0']) digitForms.add(v);
      }
    }
    const byId = new Map();
    const list = [...variants];
    for (let i = 0; i < list.length; i += 400) {
      const chunk = list.slice(i, i + 400);
      for (const e of db.prepare(
        `SELECT * FROM orders WHERE phone IN (${chunk.map(() => '?').join(',')}) ORDER BY id ASC`)
        .all(...chunk)) byId.set(e.id, e);
    }
    const digits = [...digitForms];
    // أرقام عربية/شرقية مخزنة بمسافات أو بمقدمة دولية كانت تفلت من
    // التجميع المستهدف فتدخل نسخة ظاهرة من طلبية مخفية افتراضيًا؛
    // تُطبَّع في SQL نفسه إلى أرقام لاتينية بلا فواصل قبل المطابقة.
    let phoneDigitsSql = "COALESCE(phone,'')";
    for (const sep of [' ', '-', '+', '(', ')', '.', '/'])
      phoneDigitsSql = `REPLACE(${phoneDigitsSql},'${sep}','')`;
    [...'٠١٢٣٤٥٦٧٨٩'].forEach((ch, i) => {
      phoneDigitsSql = `REPLACE(${phoneDigitsSql},'${ch}','${i}')`;
    });
    [...'۰۱۲۳۴۵۶۷۸۹'].forEach((ch, i) => {
      phoneDigitsSql = `REPLACE(${phoneDigitsSql},'${ch}','${i}')`;
    });
    for (let i = 0; i < digits.length; i += 400) {
      const chunk = digits.slice(i, i + 400);
      for (const e of db.prepare(
        `SELECT * FROM orders WHERE ${phoneDigitsSql} IN (${chunk.map(() => '?').join(',')}) ORDER BY id ASC`)
        .all(...chunk)) byId.set(e.id, e);
    }
    // الناقصة الهوية: مرشحوها بنفس الاسم أو التاريخ الخام أو أرقام
    // الهاتف المطبَّعة — تغيّر صيغة التاريخ ومسافات الاسم معًا كان
    // يُفلت المخفية/المحذوفة من التجميع فتعود نسخة ظاهرة.
    const incOrders = orders.filter((o) => !phoneProductKey(o));
    const incNames = [...new Set(incOrders
      .map((o) => String(o.customer_name || '').trim()).filter(Boolean))];
    const incDates = [...new Set(incOrders
      .map((o) => String(o.date_raw || '').trim()).filter(Boolean))];
    const incPhones = [...new Set(incOrders.flatMap((o) => {
      const d = phoneDigitsOnly(o.phone);
      return d ? [d, d + '0'] : [];
    }))];
    if (incNames.length || incDates.length || incPhones.length) {
      const conds = []; const args = [];
      if (incNames.length) { conds.push(`customer_name IN (${incNames.map(() => '?').join(',')})`); args.push(...incNames); }
      if (incDates.length) { conds.push(`date_raw IN (${incDates.map(() => '?').join(',')})`); args.push(...incDates); }
      if (incPhones.length) { conds.push(`${phoneDigitsSql} IN (${incPhones.map(() => '?').join(',')})`); args.push(...incPhones); }
      for (const e of db.prepare(
        `SELECT * FROM orders WHERE (${conds.join(' OR ')}) ORDER BY id ASC`)
        .all(...args)) byId.set(e.id, e);
    }
    return [...byId.values()].sort((a, b) => a.id - b.id);
  })();
  for (const e of poolRows) {
    const pp = phoneProductKey(e);
    if (pp && !identityPool.has(pp)) identityPool.set(pp, e);
    incompletePool.add(incompleteKey(e));
    const fp = orderFingerprint(e);
    if (!fp) continue;
    if (!fpPool.has(fp)) fpPool.set(fp, []);
    fpPool.get(fp).push(e);
  }
  const removeFromPool = (fp, id) => {
    const pool = fp ? fpPool.get(fp) : null;
    if (!pool) return;
    const i = pool.findIndex((e) => e.id === id);
    if (i >= 0) pool.splice(i, 1);
  };
  // تحديث CSV اليدوي: حالة الطلبية الموجودة في قاعدة البيانات لا
  // تتغير أبدًا من ملف، مهما كانت حالة الملف؛ الحالة لا تتغير إلا
  // بفعل مقصود من عضو مخول (تعديل يدوي/جماعي/رفع للشركة).
  const handleExistingCsv = (existing, o, key) => {
    const uploadedExisting = existing.status === 'مرفوعة لشركة التوصيل' || !!hasShipment.get(existing.id);
    const nextStatus = existing.status;
    update.run(uploadedExisting ? existing.dedupe_key : key,
      o.sheet_row, o.date_raw, o.day, o.hour, o.product, o.customer_name, o.phone,
      o.wilaya, o.commune, o.quantity, o.variant || '', o.offer || '', o.price ?? null,
      o.delevery ?? null, o.total,
      nextStatus, o.calls,
      o.signals || existing.signals || '',
      existing.sheet_status || '',
      o.sheet_notes || '', o.sheet_data || '',
      o.channel_id ?? null, o.channel_name || '', nowIso(), existing.id);
    updated++;
  };
  // تأكيد الشيت وحده يمر إلى قاعدة البيانات (أمر ميلود 2026-12-26):
  // طلبية موجودة صارت «مؤكدة» بصيغة تأكيد في عمود حالة الطلب تُحفظ
  // مؤكدة هنا فتظهر في خانة الطلبات المؤكدة بالرئيسية، دون لمس أي
  // حقل آخر ودون نسبة التأكيد لمن سحب الشيت. الملغاة لا تُبعث،
  // والمؤكدة/المرفوعة أصلًا تبقى كما هي.
  const confirmSync = source === 'sheet' || source === 'channel';
  // v475 ميلود: طلبية السيت الحديثة تدخل واردة أولًا لا مؤكدة.
  // صف شيت طابعه حديث (≤60 دقيقة أو مستقبلي ≤ساعتين بانحراف ساعة
  // الجهاز) وحالته «مؤكدة» لم يؤكدها أحد بعد — الحالة منسوخة/
  // افتراضية في الشيت — فلا تُحسب مؤكدة ولا تحوّل موجودة بصمت.
  const freshSheetOrder = (o) => confirmSync
    && sheetOrderNotifyDecision({ dateRaw: o.date_raw });
  const confirmFromSheet = (existing, o) => {
    if (!confirmSync || !existing || !isConfirmedStatus(o.status)) return false;
    if (freshSheetOrder(o)) {
      // شاهد ملاحظة فقط: بلا هذا الختم كان السحب بعد ساعة يحوّلها
      // مؤكدة تلقائيًا؛ الختم يجعل حارس «لم تتغير قيمة الشيت» يمنع
      // الارتداد، والتأكيد الحقيقي يبقى فعلًا في المنصة.
      if (existing.sheet_status !== (o.sheet_status || o.status)) {
        db.prepare('UPDATE orders SET sheet_status=? WHERE id=?')
          .run(o.sheet_status || o.status, existing.id);
        existing.sheet_status = o.sheet_status || o.status;
      }
      return false;
    }
    // قيمة الشيت لم تتغير عن آخر ملاحظة: لا ارتداد فوق إلغاء تأكيد
    // يدوي/جماعي لاحق. تُحدَّث الملاحظة فقط إن كانت الطلبية مؤكدة
    // أصلًا أو ملغاة، حتى لا يرتدّ تأكيد قديم بعد إلغاء التأكيد.
    if (isConfirmedStatus(existing.sheet_status)) {
      if (existing.sheet_status !== (o.sheet_status || o.status)) {
        db.prepare('UPDATE orders SET sheet_status=? WHERE id=?')
          .run(o.sheet_status || o.status, existing.id);
        existing.sheet_status = o.sheet_status || o.status;
      }
      return false;
    }
    if (isConfirmedStatus(existing.status) || isCancelledStatus(existing.status)) {
      // v419: بديل confirmed_at الوحيد تاريخ دخول النظام created_at؛
      // يوم الشيت لا يُحسب به تأكيد أبدًا.
      db.prepare(`UPDATE orders SET sheet_status=?,
        confirmed_at=CASE WHEN ? AND confirmed_at IS NULL
          THEN COALESCE(NULLIF(?, ''), ?) ELSE confirmed_at END WHERE id=?`)
        .run(o.sheet_status || o.status || 'مؤكدة',
          isConfirmedStatus(existing.status) ? 1 : 0,
          existing.created_at || '', nowIso(), existing.id);
      existing.sheet_status = o.sheet_status || o.status || 'مؤكدة';
      return false;
    }
    // v419: تأكيد الشيت بلا confirmed_at يُحسب بتاريخ دخول النظام
    // created_at وحده، لا بيوم الشيت ولا بلحظة ملاحظة المزامنة.
    const seenAt = nowIso();
    const at = existing.created_at || seenAt;
    const hasCompanyRef = (() => { try {
      return !!db.prepare("SELECT code FROM company_shipments WHERE ref_number=? AND COALESCE(status_code,'')<>'RJCT' LIMIT 1")
        .get(`ORD-${existing.id}`);
    } catch { return false; } })();
    const target = (hasShipment.get(existing.id) || hasCompanyRef)
      ? UPLOADED_STATUS
      : (canonicalStatus(o.status) === MANUAL_UPLOADED_STATUS ? MANUAL_UPLOADED_STATUS : 'مؤكدة');
    db.prepare(`UPDATE orders SET status=?, sheet_status=?,
      confirmed_at=COALESCE(confirmed_at, ?), confirmed_by_id=NULL,
      cancelled_at=NULL, updated_at=? WHERE id=?`)
      .run(target, o.sheet_status || o.status || 'مؤكدة', at, seenAt, existing.id);
    addEvent(db, existing.id, { type: 'status', from: existing.status || '',
      to: target, source, actor,
      note: 'حُفظت مؤكدة في قاعدة البيانات من عمود حالة الطلب في الشيت' });
    existing.status = target;
    existing.confirmed_at = existing.confirmed_at || at;
    existing.sheet_status = o.sheet_status || o.status || 'مؤكدة';
    statusChanged++;
    statusChangedIds.push(existing.id);
    return true;
  };
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      // اسم الزبون «test»: تُتجاهل فورًا قبل أي فحص، فلا تدخل قاعدة
      // البيانات ولا الإحصائيات ولا تُحدّث موجودة أبدًا.
      if (isTestCustomerName(o.customer_name)) { testSkipped++; skipped++; continue; }
      if (!o.date_raw && !o.phone && !o.product) continue;
      o.phone = canonicalPhone(o.phone);
      const key = dedupeKey(o);
      const fp = orderFingerprint(o);
      const pp = phoneProductKey(o);
      // محذوفة سابقًا نهائيًا: لا تعود أبدًا مع سحب الشيت أو إعادة
      // الاستيراد، وإن وُجدت نسخة منها رغم الشاهد تُمسح فورًا.
      // v433: طلب متجر جديد بعد حذف سابق طلبية مشروعة جديدة، لا
      // صف شيت قديم يعود؛ شاهد الحذف لا يحجبه فيرى الزبون نجاحًا
      // بلا طلبية. حماية تكرار المتجر 24 ساعة تحرس الازدواج.
      const tomb = source === 'store' ? null
        : findDeleted.get(key) || (fp && findDeleted.get(fp))
        || (pp && findDeleted.get(pp))
        || findDeleted.get(incompleteKey(o)) || findDeleted.get(incompleteOrderKeyLegacy(o))
        || crossIdentityKeys(o).map((k) => findDeleted.get(k)).find(Boolean);
      if (tomb) {
        // الشبح قد يطابق بالهوية/البصمة ومفتاحه مختلف: يُمسح أيًّا كان
        const ghosts = new Map();
        const byKey = find.get(key);
        if (byKey) ghosts.set(byKey.id, byKey);
        if (pp && identityPool.has(pp)) ghosts.set(identityPool.get(pp).id, identityPool.get(pp));
        for (const e of (fp ? fpPool.get(fp) || [] : [])) ghosts.set(e.id, e);
        // شبح أُنشئ بعد شاهد الحذف طلبية جديدة مشروعة (متجر مثلًا
        // بنفس الهاتف والمنتج): لا يمسحه سحب صف قديم من الشيت.
        const tombAt = Date.parse(tomb.deleted_at || '') || 0;
        for (const ghost of ghosts.values()) {
          const ghostAt = Date.parse(ghost.created_at || '') || 0;
          if (tombAt && ghostAt > tombAt) continue;
          db.prepare('DELETE FROM order_events WHERE order_id = ?').run(ghost.id);
          db.prepare('DELETE FROM shipments WHERE order_id = ?').run(ghost.id);
          db.prepare('DELETE FROM orders WHERE id = ?').run(ghost.id);
          removeFromPool(fp, ghost.id);
          if (pp && identityPool.get(pp)?.id === ghost.id) identityPool.delete(pp);
        }
        deletedSkipped++;
        continue;
      }
      // المطابقة الدقيقة بمفتاح الصف أولًا: تأكيد الشيت يصيب صاحب
      // الصف نفسه لا نسخة قديمة بنفس الهاتف والمنتج في صف آخر.
      const existing = find.get(key);
      if (existing) {
        removeFromPool(fp, existing.id);
        if (sheetPull) {
          confirmFromSheet(existing, o);
          if (pp && phoneProductKey(existing) === pp) duplicateSkipped++;
          skipped++; continue;
        }
        handleExistingCsv(existing, o, key);
        continue;
      }
      // نفس الهاتف ونفس المنتج موجود أصلًا: لا يمر أبدًا ولا يدخل
      // قاعدة البيانات، وقاعدة البيانات تبقى كما هي حرفيًا — إلا
      // تأكيد الشيت وحده فيُحفظ مؤكدة كما أمر ميلود.
      if (sheetPull && pp && identityPool.has(pp)) {
        const dupExisting = identityPool.get(pp);
        confirmFromSheet(dupExisting, o);
        // v475: محاولة طلب حديثة من السيت بنفس الهاتف والمنتج لا
        // تدخل ثانية بهوية هاتف+منتج، لكنها طلب جديد فعليًا فيجب
        // أن ترن — كان تحويلها الصامت لمؤكدة بلا إدخال يعني لا
        // إشعار أبدًا. مفتاح ثابت بالمحاولة فإعادة السحب لا ترن ثانية.
        if (freshSheetOrder(o)) duplicateFresh.push({ id: dupExisting.id,
          dateRaw: o.date_raw, dedupeKey: `new-order-dup:${dupExisting.id}:${o.date_raw}` });
        duplicateSkipped++; skipped++;
        continue;
      }
      // بلا هوية هاتف+منتج كاملة (هاتف أو منتج فارغ): بصمة
      // هاتف+منتج+تاريخ تمنع تكرار نفس الصف المنزاح من الشيت،
      // وموجودها لا يُعدَّل من سحب الشيت أيضًا.
      if (sheetPull && incompletePool.has(incompleteKey(o))) {
        duplicateSkipped++; skipped++; continue;
      }
      const pool = fp ? fpPool.get(fp) : null;
      if (pool?.length) {
        const sameRow = pool.findIndex((e) => Number(e.sheet_row) === Number(o.sheet_row));
        const matched = sameRow >= 0 ? pool.splice(sameRow, 1)[0]
          : (sheetPull ? pool.shift() : null);
        if (matched) {
          if (sheetPull) {
            confirmFromSheet(matched, o);
            if (freshSheetOrder(o)) duplicateFresh.push({ id: matched.id,
              dateRaw: o.date_raw, dedupeKey: `new-order-dup:${matched.id}:${o.date_raw}` });
            skipped++; continue;
          }
          handleExistingCsv(matched, o, key);
          continue;
        }
      }
      if (planRemaining !== null && planRemaining <= 0) { planSkipped++; skipped++; continue; }
      // v419: created_at لحظة دخول النظام، وهي بديل confirmed_at
      // الوحيد عند غيابه؛ يوم الشيت day لا يُحسب به تأكيد أبدًا.
      const enteredAt = nowIso();
      // v475 ميلود: الحديثة من السيت واردة أولًا (بدون حالة) ولو
      // كتب الشيت «مؤكدة»؛ التاريخية المؤكدة في الشيت تبقى مؤكدة
      // كما أمر 2026-12-26. ويوم مستقبلي بانحراف ساعة الجهاز
      // يُثبَّت ليوم الدخول بالجزائر فتدخل واردة اليوم لا غدًا.
      const freshEntry = freshSheetOrder(o);
      const entryStatus = freshEntry && isConfirmedStatus(o.status) ? ''
        : canonicalStatus(o.status) === UPLOADED_STATUS
        || ['تم التسليم', 'مسلمة'].includes(String(o.status || '').trim())
        ? 'مؤكدة' : o.status;
      const confirmedAtOnEntry = !isConfirmedStatus(entryStatus) ? null : enteredAt;
      const entryDay = freshEntry && o.day && o.day > algiersDay() ? algiersDay() : o.day;
      const info = insert.run(key, o.sheet_row, o.date_raw, entryDay, o.hour, o.product, o.customer_name,
        o.phone, o.wilaya, o.commune, o.quantity, o.variant || '', o.offer || '', o.price ?? null, o.delevery ?? null, o.total, entryStatus, o.calls, o.notes || '',
        o.signals || '', source, o.channel_id ?? null, o.channel_name || '', enteredAt, enteredAt,
        o.sheet_status || o.status || '', o.sheet_notes || '', o.sheet_data || '',
        confirmedAtOnEntry, isCancelledStatus(entryStatus) ? enteredAt : null);
      const newId = Number(info.lastInsertRowid);
      addEvent(db, newId, {
        type: 'created', to: entryStatus || 'جديد', source, actor,
        note: source === 'sheet' || source === 'channel' ? 'طلب جديد من Google Sheet'
          : source === 'manual' ? 'طلب جديد أُضيف يدويًا من صفحة الطلبيات' : 'طلب مستورد',
      });
      if (pp && !identityPool.has(pp)) identityPool.set(pp, { ...o, id: newId });
      if (!pp) incompletePool.add(incompleteKey(o));
      if (fp) {
        if (!fpPool.has(fp)) fpPool.set(fp, []);
        fpPool.get(fp).push({ ...o, id: newId, dedupe_key: key });
      }
      insertedIds.push(newId);
      inserted++;
      if (planRemaining !== null) planRemaining--;
    }
    for (const id of insertedIds) assignOrder(db, db.prepare('SELECT * FROM orders WHERE id=?').get(id));
    // v436: ملفات الهاتف تُعاد عند القراءة/مزامنة الشركة ببصمة كاش،
    // لا إعادة حساب كاملة لكل طلبية واردة.
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { inserted, updated, skipped, deletedSkipped, duplicateSkipped, testSkipped, planSkipped, statusChanged, insertedIds, statusChangedIds, duplicateFresh, total: orders.length };
}

// --- CSV (استيراد/تصدير بديل عن الشيت) ---
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

export function csvToOrders(text) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  // تخطي صف العناوين إن وُجد
  const start = /date|product|حالة/i.test(rows[0].join(',')) ? 1 : 0;
  return rows.slice(start).map((r, i) => rowToOrder(r, start + i + 1));
}

// استيراد ملف خارجي (للمدير): بنية الشيت حرفيًا لا بنية مخترعة.
// العناوين هي أعمدة الشيت بالترتيب نفسه من Date إلى total، ويليها
// اختياريًا حالة الطلب/عدد الاتصالات/ملاحظات بالترتيب نفسه. الصف
// الصالح يمر بمسار channelRowsToOrders نفسه الذي يحوّل صفوف قنوات
// الشيت (نفس الأعمدة والتحقق والهوية هاتف+منتج عند الإدخال)،
// والصف غير المطابق يُرفض ويُبلَّغ برقم صفه وسببه ولا يُخترع له
// أي حقل. الحقول الاختيارية الناقصة تبقى ناقصة كما في سحب الشيت.
export const SHEET_CSV_HEADERS = ['Date', 'Product', 'full name', 'Phone', 'Wilaya',
  'Commune', 'Quantity', 'Variant', 'price', 'delevery', 'total',
  'حالة الطلب', 'عدد الاتصالات', 'ملاحظات'];
export function parseExternalOrdersCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) {
    return { orders: [], rejected: [{ row: 1, reason: 'الملف فارغ: لا صف عناوين ولا طلبات' }] };
  }
  const header = rows[0].map((h) => clean(h));
  const headerOk = header.length >= 11 && header.length <= SHEET_CSV_HEADERS.length
    && header.every((h, i) => h.toLowerCase() === SHEET_CSV_HEADERS[i].toLowerCase());
  if (!headerOk) {
    return { orders: [], rejected: [{ row: 1,
      reason: `عناوين الأعمدة لا تطابق بنية الشيت حرفيًا (${SHEET_CSV_HEADERS.join(', ')})` }] };
  }
  const rejected = [];
  const keptRows = [rows[0]];
  const numeric = (v) => clean(v) === ''
    || Number.isFinite(Number(clean(v).replace(/[^\d.\-]/g, '')))
      && /\d/.test(clean(v));
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const reasons = [];
    if (row.length > header.length) reasons.push('أعمدة زائدة عن بنية الشيت');
    const cell = (idx) => clean(row[idx] ?? '');
    // تاريخ حقيقي لا مجرد صيغة: 99/99 أو 2026-02-31 صف فاسد يُبلَّغ
    const parsedDay = parseSheetDate(cell(0)).day;
    const dayParts = parsedDay.split('-').map(Number);
    const realDay = dayParts.length === 3
      && new Date(Date.UTC(dayParts[0], dayParts[1] - 1, dayParts[2]))
        .toISOString().slice(0, 10) === parsedDay;
    if (!cell(0) || !realDay) reasons.push('التاريخ (Date) مفقود أو غير مطابق لصيغة الشيت');
    if (!cell(1)) reasons.push('المنتج (Product) مفقود');
    // هاتف ليبي كامل بعد التطبيع (09… أو 9 أرقام أو +218… شيء واحد)
    let phoneDigits = cell(3).replace(/\.0+$/, '').replace(/[^\d]/g, '');
    if (phoneDigits.startsWith('00218')) phoneDigits = phoneDigits.slice(5);
    else if (phoneDigits.startsWith('218')) phoneDigits = phoneDigits.slice(3);
    phoneDigits = phoneDigits.replace(/^0+/, '');
    if (!cell(3) || phoneDigits.length !== 9) reasons.push('الهاتف (Phone) مفقود أو غير صالح');
    if (cell(6) && (!/\d/.test(cell(6)) || num(cell(6)) <= 0)) reasons.push('الكمية (Quantity) ليست رقمًا موجبًا');
    for (const [idx, label] of [[8, 'price'], [9, 'delevery'], [10, 'total']]) {
      if (!numeric(row[idx] ?? '') || (cell(idx) && num(cell(idx)) < 0)) reasons.push(`${label} ليست رقمًا غير سالب`);
    }
    if (reasons.length) {
      rejected.push({ row: i + 1, reason: reasons.join('؛ ') });
      keptRows.push([]); // فراغ يحفظ رقم صف الشيت لباقي الصفوف
    } else keptRows.push(row);
  }
  const orders = channelRowsToOrders(keptRows, { id: null, name: '', start_row: 2 });
  return { orders, rejected };
}

export function ordersToCsv(orders) {
  const head = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity', 'Variant', 'price', 'delevery', 'total', 'حالة الطلب', 'عدد الاتصالات', 'ملاحظات'];
  const esc = (v) => {
    let s = String(v ?? '');
    // منع Formula Injection عند فتح CSV في Excel/Sheets.
    if (/^\s*[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = orders.map((o) => [o.date_raw, o.product, o.customer_name, o.phone, o.wilaya, o.commune,
    o.quantity, o.variant || '', o.price ?? '', o.delevery ?? '', o.total, o.status || '', o.calls, o.notes || o.sheet_notes || ''].map(esc).join(','));
  return '\uFEFF' + [head.join(','), ...lines].join('\n');
}

// --- إحصائيات ---
export const DELIVERED_CODES = ['DTR'];
export const RETURNED_CODES = ['RTRN', 'RCV', 'OTR', 'RTS'];
// v438 أرقام: تصنيف الحالة (تطبيع+تعبيرات) يُخزَّن لكل نص حالة —
// الحالات المميزة قليلة والطلبيات آلاف، والحساب مرور واحد لا ستة.
const statusClassCache = new Map();
function statusClass(status) {
  const key = String(status ?? '');
  let v = statusClassCache.get(key);
  if (!v) {
    v = { canonical: canonicalStatus(status) || 'بدون حالة',
      confirmed: isConfirmedStatus(status), cancelled: isCancelledStatus(status),
      noAnswer: isNoAnswerStatus(status) };
    if (statusClassCache.size > 500) statusClassCache.clear();
    statusClassCache.set(key, v);
  }
  return v;
}
export function computeStats(orders, shipments) {
  const byStatus = {};
  // المؤكدة من أصل الواردة: من أُكّدت ثم رُفعت تبقى مؤكدة في الحساب
  let confirmed = 0, cancelled = 0, noAnswer = 0, confirmedValue = 0, totalValue = 0;
  const orderIds = new Set();
  for (const o of orders) {
    orderIds.add(o.id);
    const c = statusClass(o.status);
    byStatus[c.canonical] = (byStatus[c.canonical] || 0) + 1;
    if (c.confirmed) { confirmed++; confirmedValue += o.total; }
    if (c.cancelled) cancelled++;
    if (c.noAnswer) noAnswer++;
    totalValue += o.total;
  }
  let shipped = 0, delivered = 0, returned = 0, collected = 0, paidToCustomer = 0;
  for (const s of shipments) {
    if (!orderIds.has(s.order_id) || s.status_code === 'RJCT') continue;
    shipped++;
    if (DELIVERED_CODES.includes(s.status_code)) delivered++;
    else if (RETURNED_CODES.includes(s.status_code)) returned++;
    collected += s.collected_amount || s.delivered_amount || 0;
    if (s.paid_to_customer) paidToCustomer++;
  }
  return {
    total: orders.length,
    confirmed,
    confirmationRate: orders.length ? Math.round((confirmed / orders.length) * 1000) / 10 : null,
    cancelled,
    noAnswer,
    byStatus,
    confirmedValue,
    totalValue,
    shipped,
    delivered,
    returned,
    // نسبة التوصيل = المسلّمة ÷ المرفوعة (شاملة المرفوعة بعد تأكيدها)
    deliveryRate: shipped ? Math.round((delivered / shipped) * 1000) / 10 : null,
    collected,
    paidToCustomer,
  };
}
