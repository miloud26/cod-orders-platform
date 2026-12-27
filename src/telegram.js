import { createHash, randomBytes } from 'node:crypto';

export const TELEGRAM_BOT_USERNAME = 'korvex_platform_bot';
// خصائص تيليغرام مرتبة بترتيب رحلة الطلبية: قبل الشحن، بعد
// الشحن، أخبار عامة. كل خاصية جملة واحدة في البوب أب والرقم
// داخلها هو الشرط الوحيد الذي يغيّره صاحب البزنس حسب عمله؛
// لا شروط زائدة بلا معنى، ولا يُرسل إلا ما شغّله بنفسه.
const P = (def, min, max) => ({ default: def, min, max });
export const TELEGRAM_FEATURE_DEFS = Object.freeze({
  // ١ · قبل الشحن: التأكيد والعمل
  new_idle: { enabled: true, params: { minutes: P(60, 5, 1440) } },
  confirmed_unuploaded: { enabled: true, params: { minutes: P(60, 5, 1440) } },
  deferred_confirmed: { enabled: true, params: { minutes: P(60, 0, 1440) } },
  callback_due: { enabled: true, params: { minutes: P(60, 0, 1440) } },
  other_statuses: { enabled: true, params: { hours: P(6, 1, 72) } },
  // ٢ · بعد الشحن: التوصيل
  shipment_failed: { enabled: true, params: {} },
  shipment_stuck: { enabled: true, params: { hours: P(48, 1, 720), attempts: P(3, 1, 20), modeAny: P(1, 0, 1) } },
  shipment_no_update: { enabled: false, params: { hours: P(24, 1, 720) } },
  shipment_out_for_delivery: { enabled: false, params: {} },
  shipment_delivered: { enabled: false, params: {} },
  shipment_returned: { enabled: false, params: {} },
  // بقية حالات الشركة كلها: طلب شحن، استلام، مخزن، تحضير، فرع،
  // تسليم للمندوب، مرفوضة — حتى لا تضيع أي حالة بلا مزامنة.
  shipment_progress: { enabled: false, params: {} },
  // ٣ · أخبار عامة
  new_orders: { enabled: false, params: {} },
  status_changes: { enabled: false, params: {} },
  courier_notes: { enabled: false, params: {} },
  payouts: { enabled: false, params: {} },
  low_stock: { enabled: false, params: { maxQty: P(1, 0, 100000) } },
});
export const TELEGRAM_FEATURES = Object.keys(TELEGRAM_FEATURE_DEFS);
export function normalizeTelegramFeatures(input) {
  const out = {};
  for (const [key, def] of Object.entries(TELEGRAM_FEATURE_DEFS)) {
    const raw = input && typeof input === 'object' ? input[key] : undefined;
    const entry = { enabled: def.enabled };
    for (const [param, spec] of Object.entries(def.params)) entry[param] = spec.default;
    if (typeof raw === 'boolean') entry.enabled = raw;
    else if (raw && typeof raw === 'object') {
      if ('enabled' in raw) entry.enabled = !!raw.enabled;
      for (const [param, spec] of Object.entries(def.params)) {
        const v = Number(raw[param]);
        if (Number.isFinite(v)) entry[param] = Math.min(spec.max, Math.max(spec.min, v));
      }
    }
    out[key] = entry;
  }
  return out;
}
export const TELEGRAM_DEFAULT_FEATURES = Object.freeze(normalizeTelegramFeatures(null));
const parseFeatures = (json) => {
  try { return normalizeTelegramFeatures(JSON.parse(json || '{}')); }
  catch { return { ...TELEGRAM_DEFAULT_FEATURES }; }
};
// الكود الوحيد لكل عملية ربط/تعديل: يُنسخ كما هو ويُلصق في البوت.
// التطبيع يجعل اللصق بلا شرطات أو بحروف صغيرة يعمل أيضًا، ولا
// يُخزن الكود صريحًا أبدًا بل بصمته فقط.
export const normalizeTelegramCode = (code) => String(code || '')
  .trim().toUpperCase().replace(/^KORVEX[-_\s]?/, '').replace(/[-_\s]/g, '');
const hashCode = (code) => createHash('sha256').update(normalizeTelegramCode(code)).digest('hex');

