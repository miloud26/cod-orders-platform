import { safeFetch } from './url-safety.js';

// عميل Accuratess GraphQL لشركة التوصيل
// الوثائق: https://accuratess.github.io/lg-api/

export const SHIPMENT_STATUS_AR = {
  PKR: 'طلب شحن', PKM: 'جارٍ الاستلام', PKH: 'تأجيل الاستلام', PKD: 'تم الاستلام',
  RJCT: 'مرفوضة', RITS: 'في المخزن', PRP: 'جارٍ التحضير', PRPD: 'جاهزة',
  BMT: 'مرسلة لفرع آخر', BMR: 'وصلت الفرع', STD: 'تسليم للمندوب', OTD: 'خارجة للتوصيل',
  DTR: 'تم التسليم', DEX: 'فشل التسليم', HTR: 'بانتظار إعادة التوصيل', RTS: 'جارٍ الإرجاع',
  RCV: 'مرتجع في المخزن', OTR: 'خارجة للإرجاع', RTRN: 'تم الإرجاع',
};

// كل حالات Accuratess الموثقة (19) مربوطة بحدث منصة وخاصية
// تيليغرام واحدة، فلا حالة تصل من الشركة وتضيع بلا مزامنة:
// التقدم (طلب شحن/استلام/مخزن/تحضير/فرع/تسليم للمندوب/مرفوضة)
// خاصية واحدة يفعّلها صاحب البزنس، والحالات المهمة خصائصها كما هي.
export const CARRIER_STATUS_TELEGRAM = Object.freeze({
  PKR: 'shipment_progress', PKM: 'shipment_progress', PKH: 'shipment_progress',
  PKD: 'shipment_progress', RJCT: 'shipment_progress', RITS: 'shipment_progress',
  PRP: 'shipment_progress', PRPD: 'shipment_progress', BMT: 'shipment_progress',
  BMR: 'shipment_progress', STD: 'shipment_progress',
  OTD: 'shipment_out_for_delivery',
  DEX: 'shipment_failed', HTR: 'shipment_failed',
  DTR: 'shipment_delivered',
  RTS: 'shipment_returned', RCV: 'shipment_returned',
  OTR: 'shipment_returned', RTRN: 'shipment_returned',
});
const CARRIER_EVENT_TYPE = Object.freeze({
  shipment_progress: 'carrier_progress',
  shipment_out_for_delivery: 'carrier_out',
  shipment_failed: 'carrier_failed',
  shipment_delivered: 'carrier_delivered',
  shipment_returned: 'carrier_returned',
});
export function carrierStatusEvent(statusCode, statusName = '') {
  const code = String(statusCode || '').trim().toUpperCase();
  const feature = CARRIER_STATUS_TELEGRAM[code] || 'shipment_progress';
  const name = String(statusName || '').trim() || SHIPMENT_STATUS_AR[code] || code;
  return { code, name, feature, type: CARRIER_EVENT_TYPE[feature],
    title: code === 'DTR' ? 'تم التسليم'
      : code === 'DEX' ? 'تعذر التسليم'
      : code === 'HTR' ? 'بانتظار إعادة التوصيل'
      : code === 'OTD' ? 'خرجت للتوصيل'
      : ['RTS', 'OTR', 'RCV', 'RTRN'].includes(code) ? 'مرتجع'
      : name };
}

export class Accuratess {
  constructor({ endpoint, username, password }) {
    this.endpoint = endpoint || 'https://forsan.lg.accuratess.com:8443/graphql';
    this.username = String(username || '').trim();
    this.password = String(password || '').trim();
    this.token = '';
  }
  get configured() { return !!(this.username && this.password); }

