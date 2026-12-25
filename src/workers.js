import { nowIso, getSetting, setSetting } from './db.js';
const isConfirmedStatus = (st) => { const x=String(st||''); return !x.includes('غير') && !x.includes('ملغ') && (x.includes('مؤكد')||x.includes('تأكيد')||x.includes('مرفوعة لشركة التوصيل')); };

export const normalizePhone = (v) => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('00218')) d = d.slice(5);
  else if (d.startsWith('218')) d = d.slice(3);
  if (d.length === 9 && d.startsWith('9')) d = '0' + d;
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
  const rows = db.prepare('SELECT id, role, worker_code, person_code FROM users ORDER BY id').all();
  for (const r of rows) {
    const code = personCodeFor(r);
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
export const activeWorkers = (db) => {
  ensureWorkerCodes(db);
  return db.prepare(`SELECT id, username, full_name, person_code, worker_code, product_assignment_enabled, assigned_product
    FROM users WHERE role='confirmation' AND active=1 ORDER BY id`).all();
};
function nextRoundRobin(db, key, workers) {
  if (!workers.length) return null;
  const cursor = Number(getSetting(db, key) || 0);
  const worker = workers[((cursor % workers.length) + workers.length) % workers.length];
  setSetting(db, key, String(cursor + 1));
  return worker;
}
export function assignOrder(db, order) {
  if (!order || order.assigned_to_id) return order?.assigned_to_id || null;
  const workers = activeWorkers(db);
  if (!workers.length) return null;
  const dedicated = workers.filter((w) => w.product_assignment_enabled && w.assigned_product
    && w.assigned_product === order.product);
  let worker = null, source = '';
  if (dedicated.length) {
    worker = nextRoundRobin(db, `assignCursorProduct:${order.product}`, dedicated);
    source = 'product';
  } else {
    const general = workers.filter((w) => !(w.product_assignment_enabled && w.assigned_product));
    worker = nextRoundRobin(db, 'assignCursorGeneral', general);
    source = 'round-robin';
  }
  if (!worker) return null;
  db.prepare('UPDATE orders SET assigned_to_id=?, assigned_at=?, assignment_source=? WHERE id=? AND assigned_to_id IS NULL')
    .run(worker.id, nowIso(), source, order.id);
  return worker.id;
}
export function assignUnassignedOrders(db) {
  const rows = db.prepare('SELECT * FROM orders WHERE assigned_to_id IS NULL ORDER BY id ASC').all();
  let n = 0;
  for (const o of rows) if (assignOrder(db, o)) n++;
  return n;
}
export const orderBelongsToWorker = (o, userId) =>
  [o.assigned_to_id, o.worked_by_id, o.confirmed_by_id].some((x) => Number(x) === Number(userId));
export function markWorked(db, orderId, user, status = '') {
  if (!user || user.role !== 'confirmation') return;
  if (isConfirmedStatus(status))
    db.prepare('UPDATE orders SET worked_by_id=?, confirmed_by_id=?, confirmed_at=COALESCE(confirmed_at,?) WHERE id=?')
      .run(user.id, user.id, nowIso(), orderId);
  else db.prepare('UPDATE orders SET worked_by_id=? WHERE id=?').run(user.id, orderId);
}
// ملف حرفي لكل هاتف: يُعاد حسابه من الطلبات والشحنات ويُحفظ، فيتحدث
// كلما ظهر الرقم نفسه أو تغيرت حالة شحنته. القاعدة المعلنة للتنبيه:
// غير موثوق إن مرتجعات>=2 ونسبة الاستلام<50% أو ملغاة>=3؛
// وفي إن مستلمة>=3 ونسبة الاستلام>=80%.
export function refreshPhoneProfiles(db) {
  const orders = db.prepare('SELECT * FROM orders ORDER BY id ASC').all();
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
    const delivered = ship?.status_code === 'DTR';
    const returned = ['RTS','OTR','RCV','RTRN','RJCT'].includes(ship?.status_code || '');
    if (delivered) c.delivered++;
    if (returned) c.returned++;
    if (String(o.status || '').includes('ملغ')) c.cancelled++;
    if (isConfirmedStatus(o.status)) c.confirmed++;
    c.products[o.product] = (c.products[o.product] || 0) + 1;
    const at = o.day || o.created_at || '';
    if (at > c.lastAt) c.lastAt = at;
    c.history.push({ id: o.id, product: o.product, status: o.status || '', day: o.day || '',
      wilaya: o.wilaya || '', commune: o.commune || '', shipStatus: ship?.status_code || '', code: ship?.code || '' });
  }
  // شحنات شركة بلا طلبية محلية مرتبطة: تُحسب لهاتفها مرة واحدة بالكود
  try {
    for (const s of db.prepare('SELECT code, status_code, recipient_mobile, recipient_name, sheet_product_name, description, company_created_at FROM company_shipments').all()) {
      if (!s.code || shipCodes.has(s.code)) continue;
      const phone = normalizePhone(s.recipient_mobile); if (!phone) continue;
      const delivered = s.status_code === 'DTR';
      const returned = ['RTS','OTR','RCV','RTRN','RJCT'].includes(s.status_code || '');
      if (!delivered && !returned) continue;
      const c = get(phone);
      if (s.recipient_name) c.names.add(s.recipient_name);
      if (delivered) c.delivered++; else c.returned++;
      c.history.push({ id: null, product: s.sheet_product_name || s.description || '', status: '',
        day: String(s.company_created_at || '').slice(0, 10), wilaya: '', commune: '',
        shipStatus: s.status_code, code: s.code });
    }
  } catch { /* جدول شركة غير موجود في قاعدة قديمة */ }
  const up = db.prepare(`INSERT INTO phone_profiles(phone,names,total_orders,delivered,returned,cancelled,confirmed,delivery_rate,flag,duplicates,history,last_order_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET names=excluded.names,total_orders=excluded.total_orders,
    delivered=excluded.delivered,returned=excluded.returned,cancelled=excluded.cancelled,confirmed=excluded.confirmed,
    delivery_rate=excluded.delivery_rate,flag=excluded.flag,duplicates=excluded.duplicates,history=excluded.history,
    last_order_at=excluded.last_order_at,updated_at=excluded.updated_at`);
  const out = new Map();
  for (const c of by.values()) {
    const decided = c.delivered + c.returned;
    const rate = decided ? Math.round((c.delivered / decided) * 100) : null;
    const duplicates = Object.entries(c.products).filter(([, n]) => n > 1).map(([product, n]) => ({ product, n }));
    const flag = (c.returned >= 2 && rate !== null && rate < 50) || c.cancelled >= 3 ? 'غير موثوق'
      : c.delivered >= 3 && rate !== null && rate >= 80 ? 'وفي' : '';
    const history = c.history.sort((a, b) => String(b.day).localeCompare(String(a.day)) || (b.id || 0) - (a.id || 0)).slice(0, 100);
    up.run(c.phone, JSON.stringify([...c.names]), c.total, c.delivered, c.returned, c.cancelled, c.confirmed,
      rate, flag, JSON.stringify(duplicates), JSON.stringify(history), c.lastAt, nowIso());
    out.set(c.phone, { phone: c.phone, name: [...c.names][0] || '', names: [...c.names], total: c.total,
      delivered: c.delivered, returned: c.returned, cancelled: c.cancelled, confirmed: c.confirmed,
      rate, flag, duplicates, lastAt: c.lastAt, orders: history });
  }
  return out;
}
export function workerStats(db, workerId, from = '', to = '') {
  const inRange = (day) => (!from || String(day || '') >= from) && (!to || String(day || '') <= to);
  const orders = db.prepare('SELECT * FROM orders WHERE assigned_to_id=? OR worked_by_id=? OR confirmed_by_id=?')
    .all(workerId, workerId, workerId).filter((o) => inRange(o.day || String(o.created_at || '').slice(0, 10)));
  const shipByOrder = new Map(db.prepare('SELECT order_id,status_code,code FROM shipments').all()
    .map((s) => [s.order_id, s]));
  const companyByRef = new Map();
  try { for (const s of db.prepare('SELECT ref_number,status_code,code FROM company_shipments').all())
    if (s.ref_number) companyByRef.set(s.ref_number, s); } catch {}
  let confirmed = 0, delivered = 0, returned = 0, uploaded = 0, cancelled = 0;
  for (const o of orders) {
    const ship = shipByOrder.get(o.id) || companyByRef.get(`ORD-${o.id}`);
    if (isConfirmedStatus(o.status) || o.confirmed_by_id === workerId) confirmed++;
    if (String(o.status || '').includes('ملغ')) cancelled++;
    if (ship) uploaded++;
    if (ship?.status_code === 'DTR') delivered++;
    if (['RTS','OTR','RCV','RTRN','RJCT'].includes(ship?.status_code || '')) returned++;
  }
  return { assigned: orders.length, confirmed, delivered, returned, uploaded, cancelled,
    confirmationRate: orders.length ? Math.round((confirmed / orders.length) * 100) : null,
    deliveryRate: uploaded ? Math.round((delivered / uploaded) * 100) : null };
}
export function workerEarnings(db, workerId, from = '', to = '') {
  ensureWorkerCodes(db);
  const user = publicPerson(db.prepare('SELECT id,username,full_name,person_code,role,active,worker_code,product_assignment_enabled,assigned_product,last_seen_at,created_at FROM users WHERE id=?').get(workerId));
  if (!user) return null;
  const comp = db.prepare('SELECT * FROM worker_compensation WHERE user_id=?').get(workerId)
    || { type: 'commission', basis: 'delivered', amount: 0, currency: 'LYD' };
  const stats = workerStats(db, workerId, from, to);
  const basisCount = comp.basis === 'confirmed' ? stats.confirmed : stats.delivered;
  const due = comp.type === 'salary' ? Number(comp.amount) || 0 : basisCount * (Number(comp.amount) || 0);
  return { user, compensation: { type: comp.type, basis: comp.basis, amount: Number(comp.amount) || 0,
      currency: comp.currency || 'LYD' },
    stats, basisCount, due,
    deliveredEarnings: stats.delivered * (comp.type === 'commission' ? Number(comp.amount) || 0 : 0),
    confirmedEarnings: stats.confirmed * (comp.type === 'commission' ? Number(comp.amount) || 0 : 0),
    from, to };
}
