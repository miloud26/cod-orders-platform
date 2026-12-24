import { createHash } from 'node:crypto';
import { nowIso, addEvent } from './db.js';

export const PRE_SHIPMENT_STATUSES = ['مؤكدة', 'ملغاة', 'مغلق', 'لم يتم الرد', 'خارج التغطية', 'مؤجلة', 'مكرر', 'مرفوعة لشركة التوصيل'];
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
  if (st === 'مرفوعه لشركه التوصيل') return true;
  if (/(^| )(غير|ليس|ليست|لم|لن|لا|بدون|بانتظار|في انتظار|قيد|يحتاج|اعاده)( |$)/.test(st)) return false;
  if (st.includes('ملغ') || st.includes('الغاء')) return false;
  return st.includes('موكد') || st.includes('تاكيد') || st.includes('اكد') || st.includes('اكيد')
    || /(^| )confirm/.test(st);
}
export function canonicalStatus(status) {
  const raw = String(status ?? '').trim();
  if (!raw) return raw;
  if (normStatus(raw) === 'مرفوعه لشركه التوصيل') return 'مرفوعة لشركة التوصيل';
  return isConfirmedStatus(raw) ? 'مؤكدة' : raw;
}
export function isNoAnswerStatus(status) {
  const st = normStatus(status);
  return ['لم يتم الرد', 'لا يرد', 'لا يجيب', 'مغلق', 'خارج التغطية', 'لا رد', 'no answer'].some((k) => st.includes(k));
}
export function isCancelledStatus(status) {
  const st = normStatus(status);
  return st.includes('ملغ') || st.includes('إلغاء') || st.includes('الغاء') || st === 'cancelled' || st === 'canceled';
}

