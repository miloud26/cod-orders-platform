// واتساب الزبائن عبر WhatsApp Cloud API الرسمي (Meta).
// الإرسال خارج نافذة 24 ساعة يكون بقوالب معتمدة فقط، لذلك كل حدث
// مربوط باسم قالب قابل للضبط من التطبيقات، وبلا توكن/رقم/قالب لا
// يُرسل شيء (fail-closed) ويُسجَّل السبب في سجل الإرسال.
// ميلود v486: ثلاث رسائل فقط حرفيًا، كل واحدة مرة واحدة للطلبية:
// دخول الطلب، وصول الشحنة لمدينته، وعدم القدرة على التواصل هاتفيًا.
// لا رسالة رفع ولا تعذر تسليم ولا تسليم.
export const WHATSAPP_SENDER = Object.freeze({
  name: 'Oranos', number: '+213557614826',
  phoneNumberId: '1065386499987519', messagingAccountId: '26629613713375099',
});
// نصوص القوالب حرفيًا كما أرسلها ميلود، لا تغيير أي حرف.
export const WHATSAPP_EVENTS = Object.freeze([
  { id: 'order_received', label: 'عند دخول الطلبية', template: 'korvex_order_received',
    body: 'لقد تم آستلام طلبيتك \nالاسم:{{1}}\nالمنتج:{{2}}\nالسعر الكلي ( مضمن مصاريف الشحن ) :{{3}}\n\nستم التوصل معك عبر رقم هاتفكم يرجى الرد لتاكيد طلبيتكم' },
  { id: 'arrived_city', label: 'عند وصول الشحنة لمدينته', template: 'korvex_arrived_city',
    body: 'طلبيتك الان في مدينتك \nالاسم:{{1}}\nالمنتج:{{2}}\n\nسيتم التواصل معك من طرف عامل التوصيل في اقل من 3 ساعات ليسلمك طلبيتك' },
  { id: 'contact_unreachable', label: 'عند عدم القدرة على التواصل عبر الهاتف', template: 'korvex_contact_unreachable',
    body: 'لقد  تعدر التواصل معك لاستلام طلبيتك\nالاسم:{{1}}\nالمنتج:{{2}}\n\nسيتم اعادة الاتصال بك قريبا ليتم تسليم طلبيتك' },
]);
export function whatsappTemplateParams(event, { name = '', product = '', total = '' } = {}) {
  const base = [String(name || 'زبوننا'), String(product || 'طلبك')];
  return event === 'order_received' ? [...base, String(total || '—')] : base;
}
export const WHATSAPP_EVENT_IDS = WHATSAPP_EVENTS.map((e) => e.id);

// حالات شركة التوصيل التي تطلق واتساب: الوصول لفرع مدينته فقط.
// إن فاتت BMR ورُصدت الشحنة أول مرة عند المندوب/خارجة للتوصيل فهي
// الرسالة نفسها وبمفتاح منع تكرار واحد، فلا تتكرر أبدًا. DEX تعذر
// تسليم وDTR تسليم: لا رسالة لهما بأمر ميلود.
export function whatsappEventForCarrierStatus(statusCode, detail = '') {
  const code = String(statusCode || '').trim().toUpperCase();
  if (['BMR', 'STD', 'OTD', 'OFD'].includes(code)) return 'arrived_city';
  // DEX وحده تعذر تسليم فلا رسالة. إن سجل عامل التوصيل صراحة تعذر
  // الاتصال/لا يرد/مغلق/خارج التغطية فهي رسالة التواصل الواحدة فقط.
  if (code === 'DEX' && /تعذر الاتصال|تعذر التواصل|لا يرد|لم يتم الرد|الهاتف مغلق|مغلق|خارج التغطية|خارج الخدمة|غير متاح/.test(String(detail || '')))
    return 'contact_unreachable';
  return null;
}

// عدم القدرة على التواصل عبر الهاتف من حالات التأكيد نفسها، لا من
// تعذر التسليم عند الشركة.
export const CONTACT_UNREACHABLE_STATUSES = Object.freeze([
  'لم يتم الرد', 'مغلق', 'خارج التغطية', 'خارج الخدمة',
]);
export function whatsappEventForOrderStatus(status) {
  return CONTACT_UNREACHABLE_STATUSES.includes(String(status || '').trim())
    ? 'contact_unreachable' : null;
}

