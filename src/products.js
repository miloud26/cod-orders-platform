// قسم «المنتجات»: كل منتج مرتبط باسمه في الشيت (هو الاسم الظاهر في
// إحصائيات المنصة)، وكل متغير له اسم يعرفه به ميلود ومعرفه SKU/productId
// عند شركة التوصيل وسعر شرائه الخاص ومخزونه الخاص. الإحصائيات تُجمَّع على
// مستوى المنتج عبر كل معرفات متغيراته، مع تفصيل كل متغير تحتها. الاسم
// والمعرف يظهران في قسمي المنتجات والمخزون بطلب ميلود، وباقي الواجهات
// باسم المنتج من الشيت.
import { nowIso } from './db.js';
import { cleanCampaignNames, normCampaignName } from './meta-ads.js';

// «أسود/XL» في الشيت هي «أسود / XL» المسجلة نفسها: المسافات حول الشرطة
// لا تفرّق في المطابقة، والعرض يبقى بالاسم المسجل حرفيًا.
const normNameCache = new Map();
export const normName = (v) => {
  const key = String(v ?? '');
  let out = normNameCache.get(key);
  if (out === undefined) {
    out = key.trim().toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
    if (normNameCache.size > 4000) normNameCache.clear();
    normNameCache.set(key, out);
  }
  return out;
};
// وصف شحنة الشركة غالبًا «اسم المنتج × الكمية»: نأخذ الاسم وحده للمطابقة
export const baseDescription = (v) => normName(String(v ?? '').replace(/\s*[×x]\s*\d+.*$/i, ''));
// هوية SKU رقمية واحدة في كل مكان: 00123 و123 معرف واحد، فلا تُنسب
// شحنة لمتغير في العرض وتضيع عنه عند الرفع أو العكس.
export const normSku = (v) => String(v ?? '').trim().replace(/^0+(?=\d)/, '');

// أسماء المنتجات عند شركة التوصيل مقابل اسمها في الشيت: وصف الشحنة القديمة
// «عباية» أو «فيست» وحده لا يطابق اسم الشيت، وبدون هذا الربط لا تصل
// الشحنة لمنتجها ولا لمتغيراتها الفرعية المسجلة أصلًا.
const COMPANY_PRODUCT_ALIASES = {
  'أداة كويرات اللحم': ['أداة التكوير', 'التكوير', 'كويرات'],
  'حامل تجفيف الملابس': ['منشر الملابس', 'منشر ملابس', 'منشر', 'تجفيف'],
  'جيلي رجالي أنيق': ['فيست', 'جيلي'],
  'طقم ليبي ملكي': ['عباية', 'طقم عجل', 'ليبي ملكي'],
};
// v438 أرقام: أسماء المرادفات مطبّعة مرة واحدة لا مع كل شحنة
const COMPANY_ALIASES_NORM = Object.entries(COMPANY_PRODUCT_ALIASES)
  .map(([sheet, aliases]) => ({ sheet, names: [sheet, ...aliases].map(normName) }));
