// v409 ميلود: تاب «المتجر» — واجهة تحكم ثانية للمتجر الإلكتروني
// داخل KORVEX، بنفس ستايل المنصة. كل مساحة بزنس لها متجرها
// وفئاتها ومنتجاتها وإعداداتها في قاعدتها وحدها. مساحة ميلود
// (1) تُزرع مرة واحدة بمنتجات libya-store حرفيًا (19 منتجًا
// بصورها وأسعارها ووصفها، بلا رابط Apps Script القديم)؛
// والمستخدم الجديد يبدأ بمتجر فارغ قابل للإعداد.
import seedProducts from './store-seed.json' with { type: 'json' };
import canonicalZones from './canonical-zones.json' with { type: 'json' };

export const STORE_SETTING_KEYS = [
  'storeName', 'storeDescription', 'storeTagline', 'storeLogo',
  'storeFavicon', 'storeMetaTitle', 'storeMetaDescription',
  'storeMetaImage', 'storePrimaryColor', 'storeAnnouncement',
  'storeHeroText', 'storeSheetUrl',
  'storeDeliveryHome', 'storeDeliveryOffice',
  // v424: القالب، الحماية، البكسل — كلها في قاعدة بيانات اليوزر
  'storeTemplate',
  'storeProtectPhone', 'storeProtectCooldown', 'storeProtectDoubleSubmit',
  'storeProtectHoneypot', 'storeProtectDuplicate',
  'storeMetaPixelId', 'storeTiktokPixelId', 'storeSheetDisabled',
];
export const STORE_TEMPLATES = ['general', 'sport', 'clothing', 'supplements'];
export const STORE_PROTECTION_KEYS = [
  'storeProtectPhone', 'storeProtectCooldown', 'storeProtectDoubleSubmit',
  'storeProtectHoneypot', 'storeProtectDuplicate',
];

const storeEnsuredFor = new WeakSet();
export function ensureStoreTables(db) {
  if (storeEnsuredFor.has(db)) return;
  db.exec(`CREATE TABLE IF NOT EXISTS store_categories(
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS store_products(
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL, slug TEXT DEFAULT '', category_id INTEGER,
    category_name TEXT DEFAULT '', price REAL NOT NULL DEFAULT 0,
    hashprice REAL, delevery REAL, clr TEXT DEFAULT '[]',
    size TEXT DEFAULT '[]', desc_image TEXT DEFAULT '',
    thumb_image TEXT DEFAULT '', description TEXT DEFAULT '',
    badge TEXT DEFAULT '', featured INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
    cross_sell INTEGER NOT NULL DEFAULT 0, cross_sell_code TEXT DEFAULT '',
    phone TEXT DEFAULT '', created_at TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS store_product_images(
    id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'gallery', sort_order INTEGER NOT NULL DEFAULT 0,
    image TEXT NOT NULL, created_at TEXT);
  CREATE TABLE IF NOT EXISTS store_zone_fees(
    zone_id INTEGER PRIMARY KEY, fee REAL NOT NULL, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS store_orders(
    id INTEGER PRIMARY KEY AUTOINCREMENT, product_code TEXT DEFAULT '',
    product_name TEXT DEFAULT '', customer_name TEXT DEFAULT '',
    phone TEXT DEFAULT '', wilaya TEXT DEFAULT '', commune TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1, variant TEXT DEFAULT '',
    color TEXT DEFAULT '', size TEXT DEFAULT '',
    delivery_method TEXT DEFAULT 'home', bundle_label TEXT DEFAULT '',
    cross_sell_name TEXT DEFAULT '', price REAL NOT NULL DEFAULT 0,
    delevery REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
    sheet_status TEXT DEFAULT '', created_at TEXT);
  CREATE TABLE IF NOT EXISTS store_order_guard(
    phone_key TEXT NOT NULL, product_code TEXT NOT NULL,
    claimed_at TEXT NOT NULL, route TEXT DEFAULT '', order_id INTEGER,
    PRIMARY KEY(phone_key, product_code));`);
  // v422: أعمدة الباندل على قواعد موجودة بلا مساس بالبيانات.
  const cols = new Set(db.prepare('PRAGMA table_info(store_products)').all().map((c) => c.name));
  for (const [name, ddl] of [
    ['bundle_enabled', 'INTEGER NOT NULL DEFAULT 0'],
    ['bundle_name', "TEXT DEFAULT ''"],
    ['bundle_quantity', 'INTEGER NOT NULL DEFAULT 0'],
    ['bundle_notes', "TEXT DEFAULT ''"],
    ['bundle_price', 'REAL'],
  ]) if (!cols.has(name)) db.exec(`ALTER TABLE store_products ADD COLUMN ${name} ${ddl}`);
  storeEnsuredFor.add(db);
}