// تطبيع رقم الزبون لصيغة واتساب الدولية بلا +: ليبيا 09xxxxxxxx
// تصير 2189xxxxxxxx، والجزائر 0[567]xxxxxxxx تصير 213[567]xxxxxxxx،
// والدولي الجاهز يبقى. غير الصالح يرجع فارغًا فلا إرسال لرقم مخمّن.
export function normalizeWhatsAppPhone(raw, defaultCountry = '218') {
  let digits = String(raw || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^09\d{8}$/.test(digits)) return '218' + digits.slice(1);
  if (/^9\d{8}$/.test(digits) && String(defaultCountry) === '218') return '218' + digits;
  if (/^0[567]\d{8}$/.test(digits)) return '213' + digits.slice(1);
  if (/^[567]\d{8}$/.test(digits) && String(defaultCountry) === '213') return '213' + digits;
  if (/^\d{10,15}$/.test(digits) && !digits.startsWith('0')) return digits;
  return '';
}

export function ensureWhatsAppTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    order_id INTEGER,
    phone TEXT NOT NULL DEFAULT '',
    template TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    provider_message_id TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    dedupe_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created ON whatsapp_messages(created_at DESC)');
}

const parseJson = (raw, fallback) => {
  try { const v = JSON.parse(raw || ''); return v && typeof v === 'object' ? v : fallback; }
  catch { return fallback; }
};

// الإعدادات من جدول settings في قاعدة مساحة التاجر نفسها. التوكن
// يصل هنا مفكوكًا من الخادم فقط ولا يرجع للواجهة أبدًا.
export function whatsappConfig(getSetting, db, { token = '', envPhoneNumberId = '' } = {}) {
  const eventsRaw = parseJson(getSetting(db, 'whatsappEvents', ''), {});
  const templatesRaw = parseJson(getSetting(db, 'whatsappTemplates', ''), {});
  const events = {};
  const templates = {};
  for (const e of WHATSAPP_EVENTS) {
    events[e.id] = (eventsRaw[e.id] ?? (e.id === 'arrived_city' ? eventsRaw.out_for_delivery : undefined)) !== false; // مفعّل افتراضيًا بأمر ميلود
    templates[e.id] = String(templatesRaw[e.id] || e.template).trim();
  }
  return {
    token: String(token || '').trim(),
    phoneNumberId: String(envPhoneNumberId || getSetting(db, 'whatsappPhoneNumberId', '')).trim(),
    language: String(getSetting(db, 'whatsappLanguage', 'ar') || 'ar').trim(),
    countryCode: String(getSetting(db, 'whatsappCountryCode', '218') || '218').trim(),
    events, templates,
  };
}

export function publicWhatsAppConfig(config) {
  return {
    configured: !!(config.token && config.phoneNumberId),
    tokenSaved: !!config.token,
    phoneNumberId: config.phoneNumberId,
    senderNumber: WHATSAPP_SENDER.number,
    messagingAccountId: WHATSAPP_SENDER.messagingAccountId,
    language: config.language,
    countryCode: config.countryCode,
    events: WHATSAPP_EVENTS.map((e) => ({
      id: e.id, label: e.label,
      enabled: config.events[e.id] !== false,
      template: config.templates[e.id] || e.template,
      body: e.body,
    })),
  };
}

export function saveWhatsAppConfig(setSetting, db, body, { encryptToken = null } = {}) {
  const phoneNumberId = String(body.phoneNumberId || '').trim();
  if (phoneNumberId && !/^\d{5,30}$/.test(phoneNumberId))
    throw Object.assign(new Error('معرف رقم واتساب Phone Number ID يجب أن يكون أرقامًا فقط'), { status: 400 });
  setSetting(db, 'whatsappPhoneNumberId', phoneNumberId);
  const language = String(body.language || 'ar').trim();
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(language))
    throw Object.assign(new Error('لغة القالب غير صالحة'), { status: 400 });
  setSetting(db, 'whatsappLanguage', language);
  const countryCode = String(body.countryCode || '218').trim();
  if (!/^\d{1,4}$/.test(countryCode))
    throw Object.assign(new Error('رمز الدولة يجب أن يكون أرقامًا'), { status: 400 });
  setSetting(db, 'whatsappCountryCode', countryCode);
  const events = {};
  const templates = {};
  for (const e of WHATSAPP_EVENTS) {
    events[e.id] = body.events?.[e.id] !== false;
    const tpl = String(body.templates?.[e.id] || e.template).trim();
    if (!/^[a-z0-9_]{1,512}$/.test(tpl))
      throw Object.assign(new Error(`اسم قالب «${e.label}» يجب أن يكون حروفًا صغيرة وأرقامًا و_ فقط`), { status: 400 });
    templates[e.id] = tpl;
  }
  setSetting(db, 'whatsappEvents', JSON.stringify(events));
  setSetting(db, 'whatsappTemplates', JSON.stringify(templates));
  const token = String(body.token || '').trim();
  if (token) {
    if (!encryptToken) throw new Error('تشفير التوكن غير متاح');
    setSetting(db, 'whatsappTokenEnc', encryptToken(token));
  }
  if (body.clearToken === true) setSetting(db, 'whatsappTokenEnc', '');
}