// مطابقة بالكلمات لا بالنص الحرفي: «عباية أسود 3» و«أسود/3» و«بني/XL»
// كلها تصل لمتغيرها المسجل «عباية أسود - 3»/«فيست غولف بني - XL» إن كانت
// وحيدة لا لبس فيها؛ «أسود» وحدها بين 1-4 أو «M» بين الألوان لبس فلا تُخمَّن.
export const normTokens = (v) => new Set(String(v ?? '').toLowerCase()
  .replace(/[ً-ٰٟ]/g, '').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[إأآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  .map((w) => w.replace(/^ال/, '')));
const tokensSubset = (a, b) => a.size > 0 && [...a].every((t) => b.has(t));
export function matchVariantByTokens(variants, text) {
  const tokens = normTokens(text);
  if (!tokens.size) return null;
  const rows = (variants || []).map((v) => ({ v, vt: normTokens(v.variant_name) }))
    .filter(({ vt }) => vt.size);
  const exact = rows.filter(({ vt }) => vt.size === tokens.size && tokensSubset(vt, tokens));
  if (exact.length === 1) return exact[0].v;
  if (exact.length > 1) return null;
  // وصف يحمل اسم المتغير كاملًا وكلمات زائدة (اسم المنتج مثلًا): الأطول
  // وحده يفوز، والتعادل بين اسمين مختلفين لبس
  const inside = rows.filter(({ vt }) => tokensSubset(vt, tokens))
    .sort((a, b) => b.vt.size - a.vt.size);
  if (inside.length) {
    if (inside[1] && inside[1].vt.size === inside[0].vt.size
      && normName(inside[1].v.variant_name) !== normName(inside[0].v.variant_name)) return null;
    return inside[0].v;
  }
  // مقاس/لون الشيت جزء من اسم المتغير («أسود/3»، «بني/XL»): وحيد فقط،
  // فإن تعدد («رصاصي/M» بين رصاصي ورصاصي فاتح) بقي لبسًا لا يُخمَّن
  const containing = rows.filter(({ vt }) => tokensSubset(tokens, vt));
  return containing.length === 1 ? containing[0].v : null;
}
// مقاس/لون الطلبية من كل مصدر محفوظ فعلًا: عمود Variant، اللون/المقاس في
// الملاحظات، وخلية H في صف الشيت الكامل المحفوظ (sheet_data) إن لم يُقرأ
// عمودها بعنوانه. القيمة الرقمية وحدها ليست متغيرًا فتُترك.
export function orderVariantText(order) {
  if (!order) return '';
  const direct = String(order.variant || '').trim();
  if (direct) return direct;
  for (const src of [order.notes, order.sheet_notes]) {
    const text = String(src || '');
    const color = (text.match(/اللون:\s*([^|،,]+)/) || [])[1]?.trim() || '';
    const size = (text.match(/المقاس:\s*([^|،,]+)/) || [])[1]?.trim() || '';
    if (color || size) return [color, size].filter(Boolean).join('/');
  }
  try {
    const cells = JSON.parse(order.sheet_data || '[]');
    if (Array.isArray(cells)) {
      for (const cell of cells) {
        const text = String(cell ?? '');
        const color = (text.match(/اللون:\s*([^|،,]+)/) || [])[1]?.trim() || '';
        const size = (text.match(/المقاس:\s*([^|،,]+)/) || [])[1]?.trim() || '';
        if (color || size) return [color, size].filter(Boolean).join('/');
      }
      const h = String(cells[7] ?? '').trim();
      if (h && !/^[\d\s.,/+-]+$/.test(h)) return h;
    }
  } catch { /* sheet_data غير صالح: لا معلومة منه */ }
  return '';
}

// سعر الشراء الفعّال لمعرف: سعر المتغير إن أُدخل يفوز، وإن تُرك فارغًا
// يأخذ سعر المنتج العام أمام اسم الشيت (يُدخل مرة واحدة إن كان ثابتًا لكل
// متغير). بلا الاثنين null فيظهر الربح «—» ولا يُخترع رقم.
export const effectivePurchasePrice = (product, variant) => {
  const own = variant?.purchase_price;
  const raw = own !== null && own !== undefined ? own : product?.purchase_price;
  const price = raw === null || raw === undefined || raw === '' ? null : Number(raw);
  // الصفر ليس سعر شراء معروفًا، فلا تُحسب القطعة مجانًا في الفايدة.
  return price !== null && Number.isFinite(price) && price > 0 ? price : null;
};

export function listCatalog(db) {
  const products = db.prepare('SELECT * FROM products ORDER BY sheet_name').all();
  const variants = db.prepare('SELECT * FROM product_variants ORDER BY id').all();
  const campaigns = db.prepare('SELECT * FROM product_campaigns ORDER BY id').all();
  return products.map((p) => ({
    ...p,
    variants: variants.filter((v) => v.product_id === p.id)
      .map((v) => ({ ...v, effective_purchase_price: effectivePurchasePrice(p, v) })),
    // أسماء حملاته في Ads Manager: بها يُنسب إنفاق Meta له وحده
    campaign_names: campaigns.filter((c) => c.product_id === p.id).map((c) => c.campaign_name),
  }));
}

function cleanPurchasePrice(rawPrice, label) {
  if (rawPrice === null || rawPrice === '') return null;
  if (typeof rawPrice === 'boolean' || typeof rawPrice === 'object') {
    throw Object.assign(new Error(`${label} يجب أن يكون رقمًا صفرًا أو أكثر`), { status: 400 });
  }
  const price = Number(rawPrice);
  if (!Number.isFinite(price) || price < 0 || price > 100000000) {
    throw Object.assign(new Error(`${label} يجب أن يكون رقمًا صفرًا أو أكثر`), { status: 400 });
  }
  return price;
}

function cleanVariants(variants) {
  if (!Array.isArray(variants)) throw Object.assign(new Error('معرفات SKU يجب أن تكون قائمة'), { status: 400 });
  if (variants.length > 100) throw Object.assign(new Error('معرفات SKU كثيرة جدًا (100 كحد أقصى)'), { status: 400 });
  const out = [];
  const seenSku = new Set();
  for (const v of variants) {
    const obj = v && typeof v === 'object' ? v : null;
    // اسم المتغير: يعرف ميلود كل معرف باسمه. غياب الحقل في الطلب يعني
    // إبقاء الاسم المحفوظ، وإرساله فارغًا يعني مسحه صراحة.
    const hasName = !!obj && (obj.variant_name !== undefined || obj.name !== undefined);
    const variantName = String(obj ? (obj.variant_name ?? obj.name ?? '') : '').trim().slice(0, 200);
    const rawSku = String((obj ? (obj.sku ?? obj.productId ?? '') : v) ?? '').trim();
    if (!rawSku) continue; // صف فارغ في النموذج
    if (!/^\d+$/.test(rawSku)) {
      throw Object.assign(new Error('المعرف المدخل يجب أن يكون رقمًا كما هو عند شركة التوصيل'), { status: 400 });
    }
    // هوية رقمية واحدة: 00123 و123 معرف واحد، وبلا فقدان دقة JS
    const sku = rawSku.replace(/^0+(?=\d)/, '');
    if (!Number.isSafeInteger(Number(sku))) {
      throw Object.assign(new Error('معرف SKU أكبر من الحد الآمن للإرسال الرقمي لشركة التوصيل'), { status: 400 });
    }
    if (seenSku.has(sku)) throw Object.assign(new Error('هذا المعرف مكرر داخل نفس المنتج'), { status: 400 });
    seenSku.add(sku);
    // سعر شراء المعرف الخاص: غياب الحقل يبقي المحفوظ، والفارغ يمسحه
    // فيظهر الربح «—» ولا يُخترع رقم.
    const rawPrice = obj ? (obj.purchase_price ?? obj.purchasePrice) : undefined;
    const hasPurchasePrice = rawPrice !== undefined;
    const purchasePrice = hasPurchasePrice
      ? cleanPurchasePrice(rawPrice, 'سعر شراء المتغير') : null;
    out.push({ variant_name: variantName, hasName, sku, purchase_price: purchasePrice, hasPurchasePrice });
  }
  return out;
}

export function saveCatalogProduct(db, { id = null, sheetName, purchasePrice, variants, campaignNames } = {}) {
  if (sheetName !== undefined && typeof sheetName !== 'string') {
    throw Object.assign(new Error('اسم المنتج في الشيت يجب أن يكون نصًا'), { status: 400 });
  }
  const sheet_name = String(sheetName ?? '').trim().slice(0, 200);
  if (!sheet_name) throw Object.assign(new Error('أدخل اسم المنتج في الشيت'), { status: 400 });
  // غياب variants عند التعديل يعني إبقاء المتغيرات المحفوظة، لا مسحها
  const clean = variants === undefined && id
    ? db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id').all(Number(id))
      .map((v) => ({ variant_name: v.variant_name || '', hasName: true, sku: String(v.sku),
        purchase_price: v.purchase_price ?? null, hasPurchasePrice: true }))
    : cleanVariants(variants || []);
  // سعر المنتج العام أمام اسم الشيت: غياب الحقل يبقي المحفوظ عند التعديل،
  // والفارغ يمسحه صراحة فيرجع كل متغير لسعره الخاص وحده.
  const hasGeneralPrice = purchasePrice !== undefined;
  const generalPrice = hasGeneralPrice
    ? cleanPurchasePrice(purchasePrice, 'سعر شراء المنتج') : null;
  // أسماء الحملات: غياب الحقل يبقي المحفوظة، وإرسالها يستبدلها كلها
  const cleanCampaigns = cleanCampaignNames(campaignNames);
  if (cleanCampaigns) {
    const existingCampaigns = db.prepare(`SELECT pc.product_id, p.sheet_name, pc.campaign_name
      FROM product_campaigns pc JOIN products p ON p.id = pc.product_id`).all();
    for (const name of cleanCampaigns) {
      // اسم حملة واحد لمنتج واحد: لا يُنسب إنفاقها لمنتجين فيختل الحساب
      const dup = existingCampaigns.find((row) =>
        normCampaignName(row.campaign_name) === normCampaignName(name)
        && Number(row.product_id) !== Number(id));
      if (dup) {
        throw Object.assign(new Error(`الحملة «${name}» مسجلة أصلًا لمنتج «${dup.sheet_name}»`), { status: 409 });
      }
    }
  }
  const dupName = db.prepare('SELECT id FROM products WHERE sheet_name = ?').get(sheet_name);
  if (dupName && Number(dupName.id) !== Number(id)) {
    throw Object.assign(new Error(`المنتج «${sheet_name}» مسجل أصلًا في قسم المنتجات`), { status: 409 });
  }
  for (const v of clean) {
    const dupSku = db.prepare(`SELECT pv.id, p.sheet_name FROM product_variants pv
      JOIN products p ON p.id = pv.product_id WHERE pv.sku = ?`).get(v.sku);
    if (dupSku && (!id || db.prepare('SELECT product_id FROM product_variants WHERE id = ?').get(dupSku.id)?.product_id !== Number(id))) {
      // معرف واحد لمتغير واحد: لا ينتقل بصمت لمنتج آخر فيختل التجميع
      if (!id || dupSku.sheet_name !== sheet_name) {
        throw Object.assign(new Error(`هذا المعرف مسجل أصلًا لمنتج «${dupSku.sheet_name}»`), { status: 409 });
      }
    }
  }
  let productId = Number(id) || null;
  db.exec('BEGIN');
  try {
    if (productId) {
      const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!existing) throw Object.assign(new Error('المنتج غير موجود'), { status: 404 });
      db.prepare('UPDATE products SET sheet_name=?, purchase_price=?, updated_at=? WHERE id=?')
        .run(sheet_name, hasGeneralPrice ? generalPrice : (existing.purchase_price ?? null),
          nowIso(), productId);
    } else {
      const info = db.prepare('INSERT INTO products(sheet_name, purchase_price, created_at, updated_at) VALUES(?,?,?,?)')
        .run(sheet_name, generalPrice, nowIso(), nowIso());
      productId = Number(info.lastInsertRowid);
    }
    // تعديل المعرفات في مكانها: المتغير الباقي يحتفظ بمعرفه الداخلي
    // ومخزونه الخاص ولحظة ضبطه، ولا يمحوه تعديل الاسم أو سعر الشراء.
    const oldVariants = db.prepare('SELECT * FROM product_variants WHERE product_id = ?').all(productId);
    const oldBySku = new Map(oldVariants.map((v) => [String(v.sku), v]));
    const keepSkus = new Set(clean.map((v) => v.sku));
    for (const old of oldVariants) {
      if (!keepSkus.has(String(old.sku))) {
        db.prepare('DELETE FROM product_variants WHERE id = ?').run(old.id);
      }
    }
    const ins = db.prepare(`INSERT INTO product_variants
      (product_id, variant_name, sku, purchase_price, created_at, updated_at) VALUES(?,?,?,?,?,?)`);
    const upd = db.prepare(`UPDATE product_variants
      SET variant_name=?, purchase_price=?, updated_at=? WHERE id=?`);
    for (const v of clean) {
      const old = oldBySku.get(v.sku);
      const name = v.hasName ? v.variant_name : (old?.variant_name || '');
      const price = v.hasPurchasePrice ? v.purchase_price : (old?.purchase_price ?? null);
      if (old) upd.run(name, price, nowIso(), old.id);
      else ins.run(productId, name, v.sku, price, nowIso(), nowIso());
    }
    if (cleanCampaigns) {
      db.prepare('DELETE FROM product_campaigns WHERE product_id = ?').run(productId);
      const insCampaign = db.prepare(`INSERT INTO product_campaigns
        (product_id, campaign_name, created_at, updated_at) VALUES(?,?,?,?)`);
      for (const name of cleanCampaigns) insCampaign.run(productId, name, nowIso(), nowIso());
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return listCatalog(db).find((p) => p.id === productId);
}

export function deleteCatalogProduct(db, id) {
  const info = db.prepare('DELETE FROM products WHERE id = ?').run(Number(id));
  return Number(info.changes || 0);
}

// مطابقة طلبية بمنتج مسجل ومعرفه: الاختيار الصريح أولًا دائمًا
// (variant:… أو «SKU …» أو الرقم في خانة «المنتج»، أو variantId/sku في
// الطلب) — منه يُقرأ الاسم التفصيلي وسعر الشراء من قاعدة بياناتنا، ولا
// يغلبه مقاس/لون الشيت وحده. ثم اسم الشيت مع مقاس/لون مطابق حرفيًا،
// ثم احتواء وحيد لا لبس فيه، ثم المعرف الوحيد إن لم يوجد غيره. مقاس
// غامض («أسود» بين عباية أسود 1-4، أو «M» بين ألوان الفيست) لا يُخمَّن
// له متغير، فيرجع null حتى يُختار المتغير التفصيلي صراحة.
export function resolveShipmentVariant(catalog, order, params = {}) {
  const findVariant = (pred) => {
    for (const p of catalog || []) {
      const variant = (p.variants || []).find(pred);
      if (variant) return { product: p, variant };
    }
    return null;
  };
  const orderProduct = (catalog || []).find((p) => normName(p.sheet_name) === normName(order?.product))
    || (catalog || []).find((p) => Object.entries(COMPANY_PRODUCT_ALIASES)
      .some(([sheet, aliases]) => normName(p.sheet_name) === normName(sheet)
        && [sheet, ...aliases].map(normName).includes(normName(order?.product))));
  const explicitHit = (hit) => (!hit || !orderProduct || hit.product.id === orderProduct.id ? hit : null);
  const chosenVariantId = String(order?.notes || '').trim().match(/^variant:(\d+)$/i)?.[1];
  if (chosenVariantId) {
    return explicitHit(findVariant((v) => Number(v.id) === Number(chosenVariantId)));
  }
  if (params.variantId) {
    return explicitHit(findVariant((v) => Number(v.id) === Number(params.variantId)));
  }
  if (params.sku) {
    const wanted = String(params.sku).trim().replace(/^0+(?=\d)/, '');
    return explicitHit(findVariant((v) =>
      String(v.sku).replace(/^0+(?=\d)/, '') === wanted));
  }
  const chosen = baseDescription(order?.notes);
  const chosenSku = chosen.match(/^(?:sku\s*)?(\d+)$/)?.[1];
  if (chosenSku) {
    const wanted = chosenSku.replace(/^0+(?=\d)/, '');
    return explicitHit(findVariant((v) =>
      String(v.sku).replace(/^0+(?=\d)/, '') === wanted));
  }
  const product = (catalog || []).find((p) => normName(p.sheet_name) === normName(order?.product));
  if (!product || !product.variants?.length) return null;
  const variants = product.variants;
  if (chosen) {
    const byChosen = variants.find((v) => normName(v.variant_name) === chosen)
      || matchVariantByTokens(variants, chosen);
    if (byChosen) return { product, variant: byChosen };
  }
  const orderVariant = orderVariantText(order);
  if (orderVariant) {
    const exact = variants.find((v) => normName(v.variant_name) === normName(orderVariant));
    if (exact) return { product, variant: exact };
    // مطابقة بالكلمات وحيدة لا لبس فيها فقط («أسود/3» تصل لعباية أسود - 3،
    // و«أسود» وحدها أو «M» وحده لبس فلا يُخمَّن له متغير)
    const byTokens = matchVariantByTokens(variants, orderVariant);
    if (byTokens) return { product, variant: byTokens };
    return null;
  }
  if (variants.length === 1) return { product, variant: variants[0] };
  return null;
}

// إرسال SKU لشركة التوصيل بالشكل الذي تفرضه أخطاء خادمها الحي:
// shipmentProducts وحده بلا weight/piecesCount/price في الأعلى وبلا
// typeCode داخل المنتج. وثائق Accuratess تجعل productId وprice وquantity
// إلزامية داخل ShipmentProductInput، وtypeCode اختياريًا. إن كان المعرف
// غير مسجل في منتجات حساب العميل عند الشركة أو مخزونها غير كافٍ، يرفض
// الخادم المحاولة كلها؛ عندها فقط نرجع لشكل الرفع الناجح الحالي حتى لا
// ينكسر الرفع. اسم المتغير التفصيلي (عباية أسود - 3…) يُضاف إلى وصف
// الشحنة description في المحاولتين (v340)، وحقل notes يبقى محجوزًا
// للملاحظات الفعلية وحدها. المعرف نفسه يُرسل في shipmentProducts
// بالشكل الصحيح ويبقى محفوظًا عندنا مع كود التتبع.
// v348: السعر المرسل للشركة هو النهائي شامل مصاريف شحن المنطقة
// (shipmentPrice) مع priceTypeCode=INCLD في base، فيدخل هو نفسه في
// shipmentProducts.price وفي price الرجوع، حتى لا تضيف الشركة الشحن
// مرة ثانية ولا تحصّل سعر المنتج وحده. v353: الكمية لا تُكتب في
// الوصف أبدًا؛ مكانها حقل الكمية الخاص بها في API الشركة وحده:
// shipmentProducts[].quantity في محاولة SKU (piecesCount محظور معها
// عند الشركة)، وpiecesCount في محاولة الرجوع بلا SKU.
export function buildShipmentInputs(base, { sku, variantName, productPrice, shipmentPrice, quantity, weight }) {
  const {
    weight: _ignoredWeight,
    piecesCount: _ignoredPiecesCount,
    price: _ignoredPrice,
    typeCode: _baseTypeCode,
    shipmentProducts: _ignoredShipmentProducts,
    ...common
  } = base || {};
  const cleanSku = String(sku || '').trim();
  const cleanVariantName = String(variantName || '').trim();
  // أي لاحقة كمية قديمة في الوصف الوارد تُنزع: الكمية في حقلها فقط.
  const baseDescription = String(common.description || '').trim()
    .replace(/\s*[—-]\s*كمية\s*x\s*\d+\s*$/i, '').trim();
  const description = [baseDescription,
    cleanVariantName && !baseDescription.includes(cleanVariantName) ? cleanVariantName : '']
    .filter(Boolean).join(' — ') || undefined;
  const notes = String(common.notes || '').trim() || undefined;
  // سعر المنتج محسوب أصلًا بمراعاة كمية الجدول (تغيير الكمية يعيد
  // حسابه)، وshipmentPrice = ذلك السعر + مصاريف الشحن مرة واحدة.
  const carrierPrice = Number(shipmentPrice ?? productPrice);
  // ثوابت كل رفع: نوع الطرد تسليم الطرد كاملًا FDP (افتراضي الشركة،
  // وtypeCode محظور مع shipmentProducts فيُفرض صراحة في الرجوع فقط)،
  // فتح الطرد مسموح Y، ونوع السعر دائمًا شامل جميع مصاريف الشحن INCLD.
  const fixed = { ...common, priceTypeCode: 'INCLD', openableCode: 'Y' };
  return {
    withSku: {
      ...fixed,
      description,
      notes,
      shipmentProducts: [{
        productId: Number(cleanSku),
        price: carrierPrice,
        quantity: Number(quantity),
      }],
    },
    fallback: {
      ...fixed,
      typeCode: 'FDP',
      price: carrierPrice,
      weight: Number(weight),
      piecesCount: Number(quantity),
      description,
      notes,
    },
  };
}

// الرجوع للشكل الناجح يكون فقط عند رفض صريح متعلق بمنتج الشركة:
// معرف غير مسجل عندها أو حقل محظور مع
// shipmentProducts. أخطاء الشبكة/المهلة لا ترجع، حتى لا تُنشأ شحنة ثانية
// إن كانت الأولى قد وصلت الشركة ولم يصلنا ردها.
export function isShipmentProductRejection(error) {
  const entries = (error?.graphqlErrors || []).flatMap((e) =>
    Object.entries(e?.extensions?.validation || {}));
  for (const [key, messages] of entries) {
    const text = (Array.isArray(messages) ? messages : [messages]).join(' ');
    if (['input.weight', 'input.piecesCount', 'input.price', 'input.typeCode'].includes(key)
      && /محظور|prohibited|not allowed/i.test(text)) return true;
    if (/^input\.shipmentProducts\.\d+\.productId$/.test(key)
      && /PRODUCT_NOT_IN_CUSTOMER_PRODUCTS|غير موجود|not exist|not found/i.test(text)) return true;
    // نفاد مخزون الشركة ليس سبب رجوع: الرجوع بلا SKU ينشئ شحنة رغم
    // أن مخزون الشركة صفر، فيُلغى حكم الشركة على مخزونها (v303).
    if (/^input\.shipmentProducts\.\d+\.typeCode$/.test(key)
      && /محظور|prohibited|not allowed/i.test(text)) return true;
  }
  return /PRODUCT_NOT_IN_CUSTOMER_PRODUCTS/.test(String(error?.message || ''));
}

// استخراج معرفات المنتجات من رد شركة التوصيل إن وُجدت مستقبلًا في أي شكل
// معروف. وثائق الشركة الحالية لا تعيد منتجات الشحنة في مخرجاتها (hasProducts
// فقط)، فلا نخترع معرفًا؛ عند غيابه يُربط من طلبية المنصة التي رفعت الشحنة.
export function extractShipmentSkus(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { return []; }
  }
  const out = [];
  const add = (v) => {
    const sku = String(v ?? '').trim();
    if (/^\d+$/.test(sku) && !out.includes(sku)) out.push(sku);
  };
  const visit = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 5) return;
    if (Array.isArray(node)) { node.forEach((x) => visit(x, depth + 1)); return; }
    for (const [key, value] of Object.entries(node)) {
      if (['sku', 'productId', 'product_id', 'productCode', 'productSku', 'skuId'].includes(key)) add(value);
      else if (['shipmentProducts', 'shipmentProduct', 'products', 'items', 'lines',
        'product', 'productVariant', 'variant'].includes(key)) visit(value, depth + 1);
    }
  };
  visit(data);
  return out;
}

