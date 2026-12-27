// عميل E-com Delivery API v2 (الجزائر) — أول شركة جزائرية في KORVEX.
// الوثائق من صفحة Développement: https://www.ecom-dz.com/developpement
// القاعدة https://ecom-dz.com/api_v2، والمصادقة بهيدرين: X-API-Key
// (KEY) وX-API-Token (Token). إنشاء طرد: POST /colis بجسم مصفوفة
// فيها عنصر واحد {nom_complet, mobile_1, id_wilaya, commune, adresse,
// article, quantite, ref_article, total, stopdesk, code_stopdesk,
// note_fournisseur, id_externe, confirmee} والرد {resultats:[{ok,
// tracking, code, erreur}]}. الولاية برقمها الرسمي، والبلدية باسمها
// كما هي في GET /communes?id_wilaya=، والمجموع total هو مبلغ COD
// الكلي الذي يُحصَّل من الزبون (دج، عدد صحيح). confirmee=1 يجعل
// الطرد «En Traitement» مباشرة لأن الطلبية مؤكدة عندنا أصلًا.

export const ECOM_BASE_URL = 'https://ecom-dz.com/api_v2';

// أسماء الولايات بالعربية برقمها الرسمي (58) لحسم اسم عربي مكتوب في
// الطلبية إلى id_wilaya؛ قائمة الشركة GET /wilayas تعطي libelle
// فرنسيًا غالبًا فلا يكفي وحده للمطابقة العربية.
export const DZ_WILAYAS_AR = {
  1: 'أدرار', 2: 'الشلف', 3: 'الأغواط', 4: 'أم البواقي', 5: 'باتنة',
  6: 'بجاية', 7: 'بسكرة', 8: 'بشار', 9: 'البليدة', 10: 'البويرة',
  11: 'تمنراست', 12: 'تبسة', 13: 'تلمسان', 14: 'تيارت', 15: 'تيزي وزو',
  16: 'الجزائر', 17: 'الجلفة', 18: 'جيجل', 19: 'سطيف', 20: 'سعيدة',
  21: 'سكيكدة', 22: 'سيدي بلعباس', 23: 'عنابة', 24: 'قالمة',
  25: 'قسنطينة', 26: 'المدية', 27: 'مستغانم', 28: 'المسيلة',
  29: 'معسكر', 30: 'ورقلة', 31: 'وهران', 32: 'البيض', 33: 'إليزي',
  34: 'برج بوعريريج', 35: 'بومرداس', 36: 'الطارف', 37: 'تندوف',
  38: 'تيسمسيلت', 39: 'الوادي', 40: 'خنشلة', 41: 'سوق أهراس',
  42: 'تيبازة', 43: 'ميلة', 44: 'عين الدفلى', 45: 'النعامة',
  46: 'عين تموشنت', 47: 'غرداية', 48: 'غليزان', 49: 'تيميمون',
  50: 'برج باجي مختار', 51: 'أولاد جلال', 52: 'بني عباس',
  53: 'عين صالح', 54: 'عين قزام', 55: 'تقرت', 56: 'جانت',
  57: 'المغير', 58: 'المنيعة',
};

export function normalizeDzName(value) {
  return String(value || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[ً-ٰٟ]/g, '').replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim()
    .replace(/^ال/, '').replace(/\s+/g, ' ');
}

// هاتف جزائري محلي: 05/06/07 + 8 أرقام، يقبل +213 و00213 والمسافات.
export function normalizeDzPhone(value) {
  let ph = String(value || '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/\.0+$/, '').replace(/[^\d]/g, '');
  if (ph.startsWith('00213')) ph = ph.slice(5);
  else if (ph.startsWith('213') && ph.length === 12) ph = ph.slice(3);
  if (ph.length === 9 && /^[567]/.test(ph)) ph = '0' + ph;
  return /^0[567]\d{8}$/.test(ph) ? ph : '';
}

// حسم الولاية: رقم رسمي، أو اسم عربي من الجدول، أو libelle الشركة.
export function resolveDzWilayaId(value, companyWilayas = []) {
  const raw = String(value || '').trim();
  const num = raw.match(/\d{1,2}/);
  if (/^\d{1,2}$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 69) return Number(raw);
  const key = normalizeDzName(raw);
  if (!key) return null;
  for (const [id, name] of Object.entries(DZ_WILAYAS_AR)) {
    if (normalizeDzName(name) === key) return Number(id);
  }
  for (const w of companyWilayas || []) {
    if (normalizeDzName(w?.libelle || w?.name) === key && Number(w?.id) > 0) return Number(w.id);
  }
  if (num && Number(num[0]) >= 1 && Number(num[0]) <= 69
    && key.replace(/\d+/g, '').trim() === '') return Number(num[0]);
  return null;
}

// حسم البلدية باسمها كما تعرفه الشركة حرفيًا (commune نص لا معرف).
export function resolveDzCommuneName(value, companyCommunes = []) {
  const key = normalizeDzName(value);
  if (!key) return '';
  for (const c of companyCommunes || []) {
    const name = String(c?.commune || c?.nom || c?.libelle || c?.name || '').trim();
    if (name && normalizeDzName(name) === key) return name;
  }
  return '';
}

export function ecomErrorMessage(body, status) {
  const err = body && typeof body === 'object'
    ? (body.error || body.detail?.error || null) : null;
  if (err) {
    const details = Array.isArray(err.details)
      ? err.details.map((d) => [d?.champ, d?.raison].filter(Boolean).join(': '))
        .filter(Boolean) : [];
    const msg = [err.message, ...details].filter(Boolean).join(' — ');
    if (msg) return msg;
    if (err.code) return String(err.code);
  }
  if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 300);
  return `E-com Delivery ردّت بخطأ ${status || ''}`.trim();
}