const now = () => new Date().toISOString();
function inTransaction(db, fn) {
  db.exec('BEGIN');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ } throw e; }
}

export function seedStoreIfOwner(db, workspaceId, getSetting, setSetting) {
  ensureStoreTables(db);
  if (Number(workspaceId) !== 1) return false;
  // v467: بعد تصفير ميلود الكامل يبدأ المتجر فارغًا؛ لا تعود
  // منتجات libya-store المزروعة قديمًا من تلقاء نفسها.
  if (getSetting(db, 'fullWipe20261230v467')) return false;
  if (getSetting(db, 'storeSeededLibya') === '1') return false;
  const count = db.prepare('SELECT COUNT(*) AS n FROM store_products').get().n;
  if (count > 0) { setSetting(db, 'storeSeededLibya', '1'); return false; }
  return inTransaction(db, () => {
  const catIds = new Map();
  const insCat = db.prepare(`INSERT INTO store_categories(name, sort_order, active, created_at, updated_at)
    VALUES(?,?,1,?,?)`);
  const insProd = db.prepare(`INSERT INTO store_products(code, name, slug, category_id,
    category_name, price, hashprice, delevery, clr, size, desc_image, thumb_image,
    description, badge, featured, active, sort_order, cross_sell, cross_sell_code,
    phone, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let sort = 0;
  for (const p of seedProducts) {
    const catName = String(p.category || '').trim();
    if (catName && !catIds.has(catName)) {
      catIds.set(catName, Number(insCat.run(catName, catIds.size, now(), now()).lastInsertRowid));
    }
    insProd.run(String(p.id), String(p.name || ''), String(p.slug || ''),
      catName ? catIds.get(catName) : null, catName,
      Number(p.price) || 0,
      p.hashprice === '' || p.hashprice == null ? null : Number(p.hashprice),
      p.delevery === '' || p.delevery == null ? null : Number(p.delevery),
      JSON.stringify(Array.isArray(p.clr) ? p.clr : []),
      JSON.stringify(Array.isArray(p.size) ? p.size : []),
      String(p.descImag1 || ''), String(p.themImg || ''),
      String(p.description || ''), String(p.badge || ''),
      p.featured ? 1 : 0, 1, sort++,
      p.crossSell ? 1 : 0, String(p.crossSellId || ''),
      String(p.phone || ''), now(), now());
  }
  if (!getSetting(db, 'storeName')) setSetting(db, 'storeName', 'المتجر الليبي');
  setSetting(db, 'storeSeededLibya', '1');
  return true;
  });
}

export function storeSettings(db, getSetting) {
  const out = {};
  for (const k of STORE_SETTING_KEYS) out[k] = getSetting(db, k, '') || '';
  if (!out.storeName) out.storeName = 'متجري';
  // v423: اسم المتجر ووصفه هما الميتا داتا نفسها، بلا حقول مكررة.
  if (!out.storeDescription) out.storeDescription = out.storeMetaDescription || '';
  out.storeMetaTitle = out.storeName;
  out.storeMetaDescription = out.storeDescription;
  if (!out.storePrimaryColor) out.storePrimaryColor = '#B96C20';
  if (!out.storeDeliveryHome) out.storeDeliveryHome = '1';
  if (!out.storeDeliveryOffice) out.storeDeliveryOffice = '0';
  if (!STORE_TEMPLATES.includes(out.storeTemplate)) out.storeTemplate = 'general';
  for (const k of STORE_PROTECTION_KEYS) {
    if (!out[k]) out[k] = '1'; // v431: كل الحماية مفعلة افتراضيًا ومنها منع التكرار
  }
  return out;
}

const parseArr = (v) => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
export const storeProductRow = (r, images = [], descriptionImages = []) => {
  if (!r) return r;
  const gallery = images.length ? images : [r.thumb_image].filter(Boolean);
  const descImgs = descriptionImages.length ? descriptionImages : [r.desc_image].filter(Boolean);
  const price = Number(r.price) || 0;
  const bundleQty = Number(r.bundle_quantity) || 0;
  const bundlePrice = r.bundle_price == null ? null : Number(r.bundle_price);
  const bundleRegular = bundleQty > 0 ? price * bundleQty : 0;
  const bundleDiscount = bundlePrice != null && bundleRegular > bundlePrice
    ? bundleRegular - bundlePrice : 0;
  return {
    id: r.id, code: r.code, name: r.name, slug: r.slug || '',
    categoryId: r.category_id, category: r.category_name || '',
    price,
    hashprice: r.hashprice == null ? null : Number(r.hashprice),
    delevery: r.delevery == null ? null : Number(r.delevery),
    clr: parseArr(r.clr), size: parseArr(r.size),
    images: gallery, descriptionImages: descImgs,
    descImage: descImgs[0] || '', thumbImage: gallery[0] || '',
    description: r.description || '', badge: r.badge || '',
    featured: !!r.featured, active: !!r.active,
    sortOrder: Number(r.sort_order) || 0,
    crossSell: !!r.cross_sell, crossSellCode: r.cross_sell_code || '',
    bundleEnabled: !!r.bundle_enabled, bundleName: r.bundle_name || '',
    bundleQuantity: bundleQty, bundleNotes: r.bundle_notes || '',
    bundlePrice, bundleRegular, bundleDiscount,
    bundleDiscountPercent: bundleRegular > 0
      ? Math.round((bundleDiscount / bundleRegular) * 100) : 0,
    phone: r.phone || '',
  };
};

function productImages(db, productIds) {
  const gallery = new Map(), desc = new Map();
  if (!productIds.length) return { gallery, desc };
  const rows = db.prepare(`SELECT product_id, kind, image FROM store_product_images
    WHERE product_id IN (${productIds.map(() => '?').join(',')})
    ORDER BY kind, sort_order, id`).all(...productIds);
  for (const row of rows) {
    const map = row.kind === 'description' ? desc : gallery;
    if (!map.has(row.product_id)) map.set(row.product_id, []);
    map.get(row.product_id).push(row.image);
  }
  return { gallery, desc };
}

export function storeData(db, getSetting, { publicOnly = false } = {}) {
  ensureStoreTables(db);
  const categories = db.prepare(`SELECT * FROM store_categories
    ${publicOnly ? 'WHERE active=1' : ''} ORDER BY sort_order, id`).all()
    .map((c) => ({ id: c.id, name: c.name, sortOrder: Number(c.sort_order) || 0, active: !!c.active }));
  const rows = db.prepare(`SELECT * FROM store_products
    ${publicOnly ? 'WHERE active=1' : ''} ORDER BY sort_order, id`).all();
  const imgs = productImages(db, rows.map((r) => r.id));
  const products = rows.map((r) => storeProductRow(r,
    imgs.gallery.get(r.id) || [], imgs.desc.get(r.id) || []));
  const settings = storeSettings(db, getSetting);
  // v433: رابط الشيت وإعدادات داخلية لا تخرج في رد المتجر العام.
  if (publicOnly) {
    delete settings.storeSheetUrl;
    delete settings.storeSheetDisabled;
  }
  return { settings, categories, products, zoneFees: storeZoneFees(db) };
}

const cleanList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[-,،\n]/))
  .map((x) => String(x).trim()).filter(Boolean).slice(0, 50);
const cleanImages = (v, fallback = '') => {
  const list = Array.isArray(v) ? v : (fallback ? [fallback] : []);
  const out = list.map((x) => String(x || '').trim())
    .filter((x) => /^https?:\/\//.test(x)
      || /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(x))
    .slice(0, 8);
  if (out.reduce((n, x) => n + x.length, 0) > 2_200_000) {
    throw Object.assign(new Error('الصور كبيرة جدًا، قلّل عددها أو حجمها'), { status: 413 });
  }
  return out;
};
// وصف مثل الوورد: وسوم تنسيق آمنة فقط، بلا سكربت ولا أحداث ولا روابط خطرة.
const cleanDescription = (v) => String(v || '').slice(0, 20000)
  .replace(/<\s*(script|iframe|object|embed|form|link|meta|style)[\s\S]*?(<\/\s*\1\s*>|$)/gi, '')
  .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/(href|src)\s*=\s*("javascript:[^"]*"|'javascript:[^']*')/gi, '$1="#"');
const numOrNull = (v) => (v === '' || v == null ? null
  : (Number.isFinite(Number(v)) ? Number(v) : null));

export function saveStoreProduct(db, body, id = null) {
  ensureStoreTables(db);
  const existing = id
    ? db.prepare('SELECT * FROM store_products WHERE id=?').get(id) : null;
  if (id && !existing) {
    throw Object.assign(new Error('المنتج غير موجود'), { status: 404 });
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k)
    && body[k] !== undefined;
  const name = String(has('name') ? body.name : existing?.name || '').trim();
  if (!name) throw Object.assign(new Error('اسم المنتج مطلوب'), { status: 400 });
  const price = Number(has('price') ? body.price : existing?.price);
  if (!Number.isFinite(price) || price < 0) {
    throw Object.assign(new Error('سعر المنتج غير صالح'), { status: 400 });
  }
  let code = String(has('code') ? body.code : existing?.code || '').trim();
  if (!code && existing) code = existing.code;
  if (!code) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM store_products').get().n;
    code = `p-${Date.now().toString(36)}${n}`;
  }
  const existingImages = existing ? productImages(db, [existing.id]) : null;
  const images = has('images') || has('thumbImage')
    ? cleanImages(body.images, body.thumbImage)
    : (existingImages?.gallery.get(existing.id) || [existing?.thumb_image].filter(Boolean));
  const descriptionImages = has('descriptionImages') || has('descImage')
    ? cleanImages(body.descriptionImages, body.descImage)
    : (existingImages?.desc.get(existing.id) || [existing?.desc_image].filter(Boolean));
  const bundleEnabled = has('bundleEnabled') ? !!body.bundleEnabled : !!existing?.bundle_enabled;
  const bundleQuantity = bundleEnabled
    ? Math.floor(Number(has('bundleQuantity') ? body.bundleQuantity : existing?.bundle_quantity) || 0) : 0;
  const bundlePrice = bundleEnabled
    ? numOrNull(has('bundlePrice') ? body.bundlePrice : existing?.bundle_price) : null;
  if (bundleEnabled && (bundleQuantity < 2 || bundlePrice == null || bundlePrice < 0)) {
    throw Object.assign(new Error('عرض الباندل يحتاج كمية قطعتين فأكثر وسعرًا نهائيًا صحيحًا'), { status: 400 });
  }
  const crossSellCode = String(has('crossSellCode') ? body.crossSellCode
    : existing?.cross_sell_code || '').trim();
  const crossSell = (has('crossSell') ? !!body.crossSell : !!existing?.cross_sell)
    && !!crossSellCode;
  // v465 ميلود: كروس سيل لا يعمل والطلب يمر مباشرة — الربط بهدف
  // مخفي/محذوف/نفسه كان يُقبل بصمت ثم لا يجده الزبون في البيانات
  // العامة فلا بوب أب. الهدف يجب أن يوجد وظاهرًا، وإلا خطأ واضح.
  if ((has('crossSell') ? !!body.crossSell : !!existing?.cross_sell)) {
    if (!crossSellCode) throw Object.assign(
      new Error('اختر المنتج الإضافي للكروس سيل أولًا'), { status: 400 });
    if (crossSellCode === code) throw Object.assign(
      new Error('المنتج الإضافي لا يكون المنتج نفسه'), { status: 400 });
    const target = db.prepare(
      'SELECT active FROM store_products WHERE code=?').get(crossSellCode);
    if (!target) throw Object.assign(
      new Error('المنتج الإضافي للكروس سيل غير موجود — اختر منتجًا آخر'), { status: 400 });
    if (!target.active) throw Object.assign(
      new Error('المنتج الإضافي للكروس سيل مخفي عن الزبائن — أظهره أولًا ثم اربطه'), { status: 400 });
  }
  const categoryId = has('categoryId')
    ? (body.categoryId ? Number(body.categoryId) : null)
    : (existing?.category_id ?? null);
  const cat = categoryId
    ? db.prepare('SELECT name FROM store_categories WHERE id=?').get(categoryId) : null;
  const vals = [code, name,
    String(has('slug') ? body.slug : existing?.slug || '').trim(), categoryId,
    cat?.name || String(has('category') ? body.category : existing?.category_name || '').trim(), price,
    has('hashprice') ? numOrNull(body.hashprice) : (existing?.hashprice ?? null),
    existing?.delevery ?? null, // سعر التوصيل ليس من حفظ المنتج (عقد v422): يُتجاهل من الجسم ويُحفظ المخزّن
    JSON.stringify(has('clr') ? cleanList(body.clr) : parseArr(existing?.clr)),
    JSON.stringify(has('size') ? cleanList(body.size) : parseArr(existing?.size)),
    descriptionImages[0] || '', images[0] || '',
    cleanDescription(has('description') ? body.description : existing?.description || ''),
    String(has('badge') ? body.badge : existing?.badge || '').trim(),
    (has('featured') ? body.featured : existing?.featured) ? 1 : 0,
    (has('active') ? body.active !== false : existing ? !!existing.active : true) ? 1 : 0,
    has('sortOrder') ? Number(body.sortOrder) || 0 : Number(existing?.sort_order) || 0,
    crossSell ? 1 : 0,
    crossSell ? crossSellCode : '',
    String(has('phone') ? body.phone : existing?.phone || '').trim(),
    bundleEnabled ? 1 : 0,
    bundleEnabled ? String(has('bundleName') ? body.bundleName : existing?.bundle_name || '').trim() : '',
    bundleQuantity,
    bundleEnabled ? String(has('bundleNotes') ? body.bundleNotes : existing?.bundle_notes || '').trim() : '',
    bundlePrice];
  try {
    return inTransaction(db, () => {
    if (id) {
      const info = db.prepare(`UPDATE store_products SET code=?, name=?, slug=?,
        category_id=?, category_name=?, price=?, hashprice=?, delevery=?, clr=?,
        size=?, desc_image=?, thumb_image=?, description=?, badge=?, featured=?,
        active=?, sort_order=?, cross_sell=?, cross_sell_code=?, phone=?,
        bundle_enabled=?, bundle_name=?, bundle_quantity=?, bundle_notes=?,
        bundle_price=?, updated_at=? WHERE id=?`).run(...vals, now(), id);
      if (!info.changes) throw Object.assign(new Error('المنتج غير موجود'), { status: 404 });
      // v465: تغيير كود منتج يتبعه ربط الكروس سيل المشير إليه،
      // وإلا صار الربط معلّقًا لا يجده المتجر أبدًا.
      if (existing.code !== code) db.prepare(
        'UPDATE store_products SET cross_sell_code=? WHERE cross_sell_code=?')
        .run(code, existing.code);
      saveProductImages(db, id, images, descriptionImages);
      return storeProductRow(db.prepare('SELECT * FROM store_products WHERE id=?').get(id),
        images, descriptionImages);
    }
    const info = db.prepare(`INSERT INTO store_products(code, name, slug, category_id,
      category_name, price, hashprice, delevery, clr, size, desc_image, thumb_image,
      description, badge, featured, active, sort_order, cross_sell, cross_sell_code,
      phone, bundle_enabled, bundle_name, bundle_quantity, bundle_notes,
      bundle_price, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(...vals, now(), now());
    const newId = Number(info.lastInsertRowid);
    saveProductImages(db, newId, images, descriptionImages);
    return storeProductRow(db.prepare('SELECT * FROM store_products WHERE id=?').get(newId),
      images, descriptionImages);
    });
  } catch (e) {
    if (/UNIQUE/.test(String(e.message))) {
      throw Object.assign(new Error('كود المنتج مستعمل لمنتج آخر'), { status: 409 });
    }
    throw e;
  }
}

function saveProductImages(db, productId, images, descriptionImages) {
  db.prepare('DELETE FROM store_product_images WHERE product_id=?').run(productId);
  const ins = db.prepare(`INSERT INTO store_product_images(product_id, kind,
    sort_order, image, created_at) VALUES(?,?,?,?,?)`);
  images.forEach((image, i) => ins.run(productId, 'gallery', i, image, now()));
  descriptionImages.forEach((image, i) => ins.run(productId, 'description', i, image, now()));
}

export function storeZoneFees(db) {
  ensureStoreTables(db);
  const out = {};
  for (const r of db.prepare('SELECT zone_id, fee FROM store_zone_fees').all()) {
    out[r.zone_id] = Number(r.fee);
  }
  return out;
}

export function saveStoreShipping(db, body, setSetting) {
  ensureStoreTables(db);
  const home = !!body.deliveryHome, office = !!body.deliveryOffice;
  if (!home && !office) {
    throw Object.assign(new Error('فعّل التوصيل للمنزل أو للمكتب على الأقل'), { status: 400 });
  }
  const fees = Array.isArray(body.fees) ? body.fees : [];
  for (const f of fees) {
    const zoneId = Math.floor(Number(f.zoneId)), fee = Number(f.fee);
    if (!zoneId || !Number.isFinite(fee) || fee < 0 || fee > 10000) {
      throw Object.assign(new Error('سعر توصيل غير صالح لإحدى المناطق'), { status: 400 });
    }
  }
  return inTransaction(db, () => {
  const up = db.prepare(`INSERT INTO store_zone_fees(zone_id, fee, updated_at)
    VALUES(?,?,?) ON CONFLICT(zone_id) DO UPDATE SET fee=excluded.fee,
    updated_at=excluded.updated_at`);
  const del = db.prepare('DELETE FROM store_zone_fees WHERE zone_id=?');
  const zoneDefaults = new Map((canonicalZones.libya?.zones || [])
    .map((z) => [z.canonicalId, z]));
  for (const f of fees) {
    const zoneId = Math.floor(Number(f.zoneId)), fee = Number(f.fee);
    if (!zoneId || !Number.isFinite(fee) || fee < 0 || fee > 10000) {
      throw Object.assign(new Error('سعر توصيل غير صالح لإحدى المناطق'), { status: 400 });
    }
    // v433: حفظ بلا تغيير لا يسطّح أسعار الفرعيات المختلفة؛ سعر
    // يساوي افتراضي المنطقة يمسح التجاوز فيبقى كل فرعي بسعره.
    const zone = zoneDefaults.get(zoneId);
    const subFees = new Set((zone?.subzones || []).map((sz) => Number(sz.currentFee)));
    if (zone && subFees.size > 1 && fee === Number(zone.subzones[0]?.currentFee)) {
      del.run(zoneId);
    } else up.run(zoneId, fee, now());
  }
  setSetting(db, 'storeDeliveryHome', home ? '1' : '0');
  setSetting(db, 'storeDeliveryOffice', office ? '1' : '0');
  return storeZoneFees(db);
  });
}