export function ensureTelegramTables(mainDb) {
  mainDb.exec(`CREATE TABLE IF NOT EXISTS telegram_links(
    workspace_id INTEGER PRIMARY KEY,
    owner_username TEXT NOT NULL DEFAULT '',
    chat_id TEXT NOT NULL UNIQUE,
    telegram_user_id TEXT NOT NULL DEFAULT '',
    telegram_username TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    features_json TEXT NOT NULL DEFAULT '{}',
    linked_at TEXT NOT NULL,
    updated_at TEXT NOT NULL)`);
  try { mainDb.exec("ALTER TABLE telegram_links ADD COLUMN features_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* موجود */ }
  mainDb.exec(`CREATE TABLE IF NOT EXISTS telegram_link_codes(
    code_hash TEXT PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    owner_username TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL,
    used_at TEXT,
    features_json TEXT NOT NULL DEFAULT '{}',
    operation TEXT NOT NULL DEFAULT 'link',
    created_at TEXT NOT NULL)`);
  try { mainDb.exec("ALTER TABLE telegram_link_codes ADD COLUMN features_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* موجود */ }
  try { mainDb.exec("ALTER TABLE telegram_link_codes ADD COLUMN operation TEXT NOT NULL DEFAULT 'link'"); } catch { /* موجود */ }
  mainDb.exec('CREATE INDEX IF NOT EXISTS idx_telegram_link_codes_workspace ON telegram_link_codes(workspace_id, expires_at)');
}

export function telegramBotUsername(env = process.env) {
  const raw = String(env.TELEGRAM_BOT_USERNAME || TELEGRAM_BOT_USERNAME).replace(/^@/, '').trim();
  return /^[A-Za-z0-9_]{5,32}$/.test(raw) ? raw : TELEGRAM_BOT_USERNAME;
}

export function createTelegramLinkCode(mainDb, { workspaceId, ownerUsername = '', features = null, operation = 'link', now = new Date(), ttlMs = 15 * 60 * 1000 } = {}) {
  ensureTelegramTables(mainDb);
  // كود وحيد فريد لكل عملية حفظ وربط/تعديل، لشخص واحد فقط.
  const raw = randomBytes(9).toString('hex').toUpperCase();
  const code = `KORVEX-${raw.slice(0, 6)}-${raw.slice(6, 12)}-${raw.slice(12, 18)}`;
  const expiresAt = new Date(now.getTime() + ttlMs);
  const chosen = normalizeTelegramFeatures(features);
  // كود واحد حي لكل صاحب بزنس: عملية جديدة تلغي السابق غير المستعمل.
  mainDb.prepare('DELETE FROM telegram_link_codes WHERE workspace_id=? AND used_at IS NULL').run(Number(workspaceId));
  mainDb.prepare(`INSERT INTO telegram_link_codes(code_hash,workspace_id,owner_username,expires_at,used_at,features_json,operation,created_at)
    VALUES(?,?,?,?,NULL,?,?,?)`).run(hashCode(code), Number(workspaceId), String(ownerUsername || ''),
      expiresAt.toISOString(), JSON.stringify(chosen),
      operation === 'edit' ? 'edit' : 'link', now.toISOString());
  return { code, expiresAt: expiresAt.toISOString(), features: chosen };
}

export function telegramFeaturesForWorkspace(mainDb, workspaceId) {
  const link = telegramLinkForWorkspace(mainDb, workspaceId);
  return link ? parseFeatures(link.features_json) : normalizeTelegramFeatures(null);
}
// شروط خاصية واحدة كما ضبطها صاحب البزنس (أو الافتراضية).
export function telegramFeatureConditions(mainDb, workspaceId, feature) {
  return telegramFeaturesForWorkspace(mainDb, workspaceId)[feature]
    || normalizeTelegramFeatures(null)[feature] || { enabled: false };
}
export function telegramFeatureEnabled(mainDb, workspaceId, feature) {
  if (!TELEGRAM_FEATURES.includes(feature)) return false;
  // مساحة المنصة الرئيسية بلا ربط بوت لكن بمحادثة بيئة قديمة:
  // تبقى خصائص مراقبة العمل الافتراضية كما كانت قبل الخصائص.
  return !!telegramFeatureConditions(mainDb, workspaceId, feature).enabled;
}

export function telegramLinkForWorkspace(mainDb, workspaceId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('SELECT * FROM telegram_links WHERE workspace_id=? AND active=1').get(Number(workspaceId)) || null;
}

export function telegramLinkForChat(mainDb, chatId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('SELECT * FROM telegram_links WHERE chat_id=? AND active=1').get(String(chatId)) || null;
}

export function consumeTelegramLinkCode(mainDb, code, { chatId, telegramUserId = '', telegramUsername = '', now = new Date() } = {}) {
  ensureTelegramTables(mainDb);
  const row = mainDb.prepare('SELECT * FROM telegram_link_codes WHERE code_hash=?').get(hashCode(code));
  if (!row || row.used_at || Date.parse(row.expires_at) <= now.getTime()) return null;
  const at = now.toISOString();
  mainDb.exec('BEGIN');
  try {
    const used = mainDb.prepare('UPDATE telegram_link_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL')
      .run(at, row.code_hash);
    if (!used.changes) { mainDb.exec('ROLLBACK'); return null; }
    // محادثة تيليغرام واحدة لا تخدم صاحبَي بزنس في الوقت نفسه.
    mainDb.prepare('DELETE FROM telegram_links WHERE chat_id=? AND workspace_id<>?')
      .run(String(chatId), Number(row.workspace_id));
    const featuresJson = JSON.stringify(parseFeatures(row.features_json));
    mainDb.prepare(`INSERT INTO telegram_links(
      workspace_id,owner_username,chat_id,telegram_user_id,telegram_username,active,features_json,linked_at,updated_at)
      VALUES(?,?,?,?,?,1,?,?,?)
      ON CONFLICT(workspace_id) DO UPDATE SET owner_username=excluded.owner_username,
        chat_id=excluded.chat_id, telegram_user_id=excluded.telegram_user_id,
        telegram_username=excluded.telegram_username, active=1,
        features_json=excluded.features_json, linked_at=excluded.linked_at,
        updated_at=excluded.updated_at`)
      .run(Number(row.workspace_id), row.owner_username || '', String(chatId), String(telegramUserId || ''),
        String(telegramUsername || ''), featuresJson, at, at);
    mainDb.exec('COMMIT');
  } catch (e) {
    try { mainDb.exec('ROLLBACK'); } catch { /* لا معاملة */ }
    throw e;
  }
  return telegramLinkForWorkspace(mainDb, row.workspace_id);
}

export function unlinkTelegramWorkspace(mainDb, workspaceId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('DELETE FROM telegram_links WHERE workspace_id=?').run(Number(workspaceId)).changes > 0;
}

export function unlinkTelegramChat(mainDb, chatId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('DELETE FROM telegram_links WHERE chat_id=?').run(String(chatId)).changes > 0;
}

export function markTelegramChatInactive(mainDb, chatId) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('UPDATE telegram_links SET active=0,updated_at=? WHERE chat_id=?')
    .run(new Date().toISOString(), String(chatId)).changes > 0;
}

export function linkedTelegramWorkspaceIds(mainDb) {
  ensureTelegramTables(mainDb);
  return mainDb.prepare('SELECT workspace_id FROM telegram_links WHERE active=1 ORDER BY workspace_id')
    .all().map((r) => Number(r.workspace_id));
}

export function publicTelegramStatus(mainDb, workspaceId, env = process.env) {
  const link = telegramLinkForWorkspace(mainDb, workspaceId);
  const fallback = Number(workspaceId) === 1 && !!env.TELEGRAM_CHAT_ID;
  return {
    botUsername: telegramBotUsername(env),
    botConfigured: !!env.TELEGRAM_BOT_TOKEN,
    linked: !!link || fallback,
    linkedViaBot: !!link,
    telegramUsername: link?.telegram_username || '',
    linkedAt: link?.linked_at || null,
    features: link ? parseFeatures(link.features_json) : { ...TELEGRAM_DEFAULT_FEATURES },
    featureKeys: TELEGRAM_FEATURES,
  };
}

// ── قوالب رسائل تيليغرام (ميلود 2026-12-27) ─────────────────────
// شكل واحد فاخر لكل ما يصل: أيقونة النوع + عنوان عريض، فاصل،
// ملخص بعدد عريض، بطاقة لكل طلبية/شحنة، وخطوة تالية واضحة.
// HTML تيليغرام: الهاتف وكود التتبع داخل <code> فيُنسخان بضغطة
// واحدة ويبقيان باتجاههما الصحيح وسط النص العربي. كل محتوى من
// الزبون/الشركة يُهرَّب قبل الإدراج، وإن رفض تيليغرام التنسيق
// لأي سبب يُعاد الإرسال نصًا عاديًا (sendTelegramNotification).
export const escTelegram = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const tgBold = (v) => `<b>${escTelegram(v)}</b>`;
export const tgCode = (v) => `<code>${escTelegram(v)}</code>`;
export const TELEGRAM_DIVIDER = '━━━━━━━━━━━━━━';
// title/summary/hint نصوص جاهزة للعرض (summary/hint قد تحمل <b>
// حول الأعداد من مواقع البناء الثابتة)، lines بطاقات جاهزة.
export function formatTelegramMessage({ icon = '🔔', title = '', summary = '', lines = [], hint = '' } = {}) {
  const parts = [`${icon} ${tgBold(title)}\n${TELEGRAM_DIVIDER}${summary ? `\n${summary}` : ''}`];
  const body = (Array.isArray(lines) ? lines : [lines]).filter(Boolean);
  if (body.length) parts.push(body.join('\n\n'));
  if (hint) parts.push(`👉 ${hint}`);
  return parts.join('\n\n');
}
// بطاقة مرجع طلبية/شحنة: المعرف والهاتف دائمًا، وكود التتبع لو
// متوفر فقط — بعد الشحن، قبل الشحن غير متوفر فلا يُذكر أبدًا.
export function telegramRefCard({ id = null, phone = '', trackingCode = '', extra = '' } = {}) {
  const rows = [];
  if (id) rows.push(`🧾 ${tgBold(`طلبية #${id}`)}`);
  rows.push(`📞 الهاتف: ${phone ? tgCode(phone) : '—'}`);
  if (trackingCode) rows.push(`🚚 كود التتبع: ${tgCode(trackingCode)}`);
  if (extra) rows.push(extra);
  return rows.join('\n');
}