export class EcomDelivery {
  constructor({ apiKey, apiToken, fetchImpl = fetch }) {
    this.apiKey = String(apiKey || '').trim();
    this.apiToken = String(apiToken || '').trim();
    this.fetchImpl = fetchImpl;
  }
  get configured() { return !!(this.apiKey && this.apiToken); }

  async request(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await this.fetchImpl(`${ECOM_BASE_URL}${path}`, {
        method,
        headers: {
          'X-API-Key': this.apiKey, 'X-API-Token': this.apiToken,
          Accept: 'application/json', 'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
    } catch (e) {
      throw Object.assign(new Error(
        e.name === 'TimeoutError' || e.name === 'AbortError'
          ? 'E-com Delivery لم ترد خلال 25 ثانية'
          : `تعذر الاتصال بـ E-com Delivery: ${e.message}`),
      { status: 502, ambiguous: method === 'POST' });
    }
    const text = await res.text().catch(() => '');
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      throw Object.assign(new Error(
        `E-com Delivery: ${ecomErrorMessage(data, res.status)}`),
      { status: res.status === 401 || res.status === 403 ? 400 : res.status,
        ecomStatus: res.status });
    }
    return data;
  }

  wilayas() { return this.request('/wilayas'); }
  communes(wilayaId) {
    return this.request(`/communes?id_wilaya=${encodeURIComponent(wilayaId)}`);
  }
  tarifs() { return this.request('/tarifs'); }
  // قائمة طرود الحساب كلها مرقّمة: GET /colis?page=&limit=
  // الرد {items, total, total_pages} — منها تُسحب الطرود المرفوعة
  // خارج المنصة أيضًا (~200 عند ميلود) لا المرفوعة من KORVEX فقط.
  listParcels(page = 1, limit = 100) {
    return this.request(`/colis?page=${encodeURIComponent(page)}&limit=${encodeURIComponent(limit)}`);
  }
  track(tracking) {
    return this.request(`/colis/${encodeURIComponent(tracking)}`);
  }

  // إنشاء طرد واحد: الجسم مصفوفة بعنصر واحد كما تفرض API v2،
  // والرفض يأتي داخل resultats[0] بـ ok:false لا بخطأ HTTP دائمًا.
  async createParcel(colis) {
    const data = await this.request('/colis', { method: 'POST', body: [colis] });
    const line = data && Array.isArray(data.resultats)
      ? data.resultats.find((r) => r && typeof r === 'object') : null;
    if (!line) {
      throw Object.assign(new Error(
        'E-com Delivery ردّت بشكل غير متوقع عند إنشاء الطرد — لا تعيد الرفع قبل التحقق من حسابك عندها'),
      { status: 502, ambiguous: true });
    }
    if (line.ok !== true) {
      throw Object.assign(new Error(
        `E-com Delivery رفضت الطرد: ${line.erreur || line.code || 'سبب غير مذكور'}`),
      { status: 400, ecomCode: line.code || '' });
    }
    const tracking = String(line.tracking || '').trim();
    if (!tracking) {
      throw Object.assign(new Error(
        'E-com Delivery أنشأت الطرد بلا كود تتبع في الرد — لا تعيد الرفع قبل التحقق من حسابك عندها'),
      { status: 502, ambiguous: true });
    }
    return { tracking, raw: data };
  }
}

// بناء جسم الطرد من طلبية المنصة حرفيًا حسب حقول API v2 وحدودها:
// الاسم 60 حرفًا والعنوان 100، والمجموع عدد صحيح بالدينار.
export function buildEcomColis({ order, wilayaId, communeName, phone,
  article, quantity, refArticle, total, address, note, stopDeskCode }) {
  const colis = {
    nom_complet: String(order.customer_name || '').trim().slice(0, 60),
    mobile_1: phone,
    id_wilaya: Number(wilayaId),
    total: Math.round(Number(total)),
    stopdesk: stopDeskCode ? 1 : 0,
    article: String(article || order.product || '').trim().slice(0, 200),
    quantite: Math.max(1, Number(quantity) || 1),
    confirmee: 1,
    id_externe: `ORD-${order.id}`,
  };
  if (stopDeskCode) colis.code_stopdesk = String(stopDeskCode).trim();
  else colis.commune = communeName;
  const adresse = String(address || '').trim().slice(0, 100);
  if (adresse) colis.adresse = adresse;
  if (refArticle) colis.ref_article = String(refArticle).trim().slice(0, 100);
  const noteText = String(note || '').trim().slice(0, 300);
  if (noteText) colis.note_fournisseur = noteText;
  return colis;
}

// حالات E-com (situation/etat_logistique) إلى رموز حالات المنصة،
// والاسم الأصلي عند الشركة يبقى معروضًا كما هو بلا ترجمة مخترعة.
export function ecomStatusCode(situation, etat) {
  const key = normalizeDzName(`${situation || ''} ${etat || ''}`);
  if (/livree|encaisser|recouvert|recuperer/.test(key)) return 'DTR';
  if (/retour|annuler|supprimee/.test(key)) return 'RTRN';
  if (/ne reponde|injoignable|echec/.test(key)) return 'DEX';
  if (/en livraison|sortir en livraison|dispatcher|au bureau/.test(key)) return 'OTD';
  if (/en traitement|commande confirmee/.test(key)) return 'PRP';
  if (/en preparation|attend confirmation/.test(key)) return 'PKR';
  return 'ECOM';
}