// إرسال قالب واحد. المتغيرات حرفيًا: دخول الطلب الاسم/المنتج/السعر
// الكلي، ووصول المدينة وتعذر التواصل الاسم/المنتج فقط.
export async function sendWhatsAppTemplate(config, { phone, template, params = [] }, fetchImpl = fetch) {
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(config.phoneNumberId)}/messages`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', to: phone,
        type: 'template',
        template: {
          name: template,
          language: { code: config.language || 'ar' },
          components: [{
            type: 'body',
            parameters: params.map((p) => ({ type: 'text', text: String(p ?? '—') || '—' })),
          }],
        },
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw Object.assign(new Error('تعذر الاتصال بواتساب: ' + e.message), { status: 502 });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.error) {
    const msg = data?.error?.message || `واتساب ردت ${res.status}`;
    throw Object.assign(new Error(msg), { status: res.status || 502, code: data?.error?.code || null });
  }
  return { messageId: data?.messages?.[0]?.id || '' };
}

// حجز حدث في السجل قبل الإرسال: نفس الحدث لنفس الطلبية لا يُرسل
// مرتين ولو تكررت المزامنة أو نسختا خادم. الفاشل وغير المهيأ
// يمكن إعادة محاولته عند حدث لاحق بعد إكمال الإعدادات.
export async function queueWhatsAppEvent(db, config, {
  event, orderId = null, phone = '', params = [], dedupeKey, nowIso,
}, fetchImpl = fetch) {
  if (!WHATSAPP_EVENT_IDS.includes(event)) return { status: 'unknown_event' };
  if (config.events[event] === false) return { status: 'disabled' };
  ensureWhatsAppTables(db);
  const to = normalizeWhatsAppPhone(phone, config.countryCode);
  const template = config.templates[event] || '';
  const key = String(dedupeKey || `${event}:${orderId || to}`);
  const now = nowIso();
  const existing = db.prepare('SELECT * FROM whatsapp_messages WHERE dedupe_key=?').get(key);
  if (existing && ['sent', 'pending'].includes(existing.status))
    return { status: 'duplicate', id: existing.id };
  // مرة واحدة للطلبية حرفيًا ولو تغير مفتاح الشحنة أو سُجل تعذر
  // الاتصال 20 مرة: أي إرسال ناجح/جارٍ لنفس الحدث والطلبية يمنع غيره.
  if (orderId) {
    const prior = db.prepare(`SELECT id FROM whatsapp_messages
      WHERE event=? AND order_id=? AND status IN ('sent','pending') ORDER BY id LIMIT 1`).get(event, orderId);
    if (prior) return { status: 'duplicate', id: prior.id };
  }
  const missing = !config.token ? 'توكن واتساب غير مضبوط'
    : !config.phoneNumberId ? 'معرف رقم واتساب Phone Number ID غير مضبوط'
    : !template ? 'اسم القالب غير مضبوط'
    : !to ? 'رقم هاتف الزبون غير صالح لواتساب' : '';
  const status = missing ? 'not_configured' : 'pending';
  let id;
  if (existing) {
    db.prepare(`UPDATE whatsapp_messages SET event=?, order_id=?, phone=?, template=?,
      status=?, error=?, updated_at=? WHERE id=?`)
      .run(event, orderId, to || String(phone || ''), template, status, missing, now, existing.id);
    id = existing.id;
  } else {
    id = db.prepare(`INSERT INTO whatsapp_messages(event, order_id, phone, template, status, error, dedupe_key, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(event, orderId, to || String(phone || ''), template, status, missing, key, now, now).lastInsertRowid;
  }
  if (missing) return { status, id, error: missing };
  try {
    const r = await sendWhatsAppTemplate(config, { phone: to, template, params }, fetchImpl);
    db.prepare(`UPDATE whatsapp_messages SET status='sent', provider_message_id=?, error='', updated_at=? WHERE id=?`)
      .run(r.messageId, nowIso(), id);
    return { status: 'sent', id, messageId: r.messageId };
  } catch (e) {
    db.prepare(`UPDATE whatsapp_messages SET status='failed', error=?, updated_at=? WHERE id=?`)
      .run(String(e.message || e).slice(0, 500), nowIso(), id);
    return { status: 'failed', id, error: e.message };
  }
}

export function recentWhatsAppMessages(db, limit = 20) {
  ensureWhatsAppTables(db);
  return db.prepare(`SELECT id, event, order_id, phone, template, status, error, created_at
    FROM whatsapp_messages ORDER BY id DESC LIMIT ?`).all(Math.min(100, Math.max(1, limit)));
}