// ربط شحنة شركة بمتغيرها بمعرف SKU وحده من قاعدة بياناتنا، كما أمر
// ميلود: لا مقاس شيت ولا وصف شركة ولا هاتف ولا تخمين. مصادر المعرف
// الحقيقية فقط: معرف محفوظ على الشحنة، أو في رد الشركة إن وُجد يومًا،
// أو محفوظ عند الرفع على شحنة المنصة المرتبطة بكود التتبع N704xxxx
// (shipment_code) أو بالمرجع ORD، أو اختيار صريح في خانة «المنتج»
// (variant:… / SKU … / اسم متغير مسجل حرفيًا). الشحنات القديمة المرفوعة
// قبل تسجيل المعرفات أو خارج المنصة لا تحمل أيًّا منها، وAPI الشركة لا
// يعيد معرفات المنتجات في مخرجاته (hasProducts Boolean فقط، و
// shipmentProducts في الإدخال وحده)، فيبقى متغيرها مجهولًا ولا يُخترع.
// ما عُرف جزئيًا من الشيت («1» مقاس بلا لون) يُعرض في variant_partial
// كما هو دون ادعاء أنه المتغير الفرعي.
export function enrichCompanyShipments(catalog, shipments = [], orders = []) {
  const bySku = new Map();
  const bySheet = new Map();
  const byVariantName = new Map();
  const variantById = new Map();
  for (const product of catalog || []) {
    bySheet.set(normName(product.sheet_name), product);
    for (const variant of product.variants || []) {
      if (variant.sku) bySku.set(normSku(variant.sku), { product, variant });
      if (variant.id !== undefined) variantById.set(String(variant.id), { product, variant });
      const name = normName(variant.variant_name);
      if (name && !byVariantName.has(name)) byVariantName.set(name, { product, variant });
    }
  }
  const orderByRef = new Map((orders || []).map((o) => [`ORD-${o.id}`, o]));
  // الربط بكود التتبع: الطلبية التي رُفعت بهذا الكود ومعرفها المحفوظ
  // عند الرفع، حتى إن انكسر المرجع أو لم ترسله الشركة في الجلب.
  const orderByCode = new Map((orders || [])
    .filter((o) => String(o.shipment_code || '').trim())
    .map((o) => [String(o.shipment_code).trim(), o]));
  const explicitSkuOfOrder = (order) => {
    if (!order) return '';
    const saved = String(order.shipment_sku || order.sku || '').trim();
    if (/^\d+$/.test(saved)) return saved;
    const chosen = String(order.notes || '').trim();
    const idMatch = chosen.match(/^variant:(\d+)$/i);
    if (idMatch) return String(variantById.get(idMatch[1])?.variant?.sku || '');
    const skuMatch = chosen.match(/^(?:sku\s*)?(\d+)$/i);
    if (skuMatch) return skuMatch[1];
    if (chosen) return String(byVariantName.get(normName(chosen))?.variant?.sku || '');
    return '';
  };
  // منتج الشحنة (لا متغيرها) من وصف الشركة: اسم الشيت أو مرادف الشركة
  // («عباية» للطقم، «فيست» للجيلي) — للإحصائيات على مستوى المنتج فقط.
  const productOfDescription = (description) => {
    const desc = baseDescription(description);
    if (!desc) return null;
    const direct = bySheet.get(desc) || byVariantName.get(desc)?.product;
    if (direct) return direct;
    for (const { sheet, names } of COMPANY_ALIASES_NORM) {
      if (names.some((n) => desc === n || desc.includes(n))) {
        const hit = bySheet.get(normName(sheet));
        if (hit) return hit;
      }
    }
    return null;
  };
  return (shipments || []).map((x) => {
    // v438 أرقام: بلا raw_json لا داعي لمسح كل حقول الشحنة بحثًا عن
    // SKU متداخل؛ الحقول المباشرة وحدها، والمتداخل إن وُجد فعلًا.
    const rawSkus = x.raw_json ? extractShipmentSkus(x.raw_json)
      : ('shipmentProducts' in x || 'shipmentProduct' in x || 'products' in x
          || 'items' in x || 'lines' in x || 'product' in x
          || 'productVariant' in x || 'variant' in x)
        ? extractShipmentSkus(x)
        : [x.sku, x.product_id, x.productId, x.productCode, x.productSku, x.skuId]
            .map((v) => String(v ?? '').trim()).filter((v) => /^\d+$/.test(v));
    // ترتيب ميلود حرفيًا: كود التتبع N يُطابَق أولًا مع طلبات قاعدة
    // بياناتنا لاستخراج المتغير التفصيلي ومعرفه؛ وإن لم يكن الكود
    // مسجلًا عندنا، يُقارَن معرف المرتجع القادم من شركة التوصيل
    // (في الجلب أو التفاصيل) مع SKU عندنا، ولا يُقبل إلا إن طابق
    // متغيرًا مسجلًا فعلًا حتى لا يُنسب معرف غريب لمتغير خطأ.
    const codeOrder = x.code ? orderByCode.get(String(x.code).trim()) : null;
    const order = codeOrder
      || (x.ref_number ? orderByRef.get(x.ref_number) : null) || null;
    const companySku = [x.product_id, x.productId, ...rawSkus]
      .map((v) => normSku(v)).find((v) => v && bySku.has(v)) || '';
    const resolvedSku = normSku(explicitSkuOfOrder(codeOrder) || explicitSkuOfOrder(order)
      || x.sku || companySku || '');
    const hit = resolvedSku ? bySku.get(resolvedSku) : null;
    const product = hit?.product
      || (order ? bySheet.get(normName(order.product)) : null)
      || productOfDescription(x.description)
      || bySheet.get(normName(x.sheet_product_name)) || null;
    const variantName = hit?.variant?.variant_name || '';
    // معلومة جزئية صادقة من طلبية الشيت المرتبطة بالكود/المرجع فقط:
    // «1» مقاس وحده لا يميز أسود من أزرق كحلي، فيُقال ذلك صراحة.
    let variantPartial = '';
    if (!variantName && order) {
      const text = orderVariantText(order);
      if (/^\d+$/.test(text)) variantPartial = `مقاس ${text} — اللون غير معروف`;
      else if (text) variantPartial = `غير معروف — في الشيت: ${text}`;
    }
    return {
      ...x,
      sku: resolvedSku,
      sheet_product_name: product?.sheet_name || x.sheet_product_name || '',
      variant_name: variantName,
      variant_sku: hit ? resolvedSku : '',
      variant_partial: variantPartial,
    };
  });
}