  async raw(query, variables = {}, withAuth = true) {
    const headers = { 'Content-Type': 'application/json', 'Content-Language': 'ar' };
    if (withAuth && this.token) headers.Authorization = `Bearer ${this.token}`;
    let res;
    try { res = await safeFetch(this.endpoint, { method: 'POST', headers, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20000) }, { label: 'رابط شركة التوصيل', maxBytes: 20 * 1024 * 1024 }); }
    catch (e) { throw Object.assign(new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'شركة التوصيل لم ترد خلال 20 ثانية، حاول مجددًا' : 'تعذر الاتصال بشركة التوصيل: ' + e.message), { status: 502 }); }
    const parsed = await res.json().catch(() => null);
    // رد JSON بقيمة null أو نص أو مصفوفة ليس رد GraphQL صالحًا: خطأ
    // بوابة واضح 502 لا TypeError يصير «خطأ داخلي» عند الرفع (v304،
    // طلب 899). نتيجة mutation عندها غامضة فتبقى محاولتها مانعة.
    const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    if (!data) {
      throw Object.assign(new Error('رد شركة التوصيل غير صالح (ليس كائن GraphQL)'), { status: 502 });
    }
    // نجاح جزئي: الشحنة أُنشئت ورجع خطأ مصاحب — الكود إثبات إنشاء،
    // فلا رمي ولا fallback ينشئ شحنة ثانية لنفس الطلبية.
    if (data.data?.saveShipment?.code) return data.data;
    const gqlErrors = Array.isArray(data.errors) ? data.errors : [];
    if (gqlErrors.length) {
      const validationText = (v) => {
        if (!v || typeof v !== 'object') return '';
        // اسم الحقل المرفوض جزء من التشخيص: بدونه لا يُعرف هل الرفض
        // لمنطقة المرسل أم المستلم أم الخدمة (طلب 899).
        return Object.entries(v).flatMap(([key, m]) =>
          (Array.isArray(m) ? m : [m]).map((x) =>
            `${key}: ${x && typeof x === 'object' ? (x.message || JSON.stringify(x)) : String(x ?? '')}`))
          .filter(Boolean).join('؛ ');
      };
      const err = new Error(gqlErrors.map((e) =>
        validationText(e?.extensions?.validation) || String(e?.message || 'رفضت شركة التوصيل الطلب')).join('؛ '));
      // رفض تحقق من مدخلاتنا خطأ طلب واضح، وباقي أخطاء الشركة بوابة 502 لا 500
      err.status = gqlErrors.some((e) => e?.extensions?.validation
        || /validation/i.test(String(e?.extensions?.category || ''))
        || /قائمة أسعار|المنطقة المحددة/.test(String(e?.message || ''))) ? 400 : 502;
      // تشخيص في لوق الخادم فقط: نص خطأ الشركة وحقول التحقق، بلا أسرار
      console.error('خطأ GraphQL من شركة التوصيل:', err.message);
      err.graphqlErrors = gqlErrors;
      throw err;
    }
    if (!res.ok) throw Object.assign(new Error(`شركة التوصيل: HTTP ${res.status}`), { status: 502 });
    if (!data || typeof data !== 'object' || !data.data || typeof data.data !== 'object') {
      throw Object.assign(new Error('رد شركة التوصيل غير صالح (بلا data)'), { status: 502 });
    }
    return data.data;
  }

  async login() {
    if (!this.configured) throw Object.assign(new Error('بيانات حساب شركة التوصيل غير مضبوطة في الإعدادات'), { status: 400, phase: 'login' });
    let data;
    try {
      data = await this.raw(
        'mutation Login($input: LoginInput!) { login(input: $input) { token } }',
        { input: { username: this.username, password: this.password, rememberMe: true } }, false);
    } catch (e) { e.phase = 'login'; throw e; }
    this.token = data?.login?.token || '';
    if (!this.token) throw Object.assign(new Error('فشل تسجيل الدخول لشركة التوصيل'), { status: 502, phase: 'login' });
    return true;
  }

  async gql(query, variables = {}, { mutation = false } = {}) {
    if (!this.token) await this.login();
    try {
      return await this.raw(query, variables);
    } catch (e) {
      // Unauthenticated تعني رفضًا قبل تنفيذ العملية أصلًا، فإعادة الدخول
      // وإعادة المحاولة مرة واحدة آمنة حتى للـmutation ولا تنشئ شحنة مكررة.
      // NOT AUTHORIZED قد تعني جلسة قديمة بصلاحيات منتهية لا رفضًا
      // فعليًا (حذف شحنة 2026-12-27): العملية لم تُنفَّذ، فدخول جديد
      // وإعادة محاولة واحدة آمنة حتى للـmutation.
      if (/unauthenticated|not authorized/i.test(e.message)) { await this.login(); return this.raw(query, variables); }
      throw e;
    }
  }

  async services() {
    const d = await this.gql('query { listShippingServicesDropdown(input: { active: true }) { id name } }');
    return d.listShippingServicesDropdown || [];
  }
  async zones(serviceId, pricedOnly, sender = {}) {
    // قائمة الأسعار مسارٌ من منطقة المرسل إلى منطقة الزبون: بدون
    // fromZoneId/fromSubzoneId يرجع الخادم منطقتين فقط، بينما تطبيق
    // الهاتف يرسل منطقة المرسل فتظهر كل المدن القابلة للشحن.
    const d = pricedOnly
      ? await this.gql('query Zones($s: Int!, $from: Int, $fromSub: Int) { listZonesDropdown(input: { active: true, service: { serviceId: $s, fromZoneId: $from, fromSubzoneId: $fromSub, customerTypeCode: MERCHANT } }) { id name } }',
          { s: Number(serviceId) || 1, from: Number(sender.zoneId) || 1, fromSub: Number(sender.subzoneId) || 1 })
      : await this.gql('query { listZonesDropdown(input: { active: true }) { id name } }');
    const seen = new Set();
    return (d.listZonesDropdown || []).filter((z) => !seen.has(z.id) && seen.add(z.id));
  }
  async subzones(zoneId) {
    const d = await this.gql(
      'query Subzones($zoneId: Int!) { listZonesDropdown(input: { active: true, parentId: $zoneId }) { id name } }',
      { zoneId: Number(zoneId) });
    return d.listZonesDropdown || [];
  }
  async dropdowns() {
    const d = await this.gql(`query {
      paymentTypes: listPaymentTypesDropdown { id code name }
      shipmentTypes: listShipmentTypesDropdown { id code name }
      priceTypes: listLookupEntriesDropdown(input: { code: "SHP_PRICE_TYPE" }) { id code name }
      openable: listLookupEntriesDropdown(input: { code: "SHP_OPEN_PACKAGE" }) { id code name }
      countries: listCountriesDropdown { id code name }
    }`);
    return d;
  }
  async fees({ serviceId, weight, recipientZoneId, recipientSubzoneId, price, senderZoneId, senderSubzoneId, priceTypeCode = 'EXCLD' }) {
    const input = {
      serviceId: Number(serviceId), weight: Number(weight) || 1,
      recipientZoneId: Number(recipientZoneId), recipientSubzoneId: Number(recipientSubzoneId),
      price: Number(price) || 0, priceTypeCode, paymentTypeCode: 'COLC', customerTypeCode: 'MERCHANT', size: { length: 30, width: 20, height: 10 },
    };
    if (senderZoneId) input.senderZoneId = Number(senderZoneId);
    if (senderSubzoneId) input.senderSubzoneId = Number(senderSubzoneId);
    const d = await this.gql(
      `query Fees($input: CalculateShipmentFeesInput!) {
         calculateShipmentFees(input: $input) { amount delivery weight collection post tax return total } }`,
      { input });
    return d.calculateShipmentFees;
  }
  async createShipment(input) {
    const d = await this.gql(
      `mutation CreateShipment($input: ShipmentInput!) {
         saveShipment(input: $input) { id code trackingUrl status { code name } } }`,
      { input }, { mutation: true });
    return d.saveShipment;
  }
  // حذف شحنة من شركة التوصيل مباشرة (v310): العملية موجودة في مخطط
  // الشركة deleteShipment(id: Int!): Boolean! وإن لم تكن في وثائق
  // التاجر؛ الحذف بمعرف الشحنة الرقمي عند الشركة لا بكود التتبع.
  async deleteShipment(id) {
    const d = await this.gql(
      'mutation DeleteShipment($id: Int!) { deleteShipment(id: $id) }',
      { id: Number(id) }, { mutation: true });
    return d.deleteShipment === true;
  }
  // جلب خفيف بأقل الحقول: التفاصيل الكاملة قد ترجع NOT AUTHORIZED
  // لحقل واحد غير مصرح به فتضيع الشحنة كلها، بينما الحذف يحتاج
  // المعرف الرقمي وقابلية الحذف فقط (ميلود 2026-12-27: الحذف من
  // الزر مباشرة فعليًا عند الشركة).
  async shipmentBasic(code) {
    const d = await this.gql(`query Basic($code: String) { shipment(code: $code) {
      id code refNumber deletable cancellable status { code name }
      recipientMobile recipientName } }`, { code });
    return d.shipment;
  }
  async shipmentDetail(code) {
    const d = await this.gql(`query Detail($code: String) { shipment(code: $code) {
      id code refNumber status { code name } returnStatus { code name } type { code name } openable { code name }
      paymentType { code name } priceType { code name } deliveryType { code name } returnType { code name }
      customerType { code name } service { id name days } branch { name } originBranch { name }
      date createdAt updatedAt deliveryDate deliveredOrReturnedDate description notes
      weight piecesCount returnPiecesCount attempts editable deletable cancellable cancelled inWarehouse unpacked hasProducts
      price amount deliveryFees extraWeightFees collectionFees totalAmount deliveredAmount collectedAmount collectedFees
      customerDue pendingCollectionAmount returnFees returningDueFees returnedValue allDueFees postFees tax deliveryCommission
      collected paidToCustomer paidToDeliveryAgent trackingUrl hasDeliveryOtp
      recipientName recipientPhone recipientMobile recipientAddress recipientZone { id name } recipientSubzone { id name }
      senderName senderPhone senderMobile senderAddress senderZone { id name } senderSubzone { id name }
    } }`, { code });
    return d.shipment;
  }
  // ملاحظة رجل التوصيل: حقل notes في مخرجات Shipment هو ملاحظة التاجر
  // للسائق (نفس حقل الإدخال «notes for the courier»)، لذلك يرجع فارغًا
  // غالبًا. ملاحظة السائق نفسها موثقة في webhook فقط، وقد تظهر في
  // adminNotes أو لقطات history. نجرّب الموسّع أولًا، وإن رفضه الحساب
  // (unauthorized) نرجع للأساسي دون كسر الجلب.
  async shipmentNotes(code) {
    if (!this.notesExtendedDenied) {
      try {
        const d = await this.gql(`query Notes($code: String) { shipment(code: $code) {
          code notes adminNotes
          history { status { code name } notes adminNotes createdAt updatedAt }
        } }`, { code });
        return { ...d.shipment, extended: true };
      } catch (e) {
        if (/unauthor|غير مصرح|لا تملك/i.test(e.message)) this.notesExtendedDenied = true;
        else throw e;
      }
    }
    const d = await this.gql('query Notes($code: String) { shipment(code: $code) { code notes } }', { code });
    return { ...d.shipment, extended: false };
  }
  // تفاصيل الشحنة وهيستوريها وملاحظاتها في طلب واحد لكل الحالات،
  // مسلمة ومرتجعة وقيد توصيل ومرفوضة. إن رفض الحساب adminNotes/history
  // نرجع للتفاصيل الأساسية + notes حتى لا يضيع باقي السحب الكامل.
  async shipmentFullDetail(code) {
    if (!this.notesExtendedDenied) {
      try {
        const d = await this.gql(`query FullDetail($code: String) { shipment(code: $code) {
          id code refNumber status { code name } returnStatus { code name } type { code name } openable { code name }
          paymentType { code name } priceType { code name } deliveryType { code name } returnType { code name }
          customerType { code name } service { id name days } branch { name } originBranch { name }
          date createdAt updatedAt deliveryDate deliveredOrReturnedDate description notes adminNotes
          history { status { code name } notes adminNotes createdAt updatedAt }
          weight piecesCount returnPiecesCount attempts editable deletable cancellable cancelled inWarehouse unpacked hasProducts
          price amount deliveryFees extraWeightFees collectionFees totalAmount deliveredAmount collectedAmount collectedFees
          customerDue pendingCollectionAmount returnFees returningDueFees returnedValue allDueFees postFees tax deliveryCommission
          collected paidToCustomer paidToDeliveryAgent trackingUrl hasDeliveryOtp
          recipientName recipientPhone recipientMobile recipientAddress recipientZone { id name } recipientSubzone { id name }
          senderName senderPhone senderMobile senderAddress senderZone { id name } senderSubzone { id name }
        } }`, { code });
        return { ...d.shipment, extended: true };
      } catch (e) {
        if (/unauthor|غير مصرح|لا تملك/i.test(e.message)) this.notesExtendedDenied = true;
        else throw e;
      }
    }
    const detail = await this.shipmentDetail(code);
    const notes = await this.shipmentNotes(code).catch(() => ({}));
    return { ...detail, notes: notes.notes ?? detail?.notes ?? '',
      adminNotes: notes.adminNotes || '', history: notes.history || [], extended: false };
  }
  async track(code) {
    const d = await this.gql(
      `query Track($code: String) { shipment(code: $code) {
         id code refNumber status { code name } deliveredOrReturnedDate deliveredAmount
         collectedAmount collected paidToCustomer trackingUrl deliveryFees totalAmount hasProducts } }`,
      { code });
    return d.shipment;
  }
  // ملاحظة موثقة (مرجع API الحالي): نوع Shipment في المخرجات لا يحمل
  // منتجات الشحنة ولا معرفاتها productId/SKU — shipmentProducts موجود في
  // الإدخال فقط (ShipmentInput)، والمخرجات فيها hasProducts Boolean فقط.
  // لذلك لا نطلب حقل منتجات غير موجود (سيرد الخادم بخطأ)، ونطلب
  // hasProducts لتوثيق وجود منتجات، والربط بالمعرف يتم من طلبية المنصة
  // التي رفعت الشحنة (refNumber) ومعرفها المحفوظ عند الرفع.
  async listShipments(page = 1, first = 50) {
    const d = await this.gql(
      `query MyShipments($page: Int, $first: Int) { listShipments(first: $first, page: $page) {
         paginatorInfo { currentPage lastPage total hasMorePages }
         data { id code refNumber status { code name } type { code name } paymentType { code name } priceType { code name }
         returnStatus { code name } openable { code name } deliveryType { code name } returnType { code name } customerType { code name } service { id name days } branch { name } originBranch { name }
         price amount deliveryFees extraWeightFees collectionFees totalAmount deliveredAmount collectedAmount
         collectedFees customerDue pendingCollectionAmount returnFees returningDueFees returnedValue allDueFees postFees tax deliveryCommission
         collected paidToCustomer paidToDeliveryAgent attempts description notes weight piecesCount returnPiecesCount editable deletable cancellable cancelled inWarehouse unpacked hasProducts hasDeliveryOtp date
         recipientName recipientPhone recipientMobile recipientAddress recipientZone { id name } recipientSubzone { id name }
         senderName senderPhone senderMobile senderAddress senderZone { id name } senderSubzone { id name } deliveredOrReturnedDate deliveryDate trackingUrl createdAt updatedAt } } }`,
      { page, first });
    return d.listShipments;
  }
}

