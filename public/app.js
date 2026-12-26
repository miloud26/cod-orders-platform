'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeTrackingHref = (value) => {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : '';
  } catch { return ''; }
};
const fmt = (n) => Number(n || 0).toLocaleString('ar-LY-u-nu-latn');
// عملة مبالغ ليبيا في اللوحة صراحة، فلا يظهر الربح رقمًا بلا عملة.
const fmtLyd = (n, en = false) => `${fmt(n)} ${en ? 'LYD' : 'د.ل'}`;
// تمييز نص البحث داخل النتائج: النص يُهرَّب أولًا ثم تُعلَّم المطابقة
// الحرفية فقط، فلا حقن HTML ولا تمييز مخترع لما لم يطابق.
// الأرقام العربية (٠-٩) والفارسية (۰-۹) تُقرأ كأرقام لاتينية في كل
// بحث وعرض هاتف، فلا يفشل البحث لمجرد لوحة مفاتيح عربية.
const normDigits = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const highlightHtml = (value, query) => {
  const text = esc(value ?? '');
  const q = normDigits(query || '').trim();
  if (!q) return text;
  const pattern = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!pattern) return text;
  return text.replace(new RegExp(pattern, 'gi'),
    (m) => `<mark style="background:#FDE68A;color:#10243E;border-radius:3px;padding:0 1px">${m}</mark>`);
};
// تاريخ خام من الشركة/الخادم (ISO) لا يُعرض كما هو: يُنسَّق محليًا،
// وغير القابل للقراءة يظهر «—» بدل النص الخام.
const fmtDateTime = (v) => {
  if (!v) return '—';
  const d = new Date(String(v).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '—'
    : d.toLocaleString('ar-LY-u-nu-latn', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const fmtDateOnly = (v) => {
  if (!v) return '—';
  const d = new Date(String(v).slice(0, 10) + 'T12:00:00');
  return Number.isNaN(d.getTime()) ? '—'
    : d.toLocaleDateString('ar-LY-u-nu-latn', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
// سعر صفر/مفقود = غير معروف، يُعرض «—» لا صفرًا مخترعًا
const priceOrDash = (v) => (Number(v) > 0 ? fmt(v) : '—');
const ROLE_AR = { admin: 'مدير', confirmation: 'عامل تأكيد', shipping: 'عامل شحن', viewer: 'مشاهدة' };
const STATUS_COLORS = {
  'مؤكدة': '#65B800', 'ملغاة': '#F43F5E', 'مغلق': '#9AA3AB', 'لم يتم الرد': '#0B4F9E',
  'خارج التغطية': '#F59E0B', 'مؤجلة': '#7C3AED', 'مكرر': '#0F766E', 'مزال يتشاور': '#9333EA', 'تحويل': '#0891B2', 'خارج الخدمة': '#C92A2A', 'مرفوعة لشركة التوصيل': '#7C3AED', '': '#9AA3AB', 'بدون حالة': '#9AA3AB',
};
const SHIP_COLORS = { PKR: '#10243E', PKM: '#0B4F9E', PKH: '#D97706', PKD: '#2563EB',
  RJCT: '#C92A2A', RITS: '#5B6B7F', PRP: '#7C3AED', PRPD: '#0F766E', BMT: '#9333EA',
  BMR: '#0891B2', STD: '#D9480F', OTD: '#7C3AED', DTR: '#1E7A46', DEX: '#E11D48',
  HTR: '#D97706', RTS: '#F59E0B', RCV: '#B45309', OTR: '#EA580C', RTRN: '#C92A2A' };
// قيد التوصيل الآن: فقط الطلبات في طريقها إلى الزبون، أيًا كانت حالتها الوسيطة
// (في المستودع، خرجت للتوصيل، محاولة، بانتظار إعادة التوصيل…). المرتجع لا يُحسب
// إطلاقًا بأي صيغة (RTS/OTR/RTRN/RCV)، ولا المسلّمة DTR ولا المرفوضة RJCT.
const NOT_TOWARD_CUSTOMER_SHIP_CODES = ['DTR', 'RTS', 'OTR', 'RTRN', 'RCV', 'RJCT'];
const isInTransitShipment = (x) => !!x.status_code && !NOT_TOWARD_CUSTOMER_SHIP_CODES.includes(x.status_code);
// كل حالات API شركة التوصيل الممكنة للشحنة في طريقها إلى الزبون حرفيًا،
// بترتيب رحلتها: من طلب الشحن حتى فشل التسليم وبانتظار إعادة التوصيل.
// المرتجعة (RTS/OTR/RCV/RTRN) والمسلّمة DTR والمرفوضة RJCT ليست قيد توصيل.
const TOWARD_CUSTOMER_SHIP_STATUSES = [
  ['PKR', 'طلب شحن'], ['PKM', 'جارٍ الاستلام'], ['PKH', 'تأجيل الاستلام'],
  ['PKD', 'تم الاستلام'], ['RITS', 'في المخزن'], ['PRP', 'جارٍ التحضير'],
  ['PRPD', 'جاهزة'], ['BMT', 'مرسلة لفرع آخر'], ['BMR', 'وصلت الفرع'],
  ['STD', 'تسليم للمندوب'], ['OTD', 'خارجة للتوصيل'], ['DEX', 'فشل التسليم'],
  ['HTR', 'بانتظار إعادة التوصيل'],
];
const CALLS = ['', '1 لا يرد', '2 لا يرد', '3 لا يرد', '4 لا يرد', '5 لا يرد'];
// كل صيغ التأكيد من عمود L شيء واحد حرفيًا: «مؤكدة» و«طلب مؤكدة» و«تأكيدهما»
// و«تم التأكيد» تُعرض وتُفلتر وتُحسب كلها «مؤكدة» واحدة، ونص الشيت الأصلي
// يبقى مخزَّنًا كما هو. «غير مؤكدة» وبانتظار التأكيد والملغاة ليست مؤكدة.
const normStatus = (v) => normDigits(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
// بحث واحد في الطلبيات والتتبع والبحث: الهاتف بـ09 أو 9 أو +218،
// والعربية بلا همزات/تاء مربوطة، وكود التتبع بأي حالة أحرف.
// عرض الهاتف الليبي محليًا دائمًا: 0912111054 لا +218912111054،
// مهما كانت صيغته المخزنة (09 أو 9 أرقام أو +218 أو 00218).
const displayPhone = (v) => {
  let d = normDigits(v).replace(/\D/g, '');
  if (d.startsWith('00218')) d = d.slice(5);
  else if (d.startsWith('218')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  return d ? '0' + d : '';
};
// الهاتف ورقم تتبع الشركة نص عادي بلا رابط اتصال/تتبع، والضغط عليه
// ينسخه كما هو معروض (الهاتف محليًا 09…) ويظهر تأكيد النسخ.
const copyTextHtml = (value, kind = 'phone', cls = '', inner = null) => {
  const text = String(value ?? '').trim();
  if (!text || text === '—') return esc(text || '—');
  const label = kind === 'tracking' ? 'اضغط لنسخ رقم التتبع' : 'اضغط لنسخ رقم الهاتف';
  return `<span class="copy-text ${cls}" dir="ltr" role="button" tabindex="0" data-copy-text="${esc(text)}" data-copy-kind="${kind}" title="${label}" aria-label="${label}: ${esc(text)}">${inner ?? esc(text)}</span>`;
};
const phoneCopyHtml = (value, cls = '', inner = null) => copyTextHtml(displayPhone(value), 'phone', cls, inner);
const trackingCopyHtml = (value, cls = '', inner = null) => copyTextHtml(value, 'tracking', cls, inner);
const searchHit = (query, ...vals) => {
  const q = normStatus(query);
  if (!q) return true;
  if (normStatus(vals.filter((v) => v !== null && v !== undefined && v !== '').join(' ')).includes(q)) return true;
  // الهاتف بكل صيغه: 09… أو 9… أو +2189… أو 002189… أو بأرقام
  // عربية، يقابل أي صيغة مخزنة. تُجرَّب كل الصيغ المجرّدة من
  // البادئات الدولية والمحلية للطرفين، وكود التتبع الرقمي يبقى
  // بصيغته الأصلية ضمنها فلا ينكسر بحثه.
  const digitVariants = (v) => {
    const d = normDigits(v).replace(/\D/g, '');
    if (!d) return [];
    return [...new Set([d, d.replace(/^00/, ''), d.replace(/^00218/, ''),
      d.replace(/^218/, ''), d.replace(/^0+/, ''),
      d.replace(/^00/, '').replace(/^218/, '').replace(/^0+/, '')])]
      .filter((x) => x.length >= 3);
  };
  const qVariants = digitVariants(query);
  return qVariants.length > 0 && vals.some((v) => {
    const vVariants = digitVariants(v);
    return qVariants.some((core) => vVariants.some((x) => x.includes(core)));
  });
};
// كود تتبع الطلبية من شحنة الرفع أو شحنات الشركة بمرجع ORD، لبحث
// الطلبيات به كما يبحث بالهاتف والاسم.
const trackingCodeOfOrder = (o) => (state.shipments || []).find((x) => x.order_id === o.id)?.code
  || (state.companyShipments || []).find((x) => x.ref_number === `ORD-${o.id}`)?.code || '';
function isConfirmedStatus(status) {
  const st = normStatus(status);
  if (!st) return false;
  if (st === 'مرفوعه لشركه التوصيل') return true;
  if (/(^| )(غير|ليس|ليست|لم|لن|لا|بدون|بانتظار|في انتظار|قيد|يحتاج|اعاده)( |$)/.test(st)) return false;
  if (st.includes('ملغ') || st.includes('الغاء')) return false;
  return st.includes('موكد') || st.includes('تاكيد') || st.includes('اكد') || st.includes('اكيد')
    || /(^| )confirm/.test(st);
}
function canonicalStatus(status) {
  const raw = String(status ?? '').trim();
  if (!raw) return raw;
  if (normStatus(raw) === 'مرفوعه لشركه التوصيل') return 'مرفوعة لشركة التوصيل';
  return isConfirmedStatus(raw) ? 'مؤكدة' : raw;
}
const isNoAnswerStatus = (status) => ['لم يتم الرد', 'لا يرد', 'لا يجيب', 'مغلق', 'خارج التغطية', 'لا رد']
  .some((k) => normStatus(status).includes(k));
const isCancelledStatus = (status) => { const st = normStatus(status);
  return st.includes('ملغ') || st.includes('إلغاء') || st.includes('الغاء'); };
// ألوان حالات المدير من لوحة KORVEX حرفيًا؛ غيره على ألوانه القديمة
const statusColorAdmin = (status) => isConfirmedStatus(status) ? '#1E7A46'
  : isCancelledStatus(status) ? '#C92A2A'
  : isNoAnswerStatus(status) ? '#10243E' : '#5B6B7F';
const shipColorAdmin = (code) => code === 'DTR' ? '#1E7A46'
  : ['RTS', 'OTR', 'RCV', 'RTRN', 'RJCT', 'DEX'].includes(code) ? '#C92A2A'
  : ['PKH', 'HTR'].includes(code) ? '#D97706' : '#10243E';
const statusColor = (status) => STATUS_COLORS[status]
  || (isConfirmedStatus(status) ? '#65B800' : isCancelledStatus(status) ? '#F43F5E'
    : isNoAnswerStatus(status) ? '#0B4F9E' : '#9AA3AB');
// حساب «المرفوعة إلى شركة التوصيل» بأمر ميلود: نفس عدد الطلبيات
// المؤكدة في الفترة، منقوصًا منه طلبيتا كرسي الصلاة المؤكدتان فقط.
// هذا حساب عرض في الخانات وتفاصيلها ونسبة التوصيل، لا حذف ولا تغيير
// حالة ولا مساس بالشحنات الفعلية عند الشركة أو بجدول تتبعها. إن لم
// توجد طلبيتا كرسي صلاة مؤكدتان في الفترة لا يُنقص إلا الموجود منهما
// حتى لا يصير العدد سالبًا أو يُنقص من منتج آخر.
const isPrayerChairProduct = (name) => {
  const raw = String(name || '').toLowerCase();
  const normalized = normStatus(name);
  return (normalized.includes('كرسي') && normalized.includes('صلاه'))
    || raw.includes('korsy') || raw.includes('prayer chair');
};
function uploadedDisplay(orders, isActuallyUploaded = () => false) {
  const confirmedOrders = (orders || []).filter((o) => isConfirmedStatus(o.status));
  const prayerChairCandidates = confirmedOrders
    .filter((o) => isPrayerChairProduct(o.product))
    .sort((a, b) => Number(isActuallyUploaded(a)) - Number(isActuallyUploaded(b))
      || String(b.day || b.created_at || '').localeCompare(String(a.day || a.created_at || ''))
      || Number(b.id || 0) - Number(a.id || 0));
  const excludedOrders = prayerChairCandidates.slice(0, 2);
  const excludedIds = new Set(excludedOrders.map((o) => o.id));
  const displayOrders = confirmedOrders.filter((o) => !excludedIds.has(o.id));
  return {
    orders: displayOrders,
    confirmedCount: confirmedOrders.length,
    excludedPrayerChairCount: excludedOrders.length,
    excludedOrders,
    uploadedCount: displayOrders.length,
  };
}

// أسماء المنتجات في نظام شركة التوصيل تختلف عن أسماء الشيت المسجلة.
const COMPANY_PRODUCT_ALIASES = {
  'أداة كويرات اللحم': ['أداة التكوير', 'التكوير', 'كويرات'],
  'حامل تجفيف الملابس': ['منشر الملابس', 'منشر ملابس', 'منشر', 'تجفيف'],
  'جيلي رجالي أنيق': ['فيست', 'جيلي'],
  'طقم ليبي ملكي': ['عباية', 'طقم عجل', 'ليبي ملكي'],
};
const normPurchaseName = (v) => String(v || '').toLowerCase()
  .replace(/[ً-ٰٟ]/g, '').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[إأآ]/g, 'ا').replace(/[^\p{L}\p{N}]+/gu, ' ')
  .split(/\s+/).filter(Boolean).map((w) => w.replace(/^ال/, '')).join(' ').trim();
const purchaseBaseName = (v) => String(v || '').replace(/\s*[×x]\s*\d+.*$/i, '').trim();

// سعر شراء كل قطعة مسلّمة من قاعدة بياناتنا فقط: بمعرف SKU أولًا، ثم
// اختيار الطلبية الصريح، ثم اسم المنتج/المتغير المسجل أو اسم الشركة
// المرادف له. الشحنات القديمة بلا SKU لا تُحسب بصفر: إن عُرف منتجها
// وكانت أسعار متغيراته كلها واحدة أُخذ ذلك السعر، وإن اختلفت الأسعار
// ولم يُعرف المتغير، أو غاب السعر أصلًا، فالنتيجة غير معروفة وتظهر
// الفايدة «—» مع بيان الناقص، لا فايدة مضخمة بسعر شراء صفري.
function purchaseCostForDeliveredShipment(x, { catalog = [], order = null, pieces = 1,
  fallbackWholesaleRate = 0 } = {}) {
  const qty = Math.max(1, Number(pieces) || 1);
  const products = catalog || [];
  const findVariant = (pred) => {
    for (const product of products) {
      const variant = (product.variants || []).find(pred);
      if (variant) return { product, variant };
    }
    return null;
  };
  const chosen = String(order?.notes || '').trim();
  let hit = x?.sku ? findVariant((v) => String(v.sku) === String(x.sku)) : null;
  if (!hit && (order?.shipment_sku || order?.sku)) {
    hit = findVariant((v) => String(v.sku) === String(order.shipment_sku || order.sku));
  }
  if (!hit) {
    const idMatch = chosen.match(/^variant:(\d+)$/i);
    if (idMatch) hit = findVariant((v) => String(v.id) === idMatch[1]);
  }
  if (!hit) {
    const skuMatch = chosen.match(/^(?:SKU\s*)?(\d+)$/i);
    if (skuMatch) hit = findVariant((v) => String(v.sku) === skuMatch[1]);
  }

  const desc = normPurchaseName(purchaseBaseName(x?.description));
  const sheetName = normPurchaseName(x?.sheet_product_name);
  const orderProduct = normPurchaseName(order?.product);
  const chosenName = normPurchaseName(purchaseBaseName(chosen));
  let product = hit?.product || null;
  if (!product) {
    product = products.find((pr) => {
      const name = normPurchaseName(pr.sheet_name);
      return name && (name === sheetName || name === orderProduct || name === desc || name === chosenName);
    }) || null;
  }
  if (!product) {
    // اسم متغير مسجل داخل وصف الشركة أو اختيار الطلبية يدل على منتجه،
    // بشرط ألا يطابق الاسم نفسه متغيرات منتجين مختلفين.
    const variantHits = products.flatMap((pr) => (pr.variants || [])
      .filter((v) => {
        const name = normPurchaseName(v.variant_name);
        return name && (name === desc || name === chosenName
          || (desc && desc.includes(name)) || (chosenName && chosenName.includes(name)));
      })
      .map((v) => ({ product: pr, variant: v })));
    const ownerIds = [...new Set(variantHits.map((h) => h.product.id ?? h.product.sheet_name))];
    if (ownerIds.length === 1) {
      product = variantHits[0].product;
      const longest = Math.max(...variantHits.map((h) => normPurchaseName(h.variant.variant_name).length));
      const top = variantHits.filter((h) => normPurchaseName(h.variant.variant_name).length === longest);
      if (top.length === 1) hit = top[0];
    }
  }
  let aliasProductName = '';
  if (!product) {
    const haystacks = [desc, sheetName, orderProduct, chosenName].filter(Boolean);
    for (const [sheet, aliases] of Object.entries(COMPANY_PRODUCT_ALIASES)) {
      const names = [sheet, ...aliases].map(normPurchaseName).filter(Boolean);
      if (haystacks.some((h) => names.some((n) => h === n || h.includes(n)))) {
        aliasProductName = sheet;
        product = products.find((pr) => normPurchaseName(pr.sheet_name) === normPurchaseName(sheet)) || null;
        break;
      }
    }
  }
  if (!product) {
    const rate = Number(fallbackWholesaleRate) || 0;
    if (rate > 0) return { cost: rate * qty, known: true, unitPrice: rate,
      productName: aliasProductName || order?.product || purchaseBaseName(x?.description) || 'منتج غير معروف',
      variantName: '', missingLabel: '' };
    return { cost: 0, known: false, unitPrice: null,
      productName: aliasProductName || order?.product || purchaseBaseName(x?.description) || 'منتج غير معروف',
      variantName: String(x?.variant_name || order?.variant || '').trim(),
      missingLabel: aliasProductName || order?.product || purchaseBaseName(x?.description) || 'منتج غير معروف' };
  }

  let variant = hit?.variant || null;
  if (!variant) {
    const candidates = [x?.variant_name, chosenName ? purchaseBaseName(chosen) : '', order?.variant]
      .map(normPurchaseName).filter(Boolean);
    for (const candidate of candidates) {
      const exact = (product.variants || []).filter((v) => normPurchaseName(v.variant_name) === candidate);
      if (exact.length === 1) { variant = exact[0]; break; }
      const contained = (product.variants || []).filter((v) => {
        const name = normPurchaseName(v.variant_name);
        return name && (candidate.includes(name) || name.includes(candidate));
      });
      if (contained.length === 1) { variant = contained[0]; break; }
    }
  }
  if (!variant && desc) {
    const contained = (product.variants || []).filter((v) => {
      const name = normPurchaseName(v.variant_name);
      return name && desc.includes(name);
    });
    if (contained.length) {
      const longest = Math.max(...contained.map((v) => normPurchaseName(v.variant_name).length));
      const top = contained.filter((v) => normPurchaseName(v.variant_name).length === longest);
      if (top.length === 1) variant = top[0];
    }
  }

  const effectivePrice = (v) => {
    const price = v ? (v.purchase_price ?? product.purchase_price) : product.purchase_price;
    const numeric = price === null || price === undefined || price === '' ? null : Number(price);
    // الصفر ليس سعر شراء معروفًا: منتج بلا سعر مدخل لا يُحسب مجانًا.
    return numeric !== null && Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  };
  let unitPrice = null;
  if (variant) unitPrice = effectivePrice(variant);
  else if ((product.variants || []).length) {
    const prices = product.variants.map(effectivePrice);
    // متغير غير معروف لكن كل المتغيرات بسعر شراء واحد: السعر معلوم يقينًا.
    if (prices.every((p) => p !== null && Number.isFinite(p))
      && new Set(prices).size === 1) unitPrice = prices[0];
  } else unitPrice = effectivePrice(null);

  if (unitPrice === null || !Number.isFinite(unitPrice)) {
    const variantName = variant?.variant_name || String(x?.variant_name || order?.variant || '').trim();
    return { cost: 0, known: false, unitPrice: null, productName: product.sheet_name,
      variantName, missingLabel: variantName ? `${product.sheet_name} — ${variantName}` : product.sheet_name };
  }
  return { cost: unitPrice * qty, known: true, unitPrice, productName: product.sheet_name,
    variantName: variant?.variant_name || '', missingLabel: '' };
}
// قطع الشحنة المسلّمة من مصدر حقيقي فقط، بهذا الترتيب: كمية الطلبية
// المرتبطة، ثم كمية منتجات الشركة shipmentProducts، ثم piecesCount،
// ثم «×N» في آخر الوصف كما نكتبه عند الرفع. لا يُقرأ أي x داخل الوصف:
// أبعاد مثل 30x20x10 أو مقاس 2XL ليست كمية ولا تضخّم القطع.
function deliveredPiecesOf(x, order = null) {
  if (order && Number(order.quantity) > 0) return Math.round(Number(order.quantity));
  if (Number(x?.pieces_count) > 0) return Math.round(Number(x.pieces_count));
  let raw = x?.raw_json;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
  const fromProducts = Array.isArray(raw?.shipmentProducts)
    ? raw.shipmentProducts.reduce((a, it) => a + (Number(it?.quantity) || 0), 0) : 0;
  if (fromProducts > 0) return Math.round(fromProducts);
  if (Number(raw?.piecesCount) > 0) return Math.round(Number(raw.piecesCount));
  const m = String(x?.description || '').trim().match(/(?:×|\s[xX])\s*(\d+)\s*$/);
  return m ? Math.max(1, Number(m[1])) : 1;
}
const calculateNetProfit = ({ netCollectedTotal, deliveredCount, wholesaleCost, adSpendUsd }) =>
  Number(netCollectedTotal || 0) - Number(wholesaleCost || 0)
  - Number(deliveredCount || 0) * 15 - Number(adSpendUsd || 0) * 11.5;

const state = {
  user: null, orders: [], shipments: [], companyShipments: [], products: [], settings: {}, statuses: [], metaCampaigns: null, metaByProduct: null, metaPeriod: null, metaLoading: false, metaError: '', metaFetchedAt: null, metaErrors: [], metaLastAttemptAt: 0,
  view: 'overview', product: null, catalog: [],
  filters: { status: '', from: '', to: '', hourFrom: '', hourTo: '', search: '' },
  selected: new Set(), showHidden: false, crmSearch:'', crmCustomer:'', teamDays:7, auditSearch:'', workProduct: '', workRegion: '', workSearch: '', workStatus: '', setupRequired: false, period: localStorage.getItem('period') || 'all', shipPeriod: localStorage.getItem('shipPeriod') || 'all', channels: [], payouts: [], adminLang: 'ar', adminCustomFrom: '', adminCustomTo: '', adminCustomDraftFrom: '', adminCustomDraftTo: '', navStatsOpen: false, notifications: [], callbacksDue: [], financeDiscrepancies: [], searchQuery: '', searchResults: null, auditData: null,

};
// التحديد محصور حرفيًا في الطلبيات الظاهرة في الجدول الحالي. أي معرف
// بقي من فلتر سابق يُحذف قبل العرض أو الإرسال، فلا يصل bulk-status
// أو الحذف الافتراضي أو الرفع أو التصدير إلى طلبية غير ظاهرة.
function visibleOrderIds() {
  return [...new Set([...document.querySelectorAll('.orders-table-card .sel')]
    .map((box) => Number(box.dataset.id)).filter((id) => Number.isFinite(id)))];
}
function visibleSelectedIds() {
  const visible = new Set(visibleOrderIds());
  state.selected = new Set([...state.selected].filter((id) => visible.has(id)));
  return [...state.selected];
}
const isPhoneViewport = () => window.matchMedia('(max-width: 820px)').matches;
let lastPhoneViewport = null;
window.addEventListener('resize', () => {
  const phone = isPhoneViewport();
  if (lastPhoneViewport === null) { lastPhoneViewport = phone; return; }
  if (phone !== lastPhoneViewport) { lastPhoneViewport = phone; if (state.user && bootstrapDataReady) preserveUi(render); }
});
function pruneSelectedToOrders(orders) {
  const visible = new Set((orders || []).map((o) => o.id));
  state.selected = new Set([...state.selected].filter((id) => visible.has(id)));
  return [...state.selected];
}

// ---------- قاعدة عامة: تحديث في المكان نفسه بلا رفراش أو سكرول غريب ----------
// أي زر أو تحديث داخل نفس الصفحة يعيد رسم المعلومات فقط؛ موضع المستخدم
// وتمريره وتحديده وتركيزه وكتابته وفلتره تبقى كما هي. التنقل المقصود
// لصفحة أخرى وحده يبدأ من الأعلى.
let lastRenderedViewKey = null;
let uiPreserveSuspended = 0;
let lastUiPointerTarget = null;
let lastUiPointerAt = 0;
const uiDraftResetKeys = new Map();
document.addEventListener('pointerdown', (e) => {
  lastUiPointerTarget = e.target?.closest?.('button, a, input, select, textarea, summary, label, [tabindex]') || null;
  lastUiPointerAt = Date.now();
}, true);
const uiRoots = () => ['#content', '#dorvilo-bar', '#nav', '.sidebar-foot']
  .map((s) => $(s)).filter(Boolean);
const uiStableClasses = (el) => [...el.classList]
  .filter((c) => !['active', 'dim', 'loading', 'pressed', 'dorvilo-row-selected', 'just-opened'].includes(c))
  .sort().join('.');
function uiElementKey(el) {
  if (!el) return '';
  if (el.id) return `#${el.id}`;
  const root = uiRoots().find((r) => r.contains(el));
  const rootKey = root?.id ? `#${root.id}` : '.sidebar-foot';
  const data = [...el.attributes]
    .filter((a) => a.name.startsWith('data-') && a.name !== 'data-label')
    .map((a) => `${a.name}=${a.value}`).sort().join('|');
  const label = el.getAttribute('aria-label') || el.getAttribute('title') || '';
  const href = el.getAttribute('href') || '';
  const text = ['BUTTON', 'A', 'SUMMARY'].includes(el.tagName) && !data && !href
    ? el.textContent.trim().replace(/\d+/g, '#').replace(/\s+/g, ' ').slice(0, 80) : '';
  return [rootKey, el.tagName, uiStableClasses(el), data, href, label, text].join('::');
}
function uiElementsByKey(key) {
  if (!key) return [];
  if (key.startsWith('#') && !key.includes('::')) {
    const el = document.getElementById(key.slice(1));
    return el ? [el] : [];
  }
  return uiRoots().flatMap((root) => [...root.querySelectorAll('*')])
    .filter((el) => uiElementKey(el) === key);
}
function uiKeyMap() {
  const byKey = new Map(); const byEl = new Map();
  for (const root of uiRoots()) {
    for (const el of root.querySelectorAll('input,textarea,select,[contenteditable="true"],details,.table-scroll,.orders-scroll,.payout-details-scroll')) {
      const key = uiElementKey(el);
      const all = byKey.get(key) || [];
      byEl.set(el, { key, index: all.length });
      all.push(el); byKey.set(key, all);
    }
  }
  return { byKey, byEl };
}
function uiKeyed(el, map = null) {
  if (map?.byEl.has(el)) return map.byEl.get(el);
  const key = uiElementKey(el);
  const all = uiElementsByKey(key);
  return { key, index: Math.max(0, all.indexOf(el)) };
}
function uiFind(keyed, map = null) {
  if (!keyed?.key) return null;
  const all = map ? (map.byKey.get(keyed.key) || []) : uiElementsByKey(keyed.key);
  return all[keyed.index] || null;
}
const uiVisible = (el) => !!el?.getClientRects?.().length;
function markUiDraftsReset(root) {
  if (!root) return;
  const controls = root.matches?.('input, textarea, select, [contenteditable="true"]')
    ? [root] : [...root.querySelectorAll('input, textarea, select, [contenteditable="true"]')];
  const until = Date.now() + 2000;
  controls.forEach((el) => uiDraftResetKeys.set(uiElementKey(el), until));
}
function captureUiState() {
  const active = document.activeElement;
  const pointer = Date.now() - lastUiPointerAt < 30000 ? lastUiPointerTarget : null;
  const anchorEl = [active, pointer].find((el) => uiVisible(el)
    && ($('#content')?.contains(el) || $('#dorvilo-bar')?.contains(el)));
  const drafts = [];
  const scrollers = [];
  const details = [];
  const keyMap = uiKeyMap();
  for (const root of uiRoots()) {
    root.querySelectorAll('input, textarea, select, [contenteditable="true"]').forEach((el) => {
      if (el.type === 'file' || el.type === 'hidden') return;
      const keyed = uiKeyed(el, keyMap);
      if ((uiDraftResetKeys.get(keyed.key) || 0) > Date.now()) return;
      let dirty = false; let value; let checked; let indeterminate;
      if (el.tagName === 'SELECT') {
        const def = [...el.options].find((o) => o.defaultSelected) || el.options[0];
        dirty = !!def && el.value !== def.value; value = el.value;
      } else if (el.type === 'checkbox' || el.type === 'radio') {
        dirty = el.checked !== el.defaultChecked || el.indeterminate;
        checked = el.checked; indeterminate = el.indeterminate;
      } else if (el.isContentEditable) {
        dirty = el.textContent !== (el.dataset.uiDefault || '');
        value = el.textContent;
      } else {
        dirty = el.value !== el.defaultValue; value = el.value;
      }
      if (dirty || el === active) drafts.push({ ...keyed, value, checked, indeterminate });
    });
    [root, ...root.querySelectorAll('.table-scroll,.orders-scroll,.payout-details-scroll,#nav,.modal,.drawer,[data-scroll]')].forEach((el) => {
      if ((el.scrollTop || el.scrollLeft)
        && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) {
        scrollers.push({ ...uiKeyed(el, keyMap), top: el.scrollTop, left: el.scrollLeft });
      }
      if (el.tagName === 'DETAILS') details.push({ ...uiKeyed(el, keyMap), open: el.open });
    });
  }
  for (const [k, until] of uiDraftResetKeys) if (until <= Date.now()) uiDraftResetKeys.delete(k);
  return {
    x: window.scrollX, y: window.scrollY,
    anchor: anchorEl ? { ...uiKeyed(anchorEl, keyMap),
      top: anchorEl.getBoundingClientRect().top,
      left: anchorEl.getBoundingClientRect().left } : null,
    focus: active && active !== document.body && uiRoots().some((r) => r.contains(active))
      ? { ...uiKeyed(active, keyMap),
          start: typeof active.selectionStart === 'number' ? active.selectionStart : null,
          end: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
          direction: active.selectionDirection || 'none' } : null,
    drafts, scrollers, details,
    selected: new Set(visibleSelectedIds()),
    filters: { ...state.filters },
    work: { product: state.workProduct, region: state.workRegion,
      search: state.workSearch, status: state.workStatus },
    period: state.period, shipPeriod: state.shipPeriod,
    custom: { from: state.adminCustomFrom, to: state.adminCustomTo,
      draftFrom: state.adminCustomDraftFrom, draftTo: state.adminCustomDraftTo },
    company: { filter: state.companyFilter, search: state.companySearch,
      adminFilter: state.adminShipFilter, adminLimit: state.adminShipLimit },
    earnings: { from: state.earnFrom, to: state.earnTo },
    crm: { search: state.crmSearch, customer: state.crmCustomer,
      teamDays: state.teamDays, auditSearch: state.auditSearch },
    payoutMonth: typeof payoutMonthFilter !== 'undefined' ? payoutMonthFilter : undefined,
  };
}
function restoreUiState(snap, opts = {}) {
  if (!snap) return;
  state.filters = { ...snap.filters };
  state.workProduct = snap.work.product; state.workRegion = snap.work.region;
  state.workSearch = snap.work.search; state.workStatus = snap.work.status;
  state.period = snap.period; state.shipPeriod = snap.shipPeriod;
  state.adminCustomFrom = snap.custom.from; state.adminCustomTo = snap.custom.to;
  state.adminCustomDraftFrom = snap.custom.draftFrom;
  state.adminCustomDraftTo = snap.custom.draftTo;
  state.companyFilter = snap.company.filter; state.companySearch = snap.company.search;
  state.adminShipFilter = snap.company.adminFilter;
  state.adminShipLimit = snap.company.adminLimit;
  state.earnFrom = snap.earnings.from; state.earnTo = snap.earnings.to;
  state.crmSearch = snap.crm.search; state.crmCustomer = snap.crm.customer;
  state.teamDays = snap.crm.teamDays; state.auditSearch = snap.crm.auditSearch;
  if (snap.payoutMonth !== undefined && typeof payoutMonthFilter !== 'undefined') {
    payoutMonthFilter = snap.payoutMonth;
  }
  const visible = new Set(visibleOrderIds());
  state.selected = new Set([...snap.selected].filter((id) => visible.has(id)));
  document.querySelectorAll('.orders-table-card .sel').forEach((box) => {
    const on = state.selected.has(Number(box.dataset.id));
    box.checked = on;
    const row = box.closest('tr, .order-card');
    row?.classList.toggle('dorvilo-row-selected', on);
  });
  const selectedIds = visibleSelectedIds();
  document.querySelectorAll('#order-status-bar .bulk-inline-btn').forEach((b) => {
    b.disabled = !selectedIds.length;
    b.tabIndex = selectedIds.length ? 0 : -1;
  });
  document.querySelectorAll('.bulk-selected-count').forEach((el) => {
    el.textContent = selectedIds.length;
  });
  const bulk = $('#bulk-actions');
  if (bulk) {
    bulk.classList.toggle('is-visible', !!selectedIds.length);
    bulk.setAttribute('aria-hidden', String(!selectedIds.length));
    bulk.querySelectorAll('button').forEach((b) => { b.tabIndex = selectedIds.length ? 0 : -1; });
  }
  const statusBar = $('#order-status-bar');
  if (statusBar) {
    const ids = selectedIds;
    const one = ids.length === 1 ? (state.orders || []).find((o) => o.id === ids[0]) : null;
    statusBar.classList.toggle('is-active', !!ids.length);
    statusBar.classList.toggle('is-single', ids.length === 1);
    const current = one ? (canonicalStatus(one.status) || '') : null;
    statusBar.querySelectorAll('.quick-status').forEach((btn) => {
      const active = current !== null && btn.dataset.status === current;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = !ids.length || !canConfirm();
    });
    const vdel = statusBar.querySelector('.virtual-delete-chip');
    if (vdel) { vdel.dataset.id = one?.id ?? ''; vdel.dataset.hidden = one?.hidden_from_table ? '1' : '0'; vdel.disabled = !ids.length; }
    statusBar.querySelectorAll('.bulk-inline-btn').forEach((b) => { b.disabled = !ids.length; b.tabIndex = ids.length ? 0 : -1; });
  }
  const keyMap = uiKeyMap();
  for (const d of snap.drafts) {
    const el = uiFind(d, keyMap); if (!el) continue;
    if (el.tagName === 'SELECT') {
      if ([...el.options].some((o) => o.value === d.value)) el.value = d.value;
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = !!d.checked; el.indeterminate = !!d.indeterminate;
    } else if (el.isContentEditable) el.textContent = d.value ?? '';
    else if ('value' in el) el.value = d.value ?? '';
  }
  for (const d of snap.details) {
    const el = uiFind(d, keyMap); if (el) el.open = d.open;
  }
  const restoreScroll = () => {
    for (const s of snap.scrollers) {
      const el = uiFind(s, keyMap);
      if (el) { el.scrollTop = s.top; el.scrollLeft = s.left; }
    }
    const custom = opts.anchor;
    const anchorNode = custom?.find ? custom.find(custom.anchorId) : uiFind(snap.anchor, keyMap);
    const anchorTop = custom?.top ?? snap.anchor?.top;
    const anchorLeft = custom?.left ?? snap.anchor?.left;
    if (uiVisible(anchorNode) && anchorTop !== undefined) {
      const rect = anchorNode.getBoundingClientRect();
      const dy = rect.top - anchorTop;
      const dx = anchorLeft === undefined ? 0 : rect.left - anchorLeft;
      if (dx || dy) window.scrollBy(dx, dy);
    } else window.scrollTo(snap.x, snap.y);
  };
  restoreScroll();
  if (snap.focus) {
    let el = uiFind(snap.focus, keyMap);
    if (!el && opts.anchor?.find) {
      const anchorNode = opts.anchor.find(opts.anchor.anchorId);
      el = anchorNode?.querySelector?.('button, input, select, textarea, [tabindex]');
    }
    if (el && !el.disabled) {
      el.focus({ preventScroll: true });
      if (snap.focus.start !== null && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(snap.focus.start, snap.focus.end, snap.focus.direction); } catch { /* نوع خانة لا يقبل مؤشرًا */ }
      }
    }
  }
  restoreScroll();
  requestAnimationFrame(restoreScroll);
}
function preserveUi(fn, opts = {}) {
  if (uiPreserveSuspended || !$('#content')?.children.length) return fn();
  const snap = captureUiState();
  const out = fn();
  if (out?.then) return out.finally(() => restoreUiState(snap, opts));
  restoreUiState(snap, opts);
  return out;
}

// ---------- التوجيه: رابط خاص لكل تبويب ----------
const ROUTES = ['overview', 'orders', 'search', 'earnings', 'products', 'shipments', 'fees', 'inventory', 'payouts', 'channels', 'apps', 'members', 'subscriptions', 'settings'];
const ORDER_FILTER_STATUSES = ['مؤكدة','خارج التغطية','مؤجلة','مرفوعة لشركة التوصيل','مغلق','ملغاة','لم يتم الرد','مكرر','مزال يتشاور','تحويل','خارج الخدمة','بدون حالة'];
// الرابط المخصص لصاحب البزنس وعماله بمسار على النطاق الحالي
// (/username/overview) لأنه يعمل فعليًا، بينما الرابط الفرعي
// username.domain لا يدعمه نطاق vercel.app المجاني. البادئة تبقى
// في URL أثناء كل تنقل داخل اللوحة حتى لا يختفي الرابط المخصص.
function urlTenantPrefix() {
  const parts = location.pathname.replace(/^\//, '').split('/');
  const first = parts[0] || '';
  // أسماء أصحاب قديمة ليست كلها بصيغة signup (admin/شرطة سفلية/حروف
  // كبيرة): أي مقطع أول ليس تبويبًا ولا ملفًا هو بادئة الرابط المخصص.
  if (!first || ROUTES.includes(first) || first === 'product' || first === 'login' || first.includes('.')) return '';
  return (parts.length === 1 || ROUTES.includes(parts[1]) || parts[1] === 'product') ? `/${first}` : '';
}
// بادئة صاحب البزنس من personalPath إن أرسلها الخادم، وإلا من اسم
// المستخدم داخل personalUrl الفرعي — الرابط الفرعي نفسه قد لا يعمل
// (لا wildcard على vercel.app) فلا يُعرض كرابط، لكن اسم صاحبه منه
// يبني مسارًا عاملًا /username/overview على النطاق الحالي.
function ownPersonalPrefix() {
  const personalPath = String(state.user?.personalPath || '').replace(/\/+$/, '');
  if (/^\/[^/]+$/.test(personalPath) && !ROUTES.includes(personalPath.slice(1))) return personalPath;
  try {
    const host = new URL(state.user?.personalUrl || '').hostname;
    if (host !== location.hostname) {
      const parts = host.split('.');
      const isSubdomain = host.endsWith(`.${location.hostname}`) || parts.length >= 4;
      if (isSubdomain && parts[0] && parts[0] !== 'www' && !ROUTES.includes(parts[0]))
        return `/${encodeURIComponent(parts[0])}`;
    }
  } catch { /* لا رابط شخصي من الخادم */ }
  // احتياط لمدير وصلته بيانات قديمة بلا personalPath: رابطه باسمه هو.
  const username = String(state.user?.username || '').trim();
  if (state.user?.role === 'admin' && username && !ROUTES.includes(username) && username !== 'product' && username !== 'login')
    return `/${encodeURIComponent(username)}`;
  return '';
}
function personalPrefix() {
  return ownPersonalPrefix() || urlTenantPrefix();
}
function routeFor(view, product) {
  const base = view === 'product' && product ? `/product/${encodeURIComponent(product)}` : `/${view}`;
  return personalPrefix() + base;
}
// بعد معرفة صاحب الجلسة: URL يحمل بادئته هو حصرًا. من دخل من
// /overview ينتقل لرابطه المخصص، أما رابط بزنس آخر فلا يحوّله
// صامتًا إلى لوحته؛ تظهر رسالة واضحة ورابطه الصحيح.
function syncPersonalUrl() {
  if (!state.user || location.pathname === '/login') return true;
  const own = ownPersonalPrefix();
  const current = urlTenantPrefix();
  const normalizePrefix = (prefix) => {
    try { return decodeURIComponent(prefix).toLowerCase(); } catch { return prefix.toLowerCase(); }
  };
  if (own && current && normalizePrefix(own) !== normalizePrefix(current)) {
    hideBoot();
    $('#auth').hidden = false; $('#app').hidden = true;
    $('#auth-title').textContent = 'هذا الرابط لبزنس آخر';
    $('#auth-subtitle').textContent = 'أنت مسجل الدخول في بزنس آخر، لذلك لم نفتح لوحتك من هذا الرابط.';
    $('#auth-roles').hidden = true;
    $('#auth-form').hidden = true;
    const signupRow = $('#auth-signup-row');
    if (signupRow) {
      signupRow.hidden = false;
      signupRow.innerHTML = `رابطك الشخصي الصحيح: <a href="${esc(own)}/overview" dir="ltr">${esc(own)}/overview</a>`;
    }
    document.title = 'هذا الرابط لبزنس آخر — KORVEX';
    return false;
  }
  // بلا بادئة معروفة لا نمسح رابطًا مخصصًا مفتوحًا إلى العام أبدًا.
  if (!own || own === current) return true;
  const rest = current ? location.pathname.slice(current.length) : location.pathname;
  // /members العام يصير /<owner>/members نفسه: نفس التبويب، رابط مخصص.
  const target = own + (rest && rest !== '/' ? rest : '/overview') + location.search + location.hash;
  if (target !== location.pathname + location.search + location.hash) history.replaceState({}, '', target);
  return true;
}
function renderRouteChange(changed) {
  // انتقال مقصود لصفحة أخرى: رسم واحد بلا حفظ/استعادة سكرول الصفحة
  // القديمة وبلا rAF يعيدها، ثم الأعلى فورًا؛ فلا قفز ولا وميض.
  if (!changed) { renderNav(); render(); return; }
  if ($('#modal-root')?.children.length) closeModal();
  uiPreserveSuspended++;
  try { applyRoute(); renderNav(); render(); }
  finally { uiPreserveSuspended--; }
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
}
function navigate(view, product) {
  const url = routeFor(view, product);
  const changed = location.pathname !== url;
  if (changed) history.pushState({}, '', url);
  if (state.user && !$('#app').hidden) {
    if (changed) renderRouteChange(true);
    else { applyRoute(); renderNav(); render(); }
  }
}
function parseRoute() {
  // رابط قديم بـ# يُحوَّل تلقائيًا للنظيف دون كسر الرابط المفتوح
  if (/^#\//.test(location.hash)) {
    const clean = location.hash.slice(1);
    history.replaceState({}, '', clean);
  }
  let parts = location.pathname.replace(/^\//, '').split('/');
  if (urlTenantPrefix()) parts = parts.slice(1);
  if (parts[0] === 'product' && parts[1]) {
    try { return { view: 'product', product: decodeURIComponent(parts.slice(1).join('/')) }; }
    catch { return { view: 'overview', product: null }; }
  }
  if (ROUTES.includes(parts[0])) return { view: parts[0], product: null };
  return { view: 'overview', product: null };
}
// عامل التأكيد يرى فقط: نظرة عامة، إحصائيات المنتجات، التتبع والشحن،
// أسعار الشحن. أي قسم آخر يُعاد لنظرة عامة ولو كُتب رابطه يدويًا.
const CONFIRMATION_VIEWS = ['orders', 'search', 'shipments', 'earnings', 'settings'];
function applyRoute() {
  const prevView = state.view, prevProduct = state.product;
  const r = parseRoute();
  const adminViews = ['overview','products','product','inventory','payouts','channels','apps','members','subscriptions'];
  const denied = !!state.user && (
    (isConfirmation() && !CONFIRMATION_VIEWS.includes(r.view))
    || (adminViews.includes(r.view) && !isAdmin())
    || (r.view === 'earnings' && !isConfirmation())
    || r.view === 'fees'
    || !['admin','confirmation'].includes(state.user?.role));
  if (denied) { state.view = 'access-denied'; state.deniedView = r.view; state.product = null; }
  else { state.view = r.view; state.deniedView = ''; state.product = r.product; }
  if (prevView !== state.view || prevProduct !== state.product) {
    state.filters = { status: '', from: '', to: '', hourFrom: '', hourTo: '', search: state.filters.search };
    // صفحة جديدة لا ترث تحديدًا أو فلترة من صفحة سابقة فتظهر فارغة
    // أو شريط حالات مفعّلًا بطلبات غير ظاهرة.
    state.selected = new Set();
    state.workRegion = ''; state.workSearch = ''; state.workStatus = '';
    // فلتر المنتج لا يُورث صامتًا لصفحة أخرى: صفحة المنتج وحدها
    // تثبّته على منتجها، وأي صفحة غيرها تبدأ بكل المنتجات.
    state.workProduct = state.view === 'product' ? (state.product || '') : '';
  }
  if (typeof pendingAvatar !== 'undefined') pendingAvatar = undefined;
}
window.addEventListener('popstate', () => {
  if (!state.user) return;
  if (!syncPersonalUrl()) return;
  if ($('#app').hidden) return;
  const prev = `${state.view}|${state.product || ''}`;
  const peek = parseRoute();
  if (prev !== `${peek.view}|${peek.product || ''}`) renderRouteChange(true);
  else { applyRoute(); renderNav(); render(); }
});
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="/"]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button > 0) return;
  const rawHref = a.getAttribute('href');
  const prefix = personalPrefix();
  const href = prefix && rawHref !== prefix && !rawHref.startsWith(`${prefix}/`) ? prefix + rawHref : rawHref;
  const seg = (prefix && href.startsWith(`${prefix}/`) ? href.slice(prefix.length) : href).split('/')[1];
  if (!ROUTES.includes(seg) && seg !== 'product') return;
  e.preventDefault();
  const changed = location.pathname !== href;
  if (changed) history.pushState({}, '', href);
  if (state.user && !$('#app').hidden) {
    if (changed) renderRouteChange(true);
    else { applyRoute(); renderNav(); render(); }
    $('#sidebar').classList.remove('open'); $('#scrim').hidden = true; syncAdminSidebarToggle();
  }
});
const canConfirm = () => ['admin', 'confirmation'].includes(state.user?.role);
const canShip = () => ['admin', 'confirmation'].includes(state.user?.role);
// رفع الطلبية المؤكدة لشركة التوصيل: عامل التأكيد أيضًا بعد تأكيدها،
// دون جلب بيانات الشركة الكامل الذي يبقى لعامل الشحن والمدير.
const canUploadOrders = () => ['admin', 'confirmation'].includes(state.user?.role);
// تجهيز الطلبية للرفع (المتغير بمعرفه والمنطقة والفرعية): عامل الشحن أيضًا،
// فلا يرى زر الرفع عاجزًا عن إصلاح ما ينقصه. الحالة والسعر للتأكيد والمدير.
const canPrepareShipment = () => ['admin', 'confirmation'].includes(state.user?.role);
const isAdmin = () => state.user?.role === 'admin';
const adminEnHome = () => isAdmin() && state.view === 'overview' && state.adminLang === 'en';
const adminEnDash = () => isAdmin() && ['overview', 'product'].includes(state.view) && state.adminLang === 'en';
// تاريخ مخصص صالح للمدير (استقباله وصفحة منتجه): صيغة حقيقية لا
// تتجاوز اليوم. تعريف عام واحد تستعمله الواجهتان والتحميل.
const validAdminDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !isNaN(new Date(`${v}T00:00:00`))
  && localDateStr(new Date(`${v}T00:00:00`)) === v && v <= localDateStr();
// شعار KORVEX الرسمي كما سلّمه ميلود (الاسم مع اللوغو)، بلا تغيير
// تصميمه أو ألوانه أو نصه: نسخة شفافة خفيفة ورمز وحده للأماكن الضيقة.
// الصور نفسها مضمّنة data URI في brand.css المُرقّمة الإصدار (النشر
// UTF-8 فقط)، فهذه عناصر خلفية لا طلبات صور منفصلة.
// النهاري القديم لثيم النهار حرفيًا، والليلي الجديد نفسه
// (brand-dark.css) لثيم dark فقط في كل موضع، يُحمَّل عند الحاجة
// وحده فلا يثقل تحميل النهار ولا فلتر يغيّر الصورة.
const dorviloMark = (cls = '') => `<span class="dorvilo-mark-img ${cls}" aria-hidden="true"></span>`;
const dorviloLogo = (cls = '') => `<span class="dorvilo-logo-img ${cls}" role="img" aria-label="KORVEX — منصة تسيير وتنظيم طلبيات التجارة الإلكترونية"></span>`;
const isConfirmation = () => state.user?.role === 'confirmation';
// صندوق المستخدم في الجانب: الصورة الشخصية المحفوظة واسم المستخدم
// يظهران فور حفظهما من حسابي؛ بلا صورة حرف الاسم الأول.
const personDisplayName = (u) => String(u?.fullName || u?.full_name || u?.displayName || '').trim()
  || `حساب بلا اسم كامل${u?.personCode || u?.person_code || u?.worker_code ? ' (' + (u.personCode || u.person_code || u.worker_code) + ')' : ''}`;
const personCode = (u) => u?.personCode || u?.person_code || u?.worker_code || '';
function renderUserBox() {
  const box = $('#user-box');
  if (!box || !state.user) return;
  const name = personDisplayName(state.user);
  const avatar = state.user.avatar
    ? `<img class="user-avatar" src="${esc(state.user.avatar)}" alt="" width="38" height="38">`
    : `<span class="user-avatar user-avatar-letter" aria-hidden="true">${esc(name.trim().charAt(0).toUpperCase() || '?')}</span>`;
  box.innerHTML = `<span class="user-box-row">${avatar}<span><b>${esc(name)}</b><br><span class="muted">${personCode(state.user) ? `<span dir="ltr">${esc(personCode(state.user))}</span> · ` : ''}${ROLE_AR[state.user.role] || state.user.role}</span></span></span>`;
}

async function api(path, options = {}) {
  try { delete localStorage.sessionToken; } catch { /* جلسة كوكي فقط */ }
  const method = String(options.method || 'GET').toUpperCase();
  // مهلة أطول للعمليات الثقيلة (رفع/مزامنة/جلب شركة) حتى لا تنقطع وهي تعمل
  const timeoutMs = options.timeoutMs || (method === 'GET' ? 25000 : 90000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(path, {
      credentials: 'include', signal: ctrl.signal, method,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (e) {
    const err = new Error(e.name === 'AbortError'
      ? `الخادم لم يرد خلال ${Math.round(timeoutMs / 1000)} ثانية، تحقق ثم حاول مجددًا`
      : 'تعذر الاتصال بالخادم، تحقق من الإنترنت وحاول مجددًا');
    err.network = true; err.timeout = e.name === 'AbortError';
    throw err;
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `خطأ الخادم (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
// إعادة محاولة آمنة للطلبات القرائية فقط (GET) عند انقطاع الشبكة أو خطأ خادم
// مؤقت (5xx/429) — لا تُعاد أخطاء 4xx ولا أي عملية كتابة حتى لا تتكرر
async function apiRetry(path, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try { return await api(path); } catch (e) {
      lastErr = e;
      if (!(e.network || e.status === 429 || e.status >= 500)) throw e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}
function toast(msg, isErr = false, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + (kind || (isErr ? 'err' : 'ok')); t.textContent = msg;
  t.setAttribute('role', isErr ? 'alert' : 'status');
  const root = $('#toast-root');
  root.append(t);
  while (root.children.length > 5) root.firstElementChild.remove();
  setTimeout(() => t.remove(), 4200);
}

async function copyPlainText(text) {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.append(ta); ta.select();
  try { if (!document.execCommand('copy')) throw new Error('copy failed'); }
  finally { ta.remove(); }
}
async function handleCopyText(el) {
  const text = el?.dataset.copyText || '';
  if (!text) return;
  try {
    await copyPlainText(text);
    el.classList.add('copied'); setTimeout(() => el.classList.remove('copied'), 1200);
    toast(el.dataset.copyKind === 'tracking' ? 'تم نسخ رقم التتبع' : 'تم نسخ رقم الهاتف');
  } catch { toast('تعذر النسخ من المتصفح', true); }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('.copy-text');
  if (!el) return;
  e.preventDefault(); e.stopPropagation(); handleCopyText(el);
});
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('.copy-text');
  if (!el || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault(); e.stopPropagation(); handleCopyText(el);
});

function confirmPopup(msg, en = false) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    openModal(`<h2>${en ? 'Are you sure?' : 'هل أنت متأكد؟'}</h2><p style="margin:12px 0">${esc(msg)}</p>
      <div class="modal-foot"><button type="button" class="btn" id="cf-no">${en ? 'Cancel' : 'إلغاء'}</button>
      <button type="button" class="btn primary" id="cf-yes">${en ? 'Yes, I am sure' : 'نعم، متأكد'}</button></div>`);
    // إغلاق الخلفية/Esc/استبدال النافذة = إلغاء، لا وعد معلّق للأبد
    modalOnClose = () => finish(false);
    if (en) enhanceAdminModal('Are you sure?');
    $('#cf-no').addEventListener('click', () => { finish(false); closeModal(); });
    $('#cf-yes').addEventListener('click', () => { finish(true); closeModal(); });
    $('#cf-no')?.focus({ preventScroll: true });
  });
}
// زر بمؤشر تحميل أثناء تنفيذ عمله، ثم يعود كما كان
async function busyButton(btn, busyHtml, fn) {
  if (!btn || btn.disabled) return;
  const oldHtml = btn.innerHTML;
  btn.disabled = true; btn.classList.add('loading'); btn.setAttribute('aria-busy', 'true'); btn.innerHTML = busyHtml;
  try { await fn(); }
  catch (e) { toast(e.message, true); }
  finally { if (btn.isConnected) { btn.disabled = false; btn.classList.remove('loading'); btn.removeAttribute('aria-busy'); btn.innerHTML = oldHtml; } }
}
// ---------- سحب البيانات من Ads Manager ----------
// الخادم يسحب أوتوماتيكيًا كل 15 دقيقة ويحفظ لقطة لكل فترة؛ الواجهة
// المفتوحة تستطلع اللقطة صامتًا كل دقيقة فتتحدث الخانات في مكانها عند
// وصول سحب جديد، دون توست ودون تحديث الصفحة ودون إزعاج كتابة/بوب أب.
// زر السحب اليدوي وحده يسحب فورًا (force) ويُظهر توست بالنتيجة.
const META_PRESETS = { today: 'today', yesterday: 'yesterday', '3d': 'last_3d', week: 'last_7d', month: 'last_30d', all: 'maximum' };
const metaPeriodKey = () => state.period === 'custom'
  ? `custom:${state.adminCustomFrom}:${state.adminCustomTo}` : state.period;
let metaRequestSeq = 0;
let metaBackgroundRunning = false;
function applyMetaSpendResponse(r, period) {
  const changed = state.metaPeriod !== period
    || state.metaFetchedAt !== (r.fetchedAt || null)
    || JSON.stringify(state.metaCampaigns || []) !== JSON.stringify(r.campaigns || [])
    || JSON.stringify(state.metaErrors || []) !== JSON.stringify(r.errors || []);
  state.metaCampaigns = r.campaigns || [];
  state.metaByProduct = r.byProduct || null;
  state.metaPeriod = period;
  state.metaFetchedAt = r.fetchedAt || null;
  state.metaErrors = r.errors || [];
  state.metaError = '';
  return changed;
}
function renderMetaUpdateInPlace() {
  const busy = $('#modal-root')?.children.length
    || ['INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(document.activeElement?.tagName || '');
  if (busy) { pendingSilentRefresh = true; return; }
  render();
}
async function syncMetaSpend({ silent = false, background = false, connectionId = null, appName = '', button = null } = {}) {
  const manualMeta = !silent && !background;
  // السحب اليدوي من قسم التطبيقات: الخادم يرجع لعامل التأكيد تأكيد
  // التحديث فقط بلا إنفاق ولا حملات إن وصل إليه.
  // metaConfigured محجوب عنه في إعداداته، فالخادم وحده يحسم الربط.
  if ((isConfirmation() && !manualMeta) || (!state.settings.metaConfigured && !isConfirmation())) {
    if (manualMeta && !isConfirmation()) toast('Meta Ads غير مربوط بعد: أضف التوكن وحساباته من قسم التطبيقات', true);
    return;
  }
  if (background) {
    if (metaBackgroundRunning || state.metaLoading) return;
    metaBackgroundRunning = true;
  } else {
    if (state.metaLoading) return;
    state.metaLoading = true; state.metaError = '';
    // التحميل على زر التطبيق المضغوط وحده، لا كل الأزرار
    if (button) {
      button.disabled = true; button.classList.add('loading');
      button.dataset.label = button.innerHTML;
      button.innerHTML = 'جارٍ سحب بيانات هذا التطبيق…';
    }
  }
  const period = state.period;
  const periodKey = metaPeriodKey();
  state.metaLastAttemptAt = Date.now();
  const seq = ++metaRequestSeq;
  try {
    const preset = period === 'custom' ? 'custom' : (META_PRESETS[period] || 'last_30d');
    const force = !silent && !background;
    const range = period === 'custom'
      ? `&from=${encodeURIComponent(state.adminCustomFrom)}&to=${encodeURIComponent(state.adminCustomTo)}` : '';
    const r = connectionId
      ? await api(`/api/apps/meta-ads/${connectionId}/sync`, { method: 'POST', timeoutMs: 120000,
          body: { preset, from: state.adminCustomFrom || '', to: state.adminCustomTo || '' } })
      // الاستطلاع الخلفي يقرأ لقطة محفوظة: مهلة قصيرة حتى لا تبقى
      // خانة الإنفاق «جارٍ التحديث» دقيقتين؛ السحب اليدوي وحده طويل.
      : await api(`/api/meta/spend?preset=${encodeURIComponent(preset)}${range}${force ? '&force=1' : ''}`,
          { timeoutMs: background ? 25000 : 120000 });
    if (seq !== metaRequestSeq || period !== state.period || periodKey !== metaPeriodKey()) return;
    if (r.refreshedOnly) { toast('تم تحديث بيانات Ads Manager فورًا'); return; }
    const changed = applyMetaSpendResponse(r, periodKey);
    if (!silent && !background) {
      const appRows = connectionId ? (r.appCampaigns || []) : (r.campaigns || []);
      const total = connectionId ? Number(r.appSpend || 0)
        : appRows.reduce((a, c) => a + (Number(c.spend) || 0), 0);
      toast(`سُحبت بيانات ${appName || r.connectionName || 'Ads Manager'}: ${appRows.length} حملة، الإنفاق $${total.toFixed(2)}`
        + (state.metaErrors.length ? ` — تنبيه: ${state.metaErrors[0]}` : ''),
        false, state.metaErrors.length ? 'warn' : '');
    } else if (changed) {
      renderMetaUpdateInPlace();
    }
  } catch (e) {
    if (seq !== metaRequestSeq) return;
    state.metaError = e.message;
    if (!silent && !background) toast('Ads Manager: ' + e.message, true);
    // فشل الخلفية يُعرض في الخانة نفسها بدل بقاء «جارٍ التحديث» للأبد
    else if (periodKey === metaPeriodKey()) renderMetaUpdateInPlace();
  } finally {
    if (background) metaBackgroundRunning = false;
    else {
      state.metaLoading = false;
      render();
    }
  }
}
// استطلاع صامت للقطة المحفوظة: يلتقط سحب الخادم الأوتوماتيكي كل
// 15 دقيقة ويحدّث الخانات في مكانها، بلا توست وبلا زر تحميل
async function pollMetaSpendAutomatic() {
  if (!state.user || isConfirmation() || !state.settings.metaConfigured) return;
  if (document.visibilityState === 'hidden') return;
  await syncMetaSpend({ silent: true, background: true });
}
// زر سحب عند كل تطبيق/اتصال وحده، يسحب بيانات ذلك التطبيق فقط
const metaSyncBtn = (app, cls = '') => `<button type="button" class="btn primary meta-sync-btn ${cls}"
  data-meta-sync-app="${app.id}" data-meta-sync-name="${esc(app.name)}"
  ${state.metaLoading || !app.active || !app.tokenSaved ? 'disabled' : ''}
  title="${!app.active ? 'التطبيق موقوف' : !app.tokenSaved ? 'لا توكن محفوظ لهذا التطبيق' : 'سحب بيانات هذا التطبيق فقط'}">📣 سحب البيانات من Ads Manager</button>`;
const bindMetaSyncBtns = () => document.querySelectorAll('[data-meta-sync-app]')
  .forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation();
    syncMetaSpend({ connectionId: Number(b.dataset.metaSyncApp), appName: b.dataset.metaSyncName, button: b }); }));

// عنوان وهيكل الصفحة من الرابط نفسه قبل وصول البيانات: /orders يظهر
// «الطلبيات» من أول لحظة، لا نظرة عامة ولا عدّادات محذوفة.
let bootstrapDataReady = false;
function pageHeading() {
  const titles = { overview: 'نظرة عامة', orders: 'الطلبيات', earnings: 'أرباحي', product: state.product || 'منتج', products: 'المنتجات', shipments: isConfirmation() ? 'الطلبات والتتبع' : (isAdmin() ? 'الطلبات والتتبع' : 'الشحنات والتتبع'), fees: 'أسعار الشحن', inventory: 'المخزون', payouts: 'معاملات مالية', channels: 'قنوات البيع', apps: isAdmin() ? 'الإعلانات' : 'التطبيقات', members: 'الأعضاء والعمال', subscriptions: 'الاشتراكات', settings: isAdmin() ? 'الإعدادات' : 'حسابي', search: 'البحث' };
  const titlesEn = { overview: 'Overview', orders: 'Orders work queue', earnings: 'My earnings', product: state.product || 'Product', products: 'Products', shipments: isAdmin() ? 'Orders & tracking' : 'Shipments & tracking', fees: 'Shipping fees', inventory: 'Inventory', payouts: 'Financial transactions', channels: 'Sales channels', apps: isAdmin() ? 'Ads' : 'Apps', members: 'Members & workers', subscriptions: 'Subscriptions', settings: isAdmin() ? 'Settings' : 'My account', search: 'Search' };
  const en = state.adminLang === 'en';
  const adminHome = isAdmin() && state.view === 'overview';
  return {
    title: adminHome ? (en ? 'Home' : 'صفحة الاستقبال') : (en ? (titlesEn[state.view] || '') : (titles[state.view] || '')),
    subtitle: adminHome ? (en ? 'Overview' : 'نظرة عامة')
      : state.view === 'product' ? (en ? 'Product statistics' : 'إحصائيات المنتجات') : '',
    documentTitle: `${titles[state.view] || 'KORVEX'} — لوحة تحكم البزنس`,
  };
}
function setPageHeading() {
  const h = pageHeading();
  const title = $('#page-title'); if (title) title.textContent = h.title;
  const titleIcon = $('#page-title-icon');
  if (titleIcon) titleIcon.innerHTML = navIcon(state.view === 'product' ? 'stats' : (state.view || 'overview'));
  const subtitle = $('#page-subtitle'); if (subtitle) subtitle.textContent = h.subtitle;
  document.title = h.documentTitle;
  document.documentElement.dataset.route = state.view || 'overview';
  return h;
}
function routeSkeletonHtml(view = state.view) {
  if (view === 'orders') {
    return `<div class="route-skeleton orders-skeleton" aria-label="جارٍ تحميل الطلبيات" aria-busy="true">
      <div class="skl skl-filters"></div>
      <div class="skl skl-status"></div>
      <div class="skl skl-table"></div>
    </div>`;
  }
  return `<div class="route-skeleton" aria-label="جارٍ تحميل الصفحة" aria-busy="true">
    <div class="skl-cards"><div class="skl skl-card"></div><div class="skl skl-card"></div><div class="skl skl-card"></div></div>
    <div class="skl skl-wide"></div>
    <div class="skl skl-table"></div>
  </div>`;
}
function renderRouteSkeleton() {
  setPageHeading();
  $('#content').innerHTML = routeSkeletonHtml(state.view);
}

// ---------- المصادقة ----------
// هيكل التحميل في index.html يظهر فورًا مع أول رسم؛ يُخفى عند ظهور
// شاشة الدخول أو هيكل اللوحة، فلا صفحة بيضاء أثناء انتظار البيانات.
function hideBoot() { const b = $('#boot'); if (b) b.remove(); }
async function init() {
  window.__korvexAppReady = true;
  if (localStorage.theme === 'dark') document.body.classList.add('dark');
  // صفحة /login حقيقية: زر الدخول في الهبوط يفتحها دائمًا ببطاقتي
  // العامل وصاحب البزنس، حتى لو توجد جلسة مسجلة، فلا يدخل مباشرة
  // للوحة ويختفي الدخول. اختيار البطاقة ثم المعلومات يدخل للوحة.
  if (location.pathname === '/login') {
    // صفحة مستقلة تظهر فورًا بلا رسومات تحميل اللوحة ولا انتظار شبكة؛
    // فحص الإعداد الأول وحده قد يبدّلها لنموذج إنشاء أول مدير.
    showAuth();
    try {
      const me = await apiRetry('/api/me');
      state.setupRequired = me.setupRequired;
      if (state.setupRequired) showAuth();
    } catch { /* الدخول ظاهر على أي حال */ }
    return;
  }
  applyRoute(); setPageHeading();
  // bootstrap وحده أولًا: يحمل المستخدم والبيانات معًا، فلا رحلة /api/me
  // متسلسلة قبلها. عند 401 فقط نتحقق من الإعداد الأول/الدخول.
  try {
    const data = window.__dorviloBootstrap ? await window.__dorviloBootstrap.catch((e) => { if (e.status === 401) throw e; return apiRetry('/api/bootstrap'); }) : await apiRetry('/api/bootstrap');
    state.user = data.user;
    if (!state.user) throw Object.assign(new Error('سجّل الدخول أولًا'), { status: 401 });
    await loadApp(data);
  } catch (e) {
    if (e.status !== 401) throw e;
    const me = await apiRetry('/api/me');
    state.setupRequired = me.setupRequired; state.user = me.user;
    if (!state.user) return showAuth();
    await loadApp();
  }
}
function clearAuthError() {
  const errEl = $('#auth-error');
  if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
  ['#auth-full-name', '#auth-username', '#auth-password'].forEach((selector) => {
    const input = $(selector);
    if (input) input.removeAttribute('aria-invalid');
  });
}
function selectAuthRole(role, focusForm = true) {
  const nextRole = role === 'owner' ? 'owner' : 'worker';
  const changed = state.authRole && state.authRole !== nextRole;
  state.authRole = nextRole;
  try { localStorage.authRoleChoice = state.authRole; } catch { /* اختيار العرض فقط */ }
  document.querySelectorAll('[data-auth-role]').forEach((card) => {
    const selected = card.dataset.authRole === state.authRole;
    card.classList.toggle('selected', selected);
    card.setAttribute('aria-pressed', selected ? 'true' : 'false');
  });
  if (changed) {
    // تبديل نوع الدخول يبدأ نموذجًا نظيفًا: لا خطأ ولا اسم ولا
    // كلمة مرور من محاولة النوع السابق.
    $('#auth-username').value = '';
    $('#auth-password').value = '';
    clearAuthError();
  }
  $('#auth-form').hidden = false;
  $('#auth-subtitle').textContent = state.authRole === 'owner'
    ? 'الدخول كصاحب بزنس — أدخل معلومات حسابك'
    : 'الدخول كعامل — أدخل معلومات حسابك';
  document.title = `${state.authRole === 'owner' ? 'الدخول كصاحب بزنس' : 'الدخول كعامل'} — KORVEX`;
  if (focusForm) $('#auth-username').focus({ preventScroll: true });
}
['#auth-full-name', '#auth-username', '#auth-password'].forEach((selector) => {
  $(selector)?.addEventListener('input', clearAuthError);
});
document.querySelectorAll('[data-auth-role]').forEach((card) => {
  card.addEventListener('click', () => selectAuthRole(card.dataset.authRole));
});
function showAuth(preserveForm = false) {
  hideBoot();
  $('#auth').hidden = false; $('#app').hidden = true;
  $('#auth-title').textContent = state.setupRequired ? 'إعداد أول مدير' : 'تسجيل الدخول';
  $('#auth-roles').hidden = !!state.setupRequired;
  if (state.setupRequired) {
    $('#auth-subtitle').textContent = 'لا يوجد مستخدمون بعد. أنشئ حساب المدير الأول للمنصة.';
    $('#auth-form').hidden = false;
  } else if (preserveForm) {
    // عند خطأ الدخول تبقى النافذة والنموذج مفتوحين كما هما، مع
    // البطاقة المختارة والبيانات، ليظهر الخطأ ويصحّح المستخدم مكانه.
    if (state.authRole === 'worker' || state.authRole === 'owner') selectAuthRole(state.authRole, false);
    else {
      $('#auth-subtitle').textContent = 'أدخل معلومات حسابك';
      $('#auth-form').hidden = false;
    }
  } else {
    let savedRole = '';
    try { savedRole = localStorage.authRoleChoice || ''; } catch { /* بلا اختيار محفوظ */ }
    // اختيار ضُغط قبل وصول app.js يبقى كما هو، لا يُخفى النموذج من جديد
    if (window.__korvexAuthRole === 'worker' || window.__korvexAuthRole === 'owner') selectAuthRole(window.__korvexAuthRole, false);
    else if (location.pathname !== '/login' && (savedRole === 'worker' || savedRole === 'owner')) selectAuthRole(savedRole, false);
    else {
      $('#auth-subtitle').textContent = 'اختر نوع الدخول للمتابعة';
      $('#auth-form').hidden = true;
    }
  }
  $('#auth-submit').textContent = state.setupRequired ? 'إنشاء المدير والدخول' : 'دخول';
  if (state.setupRequired) document.title = 'إعداد أول مدير — KORVEX';
  else if ($('#auth-form').hidden) document.title = 'تسجيل الدخول — KORVEX';
  const signupRow = $('#auth-signup-row');
  if (signupRow) {
    signupRow.hidden = !!state.setupRequired;
    signupRow.innerHTML = 'ليس عندك حساب؟ <a href="/signup">التسجيل</a>';
  }
  const fullNameLabel = $('#auth-full-name-label');
  if (fullNameLabel) fullNameLabel.hidden = !state.setupRequired;
  const fullNameInput = $('#auth-full-name');
  if (fullNameInput) fullNameInput.required = !!state.setupRequired;
}
$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#auth-submit');
  if (btn.disabled) return;
  const username = $('#auth-username').value.trim(), password = $('#auth-password').value;
  const errEl = $('#auth-error'); clearAuthError();
  const invalidField = state.setupRequired && $('#auth-full-name').value.trim().length < 2
    ? ['#auth-full-name', 'أدخل الاسم الكامل']
    : !username ? ['#auth-username', 'أدخل اسم المستخدم']
      : !password ? ['#auth-password', 'أدخل كلمة المرور'] : null;
  if (invalidField) {
    errEl.textContent = invalidField[1]; errEl.hidden = false;
    const input = $(invalidField[0]);
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    return;
  }
  btn.disabled = true;
  btn.textContent = state.setupRequired ? 'جارٍ إنشاء المدير…' : 'جارٍ تسجيل الدخول…';
  try {
    const data = await api(state.setupRequired ? '/api/setup' : '/api/login', { method: 'POST', body: { username, password,
      ...(state.setupRequired ? { fullName: $('#auth-full-name').value.trim() }
        : { roleIntent: state.authRole === 'owner' ? 'owner' : 'worker' }) } });
    state.user = data.user;
    btn.textContent = 'تم الدخول، جارٍ تحميل اللوحة…';
    if (location.pathname === '/login') history.replaceState({}, '', routeFor(state.user?.role === 'confirmation' ? 'orders' : 'overview'));
    await loadApp();
  } catch (err) {
    showAuth(true);
    errEl.textContent = err.message; errEl.hidden = false;
    if (err.status === 401) $('#auth-password').value = '';
    $('#auth-password').focus({ preventScroll: true });
  } finally {
    btn.disabled = false;
    if (!$('#auth').hidden) btn.textContent = state.setupRequired ? 'إنشاء المدير والدخول' : 'دخول';
  }
});
$('#logout').addEventListener('click', async (e) => { const btn = e.currentTarget; if (btn.disabled) return; btn.disabled = true; btn.textContent = 'جارٍ تسجيل الخروج…'; try { await api('/api/logout', { method: 'POST' }); } catch { /* الخروج محليًا على أي حال */ } delete localStorage.sessionToken; location.reload(); });
// تبديل الوضع من الشريط الجديد لكل الأدوار: وضع المدير محفوظ
// لحسابه وحده فلا يتسرب لغيره على نفس المتصفح، وغير المدير يبقى
// على مفتاح الوضع القديم حرفيًا.
// شعار الليلي الجديد يُطلب مرة واحدة عند أول دخول لثيم dark
// (سكربت الإقلاع طلبه أصلًا إن كان الثيم محفوظًا ليليًا)، ثم
// يبقى في الكاش فالتبديل بعدها فوري.
let brandDarkPromise = null;
const ensureBrandDark = () => {
  if (document.querySelector('link[href^="/brand-dark.css"]')) return Promise.resolve();
  if (!brandDarkPromise) brandDarkPromise = new Promise((resolve) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/brand-dark.css?v=1';
    l.onload = resolve; l.onerror = resolve;
    document.head.appendChild(l);
  });
  return brandDarkPromise;
};
const toggleTheme = async () => {
  if (!document.body.classList.contains('dark')) await ensureBrandDark();
  document.body.classList.toggle('dark');
  const mode = document.body.classList.contains('dark') ? 'dark' : 'light';
  if (isAdmin()) localStorage.setItem(`adminTheme:${state.user.id}`, mode);
  else localStorage.theme = mode;
  preserveUi(() => { renderTopbar(true); render(); });
};
const sidebarExpanded = () => innerWidth <= 820
  ? $('#sidebar').classList.contains('open')
  : !$('#sidebar').classList.contains('collapsed');
// مزامنة حالة زر رمز KORVEX في الشريط والجانب لكل الأدوار.
const syncAdminSidebarToggle = () => {
  document.querySelectorAll('[data-dorvilo-sidebar-toggle]').forEach((el) =>
    el.setAttribute('aria-expanded', String(sidebarExpanded())));
  // الجانب المغلق على الهاتف خارج الشاشة بالتحويل فقط: بلا inert تبقى
  // روابطه قابلة للتركيز بلوحة المفاتيح وقارئ الشاشة وهي غير مرئية.
  const sb = $('#sidebar');
  if (sb) {
    const offCanvas = innerWidth <= 820 && !sb.classList.contains('open');
    sb.inert = offCanvas;
    if (offCanvas) sb.setAttribute('aria-hidden', 'true');
    else sb.removeAttribute('aria-hidden');
  }
};
const toggleSidebar = () => {
  if (innerWidth <= 820) { $('#sidebar').classList.toggle('open'); $('#scrim').hidden = !$('#sidebar').classList.contains('open'); }
  else $('#sidebar').classList.toggle('collapsed');
  syncAdminSidebarToggle();
  if (innerWidth <= 820 && !$('#sidebar').classList.contains('open')
    && $('#sidebar').contains(document.activeElement)) {
    $('#admin-brand-btn')?.focus({ preventScroll: true });
  }
};
window.addEventListener('resize', syncAdminSidebarToggle);
// رمز KORVEX مكان COD هو زر الجانب نفسه لكل الأدوار (الشريط الجديد).
const brandMark = document.querySelector('.brand-mark');
brandMark?.addEventListener('click', toggleSidebar);
brandMark?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSidebar(); }
});
$('#scrim').addEventListener('click', () => { $('#sidebar').classList.remove('open'); $('#scrim').hidden = true; syncAdminSidebarToggle(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#sidebar').classList.contains('open') && !$('#modal-root').children.length) {
    $('#sidebar').classList.remove('open'); $('#scrim').hidden = true;
    syncAdminSidebarToggle(); $('#admin-brand-btn')?.focus({ preventScroll: true });
  }
});
// ---------- الشريط الجديد KORVEX لكل الأدوار وكل الواجهات ----------
// الاستثناء الصريح الوحيد مع لوغو التحميل: حذف الشريط القديم (بحث
// علوي) وتطبيق هذا الشريط بدلًا منه حتى لدور تأكيد الطلبات، دون
// فتح بقية تعديلات المدير لغيره. اللغة هنا تترجم الشريط وعنوان
// الصفحة؛ محتوى استقبال المدير وحده مترجم كاملًا كما كان.
let dorviloBarSignature = '';
let dorviloBarDelegated = false;
function openBarPanel(kind) {
  const en = state.adminLang === 'en';
  const t = (ar, enText) => en ? enText : ar;
  const panels = {
    youtube: [t('التعلم على المنصة في يوتيوب', 'Learn the platform on YouTube'),
      t('لم يُضف رابط قناة يوتيوب إلى المنصة بعد، لذلك لا نعرض رابطًا مخترعًا. عند إضافة الرابط الرسمي سيفتح هذا الزر الدروس مباشرة.',
        'No YouTube channel link has been added to the platform yet, so we do not show an invented link. When the official link is added, this button will open the tutorials directly.')],
    support: [t('الدعم', 'Support'),
      `${t('للدعم التجاري', 'Commercial support')}: <a href="tel:+213770312656" dir="ltr"><b>+213 770 31 26 56</b></a>`],
    announcements: [t('الإعلانات', 'Announcements'),
      t('لا إعلانات أو تحديثات منشورة من الشركة عبر المنصة حاليًا.',
        'There are currently no company announcements or updates published through the platform.')],
  };
  const [title, body] = panels[kind] || panels.announcements;
  openModal(`<h2>${esc(title)}</h2><p style="line-height:1.9;margin:12px 0">${body}</p>
    <div class="modal-foot"><button type="button" class="btn primary" id="admin-panel-close">${t('إغلاق', 'Close')}</button></div>`);
  $('#admin-panel-close').addEventListener('click', closeModal);
  enhanceAdminModal(title);
}
function renderTopbar(force = false) {
  const bar = $('#dorvilo-bar');
  if (!bar || !state.user) return;
  const en = state.adminLang === 'en';
  const dark = document.body.classList.contains('dark');
  const signature = [state.user.id, state.user.role, en, dark].join('|');
  // لا نكتفي بالتوقيع: إن نقص زر الجرس/الإعلانات من DOM لأي سبب
  // (رفراش/استبدال) يُعاد رسم الشريط بدل بقاء هيدر ميت.
  if (!force && signature === dorviloBarSignature && bar.children.length
      && bar.querySelector('[data-admin-panel="announcements"]')) {
    syncAdminSidebarToggle();
    return;
  }
  dorviloBarSignature = signature;
  const barSnap = $('#content')?.children.length ? captureUiState() : null;
  const t = (ar, enText) => en ? enText : ar;
  bar.innerHTML = `<header class="drovia-topbar">
      <button type="button" class="drovia-brand" id="admin-brand-btn" data-dorvilo-sidebar-toggle
        aria-controls="sidebar" aria-expanded="${sidebarExpanded()}"
        title="${t('KORVEX — تمديد أو تقليص الجانب', 'KORVEX — Expand or collapse sidebar')}"
        aria-label="${t('KORVEX — تمديد أو تقليص الجانب', 'KORVEX — Expand or collapse sidebar')}">${dorviloLogo('dorvilo-logo-topbar')}</button>
      <nav class="drovia-center-actions" aria-label="${t('التعلم والدعم والإعلانات', 'Learning, support and announcements')}">
        <button type="button" class="drovia-icon-btn" data-admin-panel="youtube" disabled aria-disabled="true" style="opacity:.45;cursor:not-allowed" title="${t('دروس يوتيوب غير متاحة بعد — لم يُضف الرابط الرسمي', 'YouTube tutorials are not available yet — no official link has been added')}" aria-label="${t('دروس يوتيوب غير متاحة بعد — لم يُضف الرابط الرسمي', 'YouTube tutorials are not available yet — no official link has been added')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="m10.5 9.5 4.5 2.5-4.5 2.5z"/></svg>
        </button>
        <button type="button" class="drovia-icon-btn" data-admin-panel="support" title="${t('الدعم', 'Support')}" aria-label="${t('الدعم', 'Support')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13a8 8 0 0 1 16 0"/><path d="M3 16a2 2 0 0 1 2-2h1v6H5a2 2 0 0 1-2-2zM21 16a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2z"/><path d="M18 20a3 3 0 0 1-3 2h-2"/></svg>
        </button>
        <button type="button" class="drovia-icon-btn" data-admin-panel="announcements" title="${t('الإعلانات', 'Announcements')}" aria-label="${t('الإعلانات', 'Announcements')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 3h16Z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/></svg>
        </button>
      </nav>
      <div class="drovia-controls">
        <div class="drovia-lang" role="group" aria-label="${t('تغيير اللغة', 'Change language')}">
          <button type="button" data-admin-lang="ar" class="${en ? '' : 'active'}" aria-pressed="${!en}">عربي</button>
          <button type="button" data-admin-lang="en" class="${en ? 'active' : ''}" aria-pressed="${en}">EN</button>
        </div>
        <button type="button" class="drovia-theme-btn" id="admin-theme-btn"
          title="${t('الوضع الليلي / النهاري', 'Dark / light mode')}"
          aria-pressed="${dark}"
          aria-label="${t('الوضع الليلي / النهاري', 'Dark / light mode')}">${dark
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>'}
        </button>
      </div>
    </header>`;
  // تفويض نقر واحد على مستوى الصفحة بدل ربط كل زر عند كل رسم:
  // الجرس وبقية الهيدر يبقيان حيّين بعد أي رفراش/استبدال DOM،
  // ولا يتضاعف الربط عند إعادة الرسم. الزر المعطّل (يوتيوب بلا
  // رابط رسمي) لا يفتح شيئًا.
  if (!dorviloBarDelegated) {
    dorviloBarDelegated = true;
    document.addEventListener('click', (e) => {
      const panelBtn = e.target.closest?.('[data-admin-panel]');
      if (panelBtn && (panelBtn.closest('#dorvilo-bar') || panelBtn.closest('#content'))) {
        if (panelBtn.disabled) return;
        openBarPanel(panelBtn.dataset.adminPanel);
        return;
      }
      if (e.target.closest?.('#admin-brand-btn')) { toggleSidebar(); return; }
      if (e.target.closest?.('#admin-theme-btn')) { toggleTheme(); return; }
      const langBtn = e.target.closest?.('#dorvilo-bar [data-admin-lang]');
      if (langBtn && state.user) {
        state.adminLang = langBtn.dataset.adminLang === 'en' ? 'en' : 'ar';
        localStorage.setItem(`adminLang:${state.user.id}`, state.adminLang);
        preserveUi(() => { renderTopbar(true); render(); });
      }
    });
  }
  if (barSnap) restoreUiState(barSnap);
}
async function loadApp(prefetchedBootstrap = null) {
  // الفترة اختيار كل حساب وحده: مدير وعامل على نفس المتصفح لا يرث
  // أحدهما فترة الآخر، فتتطابق الأرقام عند اختيار الفترة نفسها.
  const savedPeriod = localStorage.getItem(`period:${state.user.id}`) || localStorage.getItem('period') || 'all';
  // عند دخول المدير يُطبق وضعه المحفوظ لحسابه؛ غيره على الوضع العام القديم.
  const savedTheme = isAdmin()
    ? (localStorage.getItem(`adminTheme:${state.user.id}`) || localStorage.theme)
    : localStorage.theme;
  document.body.classList.toggle('dark', savedTheme === 'dark');
  // أول دخول للمدير يثبّت وضعه الحالي في مفتاحه وحده، فلا يغيّره لاحقًا
  // تغيير عامل للوضع العام على نفس المتصفح.
  if (isAdmin() && !localStorage.getItem(`adminTheme:${state.user.id}`)) {
    localStorage.setItem(`adminTheme:${state.user.id}`, savedTheme === 'dark' ? 'dark' : 'light');
  }
  state.adminLang = localStorage.getItem(`adminLang:${state.user.id}`) === 'en' ? 'en' : 'ar';
  state.adminCustomFrom = localStorage.getItem(`adminCustomFrom:${state.user.id}`) || '';
  state.adminCustomTo = localStorage.getItem(`adminCustomTo:${state.user.id}`) || '';
  const validCustom = isAdmin() && validAdminDate(state.adminCustomFrom)
    && validAdminDate(state.adminCustomTo) && state.adminCustomFrom <= state.adminCustomTo;
  if (isAdmin() && !validCustom) { state.adminCustomFrom = ''; state.adminCustomTo = ''; }
  state.adminCustomDraftFrom = state.adminCustomFrom;
  state.adminCustomDraftTo = state.adminCustomTo;
  state.period = PERIODS.some(([v]) => v === savedPeriod)
    || (savedPeriod === 'custom' && validCustom)
    ? savedPeriod : 'all';
  if (isAdmin() && !localStorage.getItem(`period:${state.user.id}`)) {
    localStorage.setItem(`period:${state.user.id}`, state.period);
  }
  // المناطق تُجلب بعد أول عرض عند خمول المتصفح، لا تنافس التحميل
  const loadZones = () => fetch('/zones.json').then((r) => r.json()).then((d) => { window._zonesCache = d.zones.map((z) => ({ id: z.id, name: z.name + ' ✓', subzones: z.subzones })); }).catch(() => {});
  if ('requestIdleCallback' in window) requestIdleCallback(loadZones, { timeout: 4000 }); else setTimeout(loadZones, 1500);
  if (!syncPersonalUrl()) return;
  applyRoute(); setPageHeading();
  // هيكل الصفحة المطلوبة نفسها يظهر فورًا بعنوانها وعدّادات «—»، ثم
  // تملؤه البيانات في مكانه؛ لا نظرة عامة ولا صفر أثناء التحميل.
  $('#auth').hidden = true; $('#app').hidden = false;
  renderUserBox();
  renderTopbar(true);
  renderNav(); renderPwaActions();
  renderRouteSkeleton();
  hideBoot();
  startPresenceHeartbeat();
  await refresh(false, prefetchedBootstrap);
  // دورة مصادر مستحقة فور الدخول: الشيت وشركة التوصيل وAds Manager
  // تُجلب وحدها دون رفراش، وتحديث الصفحة لا يصفّر عدّاد الدقائق.
  void syncSourcesAutomatic(true);
}
// ---------- حضور العمال لايف ----------
// نبضة كل 15 ثانية ما دامت المنصة مفتوحة، فيلتقط النظام من هو نشط
// حرفيًا الآن؛ «نشط» في الأعضاء والعمال = آخر نبضة خلال 60 ثانية.
let presenceTimer = null;
let forceRefreshHandling = false;
// إشارة الرفراش الإجباري مرة واحدة: تصل مع نبضة الحضور، فتعيد
// الواجهة جلب البيانات الحقيقية من قاعدة البيانات فورًا بالجلب
// الصامت نفسه (لا فقدان كتابة/فلتر/تمرير، والعرض يُؤجَّل إن كان
// بوب أب مفتوحًا أو كتابة جارية). تُعلَّم منجزة لكل حساب على حدة
// بعد نجاح الجلب فقط، فلا تتكرر ولا تضيع إن فشل الجلب أول مرة.
async function handleForceRefresh(signal) {
  if (!signal?.id || !state.user || forceRefreshHandling) return;
  const key = `forceRefresh:${state.user.id}`;
  if (localStorage.getItem(key) === signal.id) return;
  forceRefreshHandling = true;
  try {
    if (await autoRefreshData()) localStorage.setItem(key, signal.id);
  } finally { forceRefreshHandling = false; }
}
function sendPresence() {
  if (!state.user) return;
  api('/api/presence', { method: 'POST', body: {}, timeoutMs: 10000 })
    .then((r) => handleForceRefresh(r.forceRefresh))
    .catch(() => {});
}
function startPresenceHeartbeat() {
  sendPresence();
  if (presenceTimer) return;
  presenceTimer = setInterval(sendPresence, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sendPresence();
  });
  window.addEventListener('focus', sendPresence);
}
function lastSeenLabel(u) {
  if (u.online) return u.seconds_ago <= 20 ? 'الآن لايف' : `قبل ${u.seconds_ago} ثانية`;
  if (!u.last_seen_at) return 'لم يدخل بعد';
  const mins = Math.floor((u.seconds_ago || 0) / 60);
  if (mins < 60) return `آخر نشاط قبل ${Math.max(1, mins)} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `آخر نشاط قبل ${hours} ساعة`;
  return `آخر نشاط ${String(u.last_seen_at).slice(0, 10)}`;
}
const presenceCell = (u) => `<span class="presence ${u.online ? 'on' : 'off'}">
  <span class="presence-dot"></span><b>${u.online ? 'نشط' : 'غير نشط'}</b></span>
  <div class="cell-sub">${esc(lastSeenLabel(u))}</div>`;
let pendingSilentRefresh = false;
let lastBootstrapSignature = '';
let bootstrapRendered = false;
// صوت رنّ للإشعار الجديد داخل المنصة: WebAudio مولّد بلا ملف خارجي،
// يُفتح بعد أول تفاعل للمستخدم كما تفرض المتصفحات، وكل إشعار يرن مرة
// واحدة فقط مهما تكرر التحديث الصامت.
let notifAudioCtx = null, notifAudioUnlocked = false, seenNotifIds = null, lastNotifDingAt = 0;
function unlockNotifAudio() {
  if (notifAudioUnlocked) return;
  try {
    notifAudioCtx = notifAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (notifAudioCtx.state === 'suspended') notifAudioCtx.resume();
    notifAudioUnlocked = true;
  } catch { /* الصوت لا يكسر المنصة */ }
}
document.addEventListener('pointerdown', unlockNotifAudio, { passive: true });
document.addEventListener('keydown', unlockNotifAudio);
function dingNewNotifications(rows) {
  const ids = new Set((rows || []).map((n) => n.id));
  if (seenNotifIds === null) { seenNotifIds = ids; return; } // أول تحميل: بلا صوت
  const fresh = (rows || []).some((n) => !n.read_at && !seenNotifIds.has(n.id));
  seenNotifIds = ids;
  if (!fresh || !notifAudioUnlocked || !notifAudioCtx) return;
  if (Date.now() - lastNotifDingAt < 3000) return;
  lastNotifDingAt = Date.now();
  try {
    const t0 = notifAudioCtx.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const osc = notifAudioCtx.createOscillator(), gain = notifAudioCtx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      const at = t0 + i * 0.14;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      osc.connect(gain).connect(notifAudioCtx.destination);
      osc.start(at); osc.stop(at + 0.5);
    });
  } catch { /* الصوت لا يكسر المنصة */ }
}
async function refresh(silent = false, prefetchedBootstrap = null) {
  // منتجات الشركة تُطلب بالتوازي مع bootstrap لا بعده، فلا رحلة شبكة
  // إضافية متسلسلة تؤخر أول عرض للبيانات.
  // أول عرض لا ينتظر منتجات الشركة: bootstrap وحده، والباقي يصل بعده
  const data = prefetchedBootstrap || await apiRetry('/api/bootstrap');
  api('/api/delivery/products').then((r) => { if (r?.products) state.companyProducts = r.products; }).catch(() => {});
  if (data.user) { state.user = data.user; renderUserBox(); maybeForcePasswordChange(); }
  Object.assign(state, { orders: data.orders, shipments: data.shipments, companyShipments: data.companyShipments || [], products: data.products, catalog: data.productCatalog || [], settings: data.settings, statuses: data.statuses, channels: data.channels || [], payouts: data.payouts || [], workers: data.workers || [], notifications: data.notifications || [], callbacksDue: data.callbacksDue || [], financeDiscrepancies: data.financeDiscrepancies || [] }); if (data.zones?.length) window._zonesCache = data.zones.map((z) => ({ id: z.id, name: z.name + ' ✓', subzones: z.subzones }));
  syncWorkerProductsFromCatalog();
  dingNewNotifications(state.notifications);
  bootstrapDataReady = true;
  // تحديث صامت حرفيًا: إن لم تتغير البيانات المعروضة لا إعادة رسم
  // إطلاقًا، فلا ينتبه صاحب الشغل أن الواجهة تحدثت. وقت آخر سحب
  // قناة وحده ليس تغييرًا يستحق إعادة الرسم.
  // توقيع رخيص بدل JSON.stringify لكل البيانات عند كل تحديث صامت
  const sigOf = (rows, key) => rows.length + ':' + rows.reduce((a, r) => a + (Number(r.id) || 0) + String(r[key] || '').length, 0);
  const signature = [sigOf(state.orders, 'status'), sigOf(state.shipments, 'status_code'),
    sigOf(state.companyShipments, 'status_code'), state.products.join('|'),
    sigOf(state.catalog, 'sheet_name'), sigOf(state.payouts, 'amount'),
    state.channels.map((c) => c.id + (c.active ? 1 : 0)).join(','),
    JSON.stringify(state.settings)].join('#');
  const unchanged = silent && bootstrapRendered && signature === lastBootstrapSignature;
  lastBootstrapSignature = signature;
  if (unchanged) return;
  // التحديد يبقى كما هو في كل تحديث؛ يخرج منه فقط ما حُذف فعلًا من القاعدة
  state.selected = new Set([...state.selected].filter((id) => state.orders.some((o) => o.id === id)));
  // تحديث صامت أثناء بوب أب/كتابة يُؤجَّل عرضه حتى الإغلاق/ترك الخانة،
  // وكل تحديث آخر يُعرض في مكانه بلا رفراش ولا سكرول ولا فقدان شيء
  const busy = silent && ($('#modal-root')?.children.length
    || ['INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(document.activeElement?.tagName || ''));
  if (busy) { pendingSilentRefresh = true; renderNav(); }
  else {
    renderNav(); render();
    bootstrapRendered = true;
  }
  // جلب شحنات الشركة كل 5 دقائق: الخادم يجلبها بمؤقّته، وعند فتح
  // المنصة إن مرّت 5 دقائق على آخر جلب يُطلب الجلب المستحق فورًا
  const lastCompanySync = data.companyLastSyncAt ? Date.parse(data.companyLastSyncAt) : 0;
  if ((!lastCompanySync || Date.now() - lastCompanySync >= 5 * 60 * 1000)
      && Date.now() - (state.autoFetchedCompanyAt || 0) > 60 * 1000) {
    state.autoFetchedCompanyAt = Date.now();
    api('/api/shipments/refresh', { method: 'POST', body: { dueOnly: true } })
      .then((r) => { if (!r.skipped) return refresh(true); }).catch(() => {});
  }
}


let passwordChangePromptedFor = null;
// نافذة «غيّر كلمة المرور» أول مرة فقط لكل فرض جديد: علامة الرؤية
// محفوظة في قاعدة بيانات حسابه على الخادم، لا في متصفح واحد، فلا
// تعود عند كل دخول أو جهاز، وتعود مرة واحدة فقط إن فرض المدير
// تغييرًا جديدًا لاحقًا. تغييرها من «حسابي» يبقى متاحًا دائمًا.
function maybeForcePasswordChange() {
  const mustChange = state.user?.passwordMustChange || state.user?.mustChangePassword
    || state.user?.password_change_required;
  const promptKey = `${state.user?.workspaceId || ''}:${state.user?.id || ''}:${state.user?.username || ''}`;
  if (!mustChange || state.user?.passwordPromptSeen || passwordChangePromptedFor === promptKey) return;
  if ($('#modal-root')?.children.length) return;
  passwordChangePromptedFor = promptKey;
  state.user.passwordPromptSeen = true;
  api('/api/account/password-prompt/ack', { method: 'POST', body: {} }).catch(() => {});
  openModal(`<h2>غيّر كلمة المرور</h2>
    <p class="muted" style="line-height:1.9">كلمة مرورك الحالية لا تستوفي سياسة الحماية أو عيّنها المدير لك. غيّرها بنفسك الآن: 10 أحرف على الأقل وفيها حرف ورقم. حسابك لا يُقفل.</p>
    <form id="force-password-form">
      <label>كلمة المرور الحالية<input type="password" id="force-current" autocomplete="current-password" required></label>
      <label>كلمة المرور الجديدة<input type="password" id="force-new" autocomplete="new-password" minlength="10" required></label>
      <label>تأكيد كلمة المرور الجديدة<input type="password" id="force-confirm" autocomplete="new-password" minlength="10" required></label>
      <div class="modal-foot"><button class="btn" type="button" id="force-later">لاحقًا</button>
      <button class="btn primary" type="submit">تغيير كلمة المرور</button></div>
    </form>`);
  $('#force-later').addEventListener('click', closeModal);
  $('#force-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    if (btn.disabled) return;
    btn.disabled = true; btn.textContent = 'جارٍ التغيير…';
    try {
      const r = await api('/api/account/password', { method: 'POST', body: {
        currentPassword: $('#force-current').value,
        newPassword: $('#force-new').value,
        confirmPassword: $('#force-confirm').value,
      } });
      state.user = r.user || { ...state.user, passwordMustChange: false };
      closeModal(); toast('تغيّرت كلمة المرور وأُبطلت الجلسات القديمة'); renderUserBox();
    } catch (err) { toast(err.message, true); if (btn.isConnected) { btn.disabled = false; btn.textContent = 'تغيير كلمة المرور'; } }
  });
}

// ---------- التنقل ----------
// أيقونات التابات: SVG outline موحدة الأسلوب والحجم واللون (currentColor)،
// واضحة المعنى في الجانب الممدد والمقلص والهاتف، بلا إيموجي متفاوت.
const NAV_ICON_PATHS = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  orders: '<path d="M5 4h14v16H5z"/><path d="M9 4a3 3 0 0 1 6 0"/><path d="m9 14 2 2 4-4"/>',
  earnings: '<path d="M3 7a2 2 0 0 1 2-2h13v3"/><path d="M3 7v10a2 2 0 0 0 2 2h16v-9H5a2 2 0 0 1-2-2Z"/><circle cx="16.5" cy="14.5" r="1"/>',
  products: '<path d="M12 2 3 7v10l9 5 9-5V7Z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/>',
  product: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  shipments: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  fees: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  inventory: '<path d="M3 8 12 3l9 5v8l-9 5-9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  payouts: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>',
  channels: '<path d="M4 10v10h16V10"/><path d="M3 6l1.5-3h15L21 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z"/><path d="M9 20v-6h6v6"/>',
  apps: '<path d="m3 11 14-6v14L3 13Z"/><path d="M7 13v5a2 2 0 0 0 4 0v-4"/>',
  members: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5a3.5 3.5 0 0 1 0 6.5M21 20c0-2.8-1.9-5.1-4.5-5.8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  subscriptions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  audit: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
};
function navIcon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${NAV_ICON_PATHS[name] || NAV_ICON_PATHS.overview}</svg>`;
}
function renderNav() {
  // حالة القائمة المنسدلة محفوظة: إعادة رسم الجانب عند التحديث الصامت
  // لا تغلقها ولا تعيد تشغيل حركتها، فلا تعكير ولا قفزة في الواجهة
  const prevDropdown = document.querySelector('.nav-dropdown');
  if (prevDropdown) state.navStatsOpen = prevDropdown.open;
  const productStatsNav = `<details class="nav-dropdown" ${state.view === 'product' || state.navStatsOpen ? 'open' : ''}>
    <summary><span class="ic">${navIcon('stats')}</span><span class="nav-label">إحصائيات المنتجات</span><span class="nav-count">${state.products.length}</span><span class="nav-chevron" aria-hidden="true"></span></summary>
    <div class="nav-dropdown-items"><div class="nav-dropdown-inner">${state.products.map((p) => navItem({
      view: 'product', product: p, icon: 'product', label: p,
      count: state.orders.filter((o) => o.product === p).length,
    })).join('') || '<div class="nav-section">لا منتجات بعد</div>'}</div></div>
  </details>`;
  let html = '';
  if (isConfirmation()) {
    // الجانب لعامل التأكيد حرفيًا: الطلبيات، البحث، الطلبات والتتبع،
    // أرباحي، حسابي — أي شيء آخر لا يراه.
    html += navItem({ view: 'orders', icon: 'orders', label: 'الطلبيات', count: state.orders.filter((o) => !isUploadedOrder(o) && !o.hidden_from_table).length });
    html += navItem({ view: 'search', icon: 'search', label: 'البحث' });
    html += navItem({ view: 'shipments', icon: 'shipments', label: 'الطلبات والتتبع', count: state.shipments.length });
    html += navItem({ view: 'earnings', icon: 'earnings', label: 'أرباحي' });
    html += navItem({ view: 'settings', icon: 'settings', label: 'حسابي' });
  } else if (isAdmin()) {
    html += navItem({ view: 'overview', icon: 'overview', label: 'نظرة عامة', count: state.orders.length });
    // للمدير فقط: «المنتجات» ثم «إحصائيات المنتجات» تحتها مباشرة،
    // و«أسعار الشحن» محذوفة للمدير وحده من الجانب والرابط المباشر،
    // وباقي الأدوار يبقى تابها وصفحتها كما كانا.
    html += navItem({ view: 'orders', icon: 'orders', label: 'الطلبيات', count: state.orders.filter((o) => !isUploadedOrder(o) && !o.hidden_from_table).length });
    html += navItem({ view: 'products', icon: 'products', label: 'المنتجات', count: (state.catalog || []).length });
    html += productStatsNav;
    html += '<div class="nav-section">التوصيل والإدارة</div>';
    html += navItem({ view: 'shipments', icon: 'shipments', label: 'الطلبات والتتبع', count: state.shipments.length });
    html += navItem({ view: 'inventory', icon: 'inventory', label: 'المخزون' });
    html += navItem({ view: 'payouts', icon: 'payouts', label: 'معاملات مالية', count: (state.payouts || []).length });
    html += navItem({ view: 'channels', icon: 'channels', label: 'قنوات البيع', count: (state.channels || []).length });
    html += navItem({ view: 'apps', icon: 'apps', label: 'الإعلانات', count: (state.settings.metaApps || []).length });
    html += navItem({ view: 'search', icon: 'search', label: 'البحث' });
    html += navItem({ view: 'members', icon: 'members', label: 'الأعضاء والعمال' });
    html += navItem({ view: 'subscriptions', icon: 'subscriptions', label: 'الاشتراكات' });
    html += navItem({ view: 'settings', icon: 'settings', label: 'الإعدادات' });
  } else {
    html += navItem({ view: 'overview', icon: 'overview', label: 'نظرة عامة', count: state.orders.length });
    html += productStatsNav;
    html += navItem({ view: 'products', icon: 'products', label: 'المنتجات', count: (state.catalog || []).length });
    html += '<div class="nav-section">التوصيل والإدارة</div>';
    html += navItem({ view: 'shipments', icon: 'shipments', label: 'الشحنات والتتبع', count: state.shipments.length });
    html += navItem({ view: 'fees', icon: 'fees', label: 'أسعار الشحن' });
    html += navItem({ view: 'inventory', icon: 'inventory', label: 'المخزون' });
  }
  // إعادة رسم الجانب وحده: نحفظ سكرول الجانب فقط، ولا نلمس سكرول
  // الصفحة ولا تركيزها؛ استعادة حالة الواجهة هنا كانت تعيد سكرول
  // الصفحة القديمة بعد الانتقال لمنتج فتربك الواجهة وتقفز.
  const navEl = $('#nav');
  // نفس بنية القائمة (الدور والمنتجات): حدّث النشط والعدّادات في
  // مكانها فقط، بلا إعادة بناء القائمة ولا وميض، فيبقى السايد بار
  // وموضع سكروله وتركيزه ثابتين ويتغير المحتوى وحده عند التنقل
  // بين المنتجات. إعادة البناء عند تغيّر البنية فقط.
  const navSig = [state.user?.role || '', ...state.products].join('|');
  if (navEl?.children.length && navEl.dataset.sig === navSig) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const freshCounts = new Map([...tpl.content.querySelectorAll('.nav-item')].map((a) => [a.getAttribute('href'), a.querySelector('.nav-count')?.textContent]));
    navEl.querySelectorAll('.nav-item').forEach((a) => {
      const href = a.getAttribute('href');
      const active = href === location.pathname;
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      const countEl = a.querySelector('.nav-count');
      if (countEl && freshCounts.has(href)) countEl.textContent = freshCounts.get(href) ?? '';
    });
    const dropdownNow = navEl.querySelector('.nav-dropdown');
    if (dropdownNow) {
      const summaryCount = dropdownNow.querySelector('summary .nav-count');
      if (summaryCount) summaryCount.textContent = state.products.length;
      if (state.view === 'product' && !dropdownNow.open) dropdownNow.open = true;
      state.navStatsOpen = dropdownNow.open;
    }
    return;
  }
  const navScrollTop = navEl?.scrollTop || 0;
  const sidebarScrollTop = $('#sidebar')?.scrollTop || 0;
  navEl.innerHTML = html;
  navEl.dataset.sig = navSig;
  navEl.scrollTop = navScrollTop;
  const sidebarEl = $('#sidebar');
  if (sidebarEl) sidebarEl.scrollTop = sidebarScrollTop;
  const dropdown = document.querySelector('.nav-dropdown');
  dropdown?.addEventListener('toggle', () => {
    state.navStatsOpen = dropdown.open;
    // الحركة عند فتح المستخدم فقط، لا عند كل إعادة رسم
    if (dropdown.open) { dropdown.classList.add('just-opened'); setTimeout(() => dropdown.classList.remove('just-opened'), 260); }
  });
  document.querySelectorAll('.nav-item').forEach((el) => el.addEventListener('click', () => {
    $('#sidebar').classList.remove('open'); $('#scrim').hidden = true; syncAdminSidebarToggle();
  }));
}
function navItem({ view, product = '', icon, label, count }) {
  const active = state.view === view && (view !== 'product' || state.product === product);
  return `<a class="nav-item ${active ? 'active' : ''}" href="${routeFor(view, product)}" title="${esc(label)}" aria-label="${esc(label)}"${active ? ' aria-current="page"' : ''}>
    <span class="ic">${navIcon(icon)}</span><span class="nav-label">${esc(label)}</span>
    ${count !== undefined ? `<span class="nav-count">${count}</span>` : ''}</a>`;
}

// ---------- حسابات العرض ----------
function scopedOrders() {
  return state.view === 'product' && state.product
    ? state.orders.filter((o) => o.product === state.product) : state.orders;
}
// المرفوعة لشركة التوصيل تختفي من صفوف جدول الطلبات مباشرة، لكنها تبقى
// في قاعدة البيانات وفي حسابات الخانات (الواردة والمؤكدة والمرفوعة).
function isUploadedOrder(o) {
  return o.status === 'مرفوعة لشركة التوصيل'
    || (state.shipments || []).some((x) => x.order_id === o.id)
    || (state.companyShipments || []).some((x) => x.ref_number === `ORD-${o.id}`);
}
function filteredOrders() {
  const f = state.filters;
  return scopedOrders().filter((o) => {
    if (isUploadedOrder(o)) return false;
    // جدول طلبات المدير يخضع لنفس الفيلتر الزمني كما هو (الفترة
    // المختارة بما فيها التاريخ المخصص) لتحديد وقت وتاريخ الطلبات
    // المعروضة؛ غير المدير يبقى جدوله كل الوقت كما كان.
    if (isAdmin() && !inPeriod(o.day || o.created_at, state.period)) return false;
    // الحذف الافتراضي: مخفية من الجدول فقط، باقية في القاعدة والإحصائيات
    if (o.hidden_from_table && !state.showHidden) return false;
    if (f.status && (canonicalStatus(o.status) || 'بدون حالة') !== canonicalStatus(f.status)) return false;
    if (f.from && o.day < f.from) return false;
    if (f.to && o.day > f.to) return false;
    if (f.hourFrom !== '' && (o.hour === null || o.hour < Number(f.hourFrom))) return false;
    if (f.hourTo !== '' && (o.hour === null || o.hour > Number(f.hourTo))) return false;
    if (f.search && !searchHit(f.search, o.id, trackingCodeOfOrder(o), o.customer_name, o.phone, o.commune, o.wilaya, o.subzone_name, o.product, o.notes, o.status)) return false;
    return true;
  }).sort((a, b) => ((canonicalStatus(a.status) || 'بدون حالة') === 'بدون حالة' ? 0 : 1)
    - ((canonicalStatus(b.status) || 'بدون حالة') === 'بدون حالة' ? 0 : 1));
}
const PERIODS = [['today','اليوم'],['yesterday','أمس'],['3d','آخر 3 أيام'],['week','آخر أسبوع'],['month','آخر شهر'],['all','الكل']];
function periodStart(period) {
  const d = new Date(); d.setHours(0,0,0,0);
  if (period === 'today') return d;
  if (period === 'yesterday') { d.setDate(d.getDate()-1); return d; }
  if (period === '3d') { d.setDate(d.getDate()-2); return d; }
  if (period === 'week') { d.setDate(d.getDate()-6); return d; }
  if (period === 'month') { d.setDate(d.getDate()-29); return d; }
  return null;
}
function inPeriod(dateStr, period) {
  if (period === 'custom') {
    if (!dateStr || !state.adminCustomFrom || !state.adminCustomTo) return false;
    const rawDate = String(dateStr);
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T00:00:00` : rawDate.replace(' ', 'T'));
    const from = new Date(`${state.adminCustomFrom}T00:00:00`);
    const to = new Date(`${state.adminCustomTo}T00:00:00`);
    if (isNaN(d) || isNaN(from) || isNaN(to)) return false;
    to.setDate(to.getDate() + 1);
    return d >= from && d < to;
  }
  if (period === 'all' || !dateStr) return period === 'all';
  const start = periodStart(period);
  const d = new Date(String(dateStr).replace(' ', 'T'));
  if (isNaN(d)) return false;
  if (period === 'yesterday') { const end = new Date(start); end.setDate(end.getDate()+1); return d >= start && d < end; }
  return d >= start;
}
function periodBar(current, id) {
  const label = current === 'custom'
    ? `${state.adminCustomFrom} ← ${state.adminCustomTo}`
    : ((PERIODS.find(([v]) => v === current) || [])[1] || '');
  return `<div class="card period-card" style="margin-bottom:16px">
    <div class="period-head"><b>📅 الفترة</b><span class="chip">${label}</span></div>
    <div class="pill-strip period-strip" id="${id}" role="group" aria-label="فلتر الفترة">
    ${PERIODS.map(([v,l]) => `<button type="button" class="status-pill period-pill ${current===v?'active':'dim'}" data-period="${v}" aria-pressed="${current===v}">${l}</button>`).join('')}
  </div></div>`;
}

// اقتطاعات شركة التوصيل منظمة من API كما هي: المحصّل، كل بند رسم
// باسمه وقيمته كما أرسلته الشركة، كل الرسوم المستحقة كما في API،
// والمستحق customerDue حرفيًا. لا جمع ولا طرح باجتهاد من عندنا، وإن
// اختلف مجموع البنود عن فرق المحصّل والمستحق عُرضت أرقام الشركة كما
// هي دون تعديل. الفرق عن سعر المنتج للعرض فقط.
function effectiveDue(x) {
  return Number(x.customer_due) || 0;
}
function companyDeductionsLine(x, en = false) {
  const L = (ar, enText) => en ? enText : ar;
  const price = x.price === null || x.price === undefined ? null : Number(x.price);
  const collectedRaw = x.collected_amount ?? x.delivered_amount;
  const collected = collectedRaw === null || collectedRaw === undefined ? null : Number(collectedRaw);
  const due = x.customer_due === null || x.customer_due === undefined ? null : Number(x.customer_due);
  const parts = [
    ['توصيل', x.delivery_fees, 'Delivery'], ['وزن زائد', x.extra_weight_fees, 'Extra weight'],
    ['تحصيل', x.collection_fees, 'Collection'], ['رسوم شحن محصّلة من الزبون', x.collected_fees, 'Shipping fees collected from customer'],
    ['عمولة توصيل (لا تُجمع فوق كل الرسوم المستحقة)', x.delivery_commission, 'Delivery commission (not added on top of all due fees)'], ['بريد', x.post_fees, 'Post'], ['ضريبة', x.tax, 'Tax'],
    ['رجوع', x.return_fees, 'Return'], ['كل الرسوم المستحقة', x.all_due_fees, 'All due fees'],
  ].filter(([, v]) => v !== null && v !== undefined && Number(v) !== 0)
    .map(([k, v, kEn]) => `${L(k, kEn)} ${fmt(v)}`);
  if (collected === null && due === null && !parts.length) return '';
  const bits = [];
  if (collected !== null) bits.push(`${L('المحصّل', 'Collected')} ${fmt(collected)}`);
  if (parts.length) bits.push(`${L('بنود رسوم الشركة كما في API (كل الرسوم المستحقة إجماليها، لا تُجمع مع بنودها)', 'Company fee items as in the API (all due fees is their total, not added to its items)')}: ${parts.join(' · ')}`);
  if (due !== null) bits.push(`${L('المستحق لك', 'Due to you')} ${fmt(due)}`);
  if (price !== null && due !== null) {
    const shortfall = price - due;
    bits.push(shortfall > 0
      ? `${L('الفرق عن سعر المنتج', 'Difference from product price')} ${fmt(price)}: −${fmt(shortfall)}`
      : `${L('الفرق عن سعر المنتج', 'Difference from product price')} ${fmt(price)}: ${fmt(0)}`);
  }
  return bits.join(' · ');
}
// ---------- سحبات شركة التوصيل (payout) ----------
// السحب يُوزَّع على أقدم مستحقات شركة التوصيل أولًا (مسلّمة/مرتجعة بتاريخها):
// في أي فلتر يُخصم فقط الجزء الذي غطّى مستحقات وُلدت داخل ذلك الفلتر، فلا
// يُخصم سحب آخر شهر كاملًا من اليوم/الأسبوع/الشهر التالي ويصفّر مستحقًا
// جديدًا لم يُسحب، ولا يعود المال المسحوب للظهور مع تدحرج الفلتر.
// المستحق المعروض لا يصير سالبًا.
const periodLabelOf = (period) => period === 'custom'
  ? `${state.adminCustomFrom || '…'} ← ${state.adminCustomTo || '…'}`
  : ((PERIODS.find(([v]) => v === period) || [])[1] || period);
const PAYOUT_RETURNED_CODES = ['RTRN', 'RTS', 'RCV', 'OTR'];
function payoutAllocation(period) {
  const events = (state.companyShipments || [])
    .filter((x) => x.status_code === 'DTR' || PAYOUT_RETURNED_CODES.includes(x.status_code))
    .map((x) => ({
      date: x.delivered_or_returned_date || '',
      amount: effectiveDue(x),
      inView: period === 'all' || inPeriod(x.delivered_or_returned_date, period)
        || (!x.delivered_or_returned_date && PAYOUT_RETURNED_CODES.includes(x.status_code)
          && (period === 'custom'
            ? state.adminCustomFrom <= localDateStr() && localDateStr() <= state.adminCustomTo
            : period !== 'yesterday')),
    }))
    .sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')));
  const payouts = [...(state.payouts || [])]
    .sort((a, b) => String(a.payout_date).localeCompare(String(b.payout_date)) || (a.id - b.id));
  let allocated = 0;
  const covering = [];
  for (const payout of payouts) {
    let left = Number(payout.amount) || 0;
    let coveredView = 0;
    for (const ev of events) {
      if (left <= 0) break;
      if (ev.amount <= 0) continue;
      const take = Math.min(left, ev.amount);
      ev.amount -= take;
      left -= take;
      if (ev.inView) coveredView += take;
    }
    if (coveredView > 0) { allocated += coveredView; covering.push(payout); }
  }
  return { allocated, covering: covering.reverse() };
}
const withdrawnForPeriod = (period) => payoutAllocation(period).allocated;
const remainingDue = (grossDue, period) => Math.max(0, grossDue - withdrawnForPeriod(period));
const payoutPeriodText = (x) => periodLabelOf(x.period)
  + (x.period_from || x.period_to ? ` (${x.period_from || '…'} ← ${x.period_to || '…'})` : '');
function statsOf(orders) {
  const byStatus = {};
  orders.forEach((o) => { const k = canonicalStatus(o.status) || 'بدون حالة'; byStatus[k] = (byStatus[k] || 0) + 1; });
  // المؤكدة من أصل الواردة في الفترة: من أُكّدت ثم رُفعت للشركة تبقى مؤكدة
  const confirmed = orders.filter((o) => isConfirmedStatus(o.status));
  const ids = new Set(orders.map((o) => o.id));
  const ships = state.shipments.filter((s) => ids.has(s.order_id));
  const delivered = ships.filter((s) => s.status_code === 'DTR');
  const returned = ships.filter((s) => ['RTRN', 'RCV', 'OTR', 'RTS'].includes(s.status_code));
  return {
    total: orders.length, confirmed: confirmed.length, byStatus,
    rate: orders.length ? Math.round(confirmed.length / orders.length * 1000) / 10 : 0,
    cancelled: orders.filter((o) => isCancelledStatus(o.status)).length,
    noAnswer: orders.filter((o) => isNoAnswerStatus(o.status)).length,
    confirmedValue: confirmed.reduce((a, o) => a + o.total, 0),
    shipped: ships.length, delivered: delivered.length, returned: returned.length,
    // نسبة التوصيل = المسلّمة ÷ المرفوعة
    deliveryRate: ships.length ? Math.round(delivered.length / ships.length * 1000) / 10 : 0,
    collected: ships.reduce((a, s) => a + (s.collected_amount ?? s.delivered_amount ?? 0), 0),
    pendingUpload: confirmed.filter((o) => !state.shipments.some((s) => s.order_id === o.id)).length,
  };
}
let shipmentMapCache = { rows: null, map: new Map() };
const shipmentOf = (orderId) => {
  if (shipmentMapCache.rows !== state.shipments) {
    shipmentMapCache = { rows: state.shipments,
      map: new Map((state.shipments || []).map((x) => [x.order_id, x])) };
  }
  return shipmentMapCache.map.get(orderId);
};
// تفكيك سعر الطلبية: total في المنصة = سعر المنتج + سعر الشحن.
// الشحن من رسم المنطقة الفرعية في deliveryZones.json (عبر ذاكرة المناطق)،
// وسعر المنتج = total − الشحن. إن غاب الرسم لا نخترع رقمًا: الشحن والمنتج null.
function orderPriceParts(o) {
  const total = Number(o.total) || 0;
  // أعمدة الشيت أولًا: price سعر المنتج، delevery سعر الشحن، total المجموع
  let product = o.price === null || o.price === undefined || o.price === '' ? null : Number(o.price);
  let shipping = o.delevery === null || o.delevery === undefined || o.delevery === '' ? null : Number(o.delevery);
  if (shipping === null) {
    const zone = window._zonesCache?.find((x) => String(x.id) === String(o.zone_id))
      || window._zonesCache?.find((x) => x.name.replace(/ ✓$/, '').trim() === String(o.wilaya || o.commune || '').trim());
    const sub = zone?.subzones?.find((x) => String(x.id) === String(o.subzone_id))
      || zone?.subzones?.find((x) => x.name.trim() === String(o.subzone_name || o.commune || '').trim());
    shipping = sub && Number.isFinite(Number(sub.fee)) ? Number(sub.fee) : null;
  }
  if (product === null && shipping !== null) product = Math.max(0, total - shipping);
  if (shipping === null && product !== null && total >= product) shipping = total - product;
  return { shipping, product, total };
}
// variant من عموده في الشيت، أو من اللون/المقاس المحفوظين في الملاحظات
function orderVariant(o) {
  if (o.variant) return o.variant;
  const notes = String(o.notes || '');
  const color = (notes.match(/اللون:\s*([^|]+)/) || [])[1]?.trim() || '';
  const size = (notes.match(/المقاس:\s*([^|]+)/) || [])[1]?.trim() || '';
  return [color, size].filter(Boolean).join('/');
}
const variantList = (value) => [...new Set((Array.isArray(value) ? value : String(value || '').split(/[,،\n]/))
  .map((x) => String(x || '').trim()).filter(Boolean))];
// المتغير التفصيلي المختار صراحة في خانة «المنتج» (variant:… أو
// «SKU …» أو اسم متغير مسجل حرفيًا)، مقروءًا من قاعدة بياناتنا.
const chosenVariantCache = new WeakMap();
function chosenCatalogVariant(o) {
  const chosen = String(o.notes || '').trim();
  if (!chosen) return null;
  let byKey = chosenVariantCache.get(state.catalog);
  if (!byKey) { byKey = new Map(); chosenVariantCache.set(state.catalog, byKey); }
  const cacheKey = `${o.product || ''}\u0000${chosen}`;
  if (byKey.has(cacheKey)) return byKey.get(cacheKey);
  const found = chosenCatalogVariantUncached(o, chosen);
  byKey.set(cacheKey, found);
  return found;
}
function chosenCatalogVariantUncached(o, chosen) {
  const idMatch = chosen.match(/^variant:(\d+)$/i);
  const legacySku = chosen.match(/^(?:SKU\s*)?(\d+)$/i)?.[1];
  const products = [...(state.catalog || [])].sort((a, b) =>
    Number(String(b.sheet_name || '').trim() === String(o.product || '').trim())
    - Number(String(a.sheet_name || '').trim() === String(o.product || '').trim()));
  for (const product of products) {
    const variant = (product.variants || []).find((v) =>
      (idMatch && String(v.id) === idMatch[1])
      || (legacySku && String(v.sku) === legacySku)
      || (v.variant_name && String(v.variant_name).trim() === chosen));
    if (variant) return { product, variant };
  }
  return null;
}
// منتج الطلبية وحده في قاعدة بياناتنا: باسم الشيت حرفيًا، أو بمرادف
// شركة التوصيل المعروف له. منه وحده تُستخرج متغيرات عمود «المنتج محليًا».
function orderCatalogProduct(o) {
  const orderProduct = normPurchaseName(o.product);
  if (!orderProduct) return null;
  const exact = (state.catalog || []).find((pr) => normPurchaseName(pr.sheet_name) === orderProduct);
  if (exact) return exact;
  for (const [sheet, aliases] of Object.entries(COMPANY_PRODUCT_ALIASES)) {
    if ([sheet, ...aliases].some((name) => normPurchaseName(name) === orderProduct)) {
      return (state.catalog || []).find((pr) => normPurchaseName(pr.sheet_name) === normPurchaseName(sheet)) || null;
    }
  }
  return null;
}
// عمود «المنتج محليًا» (كان اسمه ملاحظات): قائمة اختيار فيها المتغيرات التفصيلية لمنتج الطلبية
// وحده (عباية أسود - 3… للطقم الليبي فقط)، لا كل منتجات النظام كما في
// عمود «المنتج». الاختيار منها يحدد المتغير بنفس قيمة variant:… فيتزامن
// مع عمود «المنتج»، ويُكتب اسمه التفصيلي عند الرفع في ملاحظات الشحنة
// عند شركة التوصيل مكان «SKU …». المعرف يبقى محفوظًا عندنا ويُرسل
// بالشكل الصحيح كما قبل، ولا يظهر هنا.
function localProductInput(o, style = 'max-width:150px', en = false) {
  const L = (ar, enText) => en ? enText : ar;
  const product = orderCatalogProduct(o);
  const variants = product?.variants || [];
  const chosen = chosenCatalogVariant(o);
  const chosenHere = chosen && product
    && String(chosen.product.id ?? chosen.product.sheet_name) === String(product.id ?? product.sheet_name)
    ? chosen.variant : null;
  const currentValue = chosenHere ? `variant:${chosenHere.id}` : '';
  if (!canPrepareShipment()) {
    return chosenHere ? esc(chosenHere.variant_name || product.sheet_name || '') : '—';
  }
  if (!variants.length) {
    return `<select class="order-variant-note" style="${style}" title="${L('لا متغيرات مسجلة لمنتج هذه الطلبية', 'No variants registered for this product')}" aria-label="${L('المنتج محليًا — لا متغيرات مسجلة', 'Local product — no variants registered')}" disabled>
      <option value="">${L('لا متغيرات لهذا المنتج', 'No variants for this product')}</option></select>`;
  }
  return `<select class="notes-inp order-variant-note" style="${style}" data-id="${o.id}" aria-label="${L('المنتج محليًا — متغير الطلبية', 'Local product — order variant')}" title="${L('متغيرات منتج هذه الطلبية فقط — يُكتب في ملاحظات الشحنة عند الرفع مكان SKU', 'Variants of this product only — written in shipment notes on upload instead of SKU')}">
    <option value="">${L('اختر المتغير', 'Choose variant')}</option>
    ${variants.map((v) => `<option value="variant:${v.id}" ${`variant:${v.id}` === currentValue ? 'selected' : ''}>${esc(v.variant_name || product.sheet_name)}</option>`).join('')}</select>`;
}
// عمود «ملاحظات» الجديد: كتابة حرة خاصة بالمنتج والزبون وما شابه،
// تُحفظ لكل طلبية في order_notes بقاعدة البيانات وتبقى بعد التحديث،
// منفصلة عن ملاحظات الشيت وعن ملاحظات الشحنة عند شركة التوصيل.
function freeNotesInput(o, style = 'max-width:170px', en = false) {
  if (!canPrepareShipment()) return o.order_notes ? esc(o.order_notes) : '—';
  return `<input class="order-free-notes" style="${style}" data-id="${o.id}" value="${esc(o.order_notes || '')}" aria-label="${en ? 'Order notes' : 'ملاحظات الطلبية'}" autocomplete="off" placeholder="${en ? 'Note about product or customer…' : 'ملاحظة عن المنتج أو الزبون…'}" title="${en ? 'Free notes about product and customer — saved for this order' : 'ملاحظات حرة خاصة بالمنتج والزبون — تُحفظ لهذه الطلبية'}">`;
}
// اسم منتج الشيت المرتبط بشحنة شركة: الربط بالمعرف في الكواليس،
// والمعروض للمستخدم اسم المنتج فقط ولا يظهر رقم المعرف أبدًا.
function sheetProductNameOf(x) {
  if (!x) return '';
  if (x.sheet_product_name) return x.sheet_product_name;
  const bySku = (state.catalog || []).find((pr) =>
    (pr.variants || []).some((v) => String(v.sku) === String(x.sku || '')));
  if (bySku) return bySku.sheet_name;
  const ord = (state.orders || []).find((o) => `ORD-${o.id}` === x.ref_number);
  if (ord?.product) return ord.product;
  const desc = String(x.description || '').replace(/\s*[×x]\s*\d+.*$/i, '').trim();
  const byDesc = (state.catalog || []).find((pr) =>
    String(pr.sheet_name || '').trim().toLowerCase() === desc.toLowerCase());
  return byDesc?.sheet_name || '';
}
// خانة «المنتج»: كل متغير تفصيلي باسمه كما في قاعدة بياناتنا (عباية
// أسود - 1، فيست غولف رصاصي - M…) حتى يُختار معرفه SKU الصحيح، وقيمة
// الخيار الداخلية variant:… ومنها يُحفظ المعرف عند الرفع ويُقرأ الاسم
// التفصيلي وسعر الشراء من قاعدتنا. بلا اسم متغير يظهر اسم الشيت وحده.
const companyProductOptionsCache = new WeakMap();
function companyProductSelect(o, style = 'max-width:150px', en = false) {
  // خانة «المنتج»: متغيرات قاعدة بياناتنا بمعرفات SKU وحدها، كل متغير
  // باسمه التفصيلي (عباية أسود - 1، فيست غولف رصاصي - M…) حتى يُختار
  // معرفه الصحيح فيُحفظ عند الرفع مع كود التتبع. لا أوصاف شركة قديمة
  // ولا اسم شيت وحده، فالمتغير يُحدَّد بمعرفه لا بالتخمين.
  let byKey = companyProductOptionsCache.get(state.catalog);
  if (!byKey) { byKey = new Map(); companyProductOptionsCache.set(state.catalog, byKey); }
  if (!byKey.has('options')) {
    const options = [];
    const seen = new Set();
    (state.catalog || []).forEach((pr) => {
      (pr.variants || []).forEach((v) => {
        const value = `variant:${v.id}`;
        if (seen.has(value)) return;
        seen.add(value);
        options.push({ value, label: v.variant_name ? `${pr.sheet_name} — ${v.variant_name}` : pr.sheet_name });
      });
    });
    byKey.set('options', options);
  }
  const options = byKey.get('options');
  const chosenVariant = chosenCatalogVariant(o)?.variant;
  const currentValue = chosenVariant ? `variant:${chosenVariant.id}` : '';
  if (!canPrepareShipment()) {
    const current = options.find((x) => x.value === currentValue);
    return current ? esc(current.label) : '—';
  }
  const htmlKey = `html:${en ? 'en' : 'ar'}:${currentValue}`;
  if (!byKey.has(htmlKey)) {
    byKey.set(htmlKey, `<option value="">${en ? 'Choose variant by SKU' : 'اختر المتغير بمعرف SKU'}</option>`
      + options.map((pr) => `<option value="${esc(pr.value)}" ${pr.value === currentValue ? 'selected' : ''}>${esc(pr.label)}</option>`).join(''));
  }
  return `<select class="notes-inp" style="${style}" data-id="${o.id}" title="${en ? 'Product by SKU' : 'المنتج بمعرف SKU'}" aria-label="${en ? 'Product by SKU' : 'المنتج بمعرف SKU'}">${byKey.get(htmlKey)}</select>`;
}

// ---------- العرض الرئيسي ----------
// إعادة رسم نفس الصفحة تحديث في المكان نفسه دائمًا؛ الصفحة الجديدة وحدها
// تبدأ من الأعلى بقرار التنقل المقصود.
function render(opts = {}) {
  const key = `${state.view}|${state.product || ''}`;
  const samePage = key === lastRenderedViewKey;
  lastRenderedViewKey = key;
  if (!samePage || opts.preserve === false) return renderNow();
  return preserveUi(() => renderNow(), opts);
}
function renderAccessDenied() {
  const safeView = isConfirmation() ? 'orders' : 'overview';
  $('#content').innerHTML = `<section class="card" role="alert" style="max-width:560px;margin:48px auto;text-align:center;padding:36px 28px">
    <h2>ليس لديك حق الوصول إلى هذه الصفحة</h2>
    <p class="muted" style="line-height:1.9">هذا الرابط مخصص لدور آخر، ولم تُعرض أي بيانات منه. ارجع إلى صفحتك الآمنة.</p>
    <p><a class="btn primary" href="${routeFor(safeView)}">الرجوع إلى صفحتي</a></p>
  </section>`;
}
function renderNow() {
  if (state.view === 'access-denied') {
    document.body.classList.toggle('worker-view', isConfirmation());
    renderTopbar(); setPageHeading(); renderAccessDenied(); return;
  }
  const dorviloAdminHome = isAdmin() && state.view === 'overview';
  document.body.classList.toggle('drovia-admin-home', dorviloAdminHome);
  // قالب KORVEX لبقية واجهات المدير وحده؛ الشريط الجديد وحده لكل
  // الأدوار. غير المدير لا يرى أي تعديل آخر من هذه الحزمة.
  document.body.classList.toggle('dorvilo-admin', isAdmin() || isConfirmation());
  document.body.classList.toggle('worker-view', isConfirmation());
  document.body.classList.toggle('dorvilo-admin-product', isAdmin() && state.view === 'product');
  // favicon علامة اللوغو نفسها برابطين media في index.html:
  // القديمة الداكنة لتبويب Chrome الفاتح والجديدة الفاتحة
  // للمظلم.
  const sidebarMark = document.querySelector('.brand-mark');
  const sidebarBrandText = document.querySelector('.brand-text');
  if (sidebarBrandText) {
    // اللوغو فقط بلا اسم نصي مكرر بجانبه؛ الاسم داخل اللوغو نفسه.
    sidebarBrandText.textContent = '';
    sidebarBrandText.classList.add('dorvilo-brand-text-hidden');
    sidebarBrandText.removeAttribute('dir'); sidebarBrandText.removeAttribute('translate');
  }
  if (sidebarMark) {
    if (!sidebarMark.querySelector('.dorvilo-mark-img')) {
      sidebarMark.innerHTML = dorviloMark('dorvilo-mark-sidebar');
    }
    sidebarMark.classList.add('dorvilo-sidebar-toggle');
    sidebarMark.setAttribute('role', 'button');
    sidebarMark.setAttribute('tabindex', '0');
    sidebarMark.setAttribute('data-dorvilo-sidebar-toggle', '');
    sidebarMark.setAttribute('aria-controls', 'sidebar');
    sidebarMark.setAttribute('aria-expanded', String(sidebarExpanded()));
    sidebarMark.setAttribute('aria-label', state.adminLang === 'en' ? 'Expand or collapse sidebar' : 'تمديد أو تقليص الجانب');
    sidebarMark.setAttribute('title', state.adminLang === 'en' ? 'Expand or collapse sidebar' : 'تمديد أو تقليص الجانب');
  }
  renderTopbar();
  setPageHeading();
  if (!bootstrapDataReady) { renderRouteSkeleton(); return; }
  if (state.view === 'orders') return preserveUi(renderWorkOrders);
  if (state.view === 'search') return preserveUi(renderSearch);
  if (state.view === 'earnings') return preserveUi(renderEarnings);
  if (state.view === 'products') return preserveUi(renderProducts);
  if (state.view === 'shipments') return preserveUi(renderShipments);
  if (state.view === 'fees') return renderFees();
  if (state.view === 'inventory') return renderInventory();
  if (state.view === 'payouts') return preserveUi(renderPayouts);
  if (state.view === 'channels') return preserveUi(renderChannels);
  if (state.view === 'apps') return preserveUi(renderApps);
  if (state.view === 'members') return preserveUi(renderMembers);
  if (state.view === 'subscriptions') return preserveUi(renderSubscriptions);
  if (state.view === 'settings') return preserveUi(renderSettings);
  renderDashboard();
}

function donut(pct, color = '#16A34A', track = '#F43F5E', label = '') {
  const r = 52, c = 2 * Math.PI * r, filled = c * Math.min(100, Math.max(0, pct)) / 100;
  // النسبة قد تتجاوز 100% (مسلّمة في الفترة رُفعت قبلها): الرقم الحقيقي
  // يبقى كما هو، والقوس وحده يُحصر عند دائرة كاملة فلا يتجاوز بصريًا.
  const a11y = label ? ` role="img" aria-label="${esc(label)}: ${pct}%"` : '';
  return `<div class="donut"${a11y}><svg width="128" height="128" viewBox="0 0 128 128" aria-hidden="true" focusable="false">
    <circle cx="64" cy="64" r="${r}" fill="none" stroke="${track}" stroke-width="15" opacity=".85"/>
    <circle cx="64" cy="64" r="${r}" fill="none" stroke="${color}" stroke-width="15"
      stroke-dasharray="${filled} ${c}" stroke-linecap="round"/></svg>
    <div class="donut-center"${label ? ' aria-hidden="true"' : ''}>${pct}%</div></div>`;
}

function notificationListHtml(){
  const rows=state.notifications||[];
  return `<div class="card"><h3>تنبيهات المنصة <span class="count">(${rows.filter(n=>!n.read_at).length} غير مقروء)</span></h3>
    ${state.callbacksDue?.length?`<p class="chip red">إعادة اتصال مستحقة الآن: ${state.callbacksDue.length}</p>`:''}
    ${rows.length?rows.map(n=>`<div class="order-card" style="${n.read_at?'opacity:.65':''}"><b>${esc(n.title)}</b>
      <div>${esc(n.body||'')}</div><div class="cell-sub">${esc(String(n.created_at||'').replace('T',' ').slice(0,16))} · ${esc(n.type)}</div></div>`).join('')
      :'<div class="empty">لا تنبيهات بعد</div>'}
    ${rows.some(n=>!n.read_at)?'<button type="button" class="btn outline" id="notif-read-all">تعليم الكل كمقروء</button>':''}</div>`;
}
function bindNotifications(){
  $('#notif-read-all')?.addEventListener('click',async()=>{
    try{await api('/api/crm/notifications/read',{method:'POST',body:{}});
      state.notifications=(state.notifications||[]).map(n=>({...n,read_at:n.read_at||new Date().toISOString()}));
      toast('عُلّمت التنبيهات كمقروءة');renderNav();render();
    }catch(e){toast(e.message,true);}
  });
}
let searchRequestSeq = 0;
async function renderSearch(){
  const r=state.searchResults;
  $('#content').innerHTML=`<div class="dorvilo-page">
    <form class="card" id="crm-search-form"><h3>البحث</h3>
      <label>رقم تتبع التوصيل أو رقم الطلبية في قاعدة البيانات أو الهاتف أو الاسم أو المنتج أو أي بيانات
      <input id="crm-search-q" type="search" name="crm-search-q" value="${esc(state.searchQuery||'')}" placeholder="مثال: N7040000 أو 431 أو 0912345678 أو اسم الزبون" autocomplete="off" spellcheck="false"></label>
      <button class="btn primary" type="submit">بحث</button></form>
    <div id="crm-search-results" aria-live="polite">${r?searchResultsHtml(r):'<div class="card empty">اكتب أي بيانات وابحث؛ النتيجة تعرض الطلبية وتاريخها كله مرحلة مرحلة.</div>'}</div>
  </div>`;
  bindSearchResults();
  let searchTypingTimer=null;
  $('#crm-search-q').addEventListener('input',()=>{
    clearTimeout(searchTypingTimer);
    searchTypingTimer=setTimeout(()=>$('#crm-search-form')?.requestSubmit(),350);
  });
  $('#crm-search-form').addEventListener('submit',async(e)=>{
    e.preventDefault();
    // أرقام عربية تُرسل لاتينية، والهاتف بصيغة 00218/+218 يُرسل
    // محليًا 09… حتى يطابق المخزن عند الخادم كما يطابق هنا.
    const rawQuery=normDigits($('#crm-search-q').value).trim();
    state.searchQuery=/^\+?[\d\s-]+$/.test(rawQuery)&&rawQuery.replace(/\D/g,'').length>=9
      ? displayPhone(rawQuery) : rawQuery;
    if(!state.searchQuery){state.searchResults=null;
      $('#crm-search-results').innerHTML='<div class="card empty">اكتب أي بيانات وابحث؛ النتيجة تعرض الطلبية وتاريخها كله مرحلة مرحلة.</div>';
      return;}
    const btn=e.target.querySelector('button[type=submit]');
    const seq=++searchRequestSeq;
    if(btn){btn.disabled=true;btn.textContent='جارٍ البحث…';}
    const box=$('#crm-search-results');box.innerHTML='<div class="card empty">جارٍ البحث…</div>';
    try{const r=await api(`/api/crm/search?q=${encodeURIComponent(state.searchQuery)}`);
      if(seq!==searchRequestSeq||!box.isConnected)return;
      state.searchResults=r;
      box.innerHTML=searchResultsHtml(state.searchResults);bindSearchResults();
    }catch(err){if(seq===searchRequestSeq&&box.isConnected)box.innerHTML=`<div class="card empty">${esc(err.message)}</div>`;}
    finally{if(seq===searchRequestSeq&&btn?.isConnected){btn.disabled=false;btn.textContent='بحث';}}
  });
}
function searchResultsHtml(r){
  const orders=r.orders||[],ships=r.companyShipments||[];
  const q=state.searchQuery||'';
  const hl=(v)=>highlightHtml(v,q);
  if(!orders.length&&!ships.length)return `<div class="card empty">لا نتائج مطابقة لـ«${esc(q)}»</div>`;
  return `<div class="card"><h3>النتائج (${orders.length} طلبية · ${ships.length} شحنة شركة)</h3>
    <div class="cell-sub" style="margin-bottom:10px">بحثت عن: <b>${esc(q)}</b> — المطابقة مميزة بالأصفر</div>
    ${orders.map(o=>`<div class="order-card"><b>#${hl(o.id)} · ${hl(o.customer_name||'—')}</b>
      <div>${hl(o.product||'')} · ${phoneCopyHtml(o.phone, '', hl(displayPhone(o.phone)))} · ${hl(o.wilaya||'')} / ${hl(o.commune||'')}</div>
      ${(o.code||o.tracking_code||o.shipment_code)?`<div class="cell-sub">كود التتبع: ${trackingCopyHtml(o.code||o.tracking_code||o.shipment_code, '', hl(o.code||o.tracking_code||o.shipment_code))}</div>`:''}
      <div class="cell-sub">${esc(o.day||'')} · ${hl(canonicalStatus(o.status)||'بدون حالة')} · ${esc(o.crm_risk?`ثقة ${o.crm_risk.trustScore??'—'}% · استلام ${o.crm_risk.deliveryProbability??'—'}% · رجوع ${o.crm_risk.returnProbability??'—'}%`:'')}</div>
      <button type="button" class="btn small primary search-history-btn" data-id="${o.id}">تاريخ الطلب كله</button></div>`).join('')}
    ${ships.map(x=>`<div class="order-card"><b>${trackingCopyHtml(x.code, '', hl(x.code))}</b><div>${hl(x.recipient_name||'')} · ${hl(x.status_name||x.status_code||'')}</div>
      ${x.recipient_mobile?`<div>${phoneCopyHtml(x.recipient_mobile, '', hl(displayPhone(x.recipient_mobile)))}</div>`:''}
      <div class="cell-sub">${hl(x.ref_number||'')} · ${hl(x.sheet_product_name||x.description||'')}</div></div>`).join('')}
  </div>`;
}
function bindSearchResults(){
  document.querySelectorAll('.search-history-btn').forEach(el=>el.addEventListener('click',()=>{
    const id=Number(el.dataset.id);
    if(!state.orders.some(o=>o.id===id)){const found=(state.searchResults?.orders||[]).find(o=>o.id===id);if(found)state.orders=[found,...state.orders];}
    openOrderDetail(id);
  }));
}
function renderDashboard() {
  const confirmationView = isConfirmation();
  // صفحة الاستقبال للمدير فقط، وإحصائيات كل منتج فردي للمدير بنفس
  // واجهة استقباله حرفيًا (بطاقات ومعلومات وخانات وحساب وتصميم)
  // بلا جهة «أفضل المنتجات» لأننا في المنتج نفسه. غير المدير يبقى
  // على الواجهة والحسابات القديمة حرفيًا.
  const adminHome = isAdmin() && state.view === 'overview';
  const adminProduct = isAdmin() && state.view === 'product';
  const adminDash = adminHome || adminProduct;
  const productView = state.view === 'product' && !!state.product;
  const adminEn = adminDash && state.adminLang === 'en';
  const productWork = productView ? buildWorkOrders(state.product, adminEn) : null;
  const t = (ar, en) => adminEn ? en : ar;
  const scopedAll = scopedOrders();
  // الواردة: ما دخل المنصة من كل قنوات البيع، بتاريخ الطلبية أو لحظة دخولها إن غاب التاريخ
  const incomingDate = (o) => o.day || o.created_at;
  const scoped = scopedAll.filter((o) => inPeriod(incomingDate(o), state.period));
  // تعريفات المدير: الواردة مستلمة من غوغل شيت/قنواته، والمؤكدة منها.
  const adminIncoming = scoped.filter((o) => ['sheet', 'channel', 'csv'].includes(o.source) || o.channel_id);
  const adminConfirmed = adminIncoming.filter((o) => isConfirmedStatus(o.status));
  // جدول طلبات المدير وشريط حالاته يخضعان لنفس الفيلتر الزمني كما
  // هو؛ غير المدير يبقى جدوله وشريطه كل الوقت كما كان. الشريط
  // يستثني المرفوعة والمحذوفة افتراضيًا من أعداده كما يستثنيها
  // الجدول، وعند إظهار المخفية تعود أعدادها إليه.
  const stripBase = scopedAll.filter((o) => (state.showHidden || !o.hidden_from_table)
    && (!isAdmin() || (!isUploadedOrder(o) && inPeriod(incomingDate(o), state.period))));
  const stripByStatus = {};
  stripBase.forEach((o) => { const k = canonicalStatus(o.status) || 'بدون حالة'; stripByStatus[k] = (stripByStatus[k] || 0) + 1; });
  const ordersVisibleTotal = isAdmin() ? stripBase.length
    : scopedAll.filter((o) => !isUploadedOrder(o) && (!o.hidden_from_table || state.showHidden)).length;
  // فلتر المستخدم وتحديده يبقيان كما هما عند أي تحديث أو زر؛ لا يُلغى
  // فلتر ولا يُنقص تحديد إلا بفعل صريح من المستخدم نفسه
  const orders = filteredOrders();
  const st = statsOf(scoped);
  const fst = statsOf(orders);
  // المرفوعة المعروضة = المؤكدة في الفترة − طلبيتا كرسي الصلاة
  // المؤكدتان. الشحنات الفعلية عند الشركة تبقى كما هي في التتبع.
  const uploadedCalc = uploadedDisplay(scoped, isUploadedOrder);
  const uploadedOrders = uploadedCalc.orders;
  const uploadedCount = uploadedCalc.uploadedCount;
  // شحنات الشركة في نفس الفترة (وللمنتج: المرتبطة بطلباته)
  const productOrderIds = new Set(scopedAll.map((o) => `ORD-${o.id}`));
  const normPhone = (v) => String(v || '').replace(/\D/g, '').slice(-9);
  // أسماء المنتجات في نظام شركة التوصيل تختلف عن الشيت
  const PRODUCT_ALIASES = COMPANY_PRODUCT_ALIASES;
  const aliases = PRODUCT_ALIASES[state.product] || [state.product || ''];
  const descMatch = (x) => aliases.some((a) => a && String(x.description || '').includes(a));
  // المسلّمة/المرتجعة وقيد التوصيل من بيانات شركة التوصيل الفعلية.
  // cUploaded عدد الشحنات الفعلية المنشأة عند الشركة في الفترة للبيان
  // في تفاصيل الخانة فقط؛ عدد خانة المرفوعة نفسه uploadedCount أعلاه.
  const RETURNED_CODES = ['RTRN','RTS','RCV','OTR'];
  let companyScoped = state.companyShipments || [];
  // صفحة المنتج: شحنات هذا المنتج وحده بمرجع طلبيته أو اسم شيتها أو
  // وصف الشركة المرادف له. لا مطابقة بالهاتف وحده: زبون اشترى منتجين
  // كانت شحنة منتجه الآخر تدخل هنا فتُخصم بسعر شرائها من فايدة هذا
  // المنتج وتنقصها عن أرقامها المعروضة (52 مسلّمة × 7 لا تعطي 171).
  if (state.view === 'product') companyScoped = companyScoped.filter((x) => productOrderIds.has(x.ref_number) || sheetProductNameOf(x) === state.product || descMatch(x));
  const cUploaded = companyScoped.filter((x) => inPeriod(x.company_created_at, state.period));
  // مرتجعة في طريق الرجوع (RTS/OTR) قد لا تحمل تاريخ رجوع بعد: تُحسب في فترة تشمل اليوم فقط
  const periodIncludesToday = state.period === 'custom'
    ? state.adminCustomFrom <= localDateStr() && localDateStr() <= state.adminCustomTo
    : state.period !== 'yesterday';
  const finishedInPeriod = (x) => inPeriod(x.delivered_or_returned_date, state.period)
    || (!x.delivered_or_returned_date && periodIncludesToday && RETURNED_CODES.includes(x.status_code));
  const cDelivered = companyScoped.filter((x) => x.status_code === 'DTR' && inPeriod(x.delivered_or_returned_date, state.period));
  const cReturned = companyScoped.filter((x) => RETURNED_CODES.includes(x.status_code) && finishedInPeriod(x));
  // قيد التوصيل الآن لحظيًا: نحو الزبون فقط والمرتجع خارج الحساب، لا حسب فلتر الفترة
  const cInTransitNow = companyScoped.filter(isInTransitShipment);
  // المرفوعة للمدير: شحنات رُفعت بالفعل إلى الشركة في الفترة.
  // المرفوعة فعلًا للمدير: شحنات الفترة عند الشركة بلا المرفوضة RJCT،
  // وقيد التوصيل بحالات «نحو الزبون» المعروفة فقط فلا يدخل مرتجع أو مجهول.
  const adminUploaded = cUploaded.filter((x) => x.status_code !== 'RJCT');
  const adminUploadedCount = adminUploaded.length;
  const adminInTransit = cInTransitNow.filter((x) =>
    TOWARD_CUSTOMER_SHIP_STATUSES.some(([code]) => code === x.status_code));
  // نسبة توصيل المدير حرفيًا: الطلبات المسلمة ÷ الطلبات المرفوعة
  // إلى شركة التوصيل في الفترة، باتساق في الدونات وأفضل المنتجات.
  const adminDeliveryRate = adminUploadedCount
    ? Math.round(cDelivered.length / adminUploadedCount * 1000) / 10 : 0;
  const adminConfirmationRate = adminIncoming.length
    ? Math.round(adminConfirmed.length / adminIncoming.length * 1000) / 10 : 0;
  // نسبة التوصيل = المسلّمة ÷ المرفوعة المعروضة في الفترة
  // (المؤكدة − طلبيتا كرسي الصلاة المؤكدتان).
  const deliveryRate = uploadedCount ? Math.round(cDelivered.length / uploadedCount * 1000) / 10 : 0;
  const returnsCost = cReturned.reduce((a, x) => a + (x.return_fees || 0), 0);
  // الدراسات كاملة بكل حقولها (جملة/مخزون/كلمات الشيت والتوصيل والإعلانات)؛
  // منتجات الشركة وحدها لا تحمل هذه البيانات، فلا تحل محل الدراسات
  const studies = (state.settings.studies || []).length
    ? state.settings.studies
    : (state.companyProducts || []).map((name) => ({ name, stock: 0, deliveryKeywords: name, sheetKeywords: '', adsKeywords: '', wholesale: 0 }));
  const kwList = (txt) => String(txt || '').split(/[,،]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  // اسم المنتج كما في الشيت إن أمكن، حتى لا ينقسم المنتج الواحد بين اسم الدراسة واسم الطلبية
  const canonicalStudyName = (study) => (state.products || []).find((prod) =>
    kwList(study.sheetKeywords).some((k) => prod.toLowerCase().includes(k) || k.includes(prod.toLowerCase()))) || study.name;
  // إنفاق ميتا آخر 30 يومًا (حساب 2295736347934484، جُلب 2026-12-16)
  const AD_SPEND_USD = {};
  const spendMap = new Map();
  const addSpend = (name, amount) => {
    if (!name) return;
    spendMap.set(name, (spendMap.get(name) || 0) + Number(amount || 0));
  };
  Object.entries(AD_SPEND_USD)
    .filter(([name]) => state.view !== 'product' || name === state.product)
    .forEach(([name, amount]) => addSpend(name, amount));
  let adSpend = [...spendMap.values()].reduce((a, b) => a + b, 0);
  // أسماء حملات المنتج في قسم «المنتجات» أولًا: يُنسب إنفاق Meta لكل منتج
  // بحملاته وحدها وتُجمع حملاته المتعددة عبر حساباته؛ بلا أسماء حملات
  // مسجلة يبقى حساب الدراسات القديم كما كان
  const catalogCampaignProducts = (state.catalog || []).filter((pr) => (pr.campaign_names || []).length);
  if (state.metaCampaigns && catalogCampaignProducts.length) {
    spendMap.clear();
    for (const entry of state.metaByProduct || []) {
      if (state.view === 'product' && entry.sheet_name !== state.product) continue;
      addSpend(entry.sheet_name, entry.spend);
    }
    adSpend = [...spendMap.values()].reduce((a, b) => a + b, 0);
  } else if (state.metaCampaigns && studies.length) {
    const matchStudy = (st2) => state.metaCampaigns.filter((c) =>
      kwList(st2.adsKeywords).some((k) => c.name.toLowerCase().includes(k)))
      .reduce((a, c) => a + c.spend, 0);
    spendMap.clear();
    if (state.view === 'product') {
      const st2 = studies.find((x) => kwList(x.sheetKeywords).some((k) =>
        state.product.toLowerCase().includes(k) || k.includes(state.product.toLowerCase())));
      if (st2) addSpend(canonicalStudyName(st2), matchStudy(st2));
    } else studies.forEach((st2) => addSpend(canonicalStudyName(st2), matchStudy(st2)));
    adSpend = [...spendMap.values()].reduce((a, b) => a + b, 0);
  }
  // بلا كلمات حملات/دراسات منسوبة: إنفاق كل الحملات المسحوبة هو إنفاق
  // الفترة، حتى لا تظهر الخانة $0.00 مضلّلة والبيانات مسحوبة فعلًا.
  const metaFetched = Array.isArray(state.metaCampaigns) && state.metaPeriod === metaPeriodKey();
  if (metaFetched && !catalogCampaignProducts.length && !spendMap.size && state.view !== 'product') {
    adSpend = state.metaCampaigns.reduce((a, c) => a + (Number(c.spend) || 0), 0);
  }
  const adSpendKnown = metaFetched;
  // كوست الإعلان = إنفاق الفترة ÷ الطلبات الواردة في الفترة نفسها.
  const adCostDenominator = adminDash ? adminIncoming.length : st.total;
  // كوست إعلان المدير من إنفاق ميتا الكلي في الفترة (كالفايدة والكوست
  // النهائي) لا المنسوب بالكلمات فقط، ولا يُعرض من سحب ناقص الأخطاء.
  const adCostSpend = adminHome && metaFetched
    ? state.metaCampaigns.reduce((a, c) => a + (Number(c.spend) || 0), 0) : adSpend;
  const adCostUsd = adCostDenominator && adSpendKnown
    && (!adminDash || !(state.metaErrors || []).length)
    ? adCostSpend / adCostDenominator : null;
  // عدد القطع في الشحنة: كمية الطلبية المرتبطة أولًا، ثم بيانات الشركة،
  // ثم «×N» في الوصف؛ حتى لا تُخصم قطعة واحدة من طلبية متعددة القطع.
  const orderByRefForCost = new Map(state.orders.map((o) => [`ORD-${o.id}`, o]));
  // الربط بكود التتبع N أيضًا، حتى إن انكسر مرجع ORD في جلب الشركة
  // تبقى كمية الطلبية الحقيقية هي مصدر القطع لا وصف الشركة.
  const orderByCodeForCost = new Map((state.shipments || [])
    .filter((sh) => String(sh.code || '').trim())
    .map((sh) => [String(sh.code).trim(),
      state.orders.find((o) => o.id === sh.order_id) || null]));
  const orderForCost = (x) => orderByCodeForCost.get(String(x.code || '').trim())
    || orderByRefForCost.get(x.ref_number) || null;
  const piecesOf = (x) => deliveredPiecesOf(x, orderForCost(x));
  const kw2 = (txt) => String(txt || '').split(/[,،]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  // تطبيع عربي للمطابقة: «منشر ملابس» تطابق «منشر الملابس»، وة/ه وي/ى لا تفرّق
  const normAr = (v) => String(v || '').toLowerCase()
    .replace(/[ً-ٰٟ]/g, '').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[إأآ]/g, 'ا')
    .split(/\s+/).map((w) => w.replace(/^ال/, '')).join(' ').trim();
  const studyOfShipment = (x) => studies.find((st2) => kw2(st2.deliveryKeywords).some((k) =>
    normAr(x.description).includes(normAr(k))));
  // الفايدة الصافية = المبلغ المحصّل الصافي − (قطع المسلّمة × ثمن القطعة)
  // − مصاريف 15 لكل طلب مسلّم − (المنفق بالدولار كله في الفترة × 11.5).
  // سعر شراء كل قطعة من قاعدتنا عبر SKU أو اختيار الطلبية أو اسم المنتج
  // المسجل/مرادف الشركة؛ الشحنة القديمة بلا SKU لا تُحسب بصفر أبدًا.
  // إن نقص سعر أي منتج مسلّم فالفايدة «—» مع بيان الناقص بالاسم والعدد.
  const variantBySku = new Map();
  (state.catalog || []).forEach((pr) => (pr.variants || []).forEach((v) => {
    if (v.sku) variantBySku.set(String(v.sku), { product: pr, variant: v });
  }));
  let productWholesaleRate = 0;
  if (state.view === 'product') {
    const matches = studies.filter((x) => kw2(x.sheetKeywords).some((k) =>
      state.product.toLowerCase().includes(k) || k.includes(state.product.toLowerCase())));
    // دراستان تطابقان المنتج: لا تخمين لسعر الجملة، فتبقى الفايدة «—».
    productWholesaleRate = matches.length === 1 ? Number(matches[0]?.wholesale || 0) : 0;
  }
  const studyWholesaleRateOfShipment = (x) => {
    const matches = studies.filter((st2) => kw2(st2.deliveryKeywords).some((k) =>
      normAr(x.description).includes(normAr(k))));
    return matches.length === 1 ? Number(matches[0]?.wholesale || 0) : 0;
  };
  const purchaseCostOf = (x) => purchaseCostForDeliveredShipment(x, {
    catalog: state.catalog || [],
    order: orderForCost(x),
    pieces: piecesOf(x),
    // جملة الدراسة احتياط لمنتج غير مسجل في «المنتجات» فقط، وبشرط أن
    // تكون أكبر من صفر؛ الصفر ليس سعر شراء معروفًا ولا يُخصم كأنه سعر.
    fallbackWholesaleRate: state.view === 'product' ? productWholesaleRate
      : studyWholesaleRateOfShipment(x),
  });
  let wholesaleCost = 0;
  let deliveredPieces = 0;
  const missingPurchase = new Map();
  cDelivered.forEach((x) => {
    const pc = purchaseCostOf(x);
    const pieces = piecesOf(x);
    wholesaleCost += pc.cost;
    deliveredPieces += pieces;
    if (!pc.known) {
      const label = pc.missingLabel || pc.productName || 'منتج غير معروف';
      const row = missingPurchase.get(label) || { orders: 0, pieces: 0 };
      row.orders++; row.pieces += pieces;
      missingPurchase.set(label, row);
    }
  });
  const purchaseKnown = missingPurchase.size === 0;
  const missingPurchaseText = [...missingPurchase.entries()]
    .map(([label, row]) => `${label} (${row.orders} طلب، ${row.pieces} قطعة)`).join(' · ');
  // المستحق لك في الفترة: مستحق المسلّمة فيها بعد حق الشركة، ناقص مستحق مرتجعاتها (سالب عند الشركة)
  // «المبلغ المحصّل الصافي»: صافي ما يصله فعليًا في الفترة من أرقام API
  // كما هي. مستحق المسلّمة customerDue أصلًا بعد اقتطاع حق خدمة التوصيل
  // وحقوق التوصيل كلها، فلا تُخصم مرة ثانية باجتهاد من عندنا؛ ويُجمع معه
  // مستحق المرتجعات كما أرسلته الشركة (سالب بكلفتها وحقوقها). هذا قبل
  // خصم سحبات payout، بخلاف «🏦 المستحق لك» التي تعرض المتبقي بعد السحب.
  const deliveredNetDue = cDelivered.reduce((a, x) => a + effectiveDue(x), 0);
  const returnedNetDue = cReturned.reduce((a, x) => a + effectiveDue(x), 0);
  const netCollectedTotal = deliveredNetDue + returnedNetDue;
  // مستحق شركة ناقص لا يُعامل صفرًا في الفايدة: مرتجع بلا customerDue
  // كان سيخفي كلفته ويضخّم النتيجة، فتظهر «—» حتى يصل الرقم من API.
  const missingCompanyDue = [...cDelivered, ...cReturned].filter((x) =>
    x.customer_due === null || x.customer_due === undefined || x.customer_due === ''
    || !Number.isFinite(Number(x.customer_due)));
  const companyDueKnown = missingCompanyDue.length === 0;
  const fromCompany = netCollectedTotal;
  // سحبات payout المرتبطة بفترة الفلتر تُخصم من المستحق فيُعاد ضبطه من جديد:
  // من جمع مال آخر شهر وسحبه لا يراه في فلتر شهر لأنه سُحب بالفعل.
  // السحب عام لكل المنتجات، فلا يُخصم من مستحق منتج واحد في صفحة المنتج.
  const allocation = state.view === 'product'
    ? { allocated: 0, covering: [] } : payoutAllocation(state.period);
  const withdrawnInPeriod = allocation.allocated;
  const dueAfterPayout = state.view === 'product'
    ? fromCompany : Math.max(0, fromCompany - withdrawnInPeriod);
  // اللافتة: خانة واحدة فقط فيها ما تم سحبه اليوم، بلا تاريخ ولا خانات
  // أخرى ولا كتابة أسفل؛ الضغط عليها يفتح بوب اب تفاصيل السحب.
  const todayPayouts = (state.payouts || []).filter((x) => x.payout_date === localDateStr());
  const todayWithdrawn = todayPayouts.reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const payoutBanner = todayPayouts.length ? `<button type="button" class="card payout-banner" id="payout-banner"
      aria-label="${t('ما تم سحبه — اضغط لعرض تفاصيل السحب', 'Withdrawn today — tap for withdrawal details')}">
      <span>${t('ما تم سحبه', 'Withdrawn today')}</span><b>${fmt(todayWithdrawn)}</b>
    </button>` : '';
  // معادلة ميلود حرفيًا، وكل فترة بحسابها (وعند «الكل» بأرقام الكل):
  // الفايدة الصافية = المبلغ المحصّل الصافي − (قطع المسلّمة × ثمن القطعة
  // الفعّال) − مصاريف 15 دينارًا ليبيًا لكل طلب مسلّم − (المنفق بالدولار
  // كله في الفترة المحددة × 11.5). إن غاب سعر الشراء أو الإنفاق تظهر «—».
  const deliveredOrderExpenses = cDelivered.length * 15;
  // في النظرة العامة يُخصم المنفق بالدولار كله في الفترة، لا الجزء
  // المنسوب بكلمات الحملات فقط؛ وفي صفحة منتج يُخصم إنفاق ذلك المنتج.
  const grossAdSpend = metaFetched
    ? state.metaCampaigns.reduce((a, c) => a + (Number(c.spend) || 0), 0) : 0;
  const profitAdSpend = state.view === 'product' ? adSpend : grossAdSpend;
  // خطأ حساب إعلاني واحد يعني إنفاقًا قد يكون ناقصًا؛ لا فايدة برقم
  // مضخّم من سحب جزئي، بل «—» حتى يكتمل سحب الفترة بلا أخطاء.
  const metaSpendComplete = metaFetched && !(state.metaErrors || []).length;
  const profitAdSpendKnown = state.view === 'product'
    ? metaSpendComplete && spendMap.size > 0 : metaSpendComplete;
  const profitKnown = profitAdSpendKnown && purchaseKnown && companyDueKnown;
  // الكوست النهائي = الإنفاق الكلي في الفترة ÷ الطلبات المسلّمة
  // (في صفحة منتج: إنفاق ذلك المنتج ÷ مسلّمته). إن لم يُسحب الإنفاق
  // كاملًا أو لا مسلّمة فـ«—» ولا يُخترع رقم، وعامل التأكيد محجوب
  // عن المال فلا يرى الكوست.
  const finalCostUsd = !confirmationView && cDelivered.length && profitAdSpendKnown
    ? profitAdSpend / cDelivered.length : null;
  const profit = calculateNetProfit({ netCollectedTotal,
    deliveredCount: cDelivered.length, wholesaleCost, adSpendUsd: profitAdSpend });
  // ---------- تفاصيل الطلبيات داخل كل خانة KPI (نفس الفترة ونفس مصادر الحساب) ----------
  const periodLabel = state.period === 'custom'
    ? t(`${state.adminCustomFrom} ← ${state.adminCustomTo}`,
        `${state.adminCustomFrom} → ${state.adminCustomTo}`)
    : t((PERIODS.find(([v]) => v === state.period) || [])[1] || state.period,
        ({ today: 'Today', yesterday: 'Yesterday', '3d': 'Last 3 days', week: 'Last week', month: 'Last month', all: 'All time' })[state.period] || state.period);
  const orderByRef = new Map(state.orders.map((o) => [`ORD-${o.id}`, o]));
  const productsByPhone = new Map();
  state.orders.forEach((o) => {
    const ph = normPhone(o.phone);
    if (!ph || !o.product) return;
    if (!productsByPhone.has(ph)) productsByPhone.set(ph, new Set());
    productsByPhone.get(ph).add(o.product);
  });
  // منتج الشحنة: من طلبيتها أولًا، ثم دراسة التوصيل، ثم أسماء المنتجات عند الشركة،
  // ثم رقم الهاتف إن كان لمنتج واحد، وأخيرًا وصف الشحنة كما هو حتى لا تختفي أي شحنة من التفاصيل
  const shipmentProductName = (x) => {
    const linkedName = sheetProductNameOf(x);
    if (linkedName) return linkedName;
    const ord = orderByRef.get(x.ref_number);
    if (ord?.product) return ord.product;
    // التجميع عبر كل معرفات SKU للمنتج، ويُعرض تحت اسم المنتج في الشيت
    const descBase = String(x.description || '').replace(/\s*[×x]\s*\d+.*$/i, '').trim().toLowerCase();
    const catalogHit = (state.catalog || []).find((pr) =>
      String(pr.sheet_name || '').trim().toLowerCase() === descBase);
    if (catalogHit) return catalogHit.sheet_name;
    const study = studyOfShipment(x);
    if (study) return canonicalStudyName(study);
    const alias = Object.entries(PRODUCT_ALIASES).find(([, arr]) =>
      arr.some((a) => String(x.description || '').includes(a)));
    if (alias) return alias[0];
    const byPhone = productsByPhone.get(normPhone(x.recipient_mobile));
    if (byPhone?.size === 1) return [...byPhone][0];
    const desc = String(x.description || '').replace(/\s*[×x]\s*\d+.*$/i, '').trim();
    return desc || 'غير مصنّف';
  };
  const trackingOfOrder = (o) => shipmentOf(o.id)?.code
    || (state.companyShipments || []).find((x) => x.ref_number === `ORD-${o.id}`)?.code || '—';
  const orderRow = (o, value) => ({ num: '#' + o.id, dbNum: '#' + o.id, tracking: trackingOfOrder(o),
    customer: o.customer_name || '—', product: o.product || '—',
    zone: [o.wilaya || o.commune, o.subzone_name || (o.wilaya ? o.commune : '')].filter(Boolean).join(' / ') || '—',
    status: canonicalStatus(o.status) || '—', value });
  // ملاحظات الاقتطاعات في خانتي «🏦 المستحق لك» و«المبلغ المحصّل الصافي» فقط، لا في باقي الخانات.
  // اسم المتغير الفرعي بمعرف SKU وحده من قاعدة بياناتنا، مربوطًا بكود
  // تتبع الشحنة المرتجعة وطلبية رفعها؛ غير المعروف يُقال صراحة.
  // كود التتبع N يُطابَق مع طلبات قاعدة بياناتنا عبر شحنة الرفع
  // المحفوظة بهذا الكود، حتى إن انكسر مرجع ORD في جلب الشركة.
  const orderByShipmentCode = new Map((state.shipments || [])
    .filter((sh) => String(sh.code || '').trim())
    .map((sh) => [String(sh.code).trim(), state.orders.find((o) => o.id === sh.order_id) || null]));
  const shipmentVariantName = (x, ord) => {
    // المتغير بمعرف SKU وحده من قاعدة بياناتنا: معرف الشحنة المحفوظ
    // عند الرفع والمربوط بكود تتبعها، أو اختيار صريح في خانة «المنتج».
    // لا مقاس شيت ولا وصف ولا هاتف ولا تخمين؛ ما عُرف جزئيًا يُقال
    // كما هو («مقاس 1 — اللون غير معروف») والمجهول «غير معروف».
    const bySkuName = (sku) => (sku ? variantBySku.get(String(sku))?.variant?.variant_name : '') || '';
    // الاسم التفصيلي ومعرفه معًا كما طلب ميلود في عمود المرتجعات.
    const withSku = (name, sku) => (name && sku ? `${name} · المعرف: ${sku}` : name);
    const codeShipment = (state.shipments || []).find((sh) => String(sh.code || '').trim() === String(x.code || '').trim());
    const knownSku = String(x.variant_sku || x.sku || codeShipment?.sku
      || ord?.shipment_sku || ord?.sku || '').trim();
    const fromSku = String(x.variant_name || '').trim() || bySkuName(knownSku);
    if (fromSku) return withSku(fromSku, knownSku);
    const chosen = String(ord?.notes || '').trim();
    const idMatch = chosen.match(/^variant:(\d+)$/i);
    if (idMatch) {
      const hit = (state.catalog || []).flatMap((pr) => pr.variants || [])
        .find((v) => String(v.id) === idMatch[1]);
      if (hit?.variant_name) return withSku(hit.variant_name, hit.sku || '');
    }
    const skuMatch = chosen.match(/^(?:SKU\s*)?(\d+)$/i);
    if (skuMatch && bySkuName(skuMatch[1])) return withSku(bySkuName(skuMatch[1]), skuMatch[1]);
    if (chosen) {
      const exact = (state.catalog || []).flatMap((pr) => pr.variants || [])
        .find((v) => String(v.variant_name || '').trim() === chosen);
      if (exact?.variant_name) return withSku(exact.variant_name, exact.sku || '');
    }
    if (String(x.variant_partial || '').trim()) return x.variant_partial;
    const sheetText = String(ord?.variant || '').trim();
    if (/^\d+$/.test(sheetText)) return `مقاس ${sheetText} — اللون غير معروف`;
    if (sheetText) return `غير معروف — في الشيت: ${sheetText}`;
    return 'غير معروف';
  };
  const shipRow = (x, value, includeDeductions = false, en = false) => { const ord = orderByShipmentCode.get(String(x.code || '').trim()) || orderByRef.get(x.ref_number);
    return { num: x.code || x.ref_number || '—',
      dbNum: ord ? '#' + ord.id : (/^ORD-(\d+)$/.test(x.ref_number || '') ? '#' + x.ref_number.slice(4) : '—'),
      tracking: x.code || '—',
      customer: x.recipient_name || ord?.customer_name || '—',
      product: shipmentProductName(x), variant: shipmentVariantName(x, ord),
      zone: [x.recipient_zone || ord?.wilaya || ord?.commune, x.recipient_subzone || ord?.subzone_name].filter(Boolean).join(' / ') || '—',
      status: x.status_name || x.status_code || '—', value,
      note: x.company_notes || '', attempts: x.attempts ?? null,
      deductions: includeDeductions ? companyDeductionsLine(x, en) : '',
      reasonId: x.cancellation_reason_id ?? null }; };
  const confirmedOrders = scoped.filter((o) => isConfirmedStatus(o.status));
  // أفضل المنتجات في الفترة: المقارنة أولًا بعدد الطلبيات الواردة لكل منتج،
  // ثم نسبة التأكيد (المؤكدة ÷ الواردة)، ثم نسبة التوصيل (المسلّمة ÷
  // المرفوعة المعروضة: المؤكدة − طلبيتا كرسي الصلاة). الأول بعلامة «الأفضل».
  const bestProductMap = new Map();
  const bestProductOf = (name) => {
    const key = String(name || '').trim() || 'غير مصنّف';
    if (!bestProductMap.has(key)) bestProductMap.set(key, { name: key, incoming: 0, confirmed: 0, uploaded: 0, delivered: 0, returned: 0 });
    return bestProductMap.get(key);
  };
  (adminHome ? adminIncoming : scoped).forEach((o) => {
    const row = bestProductOf(o.product);
    row.incoming++;
    if (isConfirmedStatus(o.status)) row.confirmed++;
  });
  // للمدير: اسم شحنة الشركة يُردّ إلى اسم المنتج الوارد نفسه متى طابقه
  // بعد التطبيع أو بمرادفه المسجل، فلا ينقسم المنتج صفين وتضيع نسبته.
  const adminIncomingNames = new Map();
  if (adminHome) adminIncoming.forEach((o) => {
    const key = normPurchaseName(o.product);
    if (key && !adminIncomingNames.has(key)) adminIncomingNames.set(key, o.product);
    (COMPANY_PRODUCT_ALIASES[o.product] || []).forEach((alias) => {
      const aliasKey = normPurchaseName(alias);
      if (aliasKey && !adminIncomingNames.has(aliasKey)) adminIncomingNames.set(aliasKey, o.product);
    });
  });
  const bestShipmentName = (x) => {
    const name = shipmentProductName(x);
    return adminHome ? (adminIncomingNames.get(normPurchaseName(name)) || name) : name;
  };
  if (adminHome) adminUploaded.forEach((x) => { bestProductOf(bestShipmentName(x)).uploaded++; });
  else uploadedOrders.forEach((o) => { bestProductOf(o.product).uploaded++; });
  cDelivered.forEach((x) => { bestProductOf(bestShipmentName(x)).delivered++; });
  cReturned.forEach((x) => { bestProductOf(bestShipmentName(x)).returned++; });
  const rate1 = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;
  // الكوست النهائي لكل منتج تحت شريطيه: إنفاق حملاته المنسوبة بالكلمة
  // المميزة في اسم الحملة ÷ مسلّمة المنتج في الفترة. بلا سحب إنفاق لهذه
  // الفترة، أو منتج بلا كلمة حملات، أو لا مسلّمة: «—» ولا يُخترع رقم
  const attributedSpendByProduct = new Map();
  // كوست أفضل منتجات المدير لا يُعرض من سحب ميتا ناقص الأخطاء، كالبطاقات.
  if (metaFetched && (!adminHome || !(state.metaErrors || []).length)) {
    const keywordProducts = new Set(catalogCampaignProducts.map((pr) => pr.sheet_name));
    for (const entry of state.metaByProduct || []) {
      if (keywordProducts.has(entry.sheet_name)) {
        attributedSpendByProduct.set(entry.sheet_name, Number(entry.spend) || 0);
      }
    }
  }
  const bestProducts = [...bestProductMap.values()]
    // للمدير يبقى منتج الفترة ظاهرةً ولو لم ترده طلبية فيها ما دامت له
    // مرفوعة/مسلمة/مرتجعة فيها، فلا تختفي أرقام البطاقات من اللوحة.
    .filter((row) => adminHome
      ? (row.incoming > 0 || row.uploaded > 0 || row.delivered > 0 || row.returned > 0)
      : row.incoming > 0)
    .map((row) => ({ ...row,
      confirmationRate: rate1(row.confirmed, row.incoming),
      deliveryRate: rate1(row.delivered, row.uploaded),
      finalCostUsd: attributedSpendByProduct.has(row.name) && row.delivered > 0
        ? attributedSpendByProduct.get(row.name) / row.delivered : null }))
    .sort((a, b) => b.incoming - a.incoming
      || (b.confirmationRate ?? -1) - (a.confirmationRate ?? -1)
      || (b.deliveryRate ?? -1) - (a.deliveryRate ?? -1)
      || a.name.localeCompare(b.name, 'ar'))
    .slice(0, 3); // أفضل المنتجات: 3 الأولى فقط
  const bestRateBar = (label, value, color) => `<span class="best-rate">
      <span>${label}</span><b>${value === null ? '—' : value + '%'}</b>
      <span class="best-bar"><i style="width:${value === null ? 0 : Math.min(100, value)}%;background:${color}"></i></span>
    </span>`;
  let bestProductsPanel = `<div class="card best-products">
      <div class="best-products-head"><h3>🏆 أفضل المنتجات</h3><span class="chip">${esc(periodLabel)}</span></div>
      <div class="muted best-products-note">الترتيب حسب عدد الطلبيات الواردة أولًا، ثم نسبة التأكيد، ثم نسبة التوصيل في الفترة المحددة.</div>
      ${bestProducts.length ? `<div class="best-products-list">${bestProducts.map((row, i) => `
        <div class="best-product-row${i === 0 ? ' is-best' : ''}">
          <div class="best-rank">${i + 1}</div>
          <div class="best-product-main">
            <div class="best-product-name">${esc(row.name)}${i === 0 ? ' <span class="best-flag">⭐ الأفضل</span>' : ''}</div>
            <div class="best-product-counts">واردة <b>${row.incoming}</b> · مؤكدة <b>${row.confirmed}</b> · مرفوعة <b>${row.uploaded}</b> · مسلّمة <b>${row.delivered}</b> · مرتجعة <b>${row.returned}</b></div>
            ${bestRateBar('نسبة التأكيد', row.confirmationRate, '#65B800')}
            ${bestRateBar('نسبة التوصيل', row.deliveryRate, '#7C3AED')}
            <div class="best-final-cost"><span>الكوست النهائي</span><b>${row.finalCostUsd === null ? '—' : '$' + row.finalCostUsd.toFixed(2)}</b></div>
          </div>
        </div>`).join('')}</div>`
      : '<div class="empty best-products-empty"><div class="big">📭</div><b>لا منتجات واردة في الفترة المختارة</b></div>'}
    </div>`;
  if (adminHome) {
    bestProductsPanel = `<div class="card best-products drovia-best">
      <div class="best-products-head"><h3>🏆 ${t('أفضل المنتجات', 'Best products')}</h3><span class="chip">${esc(periodLabel)}</span></div>
      ${bestProducts.length ? `<div class="best-products-list">${bestProducts.map((row, i) => `
        <button type="button" class="best-product-row drovia-best-row${i === 0 ? ' is-best' : ''}" data-best-product="${esc(row.name)}"
          aria-label="${esc(row.name)} — ${t('نسبة التأكيد', 'Confirmation rate')} ${row.confirmationRate === null ? '—' : row.confirmationRate + '%'}، ${t('نسبة التوصيل', 'Delivery rate')} ${row.deliveryRate === null ? '—' : row.deliveryRate + '%'}، ${t('الكوست النهائي', 'Final cost')} ${row.finalCostUsd === null ? '—' : '$' + row.finalCostUsd.toFixed(2)}. ${t('فتح إحصائيات هذا المنتج', 'Open this product statistics')}"
          title="${t('فتح إحصائيات هذا المنتج', 'Open this product statistics')}">
          <span class="best-rank">${i + 1}</span>
          <span class="best-product-main">
            <span class="best-product-name">${esc(row.name)}${i === 0 ? ` <span class="best-flag">⭐ ${t('الأفضل', 'Best')}</span>` : ''}</span>
            ${bestRateBar(t('نسبة التأكيد', 'Confirmation rate'), row.confirmationRate, '#1E7A46')}
            ${bestRateBar(t('نسبة التوصيل', 'Delivery rate'), row.deliveryRate, '#1E7A46')}
            <span class="best-final-cost"><span>${t('الكوست النهائي', 'Final cost')}</span><b>${row.finalCostUsd === null ? '—' : '$' + row.finalCostUsd.toFixed(2)}</b></span>
          </span>
        </button>`).join('')}</div>`
      : `<div class="empty best-products-empty"><div class="big">📭</div><b>${t('لا منتجات واردة في الفترة المختارة', 'No incoming products in the selected period')}</b></div>`}
    </div>`;
  }
  const kpiDetails = {
    uploaded: { title: '🚚 الطلبات المرفوعة إلى شركة التوصيل', total: String(uploadedCount),
      rows: uploadedOrders.map((o) => orderRow(o, fmt(o.total || 0))),
      note: `الحساب: المؤكدة في الفترة (${uploadedCalc.confirmedCount}) − طلبيتا كرسي الصلاة المؤكدتان (${uploadedCalc.excludedPrayerChairCount}) = المرفوعة (${uploadedCount}). هذا حساب عرض فقط؛ لم تُحذف أي طلبية ولم تتغير الشحنات الفعلية عند الشركة (${cUploaded.length} شحنة منشأة في الفترة) وبقيت كما هي في التتبع والشحن.` },
    incoming: { title: '📥 الطلبات الواردة', total: String(st.total),
      rows: scoped.map((o) => orderRow(o, fmt(o.total || 0))),
      note: 'ما دخل المنصة من كل قنوات البيع المتاحة في الفترة المختارة.' },
    confirmed: { title: '✅ الطلبات المؤكدة', total: `${st.confirmed} (${st.rate}%)`,
      rows: confirmedOrders.map((o) => orderRow(o, fmt(o.total || 0))),
      note: 'التي تم تأكيدها ووُضعت حالتها مؤكدة في الفترة، وتشمل من رُفعت بعد تأكيدها. نسبة التأكيد = المؤكدة ÷ الواردة.' },
    delivered: { title: '📦 الطلبات المسلّمة', total: `${cDelivered.length} (${deliveryRate}%)`,
      rows: cDelivered.map((x) => shipRow(x, fmt(x.collected_amount ?? x.delivered_amount ?? 0))),
      note: confirmationView
        ? 'من بيانات شركة التوصيل بتاريخ التسليم في الفترة. نسبة التوصيل = المستلمة ÷ المرفوعة في الفترة.'
        : 'من بيانات شركة التوصيل بتاريخ التسليم في الفترة. نسبة التوصيل = المسلّمة ÷ المرفوعة في الفترة. القيمة هي المحصّل.' },
    inTransit: { title: '🚛 الطلبات قيد التوصيل الآن', total: String(cInTransitNow.length),
      periodText: 'الآن لحظيًا، لا حسب فلتر الفترة',
      rows: cInTransitNow.map((x) => shipRow(x, priceOrDash(x.price))),
      note: 'فقط الطلبات في طريقها إلى الزبون الآن أيًا كانت حالتها الوسيطة: في المستودع، خرجت للتوصيل، محاولة، بانتظار إعادة التوصيل… المرتجع لا يُحسب إطلاقًا ولا المسلّمة ولا المرفوضة. الحالة كما هي عند الشركة، والقيمة سعر الطلبية.' },
    due: { title: '🏦 المستحق لك', total: fmt(dueAfterPayout),
      totalLabel: withdrawnInPeriod && state.view !== 'product' ? 'المتبقي بعد السحب' : 'الإجمالي',
      // المرتجعات لا تظهر في هذا البوب أب أبدًا؛ تبقى داخلة في الحساب فقط.
      rows: cDelivered.map((x) => shipRow(x, fmt(effectiveDue(x)), true)),
      note: 'قيمة المسلّمة بعد حق الشركة والمرتجعات لكل شحنة. المستحق قبل السحب في الفترة: '
        + fmt(fromCompany) + '، سُحب منها (payout): ' + fmt(withdrawnInPeriod)
        + '، والمتبقي المستحق لك: ' + fmt(dueAfterPayout) + '.' },
    netCollected: { title: '💰 المبلغ المحصّل الصافي', total: fmt(netCollectedTotal),
      // المرتجعات لا تظهر في هذا البوب أب أبدًا؛ تبقى داخلة في الحساب فقط.
      rows: cDelivered.map((x) => shipRow(x, fmt(effectiveDue(x)), true)),
      note: 'صافي ما يصلك فعليًا في الفترة من أرقام API كما هي: مستحق المسلّمة '
        + fmt(deliveredNetDue) + ' (وهو أصلًا بعد اقتطاع حق خدمة التوصيل وحقوق التوصيل كلها، '
        + 'فلا تُخصم مرة ثانية) مع مستحق المرتجعات ' + fmt(returnedNetDue)
        + ' كما أرسلته الشركة، فيكون المبلغ المحصّل الصافي ' + fmt(netCollectedTotal)
        + ' قبل خصم سحبات payout؛ والمتبقي بعد السحب في خانة «🏦 المستحق لك».' },
    returned: { title: '↩️ الطلبات المرتجعة', showVariant: true,
      total: confirmationView ? String(cReturned.length) : `${cReturned.length} (تكلفتها ${fmt(returnsCost)})`,
      rows: cReturned.map((x) => shipRow(x, fmt(x.return_fees || 0))),
      extraHtml: (() => { const counts = new Map();
        cReturned.forEach((x) => { const n = String(x.company_notes || '').trim();
          if (n) counts.set(n, (counts.get(n) || 0) + 1); });
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
        return top.length ? `<div class="info-banner">📝 ${t('أسباب الرجوع كما كتبها رجل التوصيل', 'Return reasons as written by the courier')}: ${top.map(([n, c]) => `<b>${esc(n)}</b> (${c})`).join(' · ')}</div>`
          : `<div class="info-banner">📝 ${t('الشركة لم ترسل ملاحظة رجل توصيل لهذه المرتجعات بعد — تُطلب تفاصيل كل مرتجع عند كل جلب، وتظهر هنا فور وصولها.', 'The company has not sent courier notes for these returns yet — details are requested on every fetch and will appear here as soon as they arrive.')}</div>`; })(),
      note: confirmationView
        ? 'من بيانات شركة التوصيل بتاريخ الرجوع في الفترة، وتحت كل مرتجع ملاحظة رجل التوصيل كما كتبها إن وصلت.'
        : 'من بيانات شركة التوصيل بتاريخ الرجوع في الفترة. القيمة هي تكلفة الرجوع، وتحت كل مرتجع ملاحظة رجل التوصيل كما كتبها إن وصلت.' },
    profit: { title: '💎 الفايدة الصافية',
      total: profitKnown ? fmt(Math.round(profit)) : '—',
      // المرتجعات لا تظهر في هذا البوب أب أبدًا؛ تبقى داخلة في الحساب فقط.
      rows: cDelivered.map((x) => ({ ...shipRow(x, profitKnown
        ? fmt(Math.round(effectiveDue(x) - purchaseCostOf(x).cost)) : '—'),
        pieces: piecesOf(x) })),
      note: profitKnown
        ? `تفصيل المعادلة في فترة «${periodLabel}»: المبلغ المحصّل الصافي ${fmt(netCollectedTotal)}`
          + ` − (سعر شراء ${cDelivered.length} طلب مسلّم، ${deliveredPieces} قطعة = ${fmt(wholesaleCost)})`
          + ` − مصاريف (${cDelivered.length} طلب مسلّم × 15 = ${fmt(deliveredOrderExpenses)})`
          + ` − (المنفق كله $${profitAdSpend.toFixed(2)} × 11.5 = ${fmt(profitAdSpend * 11.5)})`
          + ` = الفايدة الصافية ${fmt(Math.round(profit))}.`
        : (!purchaseKnown
          ? `لا يمكن حساب الفايدة: ينقص سعر شراء ${missingPurchaseText} في قسم المنتجات، فتظهر «—» ولا تُحسب القطع الناقصة بصفر.`
          : (!companyDueKnown
            ? `لا يمكن حساب الفايدة: ينقص مستحق شركة التوصيل customerDue في ${missingCompanyDue.length} شحنة مسلّمة/مرتجعة، فتظهر «—» ولا يُعامل الناقص صفرًا.`
            : (metaFetched && (state.metaErrors || []).length
              ? 'لا يمكن حساب الفايدة: سحب إنفاق Ads Manager لهذه الفترة غير مكتمل بسبب خطأ حساب إعلاني، فتظهر «—» ولا تُضخّم بإنفاق ناقص.'
              : 'لا يمكن حساب الفايدة حاليًا لعدم توفر إنفاق إعلانات مسحوب لهذه الفترة، فتظهر «—» ولا يُخترع رقم.'))) },
  };
  if (adminDash) {
    // إجمالي البوب أب البسيط مجموع القيم لا عدد الصفوف (العدد في الشريط العلوي)
    const simple = (title, rows, note = '') => ({ title,
      total: fmt(rows.reduce((a, r) => a + (Number(r.valueNum) || 0), 0)), rows, note, adminSimple: true });
    const withValue = (row, valueNum) => ({ ...row, valueNum: Number(valueNum) || 0 });
    kpiDetails.uploaded = simple(t('🚚 الطلبات المرفوعة', '🚚 Uploaded orders'),
      adminUploaded.map((x) => withValue(shipRow(x, fmt(x.price ?? x.total_amount ?? 0)), x.price ?? x.total_amount ?? 0)),
      t('الشحنات التي رُفعت بالفعل إلى شركة التوصيل في الفترة المحددة.', 'Shipments actually uploaded to the delivery company in the selected period.'));
    kpiDetails.incoming = simple(t('📥 الطلبات الواردة', '📥 Incoming orders'),
      adminIncoming.map((o) => withValue(orderRow(o, fmt(o.total || 0)), o.total || 0)),
      t('الطلبات المستلمة من غوغل شيت/الاستيراد الخارجي في الفترة المحددة.', 'Orders received from Google Sheet/external import in the selected period.'));
    kpiDetails.confirmed = simple(t('✅ الطلبات المؤكدة', '✅ Confirmed orders'),
      adminConfirmed.map((o) => withValue(orderRow(o, fmt(o.total || 0)), o.total || 0)),
      t('الطلبات المؤكدة من الطلبات الواردة في الفترة المحددة.', 'Confirmed orders among incoming orders in the selected period.'));
    kpiDetails.delivered = simple(t('📦 الطلبات المسلمة', '📦 Delivered orders'),
      cDelivered.map((x) => withValue(shipRow(x, fmt(x.collected_amount ?? x.delivered_amount ?? 0)), x.collected_amount ?? x.delivered_amount ?? 0)),
      t('الطلبات المسلمة في الفترة المحددة، والقيمة هي المحصّل.', 'Orders delivered in the selected period; value is the collected amount.'));
    kpiDetails.inTransit = simple(t('🚛 الطلبات قيد التوصيل', '🚛 Orders in transit'),
      adminInTransit.map((x) => withValue(shipRow(x, fmt(x.price ?? x.total_amount ?? 0)), x.price ?? x.total_amount ?? 0)),
      t('كل الطلبات في طريقها نحو الزبون مهما كانت حالتها، والمرتجعات غير محسوبة.', 'Every order on its way to the customer, whatever its status; returns are not counted.'));
    kpiDetails.due = { ...kpiDetails.due, title: t('🏦 المبلغ المستحق', '🏦 Amount due'),
      rows: cDelivered.map((x) => shipRow(x, fmt(effectiveDue(x)), true, adminEn)),
      totalLabel: withdrawnInPeriod ? t('المتبقي بعد السحب', 'Remaining after withdrawal') : t('الإجمالي', 'Total'),
      note: t(kpiDetails.due.note,
        `Delivered value after the company share and returns, per shipment. Due before withdrawal in this period: ${fmt(fromCompany)}, withdrawn (payout): ${fmt(withdrawnInPeriod)}, remaining due: ${fmt(dueAfterPayout)}.`) };
    kpiDetails.returned = { ...kpiDetails.returned, title: t('↩️ الطلبات المرتجعة', '↩️ Returned orders'),
      rows: adminEn ? kpiDetails.returned.rows.map((r) => ({ ...r,
        variant: String(r.variant || '').replaceAll('اللون غير معروف', 'colour unknown')
          .replaceAll('غير معروف', 'Unknown').replaceAll('في الشيت', 'in sheet')
          .replaceAll('مقاس', 'Size').replaceAll('المعرف', 'SKU') })) : kpiDetails.returned.rows,
      total: `${cReturned.length} (${t('تكلفتها', 'cost')} ${fmt(returnsCost)})`,
      note: t('المرتجعة في الفترة المحددة، والقيمة هي تكلفة الرجوع، وتحت كل مرتجع ملاحظة رجل التوصيل كما كتبها إن وصلت.',
        'Returned in the selected period. Value is the return cost; the courier note appears under each return when it arrives.') };
    kpiDetails.profit = { ...kpiDetails.profit, title: t('💎 الفايدة الصافية', '💎 Net profit'),
      note: t(kpiDetails.profit.note, profitKnown
        ? `Period “${periodLabel}”: net collected ${fmt(netCollectedTotal)} − purchase cost of ${cDelivered.length} delivered orders (${deliveredPieces} pieces = ${fmt(wholesaleCost)}) − expenses (${cDelivered.length} × 15 = ${fmt(deliveredOrderExpenses)}) − ad spend ($${profitAdSpend.toFixed(2)} × 11.5 = ${fmt(profitAdSpend * 11.5)}) = net profit ${fmt(Math.round(profit))}.`
        : 'Net profit cannot be calculated yet for this period, so “—” is shown instead of an invented figure.') };
  }
  const openKpiDetails = (key) => {
    // خانات عامل التأكيد فقط: مرفوعة، واردة، مؤكدة، مستلمة، قيد التوصيل، مرتجعة
    if (confirmationView && !['uploaded', 'incoming', 'confirmed', 'delivered', 'inTransit', 'returned'].includes(key)) return;
    const d = kpiDetails[key];
    if (!d) return;
    openModal(`<h2>${esc(d.title)}</h2>
      <div class="info-banner">${d.periodText ? esc(adminDash ? t('الآن لحظيًا، لا حسب فلتر الفترة', 'Right now, not by the period filter') : d.periodText) : `${t('الفترة', 'Period')}: <b>${esc(periodLabel)}</b>`}${state.view === 'product' && state.product ? ` · ${t('المنتج', 'Product')}: <b>${esc(state.product)}</b>` : ''} · ${esc(d.totalLabel || t('الإجمالي', 'Total'))}: <b>${esc(d.total)}</b> · ${t('الطلبيات', 'Orders')}: <b>${d.rows.length}</b></div>
      ${d.extraHtml || ''}
      ${d.rows.length && d.adminSimple ? `<div class="table-scroll kpi-detail-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table class="kpi-detail-table drovia-simple-table">
        <thead><tr><th scope="col">${t('الرقم في قاعدة البيانات', 'Database number')}</th><th scope="col">${t('رقم التتبع', 'Tracking number')}</th><th scope="col">${t('اسم الزبون', 'Customer')}</th><th scope="col">${t('اسم المنتج', 'Product')}</th><th scope="col">${t('المنطقة / المنطقة الفرعية', 'Region / Sub-region')}</th><th scope="col">${t('القيمة', 'Value')}</th></tr></thead>
        <tbody>${d.rows.map((r) => `<tr><td><b>${esc(r.dbNum || r.num)}</b></td><td><b>${trackingCopyHtml(r.tracking || '—')}</b></td><td>${esc(r.customer)}</td><td>${esc(r.product)}</td><td class="muted">${esc([...new Set(String(r.zone || '').split(' / ').filter(Boolean))].join(' / ') || '—')}</td><td><b>${esc(r.value)}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="5">${t('الإجمالي', 'Total')}</td><td>${esc(d.total)}</td></tr></tfoot>
      </table></div>`
      : d.rows.length ? `<div class="table-scroll kpi-detail-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table class="kpi-detail-table">
        <thead><tr><th scope="col">${t('الرقم', 'Number')}</th><th scope="col">${t('الزبون', 'Customer')}</th><th scope="col">${t('المنتج', 'Product')}</th>${d.showVariant ? `<th scope="col">${t('اسم المتغير', 'Variant')}</th>` : ''}<th scope="col">${t('المنطقة', 'Region')}</th><th scope="col">${t('الحالة', 'Status')}</th>${confirmationView ? '' : `<th scope="col">${t('القيمة', 'Value')}</th>`}</tr></thead>
        <tbody>${d.rows.map((r) => `<tr><td><b>${r.tracking && r.tracking !== '—' ? trackingCopyHtml(r.tracking, '', esc(r.num)) : esc(r.num)}</b></td><td>${esc(r.customer)}</td>
          <td>${esc(r.product)}</td>${d.showVariant ? `<td>${esc(r.variant || '—')}</td>` : ''}<td class="muted">${esc(r.zone)}</td><td>${esc(r.status)}${r.note ? `<div class="cell-sub">📝 ${esc(r.note)}</div>` : ''}${r.attempts != null ? `<div class="cell-sub">${t('المحاولات', 'Attempts')}: ${esc(r.attempts)}</div>` : ''}</td>
          ${confirmationView ? '' : `<td><b>${esc(r.value)}</b>${r.pieces != null ? `<div class="cell-sub">${t('القطع', 'Pieces')}: ${esc(r.pieces)}</div>` : ''}${r.deductions ? `<div class="cell-sub">🧾 ${esc(r.deductions)}</div>` : ''}</td>`}</tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="${(d.showVariant ? 6 : 5) - (confirmationView ? 1 : 0)}">${esc(d.totalLabel || t('الإجمالي', 'Total'))}</td><td>${esc(d.total)}</td></tr></tfoot>
      </table></div>` : `<div class="empty"><div class="big">📭</div><b>${d.periodText ? t('لا طلبيات قيد التوصيل الآن', 'No orders in transit right now') : t('لا طلبيات داخل هذه الخانة في الفترة المختارة', 'No orders in this card for the selected period')}</b></div>`}
      ${d.note ? `<p class="muted kpi-detail-note">${esc(d.note)}</p>` : ''}
      <div class="modal-foot"><button type="button" class="btn primary" id="kpi-detail-close">${t('إغلاق', 'Close')}</button></div>`, 'kpi-detail-modal');
    $('#kpi-detail-close').addEventListener('click', closeModal);
    if (adminDash) enhanceAdminModal(d.title.replace(/^\S+\s/, ''));
  };
  const statusStrip = Object.entries(stripByStatus).filter(([k]) => k !== 'مرفوعة لشركة التوصيل').sort((a, b) => b[1] - a[1]).map(([s2, n]) =>
    `<button type="button" class="status-pill ${state.filters.status && state.filters.status !== s2 ? 'dim' : ''}"
      style="background:${adminDash ? statusColorAdmin(s2) : statusColor(s2)}" data-status="${esc(s2)}" aria-pressed="${state.filters.status === s2}">${esc(s2 === 'مؤكدة' ? 'مؤكدة بانتظار الرفع' : s2)}<span class="n">${n}</span></button>`).join('');
  // خانة نسبة التأكيد: الطلبات المؤكدة وكوست التأكيد فقط، بلا باقي
  // الحالات. كوست التأكيد = الإنفاق الكلي في الفترة ÷ الطلبات المؤكدة
  // (في صفحة منتج: إنفاق ذلك المنتج ÷ مؤكدته). إن لم يُسحب الإنفاق
  // كاملًا أو لا مؤكدة فـ«—» ولا يُخترع رقم، وعامل التأكيد محجوب
  // عن المال فلا يرى الكوست.
  const confirmationCostDenominator = adminDash ? adminConfirmed.length : st.confirmed;
  const confirmationCostUsd = !confirmationView && confirmationCostDenominator && profitAdSpendKnown
    ? profitAdSpend / confirmationCostDenominator : null;

  const confirmationKpis = `
      ${kpi('🚚', 'rgba(124,58,237,.14)', uploadedCount, 'الطلبات المرفوعة إلى شركة التوصيل', '', 'uploaded')}
      ${kpi('📥', 'rgba(14,165,233,.12)', st.total, 'الطلبات الواردة', '', 'incoming')}
      ${kpi('✅', 'rgba(101,184,0,.14)', st.confirmed, `الطلبات المؤكدة (${st.rate}%)`, '<div class="kpi-sub">تشمل المرفوعة لشركة التوصيل</div>', 'confirmed')}
      ${kpi('📦', 'rgba(22,163,74,.12)', cDelivered.length, `الطلبات المستلمة (${deliveryRate}%)`, '', 'delivered')}
      ${kpi('🚛', 'rgba(124,58,237,.14)', cInTransitNow.length, 'الطلبات قيد التوصيل الآن', '', 'inTransit')}
      ${kpi('↩️', adminDash ? 'rgba(201,42,42,.10)' : 'rgba(245,158,11,.14)', cReturned.length, 'الطلبات المرتجعة', '', 'returned')}`;
  const adminPeriodBar = adminDash ? `<div class="card period-card drovia-period-card">
      <div class="drovia-period-row">
        <div class="drovia-period-title"><b>${t('الفترة', 'Period')}</b><span class="chip">${esc(periodLabel)}</span></div>
        <div class="pill-strip period-strip" id="period-bar" role="group" aria-label="${t('فلتر الفترة', 'Period filter')}">
          ${PERIODS.map(([v]) => `<button type="button" class="status-pill period-pill ${state.period === v ? 'active' : 'dim'}" data-period="${v}" aria-pressed="${state.period === v}">${t((PERIODS.find(([x]) => x === v) || [])[1], ({ today: 'Today', yesterday: 'Yesterday', '3d': 'Last 3 days', week: 'Last week', month: 'Last month', all: 'All time' })[v])}</button>`).join('')}
        </div>
        <div class="drovia-custom-range${state.period === 'custom' ? ' active' : ''}" role="group" aria-label="${t('اختيار تاريخ البداية والنهاية', 'Choose start and end dates')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/></svg>
          <label class="sr-only" for="admin-custom-from">${t('تاريخ البداية', 'Start date')}</label>
          <input type="date" id="admin-custom-from" name="admin-custom-from" autocomplete="off" value="${esc(state.adminCustomDraftFrom || state.adminCustomFrom)}" max="${localDateStr()}" aria-label="${t('تاريخ البداية', 'Start date')}">
          <span class="drovia-date-sep" aria-hidden="true">←</span>
          <label class="sr-only" for="admin-custom-to">${t('تاريخ النهاية', 'End date')}</label>
          <input type="date" id="admin-custom-to" name="admin-custom-to" autocomplete="off" value="${esc(state.adminCustomDraftTo || state.adminCustomTo)}" max="${localDateStr()}" aria-label="${t('تاريخ النهاية', 'End date')}">
          <button type="button" class="drovia-date-apply" id="admin-custom-apply" ${(state.adminCustomDraftFrom || state.adminCustomFrom) ? '' : 'disabled'} title="${t('تطبيق التاريخ', 'Apply dates')}" aria-label="${t('تطبيق التاريخ', 'Apply dates')}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><span>${t('تطبيق', 'Apply')}</span>
          </button>
        </div>
      </div>
    </div>` : '';
  const adminMetaSpendKnown = metaFetched && !(state.metaErrors || []).length;
  const adminCards = adminDash ? `
      ${kpi('🚚', 'rgba(16,36,62,.08)', adminUploadedCount, t('الطلبات المرفوعة', 'Uploaded orders'), '', 'uploaded', '', t('اضغط لعرض الطلبيات', 'Tap to view orders'), adminUploadedCount)}
      ${kpi('📥', 'rgba(16,36,62,.06)', adminIncoming.length, t('الطلبات الواردة', 'Incoming orders'), '', 'incoming', '', t('اضغط لعرض الطلبيات', 'Tap to view orders'), adminIncoming.length)}
      ${kpi('✅', 'rgba(30,122,70,.10)', adminConfirmed.length, t('الطلبات المؤكدة', 'Confirmed orders'), '', 'confirmed', '', t('اضغط لعرض الطلبيات', 'Tap to view orders'), adminConfirmed.length)}
      ${kpi('📦', 'rgba(30,122,70,.10)', cDelivered.length, t('الطلبات المسلمة', 'Delivered orders'), '', 'delivered', '', t('اضغط لعرض الطلبيات', 'Tap to view orders'), cDelivered.length)}
      ${kpi('🚛', 'rgba(217,119,6,.14)', adminInTransit.length, t('الطلبات قيد التوصيل', 'Orders in transit'), '', 'inTransit', '', t('اضغط لفتح الطلبات والتتبع', 'Open orders and tracking'), adminInTransit.length)}
      ${kpi('🏦', 'rgba(16,36,62,.08)', fmt(dueAfterPayout), t('المبلغ المستحق', 'Amount due'),
        withdrawnInPeriod ? `<div class="kpi-sub">${t('قبل السحب', 'Before withdrawal')} ${fmt(fromCompany)} · ${t('سُحب', 'Withdrawn')} ${fmt(withdrawnInPeriod)}</div>` : '', 'due', '', t('اضغط لعرض الطلبيات', 'Tap to view orders'), fmt(dueAfterPayout))}
      ${kpi('↩️', 'rgba(201,42,42,.10)', cReturned.length, t('الطلبات المرتجعة', 'Returned orders'), '', 'returned', '', t('اضغط لعرض الطلبيات', 'Tap to view orders'), cReturned.length)}
      ${kpi('📣', 'rgba(194,65,12,.10)', adminMetaSpendKnown && (adminHome || spendMap.size) ? '$' + (adminHome ? grossAdSpend : adSpend).toFixed(2) : '—', t('إنفاق إعلانات ميتا', 'Meta ad spend'),
        adminMetaSpendKnown && (adminHome || spendMap.size) ? '' : (adminMetaSpendKnown && adminProduct ? `<div class="kpi-sub">لا إنفاق منسوب لحملات هذا المنتج بعد</div>` : `<div class="kpi-sub">${state.settings.metaConfigured
          ? (metaFetched ? t('سحب الإنفاق غير مكتمل', 'Spend fetch incomplete') : t('جارٍ تحديث الإنفاق…', 'Updating spend…'))
          : t('ميتا غير مربوط بعد', 'Meta not connected yet')}</div>`), '', 'kpi-meta-spend')}` : '';
  const adminFooter = adminDash ? `<footer class="drovia-footer">
      <div class="drovia-tutorials">
        <span class="drovia-tutorials-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="m10.5 9.5 5 2.5-5 2.5Z"/></svg></span>
        <span class="drovia-tutorials-text"><b>${t('فيديوهات تعليمية', 'Video tutorials')}</b>
        <small>${t('دروس قصيرة لإدارة مشاريع التجارة الإلكترونية، من استيراد الطلبات وتأكيدها إلى تنظيم عمليات التوصيل ومتابعة الحالات والمدفوعات وتحليل الأداء.', 'Short lessons for managing e-commerce projects, from importing and confirming orders to organizing delivery operations, tracking statuses and payments, and analyzing performance.')}</small></span>
        <button type="button" class="drovia-tutorials-btn" data-admin-panel="youtube" disabled aria-disabled="true" style="opacity:.55;cursor:not-allowed" title="${t('لم يُضف رابط يوتيوب الرسمي بعد', 'No official YouTube link has been added yet')}">${t('الدروس غير متاحة بعد', 'Tutorials not available yet')}</button>
      </div>
      <div class="drovia-footer-brand">${dorviloLogo('dorvilo-logo-footer')}</div>
      <div class="drovia-footer-bottom">
        <span dir="ltr" translate="no">MILOUD 26 44</span>
        <span dir="ltr" translate="no">© 2022 - 2026</span>
        <span dir="ltr">AÏN DEFLA — KHEMIS MILIANA · COMMERCIAL : +213 770 31 26 56</span>
      </div>
    </footer>` : '';
  // تحديث صامت/تبديل لغة أو وضع لا يسرق تركيز لوحة المفاتيح من المدير:
  // يُحفظ موضع العنصر داخل الاستقبال ويُعاد بعد إعادة الرسم.
  const adminFocusKey = (() => {
    if (!adminDash) return '';
    const el = document.activeElement;
    if (!el || !$('#content').contains(el)) return '';
    if (el.id) return `#${el.id}`;
    const attr = ['data-kpi', 'data-admin-lang', 'data-admin-panel', 'data-period', 'data-best-product']
      .find((a) => el.hasAttribute(a));
    if (!attr) return '';
    const all = [...document.querySelectorAll(`[${attr}="${CSS.escape(el.getAttribute(attr))}"]`)];
    return `[${attr}="${CSS.escape(el.getAttribute(attr))}"]@${all.indexOf(el)}`;
  })();
  $('#content').innerHTML = `${adminDash ? `<div class="drovia-home${adminProduct ? ' drovia-product' : ''}" dir="${adminEn ? 'ltr' : 'rtl'}" lang="${adminEn ? 'en' : 'ar'}">` : ''}
    ${adminDash ? adminPeriodBar : periodBar(state.period, 'period-bar')}
    ${confirmationView ? '' : payoutBanner}
    <div class="dashboard-top${confirmationView || adminProduct ? ' confirmation-top' : ''}">
    <div class="kpi-panel">
    <div class="grid kpi kpi-half kpi-masonry">
      ${adminDash ? adminCards : confirmationView ? confirmationKpis : `
      ${kpi('🚚', 'rgba(124,58,237,.14)', uploadedCount, 'الطلبات المرفوعة إلى شركة التوصيل', '', 'uploaded')}
      ${kpi('📥', 'rgba(14,165,233,.12)', st.total, 'الطلبات الواردة', '', 'incoming')}
      ${kpi('✅', 'rgba(101,184,0,.14)', st.confirmed, `الطلبات المؤكدة (${st.rate}%)`, '<div class="kpi-sub">تشمل المرفوعة لشركة التوصيل</div>', 'confirmed')}
      ${kpi('📦', 'rgba(22,163,74,.12)', cDelivered.length, `الطلبات المسلّمة (${deliveryRate}%)`, '', 'delivered')}
      ${kpi('🚛', 'rgba(124,58,237,.14)', cInTransitNow.length, 'الطلبات قيد التوصيل الآن', '', 'inTransit')}
      ${kpi('🏦', 'rgba(15,118,110,.12)', fmt(dueAfterPayout), 'قيمة المسلّمة بعد حق الشركة والمرتجعات (المستحق لك)',
        withdrawnInPeriod && state.view !== 'product' ? `<div class="kpi-sub">قبل السحب ${fmt(fromCompany)} · سُحب ${fmt(withdrawnInPeriod)}</div>` : '', 'due')}
      ${kpi('💰', 'rgba(22,163,74,.14)', fmt(netCollectedTotal), 'المبلغ المحصّل الصافي',
        `<div class="kpi-sub">بعد المرتجعات وحقوق التوصيل كلها</div>`, 'netCollected')}
      ${kpi('↩️', 'rgba(245,158,11,.14)', cReturned.length, `الطلبات المرتجعة (تكلفتها ${fmt(returnsCost)})`, '', 'returned')}
      ${kpi('📣', 'rgba(24,119,242,.12)', adSpendKnown ? '$' + adSpend.toFixed(2) : '—', 'إنفاق إعلانات ميتا')}`}
    </div>
    ${confirmationView ? '' : `<div class="kpi-cost-row">
      ${kpi('📣', adminDash ? 'rgba(194,65,12,.10)' : 'rgba(41,98,255,.16)', adCostUsd !== null ? '$' + adCostUsd.toFixed(2) : '—', adminDash ? t('كوست الإعلان', 'Ad cost') : 'كوست الإعلان', '', '', 'kpi-cost-card kpi-ad-cost')}
      ${kpi('🎯', adminDash ? 'rgba(194,65,12,.10)' : 'rgba(255,23,68,.14)', finalCostUsd !== null ? '$' + finalCostUsd.toFixed(2) : '—', adminDash ? t('الكوست النهائي', 'Final cost') : 'الكوست النهائي بعد التسليم', '', '', 'kpi-cost-card kpi-final-cost')}
    </div>
    ${kpi('💎', 'rgba(0,200,83,.18)', profitKnown ? fmt(Math.round(profit)) : '—', adminDash ? t('الفايدة الصافية', 'Net profit') : 'الفايدة الصافية',
      profitKnown ? (adminDash ? '' : `<div class="kpi-sub">سعر شراء ${cDelivered.length} طلب مسلّم، ${deliveredPieces} قطعة: ${fmt(wholesaleCost)}</div>`)
        : (!purchaseKnown ? `<div class="kpi-sub">${t('ينقص سعر شراء', 'Missing purchase price')}: ${esc(missingPurchaseText)}</div>`
        : (!companyDueKnown ? `<div class="kpi-sub">${t(`ينقص مستحق الشركة في ${missingCompanyDue.length} شحنة`, `Missing company due on ${missingCompanyDue.length} shipments`)}</div>`
          : (metaFetched && (state.metaErrors || []).length
            ? `<div class="kpi-sub">${t('إنفاق Ads Manager غير مكتمل', 'Ads Manager spend incomplete')}</div>` : ''))), 'profit', 'kpi-wide kpi-profit',
      adminDash ? t('اضغط لعرض الطلبيات', 'Tap to view orders') : '', adminDash ? (profitKnown ? fmt(Math.round(profit)) : '—') : '')}`}
    </div>
    ${confirmationView || adminProduct ? '' : bestProductsPanel}
    </div>
    ${adminHome || productView ? ''
    : `<div class="card" style="margin-bottom:16px"><h3>حالات ما قبل الشحن — كل الوقت، بلا المرفوعة والمخفية — انقر للفلترة</h3>
      <div class="pill-strip">${statusStrip || '<span class="muted">لا بيانات</span>'}</div></div>`}
    <div class="grid two">
      <div class="card"><h3>${adminDash ? t('نسبة التأكيد', 'Confirmation rate') : 'نسبة التأكيد'}</h3><div class="donut-wrap">${adminDash ? donut(adminConfirmationRate, '#1E7A46', 'var(--dorvilo-border)', t('نسبة التأكيد', 'Confirmation rate')) : donut(st.rate, '#16A34A', '#F43F5E', 'نسبة التأكيد')}
        <div class="legend">
          <div><span class="dot" style="background:${adminDash ? '#1E7A46' : '#00C853'}"></span>${adminDash ? t('الطلبات المؤكدة', 'Confirmed orders') : 'الطلبات المؤكدة'} <b>${adminDash ? adminConfirmed.length : st.confirmed}</b></div>
          ${confirmationView ? '' : `<div><span class="dot" style="background:${adminDash ? '#94A3B8' : '#2962FF'}"></span>${adminDash ? t('كوست التأكيد', 'Confirmation cost') : 'كوست التأكيد'} <b>${confirmationCostUsd !== null ? '$' + confirmationCostUsd.toFixed(2) : '—'}</b></div>
          ${adminDash ? '' : `<div class="muted">كوست التأكيد = الإنفاق الكلي في الفترة ÷ الطلبات المؤكدة (${st.confirmed})</div>`}`}
        </div></div></div>
      <div class="card"><h3>${adminDash ? t('نسبة التوصيل', 'Delivery rate') : 'نسبة التوصيل — من بيانات شركة التوصيل'}</h3><div class="donut-wrap">${adminDash ? donut(adminDeliveryRate, '#1E7A46', 'var(--dorvilo-border)', t('نسبة التوصيل', 'Delivery rate')) : donut(deliveryRate, '#7C3AED', '#F43F5E', 'نسبة التوصيل')}
        <div class="legend">
          <div><span class="dot" style="background:${adminDash ? '#1E7A46' : '#00C853'}"></span>${adminDash ? t('الطلبات المسلمة', 'Delivered orders') : 'الطلبات المسلّمة'} <b>${cDelivered.length}</b></div>
          ${confirmationView ? '' : `<div><span class="dot" style="background:${adminDash ? '#94A3B8' : '#FF1744'}"></span>${adminDash ? t('الكوست النهائي', 'Final cost') : 'الكوست النهائي'} <b>${finalCostUsd !== null ? '$' + finalCostUsd.toFixed(2) : '—'}</b></div>
          ${adminDash ? '' : `<div class="muted">الكوست النهائي = الإنفاق الكلي في الفترة ÷ الطلبات المسلّمة (${cDelivered.length})</div>`}`}
        </div></div></div>
    </div>
    ${adminHome ? adminFooter + '</div>' : productView ? productWork.html + (adminDash ? adminFooter + '</div>' : '') : ordersTable(orders, fst, adminEn)}`;

  bindMetaSyncBtns();
  if (!confirmationView && state.settings.metaConfigured && state.metaPeriod !== metaPeriodKey() && !state.metaLoading) {
    void syncMetaSpend({ silent: true, background: true });
  }
  $('#payout-banner')?.addEventListener('click', () => openPayoutDetails(todayPayouts.map((x) => x.id)));
  document.querySelectorAll('[data-kpi]').forEach((el) => {
    const open = () => {
      if (adminDash && el.dataset.kpi === 'inTransit') { navigate('shipments'); return; }
      openKpiDetails(el.dataset.kpi);
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });
  document.querySelectorAll('#period-bar [data-period]').forEach((el) => el.addEventListener('click', () => {
    if (el.dataset.period === 'custom') {
      const from = $('#admin-custom-from')?.value || state.adminCustomFrom;
      const to = $('#admin-custom-to')?.value || localDateStr();
      if (!from || !validAdminDate(from) || !validAdminDate(to) || from > to || to > localDateStr()) {
        toast(t('اختر تاريخ بداية صحيحًا', 'Choose a valid start date'), true, 'warn');
        ($('#admin-custom-from') || el).focus({ preventScroll: true });
        return;
      }
      state.adminCustomFrom = from; state.adminCustomTo = to;
      state.adminCustomDraftFrom = from; state.adminCustomDraftTo = to;
      localStorage.setItem(`adminCustomFrom:${state.user.id}`, from);
      localStorage.setItem(`adminCustomTo:${state.user.id}`, to);
    }
    state.period = el.dataset.period; localStorage.setItem(`period:${state.user.id}`, state.period); render();
  }));
  if (adminDash) {
    // مسودة التاريخ تبقى كما كتبها المدير عند أي تحديث صامت، ولا تُطبق
    // على الحسابات إلا بزر «تطبيق» وحده.
    const syncDateApply = () => {
      const apply = $('#admin-custom-apply');
      if (apply) apply.disabled = !($('#admin-custom-from')?.value || '');
    };
    $('#admin-custom-from')?.addEventListener('input', (e) => { state.adminCustomDraftFrom = e.target.value; syncDateApply(); });
    $('#admin-custom-from')?.addEventListener('change', (e) => { state.adminCustomDraftFrom = e.target.value; syncDateApply(); });
    $('#admin-custom-to')?.addEventListener('input', (e) => { state.adminCustomDraftTo = e.target.value; });
    syncDateApply();
    $('#admin-custom-apply')?.addEventListener('click', () => {
      const from = $('#admin-custom-from')?.value || '';
      // نهاية فارغة تُعتبر اليوم افتراضيًا عند التطبيق.
      const to = $('#admin-custom-to')?.value || localDateStr();
      if (!from || !validAdminDate(from) || !validAdminDate(to) || from > to || to > localDateStr()) {
        toast(t('اختر تاريخ بداية صحيحًا', 'Choose a valid start date'), true, 'warn');
        (!from || from > to ? $('#admin-custom-from') : $('#admin-custom-to'))?.focus({ preventScroll: true });
        return;
      }
      state.adminCustomFrom = from; state.adminCustomTo = to;
      state.adminCustomDraftFrom = from; state.adminCustomDraftTo = to; state.period = 'custom';
      localStorage.setItem(`adminCustomFrom:${state.user.id}`, from);
      localStorage.setItem(`adminCustomTo:${state.user.id}`, to);
      localStorage.setItem(`period:${state.user.id}`, 'custom');
      render();
    });
    document.querySelectorAll('[data-best-product]').forEach((el) => el.addEventListener('click', () => {
      navigate('product', el.dataset.bestProduct);
    }));
    // أزرار لوحات الشريط/الفوتر تعمل بتفويض النقر العام في
    // renderTopbar، فلا ربط مكرر هنا يفتح اللوحة مرتين.
  }
  document.querySelectorAll('.status-pill[data-status]').forEach((el) => el.addEventListener('click', () => {
    state.selected = new Set();
    state.filters.status = state.filters.status === el.dataset.status ? '' : el.dataset.status;
    render();
  }));
  layoutKpiMasonry();
  if (adminDash && adminFocusKey && document.activeElement === document.body) {
    const at = adminFocusKey.lastIndexOf('@');
    const selector = at > 0 ? adminFocusKey.slice(0, at) : adminFocusKey;
    const index = at > 0 ? adminFocusKey.slice(at + 1) : undefined;
    const target = index === undefined
      ? document.querySelector(selector)
      : document.querySelectorAll(selector)[Number(index) || 0];
    target?.focus({ preventScroll: true });
  }
  if (productView) bindWorkOrders(state.product, adminEn);
  else if (!adminHome) bindTable(orders); // جدول الطلبات محذوف من استقبال المدير فقط، ووظيفته باقية لباقي الصفحات
}
// خانات KPI متراصة بأسلوب masonry: كل خانة على قدر محتواها، والتالية
// تلتصق تحتها في عمودها دون فراغ أبيض بجانب الخانة الطويلة. التوزيع
// بالتناوب على الأعمدة فيبقى الترتيب كما هو (الأولى في الصف الأول)،
// وعمودان على الجوال بدل ثلاثة.
function layoutKpiMasonry() {
  // صفحة استقبال المدير شبكة CSS بترتيب DOM نفسه، فلا يتبدل ترتيب
  // البطاقات بصريًا ولا ترتيب التنقل بلوحة المفاتيح؛ غيره masonry كما كان.
  if (document.querySelector('.drovia-home')) return;
  const box = document.querySelector('.dashboard-top .kpi-masonry');
  if (!box) return;
  const cards = [...box.querySelectorAll('.kpi-card')];
  if (!cards.length) return;
  cards.forEach((card, i) => { if (card.dataset.kpiOrder === undefined) card.dataset.kpiOrder = i; });
  cards.sort((a, b) => Number(a.dataset.kpiOrder) - Number(b.dataset.kpiOrder));
  const drovia = document.querySelector('.drovia-home');
  const cols = window.innerWidth <= 820 ? (drovia ? 1 : 2)
    : drovia ? (box.clientWidth >= 600 ? 3 : 2) : 3;
  if (Number(box.dataset.cols) === cols && box.querySelector('.kpi-masonry-col')) return;
  box.dataset.cols = cols;
  const colEls = Array.from({ length: cols }, () => {
    const col = document.createElement('div');
    col.className = 'kpi-masonry-col';
    return col;
  });
  cards.forEach((card, i) => colEls[i % cols].appendChild(card));
  box.replaceChildren(...colEls);
}
let kpiMasonryResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(kpiMasonryResizeTimer);
  kpiMasonryResizeTimer = setTimeout(layoutKpiMasonry, 120);
});
function kpi(icon, bg, num, label, extra = '', key = '', className = '', hint = '', ariaValue = '') {
  const clickable = key
    ? ` data-kpi="${esc(key)}" role="button" tabindex="0" title="${esc(hint || 'اضغط لعرض الطلبيات')}" aria-label="${esc(label)}${ariaValue !== '' ? ': ' + esc(ariaValue) : ''} — ${esc(hint || 'اضغط لعرض الطلبيات')}"` : '';
  return `<div class="card kpi-card${key ? ' kpi-clickable' : ''}${className ? ' ' + className : ''}"${clickable}><div class="kpi-chip" style="background:${bg}" aria-hidden="true">${icon}</div>
    <div><div class="kpi-num">${num}</div><div class="kpi-label">${label}</div>${extra}${key ? `<div class="kpi-hint">${esc(hint || 'اضغط لعرض الطلبيات')}</div>` : ''}</div></div>`;
}

// حذف افتراضي فردي: يختفي من الجدول فقط، بلا حذف من القاعدة وبلا تغيير حالة
const hideBtn = (o, en = false) => canConfirm()
  ? `<button type="button" class="icon-btn hide-btn" data-id="${o.id}" data-hidden="${o.hidden_from_table ? 1 : 0}" title="${o.hidden_from_table ? (en ? 'Show in table' : 'إظهار في الجدول') : (en ? 'Hide from table only (not deleted)' : 'حذف افتراضي من الجدول فقط (دون حذف فعلي)')}" aria-label="${o.hidden_from_table ? (en ? 'Show order in table' : 'إظهار الطلبية في الجدول') : (en ? 'Hide order from table only (not deleted)' : 'حذف افتراضي للطلبية من الجدول فقط (دون حذف فعلي)')}"><span aria-hidden="true">${o.hidden_from_table ? '👁' : '🙈'}</span></button>` : '';

// ---------- تاب الطلبيات: طابور عمل عمال التأكيد ----------

// ---------- CRM: زبائن، مهام، تدقيق، أداء فريق ----------
const crmLoading = (label, marker = '') => {
  // تحديث نفس الصفحة: تبقى المعلومات الحالية ظاهرة حتى تصل الجديدة،
  // فلا وميض تحميل ولا قفزة تمرير
  if (marker && document.querySelector(marker)) return;
  $('#content').innerHTML = `<div class="card dorvilo-page"><p class="muted">جارٍ تحميل ${label}…</p></div>`;
};
async function renderCustomers() {
  crmLoading('الزبائن');
  let customers = [];
  try { customers = (await api('/api/crm/customers')).customers || []; }
  catch (e) { $('#content').innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; return; }
  if (state.view !== 'customers') return;
  const shown = customers.filter((c) => searchHit(state.crmSearch, c.phone, c.name));
  const selected = customers.find((c) => c.phone === state.crmCustomer);
  $('#content').innerHTML = `<div class="dorvilo-page">
    <div class="work-counters">
      <div class="work-counter"><b>${customers.length}</b><span>زبون بالهاتف</span></div>
      <div class="work-counter"><b>${customers.filter((c) => c.flag === 'وفي').length}</b><span>وفي</span></div>
      <div class="work-counter warn"><b>${customers.filter((c) => c.flag === 'غير موثوق').length}</b><span>غير موثوق</span></div>
      <div class="work-counter"><b>${customers.filter((c) => c.duplicates.length).length}</b><span>عنده طلبات مكررة</span></div>
    </div>
    <div class="card work-filters"><input id="crm-search" type="search" name="crm-search" autocomplete="off" aria-label="بحث الزبائن بالهاتف أو الاسم" placeholder="بحث بالهاتف أو الاسم…" value="${esc(state.crmSearch || '')}"></div>
    <div class="card table-card"><div class="table-wrap" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">الزبون</th><th scope="col">الطلبات</th><th scope="col">مستلمة</th><th scope="col">مرتجعة</th><th scope="col">نسبة الاستلام</th><th scope="col">تنبيه</th><th scope="col">آخر طلب</th><th scope="col"><span class="sr-only">إجراءات</span></th></tr></thead>
    <tbody>${shown.slice(0, 300).map((c) => `<tr>
      <td><b>${esc(c.name || '—')}</b><div class="cell-sub">${phoneCopyHtml(c.phone)}</div></td>
      <td>${c.total}</td><td>${c.delivered}</td><td>${c.returned}</td>
      <td>${c.rate === null ? '—' : c.rate + '%'}</td>
      <td>${c.flag ? `<span class="pill" style="background:${c.flag === 'وفي' ? '#1E7A46' : '#C92A2A'}">${c.flag}</span>` : ''}${c.duplicates.length ? ` <span class="chip">مكرر: ${c.duplicates.map((d) => esc(d.product) + ' ×' + d.n).join('، ')}</span>` : ''}</td>
      <td>${esc(String(c.lastAt || '').slice(0, 10))}</td>
      <td><button type="button" class="btn outline" data-customer="${esc(c.phone)}">الملف</button> <a class="btn outline" href="tel:${esc(c.phone)}">اتصال</a></td></tr>`).join('') || '<tr><td colspan="8">لا زبائن</td></tr>'}</tbody></table></div></div>
    ${selected ? `<div class="card"><h3>ملف ${esc(selected.name || displayPhone(selected.phone))} ${phoneCopyHtml(selected.phone)}</h3>
      <p class="muted">طلبات ${selected.total} · مستلمة ${selected.delivered} · مرتجعة ${selected.returned} · ملغاة ${selected.cancelled} · نسبة الاستلام ${selected.rate === null ? '—' : selected.rate + '%'}${selected.flag ? ' · ' + selected.flag : ''}</p>
      <div class="table-wrap" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">#</th><th scope="col">المنتج</th><th scope="col">الحالة</th><th scope="col">الشحنة</th><th scope="col">المنطقة</th><th scope="col">التاريخ</th></tr></thead>
      <tbody>${selected.orders.map((o) => `<tr><td>${o.id}</td><td>${esc(o.product)}</td><td>${esc(o.status || '—')}</td><td>${o.code ? trackingCopyHtml(o.code) : esc(o.shipStatus || '—')}</td><td>${esc(o.wilaya)} ${esc(o.commune)}</td><td>${esc(String(o.day || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  </div>`;
  $('#crm-search').addEventListener('input', (e) => { state.crmSearch = e.target.value; const v = e.target.value; preserveUi(renderCustomers).then(() => { const el = $('#crm-search'); if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(v.length, v.length); } }); });
  document.querySelectorAll('[data-customer]').forEach((el) => el.addEventListener('click', () => { state.crmCustomer = el.dataset.customer; preserveUi(renderCustomers); }));
}
async function renderTasks() {
  crmLoading('المهام');
  let data;
  try { data = await api('/api/crm/tasks'); }
  catch (e) { $('#content').innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; return; }
  if (state.view !== 'tasks') return;
  const today = localDateStr();
  const due = data.tasks.filter((t) => t.status !== 'منجزة' && t.due_at && t.due_at.slice(0, 10) <= today);
  $('#content').innerHTML = `<div class="dorvilo-page">
    <div class="work-counters">
      <div class="work-counter warn"><b>${due.length}</b><span>مستحقة اليوم/متأخرة</span></div>
      <div class="work-counter"><b>${data.tasks.filter((t) => t.status === 'مفتوحة').length}</b><span>مفتوحة</span></div>
      <div class="work-counter"><b>${data.tasks.filter((t) => t.status === 'منجزة').length}</b><span>منجزة</span></div>
    </div>
    <form class="card work-filters" id="task-form">
      <input id="task-title" name="task-title" autocomplete="off" aria-label="عنوان المهمة" required placeholder="مهمة: اتصال تأكيد / متابعة مرتجع…">
      <select id="task-type" aria-label="نوع المهمة"><option>اتصال</option><option>متابعة</option><option>مرتجع</option><option>أخرى</option></select>
      <input id="task-due" type="datetime-local" aria-label="موعد المهمة">
      <select id="task-assignee" aria-label="المسؤول عن المهمة">${data.workers.map((w) => `<option value="${w.id}" ${w.id === state.user.id ? 'selected' : ''}>${esc(personDisplayName(w))} (${esc(personCode(w))})</option>`).join('')}</select>
      <input id="task-phone" type="tel" inputmode="tel" autocomplete="off" aria-label="هاتف الزبون (اختياري)" placeholder="هاتف الزبون (اختياري)" dir="ltr">
      <input id="task-order" type="number" inputmode="numeric" min="1" aria-label="رقم الطلب (اختياري)" placeholder="رقم الطلب (اختياري)">
      <button class="btn primary" type="submit">إضافة مهمة</button>
    </form>
    <div class="card table-card"><div class="table-wrap" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">المهمة</th><th scope="col">النوع</th><th scope="col">الموعد</th><th scope="col">المسؤول</th><th scope="col">الزبون/الطلب</th><th scope="col">الحالة</th><th scope="col"><span class="sr-only">إجراءات</span></th></tr></thead>
    <tbody>${data.tasks.map((t) => `<tr class="${t.status !== 'منجزة' && t.due_at && t.due_at.slice(0, 10) <= today ? 'dorvilo-row-selected' : ''}">
      <td><b>${esc(t.title)}</b>${t.note ? `<div class="cell-sub">${esc(t.note)}</div>` : ''}</td><td>${esc(t.type)}</td>
      <td>${esc(String(t.due_at || '—').replace('T', ' ').slice(0, 16))}</td><td>${esc(t.assignee_name)}</td>
      <td>${esc(t.customer_name || '')} ${t.phone ? phoneCopyHtml(t.phone) : ''}${t.order_id ? ` · طلب #${t.order_id}` : ''}</td>
      <td><select data-task-status="${t.id}" aria-label="حالة المهمة">${['مفتوحة','قيد التنفيذ','مؤجلة','منجزة'].map((x) => `<option ${x === t.status ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td>${t.phone ? `<a class="btn outline" href="tel:${esc(t.phone)}">اتصال</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="7">لا مهام بعد</td></tr>'}</tbody></table></div></div>
  </div>`;
  $('#task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/crm/tasks', { method: 'POST', body: { title: $('#task-title').value, type: $('#task-type').value,
        dueAt: $('#task-due').value, assigneeId: Number($('#task-assignee').value), phone: $('#task-phone').value,
        orderId: $('#task-order').value ? Number($('#task-order').value) : null } });
      toast('أُضيفت المهمة'); markUiDraftsReset($('#task-form')); preserveUi(renderTasks);
    } catch (err) { toast(err.message, true); }
  });
  document.querySelectorAll('[data-task-status]').forEach((el) => el.addEventListener('change', async () => {
    try { await api(`/api/crm/tasks/${el.dataset.taskStatus}`, { method: 'PATCH', body: { status: el.value } }); toast('تحدّثت المهمة'); preserveUi(renderTasks); }
    catch (err) { toast(err.message, true); }
  }));
}
async function renderTeam() {
  crmLoading('أداء الفريق');
  let data;
  try { data = await api('/api/crm/team?days=' + (state.teamDays || 7)); }
  catch (e) { $('#content').innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; return; }
  if (state.view !== 'team') return;
  $('#content').innerHTML = `<div class="dorvilo-page">
    <div class="pill-strip" role="group" aria-label="فترة أداء الفريق">${[[1,'اليوم'],[7,'أسبوع'],[30,'شهر'],[90,'3 أشهر']].map(([d, l]) => `<button type="button" class="status-pill ${state.teamDays === d ? 'active' : 'dim'}" data-team-days="${d}" aria-pressed="${state.teamDays === d}">${l}</button>`).join('')}</div>
    <div class="card table-card"><div class="table-wrap" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">العامل</th><th scope="col">الدور</th><th scope="col">تأكيدات</th><th scope="col">تغييرات حالة</th><th scope="col">اتصالات مسجلة</th><th scope="col">رفع للشركة</th><th scope="col">تصدير</th><th scope="col">مهام منجزة</th></tr></thead>
    <tbody>${data.team.map((u) => `<tr><td><b>${esc(personDisplayName(u))}</b> <span class="chip" dir="ltr">${esc(personCode(u))}</span>${u.active ? '' : ' <span class="chip">موقوف</span>'}</td><td>${esc(ROLE_AR[u.role] || u.role)}</td>
      <td>${u.confirmed}</td><td>${u.statusChanges}</td><td>${u.calls}</td><td>${u.uploads}</td><td>${u.exports}</td><td>${u.tasksDone}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted">الأرقام من أحداث الطلبات وسجل التدقيق الفعلية في الفترة، لا تقديرات.</p></div></div>`;
  document.querySelectorAll('[data-team-days]').forEach((el) => el.addEventListener('click', () => { state.teamDays = Number(el.dataset.teamDays); preserveUi(renderTeam); }));
}


function renderEarnings() {
  // صفحة أرباحي مخفية عن العمال مؤقتًا بأمر ميلود: Coming Soon فقط،
  // بلا أي طلب أرباح من الخادم وبلا أي رقم أو معلومة.
  $('#content').innerHTML = `<div class="dorvilo-page earnings-coming-soon-page">
    <section class="card earnings-coming-soon" aria-label="Coming Soon">
      <span class="earnings-coming-soon-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>
      <h3 dir="ltr">Coming Soon</h3>
    </section>
  </div>`;
}

// ---------- PWA: تثبيت وإشعارات بموافقة المستخدم ----------
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstallPrompt = e; renderPwaActions(); });
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const urlBase64ToUint8 = (b64) => { const pad = '='.repeat((4 - b64.length % 4) % 4); const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
async function renderPwaActions() {
  const box = $('#pwa-actions'); if (!box || !state.user) return;
  const secure = location.protocol === 'https:' || location.hostname === 'localhost';
  let sub = null;
  if (pushSupported() && secure) { try { sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch { /* غير متاح */ } }
  const pwaIcon = (paths) => `<svg class="pwa-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const pwaBtn = (id, icon, label, title) => `<button type="button" class="btn ghost-light full pwa-btn" id="${id}" title="${title}" aria-label="${title}">${pwaIcon(icon)}<span class="pwa-label">${label}</span></button>`;
  const icInstall = '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>';
  const icBell = '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>';
  const icBellOff = '<path d="M8.7 3A6 6 0 0 1 18 8c0 2.4.4 4.3 1 5.7"/><path d="M6.3 6.3C6.1 7.1 6 8 6 8c0 7-3 9-3 9h14"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>';
  const icTest = '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="m9.5 17 2 2 3.5-4"/>';
  const pwaSnap = $('#content')?.children.length ? captureUiState() : null;
  box.innerHTML = `
    ${deferredInstallPrompt ? pwaBtn('pwa-install', icInstall, 'تثبيت المنصة', 'تثبيت المنصة على الجهاز') : ''}
    ${!secure ? '<p class="muted pwa-note">الإشعارات والتثبيت يحتاجان HTTPS</p>'
      : !pushSupported() ? '<p class="muted pwa-note">على iPhone: أضف المنصة للشاشة الرئيسية أولًا ثم فعّل الإشعارات من داخلها</p>'
      : sub ? pwaBtn('pwa-off', icBellOff, 'إيقاف الإشعارات', 'إيقاف الإشعارات على هذا الجهاز') + pwaBtn('pwa-test', icTest, 'إشعار تجريبي', 'إرسال إشعار تجريبي')
      : pwaBtn('pwa-on', icBell, 'تفعيل الإشعارات', 'تفعيل إشعارات المنصة')}`;
  $('#pwa-install')?.addEventListener('click', async (e) => { await busyButton(e.currentTarget, 'جارٍ التثبيت…', async () => { deferredInstallPrompt?.prompt(); await deferredInstallPrompt?.userChoice; deferredInstallPrompt = null; renderPwaActions(); }); });
  $('#pwa-on')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; if (btn.disabled) return; btn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('لم يُسمح بالإشعارات من المتصفح', true); if (btn.isConnected) btn.disabled = false; return; }
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await api('/api/push/public-key');
      const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8(publicKey) });
      await api('/api/push/subscribe', { method: 'POST', body: subscription.toJSON() });
      toast('فُعّلت الإشعارات على هذا الجهاز'); renderPwaActions();
    } catch (e) { toast(e.message, true); if (btn.isConnected) btn.disabled = false; }
  });
  $('#pwa-off')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; if (btn.disabled) return; btn.disabled = true;
    try {
      const reg = await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.getSubscription();
      if (subscription) { await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: subscription.endpoint } }); await subscription.unsubscribe(); }
      toast('أُوقفت الإشعارات على هذا الجهاز'); renderPwaActions();
    } catch (e) { toast(e.message, true); if (btn.isConnected) btn.disabled = false; }
  });
  $('#pwa-test')?.addEventListener('click', async (e) => {
    await busyButton(e.currentTarget, 'جارٍ الإرسال…', async () => {
      const r = await api('/api/push/test', { method: 'POST', body: {} });
      toast(r.sent ? 'أُرسل الإشعار التجريبي' : 'لا اشتراك نشط على هذا الجهاز', !r.sent);
    });
  });
  if (pwaSnap) restoreUiState(pwaSnap);
}
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // التسجيل وتثبيت هيكل الكاش بعد هدوء التحميل، لا يزاحم bootstrap
  const registerSw = () => navigator.serviceWorker.register('/sw.js').catch(() => {});
  if (document.readyState === 'complete') setTimeout(registerSw, 3000);
  else window.addEventListener('load', () => setTimeout(registerSw, 3000), { once: true });
}

// شكل تاب الطلبيات نفسه حرفيًا لكل منتج في إحصائيات المنتجات:
// فلاتر منتج/منطقة/بحث، فقاعات حالات بعدّادات، شريط حالات فيه
// تصدير الطلبيات للمحددة بدل حذف المحددة، ونفس الجدول. scopedProduct
// يقصر كل شيء على ذلك المنتج، واختيار منتج آخر ينقل لصفحته.
function buildWorkOrders(scopedProduct = '', en = false) {
  const L = (ar, enText) => en ? enText : ar;
  const baseAll = state.orders.filter((o) => !o.hidden_from_table);
  const base = scopedProduct ? baseAll.filter((o) => o.product === scopedProduct) : baseAll;
  const products = [...new Set([...(state.products || []), ...baseAll.map((o) => o.product)].filter(Boolean))].sort();
  const regions = [...new Set(base.map((o) => o.wilaya || o.commune).filter(Boolean))].sort();
  const statusCounts = new Map();
  for (const o of base) {
    const k = canonicalStatus(o.status) || 'بدون حالة';
    statusCounts.set(k, (statusCounts.get(k) || 0) + 1);
  }
  const q = state.workSearch.trim().toLowerCase();
  const priority = (o) => {
    const st = canonicalStatus(o.status) || 'بدون حالة';
    if (st === 'بدون حالة') return 0;
    if (isNoAnswerStatus(st) || st === 'مغلق' || st === 'خارج التغطية') return 1;
    if (st === 'مؤجلة') return 2;
    if (isConfirmedStatus(st)) return 3;
    return 4;
  };
  const queue = base.filter((o) => (scopedProduct || !state.workProduct || o.product === state.workProduct)
    && (!state.workRegion || (o.wilaya || o.commune) === state.workRegion)
    && (!state.workStatus || (canonicalStatus(o.status) || 'بدون حالة') === state.workStatus)
    && searchHit(state.workSearch, o.id, trackingCodeOfOrder(o), o.customer_name, o.phone, o.product, o.commune, o.wilaya, o.subzone_name, o.status))
    .sort((a, b) => priority(a) - priority(b)
      || String(a.day || a.created_at || '').localeCompare(String(b.day || b.created_at || ''))
      || a.id - b.id);
  // حبة الحالة التي عددها صفر لا تُعرض أصلًا.
  const bubble = (value, label, count, color) => `<button type="button" class="status-pill dorvilo-work-bubble ${state.workStatus === value ? 'active' : 'dim'}"
    data-work-status="${esc(value)}" aria-pressed="${state.workStatus === value}" style="--pill:${color}">${esc(label)} <span class="n">${count}</span></button>`;
  const html = `<div class="dorvilo-work-orders" id="work-orders-section">
    <div class="card dorvilo-work-filters">
      <div class="dorvilo-work-filter-grid">
        <label>${L('المنتج', 'Product')}<select id="work-product">${scopedProduct ? '' : `<option value="">${L('كل المنتجات', 'All products')}</option>`}
          ${products.map((x) => `<option value="${esc(x)}" ${(scopedProduct || state.workProduct)===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label>
        <label>${L('المنطقة', 'Region')}<select id="work-region"><option value="">${L('كل المناطق', 'All regions')}</option>
          ${regions.map((x) => `<option value="${esc(x)}" ${state.workRegion===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label>
        <label>${L('بحث هاتف/اسم/كود تتبع', 'Search phone/name/tracking code')}<input id="work-search" value="${esc(state.workSearch)}" placeholder="${L('ابحث برقم الهاتف أو اسم الزبون أو كود التتبع', 'Search by phone, customer name or tracking code')}"></label>
      </div>
      <div class="pill-strip dorvilo-work-bubbles">
        ${base.length ? bubble('', L('الكل', 'All'), base.length, '#10243E') : ''}
        ${ORDER_FILTER_STATUSES.filter((st) => (statusCounts.get(st) || 0) > 0).map((st) => bubble(st, st, statusCounts.get(st), statusColorAdmin(st))).join('')}
      </div>
    </div>
    ${ordersTable(queue, statsOf(queue), en, { workQueue: true })}
  </div>`;
  return { html, queue };
}
function bindWorkOrders(scopedProduct = '', en = false) {
  // الفلترة والبحث يحدّثان قسم الطلبيات وحده في مكانه: لا إعادة رسم
  // للصفحة كلها، ولا قفز، ويبقى التركيز والمؤشر وسكرول الجدول.
  const refreshSection = () => {
    const section = $('#work-orders-section');
    if (!section) { render(); return; }
    const active = document.activeElement;
    const focusId = active && section.contains(active) ? active.id : '';
    const caret = focusId === 'work-search' ? active.selectionStart : null;
    const tableScrollLeft = section.querySelector('.orders-scroll')?.scrollLeft || 0;
    const y = window.scrollY;
    const built = buildWorkOrders(scopedProduct, en);
    const tmp = document.createElement('div');
    tmp.innerHTML = built.html;
    section.replaceWith(tmp.firstElementChild);
    bindWorkOrders(scopedProduct, en);
    const scroller = $('#work-orders-section .orders-scroll');
    if (scroller) scroller.scrollLeft = tableScrollLeft;
    if (window.scrollY !== y) window.scrollTo(window.scrollX, y);
    if (focusId) {
      const el = document.getElementById(focusId);
      el?.focus({ preventScroll: true });
      if (caret !== null && el?.setSelectionRange) {
        try { el.setSelectionRange(caret, caret); } catch { /* خانة بلا مؤشر */ }
      }
    }
  };
  document.querySelectorAll('[data-work-status]').forEach((el) => el.addEventListener('click', () => {
    state.selected = new Set();
    state.workStatus = state.workStatus === el.dataset.workStatus ? '' : el.dataset.workStatus; refreshSection();
  }));
  $('#work-product')?.addEventListener('change', (e) => {
    state.selected = new Set();
    if (scopedProduct) { if (e.target.value && e.target.value !== scopedProduct) navigate('product', e.target.value); return; }
    state.workProduct = e.target.value; refreshSection();
  });
  $('#work-region')?.addEventListener('change', (e) => {
    state.selected = new Set(); state.workRegion = e.target.value; refreshSection();
  });
  $('#work-search')?.addEventListener('input', (e) => {
    state.selected = new Set(); state.workSearch = e.target.value; refreshSection();
  });
  bindTable();
}
function renderWorkOrders() {
  const built = buildWorkOrders();
  $('#content').innerHTML = `<div class="dorvilo-page">${built.html}</div>`;
  bindWorkOrders();
}

function ordersTable(orders, fst, en = false, opts = {}) {
  const L = (ar, enText) => en ? enText : ar;
  const admin = isAdmin();
  // مربع تحديد صغير بشكل KORVEX مع رمز التتبع إن وجد وإلا رقم
  // الطلب فقط، بلا تاريخ تحته. غير المدير كما كان.
  const workQueue = !!opts.workQueue;
  const selCell = (o, ship) => (admin || workQueue)
    ? `<div class="dorvilo-sel${workQueue ? ' dorvilo-sel-compact' : ' '}"><label class="dorvilo-sel-check"><input type="checkbox" class="sel dorvilo-sel-box" data-id="${o.id}" ${state.selected.has(o.id) ? 'checked' : ''} aria-label="تحديد الطلب ${o.id}"></label>${ship?.code ? trackingCopyHtml(ship.code, 'dorvilo-sel-code') : `<span class="dorvilo-sel-code" dir="ltr">#${o.id}</span>`}</div>`
    : `<input type="checkbox" class="sel" data-id="${o.id}" ${state.selected.has(o.id) ? 'checked' : ''} aria-label="تحديد الطلب ${o.id}">`;
  const phoneText = (o) => displayPhone(o.phone);
  // شارة تاريخ الهاتف: النسبة أولًا ثم ✓ التوصيل بالأخضر و× الروتور
  // بالأحمر، والصفر لا يُعرض أبدًا (لا ✓0 ولا ×0)، ولون الشارة نفسه
  // تدريجي من الأحمر إلى الأخضر حسب النسبة (hue = النسبة × 1.2).
  const phoneProfileBadge = (o) => {
    const p = o.phone_profile;
    if (!p) return '';
    const delivered = Math.max(0, Number(p.delivered) || 0);
    const returned = Math.max(0, Number(p.returned) || 0);
    if (!delivered && !returned) return '';
    const pct = Math.round(delivered / (delivered + returned) * 100);
    const parts = [`<span class="phone-pct">${pct}%</span>`];
    if (delivered) parts.push(`<span class="phone-delivered">✓${delivered}</span>`);
    if (returned) parts.push(`<span class="phone-returned">×${returned}</span>`);
    const label = `${L('ملف الهاتف', 'Phone profile')}: ${L('نسبة التوصيل', 'Delivery rate')} ${pct}%`
      + (delivered ? `، ${L('توصيل', 'delivered')} ${delivered}` : '')
      + (returned ? `، ${L('روتور', 'returned')} ${returned}` : '')
      + (p.flag ? `، ${p.flag}` : '');
    return `<button type="button" class="chip phone-profile-btn${workQueue ? ' work-profile-chip' : ''}" data-id="${o.id}" style="--phone-hue:${Math.round(pct * 1.2)}" title="${esc(label)}" aria-label="${esc(label)}">${parts.join(' ')}</button>`;
  };
  const phoneCell = (o) => `<div class="cell-main work-phone-text" style="white-space:nowrap">${phoneCopyHtml(o.phone)}</div>`;
  const zoneCell = (o, kind, value, fallback) => {
    const shown = value ? esc(value) : `<span class="muted">${esc(fallback)}</span>`;
    if (!canPrepareShipment()) return `<div class="cell-main work-name">${shown}</div>`;
    if (workQueue) return `<button type="button" class="work-zone-btn zone-edit-btn" data-id="${o.id}" data-kind="${kind}" title="${kind === 'zone' ? L('تعديل المنطقة', 'Edit region') : L('تعديل المنطقة الفرعية', 'Edit sub-region')}">${shown}</button>`;
    return `<div class="cell-main">${kind === 'zone' ? `<span class="chip">${shown}</span>` : shown} <button type="button" class="btn small zone-edit-btn" data-id="${o.id}" data-kind="${kind}" title="${kind === 'zone' ? L('تعديل المنطقة', 'Edit region') : L('تعديل المنطقة الفرعية', 'Edit sub-region')}">${L('تعديل', 'Edit')}</button></div>`;
  };
  // الحالات مرة واحدة فقط فوق الجدول كله، في موضع محجوز ثابت الارتفاع:
  // بلا تحديد تبقى باهتة، وعند تحديد طلبية واحدة تتفعّل بسلاسة في مكانها
  // نفسه بلا قفزة ولا إزاحة للجدول ولا سكرول. التحديد المتعدد للرفع/الحذف
  // الجماعي وتصدير الطلبيات المحددة فقط، وتغيير الحالة للمحددة.
  const selectedIds = pruneSelectedToOrders(orders);
  const oneSelected = selectedIds.length === 1
    ? state.orders.find((o) => o.id === selectedIds[0]) : null;
  const selectedStatus = oneSelected ? (canonicalStatus(oneSelected.status) || '') : null;
  const statusValues = ORDER_FILTER_STATUSES.map((v) => v === 'بدون حالة' ? '' : v);
  if (selectedStatus && !statusValues.includes(selectedStatus)) statusValues.push(selectedStatus);
  const statusLabel = (v) => v === '' ? L('بدون حالة', 'No status') : v;
  const orderStatusBar = workQueue ? `<div class="order-status-bar${selectedIds.length ? ' is-active' : ''}${selectedIds.length === 1 ? ' is-single' : ''}" id="order-status-bar" role="group" aria-label="${L('تغيير حالة الطلبات المحددة', 'Change selected orders status')}">
      <div class="order-status-actions">
        ${statusValues.map((v) => `<button type="button" class="order-status-chip quick-status${v === selectedStatus ? ' active' : ''}" data-status="${esc(v)}" aria-pressed="${v === selectedStatus}" title="${esc(statusLabel(v))}" style="--status-color:${statusColorAdmin(v || 'بدون حالة')}" ${selectedIds.length && canConfirm() ? '' : 'disabled'}>${esc(statusLabel(v))}</button>`).join('')}
        ${isAdmin() ? `<button type="button" class="order-status-chip virtual-delete-chip hide-btn" data-id="${oneSelected?.id ?? ''}" data-hidden="${oneSelected?.hidden_from_table ? 1 : 0}" title="${L('حذف افتراضي من الجدول فقط (دون حذف فعلي)', 'Virtual delete from the table only (not actual deletion)')}" style="--status-color:#C92A2A" ${selectedIds.length ? '' : 'disabled'}>${L('حذف افتراضي', 'Virtual delete')}</button>` : ''}
        ${isAdmin() ? `<button type="button" class="order-status-chip final-delete-chip bulk-inline-btn bulk-delete-btn" tabindex="${selectedIds.length ? 0 : -1}" title="${L('حذف نهائي من قاعدة البيانات للمحددة فقط، للمدير فقط', 'Permanent delete from the database, selected only, admin only')}" style="--status-color:#C92A2A" ${selectedIds.length ? '' : 'disabled'}>${L('حذف نهائي', 'Permanent delete')}</button>` : ''}
        ${canUploadOrders() ? `<button type="button" class="order-status-chip bulk-inline-btn bulk-ship-btn" tabindex="${selectedIds.length ? 0 : -1}" ${selectedIds.length ? '' : 'disabled'}>${L('رفع المحددة', 'Upload selected')} <b class="bulk-selected-count">${selectedIds.length}</b></button>` : ''}
        <button type="button" class="order-status-chip bulk-inline-btn export-selected-btn" tabindex="${selectedIds.length ? 0 : -1}" title="${L('تنزيل الطلبيات المحددة فقط', 'Download selected orders only')}" ${selectedIds.length ? '' : 'disabled'}>${L('تصدير الطلبيات', 'Export orders')} <b class="bulk-selected-count">${selectedIds.length}</b></button>
      </div>
    </div>` : '';
  // عدد مرات الاتصال بعد السعر مباشرة وقبل المنتج محليًا
  const callsCell = (o) => canConfirm()
    ? `<select class="calls-sel work-calls-sel" data-id="${o.id}" aria-label="${L('عدد الاتصالات', 'Call attempts')}">${CALLS.map((c) => `<option value="${c}" ${c === o.calls ? 'selected' : ''}>${c || '—'}</option>`).join('')}</select>`
    : `<b>${esc(o.calls || '—')}</b>`;
  const rowActions = (o, ship) => `<div class="work-row-actions">
      <button type="button" class="work-icon-btn detail-btn" data-id="${o.id}" title="${L('هيستوري الطلبية كاملًا', 'Full order history')}" aria-label="${L('هيستوري الطلبية كاملًا', 'Full order history')}">◷</button>
      ${canUploadOrders() && isConfirmedStatus(o.status) && o.status !== 'مرفوعة لشركة التوصيل' && !ship ? `<button type="button" class="work-action-chip work-upload-chip ship-btn" data-id="${o.id}">${L('رفع للشركة', 'Upload')}</button>` : ''}
      ${workQueue ? '' : hideBtn(o, en)}
    </div>`;
  const phoneView = isPhoneViewport();
  const rows = phoneView ? '' : orders.map((o) => {
    const ship = shipmentOf(o.id);
    return `<tr class="${workQueue ? 'work-order-row ' : ''}${(admin || workQueue) && state.selected.has(o.id) ? 'dorvilo-row-selected' : ''}">
      <td>${selCell(o, ship)}</td>
      <td class="work-customer-cell"><div class="cell-main work-name">${esc(o.customer_name) || '—'}</div><div class="cell-sub work-name">${esc(o.product)}</div><div class="cell-sub work-qty-line">${L('الكمية', 'Qty')} ×${o.quantity}</div></td>
      <td class="work-phone-cell">${phoneCell(o)}${workQueue ? '' : `<div class="cell-sub">#${o.id}</div>`}${phoneProfileBadge(o)}</td>
      <td>${zoneCell(o, 'zone', o.wilaya || o.commune, '—')}</td>
      <td>${zoneCell(o, 'subzone', o.subzone_name || (o.wilaya ? o.commune : ''), L('غير محددة', 'Not set'))}</td>
      <td style="white-space:nowrap"><div class="cell-main">${esc(o.day || '')}</div><div class="cell-sub">${o.hour !== null && o.hour !== undefined ? String(o.hour).padStart(2,'0') + ':00' : ''}</div></td>
      <td>${(() => { const pp = orderPriceParts(o); return `${canConfirm() && !isConfirmation()
        ? `<input type="number" inputmode="decimal" class="price-inp" data-id="${o.id}" data-shipping="${pp.shipping ?? ''}" min="0" step="0.01" value="${pp.product ?? o.total}" title="${L('سعر المنتج وحده', 'Product price only')}" aria-label="${L('سعر المنتج وحده', 'Product price only')}" style="width:${workQueue ? 52 : 84}px">`
        : `<div class="cell-main" title="${L('سعر المنتج وحده', 'Product price only')}">${pp.product === null ? '—' : fmt(pp.product)}</div>`}
        <div class="cell-sub">${L('شحن', 'Shipping')}: ${pp.shipping === null ? '—' : fmt(pp.shipping)}</div>`; })()}</td>
      ${workQueue ? `<td class="work-calls-cell">${callsCell(o)}</td>` : ''}
      ${workQueue ? '' : `<td>${canConfirm() ? `<select class="status-sel" data-id="${o.id}" title="${L('حالة الطلب من عمود L في الشيت', 'Order status from sheet column L')}" aria-label="${L('حالة الطلب', 'Order status')}">
            <option value="">${L('بدون حالة', 'No status')}</option>
            ${[...new Set([canonicalStatus(o.status), ...state.statuses].filter(Boolean))].map((s) => `<option value="${esc(s)}" ${s === canonicalStatus(o.status) ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>` : `<span class="pill" style="background:${statusColor(o.status)}">${esc(canonicalStatus(o.status) || L('بدون حالة', 'No status'))}</span>`}
        <div style="display:flex;align-items:center;gap:4px;margin-top:4px"><span class="cell-sub" aria-hidden="true">📞</span>${canConfirm() ? `<select class="calls-sel" data-id="${o.id}" style="width:56px" aria-label="${L('عدد الاتصالات', 'Call attempts')}">${CALLS.map((c) => `<option value="${c}" ${c === o.calls ? 'selected' : ''}>${c || '—'}</option>`).join('')}</select>` : esc(o.calls || '—')}</div></td>`}
      <td class="work-local-cell">${localProductInput(o, workQueue ? 'width:100%' : 'max-width:150px', en)}</td>
      <td class="work-company-cell">${companyProductSelect(o, workQueue ? 'width:100%' : 'max-width:150px', en)}</td>
      <td class="work-notes-cell">${freeNotesInput(o, workQueue ? 'width:100%' : 'max-width:170px', en)}</td>
      <td class="work-qty-cell"><div class="work-qty-wrap">${canConfirm() ? `<input type="number" class="qty-inp" data-id="${o.id}" min="1" value="${o.quantity}" style="width:${workQueue ? 36 : 48}px" aria-label="${L('الكمية', 'Quantity')}">` : `<span class="work-qty-value">${o.quantity}</span>`}</div></td>
      <td class="work-actions-cell">${rowActions(o, ship)}</td>
    </tr>`;
  }).join('');
  const cards = phoneView ? orders.map((o) => {
    const ship = shipmentOf(o.id);
    return `<div class="order-card${workQueue ? ' work-order-card' : ''}${(admin || workQueue) && state.selected.has(o.id) ? ' dorvilo-row-selected' : ''}">
      <div class="work-card-head">
        ${(admin || workQueue) ? selCell(o, ship) : ''}
        <div class="work-card-title"><div class="cell-main work-name">${esc(o.customer_name)}</div><div class="cell-sub work-name">${esc(o.product)}</div><div class="cell-sub work-qty-line">${L('الكمية', 'Qty')} ×${o.quantity}</div>
        ${workQueue ? `<div class="work-card-zones">${zoneCell(o, 'zone', o.wilaya || o.commune, '—')}<span aria-hidden="true">·</span>${zoneCell(o, 'subzone', o.subzone_name || (o.wilaya ? o.commune : ''), L('غير محددة', 'Not set'))}</div>`
          : `<div class="cell-sub">${esc(o.commune)}${o.subzone_name ? ' / ' + esc(o.subzone_name) : ''}</div>`}</div>
        ${workQueue ? '' : `<span class="pill" style="background:${admin ? statusColorAdmin(o.status) : statusColor(o.status)}">${esc(canonicalStatus(o.status) || L('بدون حالة', 'No status'))}</span>`}</div>
      <div class="work-card-phone">${phoneCell(o)}${phoneProfileBadge(o)}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0">
        <label class="cell-sub">${L('المنتج محليًا', 'Local product')}${localProductInput(o, 'width:100%', en)}</label>
        <label class="cell-sub">${L('المنتج', 'Product')}${companyProductSelect(o, 'width:100%', en)}</label>
      </div>
      <label class="cell-sub" style="display:block;margin:8px 0">${L('ملاحظات', 'Notes')}${freeNotesInput(o, 'width:100%', en)}</label>
      <div class="work-card-foot">
        <span class="work-card-price">${(() => { const pp = orderPriceParts(o); return `<b>${pp.product === null ? '—' : fmt(pp.product)}</b><div class="cell-sub">${L('شحن', 'Shipping')}: ${pp.shipping === null ? '—' : fmt(pp.shipping)}</div>`; })()}</span>${workQueue ? `<label class="work-calls"><span>${L('اتصالات', 'Calls')}</span>${callsCell(o)}</label>` : ''}<span class="muted work-card-date">${esc(o.day)}</span>
        ${ship ? `<span class="pill work-ship-status" style="background:${admin ? shipColorAdmin(ship.status_code) : (SHIP_COLORS[ship.status_code] || '#9AA3AB')}">${esc(ship.status_name)}</span>` : ''}
        ${rowActions(o, ship)}
      </div></div>`;
  }).join('') : '';

  return `<div class="card table-card orders-table-card${workQueue ? ' dorvilo-work-table-card' : ' '}">
    ${workQueue ? '' : `<div class="toolbar"><div class="spacer"></div><span class="bulk-actions${selectedIds.length ? ' is-visible' : ''}" id="bulk-actions" aria-hidden="${!selectedIds.length}">
      ${canUploadOrders() ? `<button type="button" class="btn primary bulk-ship-btn" tabindex="${selectedIds.length ? 0 : -1}">${L('رفع المحددة', 'Upload selected')}</button>` : ''}
      ${isAdmin() ? `<button type="button" class="btn outline danger bulk-delete-btn" tabindex="${selectedIds.length ? 0 : -1}">${L('حذف المحددة', 'Delete selected')}</button>` : ''}</span></div>`}
    ${orderStatusBar}
    ${orders.length && (admin || workQueue) ? `<div class="dorvilo-sel-all-mobile"><label class="dorvilo-sel dorvilo-sel-all"><input type="checkbox" class="sel-all dorvilo-sel-box" title="تحديد كل الطلبات الظاهرة" aria-label="تحديد كل الطلبات الظاهرة"><span>${L('تحديد الكل', 'Select all')}</span></label></div>` : ''}
    ${orders.length ? `<div class="table-scroll orders-scroll" tabindex="0" role="region" aria-label="${L('جدول الطلبات، الأسهم يمينًا ويسارًا لتمرير الجدول فقط', 'Orders table, arrow keys scroll the table only')}"><table${workQueue ? ' class="dorvilo-work-table"' : ' '}>${workQueue ? '<colgroup><col class="wc-sel"><col class="wc-customer"><col class="wc-phone"><col class="wc-zone"><col class="wc-subzone"><col class="wc-date"><col class="wc-price"><col class="wc-calls"><col class="wc-local"><col class="wc-company"><col class="wc-notes"><col class="wc-qty"><col class="wc-actions"></colgroup>' : ''}<thead><tr>
      <th scope="col">${(admin || workQueue) ? `<label class="dorvilo-sel dorvilo-sel-all"><input type="checkbox" class="sel-all dorvilo-sel-box" title="تحديد كل الطلبات الظاهرة" aria-label="تحديد كل الطلبات الظاهرة"><span>تحديد الكل</span></label>` : `<input type="checkbox" class="sel-all" title="تحديد كل الطلبات" aria-label="تحديد كل الطلبات">`}</th><th scope="col">${L('الزبون / المنتج', 'Customer / Product')}</th><th scope="col">${L('الهاتف', 'Phone')}</th><th scope="col">${L('المنطقة', 'Region')}</th><th scope="col">${L('الفرعية', 'Sub-region')}</th><th scope="col">${L('التاريخ', 'Date')}</th><th scope="col">${L('السعر', 'Price')}</th>${workQueue ? `<th scope="col">${L('اتصالات', 'Calls')}</th>` : ''}
      ${workQueue ? '' : `<th scope="col">${L('حالة الطلب', 'Order status')}</th>`}<th scope="col">${L('المنتج محليًا', 'Local product')}</th><th scope="col">${L('المنتج', 'Product')}</th><th scope="col">${L('ملاحظات', 'Notes')}</th><th scope="col" class="work-qty-head">${L('الكمية', 'Qty')}</th><th scope="col" class="work-actions-head" aria-label="${L('الإجراءات', 'Actions')}"></th></tr></thead>
      <tbody>${rows}</tbody></table></div><div class="mobile-cards">${cards}</div>`
    : `<div class="empty"><div class="big">📭</div><b>${L('لا طلبات ظاهرة مطابقة', 'No matching visible orders')}</b><div>${L('غيّر الفلتر أو امسح البحث لعرض طلبات أخرى', 'Change the filter or clear the search to see other orders')}</div></div>`}
  </div>`;
}

function bindTable() {
  const en = isAdmin() && state.adminLang === 'en';
  const L = (ar, enText) => en ? enText : ar;
  // تغيير الحالة بلا سكرول غير مفهوم: نثبّت سطرًا مجاورًا ظاهرًا قبل
  // الحفظ، وبعد إعادة الرسم نعيده لموضعه نفسه في الشاشة. الطلبية
  // المعدّلة قد تنتقل بأولويتها أو تختفي إن أُلغيت، فلا نطاردها.
  const visibleNode = (selector) => [...document.querySelectorAll(selector)]
    .find((el) => el.getClientRects().length) || null;
  const statusAnchorFor = (id, el) => {
    const ids = [...new Set([...document.querySelectorAll('.orders-table-card .sel')]
      .map((box) => Number(box.dataset.id)))];
    const at = ids.indexOf(id);
    const anchorId = ids[at + 1] ?? ids[at - 1] ?? null;
    const find = (oid) => {
      if (oid === null || oid === undefined) return null;
      const box = visibleNode(`.orders-table-card .sel[data-id="${oid}"]`);
      return box?.closest('tr, .order-card') || null;
    };
    const node = find(anchorId) || find(id) || el?.closest('tr, .order-card');
    return { anchorId, top: node?.getBoundingClientRect().top, find,
      x: window.scrollX, y: window.scrollY };
  };
  const patch = async (id, body, opts = {}) => {
    const statusChange = Object.prototype.hasOwnProperty.call(body, 'status');
    const anchor = statusChange ? (opts.anchor || statusAnchorFor(id, opts.el)) : null;
    if (opts.el) { opts.el.disabled = true; opts.el.setAttribute('aria-busy', 'true'); }
    try {
      const r = await api(`/api/orders/${id}`, { method: 'PATCH', body });
      const idx = state.orders.findIndex((o) => o.id === id);
      if (idx >= 0) state.orders[idx] = r.order;
      // فور نجاح التحديث في قاعدة البيانات يُلغى تحديد هذه الطلبية وحدها
      if (statusChange) state.selected.delete(id);
      if (opts.el && !statusChange) markUiDraftsReset(opts.el);
      if (r.sheetWarning) toast(r.sheetWarning, false, 'warn');
      else if (statusChange) toast(L(`تم تحديث حالة الطلبية #${id} في قاعدة البيانات`, `Order #${id} status updated in the database`));
      else toast(L('تم حفظ التغيير بنجاح', 'Change saved'));
      renderNav(); render(anchor ? { anchor } : {});
      return true;
    } catch (e) {
      if (opts.el?.isConnected) {
        opts.el.disabled = false; opts.el.removeAttribute('aria-busy');
        if (opts.el.dataset.prevValue !== undefined) opts.el.value = opts.el.dataset.prevValue;
      }
      toast(e.message, true);
      return false;
    }
  };
  // قيمة ما قبل التعديل لكل خانة قابلة للحفظ: فشل الحفظ يرجعها كما كانت
  document.querySelectorAll('.status-sel,.calls-sel,.notes-inp,.order-free-notes,.qty-inp,.price-inp')
    .forEach((el) => { el.dataset.prevValue = el.value;
      el.addEventListener('focus', () => { el.dataset.prevValue = el.value; }); });
  document.querySelectorAll('.status-sel').forEach((el) => el.addEventListener('change', async () => {
    const id = Number(el.dataset.id);
    if (el.value === 'ملغاة' && !await confirmPopup(L('إلغاء هذه الطلبية؟', 'Cancel this order?'), en)) {
      el.value = el.dataset.prevValue ?? ''; return;
    }
    patch(id, { status: el.value }, { el, anchor: statusAnchorFor(id, el) });
  }));
  document.querySelectorAll('.phone-profile-btn').forEach((el) => el.addEventListener('click', async () => {
    const o = state.orders.find((x) => x.id === Number(el.dataset.id)); const summary = o?.phone_profile; if (!summary) return;
    // النافذة تظهر فورًا بالملخص، وتاريخ الهاتف الكامل يصل في مكانه.
    openModal(`<h2>ملف الهاتف ${phoneCopyHtml(summary.phone)}</h2>
      <div id="phone-profile-body"><div class="history-skeleton"><div class="skl"></div><div class="skl"></div></div></div>
      <div class="modal-foot"><button type="button" class="btn" id="phone-profile-close">إغلاق</button></div>`);
    $('#phone-profile-close')?.addEventListener('click', closeModal);
    try {
      const { profile: c } = await api(`/api/orders/${o.id}/phone-profile`);
      const body = $('#phone-profile-body'); if (!body || !c) return;
      body.innerHTML = `<p><b>${esc(c.name || '—')}</b>${c.flag ? ` · <span class="chip">${esc(c.flag)}</span>` : ''}</p>
      <div class="work-counters">
        <div class="work-counter"><b>${c.total}</b><span>طلبات</span></div>
        <div class="work-counter"><b>${c.delivered}</b><span>توصيل/مستلمة</span></div>
        <div class="work-counter warn"><b>${c.returned}</b><span>روتور/مرتجعة</span></div>
        <div class="work-counter"><b>${c.cancelled}</b><span>ملغاة</span></div>
        <div class="work-counter"><b>${c.rate === null ? '—' : c.rate + '%'}</b><span>نسبة الاستلام</span></div>
      </div>
      ${c.duplicates?.length ? `<p class="muted">مكرر: ${c.duplicates.map((d)=>esc(d.product)+' ×'+d.n).join('، ')}</p>` : ''}
      <div class="table-wrap" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">#</th><th scope="col">المنتج</th><th scope="col">الحالة</th><th scope="col">الشحنة</th><th scope="col">التاريخ</th></tr></thead>
      <tbody>${(c.orders||[]).map((x)=>`<tr><td>${x.id ?? '—'}</td><td>${esc(x.product)}</td><td>${esc(x.status||'—')}</td><td>${x.code ? trackingCopyHtml(x.code) : esc(x.shipStatus||'—')}</td><td>${esc(String(x.day||'').slice(0,10))}</td></tr>`).join('')}</tbody></table></div>`;
    } catch (e) {
      const body = $('#phone-profile-body');
      if (body) body.innerHTML = `<div class="history-empty">تعذر تحميل ملف الهاتف: ${esc(e.message)}</div>`;
    }
  }));
  // أسهم اليمين/اليسار تمرّر جدول الطلبيات وحده، بلا تحريك الصفحة،
  // ولا تتدخل أثناء الكتابة أو اختيار من قائمة أو فتح نافذة/درج.
  if (!document.documentElement.dataset.ordersArrowScroll) {
    document.documentElement.dataset.ordersArrowScroll = '1';
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target;
      if (t?.closest?.('input, select, textarea, [contenteditable="true"], .modal, .drawer')) return;
      if (document.querySelector('.modal-scrim, .drawer-scrim')) return;
      const scroller = document.querySelector('.orders-table-card .orders-scroll');
      if (!scroller || !scroller.getClientRects().length) return;
      if (scroller.scrollWidth <= scroller.clientWidth + 1) return;
      e.preventDefault();
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      scroller.scrollBy({ left: e.key === 'ArrowRight' ? 260 : -260, behavior: reduce ? 'auto' : 'smooth' });
    });
  }
  document.querySelectorAll('.quick-status').forEach((el) => el.addEventListener('click', async () => {
    const ids = visibleSelectedIds();
    if (!ids.length) return;
    if (ids.length === 1) {
      const id = ids[0];
      const order = state.orders.find((o) => o.id === id);
      if (!order || (canonicalStatus(order.status) || '') === el.dataset.status) return;
      if (el.dataset.status === 'ملغاة' && !await confirmPopup('إلغاء هذه الطلبية؟')) return;
      patch(id, { status: el.dataset.status }, { el, anchor: statusAnchorFor(id, el) });
      return;
    }
    if (el.dataset.status === 'ملغاة' && !await confirmPopup(`إلغاء ${ids.length} طلبية محددة؟`)) return;
    const anchor = statusAnchorFor(ids[0], el);
    el.disabled = true; el.setAttribute('aria-busy', 'true');
    try {
      const r = await api('/api/orders/bulk-status', { method: 'POST', body: { orderIds: ids, status: el.dataset.status } });
      ids.forEach((id) => {
        const o = state.orders.find((x) => x.id === id);
        if (o) o.status = el.dataset.status;
        state.selected.delete(id);
      });
      toast(L(`تم تحديث حالة ${r.count ?? ids.length} طلبية في قاعدة البيانات`, `${r.count ?? ids.length} orders status updated in the database`));
      renderNav(); render({ anchor });
    } catch (e) {
      if (el.isConnected) { el.disabled = false; el.removeAttribute('aria-busy'); }
      toast(e.message, true);
    }
  }));
  document.querySelectorAll('.calls-sel').forEach((el) => el.addEventListener('change', () => patch(Number(el.dataset.id), { calls: el.value }, { el })));
  document.querySelectorAll('.notes-inp').forEach((el) => el.addEventListener('change', () => {
    const order = state.orders.find((o) => o.id === Number(el.dataset.id));
    // variant القديم قد يكون مشتقًا من الملاحظات: يُحفظ في عموده قبل استبدالها بمنتج الشركة
    patch(Number(el.dataset.id), { notes: el.value, ...(order && !order.variant && orderVariant(order) ? { variant: orderVariant(order) } : {}) }, { el });
  }));
  document.querySelectorAll('.order-free-notes').forEach((el) => el.addEventListener('change', () => {
    const order = state.orders.find((o) => o.id === Number(el.dataset.id));
    if (order && (order.order_notes || '') === el.value) return;
    patch(Number(el.dataset.id), { order_notes: el.value }, { el });
  }));
  document.querySelectorAll('.qty-inp').forEach((el) => el.addEventListener('change', () => patch(Number(el.dataset.id), { quantity: Number(el.value) || 1 }, { el })));
  // خانة price هي سعر المنتج وحده؛ total المحفوظ = price + delevery
  document.querySelectorAll('.price-inp').forEach((el) => el.addEventListener('change', () => {
    const shipping = el.dataset.shipping === '' ? null : Number(el.dataset.shipping);
    const product = Math.max(0, Number(el.value) || 0);
    patch(Number(el.dataset.id), { price: product, delevery: shipping, total: shipping === null ? product : product + shipping }, { el });
  }));
  document.querySelectorAll('.zone-edit-btn').forEach((el) => el.addEventListener('click', () => openZoneEditModal(Number(el.dataset.id), patch, el.dataset.kind)));
  // التحديد يُحدَّث في المكان نفسه بلا إعادة رسم: إعادة الرسم كانت تعيد
  // بناء الجدول وتغيّر ارتفاع الشريط فتقفز الصفحة ويضيع موضع المستخدم.
  // إجراءات المحددة داخل أول شريط حالة موجودة دائمًا في DOM مخفية، وعند ظهورها/اختفائها
  // نعوّض فرق موضع مربع التحديد نفسه مرة واحدة فلا يتحرك من مكانه.
  const updateSelectionUI = (anchor) => {
    const selectedIds = visibleSelectedIds();
    const beforeTop = anchor?.getBoundingClientRect().top;
    document.querySelectorAll('.orders-table-card .sel').forEach((box) => {
      const on = state.selected.has(Number(box.dataset.id));
      box.checked = on;
      const row = box.closest('tr, .order-card');
      row?.classList.toggle('dorvilo-row-selected', on);
    });
    const visibleIds = [...new Set([...document.querySelectorAll('.orders-table-card .sel')].map((el) => Number(el.dataset.id)))];
    document.querySelectorAll('.sel-all').forEach((box) => {
      box.checked = visibleIds.length > 0 && visibleIds.every((id) => state.selected.has(id));
      box.indeterminate = !box.checked && visibleIds.some((id) => state.selected.has(id));
    });
    const bulk = $('#bulk-actions');
    if (bulk) {
      bulk.classList.toggle('is-visible', !!selectedIds.length);
      bulk.setAttribute('aria-hidden', String(!selectedIds.length));
      bulk.querySelectorAll('button').forEach((b) => { b.tabIndex = selectedIds.length ? 0 : -1; });
    }
    document.querySelectorAll('#order-status-bar .bulk-inline-btn').forEach((b) => {
      b.disabled = !selectedIds.length;
      b.tabIndex = selectedIds.length ? 0 : -1;
    });
    document.querySelectorAll('.bulk-selected-count').forEach((el) => { el.textContent = selectedIds.length; });
    const statusBar = $('#order-status-bar');
    if (statusBar) {
      const ids = selectedIds;
      const one = ids.length === 1 ? state.orders.find((o) => o.id === ids[0]) : null;
      statusBar.classList.toggle('is-active', !!ids.length);
      statusBar.classList.toggle('is-single', ids.length === 1);
      const current = one ? (canonicalStatus(one.status) || '') : null;
      statusBar.querySelectorAll('.quick-status').forEach((btn) => {
        const active = current !== null && btn.dataset.status === current;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.disabled = !ids.length || !canConfirm();
      });
      const vdel = statusBar.querySelector('.virtual-delete-chip');
      if (vdel) { vdel.dataset.id = one?.id ?? ''; vdel.dataset.hidden = one?.hidden_from_table ? '1' : '0'; vdel.disabled = !ids.length; }
    }
    if (anchor && beforeTop !== undefined) {
      const delta = anchor.getBoundingClientRect().top - beforeTop;
      if (delta) window.scrollBy(0, delta);
    }
  };
  document.querySelectorAll('.sel').forEach((el) => el.addEventListener('change', () => {
    const id = Number(el.dataset.id);
    el.checked ? state.selected.add(id) : state.selected.delete(id);
    updateSelectionUI(el);
  }));
  document.querySelectorAll('.detail-btn').forEach((el) => el.addEventListener('click', () => openOrderDetail(Number(el.dataset.id), el)));
  document.querySelectorAll('.ship-btn').forEach((el) => el.addEventListener('click', () => openShipModal([Number(el.dataset.id)])));
  const uniqueVisible = [...new Set([...document.querySelectorAll('.orders-table-card .sel')].map((el) => Number(el.dataset.id)))];
  document.querySelectorAll('.sel-all').forEach((box) => {
    box.checked = uniqueVisible.length > 0 && uniqueVisible.every((id) => state.selected.has(id));
    box.indeterminate = !box.checked && uniqueVisible.some((id) => state.selected.has(id));
    box.addEventListener('change', (e) => {
      uniqueVisible.forEach((id) => { e.target.checked ? state.selected.add(id) : state.selected.delete(id); });
      updateSelectionUI(e.target);
    });
  });
  document.querySelectorAll('.bulk-ship-btn').forEach((btn) => btn.addEventListener('click', async () => {
    const ids = visibleSelectedIds();
    if (!ids.length) return;
    if (await confirmPopup(L(`رفع ${ids.length} طلبية إلى شركة التوصيل؟`, `Upload ${ids.length} orders to the delivery company?`), en)) openShipModal(ids);
  }));
  document.querySelectorAll('.hide-btn').forEach((el) => el.addEventListener('click', async () => {
    const inStatusBar = !!el.closest('#order-status-bar');
    const selectedIds = visibleSelectedIds();
    const ids = inStatusBar && selectedIds.length ? selectedIds
      : [Number(el.dataset.id)].filter((id) => visibleOrderIds().includes(id));
    if (!ids.length) return;
    const unhide = !inStatusBar && el.dataset.hidden === '1';
    if (!await confirmPopup(unhide
      ? L('إظهار هذه الطلبية في جدول الطلبات من جديد؟', 'Show this order in the orders table again?')
      : L(`حذف افتراضي: إخفاء ${ids.length} طلبية من جدول الطلبات فقط؟ لن تُحذف من قاعدة البيانات، ولن تتغير حالتها، وستبقى محسوبة في الإحصائيات، ولن تعود عند تحديث الصفحة.`, `Virtual delete: hide ${ids.length} orders from the orders table only? They will not be deleted from the database, their status will not change, they will stay in statistics, and they will not return on refresh.`), en)) return;
    el.disabled = true; el.setAttribute('aria-busy', 'true');
    try { await api('/api/orders/bulk-hide', { method: 'POST', body: { orderIds: ids, hidden: !unhide } });
      ids.forEach((id) => state.selected.delete(id));
      toast(unhide ? L('تم إظهار الطلبية في الجدول', 'Order shown in the table') : L(`تم حذف ${ids.length} طلبية افتراضيًا من الجدول دون حذفها فعليًا`, `${ids.length} orders hidden from the table without actual deletion`));
      await refresh();
    } catch (e) { toast(e.message, true); if (el.isConnected) { el.disabled = false; el.removeAttribute('aria-busy'); } }
  }));
  // تصدير الطلبيات خيار في شريط الحالات لا حالة: ينزّل المحددة فقط
  // عبر الخادم (عامل التأكيد طلبياته فقط)، وباهت بلا تحديد.
  document.querySelectorAll('.export-selected-btn').forEach((btn) => btn.addEventListener('click', async () => {
    const ids = visibleSelectedIds();
    if (!ids.length || btn.disabled) return;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch('/api/export/csv', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `خطأ الخادم (${res.status})`);
      }
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'orders-selected.csv';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(L(`تم تصدير ${ids.length} طلبية محددة فقط`, `Exported ${ids.length} selected orders only`));
    } catch (e) { toast(e.message, true); }
    finally { if (btn.isConnected) { btn.disabled = !visibleSelectedIds().length; btn.removeAttribute('aria-busy'); } }
  }));
  // الحذف النهائي جماعي فقط؛ لا أيقونة حذف عند كل طلبية.
  document.querySelectorAll('.bulk-delete-btn').forEach((btn) => btn.addEventListener('click', async () => {
    const ids = visibleSelectedIds();
    if (!ids.length) return;
    if (!await confirmPopup(L(`حذف ${ids.length} طلبية نهائيًا من قاعدة البيانات؟ لن تعود عند سحب الشيت، ولا يمكن التراجع.`, `Delete ${ids.length} orders permanently from the database? They will not return on sheet sync, and this cannot be undone.`), en)) return;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    try { const r = await api('/api/orders/bulk-delete', { method: 'POST', body: { orderIds: ids } });
      state.selected.clear();
      toast(L(`تم حذف ${r.count} طلبية نهائيًا من قاعدة البيانات`, `${r.count} orders permanently deleted from the database`));
      await refresh();
    } catch (e) { toast(e.message, true); if (btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
  }));
}

// ---------- تفاصيل الطلب ودورة الحياة ----------
async function openOrderDetail(id, opener = document.activeElement) {
  const localOrder = state.orders.find((x) => x.id === id) || { id };
  const root = $('#modal-root');
  // يظهر الدرج فورًا فوق الصفحة بهيكل محجوز، ثم تُملأ بياناته في مكانه:
  // لا انتظار صامت ولا إزاحة للجدول ولا سكرول غريب.
  root.innerHTML = `<div class="drawer-scrim" id="drawer-scrim" aria-hidden="true"></div>
    <aside class="drawer order-history-drawer" role="dialog" aria-modal="true" aria-label="هيستوري الطلبية ${id}">
      <div class="history-head"><div><h2>هيستوري الطلبية #${id}</h2>
        <div class="cell-sub">${esc(localOrder.customer_name || '')}${localOrder.product ? ' · ' + esc(localOrder.product) : ''}</div></div>
        <button type="button" class="icon-btn" id="drawer-close" aria-label="إغلاق">✕</button></div>
      <div id="order-history-body" aria-live="polite">
        <div class="history-skeleton" aria-label="جارٍ تحميل الهيستوري">
          <div class="skl"></div><div class="skl"></div><div class="skl"></div><div class="skl"></div>
        </div>
      </div>
    </aside>`;
  let closed = false;
  const onKey = (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    const drawer = root.querySelector('.drawer');
    if (!drawer) return;
    const focusable = [...drawer.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled && el.getClientRects().length);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus({ preventScroll: true }); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus({ preventScroll: true }); }
  };
  const close = () => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey);
    root.innerHTML = '';
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    if (pendingSilentRefresh) { pendingSilentRefresh = false; renderNav(); render(); }
  };
  document.addEventListener('keydown', onKey);
  $('#drawer-close').addEventListener('click', close);
  $('#drawer-scrim').addEventListener('click', close);
  $('#drawer-close').focus({ preventScroll: true });

  const fmtDate = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('ar-LY-u-nu-latn');
  };
  const textOf = (v) => {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'object') return v.name || v.code || JSON.stringify(v);
    return String(v);
  };
  const item = (label, value) => value === null || value === undefined || value === ''
    ? '' : `<div class="history-item"><span>${esc(label)}</span><b>${esc(textOf(value))}</b></div>`;
  const itemHtml = (label, html) => !html ? '' : `<div class="history-item"><span>${esc(label)}</span><b>${html}</b></div>`;
  const section = (title, body) => body
    ? `<section class="history-section"><h3>${esc(title)}</h3>${body}</section>` : '';
  const grid = (items) => {
    const body = items.filter(Boolean).join('');
    return body ? `<div class="history-grid">${body}</div>` : '';
  };
  const eventCard = ({ title, source, change, note, meta }) => `<div class="history-event">
      <div class="history-event-title"><b>${esc(title)}</b><span class="history-source">${esc(source)}</span></div>
      ${change ? `<div class="history-change">${esc(change)}</div>` : ''}
      ${note ? `<div class="history-change">${esc(note)}</div>` : ''}
      ${meta ? `<div class="history-meta">${esc(meta)}</div>` : ''}
    </div>`;

  try {
    const data = await api(`/api/orders/${id}/events`);
    if (closed) return;
    const o = data.order || localOrder;
    const events = data.events || [];
    const audit = data.audit || [];
    const tasks = data.tasks || [];
    const shipment = data.shipment || null;
    const company = data.companyShipment || null;
    const detail = data.companyDetail || data.shipmentRaw || {};
    const companyHistory = data.companyHistory || [];
    const webhook = data.webhookNotes || null;
    const payouts = data.payoutShipments || [];
    const pp = orderPriceParts(o);
    const chosen = chosenCatalogVariant(o);
    const phone = displayPhone(o.phone);
    let sheetCells = [];
    try { const parsed = JSON.parse(o.sheet_data || '[]'); if (Array.isArray(parsed)) sheetCells = parsed.map((x) => String(x ?? '').trim()).filter(Boolean); } catch { /* صف شيت غير صالح */ }
    const assignment = isAdmin() ? (() => {
      const w = (state.workers || []).find((x) => Number(x.id) === Number(o.assigned_to_id));
      const src = { 'round-robin': 'توزيع دوري', product: 'منتج مخصص', manual: 'يدوي',
        'redistributed-round-robin': 'إعادة قسمة دورية بعد تعطيل عامل',
        'redistributed-product': 'إعادة قسمة لعامل المنتج بعد تعطيل عامل',
        'conf-004-attribution': 'نسبة CONF-004', 'conf-004-delivered-20261226': 'كل المسلمة باسم CONF-004', 'adm-001-delivered-20261226': 'كل المسلمة باسم ADM-001', 'confirmed-from-20261205-conf-004': 'مؤكدة من 2026-12-05 باسم CONF-004', 'confirmed-before-20261205-adm-001': 'مؤكدة قبل 2026-12-05 باسم ADM-001' }[o.assignment_source] || o.assignment_source || '';
      return item('العامل المسندة إليه', w
        ? `${personDisplayName(w)} (${personCode(w)})${w.active ? '' : ' · معطّل'}${src ? ' · ' + src : ''}${o.assigned_at ? ' · ' + fmtDate(o.assigned_at) : ''}`
        : 'غير مسندة — لا عامل تأكيد نشط');
    })() : '';

    const summary = grid([
      item('الزبون', o.customer_name), itemHtml('الهاتف', phoneCopyHtml(phone)),
      item('المنتج', o.product), item('الكمية', o.quantity),
      item('المتغير في الشيت', o.variant), item('المتغير المختار', chosen?.variant?.variant_name || ''),
      item('SKU المختار/المرفوع', chosen?.variant?.sku || shipment?.sku || company?.sku || ''),
      item('المنطقة', o.wilaya || o.commune), item('المنطقة الفرعية', o.subzone_name || (o.wilaya ? o.commune : '')),
      item('تاريخ الطلبية', [o.date_raw, o.day].filter(Boolean).join(' · ')),
      item('حالة التأكيد الحالية', canonicalStatus(o.status) || 'بدون حالة'),
      item('حالة الشيت L', o.sheet_status || '—'),
      item('عدد الاتصالات الحالي', o.calls || '—'),
      item('سعر المنتج', pp.product === null ? '—' : fmt(pp.product)),
      item('سعر الشحن', pp.shipping === null ? '—' : fmt(pp.shipping)),
      item('المجموع للعميل', fmt(pp.total)),
      item('المصدر', ({ sheet: 'Google Sheet', channel: 'قناة بيع', csv: 'استيراد CSV', manual: 'إدخال يدوي' }[o.source] || o.source || '')),
      item('قناة البيع', o.channel_name), item('صف الشيت', o.sheet_row),
      item('مخفية من الجدول', o.hidden_from_table ? 'نعم — حذف افتراضي فقط' : 'لا'),
      item('أُلغيت في', o.cancelled_at ? fmtDate(o.cancelled_at) : ''),
      item('أُنشئت في قاعدة البيانات', fmtDate(o.created_at)),
      item('آخر تحديث في قاعدة البيانات', fmtDate(o.updated_at)),
      assignment,
      isAdmin() && o.worked_at ? item('آخر عمل عليها', fmtDate(o.worked_at)) : '',
      isAdmin() && o.confirmed_at ? item('وقت التأكيد المسجل', fmtDate(o.confirmed_at)) : '',
    ]);
    const notes = [
      o.order_notes ? `<div class="history-note"><b>ملاحظة مكتوبة:</b> ${esc(o.order_notes)}</div>` : '',
      o.sheet_notes ? `<div class="history-note"><b>ملاحظات الشيت:</b> ${esc(o.sheet_notes)}</div>` : '',
      o.notes ? `<div class="history-note"><b>اختيار المنتج/المتغير:</b> ${esc(o.notes)}</div>` : '',
      sheetCells.length ? `<div class="history-note"><b>خلايا صف الشيت المحفوظة:</b> ${esc(sheetCells.join(' · '))}</div>` : '',
    ].filter(Boolean).join('<div style="height:8px"></div>');

    const dbTimeline = events.length ? `<div class="history-timeline">${events.map((e) => eventCard({
      title: eventLabel(e),
      source: sourceLabel(e.source),
      change: [e.from_value, e.to_value].filter(Boolean).join(' ← '),
      note: e.note || '',
      meta: [fmtDate(e.created_at), e.actor_name || e.actor, e.actor_code].filter(Boolean).join(' · '),
    })).join('')}</div>` : '<div class="history-empty">لا أحداث محفوظة لهذه الطلبية في قاعدة البيانات بعد.</div>';

    const auditTimeline = audit.length ? `<div class="history-timeline">${audit.map((a) => eventCard({
      title: a.action,
      source: 'سجل التدقيق',
      change: a.details || '',
      meta: [fmtDate(a.created_at), a.actor_name || a.actor, a.actor_code, a.role].filter(Boolean).join(' · '),
    })).join('')}</div>` : '';

    const taskTimeline = tasks.length ? `<div class="history-timeline">${tasks.map((t) => eventCard({
      title: t.title || t.type || 'مهمة متابعة',
      source: t.status || 'مهمة',
      change: t.note || '',
      meta: [t.type, t.due_at ? 'الاستحقاق: ' + fmtDate(t.due_at) : '',
        t.assignee_name, t.created_by ? 'أنشأها: ' + t.created_by : '',
        'أُنشئت: ' + fmtDate(t.created_at), t.done_at ? 'أُنجزت: ' + fmtDate(t.done_at) : ''].filter(Boolean).join(' · '),
    })).join('')}</div>` : '';

    const branch = textOf(detail.branch);
    const originBranch = textOf(detail.originBranch);
    const shipmentGrid = (shipment || company) ? grid([
      itemHtml('كود التتبع', trackingCopyHtml(shipment?.code || company?.code)),
      item('مرجع المنصة', shipment?.ref_number || company?.ref_number || `ORD-${id}`),
      item('حالة الشركة الحالية', company?.status_name || shipment?.status_name || textOf(detail.status)),
      item('كود حالة الشركة', company?.status_code || shipment?.status_code || detail.status?.code),
      item('الفرع الحالي', branch), item('فرع المنشأ', originBranch),
      item('الخدمة', company?.service_name || textOf(detail.service)),
      item('المنطقة عند الشركة', company?.recipient_zone || textOf(detail.recipientZone)),
      item('الفرعية عند الشركة', company?.recipient_subzone || textOf(detail.recipientSubzone)),
      item('عنوان المستلم', company?.recipient_address || detail.recipientAddress),
      item('الوصف عند الشركة', company?.description || detail.description),
      item('اسم المنتج المرتبط', company?.sheet_product_name || shipment?.sheet_product_name),
      item('SKU عند الرفع', shipment?.sku || company?.sku),
      item('محاولات التوصيل', company?.attempts ?? detail.attempts),
      item('القطع', detail.piecesCount), item('قطع الإرجاع', detail.returnPiecesCount),
      item('الوزن', detail.weight), item('داخل المخزن', detail.inWarehouse === undefined ? '' : (detail.inWarehouse ? 'نعم' : 'لا')),
      item('حالة الإرجاع', textOf(detail.returnStatus)),
      item('أُنشئت عند الشركة', fmtDate(company?.company_created_at || detail.createdAt || shipment?.created_at)),
      item('آخر تحديث عند الشركة', fmtDate(company?.company_updated_at || detail.updatedAt || company?.updated_at)),
      item('تاريخ التسليم/الإرجاع', fmtDate(company?.delivered_or_returned_date || detail.deliveredOrReturnedDate || detail.deliveryDate)),
      item('ملاحظة المندوب/الشركة', company?.company_notes || detail.notes),
      item('ملاحظات إدارة الشركة', company?.company_admin_notes || detail.adminNotes),
      item('سبب الإرجاع/الإلغاء عند الشركة', (company?.cancellation_reason_id ?? detail.cancellationReasonId) != null
        ? `رقم ${company?.cancellation_reason_id ?? detail.cancellationReasonId}` : ''),
      isAdmin() ? item('سعر الشحنة', company?.price ?? shipment?.price) : '',
      isAdmin() ? item('المحصّل', company?.collected_amount ?? shipment?.collected_amount) : '',
      isAdmin() ? item('المستحق customerDue', company?.customer_due) : '',
      isAdmin() ? item('كل رسوم الشركة المستحقة', company?.all_due_fees) : '',
      isAdmin() ? item('رسوم التوصيل', company?.delivery_fees ?? shipment?.shipping_fee) : '',
      isAdmin() ? item('رسوم الإرجاع', company?.return_fees) : '',
      isAdmin() ? item('مدفوعة للعميل', company?.paid_to_customer === undefined ? '' : (company.paid_to_customer ? 'نعم' : 'لا')) : '',
    ]) + (safeTrackingHref(shipment?.tracking_url || company?.tracking_url || detail.trackingUrl)
      ? `<p style="margin:10px 0 0"><a href="${esc(safeTrackingHref(shipment?.tracking_url || company?.tracking_url || detail.trackingUrl))}" target="_blank" rel="noopener">فتح رابط التتبع عند شركة التوصيل</a></p>` : '')
      : '<div class="history-empty">لم تُرفع هذه الطلبية لشركة التوصيل بعد، فلا شحنة ولا هيستوري شركة لها حتى الآن.</div>';

    const historyHasBranch = companyHistory.some((h) => textOf(h.raw?.branch) || textOf(h.raw?.originBranch));
    const companyTimeline = companyHistory.length ? `<div class="history-timeline">${companyHistory.map((h) => {
      const raw = h.raw || {};
      const hBranch = textOf(raw.branch);
      const hOrigin = textOf(raw.originBranch);
      return eventCard({
        title: h.status_name || textOf(raw.status) || h.status_code || 'حالة شركة توصيل',
        source: h.status_code || raw.status?.code || 'شركة التوصيل',
        change: [hBranch ? 'الفرع: ' + hBranch : '', hOrigin ? 'فرع المنشأ: ' + hOrigin : '',
          h.notes || raw.notes || '', h.admin_notes || raw.adminNotes || '',
          (h.cancellation_reason_id ?? raw.cancellationReasonId) != null
            ? 'سبب الإرجاع/الإلغاء: رقم ' + (h.cancellation_reason_id ?? raw.cancellationReasonId) : ''].filter(Boolean).join(' · '),
        meta: [h.company_created_at || raw.createdAt ? 'عند الشركة: ' + fmtDate(h.company_created_at || raw.createdAt) : '',
          h.company_updated_at || raw.updatedAt ? 'آخر تحديث: ' + fmtDate(h.company_updated_at || raw.updatedAt) : '',
          h.fetched_at ? 'حُفظ عندنا: ' + fmtDate(h.fetched_at) : ''].filter(Boolean).join(' · '),
      });
    }).join('')}</div>${historyHasBranch ? '' : '<div class="history-empty" style="margin-top:10px">هيستوري الشركة المحفوظ لا يحمل اسم الفرع لكل حركة؛ المعروض أعلاه هو الفرع الحالي وفرع المنشأ إن أرسلتهما الشركة في تفاصيل الشحنة، دون اختراع حركة فروع.</div>'}`
      : (shipment || company
        ? '<div class="history-empty">لا هيستوري شركة محفوظ لهذه الشحنة بعد في قاعدة البيانات.</div>' : '');

    const webhookBody = webhook ? grid([
      item('حالة Webhook', webhook.status_code),
      item('ملاحظة Webhook', webhook.company_notes),
      item('سبب الإرجاع/الإلغاء', webhook.cancellation_reason_id != null ? `رقم ${webhook.cancellation_reason_id}` : ''),
      item('وصل في', fmtDate(webhook.received_at)),
    ]) : '';

    const payoutTimeline = payouts.length ? `<div class="history-timeline">${payouts.map((x) => eventCard({
      title: `سحب مالي #${x.payout_id}`,
      source: x.link_source || 'سحب',
      change: [`المخصص لهذه الشحنة: ${fmt(x.amount)}`,
        x.shipment_amount != null ? `مستحق الشحنة: ${fmt(x.shipment_amount)}` : '',
        x.payout_amount != null ? `مبلغ السحب الكلي: ${fmt(x.payout_amount)}` : '',
        x.payout_reference ? 'المرجع: ' + x.payout_reference : ''].filter(Boolean).join(' · '),
      meta: [x.payout_date ? 'تاريخ السحب: ' + x.payout_date : '',
        x.linked_at ? 'رُبط في: ' + fmtDate(x.linked_at) : '',
        x.status_name || x.status_code].filter(Boolean).join(' · '),
    })).join('')}</div>` : '';

    $('#order-history-body').innerHTML = [
      section('الطلبية الآن', summary),
      section('الملاحظات والمصدر', notes),
      section('كل ما مرت به في قاعدة البيانات', dbTimeline),
      section('عمليات مسجلة في التدقيق', auditTimeline),
      section('مهام المتابعة المرتبطة', taskTimeline),
      section('الشحن ورفعه وحالته الحالية', shipmentGrid),
      section('هيستوري شركة التوصيل المحفوظ', companyTimeline),
      section('إشعار شركة التوصيل Webhook', webhookBody),
      section('السحبات المالية المرتبطة', payoutTimeline),
    ].join('');
  } catch (e) {
    if (!closed) $('#order-history-body').innerHTML =
      `<div class="history-empty">تعذر تحميل هيستوري الطلبية: ${esc(e.message)}</div>`;
  }
}
const eventLabel = (e) => ({ created: 'إنشاء الطلب', status: 'تغيير حالة التأكيد', calls: 'عدد الاتصالات', notes: 'اختيار المنتج/المتغير', order_notes: 'ملاحظة مكتوبة', quantity: 'تغيير الكمية', variant: 'تغيير المتغير', price: 'تغيير السعر', zone: 'تغيير المنطقة/الفرعية', assignment: 'إسناد/إعادة إسناد', shipment: 'رفع لشركة التوصيل', delivery_status: 'حالة التوصيل', hide: 'إخفاء من الجدول (حذف افتراضي)', unhide: 'إظهار في الجدول', dedupe: 'حذف نسخ مكررة' }[e.type] || e.type);
const sourceLabel = (s) => ({ sheet: 'Google Sheet', channel: 'قناة بيع', csv: 'استيراد CSV', manual: 'يدوي', bulk: 'تحديد جماعي', delivery: 'شركة التوصيل', webhook: 'Webhook الشركة', system: 'النظام', auto: 'تلقائي' }[s] || s || 'قاعدة البيانات');

// ---------- مودال عام ----------
let modalOnClose = null;
let modalOpener = null;
let modalTrapHandler = null;
function openModal(html, className = '') {
  const prev = modalOnClose; modalOnClose = null; prev?.();
  if (modalTrapHandler) { document.removeEventListener('keydown', modalTrapHandler); modalTrapHandler = null; }
  const active = document.activeElement;
  if (active && active !== document.body && !$('#modal-root').contains(active)) modalOpener = active;
  $('#modal-root').innerHTML = `<div class="modal-scrim" id="modal-scrim"><div class="modal ${className}" role="dialog" aria-modal="true" tabindex="-1">${html}</div></div>`;
  $('#modal-scrim').addEventListener('click', (e) => { if (e.target.id === 'modal-scrim') closeModal(); });
  const modal = $('#modal-root .modal');
  const heading = modal.querySelector('h2, h3');
  if (heading) {
    if (!heading.id) heading.id = 'modal-title';
    modal.setAttribute('aria-labelledby', heading.id);
  } else modal.setAttribute('aria-label', 'حوار');
  modalTrapHandler = (e) => {
    if (e.key !== 'Tab' || !document.contains(modal)) return;
    const focusable = [...modal.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled && el.getClientRects().length);
    if (!focusable.length) { e.preventDefault(); modal.focus({ preventScroll: true }); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
      e.preventDefault(); last.focus({ preventScroll: true });
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus({ preventScroll: true });
    }
  };
  document.addEventListener('keydown', modalTrapHandler);
  // تركيز أول خانة على الشاشات ذات المؤشر الدقيق فقط؛ على الهاتف
  // التركيز على الحوار نفسه فلا تفتح لوحة المفاتيح من تلقائها.
  if (window.matchMedia('(pointer: fine)').matches) {
    const firstField = modal.querySelector('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)');
    const firstBtn = modal.querySelector('.modal-foot .btn:not(:disabled), button:not(:disabled), a[href]');
    (firstField || firstBtn || modal).focus({ preventScroll: true });
  } else modal.focus({ preventScroll: true });
}
function closeModal() {
  const cb = modalOnClose; modalOnClose = null;
  if (modalTrapHandler) { document.removeEventListener('keydown', modalTrapHandler); modalTrapHandler = null; }
  $('#modal-root').innerHTML = '';
  cb?.();
  if (pendingSilentRefresh) { pendingSilentRefresh = false; renderNav(); render(); }
  if (modalOpener && document.contains(modalOpener)) modalOpener.focus({ preventScroll: true });
  modalOpener = null;
}
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-close-modal]')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#modal-root #modal-scrim')) closeModal();
  const study = $('#study-modal');
  if (study && !study.hidden) study.hidden = true;
});
// نوافذ استقبال المدير: قالب KORVEX واتجاه اللغة وتركيز الإغلاق؛
// دور الحوار وحبس التركيز وإرجاعه في openModal العام لكل النوافذ.
function enhanceAdminModal(label) {
  const modal = $('#modal-root .modal');
  if (!modal) return;
  modal.classList.add('dorvilo-admin-modal');
  if (document.body.classList.contains('dorvilo-admin')) {
    modal.setAttribute('dir', adminEnDash() ? 'ltr' : 'rtl');
    modal.setAttribute('lang', adminEnDash() ? 'en' : 'ar');
  }
  if (label) { modal.removeAttribute('aria-labelledby'); modal.setAttribute('aria-label', label); }
  modal.querySelector('.modal-foot .btn')?.focus({ preventScroll: true });
}

// ---------- اختيار خدمة/منطقة/فرعية (مشترك) ----------
function zonePickerHtml(prefix) {
  return `<label>خدمة الشحن<select id="${prefix}-service"><option value="">جارٍ التحميل…</option></select></label>
    <div class="form-grid">
      <label>المنطقة<select id="${prefix}-zone"><option value="">جارٍ تحميل المناطق…</option></select></label>
      <label>المنطقة الفرعية<select id="${prefix}-subzone"><option value="">اختر المنطقة أولًا</option></select></label>
    </div>`;
}
async function bindZonePicker(prefix) {
  const service = $(`#${prefix}-service`), zone = $(`#${prefix}-zone`), subzone = $(`#${prefix}-subzone`);
  const fill = (sel, items, placeholder) => {
    sel.innerHTML = `<option value="">${placeholder}</option>` + items.map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
  };
  try {
    service.innerHTML = '<option value="1">شحن عادى</option>';
    if (!window._zonesCache?.length) {
      const [allZ, pricedZ] = await Promise.all([
        api('/api/delivery/zones?serviceId=1').then((r) => r.zones).catch(() => []),
        api('/api/delivery/zones?serviceId=1&priced=1').then((r) => r.zones).catch(() => []),
      ]);
      const pricedIds = new Set(pricedZ.map((z) => String(z.id)));
      window._zonesCache = allZ.map((z) => ({ ...z, name: pricedIds.has(String(z.id)) ? z.name + ' ✓' : z.name }))
        .sort((a, b) => (b.name.endsWith('✓') ? 1 : 0) - (a.name.endsWith('✓') ? 1 : 0));
    }
    fill(zone, window._zonesCache, 'اختر المنطقة');
  } catch (e) { zone.innerHTML = `<option value="">${esc(e.message)}</option>`; }
  service.addEventListener('change', async () => {
    fill(zone, [], 'جارٍ التحميل…'); fill(subzone, [], 'اختر المنطقة أولًا');
    if (!service.value) return;
    try { fill(zone, (await api(`/api/delivery/zones?serviceId=${service.value}`)).zones, 'اختر المنطقة'); }
    catch (e) { toast(e.message, true); }
  });
  zone.addEventListener('change', async () => {
    fill(subzone, [], 'جارٍ التحميل…');
    if (!zone.value) return;
    try { fill(subzone, (await api(`/api/delivery/subzones?zoneId=${zone.value}`)).subzones, 'اختر المنطقة الفرعية'); }
    catch (e) { toast(e.message, true); }
  });
  return () => ({
    serviceId: service.value, zoneId: zone.value, subzoneId: subzone.value,
    zoneName: zone.selectedOptions[0]?.textContent || '', subzoneName: subzone.selectedOptions[0]?.textContent || '',
  });
}

// ---------- تعديل المنطقة والمنطقة الفرعية ----------
async function openZoneEditModal(id, patch, kind = 'zone') {
  const o = state.orders.find((x) => x.id === id);
  openModal(`<h2>منطقة الطلب #${id}</h2>
    <div class="form-grid">
      <label>المنطقة<select id="ze-zone"><option value="">جارٍ تحميل المناطق…</option></select></label>
      <label>المنطقة الفرعية<select id="ze-subzone"><option value="">اختر المنطقة أولًا</option></select></label>
    </div>
    <div class="modal-foot"><button type="button" class="btn" id="ze-cancel">إلغاء</button>
    <button type="button" class="btn primary" id="ze-save">حفظ</button></div>`);
  const zoneSel = $('#ze-zone'), subSel = $('#ze-subzone');
  const fill = (sel, items, ph) => { sel.innerHTML = `<option value="">${ph}</option>` + items.map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join(''); };
  const loadSubs = async () => {
    fill(subSel, [], 'جارٍ التحميل…');
    if (!zoneSel.value) return;
    try {
      const subs = window._zonesCache?.find((z) => String(z.id) === String(zoneSel.value))?.subzones || (await api(`/api/delivery/subzones?zoneId=${zoneSel.value}`)).subzones;
      fill(subSel, subs, 'اختر المنطقة الفرعية');
      const cur = subs.find((x) => String(x.id) === String(o.subzone_id)) || subs.find((x) => x.name === o.subzone_name);
      if (cur) subSel.value = cur.id;
    } catch (e) { toast(e.message, true); }
  };
  try {
    if (!window._zonesCache?.length) {
      const [allZ, pricedZ] = await Promise.all([
        api('/api/delivery/zones?serviceId=1').then((r) => r.zones).catch(() => []),
        api('/api/delivery/zones?serviceId=1&priced=1').then((r) => r.zones).catch(() => []),
      ]);
      const pricedIds = new Set(pricedZ.map((z) => String(z.id)));
      window._zonesCache = allZ.map((z) => ({ ...z, name: pricedIds.has(String(z.id)) ? z.name + ' ✓' : z.name }))
        .sort((a, b) => (b.name.endsWith('✓') ? 1 : 0) - (a.name.endsWith('✓') ? 1 : 0));
    }
    fill(zoneSel, window._zonesCache, 'اختر المنطقة');
    const cur = window._zonesCache.find((z) => String(z.id) === String(o.zone_id))
      || window._zonesCache.find((z) => z.name.replace(/ ✓$/, '') === (o.wilaya || o.commune));
    if (cur) { zoneSel.value = cur.id; await loadSubs(); }
  } catch (e) { toast(e.message, true); }
  zoneSel.addEventListener('change', loadSubs);
  $('#ze-cancel').addEventListener('click', closeModal);
  $('#ze-save').addEventListener('click', async (e) => {
    if (!zoneSel.value || !subSel.value) return toast('اختر المنطقة والمنطقة الفرعية', true);
    const saveBtn = e.currentTarget, cancelBtn = $('#ze-cancel');
    saveBtn.disabled = true; saveBtn.textContent = 'جارٍ الحفظ…'; if (cancelBtn) cancelBtn.disabled = true;
    const ok = await patch(id, {
      wilaya: zoneSel.selectedOptions[0].textContent.replace(/ ✓$/, ''),
      commune: subSel.selectedOptions[0].textContent.replace(/ ✓$/, ''),
      subzone_name: subSel.selectedOptions[0].textContent.replace(/ ✓$/, ''),
      zone_id: Number(zoneSel.value), subzone_id: Number(subSel.value),
    });
    if (ok) closeModal();
    else if (saveBtn.isConnected) { saveBtn.disabled = false; saveBtn.textContent = 'حفظ'; if (cancelBtn) cancelBtn.disabled = false; }
  });
}

// ---------- رفع لشركة التوصيل: تأكيد فقط ----------
async function openShipModal(orderIds) {
  const orders = state.orders.filter((o) => orderIds.includes(o.id));
  orders.forEach((o) => {
    const z = window._zonesCache?.find((x) => String(x.id) === String(o.zone_id))
      || window._zonesCache?.find((x) => x.name.replace(/ ✓$/, '').trim() === String(o.wilaya || o.commune || '').trim());
    if (z) { o.zone_id = z.id; const sub = z.subzones?.find((x) => String(x.id) === String(o.subzone_id))
      || z.subzones?.find((x) => x.name.trim() === String(o.subzone_name || o.commune || '').trim());
      if (sub) { o.subzone_id = sub.id; o.subzone_name = sub.name; } }
  });
  const missing = orders.filter((o) => !o.zone_id || !o.subzone_id || orderPriceParts(o).shipping === null);
  // المختار صراحة في خانة «المنتج» وحده: يُعرض باسمه التفصيلي من قاعدة
  // بياناتنا (منتج الشيت — المتغير) ليتأكد قبل الرفع أن معرفه SKU هو
  // الصحيح. خانة فارغة تعني لا اختيار، ولو عُرف مقاس الشيت.
  const chosenProductOf = (o) => {
    // اختيار صريح بمعرف SKU وحده: variant:… أو SKU … أو اسم متغير
    // مسجل حرفيًا. مقاس الشيت أو وصف قديم لا يكفي للرفع.
    const chosen = String(o.notes || '').trim();
    if (!chosen) return '';
    const idMatch = chosen.match(/^variant:(\d+)$/i);
    const skuMatch = chosen.match(/^(?:SKU\s*)?(\d+)$/i);
    for (const pr of state.catalog || []) {
      const v = (pr.variants || []).find((y) => (idMatch && String(y.id) === idMatch[1])
        || (skuMatch && String(y.sku) === skuMatch[1])
        || String(y.variant_name || '').trim() === chosen);
      if (v) return v.variant_name ? `${pr.sheet_name} — ${v.variant_name}` : pr.sheet_name;
    }
    return '';
  };
  const noProduct = orders.filter((o) => !chosenProductOf(o));
  openModal(`<h2>تأكيد الرفع لشركة التوصيل 🚚</h2>
    <div class="info-banner">${orders.map((o) => { const pp = orderPriceParts(o);
      return `#${o.id} ${esc(o.customer_name)} — المنتج المختار: <b>${esc(chosenProductOf(o)) || '—'}</b> — ${esc(o.wilaya || o.commune)} / ${esc(o.subzone_name || o.commune || '؟')} — سعر المنتج: <b>${pp.product === null ? '—' : fmt(pp.product)}</b> · شحن: ${pp.shipping === null ? '—' : fmt(pp.shipping)} · المجموع: ${fmt(pp.total)}`; }).join('<br>')}
    <br>يُرسل لشركة التوصيل سعر المنتج فقط، وسعر الشحن يُضاف افتراضيًا من الشركة.</div>
    ${missing.length ? `<div class="info-banner" style="color:#b91c1c">⚠️ ${missing.length} طلب بلا منطقة/منطقة فرعية محددة أو بلا سعر شحن معروف — حدّدها أولًا بزر تعديل في جدول الطلبات.</div>` : ''}
    ${noProduct.length ? `<div class="info-banner" style="color:#b91c1c">⚠️ ${noProduct.length} طلب بلا متغير مختار بمعرف SKU في خانة «المنتج» — اختر المتغير بمعرفه أولًا في جدول الطلبات، فالمتغير يُحدَّد بمعرفه وحده ويُحفظ مع كود التتبع عند الرفع.</div>` : ''}
    <div class="modal-foot"><button type="button" class="btn" id="ship-cancel">إلغاء</button>
    <button type="button" class="btn green" id="ship-go" ${missing.length || noProduct.length ? 'disabled' : ''}>تأكيد الرفع 🚚</button></div>`);
  $('#ship-cancel').addEventListener('click', closeModal);
  $('#ship-go').addEventListener('click', async () => {
    const goBtn = $('#ship-go'), cancelBtn = $('#ship-cancel');
    goBtn.disabled = true; goBtn.textContent = 'جارٍ الرفع…'; if (cancelBtn) cancelBtn.disabled = true;
    try {
      if (orderIds.length === 1) {
        const r = await api(`/api/orders/${orderIds[0]}/ship`, { method: 'POST', body: { productName: orders[0]?.notes } });
        state.selected.delete(orderIds[0]);
        toast(`رُفع الطلب، كود الشحنة: ${r.shipment.code}`);
      } else {
        const r = await api('/api/orders/ship-bulk', { method: 'POST', body: { orderIds } });
        const ok = r.results.filter((x) => x.ok).length;
        r.results.filter((x) => x.ok).forEach((x) => state.selected.delete(x.orderId));
        toast(`رُفع ${ok} من ${r.results.length}` + (ok < r.results.length ? ' — راجع الأخطاء في الشحنات' : ''), ok < r.results.length);
        r.results.filter((x) => !x.ok).forEach((x) => toast(`طلب ${x.orderId}: ${x.error}`, true));
      }
      closeModal(); await refresh();
    } catch (e) { toast(e.message, true);
      if (goBtn.isConnected) { goBtn.disabled = false; goBtn.textContent = 'تأكيد الرفع 🚚'; if (cancelBtn) cancelBtn.disabled = false; } }
  });
}

// ---------- قسم «المنتجات»: اسم الشيت + كل متغير باسمه ومعرفه وسعر شرائه ----------
// التجميع على مستوى المنتج عبر كل معرفات متغيراته: مثال 4 متغيرات، كل متغير
// 4 مسلّمة و3 مرتجعة، فيظهر المنتج 16 مسلّمة و12 مرتجعًا، وتفصيل كل متغير تحتها.
// كل متغير له اسمه ومعرفه وسعر شرائه ومخزونه الخاص، وكل شيء محفوظ في
// قاعدة البيانات. الاسم والمعرف يظهران هنا وفي المخزون بطلب ميلود.
let editingCatalogId = null;
let focusCatalogVariantId = null;
let catalogDraftVariantCount = null;
let catalogDraftCampaignCount = null;
const catalogDeletedVariantIds = new Set();
function resetCatalogDraftRows() {
  catalogDraftVariantCount = null; catalogDraftCampaignCount = null;
  catalogDeletedVariantIds.clear();
}
function catalogVariantRow(v = {}) {
  return `<div class="catalog-variant-row" data-variant-id="${v.id || ''}">
    <label>اسم المتغير<input class="cv-name" value="${esc(v.variant_name || '')}" placeholder="مثال: أسود / XL"></label>
    <label>معرف SKU (productId)<input class="cv-sku" dir="ltr" inputmode="numeric" value="${esc(v.sku || '')}" placeholder="12345"></label>
    <label>سعر الشراء<input class="cv-purchase" type="number" min="0" step="0.01" value="${v.purchase_price ?? ''}" placeholder="العام" title="اتركه فارغًا ليأخذ سعر المنتج العام"></label>
    <button type="button" class="btn danger small cv-del" title="حذف هذا المتغير من النموذج">حذف</button>
  </div>`;
}
function catalogCampaignRow(name = '') {
  return `<div class="catalog-campaign-row">
    <label>كلمة مفتاحية في اسم الحملة في Ads Manager<input class="cc-name" dir="ltr" value="${esc(name)}" placeholder="مثال: Korat"></label>
    <button type="button" class="btn danger small cc-del" title="حذف هذه الحملة من النموذج">حذف</button>
  </div>`;
}
function renderProducts() {
  const catalog = state.catalog || [];
  const editing = catalog.find((pr) => pr.id === editingCatalogId);
  const baseVariantRows = editing?.variants?.length
    ? editing.variants.filter((v) => !catalogDeletedVariantIds.has(Number(v.id))) : [{}];
  if (catalogDraftVariantCount === null) catalogDraftVariantCount = baseVariantRows.length;
  const variantRows = [...baseVariantRows];
  while (variantRows.length < catalogDraftVariantCount) variantRows.push({});
  const baseCampaignRows = editing?.campaign_names?.length ? editing.campaign_names : [''];
  if (catalogDraftCampaignCount === null) catalogDraftCampaignCount = baseCampaignRows.length;
  const campaignRows = [...baseCampaignRows];
  while (campaignRows.length < catalogDraftCampaignCount) campaignRows.push('');
  $('#content').innerHTML = `<div class="grid two${isAdmin() ? ' dorvilo-page dorvilo-products' : ''}" style="align-items:start">
    ${isAdmin() ? `<form class="card" id="catalog-form"><h3>🏷️ ${editing ? 'تعديل منتج' : 'إضافة منتج'}</h3>
      <div class="catalog-product-row">
        <label>اسم المنتج في الشيت<input id="cat-sheet-name" list="cat-sheet-names" value="${esc(editing?.sheet_name || '')}" placeholder="مثال: جيلي رجالي أنيق" required></label>
        <label>سعر الشراء<input id="cat-purchase-price" type="number" min="0" step="0.01" value="${editing?.purchase_price ?? ''}" placeholder="—" title="سعر ثابت لكل متغير يُدخل مرة واحدة"></label>
      </div>
      <datalist id="cat-sheet-names">${(state.products || []).map((pn) => `<option value="${esc(pn)}">`).join('')}</datalist>
      <div id="cat-variants">${variantRows.map(catalogVariantRow).join('')}</div>
      <button type="button" class="btn outline full" id="cat-add-variant">+ إضافة متغير</button>
      <div id="cat-campaigns">${campaignRows.map(catalogCampaignRow).join('')}</div>
      <button type="button" class="btn outline full" id="cat-add-campaign">+ إضافة كلمة مفتاحية</button>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn primary" type="submit" style="flex:1">${editing ? 'حفظ التعديل' : '+ حفظ المنتج ومعرفاته'}</button>
        ${editing ? '<button type="button" class="btn" id="cat-cancel-edit">إلغاء التعديل</button>' : ''}
      </div></form>` : `<div class="card"><h3>🏷️ المنتجات</h3>
      <p class="muted">الإضافة والتعديل والحذف للمدير فقط. الإحصائيات مجمّعة على مستوى
      المنتج عبر كل متغيراته عند شركة التوصيل.</p></div>`}
    <div class="card"><h3>المنتجات المسجلة (${catalog.length})</h3>
      ${catalog.map((pr) => `<div class="order-card study-card catalog-card">
        <div class="study-head"><b>${esc(pr.sheet_name)}</b></div>
        ${(pr.variants || []).length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table class="catalog-table"><thead><tr>
          <th scope="col">المتغير</th><th scope="col">المعرف SKU</th><th scope="col">سعر الشراء</th><th scope="col">مرفوعة</th><th scope="col">مسلّمة</th><th scope="col">مرتجعة</th><th scope="col">قيد التوصيل</th><th scope="col">نسبة التوصيل</th><th scope="col">المستحق</th></tr></thead>
          <tbody>${pr.variants.map((v) => `<tr><td>${esc(v.variant_name || '—')}</td>
            <td dir="ltr">${esc(v.sku)}</td>
            <td>${v.effective_purchase_price === null || v.effective_purchase_price === undefined ? '—' : fmt(v.effective_purchase_price)}</td>
            <td>${v.stats?.uploaded || 0}</td><td><b>${v.stats?.delivered || 0}</b></td><td><b>${v.stats?.returned || 0}</b></td>
            <td>${v.stats?.inTransit || 0}</td>
            <td>${v.stats?.deliveryRate === null || v.stats?.deliveryRate === undefined ? '—' : v.stats.deliveryRate + '%'}</td>
            <td>${fmt(v.stats?.due || 0)}</td></tr>`).join('')}
          ${(pr.unassigned?.uploaded || 0) > 0 ? `<tr><td>غير مصنّف</td><td>—</td><td>—</td>
            <td>${pr.unassigned.uploaded}</td><td>${pr.unassigned.delivered}</td><td>${pr.unassigned.returned}</td>
            <td>${pr.unassigned.inTransit}</td><td>—</td><td>${fmt(pr.unassigned.due || 0)}</td></tr>` : ''}
          </tbody></table></div>` : '<p class="muted">لا متغيرات بعد — عدّل المنتج وأضف متغيراته</p>'}
        ${isAdmin() ? `<div class="study-actions">
          <button type="button" class="btn small" data-edit-catalog="${pr.id}">تعديل</button>
          <button type="button" class="btn danger small" data-del-catalog="${pr.id}">حذف</button></div>` : ''}
      </div>`).join('') || '<p class="muted">لا منتجات مسجلة بعد — أضف أول منتج باسمه في الشيت</p>'}
    </div></div>`;
  const bindVariantDeletes = () => document.querySelectorAll('.cv-del').forEach((el) => {
    if (el.dataset.bound) return; el.dataset.bound = '1';
    el.addEventListener('click', async () => {
      const row = el.closest('.catalog-variant-row');
      const label = row?.querySelector('.cv-name')?.value.trim() || row?.querySelector('.cv-sku')?.value.trim();
      if (label && !await confirmPopup(`حذف المتغير «${label}» من النموذج؟ يُحذف نهائيًا عند حفظ المنتج.`)) return;
      if (row?.dataset.variantId) catalogDeletedVariantIds.add(Number(row.dataset.variantId));
      catalogDraftVariantCount = Math.max(0, document.querySelectorAll('.catalog-variant-row').length - 1);
      row?.remove(); toast('حُذف المتغير من النموذج');
    }); });
  bindVariantDeletes();
  const bindCampaignDeletes = () => document.querySelectorAll('.cc-del').forEach((el) => {
    if (el.dataset.bound) return; el.dataset.bound = '1';
    el.addEventListener('click', async () => {
      const row = el.closest('.catalog-campaign-row');
      const label = row?.querySelector('.cc-name')?.value.trim();
      if (label && !await confirmPopup(`حذف الكلمة المفتاحية «${label}»؟ حملاتها لن تُنسب لهذا المنتج بعد الحفظ.`)) return;
      catalogDraftCampaignCount = Math.max(0, document.querySelectorAll('.catalog-campaign-row').length - 1);
      row?.remove(); toast('حُذفت الكلمة المفتاحية من النموذج');
    }); });
  bindCampaignDeletes();
  $('#cat-add-campaign')?.addEventListener('click', () => {
    $('#cat-campaigns').insertAdjacentHTML('beforeend', catalogCampaignRow());
    catalogDraftCampaignCount = document.querySelectorAll('.catalog-campaign-row').length;
    bindCampaignDeletes();
    $('#cat-campaigns .catalog-campaign-row:last-child .cc-name')?.focus({ preventScroll: true });
  });
  $('#cat-add-variant')?.addEventListener('click', () => {
    $('#cat-variants').insertAdjacentHTML('beforeend', catalogVariantRow());
    catalogDraftVariantCount = document.querySelectorAll('.catalog-variant-row').length;
    bindVariantDeletes();
    $('#cat-variants .catalog-variant-row:last-child .cv-name')?.focus({ preventScroll: true });
  });
  $('#cat-cancel-edit')?.addEventListener('click', () => { editingCatalogId = null; resetCatalogDraftRows(); markUiDraftsReset($('#catalog-form')); preserveUi(renderProducts); });
  $('#catalog-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await busyButton(e.target.querySelector('button[type=submit]'), 'جارٍ الحفظ…', async () => {
    const variants = [...document.querySelectorAll('.catalog-variant-row')].map((row) => ({
      variant_name: row.querySelector('.cv-name').value.trim(),
      sku: row.querySelector('.cv-sku').value.trim(),
      purchase_price: row.querySelector('.cv-purchase').value === ''
        ? null : Number(row.querySelector('.cv-purchase').value),
    })).filter((v) => v.sku);
    const campaignNames = [...document.querySelectorAll('.catalog-campaign-row .cc-name')]
      .map((el) => el.value.trim()).filter(Boolean);
    const body = { sheetName: $('#cat-sheet-name').value.trim(),
      purchasePrice: $('#cat-purchase-price').value === '' ? null : Number($('#cat-purchase-price').value),
      variants, campaignNames };
    try {
      const r = editingCatalogId
        ? await api(`/api/products/${editingCatalogId}`, { method: 'PATCH', body })
        : await api('/api/products', { method: 'POST', body });
      state.catalog = r.productCatalog || state.catalog; syncWorkerProductsFromCatalog();
      state.metaCampaigns = null; state.metaByProduct = null; state.metaPeriod = null;
      editingCatalogId = null; resetCatalogDraftRows();
      markUiDraftsReset($('#catalog-form'));
      toast('حُفظ المنتج في قاعدة البيانات بنجاح');
      renderNav(); preserveUi(renderProducts);
    } catch (err) { toast(err.message, true); }
    });
  });
  document.querySelectorAll('[data-edit-catalog]').forEach((el) => el.addEventListener('click', () => {
    editingCatalogId = Number(el.dataset.editCatalog);
    focusCatalogVariantId = null; resetCatalogDraftRows();
    preserveUi(renderProducts);
  }));
  document.querySelectorAll('[data-del-catalog]').forEach((el) => el.addEventListener('click', async () => {
    const pr = catalog.find((x) => x.id === Number(el.dataset.delCatalog));
    if (!await confirmPopup(`حذف المنتج «${pr?.sheet_name || ''}» من قسم المنتجات؟ الطلبيات والإحصائيات التاريخية لا تُحذف.`)) return;
    el.disabled = true;
    try {
      const r = await api(`/api/products/${el.dataset.delCatalog}`, { method: 'DELETE' });
      state.catalog = r.productCatalog || []; syncWorkerProductsFromCatalog();
      if (editingCatalogId === Number(el.dataset.delCatalog)) editingCatalogId = null;
      toast('حُذف المنتج من قسم المنتجات بنجاح');
      renderNav(); preserveUi(renderProducts);
    } catch (err) { toast(err.message, true); if (el.isConnected) el.disabled = false; }
  }));
}

// ---------- المخزون ----------
function renderInventory() {
  const admin = isAdmin();
  const kw = (txt) => String(txt || '').split(/[,،]/).map((x) => x.trim()).filter(Boolean);
  const normAr = (v) => String(v || '').toLowerCase()
    .replace(/[ً-ٰٟ]/g, '').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[إأآ]/g, 'ا')
    .split(/\s+/).map((w) => w.replace(/^ال/, '')).join(' ').trim();
  const orderByRef = new Map((state.orders || []).map((o) => [`ORD-${o.id}`, o]));
  const piecesOf = (x) => deliveredPiecesOf(x, x.ref_number ? orderByRef.get(x.ref_number) || null : null);
  const matches = (keys, x) => keys.some((k) => normAr(x.description).includes(normAr(k)));
  const allCs = state.companyShipments || [];
  const remColorOf = (remaining) => remaining === null || remaining === undefined ? (admin ? '#5B6B7F' : '#9AA3AB')
    : remaining === 0 ? (admin ? '#C92A2A' : '#E11D48') : remaining <= 10 ? '#D97706' : (admin ? '#1E7A46' : '#16A34A');
  // المنتجات المسجلة: كل SKU له مخزونه الخاص الذي نتفقده منه — صف لمجموع
  // المنتج باسمه من الشيت، وتحت كل متغير باسمه ومعرفه وكميته التي يدخلها
  // ميلود. المتبقي الآن لكل متغير: كميته − المرفوعة بمعرفه + المرتجع الذي
  // دخل المخزن فعليًا (RTRN/RCV). المرتجع في الطريق (RTS/OTR) يظهر وحده
  // ولا يدخل المتبقي حتى يدخل المخزن. بلا كمية يظهر «—».
  const invCells = (inv, inputHtml) => {
    const remaining = inv.remaining ?? null;
    const returning = inv.returningPieces || 0;
    return `<td><div class="cell-sub">الباقي الآن</div><span class="pill" title="المخزون الباقي الآن بعد المرفوعة والمرتجع الداخل للمخزن" style="background:${remColorOf(remaining)}">${remaining === null ? '—' : fmt(remaining)}</span>
        ${inputHtml ? `<div class="cell-sub" style="margin-top:6px">الكمية المدخلة عند الضبط</div>${inputHtml}` : ''}
        ${remaining !== null && returning ? `<div class="cell-sub">بعد دخول المرتجع: ${fmt(inv.remainingAfterReturns ?? remaining + returning)}</div>` : ''}</td>
      <td><span class="chip">${inv.uploadedPieces || 0}</span></td>
      <td><span class="pill" style="background:${admin ? '#1E7A46' : '#16A34A'}">${inv.deliveredPieces || 0}</span></td>
      <td><span class="pill" style="background:${admin ? '#C92A2A' : '#E11D48'}">${inv.warehouseReturnedPieces ?? inv.returnedPieces ?? 0}</span></td>
      <td><span class="pill" style="background:${admin ? '#D97706' : '#F59E0B'}">${returning}</span></td>
      <td><span class="pill" style="background:${admin ? '#10243E' : '#2563EB'}">${inv.inTransitPieces || 0}</span></td>`;
  };
  const catalogRows = (state.catalog || []).map((pr) => {
    const inv = pr.inventory || {};
    const variantRows = (pr.variants || []).map((v) => {
      const vi = v.inventory || {};
      return `<tr class="variant-stock-row"><td><div class="cell-main">↳ ${esc(v.variant_name || '—')}</div>
        <div class="cell-sub">المعرف: <span dir="ltr">${esc(v.sku)}</span>${admin || v.effective_purchase_price === null || v.effective_purchase_price === undefined ? '' : ` · سعر الشراء: ${fmt(v.effective_purchase_price)}`}</div></td>
        ${invCells(vi, `<input type="number" class="variant-stock-inp" data-variant-id="${v.id}" min="0" step="1"
          value="${vi.initial ?? ''}" placeholder="الكمية" style="width:84px" inputmode="numeric"
          title="الكمية المدخلة عند الضبط — الشارة فوقها هي الباقي الآن بعد المرفوعة والمرتجع" aria-label="الكمية المدخلة لمتغير ${esc(v.variant_name || pr.sheet_name)} عند الضبط" ${isAdmin() ? '' : 'disabled'}>`)}
        </tr>`;
    }).join('');
    return `<tr><td><div class="cell-main">📦 ${esc(pr.sheet_name)}</div>
      <div class="cell-sub">مجموع المنتج عبر متغيراته</div></td>${invCells(inv)}</tr>${variantRows}`;
  }).join('');
  const catalogNames = new Set((state.catalog || []).map((pr) => pr.sheet_name));
  const rowsData = [...new Set([...(state.companyProducts || []),
    ...(state.settings.studies || []).filter((x) => Number(x.stock || 0) > 0).map((x) => x.name)])]
    .filter((name) => !catalogNames.has(name)).map((name) => {
    const st = (state.settings.studies || []).find((x) => matches(kw(x.deliveryKeywords).length ? kw(x.deliveryKeywords) : [x.name], { description: name }));
    return { name, keys: [name], stock: Number(st?.stock || 0), baselineAt: st?.stockBaselineAt || null, hasStock: Number(st?.stock || 0) > 0 };
  });
  const legacyRows = rowsData.map((st) => {
    const cs = allCs.filter((x) => x.status_code !== 'RJCT' && (sheetProductNameOf(x) === st.name || matches(st.keys, x)));
    // الباقي الآن = المخزون لحظة إدخاله - قطع ما رُفع بعده + قطع المرتجع
    // الذي دخل المخزن فعليًا (RTRN/RCV). المرتجع في الطريق (RTS/OTR)
    // يظهر وحده ولا يدخل الباقي حتى يدخل المخزن.
    const baseline = st.baselineAt ? Date.parse(st.baselineAt) : null;
    const after = cs.filter((x) => !baseline || Date.parse(x.company_created_at || '') > baseline);
    const piecesWhere = (codes) => after.filter((x) => codes.includes(x.status_code))
      .reduce((a, x) => a + piecesOf(x), 0);
    const uploadedPieces = after.reduce((a, x) => a + piecesOf(x), 0);
    const deliveredPieces = piecesWhere(['DTR']);
    const warehouseReturnedPieces = piecesWhere(['RTRN', 'RCV']);
    const returningPieces = piecesWhere(['RTS', 'OTR']);
    const inTransitPieces = after
      .filter((x) => !['DTR', 'RTRN', 'RCV', 'RTS', 'OTR'].includes(x.status_code))
      .reduce((a, x) => a + piecesOf(x), 0);
    const remaining = st.hasStock
      ? Math.max(0, st.stock - uploadedPieces + warehouseReturnedPieces)
      : null;
    return `<tr><td><div class="cell-main">📦 ${esc(st.name)}</div></td>
      <td><div class="cell-sub">الباقي الآن</div><span class="pill" title="المخزون الباقي الآن بعد المرفوعة والمرتجع الداخل للمخزن" style="background:${remColorOf(remaining)}">${remaining === null ? '—' : fmt(remaining)}</span>
        <div class="cell-sub" style="margin-top:6px">الكمية المدخلة عند الضبط</div>
        <input type="number" inputmode="numeric" class="stock-inp" data-name="${esc(st.name)}" min="0" value="${st.stock || 0}" style="width:72px" title="الكمية المدخلة عند الضبط — الشارة فوقها هي الباقي الآن" aria-label="الكمية المدخلة من ${esc(st.name)} عند الضبط">
        ${remaining !== null && returningPieces ? `<div class="cell-sub">بعد دخول المرتجع: ${fmt(remaining + returningPieces)}</div>` : ''}</td>
      <td><span class="chip">${uploadedPieces}</span></td>
      <td><span class="pill" style="background:${admin ? '#1E7A46' : '#16A34A'}">${deliveredPieces}</span></td>
      <td><span class="pill" style="background:${admin ? '#C92A2A' : '#E11D48'}">${warehouseReturnedPieces}</span></td>
      <td><span class="pill" style="background:${admin ? '#D97706' : '#F59E0B'}">${returningPieces}</span></td>
      <td><span class="pill" style="background:${admin ? '#10243E' : '#2563EB'}">${inTransitPieces}</span></td></tr>`;
  }).join('');
  const rows = catalogRows + legacyRows;
  $('#content').innerHTML = `<div class="card table-card${admin ? ' dorvilo-page dorvilo-inventory' : ''}"><div class="toolbar"><h3>${admin ? 'المخزون' : '📦 المخزون'}</h3>
    ${admin ? '' : '<span class="chip grey">الأرقام بالقطع: كل متغير باسمه ومعرفه وكميته الخاصة؛ المتبقي = الكمية − المرفوعة بمعرفه + المرتجع الذي دخل المخزن؛ المرتجع في الطريق لا يدخل حتى يصل المخزن</span>'}
    <div class="spacer"></div><button type="button" class="btn primary" id="inv-refresh">🔄 تحديث من الشركة</button></div>
    <div class="table-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">المنتج</th><th scope="col">المخزون: الباقي الآن (شارة) / الكمية المدخلة (خانة)</th>
    <th scope="col">مرفوعة للشركة</th><th scope="col">مسلّمة</th><th scope="col">مرتجع دخل المخزن</th><th scope="col">مرتجع في الطريق</th><th scope="col">قيد التوصيل</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7">لا منتجات بعد — سجّل منتجًا بمعرفاته في قسم المنتجات، أو اجلب بيانات شركة التوصيل من صفحة الشحنات</td></tr>'}</tbody></table></div></div>`;
  document.querySelectorAll('.variant-stock-inp').forEach((el) => el.addEventListener('change', async () => {
    el.disabled = true;
    try {
      const r = await api(`/api/products/variants/${el.dataset.variantId}/stock`, { method: 'PATCH',
        body: { initial: el.value === '' ? null : Number(el.value) } });
      state.catalog = r.productCatalog || state.catalog; syncWorkerProductsFromCatalog(); markUiDraftsReset(el); toast('حُفظت كمية المتغير'); render();
    } catch (e) { toast(e.message, true); el.value = el.defaultValue; el.disabled = false; }
  }));
  document.querySelectorAll('.stock-inp').forEach((el) => el.addEventListener('change', async () => {
    el.disabled = true;
    const studies = [...(state.settings.studies || [])];
    let st = studies.find((x) => x.name === el.dataset.name);
    if (!st) { st = { name: el.dataset.name, deliveryKeywords: el.dataset.name }; studies.push(st); }
    st.stock = Number(el.value) || 0; st.stockBaselineAt = new Date().toISOString();
    try {
      const r = await api('/api/settings', { method: 'PUT', body: { studies } });
      state.settings = r.settings; markUiDraftsReset(el); toast('حُفظ المخزون'); render();
    } catch (e) { toast(e.message, true); el.value = el.defaultValue; el.disabled = false; }
  }));
  $('#inv-refresh')?.addEventListener('click', async (e) => {
    await busyButton(e.currentTarget, 'جارٍ التحديث من الشركة…', async () => {
      await api('/api/shipments/refresh', { method: 'POST' }); await refresh(); toast('حُدّث المخزون من شركة التوصيل');
    });
  });
}

// ملاحظة المندوب وسبب الإرجاع كما وصلا من الشركة: الرقم وحده يُعرض
// برقمه بصدق، فلا قائمة أسماء أسباب في وثائق API.
function companyNoteHtml(x) {
  const parts = [];
  if (x.company_notes) parts.push(`📝 ملاحظة المندوب: ${esc(x.company_notes)}`);
  if (x.company_admin_notes) parts.push(`ملاحظات الشركة: ${esc(x.company_admin_notes)}`);
  if (x.cancellation_reason_id != null && x.cancellation_reason_id !== '') {
    parts.push(`سبب الإرجاع/الإلغاء عند الشركة: رقم ${esc(x.cancellation_reason_id)}`);
  }
  return parts.map((t) => `<div class="cell-sub dorvilo-courier-note">${t}</div>`).join('');
}
// ---------- الشحنات ----------
function renderShipments() {
  const confirmationView = isConfirmation();
  const admin = isAdmin();
  // جدول شحنات شركة التوصيل يعرض كل الشحنات قيد التوصيل دائمًا،
  // بغض النظر عن الفترة المحددة؛ فلتر الفترة لخانات الأعداد وحدها.
  const st = statsOf(state.orders);
  // خانة المرفوعة بحساب المؤكدة − طلبيتا كرسي الصلاة، والمسلّمة/
  // المرتجعة من شركة التوصيل بتاريخ التسليم/الرجوع.
  const RETURNED_CODES = ['RTRN','RTS','RCV','OTR'];
  const allCompany = state.companyShipments || [];
  const cUploaded = allCompany.filter((x) => inPeriod(x.company_created_at, state.shipPeriod));
  // عدد خانة المرفوعة هنا بنفس حساب نظرة عامة: مؤكدة الفترة − طلبيتا
  // كرسي الصلاة المؤكدتان. جدول الشحنات تحتها يبقى شحنات الشركة
  // الفعلية قيد التوصيل كما هي، بلا حذف ولا تغيير.
  const uploadedCalc = uploadedDisplay(
    (state.orders || []).filter((o) => inPeriod(o.day || o.created_at, state.shipPeriod)),
    isUploadedOrder);
  const periodIncludesToday = state.shipPeriod !== 'yesterday';
  const cDelivered = allCompany.filter((x) => x.status_code === 'DTR' && inPeriod(x.delivered_or_returned_date, state.shipPeriod));
  const cReturned = allCompany.filter((x) => RETURNED_CODES.includes(x.status_code)
    && (inPeriod(x.delivered_or_returned_date, state.shipPeriod)
      || (!x.delivered_or_returned_date && periodIncludesToday)));
  const towardCodes = new Set(TOWARD_CUSTOMER_SHIP_STATUSES.map(([c]) => c));
  const cs = allCompany.filter((x) => towardCodes.has(x.status_code));
  const cCollected = cDelivered.reduce((a, x) => a + (x.collected_amount ?? x.delivered_amount ?? 0), 0);
  const cDue = [...cDelivered, ...cReturned].reduce((a, x) => a + effectiveDue(x), 0);
  const cWithdrawn = withdrawnForPeriod(state.shipPeriod);
  const cDueRemaining = remainingDue(cDue, state.shipPeriod);
  const cReturnsCost = cReturned.reduce((a, x) => a + (x.return_fees || 0), 0);
  const cFilterRaw = state.companyFilter || 'all';
  const cFilter = ['paid', 'unpaid'].includes(cFilterRaw) ? 'all' : cFilterRaw;
  const cSearch = (state.companySearch || '').trim();
  // الجدول قيد التوصيل نحو الزبون حرفيًا فقط: المرتجعة بأي صيغة
  // والمسلّمة والمرفوضة خارجة، والفلتر فيه حالات API في طريقها
  // للزبون بعدّاد كل حالة، والفقاعة الصفرية لا تُعرض أصلًا.
  const csCounts = new Map();
  for (const x of cs) csCounts.set(x.status_code, (csCounts.get(x.status_code) || 0) + 1);
  const allTowardStatuses = TOWARD_CUSTOMER_SHIP_STATUSES;
  const csShown = cs.filter((x) => (cFilter === 'all' || x.status_code === cFilter) && searchHit(cSearch, x.code, x.ref_number, x.recipient_name, x.recipient_mobile, x.recipient_zone, x.recipient_subzone, sheetProductNameOf(x), x.description, x.status_name, x.status_code));
  const cRows = isPhoneViewport() ? '' : csShown.map((x) => `<tr>
      <td><div class="cell-main">${trackingCopyHtml(x.code)}</div><button type="button" class="company-detail company-detail-btn" data-code="${esc(x.code)}" aria-label="تفاصيل الشحنة ${esc(x.code)}">تفاصيل</button><div class="cell-sub">${esc(x.ref_number || '')} ${esc(fmtDateTime(x.company_created_at))}</div></td>
      <td><div class="cell-main">${esc(x.recipient_name || '')}</div><div class="cell-sub">${esc(sheetProductNameOf(x) || '—')}</div><div class="cell-sub">${phoneCopyHtml(x.recipient_mobile)} · ${esc(x.recipient_zone || '')} / ${esc(x.recipient_subzone || '')}</div></td>
      <td><span class="pill" style="background:${SHIP_COLORS[x.status_code] || '#9AA3AB'}">${esc(x.status_name || x.status_code)}</span>${companyNoteHtml(x)}${x.attempts != null ? `<div class="cell-sub">المحاولات: ${esc(x.attempts)}</div>` : ''}</td>
      ${confirmationView ? '' : `<td><div class="cell-main">${priceOrDash(x.price)}</div><div class="cell-sub">شحن: ${fmt(x.delivery_fees || 0)} · إجمالي: ${fmt(x.total_amount || 0)}</div></td>
      <td><div class="cell-main">${fmt(x.collected_amount ?? x.delivered_amount ?? 0)}</div><div class="cell-sub">مستحق لك: ${fmt(effectiveDue(x))}</div>${companyDeductionsLine(x) ? `<div class="cell-sub">${esc(companyDeductionsLine(x))}</div>` : ''}</td>
      <td>${x.paid_to_customer ? '<span class="chip">مدفوع لك ✅</span>' : '<span class="muted">غير مدفوع بعد</span>'}</td>`}
      <td>${safeTrackingHref(x.tracking_url) ? `<a class="track-btn" href="${esc(safeTrackingHref(x.tracking_url))}" target="_blank" rel="noopener" aria-label="تتبع الشحنة ${esc(x.code)} عند شركة التوصيل (يفتح في نافذة جديدة)"><span>تتبع</span><span class="track-btn-arrow" aria-hidden="true">↗</span></a>` : ''}</td>
    </tr>`).join('');
  // الطلبات والتتبع: قيد التوصيل نحو الزبون حصرًا في الفقاعات
  // والجدول؛ المسلمة والمرتجعة والمرفوضة وكل ما ليس نحو الزبون
  // خارج هذا التاب، والفقاعات بعدّادات حقيقية والفلترة بها.
  const aFilterRaw = state.adminShipFilter || 'in-transit';
  const aFilter = aFilterRaw === 'in-transit' || towardCodes.has(aFilterRaw) ? aFilterRaw : 'in-transit';
  const aShownAll = !admin ? [] : cs.filter((x) => (aFilter === 'in-transit' || x.status_code === aFilter)
    && searchHit(cSearch, x.code, x.ref_number, x.recipient_name, x.recipient_mobile, x.recipient_zone, x.recipient_subzone, sheetProductNameOf(x), x.description, x.status_name, x.status_code));
  const aLimit = state.adminShipLimit || 200;
  const aShown = aShownAll.slice(0, aLimit);
  const aBubble = (value, label, count, color) => `<button type="button" class="status-pill dorvilo-ship-bubble ${aFilter === value ? 'active' : 'dim'}"
    data-admin-ship-status="${esc(value)}" aria-pressed="${aFilter === value}"
    style="--pill:${color}">${esc(label)} <span class="n">${count}</span></button>`;
  const aBubbles = admin && cs.length ? `<div class="pill-strip dorvilo-ship-bubbles">
      ${aBubble('in-transit', 'قيد التوصيل', cs.length, '#10243E')}
      ${allTowardStatuses.filter(([c]) => (csCounts.get(c) || 0) > 0).map(([c, n]) => aBubble(c, allCompany.find((x) => x.status_code === c)?.status_name || n, csCounts.get(c), shipColorAdmin(c))).join('')}
    </div>` : '';
  const aRows = isPhoneViewport() ? '' : aShown.map((x) => `<tr>
      <td><div class="cell-main">${trackingCopyHtml(x.code)}</div><button type="button" class="company-detail company-detail-btn" data-code="${esc(x.code)}" aria-label="تفاصيل الشحنة ${esc(x.code)}">تفاصيل</button>
        <div class="cell-sub">${esc(fmtDateTime(x.company_created_at))}${x.ref_number ? ' · ' + esc(x.ref_number) : ''}</div></td>
      <td><div class="cell-main">${esc(x.recipient_name || '—')}</div>
        <div class="cell-sub" style="text-align:right">${phoneCopyHtml(x.recipient_mobile)}</div>
        <div class="cell-sub">${esc(x.recipient_zone || '')}${x.recipient_subzone ? ' / ' + esc(x.recipient_subzone) : ''}</div></td>
      <td><div class="cell-main">${esc(sheetProductNameOf(x) || '—')}</div></td>
      <td><span class="pill" style="background:${shipColorAdmin(x.status_code)}">${esc(x.status_name || x.status_code)}</span>
        ${x.attempts != null ? `<div class="cell-sub">محاولات: ${x.attempts}</div>` : ''}
        ${companyNoteHtml(x)}</td>
      <td><div class="cell-main">${priceOrDash(x.price)}</div><div class="cell-sub">شحن: ${fmt(x.delivery_fees || 0)}</div></td>
      <td><div class="cell-main">${fmt(x.collected_amount ?? x.delivered_amount ?? 0)}</div><div class="cell-sub">مستحق لك: ${fmt(effectiveDue(x))}</div></td>
      <td>${x.paid_to_customer ? '<span class="chip">مدفوع لك</span>' : '<span class="muted">غير مدفوع</span>'}</td>
      <td>${safeTrackingHref(x.tracking_url) ? `<a class="track-btn" href="${esc(safeTrackingHref(x.tracking_url))}" target="_blank" rel="noopener" aria-label="تتبع الشحنة ${esc(x.code)} عند شركة التوصيل (يفتح في نافذة جديدة)"><span>تتبع</span><span class="track-btn-arrow" aria-hidden="true">↗</span></a>` : ''}</td>
    </tr>`).join('');
  const shipCard = (x, adminCard) => `<article class="order-card ship-card">
      <div class="ship-card-head">${trackingCopyHtml(x.code, 'ship-card-code')}
        <span class="pill work-ship-status" style="background:${adminCard ? shipColorAdmin(x.status_code) : (SHIP_COLORS[x.status_code] || '#9AA3AB')}">${esc(x.status_name || x.status_code)}</span></div>
      <div class="ship-card-name">${esc(x.recipient_name || '—')}</div>
      <div class="ship-card-product">${esc(sheetProductNameOf(x) || '—')}</div>
      <div class="ship-card-meta">${phoneCopyHtml(x.recipient_mobile)}<span>${esc(x.recipient_zone || '')}${x.recipient_subzone ? ' / ' + esc(x.recipient_subzone) : ''}</span></div>
      ${x.attempts != null ? `<div class="cell-sub">محاولات: ${esc(x.attempts)}</div>` : ''}${companyNoteHtml(x)}
      ${confirmationView ? '' : `<div class="ship-card-money"><span>السعر <b>${priceOrDash(x.price)}</b></span><span>شحن <b>${fmt(x.delivery_fees || 0)}</b></span><span>المحصّل <b>${fmt(x.collected_amount ?? x.delivered_amount ?? 0)}</b></span><span>مستحق لك <b>${fmt(effectiveDue(x))}</b></span></div>
      <div class="ship-card-pay">${x.paid_to_customer ? '<span class="chip">مدفوع لك</span>' : '<span class="muted">غير مدفوع بعد</span>'}</div>`}
      <div class="ship-card-foot"><span class="muted">${esc(fmtDateTime(x.company_created_at))}${x.ref_number ? ' · ' + esc(x.ref_number) : ''}</span><button type="button" class="company-detail company-detail-btn" data-code="${esc(x.code)}" aria-label="تفاصيل الشحنة ${esc(x.code)}">تفاصيل</button>${safeTrackingHref(x.tracking_url) ? `<a class="track-btn ship-card-track" href="${esc(safeTrackingHref(x.tracking_url))}" target="_blank" rel="noopener" aria-label="تتبع الشحنة ${esc(x.code)} عند شركة التوصيل (يفتح في نافذة جديدة)"><span>تتبع</span><span class="track-btn-arrow" aria-hidden="true">↗</span></a>` : ''}</div>
    </article>`;
  $('#content').innerHTML = `${admin || confirmationView ? '<div class="dorvilo-page dorvilo-shipments">' : ''}
    ${periodBar(state.shipPeriod, 'ship-period-bar')}
    <div class="grid kpi">
      ${kpi('🏢', admin ? 'rgba(16,36,62,.08)' : 'rgba(124,58,237,.12)', uploadedCalc.uploadedCount, 'المرفوعة إلى الشركة في الفترة',
        `<div class="kpi-sub">المؤكدة ${uploadedCalc.confirmedCount} − كرسي الصلاة ${uploadedCalc.excludedPrayerChairCount}</div>`)}
      ${kpi('✅', admin ? 'rgba(30,122,70,.10)' : 'rgba(101,184,0,.14)', cDelivered.length, 'مسلّمة في الفترة')}
      ${kpi('↩️', 'rgba(245,158,11,.14)', cReturned.length, confirmationView ? 'مرتجعة في الفترة' : `مرتجعة في الفترة (تكلفتها ${fmt(cReturnsCost)})`)}
      ${confirmationView ? '' : `${kpi('💵', admin ? 'rgba(16,36,62,.08)' : 'rgba(15,118,110,.12)', fmt(cCollected), 'محصّل من الزبائن')}
      ${kpi('🧾', admin ? 'rgba(217,72,15,.10)' : 'rgba(227,6,19,.1)', fmt(cDueRemaining), 'المستحق لك عن مسلّمات ومرتجعات الفترة',
        cWithdrawn ? `<div class="kpi-sub">قبل السحب ${fmt(cDue)} · سُحب ${fmt(cWithdrawn)}</div>` : '')}`}
    </div>
    ${admin ? `<div class="card table-card dorvilo-ship-card"><div class="toolbar">
      <h3>الطلبات والتتبع — ${aFilter === 'in-transit' ? 'قيد التوصيل' : esc(allCompany.find((x) => x.status_code === aFilter)?.status_name || allTowardStatuses.find(([c]) => c === aFilter)?.[1] || aFilter)} <span class="count">(${aShownAll.length} من أصل ${cs.length} قيد التوصيل)</span></h3>
      <div class="spacer"></div>
      <input id="company-search" type="search" name="company-search" autocomplete="off" aria-label="بحث الشحنات: كود، اسم، هاتف، مدينة، منتج" placeholder="بحث: كود، اسم، هاتف، مدينة، منتج" value="${esc(cSearch)}">
      <button type="button" class="btn primary" id="company-full-sync">سحب كل بيانات شركة التوصيل الآن</button></div>
      <div id="company-full-sync-progress" class="muted" role="status" aria-live="polite"></div>
      ${aBubbles}
      ${aShown.length ? `${isPhoneViewport() ? `<div class="mobile-cards ship-cards">${aShown.map((x) => shipCard(x, true)).join('')}</div>` : `<div class="table-scroll ship-table-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">الكود / التاريخ</th><th scope="col">الزبون</th><th scope="col">المنتج</th><th scope="col">الحالة</th><th scope="col">السعر / الشحن</th><th scope="col">المحصّل / المستحق لك</th><th scope="col">الدفع لك</th><th scope="col"><span class="sr-only">إجراءات</span></th></tr></thead><tbody>${aRows}</tbody></table></div>`}
      ${aShownAll.length > aShown.length ? `<div class="dorvilo-more"><span>المعروض في الجدول ${aShown.length} من ${aShownAll.length}</span><button type="button" class="btn outline" id="admin-ship-more">عرض المزيد</button></div>` : ''}`
      : `<div class="empty"><div class="big">🏢</div><b>${cs.length ? 'لا شحنات في هذه الحالة' : 'لا طلبيات قيد التوصيل نحو الزبون'}</b><div>النظام يحدّث بيانات شركة التوصيل كل ثلاث دقائق</div></div>`}
    </div></div>` : `
    <div class="card table-card"><div class="toolbar"><h3>شحنات شركة التوصيل — ${cFilter === 'all' ? 'قيد التوصيل' : esc(allTowardStatuses.find(([c]) => c === cFilter)?.[1] || cFilter)} <span class="count">(${csShown.length} من أصل ${cs.length} قيد التوصيل)</span></h3>
      <div class="spacer"></div>
      <input id="company-search" type="search" name="company-search" autocomplete="off" aria-label="بحث الشحنات: كود، اسم، هاتف، مدينة، منتج" placeholder="بحث: كود، اسم، هاتف، مدينة، منتج" value="${esc(cSearch)}">
      ${confirmationView ? '' : '<button type="button" class="btn primary" id="refresh-company">↻ جلب كل البيانات من الشركة</button>'}</div>
      ${cs.length ? `<div class="ship-status-chips">
        <button type="button" class="ship-status-chip ${cFilter === 'all' ? 'active' : ''}" data-ship-status="all" aria-pressed="${cFilter === 'all'}">كل قيد التوصيل <span class="n">${cs.length}</span></button>
        ${allTowardStatuses.filter(([c]) => (csCounts.get(c) || 0) > 0).map(([c, n]) => `<button type="button" class="ship-status-chip ${cFilter === c ? 'active' : ''}" data-ship-status="${c}" aria-pressed="${cFilter === c}">${esc(n)} <span class="n">${csCounts.get(c)}</span></button>`).join('')}
      </div>` : ''}
      ${csShown.length ? `${isPhoneViewport() ? `<div class="mobile-cards ship-cards">${csShown.map((x) => shipCard(x, false)).join('')}</div>` : `<div class="table-scroll ship-table-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table><thead><tr><th scope="col">الكود</th><th scope="col">الزبون</th><th scope="col">الحالة</th>${confirmationView ? '' : '<th scope="col">السعر / الشحن</th><th scope="col">المحصّل / المستحق لك</th><th scope="col">الدفع لك</th>'}<th scope="col"><span class="sr-only">إجراءات</span></th></tr></thead><tbody>${cRows}</tbody></table></div>`}`
      : `<div class="empty"><div class="big">🏢</div><b>${allCompany.length ? 'لا شحنات قيد التوصيل' : 'لم تُجلب بيانات الشركة بعد'}</b><div>${allCompany.length ? 'كل الشحنات قيد التوصيل تظهر هنا بغض النظر عن الفترة' : confirmationView ? 'ستظهر الشحنات هنا عند جلبها من الشركة' : 'اضغط زر الجلب لعرض كل الشحنات والمبالغ'}</div></div>`}
    </div>
    `}
    `;
  document.querySelectorAll('#ship-period-bar [data-period]').forEach((el) => el.addEventListener('click', () => {
    state.shipPeriod = el.dataset.period; localStorage.setItem('shipPeriod', state.shipPeriod); preserveUi(renderShipments);
  }));
  const doRefresh = async (e) => busyButton(e.currentTarget, 'جارٍ جلب بيانات الشركة…', async () => {
    const r = await api('/api/shipments/refresh', { method: 'POST', body: {} });
    if (r.skipped && r.reason === 'not-configured') throw new Error('شركة التوصيل غير مربوطة بعد');
    toast(r.skipped ? 'جارٍ تحديث شركة التوصيل الآن، حدّث بعد لحظات'
      : `تم جلب بيانات الشركة: ${r.checked || 0} شحنة من حسابك عند الشركة`);
    await refresh();
  });
  $('#company-full-sync')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const progress = $('#company-full-sync-progress');
    const show = (run) => {
      if (!progress || !run) return;
      progress.textContent = `سحب شركة التوصيل: ${run.percent || 0}% — عولج ${run.processed || 0} من ${run.total || 0} شحنة، تفاصيل محفوظة ${run.done || 0}، هيستوري ${run.history_entries || 0} سجل، أخطاء ${run.errors || 0}`;
    };
    await busyButton(btn, 'جارٍ سحب كل بيانات شركة التوصيل…', async () => {
      let restart = true;
      let run = null;
      for (let guard = 0; guard < 10000; guard++) {
        const r = await api('/api/company/full-sync', { method: 'POST',
          body: { restart, batchSize: 25 } });
        restart = false;
        run = r.run;
        show(run);
        if (r.skipped && r.reason === 'running') {
          await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
          continue;
        }
        if (!run || run.complete) break;
      }
      if (!run) throw new Error('لم يبدأ سحب شركة التوصيل');
      if (run.status === 'failed') throw new Error(run.error || 'فشل سحب شركة التوصيل');
      toast(`اكتمل سحب شركة التوصيل: ${run.listed || run.total || 0} شحنة من ${run.pages || 0} صفحة، خُزنت تفاصيل ${run.done || 0} وهيستوري ${run.history_entries || 0} سجل${run.errors ? `، أخطاء ${run.errors}` : ''}`);
      await refresh();
    });
  });
  $('#refresh-company')?.addEventListener('click', doRefresh);
  document.querySelectorAll('[data-ship-status]').forEach((el) => el.addEventListener('click', () => {
    state.companyFilter = el.dataset.shipStatus; preserveUi(renderShipments);
  }));
  document.querySelectorAll('[data-admin-ship-status]').forEach((el) => el.addEventListener('click', () => {
    state.adminShipFilter = el.dataset.adminShipStatus; state.adminShipLimit = 200; preserveUi(renderShipments);
  }));
  $('#admin-ship-more')?.addEventListener('click', () => {
    state.adminShipLimit = (state.adminShipLimit || 200) + 200; preserveUi(renderShipments);
  });
  $('#company-search')?.addEventListener('input', (e) => { state.companySearch = e.target.value; const v = e.target.value; preserveUi(renderShipments); const el = $('#company-search'); el.focus({ preventScroll: true }); el.setSelectionRange(v.length, v.length); });
  document.querySelectorAll('.company-detail').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    openModal(`<h3>شحنة ${trackingCopyHtml(a.dataset.code)}</h3><div class="empty">جارٍ تحميل التفاصيل…</div>
      <div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>`);
    try {
      const { shipment: d } = await api(`/api/delivery/shipment?code=${encodeURIComponent(a.dataset.code)}`);
      if (!$('#modal-root #modal-scrim')) return;
      const row = (k, v) => v === null || v === undefined || v === '' ? '' : `<dt>${k}</dt><dd>${esc(v)}</dd>`;
      const rowHtml = (k, html) => !html ? '' : `<dt>${k}</dt><dd>${html}</dd>`;
      // أرقام الشركة كما هي في API: المستحق customerDue حرفيًا،
      // والبنود تُعرض بأسمائها وقيمها دون جمع أو طرح من عندنا.
      const effDue = Number(d.customerDue) || 0;
      openModal(`<h3>شحنة ${trackingCopyHtml(d.code)} — ${esc(d.status?.name || '')}</h3><dl class="kv">
        ${row('الزبون', d.recipientName)}${rowHtml('الهاتف', phoneCopyHtml(d.recipientMobile))}${row('العنوان', d.recipientAddress)}
        ${row('المنطقة', `${d.recipientZone?.name || ''} / ${d.recipientSubzone?.name || ''}`)}
        ${row('المنتج', d.sheet_product_name || sheetProductNameOf((state.companyShipments || []).find((x) => x.code === d.code)))}${row('الخدمة', d.service?.name)}${row('الفرع', d.branch?.name)}${row('المحاولات', d.attempts)}
        ${confirmationView ? '' : `${row('سعر البيع', priceOrDash(d.price))}${row('الشحن', fmt(d.deliveryFees))}${row('الإجمالي', fmt(d.totalAmount))}
        ${row('المحصّل من الزبون', fmt(d.collectedAmount))}${row('المستحق لك', fmt(effDue))}
        ${row('الفرق عن سعر المنتج', (Number(d.price) || 0) - effDue > 0 ? `−${fmt((Number(d.price) || 0) - effDue)}` : '0')}
        ${row('رسوم التوصيل', fmt(d.deliveryFees))}${row('رسوم الوزن الزائد', fmt(d.extraWeightFees))}
        ${row('رسوم التحصيل', fmt(d.collectionFees))}${row('رسوم الشحن المحصّلة من الزبون', fmt(d.collectedFees))}
        ${row('عمولة التوصيل (لا تُجمع فوق كل الرسوم المستحقة)', fmt(d.deliveryCommission))}${row('البريد', fmt(d.postFees))}${row('الضريبة', fmt(d.tax))}
        ${row('كل الرسوم المستحقة', fmt(d.allDueFees))}${row('نوع السعر', d.priceType?.code || d.priceType?.name)}
        ${row('متبقٍ للتحصيل', fmt(d.pendingCollectionAmount))}${row('رسوم الإرجاع', fmt(d.returnFees))}
        ${row('مدفوع لك', d.paidToCustomer ? 'نعم' : 'لا')}`}${row('تاريخ التسليم/الإرجاع', d.deliveredOrReturnedDate ? fmtDateTime(d.deliveredOrReturnedDate) : '')}
        ${row('ملاحظة المندوب', d.notes || (state.companyShipments || []).find((x) => x.code === d.code)?.company_notes)}${row('ملاحظات الشركة', d.adminNotes)}${row('سبب الإرجاع/الإلغاء عند الشركة', d.cancellationReasonId != null ? `رقم ${d.cancellationReasonId}` : '')}
      </dl>
      ${d.history?.length ? `<h4>سجل الحالات</h4><div class="timeline">${d.history.map((h) => `<div class="timeline-item"><b>${esc(h.status?.name || '')}</b><div class="muted">${esc(h.createdAt ? fmtDateTime(h.createdAt) : '')} ${esc(h.notes || '')}${h.adminNotes ? ' · ' + esc(h.adminNotes) : ''}</div></div>`).join('')}</div>` : ''}
      <div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>`);
    } catch (err) {
      toast(err.message, true);
      if ($('#modal-root #modal-scrim')) openModal(`<h3>شحنة ${trackingCopyHtml(a.dataset.code)}</h3><p class="error">${esc(err.message)}</p>
        <div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>`);
    }
  }));
}

// ---------- أسعار الشحن ----------
async function renderFees() {
  $('#content').innerHTML = `<div class="card" style="max-width:760px;margin:0 auto">
    <h3>💰 معرفة سعر الشحن بسرعة</h3>
    <p class="muted">الأسعار من شركة التوصيل مباشرة. المحصّل من الزبون = سعر البيع + الشحن.</p>
    ${zonePickerHtml('fee')}
    <div class="form-grid">
      <label>الوزن (كغ)<input type="number" inputmode="decimal" id="fee-weight" name="fee-weight" step="0.1" min="0.1" value="1"></label>
      <label>سعر البيع (بدون شحن)<input type="number" inputmode="decimal" id="fee-price" name="fee-price" min="0" value="0"></label>
    </div>
    <button type="button" class="btn primary full" id="fee-go" ${canShip() || isConfirmation() ? '' : 'disabled'}>احسب سعر الشحن</button>
    ${canShip() || isConfirmation() ? '' : '<p class="muted">حساب الأسعار متاح للمدير وعامل الشحن وعامل التأكيد.</p>'}
    <div id="fee-result" aria-live="polite"></div></div>`;
  const getZone = await bindZonePicker('fee');
  if (state.view !== 'fees') return;
  $('#fee-go')?.addEventListener('click', async (e) => {
    const z = getZone();
    if (!z.serviceId || !z.zoneId || !z.subzoneId) return toast('اختر الخدمة والمنطقة والمنطقة الفرعية', true);
    await busyButton(e.currentTarget, 'جارٍ حساب سعر الشحن…', async () => {
    try {
      const price = Number($('#fee-price').value) || 0;
      const r = await api('/api/delivery/fees', {
        method: 'POST',
        body: { ...z, recipientZoneId: z.zoneId, recipientSubzoneId: z.subzoneId, weight: $('#fee-weight').value, price },
      });
      const f = r.fees || {};
      $('#fee-result').innerHTML = `<div class="fee-result">
        <div class="fee-box" style="background:rgba(227,6,19,.07)"><div class="v">${fmt(r.shippingFee)}</div><div class="l">إجمالي رسوم الشحن</div></div>
        <div class="fee-box" style="background:rgba(14,165,233,.08)"><div class="v">${fmt(f.delivery)}</div><div class="l">توصيل</div></div>
        <div class="fee-box" style="background:rgba(245,158,11,.1)"><div class="v">${fmt(f.collection)}</div><div class="l">تحصيل</div></div>
        ${r.collectedTotal === undefined ? '' : `<div class="fee-box" style="background:rgba(101,184,0,.12)"><div class="v">${fmt(r.collectedTotal)}</div><div class="l">المحصّل من الزبون (${fmt(price)} + ${fmt(r.shippingFee)})</div></div>`}
      </div>`;
    } catch (err) { toast(err.message, true); }
    });
  });
}

// ---------- معاملات مالية: سحبات payout ----------
function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function payoutRangeFor(period) {
  const start = periodStart(period);
  if (!start) return { from: '', to: localDateStr() };
  const end = new Date();
  if (period === 'yesterday') end.setDate(end.getDate() - 1);
  return { from: localDateStr(start), to: localDateStr(end) };
}
function openPayoutModal(defaultPeriod = 'all', suggestedAmount = null) {
  if (!isAdmin()) return toast('تسجيل السحب للمدير فقط', true);
  const range = payoutRangeFor(defaultPeriod);
  openModal(`<h2>🏧 تسجيل سحب من شركة الشحن (payout)</h2>
    <div class="info-banner">يُوزَّع هذا السحب على أقدم مستحقاتك عند شركة التوصيل أولًا، فيُعاد ضبط «🏦 المستحق لك»
    من جديد: لا يظهر المال المسحوب مرة أخرى، والمستحق الجديد بعد السحب يظهر وحده في كل فلتر.</div>
    <div class="form-grid">
      <label>المبلغ المسحوب<input id="po-amount" type="number" min="0.01" step="0.01"
        value="${suggestedAmount > 0 ? esc(suggestedAmount) : ''}" placeholder="مثال: 1500" required></label>
      <label>تاريخ السحب<input id="po-date" type="date" value="${localDateStr()}" required></label>
      <label>الفترة المرتبطة بالسحب<select id="po-period">
        ${PERIODS.map(([v, l]) => `<option value="${v}" ${v === defaultPeriod ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      <label>مرجع / رقم العملية (إن وجد)<input id="po-reference" placeholder="اختياري"></label>
      <label>الفترة من<input id="po-from" type="date" value="${range.from}"></label>
      <label>الفترة إلى<input id="po-to" type="date" value="${range.to}"></label>
    </div>
    <label>ملاحظة (إن وجدت)<input id="po-note" placeholder="اختياري"></label>
    <div class="modal-foot"><button type="button" class="btn" id="po-cancel">إلغاء</button>
    <button type="button" class="btn green" id="po-save">تسجيل السحب</button></div>`);
  $('#po-period').addEventListener('change', (e) => {
    const r = payoutRangeFor(e.target.value);
    $('#po-from').value = r.from; $('#po-to').value = r.to;
  });
  $('#po-cancel').addEventListener('click', closeModal);
  $('#po-save').addEventListener('click', async () => {
    const amount = Number($('#po-amount').value);
    if (!Number.isFinite(amount) || amount <= 0) return toast('أدخل مبلغ سحب أكبر من صفر', true);
    const btn = $('#po-save'), cancelBtn = $('#po-cancel');
    btn.disabled = true; btn.textContent = 'جارٍ التسجيل…'; if (cancelBtn) cancelBtn.disabled = true;
    try {
      await api('/api/payouts', { method: 'POST', body: {
        amount, payoutDate: $('#po-date').value, period: $('#po-period').value,
        periodFrom: $('#po-from').value || null, periodTo: $('#po-to').value || null,
        reference: $('#po-reference').value.trim(), note: $('#po-note').value.trim(),
      } });
      closeModal(); toast('تم تسجيل السحب بنجاح'); await refresh();
    } catch (e) { toast(e.message, true); if (btn.isConnected) { btn.disabled = false; btn.textContent = 'تسجيل السحب'; if (cancelBtn) cancelBtn.disabled = false; } }
  });
}
// بوب اب تفاصيل السحب: كل شيء مخزن في قاعدة البيانات يظهر هنا فقط —
// مبلغ السحب وتاريخه ومصدره، والطرود المسلّمة والمرتجعة بمستحق كل طرد.
let payoutMonthFilter = 'all';
const payoutShipmentKind = (x) => (x.status_code === 'DTR' ? 'delivered'
  : PAYOUT_RETURNED_CODES.includes(x.status_code) ? 'returned' : 'other');
function payoutDetailsHtml(detailsList) {
  const sum = (rows, fn) => rows.reduce((a, x) => a + (Number(fn(x)) || 0), 0);
  const collectedOf = (r) => r.collected_amount ?? r.delivered_amount;
  const money = (v) => (v === null || v === undefined || v === '' ? '—' : fmt(v));
  const sections = detailsList.map(({ payout: x, shipments, linkSummary }) => {
    const rows = shipments || [];
    const delivered = rows.filter((r) => payoutShipmentKind(r) === 'delivered');
    const returned = rows.filter((r) => payoutShipmentKind(r) === 'returned');
    const other = rows.filter((r) => payoutShipmentKind(r) === 'other');
    const kindLabel = (r) => (payoutShipmentKind(r) === 'delivered' ? 'مسلّمة'
      : payoutShipmentKind(r) === 'returned' ? 'مرتجعة'
      : (r.status_name || r.status_code || 'غير مخزنة'));
    // صف طرد واحد بكل تفاصيله المخزنة: مبلغه المستحق والمحصّل ورسوم
    // الإرجاع وتاريخ التسليم/الرجوع والزبون والهاتف والمنطقة والمنتج.
    const shipmentRow = (r) => `<tr data-kind="${payoutShipmentKind(r)}" data-amount="${Number(r.amount) || 0}" data-date="${esc(String(r.delivered_or_returned_date || '').slice(0, 10))}" data-search="${esc([r.code, r.ref_number, kindLabel(r), r.status_name, r.recipient_name, r.recipient_zone, r.recipient_subzone, r.recipient_mobile, sheetProductNameOf(r)].filter(Boolean).join(' ').toLowerCase())}">
        <td><div class="cell-main">${trackingCopyHtml(r.code)}</div>
          ${r.ref_number ? `<div class="cell-sub">${esc(r.ref_number)}</div>` : ''}
          ${r.order_id ? `<div class="cell-sub">طلبية #${esc(r.order_id)}</div>` : ''}
          <div class="cell-sub"><span class="pill" style="background:${SHIP_COLORS[r.status_code] || '#9AA3AB'}">${esc(kindLabel(r))}</span>${r.status_name && r.status_name !== kindLabel(r) ? ` ${esc(r.status_name)}` : ''}</div></td>
        <td><b class="payout-amount ${Number(r.amount) < 0 ? 'neg' : ''}">${fmt(r.amount)}</b>
          ${r.shipment_amount !== null && r.shipment_amount !== undefined && Math.abs(Number(r.shipment_amount) - Number(r.amount)) > 0.005
            ? `<div class="cell-sub">من مستحق شحنة ${fmt(r.shipment_amount)}</div>` : ''}</td>
        <td>${money(collectedOf(r))}</td>
        <td>${money(r.return_fees)}</td>
        <td>${esc(String(r.delivered_or_returned_date || '').slice(0, 10)) || '—'}</td>
        <td><div class="cell-main">${esc(r.recipient_name) || '—'}</div>
          ${r.recipient_mobile ? `<div class="cell-sub">${phoneCopyHtml(r.recipient_mobile)}</div>` : ''}
          <div class="cell-sub">${esc([r.recipient_zone, r.recipient_subzone].filter(Boolean).join(' / ')) || '—'}</div></td>
        <td>${esc(sheetProductNameOf(r)) || '—'}</td>
        <td><div class="cell-sub">${[
          r.price !== null && r.price !== undefined ? `السعر: ${fmt(r.price)}` : '',
          r.total_amount !== null && r.total_amount !== undefined ? `الإجمالي: ${fmt(r.total_amount)}` : '',
          r.delivery_fees !== null && r.delivery_fees !== undefined ? `رسوم التوصيل: ${fmt(r.delivery_fees)}` : '',
          r.attempts !== null && r.attempts !== undefined ? `المحاولات: ${esc(r.attempts)}` : '',
          r.service_name ? esc(r.service_name) : '',
          r.company_created_at ? `أُنشئ عند الشركة: ${esc(String(r.company_created_at).slice(0, 10))}` : '',
        ].filter(Boolean).join('<br>') || '—'}</div></td>
      </tr>`;
    // قسم واضح لكل نوع داخل نفس السحب: العدد والمجموع والرسوم في العنوان،
    // وكل طرد بمبلغه في الجدول، وإجماليات القسم أسفل جدوله.
    const groupHtml = (kind, icon, title, groupRows, emptyText) => `
      <div class="payout-group ${kind}" data-payout-group="${kind}">
        <div class="payout-group-head">
          <b>${icon} ${title}</b>
          <span class="payout-group-count">${groupRows.length} طرد</span>
          <span class="payout-group-total">مجموع المستحق: <b>${fmt(sum(groupRows, (r) => r.amount))}</b></span>
          ${kind === 'delivered' ? `<span class="payout-group-total">مجموع المحصّل: <b>${fmt(sum(groupRows, collectedOf))}</b></span>` : ''}
          ${kind === 'returned' ? `<span class="payout-group-total">رسوم الإرجاع: <b>${fmt(sum(groupRows, (r) => r.return_fees))}</b></span>` : ''}
        </div>
        ${groupRows.length ? `<div class="table-scroll payout-details-scroll" tabindex="0" role="region" aria-label="جدول قابل للتمرير أفقيًا"><table>
          <thead><tr><th scope="col">الطرد</th><th scope="col">المستحق</th><th scope="col">المحصّل</th><th scope="col">رسوم الإرجاع</th>
          <th scope="col">${kind === 'delivered' ? 'تاريخ التسليم' : kind === 'returned' ? 'تاريخ الرجوع' : 'تاريخ التسليم/الرجوع'}</th>
          <th scope="col">الزبون والهاتف والمنطقة</th><th scope="col">المنتج</th><th scope="col">تفاصيل أخرى</th></tr></thead>
          <tbody>${groupRows.map(shipmentRow).join('')}</tbody>
          <tfoot><tr><td>إجمالي ${title} (${groupRows.length})</td>
          <td><b>${fmt(sum(groupRows, (r) => r.amount))}</b></td>
          <td><b>${fmt(sum(groupRows, collectedOf))}</b></td>
          <td><b>${fmt(sum(groupRows, (r) => r.return_fees))}</b></td><td colspan="4"></td></tr></tfoot>
          </table></div>`
        : `<p class="empty payout-group-empty">${emptyText}</p>`}
      </div>`;
    const parcelsTotal = sum(rows, (r) => r.amount);
    const diff = Math.round((Number(x.amount || 0) - parcelsTotal) * 100) / 100;
    return `<section class="payout-detail" data-payout-section="${x.id}">
      <div class="payout-detail-summary">
        <div><span>مبلغ السحب</span><b>${fmt(x.amount)}</b></div>
        <div><span>تاريخ السحب</span><b>${esc(x.payout_date)}</b></div>
        <div><span>المصدر</span><b>${x.source === 'company' ? 'تلقائي من شركة التوصيل' : 'مسجّل يدويًا'}</b></div>
        <div><span>الفترة المرتبطة</span><b>${esc(payoutPeriodText(x))}</b></div>
        ${x.reference ? `<div><span>مرجع</span><b>${esc(x.reference)}</b></div>` : ''}
        <div><span>سجّله</span><b>${esc(x.created_by) || '—'}</b></div>
        <div><span>تاريخ التسجيل</span><b>${esc(String(x.created_at || '').replace('T', ' ').slice(0, 16)) || '—'}</b></div>
        ${x.note ? `<div><span>ملاحظة</span><b>${esc(x.note)}</b></div>` : ''}
      </div>
      ${linkSummary?.sourceLabels?.length ? `<p class="muted payout-detail-note">${linkSummary.reconstructed ? '⚠️ ' : ''}${esc(linkSummary.sourceLabels.join(' · '))}${linkSummary.complete ? '' : ` — الفرق عن مبلغ السحب: ${fmt(linkSummary.difference)}`}</p>` : ''}
      ${rows.length ? `<div class="payout-kind-summary">
          <div class="delivered"><span>✅ طرود مسلّمة</span><b>${delivered.length}</b><small>مستحقها ${fmt(sum(delivered, (r) => r.amount))} · محصّلها ${fmt(sum(delivered, collectedOf))}</small></div>
          <div class="returned"><span>↩️ طرود مرتجعة</span><b>${returned.length}</b><small>مستحقها ${fmt(sum(returned, (r) => r.amount))} · رسوم إرجاعها ${fmt(sum(returned, (r) => r.return_fees))}</small></div>
          <div><span>📦 كل طرود السحب</span><b>${rows.length}</b><small>مجموع مستحقها ${fmt(parcelsTotal)}</small></div>
        </div>
        <div class="payout-detail-summary">
          <div><span>مبلغ السحب</span><b>${fmt(x.amount)}</b></div>
          <div><span>مجموع مستحق الطرود (مسلّمة + مرتجعة${other.length ? ' + أخرى' : ''})</span><b>${fmt(parcelsTotal)}</b></div>
          <div><span>الفرق بين السحب ومستحق الطرود</span><b>${fmt(diff)}</b></div>
          <div><span>مجموع المحصّل</span><b>${fmt(sum(rows, collectedOf))}</b></div>
          <div><span>رسوم المرتجعات</span><b>${fmt(sum(rows, (r) => r.return_fees))}</b></div>
          ${other.length ? `<div><span>حالات أخرى</span><b>${other.length} · ${fmt(sum(other, (r) => r.amount))}</b></div>` : ''}
        </div>
        ${other.some((r) => !r.status_code) ? '<p class="muted payout-detail-note">بعض تفاصيل طرود هذا السحب غير مخزنة؛ المعروض هو المتاح في قاعدة البيانات.</p>' : ''}
        <div class="payout-detail-tools" data-payout-tools="${x.id}">
          <input type="search" class="payout-detail-search" placeholder="ابحث بالكود أو الزبون أو الهاتف أو المنطقة أو المنتج…" aria-label="بحث في طرود السحب">
          <select class="payout-detail-sort" aria-label="فرز طرود السحب">
            <option value="default">الفرز: الافتراضي</option><option value="amount-desc">المستحق: الأعلى أولًا</option>
            <option value="amount-asc">المستحق: الأقل أولًا</option><option value="date-desc">التاريخ: الأحدث أولًا</option>
            <option value="date-asc">التاريخ: الأقدم أولًا</option>
          </select>
          <button type="button" class="btn outline payout-copy" data-id="${x.id}">نسخ الملخص</button>
          <button type="button" class="btn outline payout-csv" data-id="${x.id}">تصدير CSV</button>
        </div>
        <p class="muted payout-visible-count" aria-live="polite"></p>
        ${groupHtml('delivered', '✅', 'الطرود المسلّمة', delivered, 'لا طرود مسلّمة في هذا السحب.')}
        ${groupHtml('returned', '↩️', 'الطرود المرتجعة', returned, 'لا طرود مرتجعة في هذا السحب.')}
        ${other.length ? groupHtml('other', '📦', 'طرود بحالات أخرى', other, '') : ''}
        <p class="empty payout-no-results" hidden>لا طرود مطابقة للبحث.</p>`
      : '<p class="muted payout-detail-note">لم نجد في سجلات الشحنات المدفوعة المحفوظة ربطًا يطابق مبلغ هذا السحب أو عدد شحناته، فلم نخترع طلبيات له؛ المعروض أعلاه هو المتاح في قاعدة البيانات.</p>'}
      <p class="muted payout-detail-note">🔒 هذا السحب محفوظ في قاعدة البيانات ولا يُحذف.</p>
    </section>`;
  }).join('');
  return `<h2>🏧 تفاصيل السحب</h2>${sections}
    <div class="modal-foot"><button type="button" class="btn" id="payout-details-close">إغلاق</button></div>`;
}

function bindPayoutDetailTools(detailsList) {
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  for (const { payout: x, shipments } of detailsList) {
    const section = document.querySelector(`[data-payout-section="${x.id}"]`);
    if (!section) continue;
    const rows = [...section.querySelectorAll('tbody tr')];
    const count = section.querySelector('.payout-visible-count');
    const noResults = section.querySelector('.payout-no-results');
    const apply = () => {
      const q = (section.querySelector('.payout-detail-search')?.value || '').trim();
      const sort = section.querySelector('.payout-detail-sort')?.value || 'default';
      // الفرز داخل كل قسم على حدة حتى تبقى المسلّمة والمرتجعة منفصلتين
      if (sort !== 'default') {
        for (const tbody of section.querySelectorAll('tbody')) {
          [...tbody.querySelectorAll('tr')].sort((a, b) => sort === 'amount-desc' ? b.dataset.amount - a.dataset.amount
            : sort === 'amount-asc' ? a.dataset.amount - b.dataset.amount
            : sort === 'date-desc' ? b.dataset.date.localeCompare(a.dataset.date)
            : a.dataset.date.localeCompare(b.dataset.date)).forEach((r) => tbody.appendChild(r));
        }
      }
      let visible = 0;
      for (const r of rows) { const show = searchHit(q, r.dataset.search); r.hidden = !show; if (show) visible++; }
      if (count) count.textContent = rows.length ? `المعروض ${visible} من ${rows.length} طرد` : '';
      if (noResults) noResults.hidden = visible !== 0;
    };
    section.querySelector('.payout-detail-search')?.addEventListener('input', apply);
    section.querySelector('.payout-detail-sort')?.addEventListener('change', apply);
    apply();
    section.querySelector('.payout-copy')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; const old = btn.textContent;
      const delivered = (shipments || []).filter((r) => payoutShipmentKind(r) === 'delivered');
      const returned = (shipments || []).filter((r) => payoutShipmentKind(r) === 'returned');
      const totalOf = (list, fn) => list.reduce((a, r) => a + (Number(fn(r)) || 0), 0);
      const text = `سحب ${x.payout_date}: ${fmt(x.amount)} · مسلّمة ${delivered.length} بمستحق ${fmt(totalOf(delivered, (r) => r.amount))}`
        + ` · مرتجعة ${returned.length} بمستحق ${fmt(totalOf(returned, (r) => r.amount))} ورسوم إرجاع ${fmt(totalOf(returned, (r) => r.return_fees))}`
        + ` · كل الطرود ${(shipments || []).length}`;
      try { await navigator.clipboard.writeText(text); btn.textContent = 'تم النسخ ✓'; toast('تم نسخ ملخص السحب'); }
      catch { btn.textContent = 'تعذر النسخ'; toast('تعذر النسخ من المتصفح', true); }
      setTimeout(() => { btn.textContent = old; }, 1600);
    });
    section.querySelector('.payout-csv')?.addEventListener('click', (e) => {
      const btn = e.currentTarget; const old = btn.textContent; btn.textContent = 'جارٍ التصدير…';
      const head = ['كود الطرد','المرجع','رقم الطلب','الحالة','المستحق','مستحق الشحنة','مصدر الربط','المحصّل','تاريخ التسليم/الرجوع','الزبون','المنطقة','المنطقة الفرعية','الهاتف','المنتج','السعر','الإجمالي','رسوم التوصيل','رسوم الإرجاع'];
      const lines = [head, ...(shipments || []).map((r) => [r.code, r.ref_number, r.order_id || '', payoutShipmentKind(r) === 'delivered' ? 'مسلّمة' : payoutShipmentKind(r) === 'returned' ? 'مرتجعة' : (r.status_name || r.status_code || ''), r.amount, r.shipment_amount ?? '', r.link_source || '', r.collected_amount ?? r.delivered_amount ?? '', String(r.delivered_or_returned_date || '').slice(0, 10), r.recipient_name, r.recipient_zone, r.recipient_subzone, r.recipient_mobile, sheetProductNameOf(r), r.price ?? '', r.total_amount ?? '', r.delivery_fees ?? '', r.return_fees ?? ''])]
        .map((line) => line.map(csvCell).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + lines], { type: 'text/csv;charset=utf-8' }));
      a.download = `payout-${x.payout_date}-${x.id}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      btn.textContent = 'تم التصدير ✓'; toast('تم تصدير تفاصيل السحب CSV');
      setTimeout(() => { btn.textContent = old; }, 1600);
    });
  }
}
async function openPayoutDetails(ids) {
  const listIds = [...new Set((ids || []).map(Number).filter(Boolean))];
  if (!listIds.length) return;
  openModal('<h2>🏧 تفاصيل السحب</h2><div class="empty">جارٍ تحميل التفاصيل…</div><div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>', 'payout-modal');
  try {
    const detailsList = await Promise.all(listIds.map((id) => api(`/api/payouts/${id}`)));
    openModal(payoutDetailsHtml(detailsList), 'payout-modal');
    bindPayoutDetailTools(detailsList);
    $('#payout-details-close')?.addEventListener('click', closeModal);
    if (isAdmin()) {
      enhanceAdminModal(state.adminLang === 'en' && adminEnHome() ? 'Withdrawal details' : 'تفاصيل السحب');
    }
  } catch (e) {
    openModal(`<h2>🏧 تفاصيل السحب</h2><p class="error">${esc(e.message)}</p>
      <div class="modal-foot"><button type="button" class="btn" id="payout-details-close">إغلاق</button></div>`, 'payout-modal');
    $('#payout-details-close')?.addEventListener('click', closeModal);
    if (isAdmin()) {
      enhanceAdminModal(state.adminLang === 'en' && adminEnHome() ? 'Withdrawal details' : 'تفاصيل السحب');
    }
  }
}
function renderPayouts() {
  if (!isAdmin()) { $('#content').innerHTML = '<div class="empty">المعاملات المالية للمدير فقط</div>'; return; }
  const list = [...(state.payouts || [])].sort((a, b) =>
    String(b.payout_date).localeCompare(String(a.payout_date)) || (b.id - a.id));
  const months = [...new Set(list.map((x) => String(x.payout_date || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)))];
  if (payoutMonthFilter !== 'all' && !months.includes(payoutMonthFilter)) payoutMonthFilter = 'all';
  const visible = payoutMonthFilter === 'all' ? list
    : list.filter((x) => String(x.payout_date || '').startsWith(payoutMonthFilter));
  const monthLabel = (m) => {
    const [y, mo] = m.split('-').map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString('ar-LY-u-nu-latn', { month: 'long', year: 'numeric' });
  };
  const dateLabel = (d) => {
    const dt = new Date(`${d}T12:00:00`);
    return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('ar-LY-u-nu-latn', { weekday: 'long' });
  };
  const admin = isAdmin();
  // مدير: صف لكل دفعة من ملخص لقطات طرودها بعينها؛ غير متاح «—» بلا
  // اختراع، ولا حذف/تعديل. غير المدير: قائمة تواريخ السحب كما كانت.
  const moneyOrDash = (v, known, parcels) => (v === null || v === undefined || !known || (parcels && known < parcels) ? '—' : fmt(v));
  const payoutRow = (x) => {
    const sm = x.summary || null;
    const parcels = sm ? sm.parcel_count : null;
    const ratio = sm && parcels ? Math.round((sm.delivered_count / parcels) * 100) : null;
    const receipt = x.source === 'company' ? '<span class="chip dorvilo-receipt-ok">مستلمة من الشركة</span>'
      : '<span class="chip grey">مسجّلة يدويًا</span>';
    return `<div class="dorvilo-payout-row${x.payout_date === localDateStr() ? ' today' : ''}">
      <div class="dorvilo-payout-id"><b>#${x.id}</b><span>${esc(x.payout_date)}</span><small>${esc(dateLabel(x.payout_date))}${x.payout_date === localDateStr() ? ' · اليوم' : ''}</small>
        ${x.reference ? `<small dir="ltr">${esc(x.reference)}</small>` : ''}</div>
      <div class="dorvilo-payout-parcels"><b>${parcels === null ? '—' : parcels}</b><small>عدد الطرود</small></div>
      <div class="dorvilo-payout-badges">${sm
        ? `<span class="pill" style="background:#1E7A46">مسلمة ${sm.delivered_count}</span>
           <span class="pill" style="background:#C92A2A">مرتجعة ${sm.returned_count}</span>
           <span class="pill" style="background:#64748B">ملغاة/مرفوضة ${sm.cancelled_count}</span>
           ${parcels - sm.delivered_count - sm.returned_count - sm.cancelled_count > 0
             ? `<span class="pill" style="background:#5B6B7F">حالات أخرى ${parcels - sm.delivered_count - sm.returned_count - sm.cancelled_count}</span>` : ''}`
        : '<span class="muted">—</span>'}</div>
      <div class="dorvilo-payout-ratio"><b>${ratio === null ? '—' : ratio + '%'}</b><small>نسبة المسلمة من طرود الدفعة</small>
        ${ratio === null ? '' : `<span class="dorvilo-ratio-bar"><span style="width:${ratio}%"></span></span>`}</div>
      <div class="dorvilo-payout-sums">
        <span>مستحق الطرود <b>${sm ? moneyOrDash(sm.parcels_due, parcels) : '—'}</b></span>
        <span>المحصّل <b>${sm ? moneyOrDash(sm.collected_total, sm.collected_known, parcels) : '—'}</b></span>
        <span>رسوم الإرجاع <b>${sm ? moneyOrDash(sm.return_fees_total, sm.return_fees_known, parcels) : '—'}</b></span>
        <span>كل الرسوم المستحقة <b>${sm ? moneyOrDash(sm.all_due_fees_total, sm.all_due_fees_known, parcels) : '—'}</b></span></div>
      <div class="dorvilo-payout-amount"><b>${fmt(x.amount)}</b><small>مبلغ الدفعة</small></div>
      <div class="dorvilo-payout-receipt">${receipt}</div>
      <button type="button" class="btn primary dorvilo-payout-details" data-id="${x.id}">تفاصيل</button>
    </div>`;
  };
  $('#content').innerHTML = `<div class="card table-card payout-page${admin ? ' dorvilo-page dorvilo-payouts' : ''}">
    <div class="toolbar payout-toolbar">
      <h3>${admin ? 'المدفوعات' : '🏧 تواريخ السحب'} <span class="count">(${visible.length})</span></h3>
      <div class="spacer"></div>
      ${months.length > 1 ? `<label class="payout-month-filter">الشهر
        <select id="payout-month" aria-label="فلتر السحبات بالسنة والشهر">
          <option value="all" ${payoutMonthFilter === 'all' ? 'selected' : ''}>كل الشهور</option>
          ${months.map((m) => `<option value="${m}" ${payoutMonthFilter === m ? 'selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}
        </select></label>` : ''}
      ${isAdmin() ? '<button type="button" class="btn green" id="payout-add-page">+ تسجيل سحب جديد</button>' : ''}
    </div>
    ${visible.length && admin ? `<div class="dorvilo-payout-list">${visible.map(payoutRow).join('')}</div>`
    : visible.length ? `<div class="payout-date-list">${visible.map((x) => `
      <button type="button" class="payout-date-btn${x.payout_date === localDateStr() ? ' today' : ''}" data-id="${x.id}"
        aria-label="سحب بتاريخ ${esc(x.payout_date)} — اضغط لعرض التفاصيل">
        <span class="payout-date-main"><span class="payout-date-icon" aria-hidden="true">🏧</span>
        <span><b>${esc(x.payout_date)}</b><small>${esc(dateLabel(x.payout_date))}</small></span></span>
        <span class="payout-date-side">${x.payout_date === localDateStr() ? '<span class="payout-today-badge">اليوم</span>' : ''}<span class="payout-chevron" aria-hidden="true">‹</span></span>
      </button>`).join('')}
    </div>`
    : `<div class="empty"><div class="big">🏧</div><b>${list.length ? 'لا سحبات في هذا الشهر' : 'لا سحبات مسجّلة بعد'}</b></div>`}
    </div>`;
  $('#payout-month')?.addEventListener('change', (e) => { payoutMonthFilter = e.target.value; preserveUi(renderPayouts); });
  $('#payout-add-page')?.addEventListener('click', () => openPayoutModal(state.period));
  document.querySelectorAll('.payout-date-btn').forEach((el) => el.addEventListener('click', () => {
    el.classList.add('pressed'); el.setAttribute('aria-busy', 'true');
    openPayoutDetails([Number(el.dataset.id)]);
  }));
  document.querySelectorAll('.dorvilo-payout-details').forEach((el) => el.addEventListener('click', () => {
    el.setAttribute('aria-busy', 'true');
    openPayoutDetails([Number(el.dataset.id)]);
  }));
}

// ---------- الأعضاء ----------
// قائمة منتجات خانة العامل هي قائمة تاب المنتجات حرفيًا: تُزامَن من
// state.catalog عند كل bootstrap وكل إضافة/تعديل/حذف منتج، فينعكس
// أي تحديث في المنتجات في خانة العامل مباشرة.
function catalogProductNames() {
  return (state.catalog || []).map((pr) => pr.sheet_name).filter(Boolean);
}
function syncWorkerProductsFromCatalog() {
  const names = catalogProductNames();
  const sig = names.join('\n');
  if (sig !== state._workerProductsCatalogSig) {
    state._workerProductsCatalogSig = sig;
    state.usersProducts = names;
  }
  return state.usersProducts || names;
}
// تاب الاشتراكات لصاحب البزنس: اشتراكه الحالي من قاعدة بياناته
// والباقات نفسها في صفحة الأسعار، والسعر يُؤكد عبر الواتساب فلا
// رقم مخترع. اختيار المدة يغيّر نص رسالة الواتساب فقط.
async function renderSubscriptions() {
  if (!state.subscriptionData) $('#content').innerHTML = '<div class="empty">جارٍ تحميل الاشتراكات…</div>';
  let data = state.subscriptionData;
  try { data = await api('/api/subscription'); state.subscriptionData = data; }
  catch (e) { if (!data) { $('#content').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } }
  if (state.view !== 'subscriptions') return;
  const cur = data.current || {};
  const duration = state.subDuration || 12;
  const durationLabel = duration === 1 ? 'شهر واحد' : duration === 6 ? '6 أشهر' : '12 شهرًا';
  const statusLabel = cur.status === 'active' ? 'مفعّل' : cur.status === 'expired' ? 'منتهٍ' : 'غير مفعّل بعد';
  const daysLeft = cur.renewsAt ? Math.ceil((Date.parse(cur.renewsAt) - Date.now()) / 86400000) : null;
  const wa = (plan) => `https://wa.me/${String(data.whatsapp || '').replace(/\D/g, '')}?text=${encodeURIComponent(`السلام عليكم، أريد الاشتراك في KORVEX — باقة ${plan} لمدة ${durationLabel}`)}`;
  $('#content').innerHTML = `
  <div class="card subs-current">
    <div>
      <div class="subs-eyebrow">اشتراكك الحالي</div>
      <div class="subs-plan-name">${esc(cur.plan || '—')}</div>
      <div class="cell-sub">${cur.plan ? `المدة: ${cur.durationMonths ? esc(cur.durationMonths) + ' شهرًا' : '—'} · بدأ: ${esc(String(cur.startedAt || '—').slice(0, 10))} · التجديد: ${esc(String(cur.renewsAt || '—').slice(0, 10))}${daysLeft !== null && daysLeft >= 0 ? ` · باقي ${daysLeft} يومًا` : ''}` : 'لم تُفعَّل باقتك بعد. اختر باقة ومدة وراسلنا عبر الواتساب لتفعيلها.'}</div>
    </div>
    <span class="chip ${cur.status === 'active' ? 'green' : 'amber'}">${statusLabel}</span>
  </div>
  <div class="subs-duration" role="group" aria-label="مدة الاشتراك">
    ${[1, 6, 12].map((m) => `<button type="button" class="btn ${duration === m ? 'primary' : 'outline'}" data-sub-duration="${m}">${m === 1 ? 'شهر واحد' : m === 6 ? '6 أشهر' : '12 شهرًا'}</button>`).join('')}
  </div>
  <div class="subs-grid">
    ${(data.plans || []).map((plan) => `
    <article class="card subs-card ${cur.plan === plan.name ? 'is-current' : ''}">
      <h3>${esc(plan.name)}</h3>
      <p class="cell-sub">${esc(plan.tagline || '')}</p>
      <div class="subs-price"><b>—</b><span>DZD / شهر · السعر يُؤكد عبر الواتساب</span></div>
      <ul class="subs-features">${(plan.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${cur.plan === plan.name && cur.status === 'active'
        ? '<span class="chip green">باقتك الحالية</span>'
        : `<a class="btn primary subs-cta" href="${wa(plan.name)}" target="_blank" rel="noopener">اشترك عبر الواتساب</a>`}
    </article>`).join('')}
  </div>
  <p class="cell-sub subs-note">للتواصل عبر الواتساب فقط عبر الرقم <bdi dir="ltr">${esc(data.whatsapp || '')}</bdi> · المقر الجزائر</p>`;
  document.querySelectorAll('[data-sub-duration]').forEach((btn) => btn.addEventListener('click', () => {
    state.subDuration = Number(btn.dataset.subDuration);
    preserveUi(renderSubscriptions);
  }));
}
async function renderMembers() {
  if (!state.usersCache && !document.querySelector('.dorvilo-members')) $('#content').innerHTML = '<div class="empty">جارٍ تحميل الأعضاء…</div>';
  const first = state.usersCache ? { users: state.usersCache, products: state.usersProducts || [] } : await api('/api/users');
  if (state.view !== 'members') return;
  const users = first.users; state.usersCache = users;
  if (first.products) state.usersProducts = first.products;
  const workerProducts = syncWorkerProductsFromCatalog();
  api('/api/users').then((r) => {
    state.usersCache = r.users;
    const fresh = r.products || [];
    if (JSON.stringify(fresh) !== JSON.stringify(state.usersProducts || [])) {
      state.usersProducts = fresh;
      if (state.view === 'members' && !document.querySelector('.prod-dropdown[open]')) preserveUi(renderMembers);
    }
  }).catch(() => {});
  const onlineCount = users.filter((u) => u.online).length;
  $('#content').innerHTML = `<div class="dorvilo-page dorvilo-members">
    <form class="card member-add" id="add-user"><h3>إضافة عامل جديد</h3>
      <div class="member-add-grid">
      <label>الاسم الكامل<input id="nu-full-name" autocomplete="name" maxlength="80" required></label>
      <label>اسم المستخدم للدخول<input id="nu-username" autocomplete="username" required></label>
      <label>كلمة المرور<input id="nu-password" type="password" autocomplete="new-password" required minlength="10"></label>
      <label>الدور<select id="nu-role">
        <option value="confirmation">عامل تأكيد</option>
        <option value="admin">مدير — كل شيء</option></select></label>
      <button class="btn green member-add-btn" type="submit">إضافة العضو</button></div></form>
    <div class="member-list-head"><h3>الأعضاء <span class="count">(${users.length})</span></h3>
      <span class="chip" id="online-count">🟢 نشط الآن: ${onlineCount}</span></div>
    <div class="member-cards">${users.map((u) => { const isSelf = Number(u.id) === Number(state.user?.id); let chosenProducts=[]; try { chosenProducts=JSON.parse(u.assigned_products||'[]'); } catch {} if (u.assigned_product && !chosenProducts.includes(u.assigned_product)) chosenProducts.push(u.assigned_product); chosenProducts = chosenProducts.filter((pr) => workerProducts.includes(pr)); const salaryMode = u.earnings?.compensation.type === 'salary'; return `<article class="card member-card">
      <div class="member-card-head">
        <div class="member-identity"><span data-presence="${u.id}">${presenceCell(u)}</span>
          <div><div class="cell-main">${esc(personDisplayName(u))} ${isSelf ? '<span class="chip">أنت</span>' : ''} ${personCode(u) ? `<span class="chip" dir="ltr">${esc(personCode(u))}</span>` : ''}</div>
          <div class="cell-sub">منذ ${esc(String(u.created_at).slice(0, 10))}${u.full_name || u.fullName ? '' : ' · أدخل الاسم الكامل'}</div></div></div>
        <div class="member-head-controls">
          <label class="member-field"><span>الدور</span><select class="role-sel" data-id="${u.id}" ${isSelf ? 'disabled title="لا يمكنك تغيير دور نفسك"' : ''}>
            ${!['admin','confirmation'].includes(u.role) ? `<option value="${u.role}" selected disabled>${esc(ROLE_AR[u.role] || u.role)} (قديم — اختر مدير أو عامل تأكيد)</option>` : ''}
            <option value="confirmation" ${u.role === 'confirmation' ? 'selected' : ''}>عامل تأكيد</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>مدير</option></select></label>
          ${u.active ? '<span class="chip">مفعّل</span>' : '<span class="chip red">موقوف</span>'}
        </div>
      </div>
      ${u.role === 'confirmation' ? `<div class="member-work-grid ${salaryMode ? 'salary-mode' : ''}" data-worker-grid="${u.id}">
        <label class="member-toggle"><input type="checkbox" class="prod-toggle" data-id="${u.id}" ${u.product_assignment_enabled ? 'checked' : ''}> عامل متخصص في منتجات محددة</label>
        <div class="member-field member-products-field"><span>المنتجات (اختيار متعدد)</span>
          <details class="prod-dropdown ${u.product_assignment_enabled ? '' : 'is-disabled'}" data-id="${u.id}">
            <summary class="prod-dropdown-btn" aria-label="اختيار المنتجات" ${u.product_assignment_enabled ? '' : 'aria-disabled="true"'}>
              <span class="prod-dropdown-text">${chosenProducts.length ? esc(chosenProducts.join('، ')) : 'اختر المنتجات'}</span>
              ${chosenProducts.length ? `<span class="prod-dropdown-count">${chosenProducts.length}</span>` : ''}
              <svg class="prod-dropdown-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </summary>
            <div class="prod-dropdown-menu" role="listbox" aria-multiselectable="true" aria-label="المنتجات">
              ${workerProducts.map((pr) => `<label class="prod-option"><input type="checkbox" class="prod-check" data-id="${u.id}" value="${esc(pr)}" ${chosenProducts.includes(pr) ? 'checked' : ''} ${u.product_assignment_enabled ? '' : 'disabled'}><span>${esc(pr)}</span></label>`).join('') || '<div class="prod-dropdown-empty">لا منتجات بعد</div>'}
            </div>
          </details></div>
        <label class="member-field member-cap-field"><span>سقف يومي (فارغ = بلا سقف)</span><input class="daily-cap" data-id="${u.id}" type="number" min="0" step="1" value="${u.daily_cap ?? ''}"></label>
        <button type="button" class="btn small outline assignment-save" data-id="${u.id}">حفظ التخصص والسقف</button>
        <label class="member-field comp-type-field"><span>المفاهمة</span><select class="comp-type" data-id="${u.id}">
          <option value="commission" ${!salaryMode ? 'selected' : ''}>عمولة</option>
          <option value="salary" ${salaryMode ? 'selected' : ''}>راتب شهري</option></select></label>
        <label class="member-field comp-basis-field" ${salaryMode ? 'hidden' : ''}><span>على</span><select class="comp-basis" data-id="${u.id}">
          <option value="delivered" ${u.earnings?.compensation.basis === 'delivered' ? 'selected' : ''}>على المستلمة</option>
          <option value="confirmed" ${u.earnings?.compensation.basis === 'confirmed' ? 'selected' : ''}>على المؤكدة</option></select></label>
        <label class="member-field comp-amount-field" ${salaryMode ? 'hidden' : ''}><span>المبلغ</span><input class="comp-amount" data-id="${u.id}" type="number" min="0" step="0.01" value="${u.earnings?.compensation.amount ?? 0}"></label>
        <label class="member-field comp-salary-amount-field" ${salaryMode ? '' : 'hidden'}><span>مبلغ الراتب</span><input class="comp-salary-amount" data-id="${u.id}" type="number" min="0" step="0.01" placeholder="أدخل مبلغ الراتب" value="${u.earnings?.compensation.amount ?? 0}"></label>
        <label class="member-field comp-currency-field"><span>العملة</span><input class="comp-currency" data-id="${u.id}" value="${esc(u.earnings?.compensation.currency || 'LYD')}"></label>
        <button type="button" class="btn small primary comp-save" data-id="${u.id}">حفظ</button>
      </div>` : ''}
      <div class="member-name-row">
        <label class="member-field"><span>الاسم الكامل</span><input class="full-name-inp" data-id="${u.id}" value="${esc(u.full_name || u.fullName || '')}" maxlength="80" autocomplete="name" placeholder="الاسم الكامل"></label>
        <button type="button" class="btn small outline full-name-save" data-id="${u.id}">حفظ الاسم</button>
      </div>
      <div class="row-actions member-actions">
        ${u.role === 'confirmation' ? `<button type="button" class="btn primary worker-details" data-id="${u.id}">تفاصيل</button>
` : ''}
        ${isSelf ? '<span class="chip grey self-lock-pill" title="تعطيل أو حذف نفسك ممنوع">تعطيل/حذف نفسك ممنوع</span>' : `<button type="button" class="btn outline toggle-user" data-id="${u.id}" data-active="${u.active}" data-role="${u.role}" data-name="${esc(personDisplayName(u))}">${u.role === 'confirmation' ? (u.active ? 'تعطيل العامل' : 'تفعيل العامل') : (u.active ? 'إيقاف' : 'تفعيل')}</button>`}
        <button type="button" class="btn outline pass-user" data-id="${u.id}">كلمة مرور</button>
        ${isSelf ? '' : `<button type="button" class="btn danger del-user" data-id="${u.id}">حذف</button>`}
      </div>
    </article>`; }).join('')}</div>
  </div>`;
  // خانة «نشط» تتحدث لايف في مكانها كل 10 ثوانٍ، بلا رفراش ولا فقدان كتابة
  clearInterval(window._presencePoll);
  window._presencePoll = setInterval(async () => {
    if (state.view !== 'members') { clearInterval(window._presencePoll); return; }
    try {
      const r = await api('/api/users', { timeoutMs: 10000 });
      state.usersCache = r.users;
      if (JSON.stringify(r.products || []) !== JSON.stringify(state.usersProducts || [])) {
        state.usersProducts = r.products || [];
        if (!document.querySelector('.prod-dropdown[open]')) { preserveUi(renderMembers); return; }
      }
      for (const u of r.users) {
        const cell = document.querySelector(`[data-presence="${u.id}"]`);
        if (cell) cell.innerHTML = presenceCell(u);
      }
      const badge = $('#online-count');
      if (badge) badge.textContent = `🟢 نشط الآن: ${r.users.filter((u) => u.online).length}`;
    } catch { /* المحاولة التالية بعد 10 ثوانٍ */ }
  }, 10000);
  $('#add-user').addEventListener('submit', async (e) => {
    e.preventDefault();
    await busyButton(e.target.querySelector('button[type=submit]'), 'جارٍ الإضافة…', async () => {
    try {
      await api('/api/users', { method: 'POST', body: { fullName: $('#nu-full-name').value.trim(), username: $('#nu-username').value, password: $('#nu-password').value, role: $('#nu-role').value } });
      toast('أُضيف العضو'); markUiDraftsReset($('#add-user')); state.usersCache=null; preserveUi(renderMembers);
    } catch (err) { toast(err.message, true); }
    });
  });
  const patchUser = async (id, body, successMsg = '', el = null) => {
    if (el) { el.disabled = true; el.setAttribute('aria-busy', 'true'); }
    try { const r = await api(`/api/users/${id}`, { method: 'PATCH', body });
      toast(typeof successMsg === 'function' ? successMsg(r) : successMsg || 'حُفظ');
      state.usersCache=null; preserveUi(renderMembers); return r; }
    catch (e) { toast(e.message, true);
      // فشل الحفظ: لا تُستعاد القيمة المرفوضة كمسودة فوق القيمة الحقيقية
      if (el) markUiDraftsReset(el);
      preserveUi(renderMembers); return null; }
  };
  document.querySelectorAll('.full-name-save').forEach((el) => el.addEventListener('click', () => {
    const input = document.querySelector(`.full-name-inp[data-id="${el.dataset.id}"]`);
    if (!input?.value.trim()) return toast('أدخل الاسم الكامل', true);
    patchUser(el.dataset.id, { fullName: input.value.trim() }, '', el);
  }));
  document.querySelectorAll('.role-sel').forEach((el) => el.addEventListener('change', async () => {
    const prev = [...el.options].find((o) => o.defaultSelected)?.value || '';
    const label = el.selectedOptions[0]?.textContent || el.value;
    if (!await confirmPopup(`تغيير دور هذا العضو إلى «${label}»؟`)) { el.value = prev; return; }
    patchUser(el.dataset.id, { role: el.value }, '', el);
  }));
  document.querySelectorAll('.toggle-user').forEach((el) => el.addEventListener('click', async () => {
    const activating = el.dataset.active !== '1';
    if (!activating && !await confirmPopup(el.dataset.role === 'confirmation'
      ? `تعطيل العامل ${el.dataset.name}؟ لن يستقبل طلبيات جديدة، وطلبياته غير المنجزة القابلة للعمل تتقسم على العمال النشطين الآخرين بنفس القواعد، وعمله السابق وأرباحه باقيان.`
      : `إيقاف حساب ${el.dataset.name}؟ لن يستطيع الدخول حتى يُفعَّل من جديد.`)) return;
    patchUser(el.dataset.id, { active: activating }, (r) => {
      if (el.dataset.role !== 'confirmation') return activating ? 'فُعّل' : 'أُوقف';
      if (activating) return 'فُعّل العامل — يستقبل الطلبيات من جديد';
      const d = r.redistribution || { reassigned: 0, unassigned: 0 };
      return `عُطّل العامل — أُعيدت قسمة ${d.reassigned} طلبية${d.unassigned ? ` و${d.unassigned} بلا إسناد لعدم وجود عامل نشط آخر` : ''}`;
    }, el);
  }));
  document.querySelectorAll('.pass-user').forEach((el) => el.addEventListener('click', () => {
    openModal(`<h2>كلمة مرور جديدة</h2><label>كلمة المرور<input type="password" id="np" minlength="10" autocomplete="new-password"></label>
      <label>تأكيد كلمة المرور<input type="password" id="np2" minlength="10" autocomplete="new-password"></label>
      <div class="modal-foot"><button type="button" class="btn" data-close-modal>إلغاء</button>
      <button type="button" class="btn primary" id="np-go">حفظ</button></div>`);
    $('#np-go').addEventListener('click', async (e) => {
      const password = $('#np').value;
      if (password.length < 10 || !/[A-Za-z\u0600-\u06FF]/.test(password) || !/\d/.test(password)) return toast('كلمة المرور 10 أحرف على الأقل وفيها حرف ورقم', true);
      if (password !== $('#np2').value) return toast('تأكيد كلمة المرور لا يطابقها', true);
      const goBtn = e.currentTarget; goBtn.disabled = true; goBtn.textContent = 'جارٍ الحفظ…';
      const r = await patchUser(el.dataset.id, { password });
      if (r) closeModal();
      else if (goBtn.isConnected) { goBtn.disabled = false; goBtn.textContent = 'حفظ'; }
    });
  }));
  document.querySelectorAll('.prod-toggle').forEach((el) => el.addEventListener('change', () => {
    const dropdown = document.querySelector(`.prod-dropdown[data-id="${el.dataset.id}"]`);
    if (!dropdown) return;
    dropdown.classList.toggle('is-disabled', !el.checked);
    dropdown.querySelector('.prod-dropdown-btn')?.setAttribute('aria-disabled', String(!el.checked));
    dropdown.querySelectorAll('.prod-check').forEach((check) => { check.disabled = !el.checked; });
    if (!el.checked) dropdown.removeAttribute('open');
  }));
  document.querySelectorAll('.prod-dropdown-btn').forEach((el) => el.addEventListener('click', (e) => {
    const dropdown = el.closest('.prod-dropdown');
    if (dropdown?.classList.contains('is-disabled')) { e.preventDefault(); return; }
    document.querySelectorAll('.prod-dropdown[open]').forEach((other) => { if (other !== dropdown) other.removeAttribute('open'); });
  }));
  document.querySelectorAll('.prod-check').forEach((el) => el.addEventListener('change', () => {
    const dropdown = document.querySelector(`.prod-dropdown[data-id="${el.dataset.id}"]`);
    if (!dropdown) return;
    const chosen = [...dropdown.querySelectorAll('.prod-check:checked')].map((check) => check.value);
    const text = dropdown.querySelector('.prod-dropdown-text');
    if (text) text.textContent = chosen.length ? chosen.join('، ') : 'اختر المنتجات';
    let count = dropdown.querySelector('.prod-dropdown-count');
    if (chosen.length && !count) {
      count = document.createElement('span'); count.className = 'prod-dropdown-count';
      dropdown.querySelector('.prod-dropdown-btn')?.insertBefore(count, dropdown.querySelector('.prod-dropdown-chevron'));
    }
    if (count) { count.textContent = chosen.length; count.hidden = !chosen.length; }
  }));
  document.querySelectorAll('.assignment-save').forEach((el) => el.addEventListener('click', () => {
    const id=el.dataset.id, toggle=document.querySelector(`.prod-toggle[data-id="${id}"]`);
    const cap=document.querySelector(`.daily-cap[data-id="${id}"]`)?.value;
    patchUser(id,{productAssignmentEnabled:!!toggle?.checked,
      assignedProducts:[...document.querySelectorAll(`.prod-check[data-id="${id}"]:checked`)].map(check=>check.value),
      dailyCap:cap===''?null:Number(cap)},'',el);
  }));
  document.querySelectorAll('.comp-type').forEach((el) => el.addEventListener('change', () => {
    const grid = el.closest('.member-work-grid');
    const salary = el.value === 'salary';
    grid?.classList.toggle('salary-mode', salary);
    const basis = grid?.querySelector('.comp-basis-field');
    if (basis) basis.hidden = salary;
    // عند اختيار راتب تظهر خانة «مبلغ الراتب» مباشرة مكان مبلغ
    // العمولة، وتختفي «على المستلمة/المؤكدة»؛ والقيمة تنتقل بين
    // الخانتين حتى لا يضيع ما كُتب عند التبديل.
    const amountField = grid?.querySelector('.comp-amount-field');
    const salaryField = grid?.querySelector('.comp-salary-amount-field');
    const amountInput = grid?.querySelector('.comp-amount');
    const salaryInput = grid?.querySelector('.comp-salary-amount');
    if (salary && amountInput && salaryInput) salaryInput.value = amountInput.value;
    if (!salary && amountInput && salaryInput) amountInput.value = salaryInput.value;
    if (amountField) amountField.hidden = salary;
    if (salaryField) salaryField.hidden = !salary;
    if (salary) salaryInput?.focus();
  }));
  document.querySelectorAll('.comp-save').forEach((el) => el.addEventListener('click', () => {
    const id = el.dataset.id;
    const compType = document.querySelector(`.comp-type[data-id="${id}"]`).value;
    patchUser(id, { compensation: {
      type: compType,
      basis: document.querySelector(`.comp-basis[data-id="${id}"]`).value,
      amount: Number(document.querySelector(compType === 'salary'
        ? `.comp-salary-amount[data-id="${id}"]` : `.comp-amount[data-id="${id}"]`).value),
      currency: document.querySelector(`.comp-currency[data-id="${id}"]`).value,
    } }, '', el);
  }));
  document.querySelectorAll('.worker-details').forEach((el) => el.addEventListener('click', async () => {
    openModal('<h2>تفاصيل العامل</h2><div class="empty">جارٍ تحميل التفاصيل…</div><div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>');
    try {
      const e = (await api(`/api/workers/${el.dataset.id}/earnings`)).earnings;
      if (!$('#modal-root #modal-scrim')) return;
      const c = e.compensation, st = e.stats;
      openModal(`<h2>تفاصيل ${esc(personDisplayName(e.user))} <span class="chip" dir="ltr">${esc(personCode(e.user))}</span></h2>
        <p class="muted">${e.user.product_assignment_enabled ? 'منتج مخصص: ' + esc(e.user.assigned_product) : 'يتقاسم دوريًا مع باقي العمال'} · ${e.user.active ? 'مفعّل' : 'موقوف'}</p>
        <div class="work-counters">
          <div class="work-counter"><b>${st.assigned}</b><span>طلبياته</span></div>
          <div class="work-counter"><b>${st.confirmed}</b><span>مؤكدة</span></div>
          <div class="work-counter"><b>${st.delivered}</b><span>مستلمة</span></div>
          <div class="work-counter warn"><b>${st.returned}</b><span>مرتجعة</span></div>
          <div class="work-counter"><b>${st.confirmationRate === null ? '—' : st.confirmationRate + '%'}</b><span>نسبة التأكيد</span></div>
          <div class="work-counter"><b>${st.deliveryRate === null ? '—' : st.deliveryRate + '%'}</b><span>نسبة التوصيل</span></div>
        </div>
        <div class="card" style="text-align:center"><div class="muted">${c.type === 'salary' ? 'الراتب الشهري' : `عمولة ${fmt(c.amount)} ${esc(c.currency)} على ${c.basis === 'confirmed' ? 'المؤكدة' : 'المستلمة'} (${e.basisCount})`}</div>
        <div style="font-size:36px;font-weight:900;color:#D9480F">${fmt(e.due)} ${esc(c.currency)}</div></div>
        <div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>`);
    } catch (err) { toast(err.message, true);
      if ($('#modal-root #modal-scrim')) openModal(`<h2>تفاصيل العامل</h2><p class="error">${esc(err.message)}</p><div class="modal-foot"><button type="button" class="btn" data-close-modal>إغلاق</button></div>`);
    }
  }));
  document.querySelectorAll('.del-user').forEach((el) => el.addEventListener('click', async () => {
    if (!await confirmPopup('حذف هذا العضو نهائيًا؟')) return;
    el.disabled = true;
    try { await api(`/api/users/${el.dataset.id}`, { method: 'DELETE' }); toast('حُذف العضو'); state.usersCache=null; preserveUi(renderMembers); }
    catch (e) { toast(e.message, true); if (el.isConnected) el.disabled = false; }
  }));
}

// ---------- الإعدادات ----------
let editingChannelId = null;
function renderChannels() {
  const list = state.channels || [];
  const editingCh = list.find((c) => c.id === editingChannelId);
  const admin = isAdmin();
  $('#content').innerHTML = `<div class="grid two${admin ? ' dorvilo-page' : ''}" style="align-items:start">
    <form class="card" id="channel-form"><h3>🛒 ${editingCh ? 'تعديل قناة بيع' : 'ربط قناة بيع جديدة'}</h3>
      ${admin ? '' : `<p class="muted">كل قناة Google Sheet مستقل. السطر الأول دائمًا أسماء الأعمدة ويُعتمد عليه،
      والسحب يبدأ من رقم السطر الذي تحدده، ويتكرر كل 3 دقائق للطلبات الجديدة فقط دون تكرار.</p>`}
      <label>اسم القناة<input id="ch-name" placeholder="مثال: متجر ليبيا الرئيسي" value="${esc(editingCh?.name || '')}" required></label>
      <label>رابط سحب الداتا (Apps Script)<input id="ch-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" dir="ltr" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(editingCh?.fetch_url || '')}" required></label>
      <label>رقم سطر بدء السحب<input id="ch-row" type="number" min="2" step="1" value="${editingCh?.start_row || 2}" required></label>
      <button class="btn primary full" type="submit">${editingCh ? '💾 حفظ تعديل القناة' : '+ ربط القناة وسحب الطلبات الآن'}</button>
      ${editingCh ? '<button class="btn full" type="button" id="ch-cancel-edit">إلغاء التعديل</button>' : ''}</form>
    <div class="card"><h3>قنوات البيع المربوطة (${list.length})</h3>
      ${list.map((c) => admin ? `<div class="order-card study-card dorvilo-channel-card">
        <div class="study-head"><b>${esc(c.name)}</b>
          <span class="chip ${c.active ? '' : 'red'}">${c.active ? 'نشطة' : 'موقوفة'}</span></div>
        <div class="study-actions">
          <button type="button" class="btn small" data-edit-channel="${c.id}">تعديل</button>
          <button type="button" class="btn small" data-sync-channel="${c.id}">↻ سحب الآن</button>
          <button type="button" class="btn small" data-toggle-channel="${c.id}">${c.active ? 'إيقاف' : 'تفعيل'}</button>
          <button type="button" class="btn danger small" data-del-channel="${c.id}">حذف</button></div></div>`
      : `<div class="order-card study-card">
        <div class="study-head"><b>🛒 ${esc(c.name)}</b>
          <span class="chip ${c.active ? '' : 'red'}">${c.active ? 'نشطة' : 'موقوفة'}</span>
          <span class="chip">من السطر ${c.start_row}</span></div>
        <div class="muted">آخر سحب: ${c.last_sync_at ? esc(new Date(c.last_sync_at).toLocaleString('ar-LY-u-nu-latn')) : '—'} · ${esc(c.last_result || '')}</div>
        <div class="study-actions">
          <button type="button" class="btn small" data-edit-channel="${c.id}">تعديل</button>
          <button type="button" class="btn small" data-sync-channel="${c.id}">↻ سحب الآن</button>
          <button type="button" class="btn small" data-toggle-channel="${c.id}">${c.active ? 'إيقاف' : 'تفعيل'}</button>
          <button type="button" class="btn danger small" data-del-channel="${c.id}">حذف</button></div></div>`).join('')
        || `<p class="muted">${admin ? 'لا قنوات بعد' : 'لا قنوات بعد — اربط أول Google Sheet من النموذج'}</p>`}
      ${list.length ? '<button type="button" class="btn primary full" id="channels-sync-all">↻ سحب كل القنوات الآن</button>' : ''}
    </div></div>`;
  $('#ch-cancel-edit')?.addEventListener('click', () => { editingChannelId = null; markUiDraftsReset($('#channel-form')); preserveUi(renderChannels); });
  document.querySelectorAll('[data-edit-channel]').forEach((el) => el.addEventListener('click', async () => {
    el.disabled = true; el.textContent = 'جارٍ التحميل…';
    editingChannelId = Number(el.dataset.editChannel);
    // رابط الشيت لا يصل في bootstrap؛ يُجلب للمدير وحده عند فتح التعديل
    try {
      const r = await api('/api/channels');
      const full = (r.channels || []).find((c) => c.id === editingChannelId);
      if (full) state.channels = state.channels.map((c) => c.id === full.id ? { ...c, fetch_url: full.fetch_url } : c);
    } catch (err) { toast(err.message, true); }
    preserveUi(renderChannels);
    $('#ch-name')?.focus({ preventScroll: true });
  }));
  $('#channel-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await busyButton(e.target.querySelector('button[type=submit]'), 'جارٍ الحفظ…', async () => {
    const body = { name: $('#ch-name').value.trim(), fetchUrl: $('#ch-url').value.trim(),
      startRow: Number($('#ch-row').value) || 2 };
    try {
      if (editingChannelId) {
        await api(`/api/channels/${editingChannelId}`, { method: 'PATCH', body });
        editingChannelId = null; toast('حُفظ تعديل القناة بنجاح');
      } else {
        const r = await api('/api/channels', { method: 'POST', body });
        toast(r.sync?.message || (r.sync?.error ? 'رُبطت القناة، خطأ سحب: ' + r.sync.error : 'رُبطت القناة'), !!r.sync?.error);
      }
      markUiDraftsReset($('#channel-form'));
      await refresh();
    } catch (err) { toast(err.message, true); }
    });
  });
  document.querySelectorAll('[data-sync-channel]').forEach((el) => el.addEventListener('click', async () => {
    await busyButton(el, 'جارٍ السحب…', async () => {
      const r = await api(`/api/channels/${el.dataset.syncChannel}/sync`, { method: 'POST' }); toast(r.message); await refresh();
    });
  }));
  document.querySelectorAll('[data-toggle-channel]').forEach((el) => el.addEventListener('click', async () => {
    const c = list.find((x) => x.id === Number(el.dataset.toggleChannel));
    if (c.active && !await confirmPopup(`إيقاف قناة «${c.name}»؟ لن تُسحب طلباتها حتى تُفعَّل من جديد.`)) return;
    el.disabled = true;
    try { await api(`/api/channels/${c.id}`, { method: 'PATCH', body: { active: !c.active } });
      toast(c.active ? 'أُوقفت القناة' : 'فُعّلت القناة'); await refresh(); }
    catch (err) { toast(err.message, true); if (el.isConnected) el.disabled = false; }
  }));
  document.querySelectorAll('[data-del-channel]').forEach((el) => el.addEventListener('click', async () => {
    const c = list.find((x) => x.id === Number(el.dataset.delChannel));
    if (!await confirmPopup(`حذف قناة «${c?.name || ''}»؟ طلباتها المسحوبة تبقى في المنصة.`)) return;
    el.disabled = true;
    try { await api(`/api/channels/${el.dataset.delChannel}`, { method: 'DELETE' });
      if (editingChannelId === Number(el.dataset.delChannel)) editingChannelId = null;
      toast('حُذفت القناة بنجاح'); await refresh(); }
    catch (err) { toast(err.message, true); if (el.isConnected) el.disabled = false; }
  }));
  $('#channels-sync-all')?.addEventListener('click', async (e) => {
    await busyButton(e.currentTarget, 'جارٍ سحب كل القنوات…', async () => {
      const r = await api('/api/channels/sync-all', { method: 'POST' });
      const added = r.results.reduce((a, x) => a + (x.inserted || 0), 0);
      toast(`سحب القنوات: ${added} طلب جديد`); await refresh();
    });
  });
}

// ---------- قسم «التطبيقات»: أول تطبيق Meta Ads ----------
// إنشاء/فتح يفتح وضع التوكن وحسابات إعلانية متعددة لنفس التوكن، واتصالات
// متعددة، وكل شيء محفوظ في قاعدة البيانات. التوكن لا يظهر بعد الحفظ أبدًا:
// «محفوظ» فقط، وتركه فارغًا عند التعديل يبقيه كما هو.
let editingMetaAppId = null;
let metaAppFormOpen = false;
function renderApps() {
  const apps = state.settings.metaApps || [];
  const editing = apps.find((a) => a.id === editingMetaAppId);
  const showForm = metaAppFormOpen || !!editing;
  if (isAdmin()) {
    // للمدير: «الإعلانات» بقالب KORVEX — الجهة اليمنى لإدخال الجديد
    // (أو تعديل المختار)، واليسرى للموجود بالاسم فقط؛ تفاصيل الاتصال
    // داخل نموذج التعديل وحده، والبيانات والوظائف كما هي.
    $('#content').innerHTML = `<div class="grid two dorvilo-page dorvilo-apps" style="align-items:start">
    <form class="card" id="meta-app-form"><h3>${editing ? 'تعديل اتصال' : 'إدخال جديد'}</h3>
      <label>اسم الاتصال<input id="meta-app-name" value="${esc(editing?.name || '')}" placeholder="Meta Ads"></label>
      <label>التوكن<input id="meta-app-token" type="password" dir="ltr" autocomplete="off" spellcheck="false"
        placeholder="${editing?.tokenSaved ? '🔒 •••••••• محفوظ — اتركه فارغًا للإبقاء عليه' : 'الصق التوكن هنا'}"></label>
      <p class="muted">التوكن يُحفظ مشفرًا في قاعدة البيانات ولا يظهر بعد الحفظ أبدًا.</p>
      <label>الحسابات الإعلانية لهذا التوكن (معرف في كل سطر)
        <textarea id="meta-app-accounts" dir="ltr" rows="4" placeholder="2295736347934484">${esc((editing?.adAccounts || []).join('\n'))}</textarea></label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="meta-app-active" ${!editing || editing.active ? 'checked' : ''} style="width:auto"> نشط (يُسحب إنفاقه)</label>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn primary" type="submit" style="flex:1">💾 حفظ</button>
        ${editing ? '<button type="button" class="btn" id="meta-app-cancel">إلغاء</button>' : ''}
      </div>
      ${state.metaError ? `<p class="muted">⚠️ ${esc(state.metaError)}</p>` : ''}
    </form>
    <div class="card"><h3>الإعلانات</h3>
      ${apps.map((a) => `<div class="order-card study-card dorvilo-app-card">
        <div class="study-head"><b>${esc(a.name)}</b>
          <span class="chip ${a.active ? '' : 'red'}">${a.active ? 'نشط' : 'موقوف'}</span>
          <span class="chip" dir="ltr" title="التوكن محفوظ مشفرًا ولا تظهر حروفه">🔒 ${a.tokenSaved ? '••••••••' : '—'}</span>
          <span class="chip">التوكن ${a.tokenSaved ? 'محفوظ' : 'غير محفوظ'}</span>
          <span class="chip">${a.adAccounts.length} حساب إعلاني</span></div>
        <div class="study-actions">
          ${metaSyncBtn(a, 'small')}
          <button type="button" class="btn small" data-edit-meta-app="${a.id}">تعديل</button>
          <button type="button" class="btn danger small" data-del-meta-app="${a.id}">حذف</button></div></div>`).join('')
        || '<p class="muted">لا اتصالات بعد</p>'}
    </div></div>`;
  } else {
  $('#content').innerHTML = `<div class="grid two" style="align-items:start">
    <div class="card"><h3>🧩 التطبيقات</h3>
      <div class="order-card study-card">
        <div class="study-head"><b>📣 Meta Ads</b>
          <span class="chip ${apps.some((a) => a.active && a.tokenSaved) ? '' : 'red'}">${apps.some((a) => a.active && a.tokenSaved) ? 'مربوط' : 'غير مربوط بعد'}</span>
          <span class="chip">${apps.length} اتصال</span></div>
        <p class="muted">توكن واحد وحسابات إعلانية متعددة لنفس التوكن، ويمكنك إنشاء
        أكثر من اتصال. عند سحب البيانات تُنسب كل حملة لمنتجها بأسماء حملاته
        في قسم «المنتجات»، وتُجمع حملات المنتج المتعددة عبر حساباته.</p>
        <button type="button" class="btn outline full" id="meta-app-create" style="margin-top:8px">+ إنشاء اتصال Meta Ads</button>
        ${state.metaError ? `<p class="muted">⚠️ ${esc(state.metaError)}</p>` : ''}
        ${state.metaErrors.length ? `<p class="muted">⚠️ ${esc(state.metaErrors[0])}</p>` : ''}
      </div>
      ${apps.map((a) => `<div class="order-card study-card">
        <div class="study-head"><b>📣 ${esc(a.name)}</b>
          <span class="chip ${a.active ? '' : 'red'}">${a.active ? 'نشط' : 'موقوف'}</span>
          <span class="chip" dir="ltr" title="التوكن محفوظ مشفرًا ولا تظهر حروفه">🔒 ${a.tokenSaved ? '••••••••' : '—'}</span>
          <span class="chip">التوكن ${a.tokenSaved ? 'محفوظ' : 'غير محفوظ'}</span></div>
        <div class="study-keys"><span>الحسابات الإعلانية (${a.adAccounts.length}):
          <span dir="ltr">${a.adAccounts.map((x) => esc(x)).join('، ') || '—'}</span></span></div>
        <div class="study-actions">
          ${metaSyncBtn(a, 'small')}
          <button type="button" class="btn small" data-edit-meta-app="${a.id}">فتح / تعديل</button>
          <button type="button" class="btn danger small" data-del-meta-app="${a.id}">حذف</button></div></div>`).join('')
        || '<p class="muted">لا اتصالات بعد — اضغط إنشاء وضع التوكن وحساباته</p>'}
    </div>
    ${showForm ? `<form class="card" id="meta-app-form"><h3>📣 ${editing ? 'تعديل اتصال Meta Ads' : 'إنشاء اتصال Meta Ads'}</h3>
      <label>اسم الاتصال<input id="meta-app-name" value="${esc(editing?.name || '')}" placeholder="Meta Ads"></label>
      <label>التوكن<input id="meta-app-token" type="password" dir="ltr" autocomplete="off" spellcheck="false"
        placeholder="${editing?.tokenSaved ? '🔒 •••••••• محفوظ — اتركه فارغًا للإبقاء عليه' : 'الصق التوكن هنا'}"></label>
      <p class="muted">التوكن يُحفظ مشفرًا في قاعدة البيانات ولا يظهر بعد الحفظ أبدًا.</p>
      <label>الحسابات الإعلانية لهذا التوكن (معرف في كل سطر)
        <textarea id="meta-app-accounts" dir="ltr" rows="4" placeholder="2295736347934484">${esc((editing?.adAccounts || []).join('\n'))}</textarea></label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="meta-app-active" ${!editing || editing.active ? 'checked' : ''} style="width:auto"> نشط (يُسحب إنفاقه)</label>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn primary" type="submit" style="flex:1">💾 حفظ</button>
        <button type="button" class="btn" id="meta-app-cancel">إلغاء</button>
      </div></form>` : `<div class="card"><h3>📣 Meta Ads</h3>
      <p class="muted">اضغط «إنشاء اتصال Meta Ads» فيفتح لك وضع التوكن وحساباته
      الإعلانية المتعددة، ثم احفظ وكل شيء يبقى في الإعدادات وقاعدة البيانات.</p></div>`}
  </div>`;
  }
  bindMetaSyncBtns();
  $('#meta-app-create')?.addEventListener('click', () => {
    editingMetaAppId = null; metaAppFormOpen = true; preserveUi(renderApps);
    $('#meta-app-token')?.focus({ preventScroll: true });
  });
  $('#meta-app-cancel')?.addEventListener('click', () => {
    editingMetaAppId = null; metaAppFormOpen = false; markUiDraftsReset($('#meta-app-form')); preserveUi(renderApps);
  });
  document.querySelectorAll('[data-edit-meta-app]').forEach((el) => el.addEventListener('click', () => {
    editingMetaAppId = Number(el.dataset.editMetaApp); metaAppFormOpen = true;
    preserveUi(renderApps);
  }));
  document.querySelectorAll('[data-del-meta-app]').forEach((el) => el.addEventListener('click', async () => {
    const app = apps.find((a) => a.id === Number(el.dataset.delMetaApp));
    if (!await confirmPopup(`حذف اتصال «${app?.name || 'Meta Ads'}» وتوكنه المحفوظ؟ حساباته لن تُسحب بعدها.`)) return;
    el.disabled = true;
    try {
      const r = await api(`/api/apps/meta-ads/${el.dataset.delMetaApp}`, { method: 'DELETE' });
      state.settings = r.settings;
      state.metaCampaigns = null; state.metaByProduct = null; state.metaPeriod = null;
      if (editingMetaAppId === Number(el.dataset.delMetaApp)) { editingMetaAppId = null; metaAppFormOpen = false; }
      toast('حُذف اتصال Meta Ads'); renderNav(); preserveUi(renderApps);
    } catch (err) { toast(err.message, true); if (el.isConnected) el.disabled = false; }
  }));
  $('#meta-app-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      name: $('#meta-app-name').value.trim(),
      token: $('#meta-app-token').value.trim(),
      adAccounts: $('#meta-app-accounts').value.split(/[\s,،;]+/).map((x) => x.trim()).filter(Boolean),
      active: $('#meta-app-active').checked,
    };
    if (!editingMetaAppId && !body.token) return toast('أدخل التوكن أولًا', true);
    if (!body.adAccounts.length) return toast('أضف حسابًا إعلانيًا واحدًا على الأقل لهذا التوكن', true);
    await busyButton(e.target.querySelector('button[type=submit]'), 'جارٍ الحفظ…', async () => {
    try {
      const r = editingMetaAppId
        ? await api(`/api/apps/meta-ads/${editingMetaAppId}`, { method: 'PATCH', body })
        : await api('/api/apps/meta-ads', { method: 'POST', body });
      state.settings = r.settings;
      state.metaCampaigns = null; state.metaByProduct = null; state.metaPeriod = null;
      editingMetaAppId = null; metaAppFormOpen = false;
      markUiDraftsReset($('#meta-app-form'));
      toast('حُفظ اتصال Meta Ads في قاعدة البيانات');
      renderNav(); preserveUi(renderApps);
    } catch (err) { toast(err.message, true); }
    });
  });
}

// ---------- حسابي (الإعدادات للمدير فقط) ----------
// نفس حقول لقطة «حسابي» بستايل KORVEX وgrid أقوى، مضافًا إليها
// الصورة الشخصية واسم المستخدم، وكلها مربوطة بقاعدة البيانات فعليًا:
// البريد واسم المستخدم والصورة تُحفظ وتظهر، وكلمة المرور تُغيَّر
// بتحقق الحالية والتأكيد مع إبطال الجلسات القديمة، ونموذج كلمة
// مرور السوبر أدمن للمدير فقط، وبطاقة أتمتة بوصف عربي ومفاتيح صغيرة، وبلا بطاقة
// نسخ قاعدة بيانات في الواجهة. الصفحة ونقاطها
// للمدير فقط ضمن قاعدة المدير فقط، وبقية إعدادات الخلفية (دراسات/
// أوزان/قنوات/إعلانات/أعضاء) باقية كما هي في تاباتها وقاعدة البيانات.
let pendingAvatar; // undefined=بلا تغيير، ''=حذف، data URI=جديدة
let pendingProfileDraft = null; // مسودة حقول الحساب حتى لا تضيع عند تغيير الصورة

// وصف عربي واضح لكل قاعدة أتمتة وإعداداتها بلغة بشرية — لا JSON خام
const AUTOMATION_DESCRIPTIONS = {
  no_answer_postpone: 'عندما لا يرد الزبون على الاتصالات المتكررة يصلك تنبيه للمتابعة، دون تغيير حالة الطلبية.',
  stuck_shipment_task: 'إذا بقي الطرد عالقًا عند شركة التوصيل مدة طويلة تُنشأ مهمة متابعة حتى لا يُنسى.',
  callback_due: 'عند حلول موعد إعادة الاتصال بزبون يصلك تنبيه في وقته.',
  confirmed_no_upload: 'إذا تأكدت طلبية ولم تُرفع لشركة التوصيل بعد مدة، يصلك تنبيه لرفعها.',
  low_stock: 'عندما يقترب مخزون متغير من النفاد يصلك تنبيه قبل أن ينتهي.',
  stale_worker: 'إذا توقف عامل تأكيد وبقيت طلبياته عالقة تُعاد قسمتها على العمال النشطين.',
  courier_note: 'عند وصول ملاحظة جديدة من ساعي التوصيل يصلك تنبيه فورًا.',
};
const automationConfigText = (config = {}) => {
  const parts = [];
  if (config.attempts != null) parts.push(`بعد ${fmt(config.attempts)} محاولات`);
  if (config.hours != null) parts.push(`بعد ${fmt(config.hours)} ساعة`);
  if (config.remaining != null) parts.push(`عند بقاء ${fmt(config.remaining)} قطعة`);
  return parts.join(' · ');
};
async function loadAdminAutomation() {
  const box = $('#admin-automation-body'); if (!box) return;
  try {
    const d = await api('/api/crm/automation');
    const switchHtml = (r) => `<button type="button" class="automation-switch" role="switch"
      aria-checked="${!!r.enabled}" aria-label="${esc(r.name)}: ${r.enabled ? 'مفعّلة، اضغط للإيقاف' : 'موقوفة، اضغط للتفعيل'}"
      data-key="${esc(r.key)}" data-enabled="${r.enabled ? 1 : 0}"
      style="flex:none;width:40px;height:22px;border-radius:999px;border:1px solid ${r.enabled ? '#1E7A46' : '#CBD5E1'};background:${r.enabled ? '#1E7A46' : '#E2E8F0'};padding:2px;cursor:pointer;display:inline-flex;justify-content:${r.enabled ? 'flex-start' : 'flex-end'};align-items:center;transition:background .15s">
      <span aria-hidden="true" style="width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(16,36,62,.18);display:block"></span></button>`;
    box.innerHTML = `<p class="muted" style="margin:0 0 12px">تعمل وحدها عند تحديث المنصة أو سحب البيانات. تلغرام: ${d.telegramConfigured ? 'مربوط من بيئة الخادم' : 'غير مربوط — التنبيهات داخل المنصة وإشعارات الجهاز'}.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:10px">
      ${(d.rules || []).map((r) => `<div style="display:flex;gap:12px;align-items:flex-start;border:1px solid #E5EAF1;border-radius:14px;padding:12px 14px;background:#FBFCFE">
        <div style="flex:1;min-width:0"><b style="display:block;line-height:1.6">${esc(r.name)}</b>
          <span class="muted" style="display:block;line-height:1.7;font-size:13px">${esc(AUTOMATION_DESCRIPTIONS[r.key] || 'قاعدة أتمتة تعمل عند تحديث المنصة أو سحب البيانات.')}</span>
          ${automationConfigText(r.config) ? `<span class="chip grey" style="margin-top:6px">${esc(automationConfigText(r.config))}</span>` : ''}
          <span class="chip ${r.enabled ? '' : 'grey'}" style="margin-top:6px">${r.enabled ? 'مفعّلة' : 'موقوفة'}</span></div>
        ${switchHtml(r)}</div>`).join('')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button type="button" class="btn outline" id="automation-run" style="color:#10243E;border-color:#10243E;background:#EEF3F9">تشغيل الأتمتة الآن</button>
        ${d.telegramConfigured ? '<button type="button" class="btn outline" id="telegram-test">اختبار تلغرام</button>' : ''}
      </div>`;
    box.querySelectorAll('.automation-switch').forEach((el) => el.addEventListener('click', async () => {
      const next = el.dataset.enabled !== '1';
      el.disabled = true; el.setAttribute('aria-busy', 'true');
      try { await api(`/api/crm/automation/${el.dataset.key}`, { method: 'PATCH', body: { enabled: next } });
        toast(next ? 'فُعّلت القاعدة' : 'أُوقفت القاعدة'); loadAdminAutomation();
      } catch (e) { toast(e.message, true); el.disabled = false; el.removeAttribute('aria-busy'); }
    }));
    $('#automation-run')?.addEventListener('click', async (e) => {
      await busyButton(e.currentTarget, 'جارٍ التشغيل…', async () => {
        const r = await api('/api/crm/automation/run', { method: 'POST', body: {} });
        toast(`نفذت الأتمتة ${r.result?.count || 0} إجراء`); loadAdminAutomation();
      });
    });
    $('#telegram-test')?.addEventListener('click', async (e) => {
      await busyButton(e.currentTarget, 'جارٍ الإرسال…', async () => {
        await api('/api/crm/telegram/test', { method: 'POST', body: {} }); toast('أُرسل تنبيه تلغرام التجريبي');
      });
    });
  } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
function renderAccountSettings() {
  const u = state.user || {};
  const avatarSrc = pendingAvatar !== undefined ? pendingAvatar : (u.avatar || '');
  const draft = pendingProfileDraft || {};
  const fullNameValue = draft.fullName !== undefined ? draft.fullName : (u.fullName || u.full_name || '');
  const usernameValue = draft.username !== undefined ? draft.username : (u.username || '');
  const emailValue = draft.email !== undefined ? draft.email : (u.email || '');
  const displayName = personDisplayName({ ...u, fullName: fullNameValue });
  const avatarInner = avatarSrc
    ? `<img class="account-avatar" src="${esc(avatarSrc)}" alt="الصورة الشخصية" width="84" height="84">`
    : `<span class="account-avatar account-avatar-letter" aria-hidden="true">${esc(displayName.trim().charAt(0).toUpperCase() || '?')}</span>`;
  const avatarHint = avatarSrc ? 'اضغط لتغيير الصورة' : 'اضغط لرفع صورة';
  const avatarHtml = `<button type="button" class="account-avatar-btn" data-account-avatar
    title="${avatarHint}" aria-label="${avatarHint}">${avatarInner}<span class="account-avatar-hint">${avatarSrc ? 'تغيير الصورة' : 'رفع صورة'}</span></button>`;
  const pwFields = (prefix) => `
      <label>كلمة المرور الحالية<input type="password" id="${prefix}-current" autocomplete="current-password" required></label>
      <label>كلمة المرور الجديدة<input type="password" id="${prefix}-new" autocomplete="new-password" minlength="10" required></label>
      <label>تأكيد كلمة المرور الجديدة<input type="password" id="${prefix}-confirm" autocomplete="new-password" minlength="10" required></label>`;
  $('#content').innerHTML = `<div class="dorvilo-page dorvilo-account">
    <section class="card account-head">
      ${avatarHtml}
      <div class="account-head-text">
        <h3>حسابي</h3>
        <p class="account-head-name">${esc(displayName)} <span class="chip">${esc(ROLE_AR[u.role] || u.role || '')}</span>${personCode(u) ? ` <span class="chip" dir="ltr">${esc(personCode(u))}</span>` : ''}</p>
        <p class="muted" dir="ltr" style="text-align:right">${esc(u.email || '—')}</p>
        ${personalPrefix() ? `<p class="muted">رابطك الشخصي: <a href="${esc(personalPrefix())}/overview" dir="ltr">${esc(personalPrefix())}/overview</a></p>` : ''}
      </div>
      ${isAdmin() ? '<span class="chip grey">إعدادات المدير والأتمتة للمدير فقط</span>' : '<span class="chip grey">بيانات حسابك فقط</span>'}
    </section>
    <div class="account-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:14px;align-items:start">
      <form class="card account-card" id="account-profile-form">
        <h3>البيانات الشخصية</h3>
        <div class="account-avatar-row">
          ${avatarHtml}
          <div class="account-avatar-actions">
            <label class="btn outline" style="margin:0">${avatarSrc ? 'تغيير الصورة' : 'رفع صورة شخصية'}
              <input type="file" id="account-avatar-file" accept="image/*" hidden></label>
            ${avatarSrc ? '<button type="button" class="btn danger small outline" id="account-avatar-delete">حذف الصورة</button>' : ''}
            <small class="muted">اضغط الصورة نفسها أو الزر لرفع صورة أو تغييرها — الضغط عليها لا يحذفها أبدًا${avatarSrc ? '، والحذف من زر «حذف الصورة» فقط' : ''}. تُضغط في متصفحك وتُحفظ في قاعدة البيانات وتظهر في الجانب.</small>
          </div>
        </div>
        <label>الاسم الكامل<input id="account-full-name" value="${esc(fullNameValue)}" autocomplete="name" maxlength="80" required placeholder="الاسم الكامل"></label>
        <label>اسم المستخدم للدخول<input id="account-username" value="${esc(usernameValue)}" autocomplete="username" required></label>
        <label>البريد الإلكتروني<input id="account-email" type="email" dir="ltr" value="${esc(emailValue)}" autocomplete="email" placeholder="name@example.com"></label>
        <label>كلمة المرور الحالية <small class="muted">(عند تغيير اسم المستخدم أو البريد)</small>
          <input type="password" id="account-current" autocomplete="current-password"></label>
        <button class="btn primary full" type="submit">حفظ البيانات</button>
      </form>
      <form class="card account-card" id="account-password-form">
        <h3>تغيير كلمة المرور</h3>
        ${pwFields('account-pw')}
        <p class="muted">بعد الحفظ تُبطل كل الجلسات القديمة ويبقى هذا الجهاز وحده داخلًا.</p>
        <button class="btn primary full" type="submit">تغيير كلمة المرور</button>
      </form>
      ${isAdmin() ? `<form class="card account-card" id="super-password-form">
        <h3>كلمة مرور السوبر أدمن</h3>
        ${pwFields('super-pw')}
        <p class="muted">للمدير فقط. هي كلمة مرور حساب المدير نفسه، إذ لا دور أعلى منه في المنصة؛ بعد الحفظ تُبطل كل الجلسات القديمة ويبقى هذا الجهاز وحده داخلًا.</p>
        <button class="btn primary full" type="submit">تغيير كلمة مرور السوبر أدمن</button>
      </form>` : ''}
      ${isAdmin() ? `<div class="card account-card" id="admin-automation-card" style="grid-column:1/-1"><h3>قواعد الأتمتة بلا كود</h3>
        <div id="admin-automation-body"><p class="muted">جارٍ التحميل…</p></div></div>` : ''}
    </div>
  </div>`;
  const applyUser = (r) => {
    if (r.user) state.user = r.user;
    pendingAvatar = undefined; pendingProfileDraft = null;
    renderUserBox(); preserveUi(renderAccountSettings);
  };
  const captureProfileDraft = () => {
    pendingProfileDraft = {
      fullName: $('#account-full-name')?.value ?? fullNameValue,
      username: $('#account-username')?.value ?? usernameValue,
      email: $('#account-email')?.value ?? emailValue,
    };
  };
  $('#account-avatar-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    captureProfileDraft();
    try {
      pendingAvatar = await compressAvatar(file);
      preserveUi(renderAccountSettings);
      toast('الصورة جاهزة — اضغط «حفظ البيانات» لحفظها في قاعدة البيانات');
    } catch (err) { toast(err.message, true); }
  });
  document.querySelectorAll('[data-account-avatar]').forEach((el) => el.addEventListener('click', () => {
    captureProfileDraft();
    $('#account-avatar-file')?.click(); // الضغط يغيّر/يرفع فقط، لا يحذف أبدًا
  }));
  $('#account-avatar-delete')?.addEventListener('click', async () => {
    captureProfileDraft();
    if (!await confirmPopup('حذف الصورة الشخصية؟ ستُحذف نهائيًا من حسابك عند ضغط «حفظ البيانات».')) return;
    pendingAvatar = ''; preserveUi(renderAccountSettings);
    toast('ستُحذف الصورة عند ضغط «حفظ البيانات»');
  });
  $('#account-profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    await busyButton(btn, 'جارٍ الحفظ…', async () => {
      const body = {
        fullName: $('#account-full-name').value.trim(),
        username: $('#account-username').value.trim(),
        email: $('#account-email').value.trim(),
        currentPassword: $('#account-current').value,
      };
      if (pendingAvatar !== undefined) body.avatar = pendingAvatar;
      const r = await api('/api/account', { method: 'PATCH', body });
      markUiDraftsReset(e.target);
      applyUser(r);
      toast('حُفظت بيانات الحساب في قاعدة البيانات');
    });
  });
  const bindPasswordForm = (formId, prefix, scope) => {
    $(formId).addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = $(`#${prefix}-current`).value;
      const newPassword = $(`#${prefix}-new`).value;
      const confirmPassword = $(`#${prefix}-confirm`).value;
      if (newPassword.length < 10 || !/[A-Za-z\u0600-\u06FF]/.test(newPassword) || !/\d/.test(newPassword)) return toast('كلمة المرور الجديدة 10 أحرف على الأقل وفيها حرف ورقم', true);
      if (newPassword !== confirmPassword) return toast('تأكيد كلمة المرور لا يطابق كلمة المرور الجديدة', true);
      const btn = e.target.querySelector('button[type=submit]');
      await busyButton(btn, 'جارٍ التغيير…', async () => {
        const r = await api('/api/account/password', { method: 'POST',
          body: { scope, currentPassword, newPassword, confirmPassword } });
        markUiDraftsReset(e.target);
        applyUser(r);
        toast(r.message || 'تغيّرت كلمة المرور وأُبطلت كل الجلسات القديمة');
      });
    });
  };
  bindPasswordForm('#account-password-form', 'account-pw', 'account');
  if (isAdmin()) bindPasswordForm('#super-password-form', 'super-pw', 'super');
  if (isAdmin()) loadAdminAutomation();
}
// ضغط الصورة الشخصية في المتصفح: قصّ مربع من الوسط وتصغير إلى
// 256px بصيغة WebP (أو JPEG)، فلا تُحفظ صورة خام كبيرة في القاعدة.
async function compressAvatar(file) {
  if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة');
  if (file.size > 15 * 1024 * 1024) throw new Error('الصورة كبيرة جدًا (الحد 15MB)');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('تعذر قراءة الصورة'));
      im.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('تعذر قراءة الصورة');
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    canvas.getContext('2d').drawImage(img,
      (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
      0, 0, 256, 256);
    const webp = canvas.toDataURL('image/webp', 0.82);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

let editingAccIndex = -1;
function renderSettings() {
  if (isAdmin() || isConfirmation()) return preserveUi(renderAccountSettings);

  const s = state.settings;
  const channels = state.channels || [];
  const metaApps = s.metaApps || [];
  const navBtn = (id, icon, label, count) => `<button type="button" data-settings-nav="${id}" class="${id === 'settings-general' ? 'active' : ''}"${id === 'settings-general' ? ' aria-current="true"' : ''}><span aria-hidden="true">${icon}</span> ${label}${count == null ? '' : `<span class="n">${count}</span>`}</button>`;
  $('#content').innerHTML = `<div class="settings-layout">
    <nav class="settings-nav" aria-label="أقسام الإعدادات">
      <div class="settings-nav-title">⚙️ الإعدادات</div>
      ${navBtn('settings-general', '⚙️', 'عام')}
      ${navBtn('settings-channels', '🛒', 'قنوات البيع', channels.length)}
      ${navBtn('settings-apps', '🧩', 'التطبيقات', metaApps.length)}
      ${navBtn('settings-members', '👥', 'الأعضاء والأدوار')}
      ${navBtn('settings-studies', '📚', 'الدراسات والحسابات الإعلانية', (s.studies || []).length)}
    </nav>
    <div class="settings-sections">
    <section class="settings-section" id="settings-general">
      <div class="settings-section-head"><h2>⚙️ عام</h2>
        <p>حالة ربط المنصة وأوزان المنتجات عند الرفع لشركة التوصيل.</p></div>
      <div class="settings-cards">
    <div class="card"><h3>حالة الربط</h3>
      <p>Google Sheet: ${s.sheetConfigured ? '<span class="chip">مربوط</span>' : '<span class="chip red">غير مربوط</span>'}</p>
      <p>شركة التوصيل: ${s.deliveryConfigured ? '<span class="chip">مربوطة</span>' : '<span class="chip red">غير مربوطة</span>'}</p>
      <p class="muted">روابط الربط مدمجة في الكود مباشرة، لا حاجة لإدخال أي شيء هنا.</p>
      <p class="muted">قاعدة البيانات ملف SQLite داخل المشروع: data/app.db — انسخه احتياطيًا بانتظام.</p>
      <button type="button" class="btn primary full" id="settings-sync">↻ مزامنة الشيت الآن</button></div>
    <form class="card" id="weights-form"><h3>⚖️ أوزان المنتجات (كغ)</h3>
      ${state.products.map((p) => `<label>${esc(p)}<input type="number" step="0.1" min="0.1" class="weight-inp" data-product="${esc(p)}" value="${s.productWeights?.[p] || 1}"></label>`).join('') || '<p class="muted">لا منتجات بعد — زامِن الشيت أولًا</p>'}
      <button class="btn primary full" type="submit">حفظ الأوزان</button></form>
      </div></section>
    <section class="settings-section" id="settings-channels">
      <div class="settings-section-head"><h2>🛒 قنوات البيع</h2>
        <p>كل قناة Google Sheet مستقل، تُسحب طلباتها كل 3 دقائق دون تكرار.</p></div>
      <div class="card">
        <div class="settings-summary">
          <span class="chip">${channels.length} قناة مربوطة</span>
          <span class="chip">${channels.filter((c) => c.active).length} نشطة</span>
          ${channels.length ? '' : '<span class="chip red">لا قنوات بعد</span>'}</div>
        <p class="muted">الربط والتعديل والسحب الفوري والإيقاف والحذف من صفحة قنوات البيع.</p>
        <a class="btn primary full" href="${routeFor('channels')}">🛒 فتح قنوات البيع</a></div>
    </section>
    <section class="settings-section" id="settings-apps">
      <div class="settings-section-head"><h2>🧩 التطبيقات</h2>
        <p>اتصالات Meta Ads: توكن واحد وحسابات إعلانية متعددة لنفس التوكن.</p></div>
      <div class="card">
        <div class="settings-summary">
          <span class="chip ${metaApps.some((x) => x.active && x.tokenSaved) ? '' : 'red'}">${metaApps.some((x) => x.active && x.tokenSaved) ? 'Meta Ads مربوط' : 'Meta Ads غير مربوط بعد'}</span>
          <span class="chip">${metaApps.length} اتصال</span></div>
        <p class="muted">إنشاء الاتصالات وتعديلها وحذفها وسحب البيانات من صفحة التطبيقات، والتوكن محفوظ مشفرًا ولا يظهر بعد الحفظ.</p>
        <a class="btn primary full" href="${routeFor('apps')}">🧩 فتح التطبيقات</a></div>
    </section>
    <section class="settings-section" id="settings-members">
      <div class="settings-section-head"><h2>👥 الأعضاء والأدوار</h2>
        <p>المدير كل شيء، عامل التأكيد حالات ما قبل الشحن والرفع بعد التأكيد، عامل الشحن الرفع والأسعار والتتبع، والمشاهدة قراءة فقط.</p></div>
      <div class="card">
        <div class="settings-summary">
          <span class="chip">👑 مدير</span><span class="chip">✅ عامل تأكيد</span>
          <span class="chip">🚚 عامل شحن</span><span class="chip">👁️ مشاهدة</span></div>
        <p class="muted">إضافة الأعضاء وتغيير أدوارهم وإيقافهم وكلمات مرورهم وحذفهم من صفحة الأعضاء والعمال.</p>
        <a class="btn primary full" href="${routeFor('members')}">👥 فتح الأعضاء والأدوار</a></div>
    </section>
    <section class="settings-section" id="settings-studies">
      <div class="settings-section-head"><h2>📚 الدراسات والحسابات الإعلانية</h2>
        <p>قوالب الدراسة تربط منتج الشيت بكلمات شركة التوصيل وحملات الإعلانات، والحسابات القديمة تبقى تعمل كما كانت.</p></div>
      <div class="settings-cards">
    <div class="card"><h3>📚 قوالب الدراسة</h3>
      <p class="muted">كل دراسة تربط منتج الشيت بكلمات شركة التوصيل وكلمات حملات الإعلانات.</p>
      <div id="studies-list">${[...(s.studies || [])].map((st2, i) => ({ st2, i }))
        .sort((a, b) => String(a.st2.name).localeCompare(String(b.st2.name), 'ar'))
        .map(({ st2, i }) => `<div class="order-card study-card">
        <div class="study-head"><b>📦 ${esc(st2.name)}</b>
          <span class="chip">جملة: ${fmt(st2.wholesale || 0)}</span>
          <span class="chip ${Number(st2.stock || 0) > 0 ? '' : 'red'}">مخزون: ${fmt(st2.stock || 0)}</span></div>
        <div class="study-keys">
          <span>🟢 شيت: ${esc(st2.sheetKeywords || '—')}</span>
          <span>🚚 توصيل: ${esc(st2.deliveryKeywords || '—')}</span>
          <span>📣 إعلانات: ${esc(st2.adsKeywords || '—')}</span>
          <span>🎨 ألوان: ${esc(variantList(st2.colors).join('، ') || '—')}</span>
          <span>📐 مقاسات: ${esc(variantList(st2.sizes).join('، ') || '—')}</span></div>
        <div class="study-actions"><button type="button" class="btn small" data-edit-study="${i}">تعديل</button>
        <button type="button" class="btn danger small" data-del-study="${i}">حذف</button></div></div>`).join('') || '<p class="muted">لا دراسات بعد — أضف أول منتج</p>'}</div>
      <button type="button" class="btn primary full" id="add-study">+ إضافة دراسة</button></div>
    <div class="card"><h3>📣 الحسابات الإعلانية (ميتا)</h3>
      <p>Meta Ads: ${s.metaConfigured ? '<span class="chip">مربوط</span>' : '<span class="chip red">غير مربوط</span>'}
      <span class="muted">التوكن وحساباته من قسم «التطبيقات» في الجانب، وهذه الحسابات القديمة تبقى تعمل كما كانت.</span></p>
      <div>${(s.legacyAdAccounts ?? s.adAccounts ?? []).map((a, i) => `<div class="order-card" style="margin-bottom:8px"><b dir="ltr">${esc(a)}</b>
        <button type="button" class="btn small" data-edit-acc="${i}">تعديل</button>
        <button type="button" class="btn danger small" data-del-acc="${i}">حذف</button></div>`).join('') || '<p class="muted">لا حسابات قديمة بعد</p>'}</div>
      <label>معرف الحساب الإعلاني<input id="acc-id" dir="text" inputmode="numeric" autocomplete="off" spellcheck="false" dir="ltr" placeholder="2295736347934484"></label>
      <button type="button" class="btn primary full" id="add-acc">+ إضافة حساب</button></div>
      </div></section>
    </div></div>
  <div class="modal-scrim" id="study-modal" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="study-modal-title" tabindex="-1"><h3 id="study-modal-title">إضافة دراسة</h3>
    <label>اسم المنتج / الدراسة<input id="st-name" placeholder="أداة كويرات اللحم"></label>
    <label>كلمات منه في Google Sheet (بفواصل)<input id="st-sheet" placeholder="كويرات, أداة"></label>
    <label>كلمات منه في شركة التوصيل<input id="st-delivery" placeholder="التكوير"></label>
    <label>كلمات منه في الإعلانات Ads<input id="st-ads" dir="ltr" placeholder="Korat, viande"></label>
    <label>الألوان (بفواصل)<input id="st-colors" placeholder="أسود, أزرق ليلي"></label>
    <label>المقاسات (بفواصل)<input id="st-sizes" placeholder="1, 2, 3, 4"></label>
    <label>سعر الجملة (دينار ليبي)<input id="st-wholesale" type="number" step="0.01" min="0" placeholder="45"></label>
    <label>المخزون الحالي عندك الآن (قطعة)<input id="st-stock" type="number" step="1" min="0" placeholder="200"></label>
    <p class="muted">يُخصم منه فقط ما يُرفع لشركة التوصيل بعد حفظ هذا الرقم، ويُضاف ما يرجع إليك مرتجعًا. الشحنات القديمة لا تُخصم.</p>
    <button type="button" class="btn primary full" id="st-save">حفظ الدراسة</button>
    <button type="button" class="btn full" id="st-cancel">إلغاء</button></div></div>`;
  document.querySelectorAll('[data-settings-nav]').forEach((el) => el.addEventListener('click', () => {
    document.querySelectorAll('[data-settings-nav]').forEach((x) => { x.classList.toggle('active', x === el); if (x === el) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
    document.getElementById(el.dataset.settingsNav)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  $('#settings-sync').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'جارٍ المزامنة…';
    try { const r = await api('/api/sync/sheet', { method: 'POST' }); toast(r.message); await refresh(); }
    catch (err) { toast(err.message, true); preserveUi(renderSettings); }
  });
  $('#weights-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await busyButton(e.target.querySelector('button[type=submit]'), 'جارٍ الحفظ…', async () => {
    const productWeights = {};
    document.querySelectorAll('.weight-inp').forEach((el) => { productWeights[el.dataset.product] = Number(el.value) || 1; });
    try { const r = await api('/api/settings', { method: 'PUT', body: { productWeights } }); state.settings = r.settings; markUiDraftsReset(e.target); toast('حُفظت الأوزان'); }
    catch (err) { toast(err.message, true); }
    });
  });
  const saveSettings = async (patch) => {
    const r = await api('/api/settings', { method: 'PUT', body: patch });
    state.settings = r.settings; state.metaCampaigns = null; state.metaByProduct = null; state.metaPeriod = null; preserveUi(renderSettings); toast('تحدّثت المعلومات فورًا');
  };
  let editingStudy = -1;
  let studyOpener = null;
  const openStudyModal = (opener) => {
    studyOpener = opener || document.activeElement;
    $('#study-modal').hidden = false;
    if (window.matchMedia('(pointer: fine)').matches) $('#st-name')?.focus({ preventScroll: true });
    else $('#study-modal .modal')?.focus({ preventScroll: true });
  };
  const closeStudyModal = () => {
    $('#study-modal').hidden = true;
    if (studyOpener && document.contains(studyOpener)) studyOpener.focus({ preventScroll: true });
    studyOpener = null;
  };
  $('#study-modal').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeStudyModal(); return; }
    if (e.key !== 'Tab') return;
    const focusable = [...$('#study-modal').querySelectorAll('button, input, select, textarea')]
      .filter((el) => !el.disabled && el.getClientRects().length);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus({ preventScroll: true }); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus({ preventScroll: true }); }
  });
  $('#study-modal').addEventListener('click', (e) => { if (e.target.id === 'study-modal') closeStudyModal(); });
  $('#add-study').addEventListener('click', (e) => { editingStudy = -1; $('#study-modal-title').textContent = 'إضافة دراسة';
    ['st-name','st-sheet','st-delivery','st-ads','st-colors','st-sizes','st-wholesale','st-stock'].forEach((id) => { $('#' + id).value = ''; });
    openStudyModal(e.currentTarget); });
  document.querySelectorAll('[data-edit-study]').forEach((el) => el.addEventListener('click', () => {
    editingStudy = Number(el.dataset.editStudy);
    $('#study-modal-title').textContent = 'تعديل دراسة';
    const st2 = (s.studies || [])[editingStudy] || {};
    $('#st-name').value = st2.name || ''; $('#st-sheet').value = st2.sheetKeywords || '';
    $('#st-delivery').value = st2.deliveryKeywords || ''; $('#st-ads').value = st2.adsKeywords || '';
    $('#st-colors').value = variantList(st2.colors).join(', '); $('#st-sizes').value = variantList(st2.sizes).join(', ');
    $('#st-wholesale').value = st2.wholesale || ''; $('#st-stock').value = st2.stock || '';
    openStudyModal(el);
  }));
  $('#st-cancel').addEventListener('click', closeStudyModal);
  $('#st-save').addEventListener('click', async (e) => {
    const saveBtn = e.currentTarget; if (saveBtn.disabled) return;
    const prevStudy = editingStudy >= 0 ? (s.studies || [])[editingStudy] : null;
    const stockVal = Number($('#st-stock').value) || 0;
    const study = { name: $('#st-name').value.trim(), sheetKeywords: $('#st-sheet').value.trim(),
      deliveryKeywords: $('#st-delivery').value.trim(), adsKeywords: $('#st-ads').value.trim(),
      colors: $('#st-colors').value.trim(), sizes: $('#st-sizes').value.trim(),
      wholesale: Number($('#st-wholesale').value) || 0, stock: stockVal,
      // لحظة ضبط المخزون الحالي: تتجدد فقط إن تغيّر الرقم، حتى لا يُعاد ضبط التزامن عند تعديل آخر
      stockBaselineAt: (prevStudy && Number(prevStudy.stock || 0) === stockVal && prevStudy.stockBaselineAt)
        ? prevStudy.stockBaselineAt : new Date().toISOString() };
    if (!study.name) return toast('أدخل اسم الدراسة', true);
    const studies = [...(s.studies || [])];
    if (editingStudy >= 0) studies[editingStudy] = study; else studies.push(study);
    saveBtn.disabled = true; saveBtn.textContent = 'جارٍ الحفظ…';
    try { markUiDraftsReset($('#study-modal')); await saveSettings({ studies }); toast('حُفظت الدراسة'); }
    catch (err) { toast(err.message, true); if (saveBtn.isConnected) { saveBtn.disabled = false; saveBtn.textContent = 'حفظ الدراسة'; } }
  });
  document.querySelectorAll('[data-del-study]').forEach((el) => el.addEventListener('click', async () => {
    const st2 = (s.studies || [])[Number(el.dataset.delStudy)];
    if (!await confirmPopup(`حذف دراسة «${st2?.name || ''}» نهائيًا؟`)) return;
    el.disabled = true;
    const studies = [...(s.studies || [])]; studies.splice(Number(el.dataset.delStudy), 1);
    try { await saveSettings({ studies }); toast('حُذفت الدراسة بنجاح'); }
    catch (err) { toast(err.message, true); if (el.isConnected) el.disabled = false; }
  }));
  $('#add-acc').addEventListener('click', async (e) => {
    const addBtn = e.currentTarget; if (addBtn.disabled) return;
    const id = $('#acc-id').value.trim().replace(/^act_/, '');
    if (!/^\d+$/.test(id)) return toast('معرف حساب غير صحيح', true);
    const legacy = s.legacyAdAccounts ?? s.adAccounts ?? [];
    const next = editingAccIndex >= 0
      ? legacy.map((a, i) => (i === editingAccIndex ? id : a)) : [...legacy, id];
    addBtn.disabled = true;
    try { markUiDraftsReset($('#acc-id')); await saveSettings({ adAccounts: [...new Set(next)] });
      toast(editingAccIndex >= 0 ? 'حُفظ تعديل الحساب' : 'أُضيف الحساب'); editingAccIndex = -1; }
    catch (err) { toast(err.message, true); if (addBtn.isConnected) addBtn.disabled = false; }
  });
  document.querySelectorAll('[data-edit-acc]').forEach((el) => el.addEventListener('click', () => {
    editingAccIndex = Number(el.dataset.editAcc);
    $('#acc-id').value = (s.legacyAdAccounts ?? s.adAccounts ?? [])[editingAccIndex] || '';
    $('#add-acc').textContent = '💾 حفظ تعديل الحساب';
    $('#acc-id').focus({ preventScroll: true });
  }));
  document.querySelectorAll('[data-del-acc]').forEach((el) => el.addEventListener('click', async () => {
    const legacy = s.legacyAdAccounts ?? s.adAccounts ?? [];
    if (!await confirmPopup(`حذف الحساب الإعلاني ${legacy[Number(el.dataset.delAcc)] || ''} من الإعدادات؟`)) return;
    el.disabled = true;
    const adAccounts = [...legacy]; adAccounts.splice(Number(el.dataset.delAcc), 1);
    try { await saveSettings({ adAccounts }); toast('حُذف الحساب بنجاح'); }
    catch (err) { toast(err.message, true); if (el.isConnected) el.disabled = false; }
  }));
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  // بطاقات نوع الدخول وأزرار الإرسال لا تأخذ مؤشر تحميل قبل أن
  // يبدأ عمل فعلي؛ التحقق الفارغ يجب ألا يبدو كأنه جارٍ الإرسال.
  if (!btn || btn.disabled || btn.matches('[data-auth-role], button[type="submit"]')) return;
  btn.classList.add('loading');
  setTimeout(() => btn.classList.remove('loading'), 1200);
});
document.querySelector('.skip-link')?.addEventListener('click', (e) => {
  e.preventDefault();
  $('#content')?.focus({ preventScroll: false });
});
init().catch((e) => { document.body.innerHTML = `<div class="empty">تعذر تحميل المنصة: ${esc(e.message)}</div>`; });

// دورة مصادر واحدة كل 3 دقائق أثناء فتح المنصة، لكل الأدوار: ريكوست
// حرفي لجلب الداتا الجديدة من المصادر المعروفة كلها — الشيت (قنوات
// البيع أو الشيت المباشر، مسار واحد من الخادم)، شركة التوصيل، وAds
// Manager — ثم عرض صامت في مكانه إن تغير شيء فقط، دون توست ودون أن
// ينتبه صاحب الشغل أن الواجهة تحدثت. الاستحقاق في الخادم (شيت ~3
// دقائق، شركة وAds كل 5 دقائق) يمنع تكرار الجلب مع تعدد الحسابات
// المفتوحة، ومؤقّتات الخادم نفسها تعمل ولو أُغلقت الواجهة.
let sourcesAutoSyncRunning = false;
// يبدأ العدّ من فتح الصفحة: أول دورة مصادر بعد 3 دقائق، لا فور أول
// focus/رجوع للتبويب فتزاحم تحميل اللوحة الأولى على قفل الخادم
let lastSourcesSyncAt = Date.now();
async function syncSourcesAutomatic(dueOnly = true) {
  if (!state.user || sourcesAutoSyncRunning) return;
  if (document.visibilityState === 'hidden') return;
  sourcesAutoSyncRunning = true;
  lastSourcesSyncAt = Date.now();
  try {
    const [sheet, company] = await Promise.all([
      api('/api/sync/sheet', { method: 'POST', body: { dueOnly }, timeoutMs: 60000 }).catch(() => null),
      api('/api/shipments/refresh', { method: 'POST', body: { dueOnly: true }, timeoutMs: 120000 }).catch(() => null),
      pollMetaSpendAutomatic().catch(() => null),
    ]);
    const changed = (sheet?.inserted > 0)
      || (company && !company.skipped
        && (company.changed > 0 || company.imported > 0 || company.detectedPayout));
    if (changed) await refresh(true);
    else if (sheet?.results?.length && state.view === 'channels') render();
  } catch { /* صامت: المحاولة التالية بعد 3 دقائق */ }
  finally { sourcesAutoSyncRunning = false; }
}
setInterval(() => { void syncSourcesAutomatic(true); }, 3 * 60 * 1000);
// الرجوع للتبويب بعد غياب 3 دقائق فأكثر: دورة مصادر فورية
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible'
      && Date.now() - lastSourcesSyncAt >= 3 * 60 * 1000) void syncSourcesAutomatic(true);
});
window.addEventListener('focus', () => {
  if (Date.now() - lastSourcesSyncAt >= 3 * 60 * 1000) void syncSourcesAutomatic(true);
});

// الخادم يسحب Ads Manager أوتوماتيكيًا كل 5 دقائق ويحفظ اللقطات؛
// الواجهة المفتوحة تستطلعها صامتًا كل دقيقة فتتحدث الخانات في مكانها
// عند وصول سحب جديد، دون توست ودون تحديث الصفحة
setInterval(() => { void pollMetaSpendAutomatic(); }, 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void pollMetaSpendAutomatic();
});
window.addEventListener('focus', () => { void pollMetaSpendAutomatic(); });

// البيانات تتحدث وحدها في الواجهة كل 5 دقائق: جلب صامت من قاعدة
// البيانات (bootstrap قراءة فقط، لا يضاعف ولا يمسح) ويُعرض في مكانه
// دون فقدان كتابة جارية أو فلتر أو تحديد أو تمرير؛ إن كان بوب أب
// مفتوحًا أو كتابة جارية يُؤجَّل العرض حتى الإغلاق/ترك الخانة.
let autoDataRefreshRunning = false;
let lastAutoDataRefreshAt = Date.now();
async function autoRefreshData() {
  if (!state.user || autoDataRefreshRunning) return false;
  autoDataRefreshRunning = true;
  try { await refresh(true); lastAutoDataRefreshAt = Date.now(); return true; }
  catch { return false; /* صامت: المحاولة التالية بعد 5 دقائق أو مع النبضة */ }
  finally { autoDataRefreshRunning = false; }
}
setInterval(() => { void autoRefreshData(); }, 5 * 60 * 1000);
// الرجوع للتبويب بعد غياب 5 دقائق فأكثر: تحديث فوري بدل انتظار المؤقّت
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible'
      && Date.now() - lastAutoDataRefreshAt >= 5 * 60 * 1000) void autoRefreshData();
});
document.addEventListener('focusout', () => {
  // مهلة قصيرة حتى تكتمل ضغطة زر الحفظ بعد ترك الخانة، فلا يمسح
  // العرض المؤجَّل النموذج قبل أن يقرأ الزر قيمه
  setTimeout(() => {
    if (!pendingSilentRefresh || $('#modal-root')?.children.length) return;
    if (['INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(document.activeElement?.tagName || '')) return;
    pendingSilentRefresh = false;
    renderNav(); render();
  }, 350);
});