const RETURNED_CODES = ['RTRN', 'RTS', 'RCV', 'OTR'];
// v419: تعريف «قيد التوصيل» واحد في كل مكان (نفس قائمة ببلز الشحنات).
export const IN_TRANSIT_CODES = ['PKR','PKM','PKH','PKD','RITS','PRP','PRPD','BMT','BMR','STD','OTD','OFD','DEX','HTR'];
const emptyStats = () => ({
  uploaded: 0, delivered: 0, returned: 0, inTransit: 0,
  due: 0, collected: 0, returnFees: 0, deliveryRate: null,
  // تفصيل اقتطاعات الشركة للمسلّمة فقط، بأرقام الشركة نفسها: سعر المنتج
  // المرسل EXCLD (299 مثلًا)، المحصّل من الزبون، حق الشركة ببنوده،
  // المستحق، والفرق عن سعر المنتج وسببه (تحصيل/عمولة/وزن/ضريبة…).
  deliveredPrice: 0, deliveredCollected: 0, deliveredDue: 0,
  deliveryFees: 0, extraWeightFees: 0, collectionFees: 0, collectedFees: 0,
  postFees: 0, tax: 0, deliveryCommission: 0, allDueFees: 0,
  companyDeductions: 0, shortfallFromPrice: 0,
});
// لا حساب من عندنا: المستحق هو customerDue كما أرسلته الشركة في API
// حرفيًا، وبنود الرسوم وكل الرسوم المستحقة تُعرض كما هي دون جمع أو طرح
// باجتهاد، وإن اختلف مجموع البنود عن فرق المحصّل والمستحق بقيت أرقام
// الشركة كما هي دون تعديل.
export function effectiveDue(x) {
  return Number(x.customer_due) || 0;
}
function addShipment(stats, x) {
  if (x.status_code === 'RJCT') return; // مرفوضة: لا مرفوعة ولا مرتجعة
  stats.uploaded++;
  if (x.status_code === 'DTR') stats.delivered++;
  else if (RETURNED_CODES.includes(x.status_code)) stats.returned++;
  // قيد التوصيل نحو الزبون فقط: المرفوضة RJCT ليست قيد توصيل أيضًا
  else if (IN_TRANSIT_CODES.includes(x.status_code)) stats.inTransit++;
  stats.due += effectiveDue(x);
  stats.collected += Number(x.collected_amount ?? x.delivered_amount) || 0;
  stats.returnFees += Number(x.return_fees) || 0;
  if (x.status_code === 'DTR') {
    const price = Number(x.price) || 0;
    const collected = Number(x.collected_amount ?? x.delivered_amount) || 0;
    const due = effectiveDue(x);
    stats.deliveredPrice += price;
    stats.deliveredCollected += collected;
    stats.deliveredDue += due;
    stats.deliveryFees += Number(x.delivery_fees) || 0;
    stats.extraWeightFees += Number(x.extra_weight_fees) || 0;
    stats.collectionFees += Number(x.collection_fees) || 0;
    stats.collectedFees += Number(x.collected_fees) || 0;
    stats.postFees += Number(x.post_fees) || 0;
    stats.tax += Number(x.tax) || 0;
    stats.deliveryCommission += Number(x.delivery_commission) || 0;
    stats.allDueFees += Number(x.all_due_fees) || 0;
    // حق الشركة كما في API: allDueFees حرفيًا، لا مجموع بنود من عندنا.
    // الفرق عن سعر المنتج للعرض فقط.
    stats.companyDeductions += Number(x.all_due_fees) || 0;
    stats.shortfallFromPrice += price - due;
  }
}
function finishStats(stats) {
  stats.deliveryRate = stats.uploaded
    ? Math.round((stats.delivered / stats.uploaded) * 1000) / 10 : null;
  return stats;
}