// استخراج ملاحظة رجل التوصيل من تفاصيل شحنة: آخر ملاحظة غير فارغة في
// سجل الحالات (قرار الرجوع النهائي آخرها)، ثم adminNotes، ثم notes.
// لا يُخترع سبب: إن لم يصل شيء ترجع ''.
export function courierNotesOf(detail) {
  const clean = (v) => String(v || '').trim();
  const hist = (Array.isArray(detail?.history) ? [...detail.history] : [])
    .sort((a, b) => Date.parse(a?.createdAt || 0) - Date.parse(b?.createdAt || 0));
  // أحدث سجل فيه ملاحظة هو المرجع، فلا تتقدم ملاحظة قديمة على سبب أحدث.
  // notes العليا ملاحظة التاجر للسائق لا ملاحظة الساعي، فلا تُعرض كذلك.
  let courier = '', admin = '';
  for (let i = hist.length - 1; i >= 0; i--) {
    if (clean(hist[i]?.notes) || clean(hist[i]?.adminNotes)) {
      courier = clean(hist[i]?.notes); admin = clean(hist[i]?.adminNotes); break;
    }
  }
  return {
    courier,
    admin: admin || clean(detail?.adminNotes),
  };
}
export function courierNoteOf(detail) {
  const n = courierNotesOf(detail);
  return n.courier || n.admin;
}
