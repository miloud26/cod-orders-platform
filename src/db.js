import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// v467 ميلود (2026-12-30): تصفير قاعدة KORVEX كلها حرفيًا بأمر صريح
// جديد يلغي منع التصفير السابق. العلامة وحدها تمنع إعادة التصفير بعد
// دخول بيانات جديدة، وتمنع بذورًا قديمة (متجر/تجربة هاتف/بيئة) من
// إعادة تعبئة القاعدة الفارغة. البنية والجداول والفهارس والمحفزات
// تبقى كما هي؛ الصفوف وحدها تُحذف.
export const FULL_WIPE_20261230_KEY = 'fullWipe20261230v467';
export const FULL_WIPE_20261230_PURGE_KEY = 'fullWipePurge20261230v467';
// v468 تعديل ميلود: البيانات صفر عدا نسب التوصيل/الإرجاع لكل رقم.
// تُحفظ مجاميع مسلمة/مرتجعة لكل هاتف فقط، بلا طلبية أو مستخدم أو
// اسم أو كود شحنة، فتبقى النسبة وتختفي بقية البيانات حرفيًا.
export const PHONE_RATIOS_PRESERVED_20261230_KEY =
  'phoneRatiosPreserved20261230v468';
export function hasFullWipeMarker(db) {
  try {
    return !!db.prepare('SELECT value FROM settings WHERE key = ?')
      .get(FULL_WIPE_20261230_KEY)?.value;
  } catch { return false; }
}

// v448 ميلود: واردة/مؤكدة اليوم صفر — day مخزن بصيغة شهر/يوم
// («2026-29-12») يطابق شكل التاريخ لكنه فاسد تقويميًا فيخرج من
// كل فترة. التطبيع الواحد لكل الحسابات: تبديل عند استحالة الشهر،
// والفاسد بلا يوم فيسقط الحساب لتاريخ الدخول/التأكيد الحقيقي.
export const validCalendarDay = (y, mo, d) => {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return false;
  const c = new Date(Date.UTC(y, mo - 1, d));
  return c.getUTCFullYear() === y && c.getUTCMonth() === mo - 1 && c.getUTCDate() === d;
};
export const normalizeStoredDay = (value) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!m) return '';
  let [, y, mo, d] = m.map(Number);
  if (mo > 12 && d <= 12) [mo, d] = [d, mo];
  return validCalendarDay(y, mo, d)
    ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
};
// ترميم الأيام الفاسدة المخزنة عند كل إقلاع: تبديل شهر/يوم فقط
// حيث النتيجة تاريخ حقيقي، بلا حذف ولا تغيير حالة أو مال،
// وبلا كتابة إن كانت كل الأيام سليمة أصلًا.
export function repairInvalidOrderDays(db) {
  let changed = 0;
  const upd = db.prepare('UPDATE orders SET day=? WHERE id=?');
  for (const o of db.prepare(
    "SELECT id, day FROM orders WHERE day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'").all()) {
    const fixed = normalizeStoredDay(o.day);
    if (fixed && fixed !== o.day) { upd.run(fixed, o.id); changed++; }
  }
  return { changed };
}