// تجميع إحصائيات شركة التوصيل على مستوى المنتج عبر كل معرفات متغيراته:
// مثال 4 متغيرات، كل متغير 4 مسلّمة و3 مرتجعة، فيظهر المنتج 16 مسلّمة
// و12 مرتجعًا، وتفصيل كل متغير تحتها. الشحنة تُحسب مرة واحدة فقط:
// المطابقة بمعرف SKU إن وُجد في بياناتها، ثم بمرجع طلبية المنصة
// (منتج الشيت + متغيرها)، ثم بوصف الشركة مطابقًا لاسم متغير، ثم لاسم الشيت.
export function aggregateCatalogStats(catalog, companyShipments = [], orders = [], opts = {}) {
  if (!opts.enriched) companyShipments = enrichCompanyShipments(catalog, companyShipments, orders);
  const orderByRef = new Map((orders || []).map((o) => [`ORD-${o.id}`, o]));
  const result = (catalog || []).map((p) => ({
    ...p,
    variants: (p.variants || []).map((v) => ({ ...v, stats: emptyStats() })),
    unassigned: emptyStats(),
    stats: emptyStats(),
  }));
  const bySheet = new Map(result.map((p) => [normName(p.sheet_name), p]));
  const bySku = new Map();
  const byVariantName = new Map();
  for (const p of result) {
    for (const v of p.variants) {
      if (v.sku) bySku.set(normSku(v.sku), { product: p, variant: v });
      const n = normName(v.variant_name);
      if (n && !byVariantName.has(n)) byVariantName.set(n, { product: p, variant: v });
    }
  }
  const orderByCode = new Map((orders || [])
    .filter((o) => String(o.shipment_code || '').trim())
    .map((o) => [String(o.shipment_code).trim(), o]));
  for (const x of companyShipments || []) {
    // المتغير بمعرف SKU وحده؛ بلا معرف يدخل الشحنة مجموع منتجها
    // «غير مصنّف» ولا تُنسب لمتغير بمقاس الشيت أو الوصف تخمينًا.
    let target = null;
    const sku = normSku(x.sku ?? x.product_id ?? x.productId);
    if (sku && bySku.has(sku)) target = bySku.get(sku);
    if (!target) {
      const order = (x.code ? orderByCode.get(String(x.code).trim()) : null)
        || (x.ref_number ? orderByRef.get(x.ref_number) : null);
      let product = order ? bySheet.get(normName(order.product)) : null;
      if (!product) {
        const desc = baseDescription(x.description);
        product = (desc && bySheet.get(desc))
          || (desc && byVariantName.get(desc)?.product)
          || bySheet.get(normName(x.sheet_product_name)) || null;
        if (!product && desc) {
          for (const { sheet, names } of COMPANY_ALIASES_NORM) {
            if (names.some((n) => desc === n || desc.includes(n))) {
              product = bySheet.get(normName(sheet)) || null;
              break;
            }
          }
        }
      }
      if (product) target = { product, variant: null };
    }
    if (!target) continue;
    addShipment(target.product.stats, x);
    addShipment(target.variant ? target.variant.stats : target.product.unassigned, x);
  }
  for (const p of result) {
    finishStats(p.stats);
    finishStats(p.unassigned);
    p.variants.forEach((v) => finishStats(v.stats));
  }
  return result;
}