// صيغة تاريخ الشيت: 15/12 - 14H : 11M (يوم/شهر - ساعة:دقيقة، بلا سنة)
// وقد يصل ISO (خلية تاريخ في الشيت تُسلسل من Apps Script getValues)
// مثل 2026-12-20T09:11:00.000Z أو 20/12/2026 — بدون دعمهما يضيع
// اليوم فتخرج الطلبية من كل فلتر زمني رغم وصولها.
export function parseSheetDate(raw, ref = new Date()) {
  const s = String(raw ?? '').trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):\d{2})?/);
  if (iso) return { day: `${iso[1]}-${iso[2]}-${iso[3]}`, hour: iso[4] === undefined ? null : Number(iso[4]) };
  const m = s.match(/(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?(?:\s*-\s*(\d{1,2})H\s*:\s*(\d{1,2})M)?/);
  if (!m) return { day: '', hour: null };
  const [, d, mo, y, h] = m;
  let year = y ? Number(y) : ref.getFullYear();
  if (!y) {
    const candidate = new Date(year, Number(mo) - 1, Number(d));
    // تاريخ في المستقبل بأكثر من شهر يعني غالبًا من السنة الماضية
    if (candidate.getTime() - ref.getTime() > 31 * 864e5) year -= 1;
  }
  const day = `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { day, hour: h === undefined ? null : Number(h) };
}

// الأرقام العربية (٠١٢٣) تُحوَّل لغربية حتى لا تصفّر الأسعار/الكمية
// ولا يضيع الهاتف من بصمة الحذف والتكرار.
const clean = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .trim();
const num = (v) => { const n = parseFloat(clean(v).replace(/[^\d.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
// الكمية أول رقم في الخلية فقط: «1+1» أو «2 قطعة» لا تلتصق أرقامها
// فتصير 11 قطعة وهمية تضخّم سعر الشراء في الفايدة.
const qtyNum = (v) => { const m = clean(v).match(/\d+(?:\.\d+)?/);
  return m ? Math.max(1, Math.round(parseFloat(m[0])) || 1) : 1; };

// صف الشيت بالترتيب الحالي: A Date, B Product, C full name, D Phone, E Wilaya,
// F Commune, G Quantity, H Variant, I price, J delevery, K total
// (L حالة الطلب، M عدد الاتصالات، N ملاحظات إن وُجدت بعدها)
export function rowToOrder(row, sheetRow) {
  const { day, hour } = parseSheetDate(row[0]);
  const price = clean(row[8]) === '' ? null : num(row[8]);
  const delevery = clean(row[9]) === '' ? null : num(row[9]);
  const total = clean(row[10]) === '' && price !== null
    ? price + (delevery || 0) : num(row[10]);
  return {
    sheet_row: sheetRow,
    date_raw: clean(row[0]), day, hour,
    product: clean(row[1]), customer_name: clean(row[2]), phone: clean(row[3]),
    wilaya: clean(row[4]), commune: clean(row[5]),
    quantity: qtyNum(row[6]),
    variant: clean(row[7]), offer: '',
    price, delevery, total,
    // عمود L «حالة الطلب» حرفيًا: هي حالة الطلب قبل الشحن وتُعرض كما هي
    status: clean(row[11]), sheet_status: clean(row[11]), sheet_status_present: row.length > 11,
    calls: clean(row[12]), sheet_calls_present: row.length > 12,
    sheet_notes: clean(row[13]),
    // كل خلايا الصف كما هي في الشيت، بلا إسقاط أي عمود
    sheet_data: JSON.stringify((row || []).map((c) => String(c ?? ''))),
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
    const row = rows[r] || [];
    let o;
    if (hasHeader) {
      const get = (f, fb) => (map[f] !== undefined ? row[map[f]] : fb);
      const { day, hour } = parseSheetDate(get('date_raw',''));
      // أعمدة الشيت: … Quantity, Variant, price, delevery, total
      const priceRaw = clean(get('price',''));
      const deleveryRaw = clean(get('delevery',''));
      const totalRaw = clean(get('total',''));
      const price = priceRaw === '' ? null : num(priceRaw);
      const delevery = deleveryRaw === '' ? null : num(deleveryRaw);
      const total = totalRaw === '' && price !== null ? price + (delevery || 0) : num(totalRaw);
      // variant من عموده، أو من اللون/المقاس إن جاءا منفصلين من المتجر
      const variant = clean(get('variant',''))
        || [clean(get('color','')), clean(get('size',''))].filter(Boolean).join('/');
      // عمود L «حالة الطلب» بعنوانه أينما كان، وإن غاب العنوان فالعمود L نفسه
      const statusRaw = map.status !== undefined ? row[map.status] : row[11];
      const callsRaw = map.calls !== undefined ? row[map.calls] : row[12];
      o = { sheet_row: r + 1, date_raw: clean(get('date_raw','')), day, hour,
        product: clean(get('product','')), customer_name: clean(get('customer_name','')),
        phone: clean(get('phone','')), wilaya: clean(get('wilaya','')), commune: clean(get('commune','')),
        quantity: qtyNum(get('quantity',1)),
        variant, offer: clean(get('offer','')), price, delevery, total,
        status: clean(statusRaw), sheet_status: clean(statusRaw),
        sheet_status_present: map.status !== undefined || row.length > 11,
        calls: clean(callsRaw), sheet_calls_present: map.calls !== undefined || row.length > 12,
        // ملاحظات الشيت تُحفظ وحدها؛ خانة «المنتج» فارغة حتى يملأها شخص ما
        sheet_notes: clean(map.notes !== undefined ? row[map.notes] : row[13]),
        sheet_data: JSON.stringify((row || []).map((c) => String(c ?? ''))),
        notes: '',
        signals: '' };
    } else o = rowToOrder(row, r + 1);
    if (!o.date_raw && !o.phone && !o.product) continue;
    o.channel_id = channel.id; o.channel_name = channel.name;
    o.dedupe_key = createHash('sha256')
      .update(`channel:${channel.id}|row:${o.sheet_row}|${o.phone}|${o.product}|${o.date_raw}`).digest('hex');
    out.push(o);
  }
  return out;
}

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
    deleted_at TEXT NOT NULL
  )`);
}

