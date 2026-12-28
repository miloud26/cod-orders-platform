// v409 ميلود: تاب «المتجر» — واجهة تحكم ثانية للمتجر الإلكتروني
// داخل KORVEX، بنفس ستايل المنصة. كل مساحة بزنس لها متجرها
// وفئاتها ومنتجاتها وإعداداتها في قاعدتها وحدها. مساحة ميلود
// (1) تُزرع مرة واحدة بمنتجات libya-store حرفيًا (19 منتجًا
// بصورها وأسعارها ووصفها، بلا رابط Apps Script القديم)؛
// والمستخدم الجديد يبدأ بمتجر فارغ قابل للإعداد.
import seedProducts from './store-seed.json' with { type: 'json' };

export const STORE_SETTING_KEYS = [
  'storeName', 'storeTagline', 'storeLogo', 'storeMetaTitle',
  'storeMetaDescription', 'storeMetaImage', 'storeWhatsapp',
  'storePrimaryColor', 'storeAnnouncement', 'storeHeroTitle',
  'storeHeroText', 'storeSheetUrl',
];

export function ensureStoreTables(db) {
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
    phone TEXT DEFAULT '', created_at TEXT, updated_at TEXT);`);
}

const now = () => new Date().toISOString();

export function seedStoreIfOwner(db, workspaceId, getSetting, setSetting) {
  ensureStoreTables(db);
  if (Number(workspaceId) !== 1) return false;
  if (getSetting(db, 'storeSeededLibya') === '1') return false;
  const count = db.prepare('SELECT COUNT(*) AS n FROM store_products').get().n;
  if (count > 0) { setSetting(db, 'storeSeededLibya', '1'); return false; }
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
}

export function storeSettings(db, getSetting) {
  const out = {};
  for (const k of STORE_SETTING_KEYS) out[k] = getSetting(db, k, '') || '';
  if (!out.storeName) out.storeName = 'متجري';
  if (!out.storePrimaryColor) out.storePrimaryColor = '#B96C20';
  return out;
}

const parseArr = (v) => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
export const storeProductRow = (r) => r && ({
  id: r.id, code: r.code, name: r.name, slug: r.slug || '',
  categoryId: r.category_id, category: r.category_name || '',
  price: Number(r.price) || 0,
  hashprice: r.hashprice == null ? null : Number(r.hashprice),
  delevery: r.delevery == null ? null : Number(r.delevery),
  clr: parseArr(r.clr), size: parseArr(r.size),
  descImage: r.desc_image || '', thumbImage: r.thumb_image || '',
  description: r.description || '', badge: r.badge || '',
  featured: !!r.featured, active: !!r.active,
  sortOrder: Number(r.sort_order) || 0,
  crossSell: !!r.cross_sell, crossSellCode: r.cross_sell_code || '',
  phone: r.phone || '',
});

export function storeData(db, getSetting, { publicOnly = false } = {}) {
  ensureStoreTables(db);
  const categories = db.prepare(`SELECT * FROM store_categories
    ${publicOnly ? 'WHERE active=1' : ''} ORDER BY sort_order, id`).all()
    .map((c) => ({ id: c.id, name: c.name, sortOrder: Number(c.sort_order) || 0, active: !!c.active }));
  const products = db.prepare(`SELECT * FROM store_products
    ${publicOnly ? 'WHERE active=1' : ''} ORDER BY sort_order, id`).all().map(storeProductRow);
  return { settings: storeSettings(db, getSetting), categories, products };
}

const cleanList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,،\n]/))
  .map((x) => String(x).trim()).filter(Boolean).slice(0, 50);
const numOrNull = (v) => (v === '' || v == null ? null
  : (Number.isFinite(Number(v)) ? Number(v) : null));

export function saveStoreProduct(db, body, id = null) {
  ensureStoreTables(db);
  const name = String(body.name || '').trim();
  if (!name) throw Object.assign(new Error('اسم المنتج مطلوب'), { status: 400 });
  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0) {
    throw Object.assign(new Error('سعر المنتج غير صالح'), { status: 400 });
  }
  let code = String(body.code || '').trim();
  if (!code) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM store_products').get().n;
    code = `p-${Date.now().toString(36)}${n}`;
  }
  const categoryId = body.categoryId ? Number(body.categoryId) : null;
  const cat = categoryId
    ? db.prepare('SELECT name FROM store_categories WHERE id=?').get(categoryId) : null;
  const vals = [code, name, String(body.slug || '').trim(), categoryId,
    cat?.name || String(body.category || '').trim(), price,
    numOrNull(body.hashprice), numOrNull(body.delevery),
    JSON.stringify(cleanList(body.clr)), JSON.stringify(cleanList(body.size)),
    String(body.descImage || '').trim(), String(body.thumbImage || '').trim(),
    String(body.description || ''), String(body.badge || '').trim(),
    body.featured ? 1 : 0, body.active === false ? 0 : 1,
    Number(body.sortOrder) || 0, body.crossSell ? 1 : 0,
    String(body.crossSellCode || '').trim(), String(body.phone || '').trim()];
  try {
    if (id) {
      const info = db.prepare(`UPDATE store_products SET code=?, name=?, slug=?,
        category_id=?, category_name=?, price=?, hashprice=?, delevery=?, clr=?,
        size=?, desc_image=?, thumb_image=?, description=?, badge=?, featured=?,
        active=?, sort_order=?, cross_sell=?, cross_sell_code=?, phone=?,
        updated_at=? WHERE id=?`).run(...vals, now(), id);
      if (!info.changes) throw Object.assign(new Error('المنتج غير موجود'), { status: 404 });
      return storeProductRow(db.prepare('SELECT * FROM store_products WHERE id=?').get(id));
    }
    const info = db.prepare(`INSERT INTO store_products(code, name, slug, category_id,
      category_name, price, hashprice, delevery, clr, size, desc_image, thumb_image,
      description, badge, featured, active, sort_order, cross_sell, cross_sell_code,
      phone, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(...vals, now(), now());
    return storeProductRow(db.prepare('SELECT * FROM store_products WHERE id=?')
      .get(Number(info.lastInsertRowid)));
  } catch (e) {
    if (/UNIQUE/.test(String(e.message))) {
      throw Object.assign(new Error('كود المنتج مستعمل لمنتج آخر'), { status: 409 });
    }
    throw e;
  }
}