// حفظ لقطة الإحصائيات المجمّعة في قاعدة البيانات: صف للمنتج كله وصف لكل
// متغير (وغير المصنّف إن وُجد). تُكتب فقط إن تغيّر رقم، فلا تُعدّ القاعدة
// معدَّلة عند كل فتح، وتبقى اللقطات بعد التحديثات وإعادة النشر (Turso).
export function saveCatalogStatsSnapshots(db, aggregated) {
  const find = db.prepare('SELECT * FROM catalog_stats_snapshots WHERE product_id = ? AND variant_key = ?');
  const upsert = db.prepare(`INSERT INTO catalog_stats_snapshots
    (product_id, variant_id, variant_key, sheet_name, variant_name, sku, uploaded, delivered,
     returned, in_transit, due, collected, return_fees, delivery_rate, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(product_id, variant_key) DO UPDATE SET
      variant_id=excluded.variant_id, sheet_name=excluded.sheet_name,
      variant_name=excluded.variant_name, sku=excluded.sku, uploaded=excluded.uploaded,
      delivered=excluded.delivered, returned=excluded.returned, in_transit=excluded.in_transit,
      due=excluded.due, collected=excluded.collected, return_fees=excluded.return_fees,
      delivery_rate=excluded.delivery_rate, updated_at=excluded.updated_at`);
  let written = 0;
  const writeOne = (product, variant, variantKey, stats) => {
    const row = {
      product_id: product.id, variant_id: variant?.id ?? null, variant_key: variantKey,
      sheet_name: product.sheet_name, variant_name: variant?.variant_name || '',
      sku: variant?.sku || '', uploaded: stats.uploaded || 0, delivered: stats.delivered || 0,
      returned: stats.returned || 0, in_transit: stats.inTransit || 0,
      due: stats.due || 0, collected: stats.collected || 0,
      return_fees: stats.returnFees || 0, delivery_rate: stats.deliveryRate ?? null,
    };
    const old = find.get(row.product_id, row.variant_key);
    if (old && Object.keys(row).every((k) => String(old[k] ?? '') === String(row[k] ?? ''))) return;
    upsert.run(row.product_id, row.variant_id, row.variant_key, row.sheet_name, row.variant_name,
      row.sku, row.uploaded, row.delivered, row.returned, row.in_transit, row.due,
      row.collected, row.return_fees, row.delivery_rate, nowIso());
    written++;
  };
  for (const product of aggregated || []) {
    writeOne(product, null, 'product', product.stats || {});
    for (const variant of product.variants || []) {
      writeOne(product, variant, `sku:${variant.sku}`, variant.stats || {});
    }
    if ((product.unassigned?.uploaded || 0) > 0) writeOne(product, null, 'unassigned', product.unassigned);
  }
  return written;
}

// ---------- المخزون عبر SKU ----------
// كل SKU له مخزونه الخاص الذي نتفقده منه: متغيرات المنتج كلٌّ بمعرفه
// وكميته الخاصة، مع مجموع المنتج باسمه من الشيت. الـAPI لا يعطي مخزون
// شركة التوصيل ولا معرفات الشحنات عند الجلب، فالحساب لكل معرف: مخزون
// ابتدائي يدخله ميلود للمتغير، ثم المتبقي الآن = الابتدائي − القطع
// المرفوعة بذلك المعرف بعد لحظة ضبطه + القطع التي دخلت المخزن فعليًا
// مرتجعة (RTRN/RCV فقط). المرتجع في طريق الرجوع (RTS/OTR) يظهر وحده ولا
// يدخل المتبقي حتى تتغير حالته لدخول المخزن. بلا ابتدائي: المتبقي null
// ويظهر «—». مخزون المنتج القديم (قبل المخزون لكل معرف) يبقى يعمل إن لم
// يُدخل أي متغير كميته، حتى لا يضيع ضبط سابق.
function cleanStockInitial(initial) {
  if (initial === null || initial === undefined || initial === '') return null;
  const value = Number(initial);
  if (!Number.isInteger(value) || value < 0 || value > 100000000) {
    throw Object.assign(new Error('المخزون الابتدائي يجب أن يكون عددًا صحيحًا صفرًا أو أكثر'), { status: 400 });
  }
  return value;
}

