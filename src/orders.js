import { createHash } from 'node:crypto';
import { nowIso, addEvent } from './db.js';

export const PRE_SHIPMENT_STATUSES = ['مؤكدة', 'ملغاة', 'مغلق', 'لم يتم الرد', 'خارج التغطية', 'مؤجلة', 'مكرر', 'مرفوعة لشركة التوصيل'];
export const CALL_OPTIONS = ['', '1 لا يرد', '2 لا يرد', '3 لا يرد', '4 لا يرد', '5 لا يرد'];

// صيغة تاريخ الشيت: 15/12 - 14H : 11M (يوم/شهر - ساعة:دقيقة، بلا سنة)
export function parseSheetDate(raw, ref = new Date()) {
  const m = String(raw || '').match(/(\d{1,2})\/(\d{1,2})(?:\s*-\s*(\d{1,2})H\s*:\s*(\d{1,2})M)?/);
  if (!m) return { day: '', hour: null };
  const [, d, mo, h] = m;
  let year = ref.getFullYear();
  const candidate = new Date(year, Number(mo) - 1, Number(d));
  // تاريخ في المستقبل بأكثر من شهر يعني غالبًا من السنة الماضية
  if (candidate.getTime() - ref.getTime() > 31 * 864e5) year -= 1;
  const day = `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { day, hour: h === undefined ? null : Number(h) };
}

const clean = (v) => String(v ?? '').trim();
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.\-]/g, '')); return Number.isFinite(n) ? n : 0; };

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
    quantity: Math.max(1, Math.round(num(row[6])) || 1),
    variant: clean(row[7]), offer: '',
    price, delevery, total,
    status: clean(row[11]), calls: clean(row[12]),
    notes: clean(row[13]), signals: '',
  };
}

// ربط أسماء أعمدة السطر الأول بالحقول (السطر الأول دائمًا أسماء الأعمدة)
const HEADER_FIELDS = [
  ['date_raw', ['date','التاريخ','تاريخ']],
  ['product', ['product','المنتج','منتج']],
  ['customer_name', ['full name','name','الاسم','اسم الزبون','الزبون']],
  ['phone', ['phone','الهاتف','رقم الهاتف','الجوال']],
  ['wilaya', ['wilaya','الولاية','المحافظة']],
  ['commune', ['commune','المدينة','البلدية','العنوان','city','address']],
  ['quantity', ['quantity','الكمية','كمية']],
  ['variant', ['variant','المتغير','النوع']],
  ['offer', ['offre','offer','العرض']],
  ['price', ['price','سعر المنتج']],
  ['delevery', ['deleveryprice','delevery','deliveryprice','delivery','سعر التوصيل','سعر الشحن','التوصيل','الشحن']],
  ['total', ['total','prix','الإجمالي','الاجمالي','المجموع','السعر الإجمالي']],
  ['status', ['حالة الطلب','الحالة','status']],
  ['calls', ['عدد الاتصالات','الاتصالات','calls']],
  ['notes', ['ملاحظات','notes','الملاحظات']],
  ['color', ['color','couleur','اللون','لون']],
  ['size', ['size','taille','المقاس','مقاس']],
];
export function headerIndexMap(headerRow) {
  const norm = (v) => clean(v).toLowerCase();
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const hn = norm(h); if (!hn) return;
    for (const [field, names] of HEADER_FIELDS) {
      if (map[field] === undefined && names.some((n) => hn === n || hn.includes(n))) map[field] = i;
    }
  });
  return map;
}
// طلبات قناة بيع: السطر الأول أسماء الأعمدة، والسحب يبدأ من startRow
export function channelRowsToOrders(rows, channel) {
  if (!rows?.length) return [];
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
      const [vColor, vSize] = variant.split('/').map((x) => (x || '').trim());
      o = { sheet_row: r + 1, date_raw: clean(get('date_raw','')), day, hour,
        product: clean(get('product','')), customer_name: clean(get('customer_name','')),
        phone: clean(get('phone','')), wilaya: clean(get('wilaya','')), commune: clean(get('commune','')),
        quantity: Math.max(1, Math.round(num(get('quantity',1))) || 1),
        variant, offer: clean(get('offer','')), price, delevery, total,
        status: clean(get('status','')), calls: clean(get('calls','')),
        // اللون والمقاس يُحفظان في الملاحظات حتى لا يضيعا عند التأكيد والرفع وإعادة الإرسال للشيت
        notes: [clean(get('notes','')),
          (clean(get('color','')) || vColor) ? `اللون: ${clean(get('color','')) || vColor}` : '',
          (clean(get('size','')) || vSize) ? `المقاس: ${clean(get('size','')) || vSize}` : ''].filter(Boolean).join(' | '),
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
     quantity, variant, offer, price, delevery, total, status, calls, notes, signals, source, channel_id, channel_name, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const update = db.prepare(`UPDATE orders SET sheet_row=?, date_raw=?, day=?, hour=?, product=?,
    customer_name=?, phone=?, wilaya=?, commune=?, quantity=?, variant=?, offer=?, price=?, delevery=?, total=?, status=?,
    calls=?, notes=?, signals=?, updated_at=? WHERE id=?`);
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
      if (!existing) {
        const info = insert.run(key, o.sheet_row, o.date_raw, o.day, o.hour, o.product, o.customer_name,
          o.phone, o.wilaya, o.commune, o.quantity, o.variant || '', o.offer, o.price ?? null, o.delevery ?? null, o.total, o.status, o.calls, o.notes,
          o.signals, source, o.channel_id ?? null, o.channel_name || '', nowIso(), nowIso());
        addEvent(db, Number(info.lastInsertRowid), {
          type: 'created', to: o.status || 'جديد', source, actor,
          note: source === 'sheet' ? 'طلب جديد من Google Sheet' : 'طلب مستورد',
        });
        inserted++;
      } else if (insertOnly) {
        skipped++;
      } else {
        update.run(o.sheet_row, o.date_raw, o.day, o.hour, o.product, o.customer_name, o.phone,
          o.wilaya, o.commune, o.quantity, o.variant || '', o.offer, o.price ?? null, o.delevery ?? null, o.total, o.status, o.calls, o.notes,
          o.signals, nowIso(), existing.id);
        if (existing.status !== o.status) {
          addEvent(db, existing.id, { type: 'status', from: existing.status, to: o.status, source, actor });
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
    o.quantity, o.variant || '', o.price ?? '', o.delevery ?? '', o.total, o.status, o.calls, o.notes].map(esc).join(','));
  return '\uFEFF' + [head.join(','), ...lines].join('\n');
}

// --- إحصائيات ---
export const DELIVERED_CODES = ['DTR'];
export const RETURNED_CODES = ['RTRN', 'RCV', 'OTR', 'RTS'];
export function computeStats(orders, shipments) {
  const byStatus = {};
  for (const o of orders) byStatus[o.status || 'بدون حالة'] = (byStatus[o.status || 'بدون حالة'] || 0) + 1;
  // المؤكدة من أصل الواردة: من أُكّدت ثم رُفعت تبقى مؤكدة في الحساب
  const confirmed = orders.filter((o) => ['مؤكدة', 'مرفوعة لشركة التوصيل'].includes(o.status));
  const noAnswer = orders.filter((o) => ['لم يتم الرد', 'مغلق', 'خارج التغطية'].includes(o.status)).length;
  const orderIds = new Set(orders.map((o) => o.id));
  const rel = shipments.filter((s) => orderIds.has(s.order_id));
  const delivered = rel.filter((s) => DELIVERED_CODES.includes(s.status_code));
  const returned = rel.filter((s) => RETURNED_CODES.includes(s.status_code));
  return {
    total: orders.length,
    confirmed: confirmed.length,
    confirmationRate: orders.length ? Math.round((confirmed.length / orders.length) * 1000) / 10 : 0,
    cancelled: byStatus['ملغاة'] || 0,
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