// بصمة ثانوية بلا قناة ولا رقم صف: تمنع عودة المحذوفة حتى لو تغيّر موضع صفها
// في الشيت أو حُذفت القناة وأُعيد ربطها بمعرّف جديد (حينها يتغيّر مفتاح dedupe).
export function orderFingerprint(o) {
  let phone = String(o.phone || '').replace(/[^\d]/g, '');
  if (phone.startsWith('00218')) phone = phone.slice(5);
  else if (phone.startsWith('218')) phone = phone.slice(3);
  phone = phone.replace(/^0+/, '').slice(-9);
  if (!phone || !o.product || !o.date_raw) return '';
  return 'fp:' + createHash('sha256')
    .update(`${phone}|${String(o.product).trim()}|${String(o.date_raw).trim()}`).digest('hex');
}

// حذف فعلي نهائي: شاهد بمفتاح dedupe + مسح الطلبية وأحداثها وشحنتها في transaction واحدة.
// يرجع عدد ما حُذف فعلًا (المعرّفات غير الموجودة أو المكررة لا تُحتسب).
export function deleteOrders(db, ids, actor = '') {
  ensureDeletedOrdersTable(db);
  const unique = [...new Set((ids || []).map(Number).filter(Boolean))];
  if (!unique.length) return 0;
  const find = db.prepare('SELECT id, dedupe_key, channel_id, sheet_row, phone, product, date_raw FROM orders WHERE id = ?');
  const tombstone = db.prepare(`INSERT INTO deleted_orders(dedupe_key, channel_id, sheet_row, deleted_by, deleted_at)
    VALUES(?,?,?,?,?) ON CONFLICT(dedupe_key) DO UPDATE SET deleted_by=excluded.deleted_by, deleted_at=excluded.deleted_at`);
  const delEvents = db.prepare('DELETE FROM order_events WHERE order_id = ?');
  const delShipments = db.prepare('DELETE FROM shipments WHERE order_id = ?');
  const delOrder = db.prepare('DELETE FROM orders WHERE id = ?');
  let deleted = 0;
  db.exec('BEGIN');
  try {
    for (const id of unique) {
      const order = find.get(id);
      if (!order) continue;
      if (order.dedupe_key) tombstone.run(order.dedupe_key, order.channel_id ?? null, order.sheet_row ?? null, actor, nowIso());
      const fp = orderFingerprint(order);
      if (fp) tombstone.run(fp, order.channel_id ?? null, order.sheet_row ?? null, actor, nowIso());
      delEvents.run(id);
      delShipments.run(id);
      deleted += Number(delOrder.run(id).changes || 0);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return deleted;
}

// إدخال/تحديث طلبات من الشيت أو CSV دون تكرار، مع أحداث دورة حياة
export function upsertOrders(db, orders, { source = 'sheet', actor = '', insertOnly = false } = {}) {
  ensureDeletedOrdersTable(db);
  let inserted = 0, updated = 0, statusChanged = 0, skipped = 0, deletedSkipped = 0;
  const find = db.prepare('SELECT * FROM orders WHERE dedupe_key = ?');
  const findDeleted = db.prepare('SELECT dedupe_key FROM deleted_orders WHERE dedupe_key = ?');
  const insert = db.prepare(`INSERT INTO orders
    (dedupe_key, sheet_row, date_raw, day, hour, product, customer_name, phone, wilaya, commune,
     quantity, variant, offer, price, delevery, total, status, calls, notes, signals, source, channel_id, channel_name, created_at, updated_at,
     sheet_status, sheet_notes, sheet_data)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const update = db.prepare(`UPDATE orders SET sheet_row=?, date_raw=?, day=?, hour=?, product=?,
    customer_name=?, phone=?, wilaya=?, commune=?, quantity=?, variant=?, offer=?, price=?, delevery=?, total=?, status=?,
    calls=?, signals=?, sheet_status=?, sheet_notes=?, sheet_data=?, updated_at=? WHERE id=?`);
  const hasShipment = db.prepare('SELECT id FROM shipments WHERE order_id = ?');
  // سحب القنوات insert-only: لا نكتب فوق تعديلات المنصة أبدًا، لكن صفًا
  // وصل ناقصًا من الشيت (بلا منطقة/سعر/مقاس) ثم اكتمل فيه يجب أن
  // يكتمل هنا — نملأ الحقول الفارغة فقط، ولا نمسّ حالة/ملاحظات ممتلئة.
  const fillEmpty = (existing, o, { sheetRow = false } = {}) => {
    const sets = [], vals = [];
    for (const f of ['date_raw', 'product', 'customer_name', 'phone', 'wilaya', 'commune', 'variant', 'offer']) {
      if (!existing[f] && o[f]) { sets.push(`${f}=?`); vals.push(o[f]); existing[f] = o[f]; }
    }
    if (!existing.day && o.day) { sets.push('day=?', 'hour=?'); vals.push(o.day, o.hour); existing.day = o.day; }
    if ((existing.price === null || existing.price === undefined) && o.price !== null && o.price !== undefined) {
      sets.push('price=?'); vals.push(o.price); existing.price = o.price;
    }
    if ((existing.delevery === null || existing.delevery === undefined) && o.delevery !== null && o.delevery !== undefined) {
      sets.push('delevery=?'); vals.push(o.delevery); existing.delevery = o.delevery;
    }
    if (!existing.total && o.total) { sets.push('total=?'); vals.push(o.total); existing.total = o.total; }
    if (sheetRow && o.sheet_row && existing.sheet_row !== o.sheet_row) {
      sets.push('sheet_row=?'); vals.push(o.sheet_row); existing.sheet_row = o.sheet_row;
    }
    if (!sets.length) return false;
    db.prepare(`UPDATE orders SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...vals, nowIso(), existing.id);
    return true;
  };
  // حالة الشيت (عمود L) هي حالة الطلب قبل الشحن حرفيًا: عند تغيّرها في
  // الشيت تنعكس هنا مع حدث دورة حياة، وعدد الاتصالات (M) وملاحظات الشيت
  // وكل خلايا الصف تُحدَّث معها. المرفوعة لشركة التوصيل لا تُمسّ: حالتها
  // بعد الشحن من الشركة، ولا تعود «مؤكدة» في الجدول ولا تُرفع مرتين.
  const syncSheetStatus = (existing, o) => {
    const sets = [], vals = [];
    let changed = false;
    const uploaded = existing.status === 'مرفوعة لشركة التوصيل' || !!hasShipment.get(existing.id);
    if (o.sheet_status_present && !uploaded && (existing.status || '') !== (o.status || '')) {
      sets.push('status=?'); vals.push(o.status || '');
      addEvent(db, existing.id, { type: 'status', from: existing.status || '', to: o.status || '', source, actor, note: 'حالة الطلب من عمود L في الشيت' });
      existing.status = o.status || '';
      changed = true; statusChanged++;
    }
    if (o.sheet_status_present && (existing.sheet_status || '') !== (o.sheet_status || '')) {
      sets.push('sheet_status=?'); vals.push(o.sheet_status || ''); existing.sheet_status = o.sheet_status || '';
    }
    if (o.sheet_calls_present && !uploaded && (existing.calls || '') !== (o.calls || '')) {
      sets.push('calls=?'); vals.push(o.calls || ''); existing.calls = o.calls || ''; changed = true;
    }
    if ((existing.sheet_notes || '') !== (o.sheet_notes || '')) {
      sets.push('sheet_notes=?'); vals.push(o.sheet_notes || ''); existing.sheet_notes = o.sheet_notes || '';
    }
    if ((existing.sheet_data || '') !== (o.sheet_data || '')) {
      sets.push('sheet_data=?'); vals.push(o.sheet_data || ''); existing.sheet_data = o.sheet_data || '';
    }
    if (!sets.length) return false;
    db.prepare(`UPDATE orders SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...vals, nowIso(), existing.id);
    return changed;
  };
  // مفتاح dedupe فيه رقم الصف: حذف/إدراج صف في الشيت يزيح كل الصفوف
  // فتتكرر كل الطلبيات. بصمة (هاتف+منتج+تاريخ) بعدّاد: كل نسخة موجودة
  // أصلًا تستهلك ظهورًا واحدًا في الشيت، فلا تتكرر المنزاحة، وتبقى
  // طلبية جديدة متماثلة تمامًا تُدخل عاديًا لأن ظهورها زائد عن الموجود.
  const fpPool = new Map();
  const fpAllowance = new Map();
  if (insertOnly) {
    for (const e of db.prepare('SELECT * FROM orders').all()) {
      const fp = orderFingerprint(e);
      if (!fp) continue;
      const k = `${e.channel_id ?? ''}|${fp}`;
      if (!fpPool.has(k)) fpPool.set(k, []);
      fpPool.get(k).push(e);
    }
    // المسموح إدخاله من كل بصمة = ظهورها في الشيت ناقص الموجود أصلًا
    const sheetCounts = new Map();
    for (const o of orders) {
      const fp = orderFingerprint(o);
      if (!fp) continue;
      const k = `${o.channel_id ?? ''}|${fp}`;
      sheetCounts.set(k, (sheetCounts.get(k) || 0) + 1);
    }
    for (const [k, n] of sheetCounts) {
      fpAllowance.set(k, Math.max(0, n - (fpPool.get(k)?.length || 0)));
    }
  }
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      if (!o.date_raw && !o.phone && !o.product) continue;
      const key = o.dedupe_key || dedupeKey(o);
      // محذوفة سابقًا نهائيًا: لا تعود أبدًا مع سحب القنوات أو إعادة الاستيراد،
      // وإن وُجدت نسخة منها رغم الشاهد (استعادة قديمة مثلًا) تُمسح فورًا.
      const fp = orderFingerprint(o);
      if (findDeleted.get(key) || (fp && findDeleted.get(fp))) {
        const ghost = find.get(key);
        if (ghost) {
          db.prepare('DELETE FROM order_events WHERE order_id = ?').run(ghost.id);
          db.prepare('DELETE FROM shipments WHERE order_id = ?').run(ghost.id);
          db.prepare('DELETE FROM orders WHERE id = ?').run(ghost.id);
        }
        deletedSkipped++;
        continue;
      }
      const existing = find.get(key);
      const poolKey = insertOnly && fp ? `${o.channel_id ?? ''}|${fp}` : null;
      const pool = poolKey ? fpPool.get(poolKey) : null;
      if (existing) {
        if (insertOnly) {
          const filled = fillEmpty(existing, o);
          const statusSynced = syncSheetStatus(existing, o);
          if (filled || statusSynced) updated++; else skipped++;
          continue;
        }
      } else if (pool?.length && !(fpAllowance.get(poolKey) > 0)) {
        // نفس الطلبية موجودة برقم صف آخر (انزياح صفوف الشيت): لا تكرار.
        // إن زاد ظهور البصمة في الشيت عن الموجود فهي طلبية جديدة متماثلة
        // وتُدخل عاديًا (ينقص المسموح واحدًا).
        const matched = pool.shift();
        const filledShifted = fillEmpty(matched, o, { sheetRow: true });
        const statusSyncedShifted = syncSheetStatus(matched, o);
        if (filledShifted || statusSyncedShifted) updated++; else skipped++;
        continue;
      } else if (poolKey && fpAllowance.get(poolKey) > 0) {
        fpAllowance.set(poolKey, fpAllowance.get(poolKey) - 1);
      }
      if (!existing) {
        const info = insert.run(key, o.sheet_row, o.date_raw, o.day, o.hour, o.product, o.customer_name,
          o.phone, o.wilaya, o.commune, o.quantity, o.variant || '', o.offer, o.price ?? null, o.delevery ?? null, o.total, o.status, o.calls, o.notes,
          o.signals, source, o.channel_id ?? null, o.channel_name || '', nowIso(), nowIso(),
          o.sheet_status || o.status || '', o.sheet_notes || '', o.sheet_data || '');
        addEvent(db, Number(info.lastInsertRowid), {
          type: 'created', to: o.status || 'جديد', source, actor,
          note: source === 'sheet' ? 'طلب جديد من Google Sheet' : 'طلب مستورد',
        });
        inserted++;
      } else if (insertOnly) {
        skipped++;
      } else {
        // المرفوعة لا ترجع لحالة الشيت: ما بعد الشحن حقيقته عند الشركة
        const uploadedExisting = existing.status === 'مرفوعة لشركة التوصيل' || !!hasShipment.get(existing.id);
        update.run(o.sheet_row, o.date_raw, o.day, o.hour, o.product, o.customer_name, o.phone,
          o.wilaya, o.commune, o.quantity, o.variant || '', o.offer, o.price ?? null, o.delevery ?? null, o.total,
          uploadedExisting ? existing.status : o.status, o.calls,
          o.signals, o.sheet_status || o.status || '', o.sheet_notes || '', o.sheet_data || '', nowIso(), existing.id);
        if (!uploadedExisting && existing.status !== o.status) {
          addEvent(db, existing.id, { type: 'status', from: existing.status, to: o.status, source, actor, note: 'حالة الطلب من عمود L في الشيت' });
          statusChanged++;
        }
        updated++;
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { inserted, updated, skipped, deletedSkipped, statusChanged, total: orders.length };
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

export function ordersToCsv(orders) {
  const head = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune', 'Quantity', 'Variant', 'price', 'delevery', 'total', 'حالة الطلب', 'عدد الاتصالات', 'ملاحظات'];
  const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = orders.map((o) => [o.date_raw, o.product, o.customer_name, o.phone, o.wilaya, o.commune,
    o.quantity, o.variant || '', o.price ?? '', o.delevery ?? '', o.total, o.sheet_status || o.status, o.calls, o.sheet_notes || ''].map(esc).join(','));
  return '\uFEFF' + [head.join(','), ...lines].join('\n');
}

// --- إحصائيات ---
export const DELIVERED_CODES = ['DTR'];
export const RETURNED_CODES = ['RTRN', 'RCV', 'OTR', 'RTS'];
export function computeStats(orders, shipments) {
  const byStatus = {};
  for (const o of orders) { const k = canonicalStatus(o.status) || 'بدون حالة'; byStatus[k] = (byStatus[k] || 0) + 1; }
  // المؤكدة من أصل الواردة: من أُكّدت ثم رُفعت تبقى مؤكدة في الحساب
  const confirmed = orders.filter((o) => isConfirmedStatus(o.status));
  const noAnswer = orders.filter((o) => isNoAnswerStatus(o.status)).length;
  const orderIds = new Set(orders.map((o) => o.id));
  const rel = shipments.filter((s) => orderIds.has(s.order_id));
  const delivered = rel.filter((s) => DELIVERED_CODES.includes(s.status_code));
  const returned = rel.filter((s) => RETURNED_CODES.includes(s.status_code));
  return {
    total: orders.length,
    confirmed: confirmed.length,
    confirmationRate: orders.length ? Math.round((confirmed.length / orders.length) * 1000) / 10 : 0,
    cancelled: orders.filter((o) => isCancelledStatus(o.status)).length,
    noAnswer,
    byStatus,
    confirmedValue: confirmed.reduce((a, o) => a + o.total, 0),
    totalValue: orders.reduce((a, o) => a + o.total, 0),
    shipped: rel.length,
    delivered: delivered.length,
    returned: returned.length,
    // نسبة التوصيل = المسلّمة ÷ المرفوعة (شاملة المرفوعة بعد تأكيدها)
    deliveryRate: rel.length ? Math.round((delivered.length / rel.length) * 1000) / 10 : 0,
    collected: rel.reduce((a, s) => a + (s.collected_amount || s.delivered_amount || 0), 0),
    paidToCustomer: rel.filter((s) => s.paid_to_customer).length,
  };
}