export function setProductStock(db, id, initial) {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id));
  if (!product) throw Object.assign(new Error('المنتج غير موجود'), { status: 404 });
  const value = cleanStockInitial(initial);
  // الحفظ الصريح يعني «هذا هو المخزون الحالي الآن» حتى لو كان الرقم نفسه:
  // إعادة إدخال نفس الكمية تُجدّد لحظة الضبط، وإلا بقي الباقي صفرًا
  // بحركة قديمة رغم أن مخزون المنصة والشركة ليس صفرًا (v302).
  db.prepare('UPDATE products SET stock_initial=?, stock_baseline_at=?, updated_at=? WHERE id=?')
    .run(value, value === null ? null : nowIso(), nowIso(), Number(id));
  return listCatalog(db).find((p) => p.id === Number(id));
}

// كمية المتغير الخاصة: يدخلها ميلود في قسم المخزون بجانب اسم المتغير ومعرفه.
export function setVariantStock(db, variantId, initial) {
  const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(Number(variantId));
  if (!variant) throw Object.assign(new Error('المتغير غير موجود'), { status: 404 });
  const value = cleanStockInitial(initial);
  // كما في مخزون المنتج: الحفظ الصريح كمية حالية الآن، وتجديد لحظة
  // الضبط واجب حتى عند نفس الرقم (v302).
  db.prepare('UPDATE product_variants SET stock_initial=?, stock_baseline_at=?, updated_at=? WHERE id=?')
    .run(value, value === null ? null : nowIso(), nowIso(), Number(variantId));
  return listCatalog(db).find((p) => p.id === variant.product_id);
}

function shipmentPieces(x, orderByRef) {
  const order = x.ref_number ? orderByRef.get(x.ref_number) : null;
  if (order && Number(order.quantity) > 0) return Math.round(Number(order.quantity));
  let raw = x.raw_json;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
  // كمية منتجات الشركة قبل piecesCount، و«×N» في آخر الوصف فقط:
  // أبعاد 30x20x10 أو مقاس 2XL ليست كمية ولا تضخّم القطع.
  const fromProducts = Array.isArray(raw?.shipmentProducts)
    ? raw.shipmentProducts.reduce((a, it) => a + (Number(it?.quantity) || 0), 0) : 0;
  if (fromProducts > 0) return Math.round(fromProducts);
  if (Number(raw?.piecesCount) > 0) return Math.round(Number(raw.piecesCount));
  const m = String(x.description || '').trim().match(/(?:×|\s[xX])\s*(\d+)\s*$/);
  return m ? Math.max(1, Number(m[1])) : 1;
}

const emptyInventory = () => ({
  initial: null, baselineAt: null,
  uploadedPieces: 0, deliveredPieces: 0,
  // returnedPieces/warehouseReturnedPieces: دخل المخزن فعليًا فقط
  returnedPieces: 0, warehouseReturnedPieces: 0,
  // returningPieces: في طريق الرجوع ولم يدخل المخزون بعد
  returningPieces: 0, inTransitPieces: 0,
  remaining: null, remainingAfterReturns: null,
});
function addInventoryMovement(inv, x, pieces) {
  inv.uploadedPieces += pieces;
  if (x.status_code === 'DTR') inv.deliveredPieces += pieces;
  else if (['RTRN', 'RCV'].includes(x.status_code)) {
    inv.returnedPieces += pieces;
    inv.warehouseReturnedPieces += pieces;
  } else if (['RTS', 'OTR'].includes(x.status_code)) inv.returningPieces += pieces;
  else if (IN_TRANSIT_CODES.includes(x.status_code)) inv.inTransitPieces += pieces;
}
function finishInventory(inv) {
  if (inv.initial !== null && inv.initial !== undefined) {
    if (!inv.baselineAt || !Number.isFinite(Date.parse(inv.baselineAt))) {
      // كمية مدخلة بلا لحظة ضبط معروفة (بيانات قبل عمود اللحظة): هي
      // المخزون الحالي كما أدخلها ميلود، فلا تُخصم منها حركة تاريخية
      // مجهولة العمر حتى تصير صفرًا وهي ليست صفرًا (v302). لحظة الضبط
      // تُثبَّت عند إقلاع القاعدة فتُخصم الحركة اللاحقة وحدها.
      inv.remaining = inv.initial;
      inv.remainingAfterReturns = inv.initial;
    } else {
      inv.remaining = Math.max(0, inv.initial - inv.uploadedPieces + inv.returnedPieces);
      inv.remainingAfterReturns = inv.remaining + inv.returningPieces;
    }
  }
  return inv;
}

// حركة كل معرف وحده، ومجموع المنتج باسمه من الشيت فوقها. الشحنة تُحسب
// مرة واحدة: بمعرفها المسجل لمتغيرها، وإن عُرف منتجها بلا معرف بعينه
// دخلت مجموع المنتج «غير مصنّف» ولم تُنسب لمتغير اختراعًا.
export function computeCatalogInventory(catalog, companyShipments = [], orders = [], opts = {}) {
  const enriched = opts.enriched ? companyShipments : enrichCompanyShipments(catalog, companyShipments, orders);
  const orderByRef = new Map((orders || []).map((o) => [`ORD-${o.id}`, o]));
  return (catalog || []).map((product) => {
    const variants = (product.variants || []).map((v) => ({
      ...v,
      inventory: finishInventory(Object.assign(emptyInventory(), {
        initial: v.stock_initial ?? null,
        baselineAt: v.stock_baseline_at || null,
      })),
    }));
    const variantBySku = new Map(variants.map((v) => [normSku(v.sku), v]));
    const anyVariantStock = variants.some((v) => v.inventory.initial !== null);
    const unassigned = emptyInventory();
    const legacy = !anyVariantStock && (product.stock_initial ?? null) !== null;
    const total = emptyInventory();
    if (legacy) {
      total.initial = product.stock_initial;
      total.baselineAt = product.stock_baseline_at || null;
    }
    for (const x of enriched) {
      if (x.status_code === 'RJCT') continue;
      const variant = x.sku ? variantBySku.get(normSku(x.sku)) : null;
      const mine = !!variant
        || normName(x.sheet_product_name) === normName(product.sheet_name);
      if (!mine) continue;
      const pieces = shipmentPieces(x, orderByRef);
      const created = Date.parse(x.company_created_at || '');
      // مجموع المنتج: بلحظة ضبطه القديمة إن كان الضبط على مستوى المنتج،
      // وإلا كل الحركة المعروفة (وكل متغير بلحظة ضبطه هو لمتبقيه)
      const totalBaseline = legacy && total.baselineAt ? Date.parse(total.baselineAt) : null;
      if (!totalBaseline || created > totalBaseline) addInventoryMovement(total, x, pieces);
      if (variant) {
        const baseline = variant.inventory.baselineAt
          ? Date.parse(variant.inventory.baselineAt) : null;
        if (!baseline || created > baseline) addInventoryMovement(variant.inventory, x, pieces);
      } else if (!totalBaseline || created > totalBaseline) {
        addInventoryMovement(unassigned, x, pieces);
      }
    }
    variants.forEach((v) => finishInventory(v.inventory));
    if (!legacy && variants.length) {
      // مجموع المنتج من متغيراته: الابتدائي والمتبقي فقط إن أدخل كل متغير
      // كميته، وإلا «—» حتى لا يظهر مجموع ناقص كأنه كامل
      if (variants.every((v) => v.inventory.initial !== null)) {
        total.initial = variants.reduce((a, v) => a + v.inventory.initial, 0);
        total.remaining = variants.reduce((a, v) => a + (v.inventory.remaining || 0), 0);
        total.remainingAfterReturns = total.remaining + total.returningPieces;
      }
    } else {
      finishInventory(total);
    }
    return { ...product, variants, inventory: total, unassignedInventory: unassigned };
  });
}