export function openDb(dbPath) {
  const path = resolve(dbPath);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_seen_at TEXT,
      session_epoch INTEGER NOT NULL DEFAULT 0,
      email TEXT NOT NULL DEFAULT '',
      full_name TEXT NOT NULL DEFAULT '',
      person_code TEXT NOT NULL DEFAULT '',
      avatar_data TEXT NOT NULL DEFAULT '',
      workspace_id INTEGER NOT NULL DEFAULT 1,
      daily_cap INTEGER,
      assigned_products TEXT NOT NULL DEFAULT '[]',
      password_must_change INTEGER NOT NULL DEFAULT 0,
      password_prompt_seen_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      user_identity TEXT,
      session_epoch INTEGER
    );
    CREATE TABLE IF NOT EXISTS revoked_sessions (
      token_hash TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dedupe_key TEXT NOT NULL UNIQUE,
      sheet_row INTEGER,
      date_raw TEXT NOT NULL DEFAULT '',
      day TEXT NOT NULL DEFAULT '',
      hour INTEGER,
      product TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      wilaya TEXT NOT NULL DEFAULT '',
      commune TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      variant TEXT NOT NULL DEFAULT '',
      offer TEXT NOT NULL DEFAULT '',
      price REAL,
      delevery REAL,
      total REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '',
      calls TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      signals TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'sheet',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_product ON orders(product);
    CREATE INDEX IF NOT EXISTS idx_orders_day ON orders(day);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      from_value TEXT NOT NULL DEFAULT '',
      to_value TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      actor_id INTEGER,
      actor_code TEXT NOT NULL DEFAULT '',
      actor_name TEXT NOT NULL DEFAULT '',
      actor_username TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_events_order ON order_events(order_id);
    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      code TEXT NOT NULL DEFAULT '',
      ref_number TEXT NOT NULL DEFAULT '',
      service_id INTEGER,
      zone_id INTEGER,
      subzone_id INTEGER,
      zone_name TEXT NOT NULL DEFAULT '',
      subzone_name TEXT NOT NULL DEFAULT '',
      status_code TEXT NOT NULL DEFAULT '',
      status_name TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      shipping_fee REAL,
      delivered_amount REAL,
      collected_amount REAL,
      paid_to_customer INTEGER NOT NULL DEFAULT 0,
      tracking_url TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '', sheet_product_name TEXT NOT NULL DEFAULT '',
      raw_json TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS company_shipments (
      code TEXT PRIMARY KEY,
      ref_number TEXT NOT NULL DEFAULT '',
      status_code TEXT NOT NULL DEFAULT '',
      status_name TEXT NOT NULL DEFAULT '',
      price REAL, total_amount REAL, delivery_fees REAL,
      delivered_amount REAL, collected_amount REAL,
      collected INTEGER NOT NULL DEFAULT 0,
      paid_to_customer INTEGER NOT NULL DEFAULT 0,
      delivered_or_returned_date TEXT,
      tracking_url TEXT NOT NULL DEFAULT '',
      company_created_at TEXT,
      recipient_name TEXT NOT NULL DEFAULT '', recipient_mobile TEXT NOT NULL DEFAULT '',
      recipient_address TEXT NOT NULL DEFAULT '', recipient_zone TEXT NOT NULL DEFAULT '',
      recipient_subzone TEXT NOT NULL DEFAULT '', service_name TEXT NOT NULL DEFAULT '',
      customer_due REAL, pending_collection_amount REAL, return_fees REAL, all_due_fees REAL,
      collected_fees REAL, attempts INTEGER, description TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '', sheet_product_name TEXT NOT NULL DEFAULT '',
      raw_json TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    -- شاهد شحنة حُذفت من شركة التوصيل بزر الحذف (v364): لا تعود
    -- بالمزامنة ولا بتفاصيلها إلى اللوحات مجددًا أبدًا.
    CREATE TABLE IF NOT EXISTS deleted_company_shipments (
      code TEXT PRIMARY KEY,
      deleted_by TEXT NOT NULL DEFAULT '',
      deleted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      fetch_url TEXT NOT NULL,
      start_row INTEGER NOT NULL DEFAULT 2,
      active INTEGER NOT NULL DEFAULT 1,
      last_sync_at TEXT,
      last_result TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deleted_orders (
      dedupe_key TEXT PRIMARY KEY,
      channel_id INTEGER,
      sheet_row INTEGER,
      deleted_by TEXT NOT NULL DEFAULT '',
      deleted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
    -- قسم «المنتجات»: كل منتج مرتبط باسمه في الشيت (هو الاسم الظاهر في
    -- الإحصائيات)، ومتغيراته عند شركة التوصيل كلٌّ بمعرفه SKU/productId وحده.
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sheet_name TEXT NOT NULL UNIQUE,
      purchase_price REAL,
      stock_initial INTEGER,
      stock_baseline_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS product_variants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      variant_name TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '',
      purchase_price REAL,
      stock_initial INTEGER,
      stock_baseline_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_variants_product ON product_variants(product_id);
    -- أسماء حملات المنتج في Ads Manager: يعرف النظام كل حملة مسحوبة لأي
    -- منتج فيحسب فقط بياناته، وإن كانت أكثر من حملة جمعها كلها له.
    CREATE TABLE IF NOT EXISTS product_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      campaign_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_campaigns_product ON product_campaigns(product_id);
    -- قسم «التطبيقات»: أول تطبيق Meta Ads — توكن واحد وحسابات إعلانية
    -- متعددة لنفس التوكن، واتصالات متعددة. التوكن مشفر بمفتاح الخادم
    -- ولا يرجع للواجهة أبدًا.
    CREATE TABLE IF NOT EXISTS meta_ads_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL DEFAULT 'Meta Ads',
      token_enc TEXT NOT NULL DEFAULT '',
      ad_account_ids TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    -- لقطات إنفاق Ads Manager المسحوبة أوتوماتيكيًا كل 15 دقيقة (وزر
    -- السحب اليدوي): لقطة لكل فترة عرض، تُحفظ في قاعدة البيانات فتقرأها
    -- الواجهة صامتًا دون ضرب Meta عند كل فتح/تحديث. fetched_at لآخر سحب
    -- ناجح/جزئي، وlast_attempt_at لآخر محاولة حتى لا يتكرر خطأ التوكن بعنف.
    CREATE TABLE IF NOT EXISTS meta_spend_snapshots (
      preset TEXT PRIMARY KEY,
      fetched_at TEXT,
      last_attempt_at TEXT,
      campaigns_json TEXT NOT NULL DEFAULT '[]',
      errors_json TEXT NOT NULL DEFAULT '[]',
      accounts_json TEXT NOT NULL DEFAULT '[]',
      gross_spend REAL NOT NULL DEFAULT 0,
      account_totals_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
    -- لقطات الإحصائيات المجمّعة على مستوى المنتج وكل متغير: تُحفظ في قاعدة
    -- البيانات فتبقى بعد التحديثات وإعادة النشر، إضافة/تحديث فقط بلا تصفير.
    CREATE TABLE IF NOT EXISTS catalog_stats_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER,
      variant_id INTEGER,
      variant_key TEXT NOT NULL,
      sheet_name TEXT NOT NULL DEFAULT '',
      variant_name TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '',
      uploaded INTEGER NOT NULL DEFAULT 0,
      delivered INTEGER NOT NULL DEFAULT 0,
      returned INTEGER NOT NULL DEFAULT 0,
      in_transit INTEGER NOT NULL DEFAULT 0,
      due REAL NOT NULL DEFAULT 0,
      collected REAL NOT NULL DEFAULT 0,
      return_fees REAL NOT NULL DEFAULT 0,
      delivery_rate REAL,
      updated_at TEXT NOT NULL,
      UNIQUE(product_id, variant_key)
    );
    CREATE TABLE IF NOT EXISTS payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount REAL NOT NULL CHECK (amount > 0),
      payout_date TEXT NOT NULL,
      period TEXT NOT NULL DEFAULT 'all',
      period_from TEXT,
      period_to TEXT,
      reference TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payouts_period ON payouts(period);
    CREATE INDEX IF NOT EXISTS idx_payouts_date ON payouts(payout_date);
    -- السحبات سجل مالي نهائي: لا حذف ولا تعديل من أي مسار، لا API ولا
    -- كود داخلي؛ الإضافة وحدها مسموحة (يدويًا أو كشفًا من الشركة).
    CREATE TRIGGER IF NOT EXISTS trg_payouts_no_delete
      BEFORE DELETE ON payouts
      BEGIN SELECT RAISE(ABORT, 'حذف السحبات ممنوع: السحبات محفوظة في قاعدة البيانات ولا تُحذف'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payouts_no_update
      BEFORE UPDATE ON payouts
      BEGIN SELECT RAISE(ABORT, 'تعديل السحبات ممنوع: السحبات محفوظة في قاعدة البيانات ولا تُعدَّل'); END;
    CREATE TABLE IF NOT EXISTS company_paid_shipments (
      code TEXT PRIMARY KEY,
      amount REAL NOT NULL DEFAULT 0,
      payout_id INTEGER,
      detected_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status_code TEXT NOT NULL DEFAULT '', status_name TEXT NOT NULL DEFAULT '',
      ref_number TEXT NOT NULL DEFAULT '', price REAL, total_amount REAL,
      delivery_fees REAL, delivered_amount REAL, collected_amount REAL,
      return_fees REAL, attempts INTEGER, delivered_or_returned_date TEXT,
      recipient_name TEXT NOT NULL DEFAULT '', recipient_mobile TEXT NOT NULL DEFAULT '',
      recipient_zone TEXT NOT NULL DEFAULT '', recipient_subzone TEXT NOT NULL DEFAULT '',
      service_name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '', sheet_product_name TEXT NOT NULL DEFAULT '',
      company_created_at TEXT
    );
    -- ربط دائم بين كل سحب وطلبياته/شحناته بعينها. amount هو الجزء
    -- المخصص من مستحق الشحنة لهذا السحب (قد تُقسّم الشحنة بين سحبين)،
    -- وshipment_amount مستحقها الكامل كما أرسلته شركة التوصيل.
    CREATE TABLE IF NOT EXISTS payout_shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payout_id INTEGER NOT NULL REFERENCES payouts(id),
      code TEXT NOT NULL,
      order_id INTEGER REFERENCES orders(id),
      amount REAL NOT NULL DEFAULT 0,
      shipment_amount REAL,
      link_source TEXT NOT NULL DEFAULT 'stored_link',
      linked_at TEXT NOT NULL,
      status_code TEXT NOT NULL DEFAULT '', status_name TEXT NOT NULL DEFAULT '',
      ref_number TEXT NOT NULL DEFAULT '', price REAL, total_amount REAL,
      delivery_fees REAL, delivered_amount REAL, collected_amount REAL,
      return_fees REAL, attempts INTEGER, delivered_or_returned_date TEXT,
      recipient_name TEXT NOT NULL DEFAULT '', recipient_mobile TEXT NOT NULL DEFAULT '',
      recipient_zone TEXT NOT NULL DEFAULT '', recipient_subzone TEXT NOT NULL DEFAULT '',
      service_name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '', sheet_product_name TEXT NOT NULL DEFAULT '',
      company_created_at TEXT, company_notes TEXT NOT NULL DEFAULT '',
      cancellation_reason_id INTEGER, extra_weight_fees REAL, collection_fees REAL,
      collected_fees REAL, all_due_fees REAL, returning_due_fees REAL,
      returned_value REAL, post_fees REAL, tax REAL, delivery_commission REAL,
      UNIQUE(payout_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_payout_shipments_payout ON payout_shipments(payout_id);
    CREATE INDEX IF NOT EXISTS idx_payout_shipments_code ON payout_shipments(code);
    -- انتقال paidToCustomer يُحفظ هنا لحظة رصده قبل أي كتابة أخرى،
    -- فلا يضيع السحب إن فشلت صفحة لاحقة من مزامنة الشركة.
    CREATE TABLE IF NOT EXISTS company_payout_pending (
      code TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL DEFAULT '{}',
      detected_at TEXT NOT NULL
    );
    -- محاولة رفع غامضة (timeout/رد ضائع): تمنع إعادة الرفع وتكرار
    -- الشحنة حتى تحسمها مزامنة الشركة بمرجع ORD-<id>.
    CREATE TABLE IF NOT EXISTS shipment_attempts (
      order_id INTEGER PRIMARY KEY,
      ref_number TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
// ترحيل قواعد موجودة: أعمدة بيانات الشركة الكاملة
for (const [col, type] of [['channel_id','INTEGER'],['channel_name',"TEXT NOT NULL DEFAULT ''"],['zone_id','INTEGER'],['subzone_id','INTEGER'],['canonical_zone_id','INTEGER'],['canonical_subzone_id','INTEGER'],['subzone_name',"TEXT NOT NULL DEFAULT ''"],['variant',"TEXT NOT NULL DEFAULT ''"],['price','REAL'],['delevery','REAL'],
  // حالة الطلب كما هي في عمود L بالشيت + ملاحظات الشيت + كل خلايا الصف حرفيًا
  ['sheet_status',"TEXT NOT NULL DEFAULT ''"],['sheet_notes',"TEXT NOT NULL DEFAULT ''"],['sheet_data',"TEXT NOT NULL DEFAULT ''"],
  // حذف افتراضي: إخفاء من جدول الطلبات فقط دون أي حذف فعلي من قاعدة البيانات
  ['hidden_from_table','INTEGER NOT NULL DEFAULT 0'],
  // لحظة إدراج الطلبية ملغاة: بعد 24 ساعة منها تُخفى افتراضيًا وحدها
  // أوتوماتيكيًا دون تدخل بشري، وتبقى في القاعدة والإحصائيات
  ['cancelled_at','TEXT'],
  // ملاحظات حرة لكل طلبية يكتبها المستخدم: فارغة ابتداءً، منفصلة عن ملاحظات الشيت والشركة
  ['order_notes',"TEXT NOT NULL DEFAULT ''"],
  // لحظة تعليم «تم الرفع يدويًا»: تُحسب بها في المرفوعة بتاريخ رفعها كالرفع الفعلي
  ['manual_uploaded_at','TEXT'],
  // موعد رفع «مؤكدة مؤجلة» إلى شركة التوصيل كما اختاره المستخدم
  ['deferred_upload_at','TEXT'],
  // موعد إعادة الاتصال المتفق عليه عند حالة «مؤجلة» غير المؤكدة
  ['callback_at','TEXT']]) {
  try { db.exec(`ALTER TABLE orders ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
try { db.exec("ALTER TABLE payouts ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'"); } catch { /* موجود */ }
// ملء رجعي: مرفوعة يدويًا قبل وجود العمود تُختم من أحدث حدث حالة إليها، وإلا updated_at
try {
  db.exec(`UPDATE orders SET manual_uploaded_at = COALESCE(
      (SELECT MAX(e.created_at) FROM order_events e WHERE e.order_id = orders.id
         AND e.type = 'status' AND e.to_value = 'تم الرفع إلى شركة التوصيل يدويًا'),
      updated_at)
    WHERE status = 'تم الرفع إلى شركة التوصيل يدويًا' AND manual_uploaded_at IS NULL`);
} catch { /* جدول أحداث قديم بلا أعمدة */ }
// لقطة تفاصيل كل طرد داخل السحب التلقائي: إضافة فقط لقواعد موجودة،
// حتى تبقى تفاصيل السحب مخزنة كما كانت وقت الكشف ولا تتغير بتغيّر الشحنة لاحقًا.
for (const [col, type] of [['status_code',"TEXT NOT NULL DEFAULT ''"],['status_name',"TEXT NOT NULL DEFAULT ''"],
  ['ref_number',"TEXT NOT NULL DEFAULT ''"],['price','REAL'],['total_amount','REAL'],
  ['delivery_fees','REAL'],['delivered_amount','REAL'],['collected_amount','REAL'],
  ['return_fees','REAL'],['attempts','INTEGER'],['delivered_or_returned_date','TEXT'],
  ['recipient_name',"TEXT NOT NULL DEFAULT ''"],['recipient_mobile',"TEXT NOT NULL DEFAULT ''"],
  ['recipient_zone',"TEXT NOT NULL DEFAULT ''"],['recipient_subzone',"TEXT NOT NULL DEFAULT ''"],
  ['service_name',"TEXT NOT NULL DEFAULT ''"],['description',"TEXT NOT NULL DEFAULT ''"],
  ['sku',"TEXT NOT NULL DEFAULT ''"],['sheet_product_name',"TEXT NOT NULL DEFAULT ''"],
  ['company_created_at','TEXT']]) {
  try { db.exec(`ALTER TABLE company_paid_shipments ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
for (const [col, type] of [['recipient_name',"TEXT NOT NULL DEFAULT ''"],['recipient_mobile',"TEXT NOT NULL DEFAULT ''"],
  ['recipient_address',"TEXT NOT NULL DEFAULT ''"],['recipient_zone',"TEXT NOT NULL DEFAULT ''"],
  ['recipient_subzone',"TEXT NOT NULL DEFAULT ''"],['service_name',"TEXT NOT NULL DEFAULT ''"],
  ['customer_due','REAL'],['pending_collection_amount','REAL'],['return_fees','REAL'],
  ['all_due_fees','REAL'],['collected_fees','REAL'],['attempts','INTEGER'],['description',"TEXT NOT NULL DEFAULT ''"],
  ['sku',"TEXT NOT NULL DEFAULT ''"],['sheet_product_name',"TEXT NOT NULL DEFAULT ''"]]) {
  try { db.exec(`ALTER TABLE company_shipments ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
for (const [col, type] of [['sku',"TEXT NOT NULL DEFAULT ''"],['sheet_product_name',"TEXT NOT NULL DEFAULT ''"]]) {
  try { db.exec(`ALTER TABLE shipments ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
// ملاحظة رجل التوصيل (notes في API الشركة، وتأتي في webhook عند تغيّر
// الحالة) + معرف سبب الإلغاء من webhook: إضافة فقط، لمعرفة سبب الرجوع.
// تفصيل اقتطاعات الشركة كما ترجع في API: توصيل/وزن زائد/تحصيل/عمولة/ضريبة…
// إضافة فقط، حتى يُعرف لماذا المستحق أقل من سعر المنتج (299 مثلًا) دون اختراع.
for (const table of ['company_shipments', 'company_paid_shipments']) {
  for (const col of ['amount','extra_weight_fees','collection_fees','collected_fees','all_due_fees','returning_due_fees',
    'returned_value','post_fees','tax','delivery_commission']) {
    try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} REAL`); } catch { /* موجود */ }
  }
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN price_type_code TEXT NOT NULL DEFAULT ''`); } catch { /* موجود */ }
}
for (const table of ['company_shipments', 'shipments', 'company_paid_shipments']) {
  for (const [col, type] of [['company_notes', "TEXT NOT NULL DEFAULT ''"], ['company_admin_notes', "TEXT NOT NULL DEFAULT ''"], ['cancellation_reason_id', 'INTEGER']]) {
    try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
  }
}
// تتبع محاولة جلب ملاحظة رجل التوصيل لكل مرتجع حتى لا تُطلب تفاصيله
// كل ساعة إلى الأبد: تُعاد المحاولة عند تغيّر الحالة أو بعد يوم.
for (const [col, type] of [['company_notes_checked_at','TEXT'],['company_notes_checked_status',"TEXT NOT NULL DEFAULT ''"],
  // تتبع جلب بنود اقتطاعات الشركة من تفاصيل الشحنة للموجودة قبل الإصلاح
  ['company_fees_checked_at','TEXT'],['company_fees_checked_status',"TEXT NOT NULL DEFAULT ''"],
  // تتبع محاولة جلب معرف منتج المرتجع من تفاصيل الشركة إن لم يكن كود
  // تتبعه مسجلًا عندنا، حتى لا تُطلب تفاصيله كل ساعة إلى الأبد.
  ['company_sku_checked_at','TEXT'],['company_sku_checked_status',"TEXT NOT NULL DEFAULT ''"]]) {
  try { db.exec(`ALTER TABLE company_shipments ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
// مخزون المنتجات المسجلة: ابتدائي يدخله ميلود لكل منتج + لحظة ضبطه،
// إضافة فقط لقواعد موجودة فلا يُمسح مخزون عند التحديث أبدًا.
for (const [col, type] of [['purchase_price','REAL'],['stock_initial','INTEGER'],['stock_baseline_at','TEXT']]) {
  try { db.exec(`ALTER TABLE products ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
// كل SKU له مخزونه الخاص وسعر شرائه الخاص واسمه: إضافة فقط لقواعد موجودة.
for (const [col, type] of [['purchase_price','REAL'],['stock_initial','INTEGER'],['stock_baseline_at','TEXT']]) {
  try { db.exec(`ALTER TABLE product_variants ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
// v302: كمية مخزون مدخلة بلا لحظة ضبط (قبل عمود اللحظة) تُثبَّت لحظتها
// الآن مرة واحدة، فهي المخزون الحالي ولا تُخصم منها حركة تاريخية
// مجهولة العمر حتى تصير صفرًا عند الرفع وهي ليست صفرًا.
try {
  const stamp = new Date().toISOString();
  db.prepare(`UPDATE products SET stock_baseline_at=?
    WHERE stock_initial IS NOT NULL
      AND (stock_baseline_at IS NULL OR stock_baseline_at='')`).run(stamp);
  db.prepare(`UPDATE product_variants SET stock_baseline_at=?
    WHERE stock_initial IS NOT NULL
      AND (stock_baseline_at IS NULL OR stock_baseline_at='')`).run(stamp);
} catch { /* جداول قديمة بلا أعمدة مخزون بعد */ }
// تتبع حضور العمال لايف: آخر نبضة من متصفح المستخدم، إضافة فقط
try { db.exec("ALTER TABLE meta_spend_snapshots ADD COLUMN account_totals_json TEXT NOT NULL DEFAULT '[]'"); } catch { /* موجود */ }
try { db.exec('ALTER TABLE users ADD COLUMN last_seen_at TEXT'); } catch { /* موجود */ }
// إبطال الجلسات الموقّعة عند تغيير كلمة المرور: رقم جيل الجلسة لكل مستخدم،
// وجدول الجلسات الملغاة عند تسجيل الخروج، إضافة فقط لقواعد موجودة.
try { db.exec('ALTER TABLE users ADD COLUMN session_epoch INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
// حسابي (للمدير): بريد وصورة شخصية مضغوطة في قاعدة البيانات نفسها،
// إضافة فقط لقواعد موجودة فلا يُمسح أي حساب أو بيانات عند التحديث.
try { db.exec("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
try { db.exec("ALTER TABLE users ADD COLUMN full_name TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
try { db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
try { db.exec("ALTER TABLE users ADD COLUMN person_code TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
try { db.exec("ALTER TABLE users ADD COLUMN avatar_data TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
try { db.exec('ALTER TABLE users ADD COLUMN password_must_change INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
// تنبيه تغيير كلمة المرور يُعرض مرة: لحظة رؤيته تُحفظ على الحساب نفسه
// فلا يعود عند كل دخول، ويُصفَّر عند فرض تغيير جديد (password_must_change=1).
try { db.exec('ALTER TABLE users ADD COLUMN password_prompt_seen_at TEXT'); } catch { /* موجود */ }
try { db.exec('ALTER TABLE users ADD COLUMN password_prompt_seen INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
try { db.exec('ALTER TABLE users ADD COLUMN workspace_id INTEGER NOT NULL DEFAULT 1'); } catch { /* موجود */ }
// سقف يومي: NULL وحده بلا سقف و0 سقف فعلي صفر؛ تخصص منتجات من الكتالوج فقط
try { db.exec('ALTER TABLE users ADD COLUMN daily_cap INTEGER'); } catch { /* موجود */ }
try { db.exec("ALTER TABLE users ADD COLUMN assigned_products TEXT NOT NULL DEFAULT '[]'"); } catch { /* موجود */ }
// الدور الأصلي عند إنشاء الحساب: المدير الأصلي لا يُغيَّر دوره ولا يُزال،
// والعامل المصعّد مديرًا يمكن إعادته. القديم يُختم بدوره الحالي مرة واحدة.
try { db.exec("ALTER TABLE users ADD COLUMN original_role TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
try { db.exec("UPDATE users SET original_role=role WHERE original_role='' OR original_role IS NULL"); } catch { /* */ }
// ربط صف الجلسة بهوية الحساب بعينه + جيل جلسته: حذف حساب وإعادة إنشائه
// بنفس الاسم/المعرف لا يورّثه جلسات سلفه. الجلسات الحالية تُربط مرة
// واحدة بصاحبها الحالي عند الترحيل.
try { db.exec('ALTER TABLE sessions ADD COLUMN user_identity TEXT'); } catch { /* موجود */ }
try { db.exec('ALTER TABLE sessions ADD COLUMN session_epoch INTEGER'); } catch { /* موجود */ }
try { db.exec(`UPDATE sessions SET
    user_identity=(SELECT u.id||'|'||u.username||'|'||u.created_at||'|'||COALESCE(u.workspace_id,1)
      FROM users u WHERE u.id=sessions.user_id),
    session_epoch=(SELECT COALESCE(u.session_epoch,0) FROM users u WHERE u.id=sessions.user_id)
  WHERE user_identity IS NULL OR user_identity=''`); } catch { /* قاعدة بلا أعمدة هوية بعد */ }
try { db.exec("ALTER TABLE sales_channels ADD COLUMN fetch_url_enc TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
// v420: أول سحب لأي قناة/ربط خط أساس صامت بلا إشعارات «طلب جديد»
// لطلبيات الأمس التي دخلت الآن. القنوات المسحوبة قبل هذا الإصلاح
// خط أساسها منجز أصلًا فلا يصمت سحبها التالي؛ الجديدة تبدأ صفرًا
// ولا يُختم إلا بعد أول تطبيق ناجح (خطأ الجلب لا يستهلكه).
try { db.exec('ALTER TABLE sales_channels ADD COLUMN baseline_done INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
try {
  db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
  if (!db.prepare("SELECT value FROM settings WHERE key='channelBaselineBackfill420'").get()) {
    db.exec('UPDATE sales_channels SET baseline_done=1 WHERE last_sync_at IS NOT NULL');
    db.prepare("INSERT INTO settings(key,value) VALUES('channelBaselineBackfill420',?)")
      .run(new Date().toISOString());
  }
} catch { /* يعاد في الفتح التالي */ }
try { db.exec('ALTER TABLE company_shipments ADD COLUMN attributed_worker_id INTEGER'); } catch { /* موجود */ }
db.exec(`CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`);
// حذف حساب يمسح جلساته واشتراكات إشعاراته فورًا ولو أُعيد إنشاء حساب
// بنفس المعرف/الاسم، فلا ترث الهوية الجديدة دخول سلفها.
try { db.exec(`CREATE TRIGGER IF NOT EXISTS trg_users_delete_sessions
  AFTER DELETE ON users BEGIN
    DELETE FROM sessions WHERE user_id = OLD.id;
    DELETE FROM push_subscriptions WHERE user_id = OLD.id;
  END`); } catch { /* جدول لاحق في قاعدة قديمة */ }
db.exec(`CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  locked_until TEXT
)`);
// ملاحظات webhook قد تصل قبل جلب الشحنة في القائمة: تُحفظ هنا وتُدمج
// في company_shipments/shipments عند وصول الشحنة، فلا تضيع ملاحظة مندوب
// أو سبب إلغاء لمجرد ترتيب الوصول.
db.exec(`CREATE TABLE IF NOT EXISTS company_webhook_notes (
  code TEXT PRIMARY KEY,
  status_code TEXT NOT NULL DEFAULT '',
  company_notes TEXT NOT NULL DEFAULT '',
  cancellation_reason_id INTEGER,
  received_at TEXT NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS crm_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'اتصال',
  status TEXT NOT NULL DEFAULT 'مفتوحة', due_at TEXT NOT NULL DEFAULT '', assignee_id INTEGER,
  assignee_name TEXT NOT NULL DEFAULT '', order_id INTEGER, phone TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, done_at TEXT
)`);
db.exec(`CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER, actor TEXT NOT NULL DEFAULT '',
  actor_code TEXT NOT NULL DEFAULT '', actor_name TEXT NOT NULL DEFAULT '',
  actor_username TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)');
// سحب شركة التوصيل الكامل: تفاصيل كل شحنة وهيستوريها كما وصلا من
// Accuratess، إضافة فقط. raw_json للقائمة، وdetail/history الخام
// منفصلان حتى لا يمسح جلب قائمة لاحق الهيستوري المحفوظ أبدًا.
for (const [col,type] of [['detail_raw_json',"TEXT NOT NULL DEFAULT ''"],
  ['history_raw_json',"TEXT NOT NULL DEFAULT ''"],['company_updated_at','TEXT'],
  ['delivery_date','TEXT'],['company_full_synced_at','TEXT'],
  ['company_full_sync_error',"TEXT NOT NULL DEFAULT ''"]]) {
  try { db.exec(`ALTER TABLE company_shipments ADD COLUMN ${col} ${type}`); } catch { /* موجود */ }
}
db.exec(`CREATE TABLE IF NOT EXISTS company_shipment_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  history_key TEXT NOT NULL,
  status_code TEXT NOT NULL DEFAULT '', status_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', admin_notes TEXT NOT NULL DEFAULT '',
  cancellation_reason_id INTEGER,
  company_created_at TEXT, company_updated_at TEXT,
  raw_json TEXT NOT NULL DEFAULT '', fetched_at TEXT NOT NULL,
  UNIQUE(code, history_key)
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_company_history_code ON company_shipment_history(code, company_created_at)');
db.exec(`CREATE TABLE IF NOT EXISTS company_full_sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL DEFAULT 'running',
  actor_id INTEGER, actor_code TEXT NOT NULL DEFAULT '', actor_name TEXT NOT NULL DEFAULT '',
  pages INTEGER NOT NULL DEFAULT 0, remote_total INTEGER NOT NULL DEFAULT 0,
  listed INTEGER NOT NULL DEFAULT 0, stored INTEGER NOT NULL DEFAULT 0,
  details INTEGER NOT NULL DEFAULT 0, history_entries INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL, updated_at TEXT NOT NULL, finished_at TEXT
)`);
db.exec(`CREATE TABLE IF NOT EXISTS company_full_sync_items (
  run_id INTEGER NOT NULL REFERENCES company_full_sync_runs(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  history_count INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
  PRIMARY KEY(run_id, code)
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_company_full_items ON company_full_sync_items(run_id, status)');

db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_due ON crm_tasks(status, due_at)');
db.exec(`CREATE TABLE IF NOT EXISTS revoked_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
)`);

// عمال التأكيد: معرف ثابت لكل عامل، منتج مخصص اختياري، وإسناد الطلبيات
// وملف لكل هاتف ومفاهمة راتب/عمولة — إضافة فقط، لا حذف حسابات أو طلبات.
for (const [col,type] of [['worker_code',"TEXT NOT NULL DEFAULT ''"],['product_assignment_enabled','INTEGER NOT NULL DEFAULT 0'],['assigned_product',"TEXT NOT NULL DEFAULT ''"]]) {
  try { db.exec(`ALTER TABLE users ADD COLUMN ${col} ${type}`); } catch {}
}
for (const [col,type] of [['assigned_to_id','INTEGER'],['assigned_at','TEXT'],['assignment_source',"TEXT NOT NULL DEFAULT ''"],['worked_by_id','INTEGER'],['worked_at','TEXT'],['confirmed_by_id','INTEGER'],['confirmed_at','TEXT']]) {
  try { db.exec(`ALTER TABLE orders ADD COLUMN ${col} ${type}`); } catch {}
}
// ترميم confirmed_at مرة واحدة (v294): الملء الرجعي السابق ختم كل
// المؤكدة التاريخية بتاريخ دخولها النظام عند إعادة سحب الشيت جماعيًا
// أو بتاريخ آخر تحديث/نسبة، فظهرت 324 مؤكدة في «آخر 3 أيام» ونسبة
// 395.1% رغم أن المرفوعة في الفترة 30 فقط. الترميم في
// repairConfirmedAtBackfill أدناه: حدث تأكيد حقيقي أولًا، ثم يوم
// الشيت، ثم تاريخ الشحنة عند الشركة — لا created_at/updated_at أبدًا
// لطلبية قديمة. محروس بمفتاح إعدادات حتى لا يمس تأكيدًا حقيقيًا لاحقًا.
try { repairInvalidOrderDays(db); } catch { /* الترميم لا يكسر الإقلاع */ }
try { repairConfirmedAtBackfill(db); } catch { /* الترميم لا يكسر الإقلاع */ }
try { repairUploadedDate20261227(db); } catch { /* التصحيح لا يكسر الإقلاع */ }
db.exec('CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_orders_confirmed_at ON orders(confirmed_at)');
db.exec(`CREATE TABLE IF NOT EXISTS worker_compensation (
  user_id INTEGER PRIMARY KEY, type TEXT NOT NULL DEFAULT 'commission',
  basis TEXT NOT NULL DEFAULT 'delivered', amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'LYD', updated_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '',
  updated_by_id INTEGER, updated_by_code TEXT NOT NULL DEFAULT '', updated_by_name TEXT NOT NULL DEFAULT ''
)`);
db.exec(`CREATE TABLE IF NOT EXISTS phone_profiles (
  phone TEXT PRIMARY KEY, names TEXT NOT NULL DEFAULT '[]', total_orders INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0, returned INTEGER NOT NULL DEFAULT 0,
  cancelled INTEGER NOT NULL DEFAULT 0, confirmed INTEGER NOT NULL DEFAULT 0,
  delivery_rate REAL, flag TEXT NOT NULL DEFAULT '', duplicates TEXT NOT NULL DEFAULT '[]',
  history TEXT NOT NULL DEFAULT '[]', last_order_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
)`);
// سجل دائم لنتائج التوصيل لكل رقم هاتف (v391): كل طلبية/شحنة وصلت
// «مستلمة» أو «مرتجعة» تُسجَّل هنا مرة واحدة بمفتاح شحنتها، فتبقى
// نسبة موثوقية الرقم محفوظة حتى لو حُذفت الشحنة أو الطلبية لاحقًا،
// ويبدأ التتبع من الآن ويُبنى عليه ما يأتي.
db.exec(`CREATE TABLE IF NOT EXISTS phone_outcome_history (
  outcome_key TEXT PRIMARY KEY, phone TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL, status_code TEXT NOT NULL DEFAULT '',
  shipment_code TEXT NOT NULL DEFAULT '', order_id INTEGER,
  attributed_worker_id INTEGER, event_at TEXT,
  recorded_at TEXT NOT NULL, updated_at TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_phone_outcome_phone ON phone_outcome_history(phone)');
db.exec('CREATE INDEX IF NOT EXISTS idx_phone_outcome_order ON phone_outcome_history(order_id)');
// تجربة ميلود 2026-12-27: الرقم 0945736470 يُعرض له ✓12 مسلّمة
// و×5 مرتجعة لاختبار شارة الموثوقية؛ تُستكمل النتائج الناقصة فقط
// في سجل الرقم الدائم، بلا حذف أو تغيير أي نتيجة حقيقية موجودة.
try { seedPhoneReliabilityTest20261227(db); } catch { /* التجربة لا تكسر الإقلاع */ }
db.exec(`CREATE TABLE IF NOT EXISTS worker_account_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  user_code TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '',
  reset_at TEXT NOT NULL, reset_by_id INTEGER, reset_by_code TEXT NOT NULL DEFAULT '',
  reset_by_name TEXT NOT NULL DEFAULT ''
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_worker_resets_user ON worker_account_resets(user_id, reset_at)');
// اشتراك صاحب البزنس في مساحة عمله: صف واحد، يبدأ غير مفعّل حتى
// يُتفق على الباقة والدفع، فلا باقة ولا مدة مخترعة لأي مستخدم.
db.exec(`CREATE TABLE IF NOT EXISTS workspace_subscription (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  plan TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
  duration_months INTEGER, started_at TEXT, renews_at TEXT,
  updated_at TEXT NOT NULL DEFAULT ''
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_orders_assigned ON orders(assigned_to_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_orders_worked ON orders(worked_by_id)');
// صيانة لوحات التحكم (بحث مشاريع مشابهة 2026-12-29): فهارس مركبة
// لمسارات اللوحة الساخنة فقط — فقاعات الحالة مع الإخفاء، فلتر العامل
// مع الحالة، وفلتر المنتج مع الحالة. إضافة فقط: لا تغيير بيانات أو
// حسابات أو واجهة، وكل فهرس محروس فلا يكسر إقلاع قاعدة قديمة.
for (const sql of [
  'CREATE INDEX IF NOT EXISTS idx_orders_hidden_status_id ON orders(hidden_from_table, status, id)',
  'CREATE INDEX IF NOT EXISTS idx_orders_assigned_status_id ON orders(assigned_to_id, status, id)',
  'CREATE INDEX IF NOT EXISTS idx_orders_product_status_id ON orders(product, status, id)',
  'CREATE INDEX IF NOT EXISTS idx_orders_day_status_id ON orders(day, status, id)',
]) { try { db.exec(sql); } catch { /* قاعدة قديمة ناقصة عمود: لا كسر إقلاع */ } }
// معرفات الشحنات/الطلبات: كود التتبع فريد فلا تتكرر شحنة، ومرجع
// ORD-<id> وحالة/تواريخ الشركة مفهرسة لبحثها وحساب خاناتها.
try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_shipments_code_unique ON shipments(code) WHERE code <> ''"); } catch { /* أكواد مكررة قديمة: لا كسر إقلاع */ }
db.exec('CREATE INDEX IF NOT EXISTS idx_shipments_order ON shipments(order_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_company_ref ON company_shipments(ref_number)');
db.exec('CREATE INDEX IF NOT EXISTS idx_company_status_created ON company_shipments(status_code, company_created_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_company_delivered_date ON company_shipments(delivered_or_returned_date)');
db.exec('CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone)');
try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_sku ON product_variants(sku) WHERE sku <> ''"); } catch { /* SKU مكرر قديم: لا كسر إقلاع، يُصلح من قسم المنتجات */ }
// هوية ثابتة لكل مدير/عامل وربط كل عملية بصاحبها بالمعرف والاسم الكامل
// لقطة وقت العملية، إضافة فقط فلا تُمسح حسابات أو سجلات قديمة.
for (const [table,col,type] of [
  ['order_events','actor_id','INTEGER'],['order_events','actor_code',"TEXT NOT NULL DEFAULT ''"],
  ['order_events','actor_name',"TEXT NOT NULL DEFAULT ''"],['order_events','actor_username',"TEXT NOT NULL DEFAULT ''"],
  ['audit_log','actor_code',"TEXT NOT NULL DEFAULT ''"],['audit_log','actor_name',"TEXT NOT NULL DEFAULT ''"],
  ['audit_log','actor_username',"TEXT NOT NULL DEFAULT ''"],
  ['crm_tasks','assignee_code',"TEXT NOT NULL DEFAULT ''"],['crm_tasks','created_by_id','INTEGER'],
  ['crm_tasks','created_by_code',"TEXT NOT NULL DEFAULT ''"],['crm_tasks','created_by_name',"TEXT NOT NULL DEFAULT ''"],
  ['worker_compensation','updated_by_id','INTEGER'],['worker_compensation','updated_by_code',"TEXT NOT NULL DEFAULT ''"],
  ['worker_compensation','updated_by_name',"TEXT NOT NULL DEFAULT ''"],
  ['payouts','created_by_id','INTEGER'],['payouts','created_by_code',"TEXT NOT NULL DEFAULT ''"],
  ['payouts','created_by_name',"TEXT NOT NULL DEFAULT ''"],
  ['deleted_orders','deleted_by_id','INTEGER'],['deleted_orders','deleted_by_code',"TEXT NOT NULL DEFAULT ''"],
  ['deleted_orders','deleted_by_name',"TEXT NOT NULL DEFAULT ''"]]) {
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch { /* موجود/جدول لاحق */ }
}
try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_person_code ON users(person_code) WHERE person_code <> ''"); } catch { /* تكرار قديم يُصلح عند الإقلاع */ }
// تفاصيل السحبات سجل مالي كالسحبات نفسها: لا حذف، ولا تعديل إلا
// تخصيص مبلغ payout_shipments وفصل order_id إلى NULL عند حذف
// الطلبية وربط company_paid بسحب موجود مرة واحدة وملء حقول لقطة
// فارغة فقط — أي إعادة كتابة لقيمة موجودة تُرفض في القاعدة نفسها.
{
  const snapshotFields = ['status_code', 'status_name', 'ref_number', 'price',
    'total_amount', 'delivery_fees', 'delivered_amount', 'collected_amount',
    'return_fees', 'attempts', 'delivered_or_returned_date', 'recipient_name',
    'recipient_mobile', 'recipient_zone', 'recipient_subzone', 'service_name',
    'description', 'sku', 'sheet_product_name', 'company_created_at'];
  const feeFields = ['company_notes', 'cancellation_reason_id', 'extra_weight_fees',
    'collection_fees', 'collected_fees', 'all_due_fees', 'returning_due_fees',
    'returned_value', 'post_fees', 'tax', 'delivery_commission', 'price_type_code'];
  // ترميم أعمدة جدولي التفاصيل في قواعد قديمة قبل الحارس والفحص النهائي
  const colTypes = { status_code: "TEXT NOT NULL DEFAULT ''", status_name: "TEXT NOT NULL DEFAULT ''",
    ref_number: "TEXT NOT NULL DEFAULT ''", price: 'REAL', total_amount: 'REAL',
    delivery_fees: 'REAL', delivered_amount: 'REAL', collected_amount: 'REAL',
    return_fees: 'REAL', attempts: 'INTEGER', delivered_or_returned_date: 'TEXT',
    recipient_name: "TEXT NOT NULL DEFAULT ''", recipient_mobile: "TEXT NOT NULL DEFAULT ''",
    recipient_zone: "TEXT NOT NULL DEFAULT ''", recipient_subzone: "TEXT NOT NULL DEFAULT ''",
    service_name: "TEXT NOT NULL DEFAULT ''", description: "TEXT NOT NULL DEFAULT ''",
    sku: "TEXT NOT NULL DEFAULT ''", sheet_product_name: "TEXT NOT NULL DEFAULT ''",
    company_created_at: 'TEXT', company_notes: "TEXT NOT NULL DEFAULT ''",
    cancellation_reason_id: 'INTEGER', extra_weight_fees: 'REAL', collection_fees: 'REAL',
    collected_fees: 'REAL', all_due_fees: 'REAL', returning_due_fees: 'REAL',
    returned_value: 'REAL', post_fees: 'REAL', tax: 'REAL', delivery_commission: 'REAL',
    price_type_code: "TEXT NOT NULL DEFAULT ''", linked_at: "TEXT NOT NULL DEFAULT ''",
    link_source: "TEXT NOT NULL DEFAULT 'stored_link'", shipment_amount: 'REAL',
    order_id: 'INTEGER', payout_id: 'INTEGER', amount: 'REAL NOT NULL DEFAULT 0' };
  for (const table of ['payout_shipments', 'company_paid_shipments']) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    if (!have.size) continue;
    for (const col of [...snapshotFields, ...feeFields, 'linked_at', 'link_source',
      'shipment_amount', 'order_id', 'payout_id', 'amount']) {
      if (!have.has(col)) {
        try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${colTypes[col]}`); } catch { /* يُكشف في الفحص النهائي */ }
      }
    }
  }
  const fillOnly = (fields) => fields.map((f) =>
    `(OLD.${f} IS NOT NULL AND OLD.${f} <> '' AND NEW.${f} IS NOT OLD.${f})`).join(' OR ');
  db.exec(`
    DROP TRIGGER IF EXISTS trg_payout_shipments_amount_only;
    DROP TRIGGER IF EXISTS trg_company_paid_guard;
    CREATE TRIGGER IF NOT EXISTS trg_payout_shipments_no_delete
      BEFORE DELETE ON payout_shipments
      BEGIN SELECT RAISE(ABORT, 'حذف تفاصيل السحبات ممنوع'); END;
    CREATE TRIGGER trg_payout_shipments_amount_only
      BEFORE UPDATE ON payout_shipments
      WHEN NEW.payout_id IS NOT OLD.payout_id OR NEW.code IS NOT OLD.code
        OR (NEW.order_id IS NOT OLD.order_id AND NEW.order_id IS NOT NULL)
        OR NEW.shipment_amount IS NOT OLD.shipment_amount
        OR NEW.link_source IS NOT OLD.link_source
        OR NEW.linked_at IS NOT OLD.linked_at
        OR ${fillOnly([...snapshotFields, ...feeFields])}
      BEGIN SELECT RAISE(ABORT, 'تفاصيل السحب ثابتة عدا مبلغ التخصيص وملء الفارغ'); END;
    CREATE TRIGGER IF NOT EXISTS trg_company_paid_no_delete
      BEFORE DELETE ON company_paid_shipments
      BEGIN SELECT RAISE(ABORT, 'حذف شحنات السحبات المدفوعة ممنوع'); END;
    CREATE TRIGGER trg_company_paid_guard
      BEFORE UPDATE ON company_paid_shipments
      WHEN NEW.code IS NOT OLD.code OR NEW.amount IS NOT OLD.amount
        OR NEW.detected_date IS NOT OLD.detected_date
        OR NEW.created_at IS NOT OLD.created_at
        OR (OLD.payout_id IS NOT NULL AND NEW.payout_id IS NOT OLD.payout_id)
        OR (NEW.payout_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM payouts WHERE id = NEW.payout_id))
        OR ${fillOnly([...snapshotFields, ...feeFields])}
      BEGIN SELECT RAISE(ABORT, 'لقطة شحنة مدفوعة ثابتة وربطها بسحب موجود مرة واحدة'); END;
    CREATE TRIGGER IF NOT EXISTS trg_company_paid_insert_guard
      BEFORE INSERT ON company_paid_shipments
      WHEN NEW.payout_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM payouts WHERE id = NEW.payout_id)
      BEGIN SELECT RAISE(ABORT, 'ربط شحنة مدفوعة بسحب غير موجود ممنوع'); END;
  `);
}
// فهارس فريدة فشلت بسبب تكرار قديم لا تمر صامتة: تحذير صريح بعدد
// المكررات حتى تُصلح، بلا كسر إقلاع ولا حذف بيانات.
for (const [label, sql] of [
  ['أكواد شحنات مكررة', "SELECT COUNT(*) n FROM (SELECT code FROM shipments WHERE code<>'' GROUP BY code HAVING COUNT(*)>1)"],
  ['SKU مكرر', "SELECT COUNT(*) n FROM (SELECT sku FROM product_variants WHERE sku<>'' GROUP BY sku HAVING COUNT(*)>1)"],
  ['أكواد أشخاص مكررة', "SELECT COUNT(*) n FROM (SELECT person_code FROM users WHERE person_code<>'' GROUP BY person_code HAVING COUNT(*)>1)"],
]) {
  try {
    const n = Number(db.prepare(sql).get().n);
    if (n) console.warn(`تحذير سلامة قاعدة البيانات: ${label}: ${n} — الفهرس الفريد غير مفعّل حتى الإصلاح`);
  } catch { /* جدول لاحق */ }
}
// تحقق مخطط نهائي: ترحيل ناقص يفشل مغلقًا عند الإقلاع بدل أخطاء
// متفرقة أثناء العمل فوق قاعدة نصف مهاجرة.
{
  const required = {
    users: ['username', 'password_hash', 'role', 'active'],
    orders: ['phone', 'product', 'status', 'day', 'total', 'confirmed_at'],
    settings: ['key', 'value'],
    payouts: ['amount', 'payout_date', 'period'],
    shipments: ['order_id', 'code', 'status_code'],
    company_shipments: ['code', 'ref_number', 'status_code', 'customer_due'],
    payout_shipments: ['payout_id', 'code', 'amount', 'linked_at'],
    company_paid_shipments: ['code', 'amount', 'payout_id', 'detected_date', 'created_at'],
  };
  const missing = [];
  for (const [table, cols] of Object.entries(required)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const col of cols) if (!have.has(col)) missing.push(`${table}.${col}`);
  }
  if (missing.length) {
    try { db.close(); } catch { /* مغلقة */ }
    throw new Error(`مخطط قاعدة البيانات ناقص: ${missing.join(', ')}`);
  }
}
  return db;
}

// ترميم تاريخ تأكيد المؤكدة التاريخية مرة واحدة لكل قاعدة (v295).
// v294 أصلح 324 آخر 3 أيام لكن بقي اليوم 47 مؤكدة (335.7%) مقابل
// واردة 14 ومرفوعة 2: لأنه أخذ *أحدث* حدث تأكيد، فأحداث الاستعادة
// الجماعية وإعادة التأكيد في 2026-12-26 صارت تاريخ التأكيد، ولأن
// مزامنة تأكيد الشيت (v290) ختمت طلبيات قديمة مؤكدة في الشيت منذ
// زمن بلحظة ملاحظتها اليوم. القاعدة النهائية: confirmed_at هو أقدم
// دليل تأكيد حقيقي: أقدم انتقال يدوي/جماعي من غير مؤكدة إلى مؤكدة
// (لا إعادة تأكيد بعد شحنة أو بعد تأكيد سابق)، وإلا ملاحظة الشيت
// إن كانت قريبة من يوم الطلبية وإلا يوم الشيت نفسه، وسقفه تاريخ
// إنشاء الشحنة عند الشركة حتمًا. عامل يؤكد طلبية قديمة اليوم يدويًا
// بلا أي دليل تأكيد سابق يبقى تأكيده اليوم كما هو.
export const CONFIRMED_AT_REPAIR_KEY = 'repairConfirmedAtBackfill20261226v295';
const normStatusDb = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
const isConfirmedDb = (status) => {
  const st = normStatusDb(status);
  if (!st) return false;
  if (['مرفوعه لشركه التوصيل','مرفوعه','تم رفعها','تم الرفع','تم التسليم','مسلمه'].includes(st)) return true;
  if (/(^| )(غير|ليس|ليست|لم|لن|لا|بدون|بانتظار|في انتظار|قيد|يحتاج|اعاده)( |$)/.test(st)) return false;
  if (/(^| )(not|unconfirmed|pending|awaiting|waiting|later)( |$)/.test(st)) return false;
  if (st.includes('ملغ') || st.includes('الغاء')) return false;
  return st.includes('موكد') || st.includes('تاكيد') || /(^| )اكد( |$)/.test(st) || /(^| )confirm(ed|ation)?( |$)/.test(st);
};
export function repairConfirmedAtBackfill(db, { force = false } = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
  const done = db.prepare('SELECT value FROM settings WHERE key = ?').get(CONFIRMED_AT_REPAIR_KEY);
  if (done && !force) return { done: true, already: true, changed: 0 };
  const orders = db.prepare(
    'SELECT id, status, day, created_at, confirmed_at FROM orders').all()
    .filter((o) => isConfirmedDb(o.status));
  // كل أدلة التأكيد لكل طلبية مرتبة زمنيًا: انتقال يدوي/جماعي حقيقي،
  // وملاحظة شيت (إنشاء مؤكدة أو مزامنة تأكيد)، وأي حدث آخر لمؤكدة.
  const genuine = new Map();   // أقدم انتقال يدوي/جماعي من غير مؤكدة
  const sheetSeen = new Map(); // أقدم ملاحظة شيت/قناة مؤكدة
  const anySeen = new Map();   // أقدم حدث لمؤكدة من أي مصدر
  const keepEarliest = (map, id, at) => {
    const prev = map.get(id);
    if (!prev || Date.parse(at) < Date.parse(prev)) map.set(id, at);
  };
  for (const e of db.prepare(
    "SELECT order_id, type, from_value, to_value, source, created_at FROM order_events WHERE type IN ('status','created')").all()) {
    if (!isConfirmedDb(e.to_value) || Number.isNaN(Date.parse(e.created_at))) continue;
    keepEarliest(anySeen, e.order_id, e.created_at);
    const src = String(e.source || '');
    if (src === 'sheet' || src === 'channel') keepEarliest(sheetSeen, e.order_id, e.created_at);
    else if (e.type === 'status' && (src === 'manual' || src === 'bulk')
      && !isConfirmedDb(e.from_value)) keepEarliest(genuine, e.order_id, e.created_at);
  }
  // تاريخ إنشاء الشحنة عند الشركة: التأكيد قبله حتمًا، فهو سقف صادق.
  const shippedAt = new Map();
  try {
    for (const s of db.prepare(
      "SELECT ref_number, company_created_at FROM company_shipments WHERE ref_number LIKE 'ORD-%'").all()) {
      const id = Number(/^ORD-([1-9]\d*)$/.exec(String(s.ref_number))?.[1] || 0);
      if (id && s.company_created_at) keepEarliest(shippedAt, id, s.company_created_at);
    }
  } catch { /* لا جدول شركة بعد */ }
  try {
    for (const s of db.prepare('SELECT order_id, created_at FROM shipments').all()) {
      if (s.created_at) keepEarliest(shippedAt, s.order_id, s.created_at);
    }
  } catch { /* لا جدول شحنات بعد */ }
  const upd = db.prepare('UPDATE orders SET confirmed_at = ? WHERE id = ?');
  let changed = 0, fromEvent = 0, fromDay = 0, fromShipment = 0, kept = 0;
  db.exec('BEGIN');
  try {
    for (const o of orders) {
      // v419: بديل confirmed_at الوحيد تاريخ دخول النظام created_at؛
      // يوم الشيت day لا يُستخدم بديلًا أبدًا.
      const dayProxy = o.created_at && !Number.isNaN(Date.parse(o.created_at))
        ? o.created_at : null;
      const shipAt = shippedAt.get(o.id) || null;
      const genAt = genuine.get(o.id) || null;
      const sheetAt = sheetSeen.get(o.id) || null;
      const anyAt = anySeen.get(o.id) || null;
      let chosen = null, kind = '';
      // انتقال يدوي/جماعي حقيقي يبقى إلا إن سبقه دليل تأكيد أقدم
      // (ملاحظة شيت/حدث آخر/شحنة) فهو استعادة أو إعادة تأكيد لا أوله.
      const priorEvidence = [sheetAt, anyAt && anyAt !== genAt ? anyAt : null, shipAt]
        .filter(Boolean).some((at) => genAt && Date.parse(at) < Date.parse(genAt));
      if (genAt && !priorEvidence) { chosen = genAt; kind = 'event'; }
      else if (sheetAt && (!dayProxy || Date.parse(sheetAt) <= Date.parse(dayProxy) + 2 * 864e5)) {
        chosen = sheetAt; kind = 'event';
      } else if (dayProxy) { chosen = dayProxy; kind = 'day'; }
      else if (genAt) { chosen = genAt; kind = 'event'; }
      else if (shipAt) { chosen = shipAt; kind = 'shipment'; }
      else if (anyAt) { chosen = anyAt; kind = 'event'; }
      if (!chosen) { kept++; continue; }
      // لا سقف بتاريخ الشحنة ولا إبقاء ختم يوم شيت: البديل created_at.
      const cur = o.confirmed_at ? Date.parse(o.confirmed_at) : NaN;
      if (kind === 'day' && !Number.isNaN(cur) && o.confirmed_at === chosen) { kept++; continue; }
      if (o.confirmed_at === chosen) { kept++; continue; }
      upd.run(chosen, o.id); changed++;
      if (kind === 'event') fromEvent++; else if (kind === 'day') fromDay++; else fromShipment++;
    }
    db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(CONFIRMED_AT_REPAIR_KEY, JSON.stringify({
        changed, fromEvent, fromDay, fromShipment, kept, at: new Date().toISOString() }));
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ } throw e; }
  db.__confirmedAtRepairChanged = changed;
  return { done: true, already: false, changed, fromEvent, fromDay, fromShipment, kept };
}

// تصحيح ميلود 2026-12-27: الطلبيات 926 و915 و911 و905 و903 و899
// رُفعت فعليًا البارحة 2026-12-26، لكن تعليمها/تسجيلها اليوم جعلها
// تظهر في «المرفوعة اليوم». نرجع تاريخ الرفع وحده يومًا واحدًا لهذه
// المعرفات في قاعدة ميلود فقط، بلا حذف طلبية أو شحنة أو تغيير حالة
// أو مال. يعاد الفحص بعد مزامنة الشركة حتى لا تعيد المزامنة التاريخ
// الخاطئ فوق التصحيح؛ وبعد رجوعه إلى 26 لا يتغير شيء.
export const UPLOADED_DATE_REPAIR_20261227_KEY = 'repairUploadedDate20261227';
export const UPLOADED_DATE_REPAIR_20261227_IDS = [926, 915, 911, 905, 903, 899];
const algiersDayDbFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit',
});
const algiersDayDb = (value) => {
  const raw = String(value || '').trim();
  const isoDay = /^(\d{4}-\d{2}-\d{2})(?=[T ])/.exec(raw);
  if (isoDay && normalizeStoredDay(isoDay[1]) !== isoDay[1]) return '';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '' : algiersDayDbFmt.format(d);
};
const previousDayIso = (value) => new Date(Date.parse(value) - 864e5).toISOString();
export function repairUploadedDate20261227(db) {
  const result = { changed: 0, manual: 0, company: 0, local: 0, skipped: false };
  try {
    const owner = db.prepare("SELECT id FROM users WHERE username = 'miloud26' LIMIT 1").get();
    if (!owner) { result.skipped = true; return result; }
  } catch { result.skipped = true; return result; }
  const ids = UPLOADED_DATE_REPAIR_20261227_IDS;
  const marks = ids.map(() => '?').join(',');
  db.exec('BEGIN');
  try {
    const orders = db.prepare(
      `SELECT id, status, manual_uploaded_at, updated_at FROM orders WHERE id IN (${marks})`).all(...ids);
    const updManual = db.prepare('UPDATE orders SET manual_uploaded_at = ? WHERE id = ?');
    for (const o of orders) {
      if (o.status !== 'تم الرفع إلى شركة التوصيل يدويًا') continue;
      const at = o.manual_uploaded_at || o.updated_at;
      if (algiersDayDb(at) !== '2026-12-27') continue;
      updManual.run(previousDayIso(at), o.id);
      result.manual++; result.changed++;
    }
    try {
      const refs = ids.map((id) => `ORD-${id}`);
      const rows = db.prepare(
        `SELECT code, company_created_at FROM company_shipments WHERE ref_number IN (${marks})`).all(...refs);
      const updCompany = db.prepare('UPDATE company_shipments SET company_created_at = ? WHERE code = ?');
      for (const row of rows) {
        if (algiersDayDb(row.company_created_at) !== '2026-12-27') continue;
        updCompany.run(previousDayIso(row.company_created_at), row.code);
        result.company++; result.changed++;
      }
    } catch { /* لا جدول شركة بعد */ }
    try {
      const rows = db.prepare(
        `SELECT id, created_at FROM shipments WHERE order_id IN (${marks})`).all(...ids);
      const updLocal = db.prepare('UPDATE shipments SET created_at = ? WHERE id = ?');
      for (const row of rows) {
        if (algiersDayDb(row.created_at) !== '2026-12-27') continue;
        updLocal.run(previousDayIso(row.created_at), row.id);
        result.local++; result.changed++;
      }
    } catch { /* لا جدول شحنات بعد */ }
    if (result.changed) {
      db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
      db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
        .run(UPLOADED_DATE_REPAIR_20261227_KEY, JSON.stringify({
          ids, manual: result.manual, company: result.company, local: result.local,
          at: new Date().toISOString(),
        }));
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ } throw e; }
  if (result.changed) db.__uploadedDateRepair20261227Changed = result.changed;
  return result;
}

// تجربة ميلود 2026-12-27 لشارة موثوقية الرقم: 0945736470 يظهر
// ✓12 مسلّمة و×5 مرتجعة (71%). تُحسب نتائجه الحقيقية الموجودة أولًا
// من السجل والشحنات المحلية وشحنات الشركة بلا تكرار، ثم تُستكمل
// الناقصة فقط بصفوف تجريبية مفتاحها test: في سجل الرقم الدائم، في
// قاعدة ميلود وحده. مفتاح إعدادات يمنع إعادة الإضافة أو إحياءها إن
// حُذفت الصفوف التجريبية لاحقًا، ولا تُحذف أي نتيجة حقيقية أبدًا.
export const PHONE_RELIABILITY_TEST_20261227_KEY = 'phoneReliabilityTestSeed20261227';
export function seedPhoneReliabilityTest20261227(db) {
  const result = { inserted: 0, delivered: 0, returned: 0, skipped: false };
  // بعد التصفير الكامل لا تعود صفوف تجربة قديمة ولو أُعيد إنشاء
  // اسم المستخدم نفسه؛ البيانات الجديدة وحدها تُبنى من الصفر.
  if (hasFullWipeMarker(db)) { result.skipped = true; return result; }
  const phone = '0945736470';
  const variants = [phone, '945736470', '+218945736470', '218945736470', '00218945736470'];
  const marks = variants.map(() => '?').join(',');
  try {
    const owner = db.prepare("SELECT id FROM users WHERE username = 'miloud26' LIMIT 1").get();
    if (!owner) { result.skipped = true; return result; }
  } catch { result.skipped = true; return result; }
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
  db.exec(`CREATE TABLE IF NOT EXISTS phone_outcome_history (
    outcome_key TEXT PRIMARY KEY, phone TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL, status_code TEXT NOT NULL DEFAULT '',
    shipment_code TEXT NOT NULL DEFAULT '', order_id INTEGER,
    attributed_worker_id INTEGER, event_at TEXT,
    recorded_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const done = db.prepare('SELECT value FROM settings WHERE key = ?')
    .get(PHONE_RELIABILITY_TEST_20261227_KEY);
  if (done) { result.skipped = true; return result; }
  const returnedCodes = ['RTS', 'OTR', 'RCV', 'RTRN', 'RJCT'];
  const outcomeOf = (code) => code === 'DTR' ? 'delivered'
    : returnedCodes.includes(code || '') ? 'returned' : '';
  const seen = new Set();
  const count = (key, outcome) => {
    if (!outcome || seen.has(key)) return;
    seen.add(key);
    if (outcome === 'delivered') result.delivered++; else result.returned++;
  };
  try {
    for (const r of db.prepare(
      `SELECT outcome_key, outcome FROM phone_outcome_history WHERE phone IN (${marks})`).all(...variants))
      count(r.outcome_key, r.outcome);
  } catch { /* لا سجل بعد */ }
  try {
    for (const s of db.prepare(`SELECT s.code, s.order_id, s.status_code FROM shipments s
      JOIN orders o ON o.id = s.order_id WHERE o.phone IN (${marks})`).all(...variants))
      count(s.code ? `ship:${s.code}` : `order:${s.order_id}`, outcomeOf(s.status_code));
  } catch { /* لا شحنات محلية بعد */ }
  try {
    for (const s of db.prepare(`SELECT code, status_code FROM company_shipments
      WHERE recipient_mobile IN (${marks})`).all(...variants))
      if (s.code) count(`ship:${s.code}`, outcomeOf(s.status_code));
  } catch { /* لا شحنات شركة بعد */ }
  let workerId = null;
  try {
    const row = db.prepare(`SELECT COALESCE(assigned_to_id, worked_by_id, confirmed_by_id) wid
      FROM orders WHERE phone IN (${marks})
        AND COALESCE(assigned_to_id, worked_by_id, confirmed_by_id) IS NOT NULL
      ORDER BY id DESC LIMIT 1`).get(...variants);
    workerId = row?.wid || null;
  } catch { /* لا طلبيات لهذا الرقم بعد */ }
  const now = new Date().toISOString();
  const ins = db.prepare(`INSERT OR IGNORE INTO phone_outcome_history
    (outcome_key,phone,outcome,status_code,shipment_code,order_id,attributed_worker_id,event_at,recorded_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN');
  try {
    for (let i = 1; result.delivered < 12; i++, result.delivered++)
      result.inserted += ins.run(`test:${phone}:delivered:${i}`, phone, 'delivered', 'DTR',
        '', null, workerId, now, now, now).changes;
    for (let i = 1; result.returned < 5; i++, result.returned++)
      result.inserted += ins.run(`test:${phone}:returned:${i}`, phone, 'returned', 'RTRN',
        '', null, workerId, now, now, now).changes;
    db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(PHONE_RELIABILITY_TEST_20261227_KEY, JSON.stringify({
        phone, delivered: result.delivered, returned: result.returned,
        inserted: result.inserted, at: now }));
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ } throw e; }
  if (result.inserted) db.__phoneReliabilityTest20261227Changed = result.inserted;
  return result;
}

export const nowIso = () => new Date().toISOString();

export function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}
export function setSetting(db, key, value) {
  db.prepare(`INSERT INTO settings(key, value) VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, String(value ?? ''));
}

export function actorSnapshot(actor) {
  if (actor && typeof actor === 'object') {
    const code = actor.personCode || actor.person_code || actor.worker_code || '';
    const name = String(actor.fullName || actor.full_name || '').trim()
      || (actor.id ? `حساب بلا اسم كامل${code ? ' (' + code + ')' : ''}` : String(actor.username || 'النظام'));
    return { id: actor.id || null, code, name, username: actor.username || '' };
  }
  const label = String(actor || '');
  return { id: null, code: '', name: label, username: label };
}
export function addEvent(db, orderId, { type, from = '', to = '', source = '', actor = '', note = '' }) {
  const a = actorSnapshot(actor);
  db.prepare(`INSERT INTO order_events(order_id, type, from_value, to_value, source, actor, actor_id, actor_code, actor_name, actor_username, note, created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(orderId, type, from, to, source, a.name, a.id, a.code, a.name, a.username, note, nowIso());
}


// عدّاد إصدار قاعدة البيانات: يُزاد عند كل تعديل فعلي، ويُقارن بنسخة Turso
// حتى لا تكتب نسخة خادم قديمة فوق بيانات أحدث حفظتها نسخة أخرى.
export function getDbVersion(db) {
  try {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").get();
    if (!table) return 0;
    const row = db.prepare("SELECT value FROM settings WHERE key='dbVersion'").get();
    const version = Number(row?.value || 0);
    return Number.isSafeInteger(version) && version > 0 ? version : 0;
  } catch { return 0; }
}
export function ensureDbVersion(db, version = 0) {
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
  const current = getDbVersion(db);
  const next = Math.max(current, Number(version) || 0);
  if (!db.prepare("SELECT value FROM settings WHERE key='dbVersion'").get() || next !== current) {
    setSetting(db, 'dbVersion', String(next));
  }
  return next;
}
export function bumpDbVersion(db) {
  const next = getDbVersion(db) + 1;
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
  setSetting(db, 'dbVersion', String(next));
  return next;
}
export function totalChanges(db) {
  try { return Number(db.prepare('SELECT total_changes() AS n').get().n || 0); } catch { return 0; }
}

const normalizeRatioPhone = (value) => {
  let d = String(value ?? '')
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
    .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
    .trim().replace(/\.0+$/, '').replace(/\D/g, '');
  if (d.startsWith('00218')) d = d.slice(5);
  else if (d.startsWith('218') && d.length > 10) d = d.slice(3);
  d = d.replace(/^0+/, '');
  if (d.length === 9 && d.startsWith('9')) return '0' + d;
  return d;
};
export function aggregatePhoneRatios(db) {
  const byPhone = new Map();
  const add = (phone, outcome, count = 1) => {
    const normalized = normalizeRatioPhone(phone);
    if (!normalized || !['delivered', 'returned'].includes(outcome)) return;
    const row = byPhone.get(normalized)
      || { phone: normalized, delivered: 0, returned: 0 };
    row[outcome] += Math.max(0, Number(count) || 0);
    byPhone.set(normalized, row);
  };
  try {
    const seen = new Set();
    for (const r of db.prepare(`SELECT outcome_key, phone, outcome,
      shipment_code, order_id FROM phone_outcome_history`).all()) {
      const key = r.shipment_code ? `ship:${r.shipment_code}`
        : r.order_id ? `order:${r.order_id}` : String(r.outcome_key || '');
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      add(r.phone, r.outcome);
    }
  } catch { /* جدول النسب غير موجود في مخطط أقدم */ }
  if (!byPhone.size) {
    try {
      for (const r of db.prepare(
        'SELECT phone, delivered, returned FROM phone_profiles').all()) {
        add(r.phone, 'delivered', r.delivered);
        add(r.phone, 'returned', r.returned);
      }
    } catch { /* لا ملفات هاتف */ }
  }
  return [...byPhone.values()]
    .filter((r) => r.delivered + r.returned > 0)
    .sort((a, b) => a.phone.localeCompare(b.phone));
}
export function restorePhoneRatios(db, ratios, { source = 'preserved', transaction = true } = {}) {
  const now = new Date().toISOString();
  db.exec(`CREATE TABLE IF NOT EXISTS phone_outcome_history (
    outcome_key TEXT PRIMARY KEY, phone TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL, status_code TEXT NOT NULL DEFAULT '',
    shipment_code TEXT NOT NULL DEFAULT '', order_id INTEGER,
    attributed_worker_id INTEGER, event_at TEXT,
    recorded_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS phone_profiles (
    phone TEXT PRIMARY KEY, names TEXT NOT NULL DEFAULT '[]',
    total_orders INTEGER NOT NULL DEFAULT 0,
    delivered INTEGER NOT NULL DEFAULT 0, returned INTEGER NOT NULL DEFAULT 0,
    cancelled INTEGER NOT NULL DEFAULT 0, confirmed INTEGER NOT NULL DEFAULT 0,
    delivery_rate REAL, flag TEXT NOT NULL DEFAULT '',
    duplicates TEXT NOT NULL DEFAULT '[]', history TEXT NOT NULL DEFAULT '[]',
    last_order_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)`);
  let phones = 0, outcomes = 0;
  if (transaction) db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM phone_outcome_history');
    db.exec('DELETE FROM phone_profiles');
    const insertOutcome = db.prepare(`INSERT INTO phone_outcome_history
      (outcome_key, phone, outcome, status_code, shipment_code, order_id,
       attributed_worker_id, event_at, recorded_at, updated_at)
      VALUES (?, ?, ?, ?, '', NULL, NULL, NULL, ?, ?)`);
    const insertProfile = db.prepare(`INSERT INTO phone_profiles
      (phone, names, total_orders, delivered, returned, cancelled, confirmed,
       delivery_rate, flag, duplicates, history, last_order_at, updated_at)
      VALUES (?, '[]', ?, ?, ?, 0, 0, ?, ?, '[]', '[]', '', ?)`);
    for (const ratio of ratios || []) {
      const phone = normalizeRatioPhone(ratio?.phone);
      const delivered = Math.max(0, Math.floor(Number(ratio?.delivered) || 0));
      const returned = Math.max(0, Math.floor(Number(ratio?.returned) || 0));
      if (!phone || delivered + returned === 0) continue;
      phones++;
      for (let i = 1; i <= delivered; i++) {
        insertOutcome.run(`ratio:${phone}:delivered:${i}`, phone,
          'delivered', 'DTR', now, now);
        outcomes++;
      }
      for (let i = 1; i <= returned; i++) {
        insertOutcome.run(`ratio:${phone}:returned:${i}`, phone,
          'returned', 'RTRN', now, now);
        outcomes++;
      }
      const decided = delivered + returned;
      const rate = decided ? Math.round((delivered / decided) * 100) : null;
      const flag = returned >= 2 && rate !== null && rate < 50 ? 'غير موثوق'
        : delivered >= 3 && rate !== null && rate >= 80 ? 'وفي' : '';
      insertProfile.run(phone, decided, delivered, returned, rate, flag, now);
    }
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
    db.prepare(`INSERT INTO settings(key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(PHONE_RATIOS_PRESERVED_20261230_KEY,
        JSON.stringify({ source, phones, outcomes, at: now }));
    if (transaction) db.exec('COMMIT');
  } catch (e) {
    if (transaction) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ } }
    throw e;
  }
  return { phones, outcomes };
}

// تصفير كل صفوف كل الجداول مع بقاء المخطط حرفيًا. لا DROP لأي جدول
// أو فهرس؛ محفزات منع حذف السحبات تُرفع داخل المعاملة وحدها ثم
// تُعاد قبل الالتزام، والمعرفات التلقائية ترجع للصفر. الباقي
// المقصود: صف مساحة أصلية فارغ (هيكل التقسيم) وعلامات تقنية في
// settings تمنع إعادة التصفير/البذور القديمة، وإصدار قاعدة أعلى
// من السابق حتى لا تستعيد مزامنة Turso جيلًا قديمًا فوق الفراغ.
export function wipeAllPlatformData(db, { version = 0 } = {}) {
  const quote = (name) => `"${String(name).replaceAll('"', '""')}"`;
  const tables = db.prepare(`SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all().map((r) => r.name);
  const tableSet = new Set(tables);
  const countRows = () => Object.fromEntries(tables.map((table) => [
    table,
    Number(db.prepare(`SELECT COUNT(*) AS n FROM ${quote(table)}`).get().n || 0),
  ]));
  const before = countRows();
  const phoneRatios = aggregatePhoneRatios(db);
  const deletedRows = Object.values(before).reduce((sum, n) => sum + n, 0);
  const nextVersion = Math.max(getDbVersion(db), Number(version) || 0) + 1;
  const now = new Date().toISOString();
  const deleteTriggers = [
    ['trg_payouts_no_delete', 'payouts',
      `CREATE TRIGGER trg_payouts_no_delete
        BEFORE DELETE ON payouts
        BEGIN SELECT RAISE(ABORT, 'حذف السحبات ممنوع: السحبات محفوظة في قاعدة البيانات ولا تُحذف'); END`],
    ['trg_payout_shipments_no_delete', 'payout_shipments',
      `CREATE TRIGGER trg_payout_shipments_no_delete
        BEFORE DELETE ON payout_shipments
        BEGIN SELECT RAISE(ABORT, 'حذف تفاصيل السحبات ممنوع'); END`],
    ['trg_company_paid_no_delete', 'company_paid_shipments',
      `CREATE TRIGGER trg_company_paid_no_delete
        BEFORE DELETE ON company_paid_shipments
        BEGIN SELECT RAISE(ABORT, 'حذف شحنات السحبات المدفوعة ممنوع'); END`],
  ].filter(([, table]) => tableSet.has(table));

  db.exec('PRAGMA secure_delete = ON');
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [trigger] of deleteTriggers) {
        db.exec(`DROP TRIGGER IF EXISTS ${quote(trigger)}`);
      }
      for (const table of tables) db.exec(`DELETE FROM ${quote(table)}`);
      try { db.exec('DELETE FROM sqlite_sequence'); } catch { /* لا معرفات تلقائية */ }

      if (tableSet.has('workspaces')) {
        db.prepare(`INSERT INTO workspaces
          (id, owner_username, db_blob, created_at, updated_at)
          VALUES (1, '', NULL, ?, ?)`).run(now, now);
      }
      if (tableSet.has('settings')) {
        const markers = {
          [FULL_WIPE_20261230_KEY]: now,
          dbVersion: String(nextVersion),
          // بذور/ترحيلات قديمة منجزة: لا تعبئة متجر ولا تجربة هاتف
          // ولا إعادة أي تصفير/تنظيف مؤرخ بعد دخول بيانات جديدة.
          storeSeededLibya: '1',
          phoneReliabilityTestSeed20261227: '1',
          channelBaselineBackfill420: now,
          repairConfirmedAtBackfill20261226v295: '1',
          repairUploadedDate20261227: '1',
          deleteOrders20261219b: '1',
          wipeForChannels20261219: '1',
          revertOneConfirmed20261216: '1',
          migrateConfirmed20261216: '1',
          clearLegacyProductField20261219: '1',
          wipeOrdersRealWork20261219b: '1',
          wipeOrdersRealWork20261219c: '1',
          wipeOrdersAndCompany20261223: '1',
          clearDeletedOrdersTombstones20261223: '1',
          dedupeDuplicateOrders20261224: '{"deleted":0,"fullWipe":true}',
          restorePhone913260203ToTable_20261224_v6: '{"fullWipe":true}',
          fixTodayCounts20261224_26incoming1confirmed: '{"fullWipe":true}',
          forceRefreshAllAccounts20261224:
            JSON.stringify({ id: '2026-12-30-full-wipe-v467', issuedAt: now }),
          annoncesBadgePurge20261227: '1',
          notifDupPurge20261227: '1',
          notifOrderStatusPurge390: '1',
          notifEqualDeleteRead389: '1',
          notifRealOnlyPurge392: '1',
          notifGroupFixedKeyPurge420: '1',
          companyPayoutBackfill20261220: now,
        };
        const insertMarker = db.prepare(
          'INSERT INTO settings(key, value) VALUES (?, ?)');
        for (const [key, value] of Object.entries(markers)) {
          insertMarker.run(key, value);
        }
      }
      const restoredRatios = restorePhoneRatios(db, phoneRatios,
        { source: 'pre-wipe-db', transaction: false });
      void restoredRatios;
      for (const [, , sql] of deleteTriggers) db.exec(sql);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ }
      throw e;
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }

  // إعادة بناء الملف تمحو صفحات البيانات المحذوفة من القرص، لا
  // تتركها في freelist/WAL. المخطط والعلامات وحدها تبقى.
  try { db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get(); } catch { /* */ }
  db.exec('VACUUM');
  try { db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get(); } catch { /* */ }

  const after = countRows();
  const unexpected = Object.entries(after)
    .filter(([table, n]) => n !== 0 && !['settings', 'workspaces',
      'phone_outcome_history', 'phone_profiles'].includes(table));
  if (unexpected.length) {
    throw new Error(`بقيت صفوف بعد التصفير: ${unexpected.map(([t, n]) => `${t}=${n}`).join(', ')}`);
  }
  if (tableSet.has('workspaces') && after.workspaces !== 1) {
    throw new Error('هيكل المساحة الأصلية الفارغة لم يثبت بعد التصفير');
  }
  const integrity = db.prepare('PRAGMA integrity_check').all()
    .map((r) => Object.values(r)[0]);
  if (!integrity.length || integrity.some((v) => v !== 'ok')) {
    throw new Error(`فحص سلامة القاعدة بعد التصفير فشل: ${integrity.join('; ')}`);
  }
  return {
    tables: tables.length,
    deletedRows,
    version: nextVersion,
    remaining: {
      settings: after.settings || 0,
      workspaces: after.workspaces || 0,
      phoneOutcomeHistory: after.phone_outcome_history || 0,
      phoneProfiles: after.phone_profiles || 0,
    },
    preservedPhoneRatios: {
      phones: phoneRatios.length,
      outcomes: phoneRatios.reduce((sum, r) => sum + r.delivered + r.returned, 0),
    },
    counts: after,
  };
}