// منع الرفع عند نفاد المخزون المعروف: إن كان باقي المتغير/المعرف المختار
// صفرًا أو أقل من كمية الطلبية لا تُرسل شحنة لشركة التوصيل أصلًا. إن لم
// تُدخل كمية مخزون («—») فالباقي غير معروف ولا يُمنع الرفع. مخزون المنتج
// القديم على مستوى المنتج يُحترم إن لم تُدخل كمية المتغير. يُستدعى من
// shipOrder وحده، فيشمل الرفع المفرد والجماعي (الجماعي يتخطى الناقص
// ويخبر عنه، وكل رفع ناجح ينقص الباقي للطلبية التالية في نفس الدفعة).
export function assertShipmentStockAvailable(catalog, companyShipments, orders, order, resolved, { carrierAuthoritative = true } = {}) {
  const quantity = Math.max(1, Math.round(Number(order?.quantity) || 1));
  const product = resolved?.product
    || (catalog || []).find((p) => normName(p.sheet_name) === normName(order?.product));
  if (!product) return { known: false, quantity, remaining: null };
  // نفس حساب صفحة المخزون حرفيًا: الكتالوج كاملًا لا المنتج وحده، حتى
  // لا يختلف الباقي عند الرفع عنه في العرض (v302).
  const inventoryProduct = computeCatalogInventory(catalog || [product], companyShipments || [], orders || [])
    .find((p) => Number(p.id) === Number(product.id))
    || computeCatalogInventory([product], companyShipments || [], orders || [])[0];
  const variantInventory = resolved?.variant
    ? inventoryProduct?.variants?.find((v) => Number(v.id) === Number(resolved.variant.id))?.inventory
    : null;
  const remaining = variantInventory?.remaining ?? inventoryProduct?.inventory?.remaining ?? null;
  if (remaining === null) return { known: false, quantity, remaining: null };
  const entered = variantInventory?.initial ?? inventoryProduct?.inventory?.initial ?? null;
  // v303: باقي المنصة مشتق (مدخلة − مرفوع بعد لحظة ضبط قديمة) وAPI
  // الشركة لا يعيد مخزونًا للقراءة، فإعادة التزويد عند الشركة لا تظهر
  // هنا ويصير الباقي صفرًا والمخزون اليدوي في المنصة والشركة موجودًا
  // (طلب 899: مدخلة 15 والباقي 0). ما دامت الكمية المدخلة ليست صفرًا
  // والمتغير له SKU يُرسل في shipmentProducts، فالشركة هي الحكم على
  // مخزونها لحظة الرفع: تقبل إن وُجد وترفض صراحة إن نفد، ورفضها لا
  // يرجع لرفع بلا SKU. الصفر المدخل صراحة ما زال يمنع قبل الإرسال.
  // المعيار لا تستلم SKU أصلًا فلا حكم مخزون عندها: باقي صفر يمنع.
  if (carrierAuthoritative && entered !== null && entered > 0 && /^\d+$/.test(String(resolved?.variant?.sku || ''))) {
    return { known: true, quantity, remaining, entered, carrierAuthoritative: true };
  }
  if (remaining < quantity) {
    const label = resolved?.variant?.variant_name
      ? `${product.sheet_name} — ${resolved.variant.variant_name}`
      : product.sheet_name;
    const initial = variantInventory?.initial ?? inventoryProduct?.inventory?.initial ?? null;
    throw Object.assign(new Error(
      `الطلب ${order.id}: المنتج غير متوفر في المخزن (${label}) — الباقي ${remaining} قطعة`
      + `${initial !== null ? ` من كمية مدخلة ${initial}` : ''} والطلبية تحتاج ${quantity} قطعة`
      + ' — إن كان مخزون شركة التوصيل مختلفًا حدّث كمية المتغير في «المخزون» ثم أعد الرفع'),
    { status: 409 });
  }
  return { known: true, quantity, remaining };
}

// تكلفة شراء القطع المسلّمة بالسعر الفعّال من قاعدتنا: بمعرف SKU أولًا،
// ثم اسم المنتج/المتغير المسجل أو مرادف شركة التوصيل للشحنات القديمة
// بلا SKU. إن عُرف المنتج وكانت أسعار متغيراته كلها واحدة أُخذت، وإن
// اختلفت ولم يُعرف المتغير أو غاب السعر فالتكلفة غير معروفة
// (known=false) فيظهر الربح «—» ولا تُحسب أي قطعة بصفر.
export function deliveredPurchaseCost(catalog, deliveredShipments = [], piecesOf = () => 1) {
  const bySku = new Map();
  for (const product of catalog || []) {
    for (const variant of product.variants || []) {
      if (variant.sku) bySku.set(normSku(variant.sku), { product, variant });
    }
  }
  let cost = 0;
  let known = true;
  let catalogLinked = 0;
  for (const x of deliveredShipments || []) {
    let hit = x.sku ? bySku.get(normSku(x.sku)) : null;
    let product = hit?.product || null;
    const desc = baseDescription(x.description);
    const sheetName = normName(x.sheet_product_name);
    const variantName = normName(x.variant_name);
    if (!product) {
      product = (catalog || []).find((pr) => {
        const name = normName(pr.sheet_name);
        return name && (name === sheetName || name === desc);
      }) || null;
    }
    if (!product) {
      const variantHits = (catalog || []).flatMap((pr) => (pr.variants || [])
        .filter((v) => {
          const name = normName(v.variant_name);
          return name && (name === variantName || name === desc || desc.includes(name));
        })
        .map((v) => ({ product: pr, variant: v })));
      const owners = [...new Set(variantHits.map((h) => h.product.id ?? h.product.sheet_name))];
      if (owners.length === 1) {
        product = variantHits[0].product;
        const longest = Math.max(...variantHits.map((h) => normName(h.variant.variant_name).length));
        const top = variantHits.filter((h) => normName(h.variant.variant_name).length === longest);
        if (top.length === 1) hit = top[0];
      }
    }
    if (!product) {
      for (const [sheet, aliases] of Object.entries(COMPANY_PRODUCT_ALIASES)) {
        const names = [sheet, ...aliases].map(normName);
        if ([desc, sheetName].some((h) => h && names.some((n) => h === n || h.includes(n)))) {
          product = (catalog || []).find((pr) => normName(pr.sheet_name) === normName(sheet)) || null;
          break;
        }
      }
    }
    if (!product) { known = false; continue; }
    catalogLinked++;
    let price = null;
    if (hit?.variant) price = effectivePurchasePrice(product, hit.variant);
    else if ((product.variants || []).length) {
      const prices = product.variants.map((v) => effectivePurchasePrice(product, v));
      if (prices.every((v) => v !== null && Number.isFinite(v))
        && new Set(prices).size === 1) price = prices[0];
    } else price = effectivePurchasePrice(product, null);
    if (price === null || !Number.isFinite(price)) known = false;
    else cost += price * piecesOf(x);
  }
  return { cost, known, catalogLinked };
}
