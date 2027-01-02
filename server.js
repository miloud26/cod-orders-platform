import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync, mkdirSync, unlinkSync, renameSync, statSync, openSync, fsyncSync, closeSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { openDb, nowIso, getSetting, setSetting, addEvent, actorSnapshot, ensureDbVersion, bumpDbVersion, totalChanges, normalizeStoredDay, repairConfirmedAtBackfill, CONFIRMED_AT_REPAIR_KEY, repairUploadedDate20261227, UPLOADED_DATE_REPAIR_20261227_KEY, hasFullWipeMarker, wipeAllPlatformData, FULL_WIPE_20261230_PURGE_KEY, restorePhoneRatios, PHONE_RATIOS_PRESERVED_20261230_KEY } from './src/db.js';
import { ROLES, can, hashPassword, verifyPassword, verifyPasswordAsync, createSession, userFromSession, destroySession, revokeUserSessions, encryptSecret, decryptSecret } from './src/auth.js';
import { PRE_SHIPMENT_STATUSES, UPLOADED_STATUS, MANUAL_UPLOADED_STATUS, CONFIRMED_DEFERRED_STATUS, rowToOrder, upsertOrders, deleteOrders, csvToOrders, parseExternalOrdersCsv, ordersToCsv, computeStats, channelRowsToOrders, isConfirmedStatus, isCancelledStatus, planDuplicateOrderCleanup, cleanupDuplicateOrders, CONFIRM_PHONE_ONCE_KEY, CONFIRM_PHONE_ONCE_PHONE, planConfirmOrderByPhone, confirmOrderByPhone, TODAY_COUNTS_ONCE_KEY, planTodayDuplicateCounts, fixTodayDuplicateCounts, autoHideCancelledOrders, sheetOrderNotifyDecision } from './src/orders.js';
import { listCatalog, saveCatalogProduct, deleteCatalogProduct, resolveShipmentVariant, aggregateCatalogStats, saveCatalogStatsSnapshots, enrichCompanyShipments, extractShipmentSkus, setProductStock, setVariantStock, computeCatalogInventory, assertShipmentStockAvailable, buildShipmentInputs, isShipmentProductRejection } from './src/products.js';
import { attributeCampaignSpend, dedupeMetaCampaigns, dedupeMetaAccountTotals, metaAccountTotalsFromCampaigns, metaGrossSpend, metaSpendCurrency, listMetaConnections, publicMetaConnection, saveMetaConnection, deleteMetaConnection } from './src/meta-ads.js';
import { loadServiceAccount, readSheetRows, writeOrderBack } from './src/sheets.js';
import { fetchRowsViaAppsScript, pushUpdateViaAppsScript, sendOrderToSheet } from './src/appscript.js';
import { Accuratess, SHIPMENT_STATUS_AR, carrierStatusEvent, courierNoteOf, courierNotesOf } from './src/accuratess.js';
import { generateVapidKeys, sendWebPush } from './src/push.js';
import { ensurePersonCodes, displayName, publicPerson, assignUnassignedOrders, redistributeWorkerOrders, orderBelongsToWorker, orderWritableByWorker, markWorked, refreshPhoneProfiles, syncPhoneOutcomeHistory, normalizePhone, workerEarnings, resetWorkerAccount, splitConfirmedAttributionByDate, zeroConf004DeliveredBeforeToday } from './src/workers.js';
import { tursoBackupNow, tursoSyncIfNewer, tursoConfigured, tursoListGenerations, tursoDownloadGeneration, tursoSnapshotNow, tursoRestoreDetailed, tursoPurgeAllExceptCurrent, tursoWipeResidueCounts } from './src/turso-backup.js';
import { DatabaseSync } from 'node:sqlite';
import { ensureCrmTables, scheduleCallback, dueCallbacks, attachOrderRisk, financeDiscrepancies, searchCrm, listNotifications, countNotifications, markNotificationsRead, createNotification, createNotificationBothRoles, notifyCourierNote, sendTelegramNotification, claimTelegramSentKey, releaseTelegramSentKey } from './src/crm.js';
import deliveryZonesStatic from './src/deliveryZones.json' with { type: 'json' };
import { CANONICAL_ZONES, lyCanonicalFromCompanyPair, resolveLyCanonical } from './src/canonical-zones.js';
import { getWorkMonitorConfig, saveWorkMonitorConfig, normalizeWorkMonitorConfig, evaluateWorkMonitor, claimWorkMonitorTelegram, workMonitorTelegramSent, planWorkMonitorTelegram, recordWorkMonitorTelegramSent, filterTelegramEventForFeatures, WORK_MONITOR_TIMEZONES, getTrackingConfig, saveTrackingConfig, normalizeTrackingConfig } from './src/work-monitor.js';
import { ensureStoreTables, seedStoreIfOwner, storeData, saveStoreProduct, saveStoreShipping, storeZoneFees, STORE_SETTING_KEYS, STORE_TEMPLATES, STORE_PROTECTION_KEYS } from './src/store.js';
import { sofizpayConfig, sofizpayAmountDzd, sofizpayCheckoutUrl, verifySofizpayWebhook, sofizpayPaid, SOFIZPAY_PUBLIC_KEY_PEM } from './src/sofizpay.js';
import { whatsappConfig, publicWhatsAppConfig, saveWhatsAppConfig, queueWhatsAppEvent, whatsappEventForCarrierStatus, whatsappEventForOrderStatus, recentWhatsAppMessages, normalizeWhatsAppPhone, sendWhatsAppTemplate, whatsappTemplateParams, WHATSAPP_SENDER } from './src/whatsapp.js';
import { ensureTelegramTables, telegramBotUsername, createTelegramLinkCode, telegramLinkForWorkspace, telegramLinkForChat, consumeTelegramLinkCode, unlinkTelegramWorkspace, unlinkTelegramChat, markTelegramChatInactive, linkedTelegramWorkspaceIds, publicTelegramStatus, telegramFeatureEnabled, telegramFeaturesForWorkspace, normalizeTelegramFeatures, escTelegram, tgBold, tgCode, formatTelegramMessage, telegramRefCard } from './src/telegram.js';
// قائمة أسعار العميل المدعومة فقط (133 منطقة / 481 فرعية): المناطق
// الداخلية عند الشركة («دخل الشركة»…) ليست في قائمة العميل، فلا تظهر
// في تعديل منطقة الطلبية ولا تُقبل عند الحفظ أو الرفع.
// v399 ميلود: قائمة أسعار العميل صارت مشتقة من سجل المناطق الموحّد
// (src/canonical-zones.json): كل منطقة/فرعية بمعرف KORVEX موحّد،
// ومعرفها عند الفرسان، ومتوسط سعر الشحن من عينات الشركات الموثقة
// (اليوم عينة الفرسان وحدها فيساوي السعر الحالي حرفيًا). التقاطع
// الأصغر بين قوائم الأسعار المتاحة هو هذه القائمة 133/481 نفسها؛
// قوائم بقية الشركات ليست عامة وتُطابَق بالمعرف الموحّد عند ربطها.
const CUSTOMER_PRICE_ZONES = CANONICAL_ZONES.libya.zones.map((z) => ({
  id: z.companies.forsan.zoneId, name: z.name,
  canonicalId: z.canonicalId, code: z.code,
  subzones: z.subzones.map((x) => ({
    id: x.companies.forsan.subzoneId, name: x.name, fee: x.averageFee,
    canonicalId: x.canonicalId, code: x.code, averageFee: x.averageFee,
  })),
}));
// حسم منطقة الرفع من قائمة أسعار العميل نفسها (v306): الطلب 899 معروض
// «طرابلس / طريق المطار» لكن معرفات مخزنة قديمة/متناقضة (مثل ضواحي
// طرابلس/طريق المطار أو فرعية من منطقة أخرى) كانت تُرسل كما هي فترفض
// الشركة «المنطقة المحددة غير موجودة في قائمة أسعار العميل». الأسماء
// المعروضة على الطلبية هي الحقيقة عند غياب اختيار صريح من المنتقي،
// والمعرفات تُؤخذ من القائمة لا من ذاكرة قديمة.
function normalizeZoneName(value) {
  return String(value || '')
    .replace(/\s*✓\s*$/, '')
    .replace(/\s*[—–-]\s*\d+(?:[.,]\d+)?\s*د\.?\s*ل\.?\s*$/, '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
function customerZonePair(zoneId, subzoneId) {
  const zone = CUSTOMER_PRICE_ZONES.find((z) => String(z.id) === String(zoneId));
  const subzone = zone?.subzones?.find((x) => String(x.id) === String(subzoneId));
  return zone && subzone ? { zone, subzone } : null;
}
function resolveCustomerZone(order, params = {}) {
  const byNames = (zoneValues, subzoneValues) => {
    const zoneNames = [...new Set(zoneValues.map(normalizeZoneName).filter(Boolean))];
    const subzoneNames = [...new Set(subzoneValues.map(normalizeZoneName).filter(Boolean))];
    for (const zoneName of zoneNames) {
      const zone = CUSTOMER_PRICE_ZONES.find((z) => normalizeZoneName(z.name) === zoneName);
      if (!zone) continue;
      for (const subzoneName of subzoneNames) {
        const subzone = (zone.subzones || [])
          .find((x) => normalizeZoneName(x.name) === subzoneName);
        if (subzone) return { zone, subzone };
      }
    }
    return null;
  };
  // أسماء الاختيار الصريح ثم أسماء الطلبية المعروضة تسبق أي معرفات
  // متناقضة معها؛ المعرفات وحدها تُقبل إن لم يوجد زوج أسماء في القائمة.
  const named = byNames([params.zoneName], [params.subzoneName])
    || byNames([order?.wilaya, order?.commune], [order?.subzone_name, order?.commune]);
  if (named) return named;
  const explicit = customerZonePair(params.zoneId, params.subzoneId);
  if (explicit) return explicit;
  const zoneNames = [params.zoneName, order?.wilaya, order?.commune]
    .map(normalizeZoneName).filter(Boolean);
  const subzoneNames = [params.subzoneName, order?.subzone_name, order?.commune]
    .map(normalizeZoneName).filter(Boolean);
  const stored = customerZonePair(order?.zone_id, order?.subzone_id);
  if (stored) return stored;
  // فرعية وحيدة الاسم في القائمة كلها ولا اسم منطقة يناقضها: لا تخمين
  // عند تكرار الاسم (طريق المطار موجودة في طرابلس وضواحيها معًا).
  for (const subzoneName of [...new Set(subzoneNames)]) {
    const matches = CUSTOMER_PRICE_ZONES.flatMap((zone) => (zone.subzones || [])
      .filter((x) => normalizeZoneName(x.name) === subzoneName)
      .map((subzone) => ({ zone, subzone })));
    if (matches.length === 1
      && (!zoneNames.length || zoneNames.includes(normalizeZoneName(matches[0].zone.name))
        || zoneNames.includes(subzoneName))) return matches[0];
  }
  return null;
}
// منطقة المرسل ليست منطقة زبون: النسخ الناجحة قبل يومين كانت ترسل
// إعدادات المرسل كما هي (وقد تكون منطقة شركة داخلية مثل دخل الشركة
// 151/533)، وv306 فرضها داخل قائمة أسعار العميل أو 1/1 فانكسر الرفع.
// قائمة العميل تحكم منطقة المستلم وحدها؛ المرسل إعدادات أو 1/1.
function senderZoneForShipment() {
  const zoneId = Number(getSetting(db, 'senderZoneId'));
  const subzoneId = Number(getSetting(db, 'senderSubzoneId'));
  if (Number.isInteger(zoneId) && zoneId > 0
    && Number.isInteger(subzoneId) && subzoneId > 0) {
    return { zone: { id: zoneId }, subzone: { id: subzoneId } };
  }
  return { zone: { id: 1 }, subzone: { id: 1 } };
}
// أزواج مستلم مرشحة لنفس الفرعية: المحسوم من الأسماء أولًا، ثم المخزن
// على الطلبية، ثم كل زوج بنفس اسم الفرعية في القائمة (طريق المطار:
// طرابلس 1/22 وضواحي طرابلس 139/488). القائمة الثابتة قد تضم زوجًا
// غير مسعّر حيًا عند الشركة، فالحسم النهائي بفحص رسوم حي قبل الإنشاء.
function isZoneRejection(e) {
  const keys = (e?.graphqlErrors || []).flatMap((g) =>
    Object.keys(g?.extensions?.validation || {})).join(' ');
  // v309: رفض المنطقة قد يصل بلا extensions.validation فيصير 502،
  // فكان يُرمى من أول زوج بلا تجربة باقي الأزواج وبلا أزواج ظاهرة
  // (899 بعد v308). رفض GraphQL صريح بنص المنطقة = قبل الإنشاء حتمًا.
  return (e?.status === 400 || e?.status === 502)
    && Array.isArray(e?.graphqlErrors) && e.graphqlErrors.length > 0
    && /قائمة أسعار|المنطقة المحددة|recipientZone|recipientSubzone|senderZone|senderSubzone/.test(`${keys} ${e.message || ''}`);
}
function recipientZoneCandidates(order, params, resolved) {
  const out = []; const seen = new Set();
  const add = (pair) => {
    if (!pair) return;
    const key = `${pair.zone.id}/${pair.subzone.id}`;
    if (!seen.has(key)) { seen.add(key); out.push(pair); }
  };
  add(resolved);
  add(customerZonePair(params?.zoneId, params?.subzoneId));
  add(customerZonePair(order?.zone_id, order?.subzone_id));
  const names = [params?.subzoneName, order?.subzone_name, order?.commune]
    .map(normalizeZoneName).filter(Boolean);
  for (const name of [...new Set(names)]) {
    for (const zone of CUSTOMER_PRICE_ZONES) {
      for (const subzone of zone.subzones || []) {
        if (normalizeZoneName(subzone.name) === name) add({ zone, subzone });
      }
    }
  }
  return out;
}
import { safeTrackingUrl, readLimitedJson, isAllowedPushEndpoint, assertSafeOutboundUrl } from './src/url-safety.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
// تحميل .env بسيط دون تبعيات
if (existsSync(join(ROOT, '.env'))) {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const PORT = Number(process.env.PORT || 3000);
// على Vercel نظام الملفات للقراءة فقط عدا /tmp، فتذهب قاعدة البيانات هناك
// (مؤقتة: تُفقد عند إعادة النشر/تبديل النسخة — للإنتاج الدائم استخدم سيرفرًا بقرص دائم)
const IS_VERCEL = !!process.env.VERCEL;
const DATA_DIR = process.env.DB_PATH ? dirname(resolve(process.env.DB_PATH))
  : IS_VERCEL ? '/tmp/cod-orders-platform-data' : ROOT;
mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = process.env.DB_PATH || join(DATA_DIR, 'app.db');
// قاعدة واحدة لكل عملية، تُعاد فتحها إن استُبدل ملفها بنسخة Turso الأحدث.
let db = null;
let bootDbError = null;
try { db = openDb(DB_PATH); }
catch (e) {
  // قاعدة محلية تالفة لا تمنع الإقلاع ولا تُستبدل بفارغة: تُعزل
  // وتُستعاد من Turso قبل خدمة أي طلب (أدناه قبل bootSync).
  bootDbError = e;
  console.error('تعذر فتح قاعدة البيانات المحلية؛ ستُستعاد من Turso:', e.message);
}
// لكل صاحب بزنس جديد قاعدة بيانات مستقلة فارغة بنفس جداول المنصة كلها،
// محفوظة كملف SQLite داخل قاعدة المنصة الرئيسية (فتُنسخ معها إلى Turso)
// وتُفتح وحدها أثناء طلباته، فلا يرى بيانات غيره ولا يراها غيره.
// مساحة العمل 1 هي قاعدة ميلود الحالية كما هي بلا أي نقل أو مسح.
let mainDb = db;
let activeWorkspaceId = 1;
let tenantDb = null;
let tenantDbPath = '';
const tenantBlobHashes = new Map();
// v401 ميلود: لا نسخ لقاعدة المستأجر كاملة عند كل تعديل — القاعدة
// الأساسية (db_blob) تبقى، والصفحات المتغيرة وحدها تُحفظ في
// workspace_db_pages وتُركَّب فوق الأساسية عند الفتح. آخر نسخة
// محفوظة في الذاكرة للمقارنة صفحةً صفحة بلا قراءة الأساسية كل مرة.
const tenantPersistedBuffers = new Map();
const tenantPersistedChanges = new Map();
const registryEnsuredFor = new WeakSet();
function ensureWorkspaceRegistry() {
  // v436: تُجهَّز مرة واحدة لكل اتصال قاعدة رئيسية، لا DDL واستعلامات
  // عند كل طلب (كانت ~5% من CPU الخادم في البروفايل).
  if (registryEnsuredFor.has(mainDb)) return;
  mainDb.exec(`CREATE TABLE IF NOT EXISTS workspaces(
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner_username TEXT NOT NULL UNIQUE,
    db_blob BLOB, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  try { mainDb.exec('ALTER TABLE users ADD COLUMN workspace_id INTEGER NOT NULL DEFAULT 1'); } catch { /* موجود */ }
  try { mainDb.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''"); } catch { /* موجود */ }
  try { mainDb.exec('ALTER TABLE users ADD COLUMN password_prompt_seen INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
  mainDb.prepare("INSERT OR IGNORE INTO workspaces(id, owner_username, db_blob, created_at, updated_at) VALUES(1, '', NULL, ?, ?)")
    .run(nowIso(), nowIso());
  // مساحة ميلود الأصلية (1) لم تكن مسجلة باسم صاحبها، فكان رابطها
  // الشخصي فارغًا وبقي على /members العام. صاحبها هو أول مدير فيها
  // (ADM-001)، ويُزامَن هنا حتى يعمل /<username>/members فعليًا.
  try {
    const currentOwner = String(mainDb.prepare('SELECT owner_username FROM workspaces WHERE id=1').get()?.owner_username || '');
    const ownerStillAdmin = currentOwner && mainDb.prepare(
      "SELECT id FROM users WHERE lower(username)=lower(?) AND role='admin' AND COALESCE(workspace_id,1)=1").get(currentOwner);
    if (!ownerStillAdmin) {
      const firstAdmin = mainDb.prepare(
        "SELECT username FROM users WHERE role='admin' AND COALESCE(workspace_id,1)=1 ORDER BY CASE WHEN person_code='ADM-001' THEN 0 ELSE 1 END, id LIMIT 1").get();
      if (firstAdmin?.username && firstAdmin.username !== currentOwner) {
        mainDb.prepare('UPDATE workspaces SET owner_username=?, updated_at=? WHERE id=1')
          .run(firstAdmin.username, nowIso());
      }
    }
  } catch { /* جدول مستخدمين قديم بلا person_code: workspaceOwnerUsername يرجع للمدير الأول */ }
  try { mainDb.exec('CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users(lower(username))'); } catch { /* موجود */ }
  // v404 ميلود: حذف السوق الجزائري كاملًا والرجوع لليبيا فقط.
  // أي مساحة فرعية قديمة مخزنة تبقى خامدة في القاعدة بلا حذف بيانات،
  // وparent_workspace_id وحده يبقى ليرجع صاحبها لمساحته الأصلية.
  try { mainDb.exec('ALTER TABLE workspaces ADD COLUMN parent_workspace_id INTEGER'); } catch { /* موجود */ }
  // v401: صفحات قاعدة المستأجر المتغيرة فوق الأساسية + حجم/عدد الصفحات
  try { mainDb.exec('ALTER TABLE workspaces ADD COLUMN db_page_size INTEGER'); } catch { /* موجود */ }
  try { mainDb.exec('ALTER TABLE workspaces ADD COLUMN db_page_count INTEGER'); } catch { /* موجود */ }
  // v436: إصدار قاعدة المستأجر عند آخر حفظ للرئيسية، لمقارنته بملفه
  try { mainDb.exec('ALTER TABLE workspaces ADD COLUMN tenant_db_version INTEGER'); } catch { /* موجود */ }
  mainDb.exec(`CREATE TABLE IF NOT EXISTS workspace_db_pages(
    workspace_id INTEGER NOT NULL, page_no INTEGER NOT NULL, page BLOB NOT NULL,
    PRIMARY KEY (workspace_id, page_no))`);
  ensureTelegramTables(mainDb);
  registryEnsuredFor.add(mainDb);
}
function activateMainDb() {
  if (tenantDb) {
    // فشل الحفظ لا يغلق قاعدة متسخة ولا يرميها: تبقى مفتوحة
    // والخطأ يصل للطلب فيفشل مغلقًا بدل فقدان تعديلاتها.
    persistActiveWorkspace();
    try { tenantDb.close(); } catch { /* مغلقة */ } tenantDb = null; tenantDbPath = '';
  }
  db = mainDb; activeWorkspaceId = 1;
}
// v436: بصمة مستخدمي المستأجر — مزامنة السجل عند تغيّرهم فقط،
// لا عند كل حفظ طلبية (كانت استعلامات وكتابات سجل لكل طلب).
const registryUsersSignature = new Map();
function syncRegistryUsersFromTenant() {
  if (activeWorkspaceId <= 1 || !tenantDb) return;
  ensureWorkspaceRegistry();
  try { tenantDb.exec('ALTER TABLE users ADD COLUMN password_prompt_seen INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
  const rows = tenantDb.prepare('SELECT username, full_name, phone, password_hash, role, original_role, active, session_epoch, password_must_change, password_prompt_seen, created_at FROM users ORDER BY id').all();
  const signature = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  if (registryUsersSignature.get(activeWorkspaceId) === signature) return;
  const names = new Set(rows.map((r) => String(r.username).toLowerCase()));
  mainDb.exec('BEGIN');
  try {
  for (const r of rows) {
    const existing = mainDb.prepare('SELECT id, workspace_id FROM users WHERE lower(username)=lower(?)').get(r.username);
    if (existing && Number(existing.workspace_id || 1) !== activeWorkspaceId) continue;
    if (existing) mainDb.prepare('UPDATE users SET full_name=?, phone=?, password_hash=?, role=?, active=?, session_epoch=?, password_must_change=?, password_prompt_seen=? WHERE id=?')
      .run(r.full_name || '', r.phone || '', r.password_hash, r.role, r.active, Number(r.session_epoch) || 0, r.password_must_change?1:0, r.password_prompt_seen?1:0, existing.id);
    else mainDb.prepare('INSERT INTO users(username, full_name, phone, password_hash, role, original_role, active, created_at, workspace_id, session_epoch, password_must_change, password_prompt_seen) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(r.username, r.full_name || '', r.phone || '', r.password_hash, r.role, r.original_role || r.role, r.active, r.created_at || nowIso(), activeWorkspaceId, Number(r.session_epoch) || 0, r.password_must_change?1:0, r.password_prompt_seen?1:0);
  }
  for (const r of mainDb.prepare('SELECT id, username FROM users WHERE workspace_id=?').all(activeWorkspaceId)) {
    if (!names.has(String(r.username).toLowerCase())) mainDb.prepare('DELETE FROM users WHERE id=?').run(r.id);
  }
  mainDb.exec('COMMIT');
  } catch (e) {
    try { mainDb.exec('ROLLBACK'); } catch { /* لا معاملة */ }
    throw e;
  }
  // البصمة بعد نجاح المعاملة فقط؛ فشل جزئي يعيد المحاولة لاحقًا.
  registryUsersSignature.set(activeWorkspaceId, signature);
}
function createRegistrySession(username, role) {
  if (activeWorkspaceId > 1) syncRegistryUsersFromTenant();
  const registry = mainDb.prepare('SELECT id, username, role FROM users WHERE lower(username)=lower(?) AND workspace_id=?')
    .get(username, activeWorkspaceId);
  if (!registry) return createSession(db, { id: 0, username, role }, APP_SECRET);
  return createSession(mainDb, { id: registry.id, username: registry.username, role: registry.role }, APP_SECRET);
}
// تركيب قاعدة المستأجر الحالية: الأساسية + الصفحات المتغيرة فوقها،
// مقصوصة/ممدودة لعدد الصفحات المحفوظ (انكماش الملف لا يترك ذيلًا).
function reconstructTenantBuffer(workspaceId) {
  ensureWorkspaceRegistry();
  const row = mainDb.prepare(
    'SELECT db_blob, db_page_size, db_page_count FROM workspaces WHERE id=?').get(workspaceId);
  if (!row?.db_blob) return null;
  const base = Buffer.from(row.db_blob);
  const pageSize = Number(row.db_page_size) || 4096;
  const pageCount = Number(row.db_page_count) || Math.ceil(base.length / pageSize);
  const buf = Buffer.alloc(pageCount * pageSize);
  base.copy(buf, 0, 0, Math.min(base.length, buf.length));
  for (const p of mainDb.prepare(
    'SELECT page_no, page FROM workspace_db_pages WHERE workspace_id=? ORDER BY page_no')
    .all(workspaceId)) {
    Buffer.from(p.page).copy(buf, Number(p.page_no) * pageSize);
  }
  return buf;
}
function persistActiveWorkspace() {
  if (activeWorkspaceId <= 1 || !tenantDb) return;
  // v431: بلا أي تغيير منذ آخر حفظ لا checkpoint ولا قراءة ملف ولا هاش.
  const persistedMark = tenantPersistedChanges.get(activeWorkspaceId);
  if (persistedMark && persistedMark.db === tenantDb
      && persistedMark.changes === totalChanges(tenantDb)
      && tenantPersistedBuffers.has(activeWorkspaceId)) return;
  let blob;
  let checkpoint = null;
  try { checkpoint = tenantDb.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get(); }
  catch { checkpoint = null; }
  if (checkpoint && Number(checkpoint.busy || 0) === 0
      && Number(checkpoint.checkpointed || 0) >= Number(checkpoint.log || 0)) {
    blob = readFileSync(tenantDbPath);
  } else {
    // قارئ آخر/معاملة مفتوحة جعل checkpoint جزئيًا: لقطة VACUUM
    // متسقة فيها كل الملتزم، بدل نسخ ملف ناقص وادعاء الحفظ.
    const snapPath = `${tenantDbPath}.persist-tmp-${randomBytes(4).toString('hex')}`;
    try {
      tenantDb.exec(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
      blob = readFileSync(snapPath);
    } finally { try { unlinkSync(snapPath); } catch { /* غير موجود */ } }
  }
  ensureWorkspaceRegistry();
  const id = activeWorkspaceId;
  let pageSize = 4096;
  try { pageSize = Number(tenantDb.prepare('PRAGMA page_size').get()?.page_size) || 4096; } catch { /* افتراضي */ }
  const pageCount = Math.ceil(blob.length / pageSize);
  const prev = tenantPersistedBuffers.get(id) || reconstructTenantBuffer(id);
  if (prev && prev.equals(blob)) {
    tenantPersistedBuffers.set(id, blob);
    tenantPersistedChanges.set(id, { db: tenantDb, changes: totalChanges(tenantDb) });
    return; // لا تغيير: لا كتابة ولا مزامنة سجل من جديد
  }
  const changed = [];
  if (prev) {
    for (let i = 0; i < pageCount; i++) {
      const a = blob.subarray(i * pageSize, (i + 1) * pageSize);
      const b = prev.subarray(i * pageSize, (i + 1) * pageSize);
      if (!a.equals(b)) changed.push(i);
    }
  }
  // أساسية جديدة أو تغيير واسع: نسخة أساسية كاملة مرة واحدة وتمسح
  // الصفحات المتغيرة؛ غير ذلك الصفحات المتغيرة وحدها تُكتب.
  const fullRewrite = !prev || changed.length > Math.max(256, pageCount * 0.3);
  let tenantVersion = null;
  try { tenantVersion = Number(tenantDb.prepare("SELECT value FROM settings WHERE key='dbVersion'").get()?.value) || 0; } catch { /* */ }
  mainDb.exec('BEGIN');
  try {
    if (fullRewrite) {
      mainDb.prepare(`UPDATE workspaces SET db_blob=?, db_page_size=?, db_page_count=?,
        tenant_db_version=?, updated_at=? WHERE id=?`).run(blob, pageSize, pageCount, tenantVersion, nowIso(), id);
      mainDb.prepare('DELETE FROM workspace_db_pages WHERE workspace_id=?').run(id);
    } else {
      const upsert = mainDb.prepare(`INSERT INTO workspace_db_pages(workspace_id, page_no, page)
        VALUES(?,?,?) ON CONFLICT(workspace_id, page_no) DO UPDATE SET page=excluded.page`);
      for (const i of changed) {
        upsert.run(id, i, blob.subarray(i * pageSize, (i + 1) * pageSize));
      }
      mainDb.prepare('DELETE FROM workspace_db_pages WHERE workspace_id=? AND page_no>=?')
        .run(id, pageCount);
      mainDb.prepare(`UPDATE workspaces SET db_page_size=?, db_page_count=?,
        tenant_db_version=?, updated_at=? WHERE id=?`).run(pageSize, pageCount, tenantVersion, nowIso(), id);
    }
    mainDb.exec('COMMIT');
  } catch (e) {
    try { mainDb.exec('ROLLBACK'); } catch { /* لا معاملة */ }
    throw e;
  }
  tenantPersistedBuffers.set(id, blob);
  tenantPersistedChanges.set(id, { db: tenantDb, changes: totalChanges(tenantDb) });
  tenantBlobHashes.set(id, createHash('sha256').update(blob).digest('hex'));
  syncRegistryUsersFromTenant();
}
// إنهاء عمل خلفي داخل مساحة مستأجر: تغيير فعلي يرفع إصدارها
// ويفرّغ كاشها ويحفظها في الرئيسية؛ المستدعي ينسخ Turso مرة بعد
// الحلقة كلها. بلا تغيير لا رفع ولا نسخ.
function finalizeTenantBackground(workspaceId, beforeChanges) {
  if (activeWorkspaceId !== workspaceId || !tenantDb) return false;
  if (totalChanges(tenantDb) === beforeChanges) {
    persistActiveWorkspace();
    return false;
  }
  bumpDbVersion(tenantDb);
  invalidateBootstrapCache(workspaceId);
  persistActiveWorkspace();
  return true;
}
function activateWorkspace(workspaceId) {
  const id = Number(workspaceId) || 1;
  if (id <= 1) { activateMainDb(); return db; }
  if (activeWorkspaceId === id && tenantDb) { db = tenantDb; return db; }
  if (tenantDb) { persistActiveWorkspace(); try { tenantDb.close(); } catch { /* مغلقة */ } tenantDb = null; }
  ensureWorkspaceRegistry();
  const blob = reconstructTenantBuffer(id);
  if (!blob) throw Object.assign(new Error('قاعدة بيانات المستخدم غير موجودة'), { status: 500 });
  const dir = join(DATA_DIR, 'tenants'); mkdirSync(dir, { recursive: true });
  tenantDbPath = join(dir, `workspace-${id}.db`);
  tenantPersistedBuffers.set(id, blob);
  // v436: بلا Turso ملف المستأجر على القرص هو الأحدث دائمًا (الحفظ
  // للرئيسية دوري/عند التبديل لا لكل طلبية)؛ ملف أحدث من آخر حفظ
  // مخزن يُفتح كما هو ويُصالح للرئيسية، لا يُستبدل بنسخة أقدم.
  let trustLocalFile = false;
  if (!tursoConfigured() && existsSync(tenantDbPath)) {
    try {
      const row = mainDb.prepare('SELECT updated_at, tenant_db_version FROM workspaces WHERE id=?').get(id);
      const probe = new DatabaseSync(tenantDbPath, { readOnly: true });
      let fileVersion = null;
      try { fileVersion = Number(probe.prepare("SELECT value FROM settings WHERE key='dbVersion'").get()?.value) || 0; }
      catch { fileVersion = null; } finally { probe.close(); }
      if (fileVersion !== null && row?.tenant_db_version !== null && row?.tenant_db_version !== undefined)
        trustLocalFile = fileVersion >= Number(row.tenant_db_version);
      else {
        const storedAt = Date.parse(row?.updated_at || '') || 0;
        const fileAt = Math.max(statSync(tenantDbPath).mtimeMs,
          existsSync(tenantDbPath + '-wal') ? statSync(tenantDbPath + '-wal').mtimeMs : 0);
        trustLocalFile = fileAt > storedAt;
      }
    } catch { trustLocalFile = false; }
  }
  if (!trustLocalFile) {
    const hash = createHash('sha256').update(blob).digest('hex');
    const localHash = existsSync(tenantDbPath)
      ? createHash('sha256').update(readFileSync(tenantDbPath)).digest('hex') : '';
    if (tenantBlobHashes.get(id) !== hash || localHash !== hash) {
      const tmpPath = `${tenantDbPath}.tmp-${randomBytes(4).toString('hex')}`;
      writeFileSync(tmpPath, blob);
      const fd = openSync(tmpPath, 'r');
      try { fsyncSync(fd); } finally { closeSync(fd); }
      for (const suffix of ['-wal', '-shm']) { try { unlinkSync(tenantDbPath + suffix); } catch { /* لا ملف */ } }
      renameSync(tmpPath, tenantDbPath);
      tenantBlobHashes.set(id, hash);
    }
  }
  tenantDb = openDb(tenantDbPath);
  try { tenantDb.exec('ALTER TABLE users ADD COLUMN password_prompt_seen INTEGER NOT NULL DEFAULT 0'); } catch { /* موجود */ }
  try { tenantDb.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_lower_username_unique ON users(lower(username))'); } catch { /* تكرار قديم */ }
  ensureCrmTables(tenantDb); ensurePersonCodes(tenantDb);
  db = tenantDb; activeWorkspaceId = id;
  backfillCanonicalOrderIds(db);
  if (trustLocalFile) { try { persistActiveWorkspace(); } catch { /* الملف نفسه باقٍ */ } }
  return db;
}
// v433: كل المساحات للمزامنة/المراقبة التلقائية، لا مساحة ميلود وحدها.
function allWorkspaceIds() {
  try {
    ensureWorkspaceRegistry();
    return mainDb.prepare('SELECT id FROM workspaces ORDER BY id').all()
      .map((r) => Number(r.id)).filter(Boolean);
  } catch { return [1]; }
}
function createWorkspaceDatabase({ fullName, phone, username, password }) {
  ensureWorkspaceRegistry();
  const info = mainDb.prepare('INSERT INTO workspaces(owner_username, db_blob, created_at, updated_at) VALUES(?, NULL, ?, ?)')
    .run(username, nowIso(), nowIso());
  const workspaceId = Number(info.lastInsertRowid);
  try { return createWorkspaceDatabaseInner({ fullName, phone, username, password, workspaceId }); }
  catch (e) {
    try { if (tenantDb) tenantDb.close(); } catch { /* */ }
    tenantDb = null; tenantDbPath = ''; activateMainDb();
    try { mainDb.prepare('DELETE FROM users WHERE lower(username)=lower(?) AND workspace_id=?').run(username, workspaceId); } catch { /* */ }
    try { mainDb.prepare('DELETE FROM workspace_db_pages WHERE workspace_id=?').run(workspaceId); mainDb.prepare('DELETE FROM workspaces WHERE id=?').run(workspaceId); } catch { /* */ }
    const dir = join(DATA_DIR, 'tenants');
    for (const suffix of ['', '-wal', '-shm']) { try { unlinkSync(join(dir, `workspace-${workspaceId}.db${suffix}`)); } catch { /* */ } }
    throw e;
  }
}
function createWorkspaceDatabaseInner({ fullName, phone, username, password, workspaceId }) {
  const dir = join(DATA_DIR, 'tenants'); mkdirSync(dir, { recursive: true });
  tenantDbPath = join(dir, `workspace-${workspaceId}.db`);
  for (const suffix of ['', '-wal', '-shm']) { try { unlinkSync(tenantDbPath + suffix); } catch { /* جديد */ } }
  tenantDb = openDb(tenantDbPath);
  ensureCrmTables(tenantDb);
  const userInfo = tenantDb.prepare('INSERT INTO users(username, full_name, phone, password_hash, role, original_role, active, created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(username, fullName, phone, hashPassword(password), 'admin', 'admin', 1, nowIso());
  ensurePersonCodes(tenantDb);
  setSetting(tenantDb, 'workspaceId', String(workspaceId));
  ensureDbVersion(tenantDb, 0);
  db = tenantDb; activeWorkspaceId = workspaceId;
  persistActiveWorkspace();
  return { workspaceId, tenantUserId: Number(userInfo.lastInsertRowid) };
}
// v399: تعبئة المعرف الموحّد على طلبيات ليبيا الموجودة بلا نقل أي
// بيانات: من زوج الفرسان المخزن أو الأسماء المعروضة عبر السجل.
// ما لم يُحسم يبقى null ويُحسم عند تعديل المنطقة أو الرفع، لا تخمين.
const canonicalBackfilledDbs = new WeakSet();
function backfillCanonicalOrderIds(targetDb) {
  if (!targetDb || canonicalBackfilledDbs.has(targetDb)) return;
  canonicalBackfilledDbs.add(targetDb);
  try { targetDb.exec('ALTER TABLE orders ADD COLUMN canonical_zone_id INTEGER'); } catch { /* موجود */ }
  try { targetDb.exec('ALTER TABLE orders ADD COLUMN canonical_subzone_id INTEGER'); } catch { /* موجود */ }
  try {
    const rows = targetDb.prepare(`SELECT id, wilaya, commune, subzone_name, zone_id, subzone_id
      FROM orders WHERE canonical_zone_id IS NULL OR canonical_subzone_id IS NULL`).all();
    const upd = targetDb.prepare('UPDATE orders SET canonical_zone_id=?, canonical_subzone_id=? WHERE id=?');
    for (const o of rows) {
      let cz = null; let cs = null;
      const hit = lyCanonicalFromCompanyPair('forsan', o.zone_id, o.subzone_id)
        || resolveLyCanonical({ zoneName: o.wilaya, subzoneName: o.subzone_name || o.commune });
      if (hit) { cz = hit.zone.canonicalId; cs = hit.subzone.canonicalId; }
      if (cz && cs) upd.run(cz, cs, o.id);
    }
  } catch (e) { console.warn('تعذرت تعبئة المعرفات الموحدة:', e.message); }
}
function baseWorkspaceId(workspaceId) {
  try {
    const row = mainDb.prepare('SELECT parent_workspace_id FROM workspaces WHERE id=?').get(Number(workspaceId) || 1);
    return Number(row?.parent_workspace_id) || (Number(workspaceId) || 1);
  } catch { return Number(workspaceId) || 1; }
}
// كاش bootstrap قصير لكل مستخدم وإصدار قاعدة: أي تعديل يرفع dbVersion
// ويفرّغ الكاش فورًا، فلا بيانات قديمة ولا حساب ثقيل متكرر بلا تغيير.
const bootstrapCache = new Map();
const workMonitorCache = new Map();
// v408 ميلود (السرعة): تعديل في مساحة يفرّغ كاش مساحته وحدها، لا
// كاش كل المساحات؛ مفتاح الكاش يبدأ برقم المساحة حرفيًا.
const invalidateBootstrapCache = (workspaceId = null) => {
  if (workspaceId == null) { bootstrapCache.clear(); workMonitorCache.clear(); return; }
  const prefix = `${workspaceId}|`;
  for (const k of bootstrapCache.keys()) if (k.startsWith(prefix)) bootstrapCache.delete(k);
  // أي تعديل في المساحة يعيد تقييم مراقبة العمل فورًا (إشعار مؤجلة
  // مستحقة لا ينتظر انتهاء كاش التقييم)
  for (const k of workMonitorCache.keys()) if (k.startsWith(prefix)) workMonitorCache.delete(k);
};
// v408 ميلود: خطط الاشتراك بأسعار ليبية مقارنة بالسوق (متاجر 85/135
// د.ل، حصيل Core 199 د.ل — بحث 2026-12-28). الدفع تجريبي بلا بطاقة:
// «تم الدفع» يفعّل فورًا. حدود كل خطة على مساحة صاحبها وحدها.
const SUBSCRIPTION_PLANS = [
  { id: 'basic', name: 'الأساسية', tagline: 'لبداية منظمة بلا فوضى الشيتات', monthlyLyd: 69,
    limits: { ordersPerMonth: 300, workers: 2, carriers: 1 },
    features: ['تأكيد الطلبيات وحالات المكالمات','قنوات البيع Google Sheet وسحب الطلبيات بلا تكرار','بحث شامل وتاريخ كل طلبية','حتى 300 طلبية/شهر وعاملا تأكيد','شركة توصيل مربوطة واحدة وتتبع الشحنات'] },
  { id: 'growth', name: 'النمو', tagline: 'لفريق تأكيد يكبر وطلبيات أكثر', monthlyLyd: 129, featured: true,
    limits: { ordersPerMonth: 1000, workers: 5, carriers: 3 },
    features: ['كل الأساسية','حتى 1,000 طلبية/شهر و5 عمال تأكيد','3 شركات توصيل مربوطة','توزيع دوري وتخصص العمال بمنتجات','إعادة اتصال مجدولة وموثوقية رقم الهاتف','إحصائيات كل منتج على حدة'] },
  { id: 'pro', name: 'الاحترافية', tagline: 'لإدارة كاملة بالأرقام من الطلب إلى المال', monthlyLyd: 219,
    limits: { ordersPerMonth: 15000, workers: 15, carriers: null },
    features: ['كل النمو','حتى 15,000 طلبية/شهر و15 عامل تأكيد','شركات توصيل مربوطة بلا حد','مخزون لكل متغير وSKU','حسابات دقيقة وفايدة صافية وإنفاق Meta','إشعارات حقيقية بأصواتها وتنبيهات تيليغرام'] },
];
const subscriptionPriceLyd = (plan, months) =>
  plan.monthlyLyd * (months === 12 ? 10 : months);
function ensureSubscriptionTables() {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_subscription (
    id INTEGER PRIMARY KEY CHECK (id = 1), plan TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending', duration_months INTEGER,
    started_at TEXT, renews_at TEXT, updated_at TEXT NOT NULL DEFAULT '')`);
  db.exec(`CREATE TABLE IF NOT EXISTS subscription_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, plan TEXT NOT NULL,
    duration_months INTEGER NOT NULL, amount_lyd REAL NOT NULL,
    mode TEXT NOT NULL DEFAULT 'trial-no-card', paid_at TEXT NOT NULL)`);
  for (const col of ['provider TEXT', 'provider_ref TEXT', 'status TEXT',
    'currency TEXT', 'amount_dzd REAL']) {
    try { db.exec(`ALTER TABLE subscription_payments ADD COLUMN ${col}`); } catch {}
  }
  try { db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_pay_provider_ref
    ON subscription_payments(provider_ref) WHERE provider_ref IS NOT NULL`); } catch {}
}
// v481 SofizPay: جلسات دفع مركزية في القاعدة الرئيسية تربط مرجع
// البوابة بالمساحة والباقة والمدة والمبلغ، فالـwebhook بلا جلسة
// دخول يعرف أي مساحة يفعّل. الحالة تنتقل مرة واحدة (idempotent).
function ensurePaymentSessions() {
  ensureWorkspaceRegistry();
  mainDb.exec(`CREATE TABLE IF NOT EXISTS payment_sessions (
    ref TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE,
    workspace_id INTEGER NOT NULL, username TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL, duration_months INTEGER NOT NULL,
    amount_dzd REAL NOT NULL, amount_lyd REAL NOT NULL,
    mode TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    provider TEXT NOT NULL DEFAULT 'sofizpay',
    provider_transaction_id TEXT, order_number TEXT,
    created_at TEXT NOT NULL, paid_at TEXT, updated_at TEXT NOT NULL)`);
}
const sofizpayWebhookUrl = (token) =>
  `https://${PUBLIC_BASE_DOMAIN}/api/webhooks/sofizpay?token=${encodeURIComponent(token)}`;
// التفعيل/التجديد: التمديد من تاريخ الانتهاء الحالي إن كان مستقبليًا
// فلا تضيع أيام باقية عند التجديد المبكر، وإلا من الآن.
function activateSubscription(plan, months, { amountLyd, amountDzd = null,
  mode, providerRef = null }) {
  ensureSubscriptionTables();
  const now = new Date();
  const row = db.prepare('SELECT * FROM workspace_subscription WHERE id=1').get();
  const currentEnd = row?.renews_at ? Date.parse(row.renews_at) : NaN;
  const base = Number.isFinite(currentEnd) && currentEnd > now.getTime()
    && row?.status === 'active' ? new Date(currentEnd) : now;
  const renews = new Date(base); renews.setMonth(renews.getMonth() + months);
  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO workspace_subscription(id,plan,status,duration_months,started_at,renews_at,updated_at)
      VALUES(1,?,'active',?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET plan=excluded.plan,status='active',
        duration_months=excluded.duration_months,
        started_at=CASE WHEN workspace_subscription.status='active'
          AND workspace_subscription.renews_at>excluded.updated_at
          THEN workspace_subscription.started_at ELSE excluded.started_at END,
        renews_at=excluded.renews_at,updated_at=excluded.updated_at`)
      .run(plan.id, months, now.toISOString(), renews.toISOString(), now.toISOString());
    db.prepare(`INSERT OR IGNORE INTO subscription_payments
      (plan,duration_months,amount_lyd,mode,paid_at,provider,provider_ref,status,currency,amount_dzd)
      VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(plan.id, months, amountLyd, mode, now.toISOString(),
        providerRef ? 'sofizpay' : null, providerRef,
        'paid', amountDzd != null ? 'DZD' : 'LYD', amountDzd);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  return renews.toISOString();
}
function subscriptionState() {
  ensureSubscriptionTables();
  const row = db.prepare('SELECT * FROM workspace_subscription WHERE id=1').get();
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === row?.plan || p.name === row?.plan) || null;
  const renewsAt = row?.renews_at || '';
  const expired = !!(renewsAt && Date.parse(renewsAt) <= Date.now());
  const monthStartIsoValue = monthStartIso();
  let ordersThisMonth = 0, workers = 0;
  try { ordersThisMonth = Number(db.prepare(
    'SELECT COUNT(*) n FROM orders WHERE created_at>=?').get(monthStartIsoValue)?.n || 0); } catch {}
  try { workers = Number(db.prepare(
    "SELECT COUNT(*) n FROM users WHERE role='confirmation' AND COALESCE(active,1)=1").get()?.n || 0); } catch {}
  const c = deliveryCredentials();
  const carriersLinked = (c.username && c.password ? 1 : 0)
    + (getSetting(db, 'almayarPasswordEnc') && getSetting(db, 'almayarVerified') === '1' ? 1 : 0);
  return {
    current: { plan: plan?.name || row?.plan || '', planId: plan?.id || '',
      status: expired ? 'expired' : (row?.status || 'pending'),
      durationMonths: row?.duration_months ?? null,
      startedAt: row?.started_at || '', renewsAt,
      daysLeft: renewsAt ? Math.max(0, Math.ceil((Date.parse(renewsAt) - Date.now()) / 86400000)) : null },
    usage: { ordersThisMonth, workers, carriersLinked },
    plans: SUBSCRIPTION_PLANS.map((p) => ({ ...p,
      prices: { 1: subscriptionPriceLyd(p, 1), 6: subscriptionPriceLyd(p, 6), 12: subscriptionPriceLyd(p, 12) } })),
    durationsMonths: [1, 6, 12], currency: 'LYD',
    trialNoCard: sofizpayConfig().mode !== 'live',
    payment: (() => { const c = sofizpayConfig(); return {
      provider: 'sofizpay', mode: c.mode, currency: 'DZD',
      monthlyDzd: c.monthlyDzd, sandboxAmountDzd: c.sandboxAmountDzd,
      pricesDzd: Object.fromEntries(SUBSCRIPTION_PLANS.map((p) => [p.id,
        { 1: sofizpayAmountDzd(c, p.id, 1), 6: sofizpayAmountDzd(c, p.id, 6),
          12: sofizpayAmountDzd(c, p.id, 12) }])) }; })(),
    whatsapp: '+213777651022',
  };
}
// v431: حدود الباقات مطبقة كلها. بلا اشتراك مفعّل أو منتهٍ حد أدنى
// أضيق من الأساسية (50 طلبية/عامل/شركة) لا بلا حدود، والمنع على
// الزيادة وحدها: الموجود لا يُعطَّل ولا يُحذف ولا يُقفل العمل أبدًا.
// مساحة ميلود (الأصلية أو مستأجر باسمه) بلا حدود دائمًا.
const FREE_LIMITS = { ordersPerMonth: 50, workers: 1, carriers: 1 };
function isPlatformOwnerWorkspace() {
  if (activeWorkspaceId === 1) return true;
  try {
    const owner = String(workspaceOwnerUsername(activeWorkspaceId) || '').trim().toLowerCase();
    const platformOwner = String(workspaceOwnerUsername(1) || '').trim().toLowerCase();
    return !!owner && owner === platformOwner;
  } catch { return false; }
}
function monthStartIso() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers',
    year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((x) => x.type === 'year').value;
  const m = parts.find((x) => x.type === 'month').value;
  return new Date(`${y}-${m}-01T00:00:00+01:00`).toISOString();
}
function effectivePlanLimits() {
  if (isPlatformOwnerWorkspace()) return null;
  const st = subscriptionState();
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === st.current.planId);
  if (st.current.status === 'active' && plan)
    return { limits: plan.limits, planName: plan.name, active: true, usage: st.usage };
  return { limits: FREE_LIMITS, planName: '', active: false, usage: st.usage };
}
function planLimitBlock(kind) {
  const eff = effectivePlanLimits();
  if (!eff) return '';
  const { limits, usage } = eff;
  const tail = eff.active
    ? `باقة ${eff.planName}. رقِّ الباقة من الاشتراكات`
    : 'الحد المجاني. فعّل باقتك من الاشتراكات';
  if (kind === 'workers' && usage.workers >= limits.workers)
    return `وصلت حد ${tail} لإضافة عامل تأكيد آخر (${limits.workers}).`;
  if (kind === 'carriers' && limits.carriers != null
      && usage.carriersLinked >= limits.carriers)
    return `وصلت حد ${tail} لربط شركة توصيل أخرى (${limits.carriers}).`;
  if (kind === 'orders' && usage.ordersThisMonth >= limits.ordersPerMonth)
    return `وصلت حد ${tail} لطلبيات هذا الشهر (${limits.ordersPerMonth}).`;
  return '';
}
// خيارات حد الطلبيات الشهرية لنقطة الإدخال الوحيدة upsertOrders.
function planOrderOpts() {
  const eff = effectivePlanLimits();
  return eff ? { monthlyOrderLimit: eff.limits.ordersPerMonth, monthStartIso: monthStartIso() } : {};
}
const httpError = (status, message) => Object.assign(new Error(message), { status });
const PUBLIC_BASE_DOMAIN = String(process.env.PUBLIC_BASE_DOMAIN || 'korvex-solution.vercel.app').toLowerCase();
const WILDCARD_DOMAIN_ACTIVE = process.env.WILDCARD_DOMAIN_ACTIVE === '1';
function workspaceOwnerUsername(workspaceId) {
  const id = Number(workspaceId) || 1;
  ensureWorkspaceRegistry();
  const owner = String(mainDb.prepare('SELECT owner_username FROM workspaces WHERE id=?').get(id)?.owner_username || '').replace(/#DZ$/i, '');
  if (id !== 1) return owner;
  // لا تستثنِ مساحة ميلود: إن كان سجلها فارغًا/قديمًا فصاحبها أول
  // مدير فيها، وإلا لا رابط مخصص له وحده دون بقية أصحاب البزنس.
  try {
    if (owner && mainDb.prepare(
      "SELECT id FROM users WHERE lower(username)=lower(?) AND role='admin' AND COALESCE(workspace_id,1)=1").get(owner)) return owner;
    return mainDb.prepare(
      "SELECT username FROM users WHERE role='admin' AND COALESCE(workspace_id,1)=1 ORDER BY CASE WHEN person_code='ADM-001' THEN 0 ELSE 1 END, id LIMIT 1").get()?.username || owner || '';
  } catch {
    return owner || mainDb.prepare(
      "SELECT username FROM users WHERE role='admin' AND COALESCE(workspace_id,1)=1 ORDER BY id LIMIT 1").get()?.username || '';
  }
}
// الرابط الشخصي بصيغة subdomain حرفيًا كما طلب ميلود:
// https://<username>.korvex-solution.vercel.app/overview
// تنبيه بنية تحتية: Vercel لا يخدم wildcard تحت vercel.app (لا شهادة
// ولا توجيه لـ*.<project>.vercel.app)، فيعمل الرابط فعليًا فقط عند
// نطاق خاص مع *.domain وWILDCARD_DOMAIN_ACTIVE=1؛ قبلها personalUrl
// بالصيغة المطلوبة لكن personalUrlActive=false فلا يُحوَّل المستخدم
// إلى مضيف ميت. الرابط العامل فعليًا الآن هو المسار المخصص على
// النطاق الرئيسي نفسه: /<owner-username>/overview و/<owner>/members،
// للمدير وعماله معًا، بما فيهم مساحة ميلود الأصلية.
function personalPathForWorkspace(workspaceId) {
  const owner = workspaceOwnerUsername(workspaceId);
  return owner ? `/${encodeURIComponent(owner)}` : '';
}
function workspaceIdForOwner(username) {
  const wanted = String(username || '').trim().toLowerCase();
  if (!wanted) return 0;
  ensureWorkspaceRegistry();
  const row = mainDb.prepare('SELECT id FROM workspaces WHERE lower(owner_username)=?').get(wanted);
  if (row) return Number(row.id);
  // مساحة المنصة الأصلية قد يكون سجلها قديمًا فارغًا؛ صاحبها أول مدير.
  return workspaceOwnerUsername(1).toLowerCase() === wanted ? 1 : 0;
}
const ADMIN_VIEWS = ['store','overview','products','product','inventory','payouts','channels','apps','members','subscriptions','delivery-companies','winning-products'];
const CONFIRMATION_VIEWS = ['orders','search','shipments','earnings','settings','annonces'];
const SHARED_VIEWS = ['orders','search','shipments','settings','annonces'];
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
function sendStatusPage(res, status, title, message, links = null) {
  const safeLinks = Array.isArray(links) && links.length ? links : [
    { href: '/login', label: 'تسجيل الدخول' },
    { href: '/', label: 'الصفحة الرئيسية', secondary: true },
  ];
  const linksHtml = safeLinks.map((link) => {
    const href = /^\/[A-Za-z0-9/_-]*$/.test(String(link.href || '')) ? link.href : '/';
    return `<a${link.secondary ? ' class="secondary"' : ''} href="${escapeHtml(href)}">${escapeHtml(link.label)}</a>`;
  }).join('');
  const body = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">`
    + `<meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>${escapeHtml(title)} — KORVEX</title><style>`
    + `body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#F3F5F7;color:#10243E;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;text-align:center}`
    + `main{width:min(520px,100%);background:#fff;border:1px solid #E2E8F0;border-radius:18px;padding:36px 28px;box-shadow:0 24px 56px rgba(16,36,62,.13)}`
    + `h1{margin:0 0 12px;font-size:30px}p{margin:0 0 24px;color:#5B6B7F;font-weight:650;line-height:1.8}`
    + `a{display:inline-block;margin:4px;padding:11px 22px;border-radius:9px;background:#F04E02;color:#fff;text-decoration:none;font-weight:900}`
    + `a.secondary{background:#fff;color:#10243E;border:1.5px solid #D7DEE5}</style></head><body><main>`
    + `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${linksHtml}</main></body></html>`;
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(body);
}
function sendRedirect(res, location) {
  const raw = String(location || '');
  const safe = /^\/[A-Za-z0-9/_%\-?=&#.]*$/.test(raw) && !raw.startsWith('//') ? raw : '/login';
  res.writeHead(302, { Location: safe, 'Cache-Control': 'no-store' });
  return res.end();
}
function viewAllowedForRole(role, view) {
  if (view === 'login' || view === 'signup') return true;
  if (role === 'admin') return SHARED_VIEWS.includes(view) || ADMIN_VIEWS.includes(view);
  if (role === 'confirmation') return CONFIRMATION_VIEWS.includes(view);
  return false;
}
function safeHomeForUser(user) {
  const prefix = personalPathForWorkspace(Number(user?.workspaceId) || 1);
  return `${prefix}/${user?.role === 'confirmation' ? 'orders' : 'overview'}`;
}
// v494 ميلود: المنتجات المربحة ليست رابطًا عامًا؛ مربوطة بجلسة
// المستخدم ومساحة عمله واشتراكه هو. مساحة صاحب المنصة (1) معفاة
// كما في effectivePlanLimits، وغيرها يحتاج اشتراكًا نشطًا غير منتهٍ
// في قاعدة مساحته نفسها. القراءة من نسخة قاعدة المستأجر دون تبديل
// قاعدة طلب آخر جارٍ.
function winningProductsSubscribed(workspaceId) {
  const id = Number(workspaceId) || 1;
  if (id <= 1) return true;
  let probe = null;
  try {
    let row = null;
    if (activeWorkspaceId === id && tenantDb) {
      row = tenantDb.prepare('SELECT plan, status, renews_at FROM workspace_subscription WHERE id=1').get();
    } else {
      const blob = reconstructTenantBuffer(id);
      if (!blob) return false;
      probe = new DatabaseSync(':memory:');
      probe.deserialize(blob);
      row = probe.prepare('SELECT plan, status, renews_at FROM workspace_subscription WHERE id=1').get();
    }
    const plan = SUBSCRIPTION_PLANS.find((p) => p.id === row?.plan || p.name === row?.plan);
    return !!plan && row?.status === 'active'
      && !!row?.renews_at && Date.parse(row.renews_at) > Date.now();
  } catch { return false; }
  finally { try { probe?.close(); } catch { /* مغلقة */ } }
}
function routeAccess(req, view, workspaceId = null) {
  const sessionUser = sessionUserFromRequest(mainDb, req);
  // v407 ميلود: وهو مسجل الدخول، أي رابط دخول/تسجيل جديد يوجّهه
  // للوحته مباشرة برابطها النظيف، ولا تظهر فورم الدخول أبدًا.
  // بعد الخروج وحده تفتح هذه الروابط عاديًا.
  if (view === 'login' || view === 'signup') {
    return sessionUser
      ? { status: 302, location: safeHomeForUser(sessionUser), user: sessionUser }
      : { status: 200, user: null };
  }
  if (!sessionUser) return { status: 302, location: '/login' };
  if (workspaceId && Number(sessionUser.workspaceId || 1) !== Number(workspaceId)) {
    return { status: 403, user: sessionUser, title: 'هذا الرابط لبزنس آخر',
      message: 'أنت مسجل الدخول في بزنس آخر، لذلك لم نفتح لوحتك من هذا الرابط. ادخل من رابطك الشخصي الصحيح.',
      links: [{ href: safeHomeForUser(sessionUser), label: 'الرجوع إلى لوحتي' }, { href: '/', label: 'الصفحة الرئيسية', secondary: true }] };
  }
  if (!viewAllowedForRole(sessionUser.role, view)) {
    return { status: 403, user: sessionUser, title: 'ليس لديك حق الوصول إلى هذه الصفحة',
      message: 'هذا الرابط مخصص لدور آخر، ولم تُعرض أي بيانات منه. ارجع إلى صفحتك الآمنة.',
      links: [{ href: safeHomeForUser(sessionUser), label: 'الرجوع إلى صفحتي' }, { href: '/', label: 'الصفحة الرئيسية', secondary: true }] };
  }
  if (view === 'winning-products'
    && !winningProductsSubscribed(Number(sessionUser.workspaceId) || 1)) {
    const prefix = personalPathForWorkspace(Number(sessionUser.workspaceId) || 1);
    return { status: 403, user: sessionUser, title: 'المنتجات المربحة للمشتركين',
      message: 'هذه الصفحة مربوطة بحسابك واشتراكك أنت، واشتراك مساحتك غير مفعّل أو منتهٍ، لذلك لم تُعرض أي منتجات. فعّل اشتراكك ثم ارجع إليها من لوحتك.',
      links: [{ href: `${prefix}/subscriptions`, label: 'الاشتراكات' },
        { href: safeHomeForUser(sessionUser), label: 'الرجوع إلى لوحتي', secondary: true }] };
  }
  return { status: 200, user: sessionUser };
}
function tenantPageAccess(req, username, view = 'overview') {
  // رابط دخول/تسجيل ببادئة أي بزنس وهو مسجل: للوحته هو مباشرة،
  // حتى لو كانت البادئة لبزنس آخر أو غير موجودة.
  if (view === 'login' || view === 'signup') {
    const access = routeAccess(req, view);
    if (access.status === 302) return access;
  }
  const workspaceId = workspaceIdForOwner(username);
  if (!workspaceId) return { status: 404, title: 'الرابط غير موجود', message: 'هذا الرابط المخصص غير موجود. تأكد من اسم المستخدم أو ادخل من رابطك الشخصي الصحيح.' };
  return { ...routeAccess(req, view, workspaceId), workspaceId };
}
function personalUrlForWorkspace(workspaceId) {
  const owner = workspaceOwnerUsername(workspaceId);
  if (!owner) return `https://${PUBLIC_BASE_DOMAIN}/overview`;
  return `https://${owner}.${PUBLIC_BASE_DOMAIN}/overview`;
}
function hostSubdomain(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
  const suffix = '.' + PUBLIC_BASE_DOMAIN;
  return host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
}
function reopenDb(version = 0) {
  activateMainDb();
  try { mainDb.close(); } catch { /* مغلق أصلًا عند الاستعادة */ }
  tenantBlobHashes.clear();
  tenantPersistedBuffers.clear();
  registryUsersSignature.clear();
  mainDb = openDb(DB_PATH); db = mainDb; ensureWorkspaceRegistry();
  ensureDbVersion(db, version);
  invalidateBootstrapCache();
}
// فحص Turso رحلة شبكة تمسك قفل القاعدة: لا يُعاد إن فُحص قبل لحظات.
// التعديلات تفرض الفحص (maxAgeMs=0) حتى لا تُبنى على نسخة قديمة،
// والقراءات والمؤقّتات تقبل فحصًا عمره ثوانٍ فلا تتزاحم على القفل.
let lastTursoSyncCheckAt = 0;
// v454: آخر نتيجة مزامنة (رمز/حالة فقط، بلا رسائل أو بيانات) تظهر
// في /api/health حتى يُشخَّص فشل Turso حيًا بدل تخمين سببه.
let lastTursoSyncDiag = null;
const recordSyncDiag = (r) => {
  if (!r) return;
  lastTursoSyncDiag = { ok: !!r.ok, status: r.status || '', action: r.action || '',
    errorCode: r.errorCode || null, restored: !!r.restored, at: Date.now(),
    // v460: رسالة خطأ Turso مقصوصة ومجرّدة من أي سلاسل طويلة
    // للتشخيص الحي (رمز SQL وحده لا يحسم السبب).
    error: r.error ? String(r.error).replace(/[A-Za-z0-9+/=_-]{40,}/g, '…').slice(0, 200) : null,
    reason: r.conflict?.reason || null };
};
// v451 ميلود: نسخة خادم تفرّعت (تعديل محلي فشل نسخه الدائم) لا
// تخدم الطلبيات ولا تنسخ فرعها فوق Turso أبدًا: تعود لحقيقة Turso
// فورًا، وإن تعذرت الاستعادة تبقى معزولة 503 حتى تنجح.
let dbForkQuarantine = false;
async function syncDbFromTurso(maxAgeMs = 0, opts = {}) {
  if (!tursoConfigured()) return null;
  if (dbForkQuarantine && !(await recoverForkedInstance())) {
    return { ok: false, status: 'error', restored: false,
      error: 'نسخة خادم متفرعة معزولة حتى تعود لحقيقة Turso' };
  }
  // v431: الفحص المهدّأ لا يفكك قاعدة المستأجر ولا يعيد بناءها.
  if (maxAgeMs > 0 && Date.now() - lastTursoSyncCheckAt < maxAgeMs) return null;
  // v436: المستأجر يُحفظ ويبقى مفتوحًا أثناء الفحص؛ إغلاقه وإعادة
  // تركيبه وفتحه عند كل طلب كان كلفة بحجم قاعدته لكل طلبية. إن
  // استُعيدت نسخة أحدث (dbClosed) يُغلق ويُعاد فتحه من الأحدث.
  const keepTenantId = activeWorkspaceId > 1 && tenantDb ? activeWorkspaceId : 0;
  if (keepTenantId) { persistActiveWorkspace(); db = mainDb; }
  ensureWorkspaceRegistry();
  const result = await tursoSyncIfNewer(mainDb, DB_PATH, opts);
  recordSyncDiag(result);
  if (result.ok || result.restored) lastTursoSyncCheckAt = Date.now();
  else lastTursoSyncCheckAt = 0;
  if (result.dbClosed) reopenDb(result.version);
  else if (keepTenantId && tenantDb) { db = tenantDb; activeWorkspaceId = keepTenantId; }
  return result;
}
function getDbVersionSafe() {
  try { return Number(db.prepare("SELECT value FROM settings WHERE key='dbVersion'").get()?.value || 0); }
  catch { return 0; }
}
async function backupDb() {
  // v436: حفظ المستأجر في الرئيسية ثم النسخ، دون إغلاق قاعدته؛
  // الطلب التالي لنفس المساحة يكمل عليها مفتوحة بدل إعادة تركيبها.
  const keepTenantId = activeWorkspaceId > 1 && tenantDb ? activeWorkspaceId : 0;
  // v436: بلا Turso لا نسخ صفحات لكل طلبية — ملف المستأجر دائم على
  // القرص، والحفظ للرئيسية دوري/عند التبديل/الإغلاق. مع Turso
  // الحفظ قبل النسخ إلزامي كما كان حرفيًا.
  if (!tursoConfigured()) return null;
  if (dbForkQuarantine && !(await recoverForkedInstance())) {
    return { ok: false, status: 'error', restored: false,
      error: 'نسخة خادم متفرعة معزولة حتى تعود لحقيقة Turso' };
  }
  if (keepTenantId) { persistActiveWorkspace(); db = mainDb; }
  ensureWorkspaceRegistry();
  // إصدار القاعدة الرئيسية يُرفع هنا دائمًا قبل النسخ: تعديلات مساحة
  // عمل مستأجر (تسجيل signup مثلًا) كانت ترفع إصدار قاعدة المستأجر
  // وحدها، فيبقى إصدار الرئيسية مساويًا لميتا Turso ويُتخطى النسخ
  // كأنه «بلا تغيير»، فيضيع التسجيل وتسمح نسخة خادم أخرى بتسجيل
  // اسم المستخدم نفسه مرة ثانية (test2026 سُجل مرتين).
  bumpDbVersion(mainDb);
  const result = await tursoBackupNow(mainDb, DB_PATH);
  if (result.dbClosed) reopenDb(result.version);
  else if (keepTenantId && tenantDb) { db = tenantDb; activeWorkspaceId = keepTenantId; }
  if (!result.ok) {
    // فشل النسخ تنبيه نظام داخلي: سجل الخادم فقط، لا يُعرض أبدًا
    // في الاعلانات ولا الإشعارات ولا Push (أمر ميلود 2026-12-27).
    console.warn('فشل نسخ قاعدة البيانات الاحتياطي إلى Turso:',
      String(result.error || 'خطأ غير معروف').slice(0, 300));
  }
  return result;
}
// v451: إعادة النسخة المتفرعة لحقيقة Turso: الفرع يُحفظ كجيل تعارض
// في history (لا يضيع بصمت) وتُركّب نسخة Turso، ثم تُعاد فتح
// القاعدة والمستأجر من الحقيقة. فشلها = عزل 503 حتى تنجح.
async function recoverForkedInstance() {
  if (!tursoConfigured()) { dbForkQuarantine = false; return true; }
  try {
    const r = await tursoRestoreDetailed(DB_PATH);
    recordSyncDiag(r);
    if (r.restored || r.action === 'current' || r.action === 'local-newer') {
      reopenDb(r.version || 0);
      dbForkQuarantine = false;
      lastTursoSyncCheckAt = Date.now();
      return true;
    }
    if (r.action === 'no-meta') {
      // لا حقيقة دائمة بعد أصلًا: المحلي هو النسخة الوحيدة، لا عزل
      dbForkQuarantine = false;
      return true;
    }
    console.warn('تعذرت إعادة النسخة المتفرعة لحقيقة Turso:', String(r.error || r.status).slice(0, 300));
  } catch (e) {
    console.warn('تعذرت إعادة النسخة المتفرعة لحقيقة Turso:', e.message);
  }
  dbForkQuarantine = true;
  return false;
}
// قفل داخل العملية: لا تتداخل طلبات/مزامنة قنوات أثناء فحص الإصدار أو
// الاستعادة أو النسخ، فلا يُستخدم مقبض قاعدة أُغلق واستُبدل ملفه.
let dbLockHeld = false;
const dbLockQueue = [];
// أولوية القفل: طلبات المستخدم (رفراش/فتح صفحة) تتقدم على مؤقّتات
// الخلفية دائمًا، والمزامنة الخلفية تتنازل عن القفل قبل كل جلب خارجي
// إن كان مستخدم ينتظر، فلا يقف الرفراش خلف سحب شيت/شركة طويل.
function acquireDbLock(timeoutMs = 30000, priority = 0) {
  return new Promise((resolveLock, rejectLock) => {
    if (dbLockQueue.length >= 250) {
      rejectLock(Object.assign(new Error('الخادم مشغول الآن، حاول مجددًا بعد لحظات'), { status: 503 }));
      return;
    }
    const waiter = { resolveLock, rejectLock, timer: null, settled: false, priority };
    waiter.timer = setTimeout(() => {
      if (waiter.settled) return;
      waiter.settled = true;
      const idx = dbLockQueue.indexOf(waiter);
      if (idx >= 0) dbLockQueue.splice(idx, 1);
      rejectLock(Object.assign(new Error('الخادم مشغول الآن، حاول مجددًا بعد لحظات'), { status: 503 }));
    }, timeoutMs);
    waiter.timer.unref?.();
    dbLockQueue.push(waiter);
    pumpDbLock();
  });
}
function pumpDbLock() {
  if (dbLockHeld) return;
  let best = -1;
  for (let i = 0; i < dbLockQueue.length; i++) {
    if (dbLockQueue[i].settled) continue;
    if (best < 0 || dbLockQueue[i].priority > dbLockQueue[best].priority) best = i;
  }
  if (best < 0) { dbLockQueue.length = 0; return; }
  const waiter = dbLockQueue.splice(best, 1)[0];
  if (waiter.settled) { pumpDbLock(); return; }
  waiter.settled = true;
  clearTimeout(waiter.timer);
  dbLockHeld = true;
  let released = false;
  waiter.resolveLock(() => {
    if (released) return;
    released = true;
    dbLockHeld = false;
    pumpDbLock();
  });
}
// تنازل مؤقّت خلفي عن القفل قبل جلب خارجي طويل إن كان طلب مستخدم
// ينتظر: يُحرَّر القفل، يخدم المستخدم أولًا، ثم يُستعاد بأولوية خلفية
// مع فحص Turso وإعادة تفعيل القاعدة الرئيسية قبل متابعة الكتابة.
function makeDbLockYielder(holder) {
  return async () => {
    if (!holder.release) return;
    if (!dbLockQueue.some((w) => !w.settled && w.priority > 0)) return;
    holder.release(); holder.release = null;
    holder.release = await acquireDbLock(120000, -1);
    await syncDbFromTurso(30000);
    activateMainDb();
  };
}
// عند الإقلاع: إن كانت نسخة Turso أحدث من المحلية (حتى لو فيها مستخدمون)
// تُستعاد الأحدث؛ المحلية الأحدث إصدارًا تبقى وتُنسخ عند أول تعديل.
// حضور العمال لايف: آخر نبضة لكل مستخدم في ذاكرة العملية، وتُحفظ في
// القاعدة مموّهة (مرة كل 20 ثانية كحد أقصى) حتى يبقى «آخر نشاط» بعد
// إعادة الإقلاع. النبضة لا ترفع إصدار القاعدة ولا تنسخها إلى Turso.
const presenceSeen = new Map();
// إشارة رفراش إجباري مرة واحدة لكل الحسابات (2026-12-24): تُحفظ عند
// أول إقلاع بعد النشر، وتصل كل حساب مفتوح مع نبضة حضوره التالية
// (كل 15 ثانية) فيعيد جلب أرقامه الحقيقية من قاعدة البيانات فورًا
// وبنفس الشكل، دون انتظار تحديث الخمس دقائق ودون فقدان كتابة جارية.
const FORCE_REFRESH_ALL_KEY = 'forceRefreshAllAccounts20261224';
const FORCE_REFRESH_ALL_ID = '2026-12-24-all-accounts-1';
function forceRefreshSignal() {
  const raw = getSetting(db, FORCE_REFRESH_ALL_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return { id: parsed.id || FORCE_REFRESH_ALL_ID, issuedAt: parsed.issuedAt || null };
  } catch { return { id: String(raw), issuedAt: null }; }
}
function touchPresence(userId, persist = false) {
  const now = Date.now();
  presenceSeen.set(`${activeWorkspaceId}:${userId}`, now);
  if (!persist) return;
  try {
    const row = db.prepare('SELECT last_seen_at FROM users WHERE id = ?').get(userId);
    const stored = row?.last_seen_at ? Date.parse(row.last_seen_at) : 0;
    if (now - stored >= 60000) {
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date(now).toISOString(), userId);
    }
  } catch { /* الحضور لا يكسر أي طلب */ }
}
if (bootDbError) {
  if (!tursoConfigured()) throw bootDbError;
  const restored = await tursoRestoreDetailed(DB_PATH);
  if (!restored.ok && restored.action !== 'current') {
    throw Object.assign(new Error(
      `قاعدة البيانات المحلية تالفة وتعذرت استعادتها من Turso: ${restored.error || bootDbError.message}`),
    { result: restored });
  }
  db = openDb(DB_PATH); mainDb = db; activeWorkspaceId = 1;
  ensureWorkspaceRegistry();
}
// v456 ميلود: مزامنة الإقلاع على نسخة باردة بمهلة ميتا 1.5 ثانية
// كانت تنتهي قبل رد Turso فتبقى النسخة فارغة ترد 503 على الدخول؛
// الإقلاع ينتظر بمهلة واسعة مرة واحدة.
const bootSync = await syncDbFromTurso(0, { timeoutMs: 10000 });
ensureDbVersion(db, bootSync?.version || 0);
// v467 ميلود (2026-12-30): أمر صريح جديد بتصفير قاعدة KORVEX
// كلها حرفيًا، كل البيانات صفر ولا داتا تبقى، والبنية والهيكل
// والتقسيم واستقبال البيانات كما هي. يعمل مرة واحدة عند أول
// إقلاع إنتاجي بعد النشر، بعد مزامنة Turso مثبتة وقبل أي مؤقّت
// أو بذرة بيئة أو خدمة طلب: تُحذف صفوف كل الجداول ومساحات كل
// المستأجرين وملفاتهم المحلية، يُنسخ الفراغ إلى Turso، ثم تُحذف
// كل أجياله وحجوزات أسمائه القديمة. فشل أي خطوة يفشل الإقلاع
// مغلقًا بدل خدمة بيانات قديمة أو ادعاء تصفير غير دائم.
const fullWipeEnabled = IS_VERCEL
  || process.env.KORVEX_FULL_WIPE_20261230 === '1';
if (fullWipeEnabled && !hasFullWipeMarker(db)) {
  if (IS_VERCEL && !tursoConfigured()) {
    throw new Error('تصفير KORVEX الكامل متوقف: Turso غير مربوط في الإنتاج');
  }
  if (tursoConfigured() && !bootSync?.ok) {
    throw new Error('تصفير KORVEX الكامل متوقف: مزامنة Turso قبل التصفير غير مثبتة');
  }
  activateMainDb();
  ensureWorkspaceRegistry();
  ensureCrmTables(db);
  ensureStoreTables(db);
  ensureSubscriptionTables();
  ensureTelegramTables(mainDb);
  // v468: آخر نتائج مسلمة/مرتجعة من الشحنات المحلية والشركة تدخل
  // سجل النسب قبل الحذف، ثم تُحفظ مجاميعها لكل رقم وحدها.
  try { syncPhoneOutcomeHistory(db); } catch (e) {
    console.warn('تعذرت مزامنة نسب الهواتف قبل التصفير:', e.message);
  }
  const wipeResult = wipeAllPlatformData(db, { version: bootSync?.version || 0 });
  reopenDb(wipeResult.version);
  ensureCrmTables(db);
  ensureStoreTables(db);
  ensureSubscriptionTables();
  const tenantsDir = join(DATA_DIR, 'tenants');
  if (existsSync(tenantsDir)) {
    for (const entry of readdirSync(tenantsDir)) {
      rmSync(join(tenantsDir, entry), { recursive: true, force: true });
    }
  }
  let purgeCounts = null;
  if (tursoConfigured()) {
    const backup = await backupDb();
    if (!backup?.ok || !hasFullWipeMarker(db)) {
      throw new Error('تصفير KORVEX الكامل لم يثبت في Turso؛ لا خدمة قبل إثباته');
    }
    // حذف أجيال Turso القديمة لا يُسقط المنصة الصفرية إن تعثر:
    // الحالي صفر ومثبت، والحذف يُعاد في إقلاع لاحق حتى يثبت.
    try {
      await tursoPurgeAllExceptCurrent();
      activateMainDb();
      setSetting(db, FULL_WIPE_20261230_PURGE_KEY, nowIso());
      const finalBackup = await backupDb();
      if (!finalBackup?.ok || !hasFullWipeMarker(db)) {
        throw new Error('ختم حذف أجيال ما قبل التصفير لم يثبت في Turso');
      }
      purgeCounts = (await tursoPurgeAllExceptCurrent()).counts;
    } catch (e) {
      console.error('تصفير KORVEX مثبت، وحذف أجيال Turso القديمة سيُعاد:', e.message);
    }
  } else {
    setSetting(db, FULL_WIPE_20261230_PURGE_KEY, nowIso());
  }
  console.log(`تصفير KORVEX الكامل v468: حُذفت ${wipeResult.deletedRows} صفًا من ${wipeResult.tables} جدولًا، `
    + `الباقي settings=${wipeResult.remaining.settings} workspaces=${wipeResult.remaining.workspaces} `
    + `ونسب هواتف محفوظة ${wipeResult.preservedPhoneRatios.phones} رقمًا/${wipeResult.preservedPhoneRatios.outcomes} نتيجة، `
    + `إصدار القاعدة ${wipeResult.version}`
    + (purgeCounts ? `، أجيال Turso الباقية ${purgeCounts.historyGenerations} وحجوزات الأسماء ${purgeCounts.usernameClaims}` : ''));
} else if (fullWipeEnabled && hasFullWipeMarker(db)) {
  // v468: إن نفّذ v467 التصفير قبل تعديل ميلود وضاعت النسب من
  // القاعدة، تُسترجع مجاميعها من شحنات شركة التوصيل نفسها ببيانات
  // البيئة مرة واحدة فقط، دون إعادة ربط الشركة أو أي طلبية/مستخدم.
  // فشل الاسترجاع لا يُسقط المنصة؛ يُختم بصدق في الإعدادات/health.
  if (!getSetting(db, PHONE_RATIOS_PRESERVED_20261230_KEY)) {
    const existingOutcomes = (() => {
      try { return Number(db.prepare(
        'SELECT COUNT(*) AS n FROM phone_outcome_history').get().n); }
      catch { return 0; }
    })();
    if (existingOutcomes > 0) {
      const phones = Number(db.prepare(
        'SELECT COUNT(DISTINCT phone) AS n FROM phone_outcome_history').get().n);
      setSetting(db, PHONE_RATIOS_PRESERVED_20261230_KEY, JSON.stringify({
        source: 'existing-db', phones, outcomes: existingOutcomes, at: nowIso() }));
    } else {
      try {
        const username = String(process.env.ACCURATESS_USERNAME || '').trim();
        const password = String(process.env.ACCURATESS_PASSWORD || '').trim();
        if (!username || !password) throw new Error('بيانات شركة التوصيل غير موجودة في البيئة لاسترجاع النسب');
        const client = new Accuratess({
          endpoint: process.env.ACCURATESS_ENDPOINT
            || 'https://forsan.lg.accuratess.com:8443/graphql',
          username, password,
        });
        const first = await client.listShipments(1, 100);
        if (!first || !Array.isArray(first.data)) {
          throw new Error('رد شركة التوصيل بلا قائمة شحنات لاسترجاع النسب');
        }
        const lastPage = Math.min(10000,
          Number(first.paginatorInfo?.lastPage) || 1);
        const pages = [first];
        for (let start = 2; start <= lastPage; start += 4) {
          const batch = await Promise.all(
            Array.from({ length: Math.min(4, lastPage - start + 1) },
              (_, i) => client.listShipments(start + i, 100)));
          pages.push(...batch);
        }
        const byPhone = new Map();
        const seenCodes = new Set();
        for (const page of pages) for (const shipment of page?.data || []) {
          if (!shipment?.code || seenCodes.has(shipment.code)) continue;
          seenCodes.add(shipment.code);
          const code = shipment.status?.code || '';
          const outcome = code === 'DTR' ? 'delivered'
            : ['RTS', 'OTR', 'RCV', 'RTRN'].includes(code) ? 'returned' : '';
          const phone = normalizePhone(
            shipment.recipientMobile || shipment.recipientPhone);
          if (!outcome || !phone) continue;
          const row = byPhone.get(phone)
            || { phone, delivered: 0, returned: 0 };
          row[outcome]++;
          byPhone.set(phone, row);
        }
        const restored = restorePhoneRatios(db, [...byPhone.values()],
          { source: 'accuratess-recovery' });
        if (!restored.outcomes) {
          throw new Error('لا نتائج مسلمة/مرتجعة عند شركة التوصيل لاسترجاع النسب');
        }
        console.log(`نسب هواتف KORVEX v468: استُرجعت ${restored.phones} رقمًا/${restored.outcomes} نتيجة من شركة التوصيل`);
        if (tursoConfigured()) {
          const backup = await backupDb();
          if (!backup?.ok) console.error('نسب الهواتف المسترجعة لم تُنسخ بعد إلى Turso');
        }
      } catch (e) {
        console.error('تعذر استرجاع نسب هواتف KORVEX بعد تصفير v467:', e.message);
        setSetting(db, PHONE_RATIOS_PRESERVED_20261230_KEY, JSON.stringify({
          source: 'unavailable', phones: 0, outcomes: 0,
          error: String(e.message || e).slice(0, 200), at: nowIso() }));
        if (tursoConfigured()) {
          try { await backupDb(); } catch { /* يُعاد النسخ لاحقًا */ }
        }
      }
    }
  }
  if (tursoConfigured()) {
    // إعادة محاولة حذف أجيال ما قبل التصفير وتنظيف بقايا سباق
    // النشر، بلا إسقاط المنصة الصفرية إن تعثر الحذف مؤقتًا.
    try {
      const countTable = (table) => {
        try { return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n); }
        catch { return 0; }
      };
      const stillZero = countTable('users') === 0 && countTable('orders') === 0
        && countTable('store_products') === 0;
      const purgeSealed = !!getSetting(db, FULL_WIPE_20261230_PURGE_KEY);
      if (!purgeSealed || stillZero) {
        const residue = await tursoWipeResidueCounts();
        if (!purgeSealed || !residue?.currentFullWipe
            || residue.historyGenerations > 1 || residue.otherGenerationChunks > 0
            || residue.legacyChunks > 0 || residue.usernameClaims > 0) {
          const backup = await backupDb();
          if (!backup?.ok || !hasFullWipeMarker(db)) {
            throw new Error('نسخ القاعدة الصفرية غير مثبت قبل حذف الأجيال القديمة');
          }
          await tursoPurgeAllExceptCurrent();
          activateMainDb();
          setSetting(db, FULL_WIPE_20261230_PURGE_KEY, nowIso());
          const finalBackup = await backupDb();
          if (!finalBackup?.ok || !hasFullWipeMarker(db)) {
            throw new Error('ختم حذف أجيال ما قبل التصفير لم يثبت نهائيًا');
          }
          const counts = (await tursoPurgeAllExceptCurrent()).counts;
          console.log(`تصفير KORVEX v468: نظّفت بقايا سباق النشر، أجيال Turso الباقية ${counts.historyGenerations} وحجوزات الأسماء ${counts.usernameClaims}`);
        }
      }
    } catch (e) {
      console.error('حذف أجيال Turso قبل تصفير KORVEX سيُعاد في إقلاع لاحق:', e.message);
    }
  }
}
backfillCanonicalOrderIds(db, 'LY');
const bootChanges = totalChanges(db);
// ترميم confirmed_at التاريخي (v294) بعد مزامنة Turso حتى تُحفظ
// نتيجته وتُنسخ مع تغييرات الإقلاع، لا على نسخة محلية ستُستبدل.
try {
  const rep = repairConfirmedAtBackfill(db);
  // الترميم قد يكون جرى داخل openDb عند إعادة الفتح بعد مزامنة Turso
  // قبل عدّاد bootChanges؛ إعادة كتابة المفتاح تجعل تغييرات الإقلاع
  // تُنسخ إلى Turso فلا يُعاد الترميم على نسخة قديمة كل إقلاع.
  if (rep.changed || db.__confirmedAtRepairChanged)
    setSetting(db, CONFIRMED_AT_REPAIR_KEY, getSetting(db, CONFIRMED_AT_REPAIR_KEY));
} catch { /* لا يكسر الإقلاع */ }
// تصحيح مرفوعة 2026-12-27 الست: بعد Turso أيضًا، وإعادة كتابة مفتاحه
// عند أي تغيير حتى تُنسخ النتيجة ولا ترجع نسخة قديمة بالتاريخ الخاطئ.
try {
  const rep = repairUploadedDate20261227(db);
  if (rep.changed || db.__uploadedDateRepair20261227Changed)
    setSetting(db, UPLOADED_DATE_REPAIR_20261227_KEY,
      getSetting(db, UPLOADED_DATE_REPAIR_20261227_KEY));
} catch { /* لا يكسر الإقلاع */ }
let bootMigrated = false;
// ترحيلات/تصفيرات مؤرخة منجزة في الإنتاج (2026-12-16..23): لا تُعاد
// أبدًا على قاعدة مسترجعة أو جديدة بلا مفاتيحها — غياب المفتاح يُعلَّم
// منجزًا فقط دون مسح أو تحويل حالة واحدة.
for (const key of ['deleteOrders20261219b', 'wipeForChannels20261219',
  'revertOneConfirmed20261216', 'migrateConfirmed20261216',
  'clearLegacyProductField20261219', 'wipeOrdersRealWork20261219b',
  'wipeOrdersRealWork20261219c', 'wipeOrdersAndCompany20261223',
  'clearDeletedOrdersTombstones20261223']) {
  if (!getSetting(db, key)) { setSetting(db, key, '1'); bootMigrated = true; }
}
// تنظيف مرة واحدة (2026-12-24) بأمر ميلود: حذف كل الطلبات المكررة من
// قاعدة البيانات عند أول إقلاع بعد النشر. النسخ دخلت لأن الشيت كان
// يُسحب من مسارين بمفتاحين مختلفين؛ صار السحب مسارًا واحدًا بمفتاح
// وبصمة موحّدين. لا حذف قبل نسخة Turso الاحتياطية: إن فشل النسخ يُؤجَّل
// التنظيف للإقلاع التالي ولا يُعلَّم منجزًا. الباقية المرفوعة أو التي
// عليها اختيار متغير/ملاحظات أو الأقدم، وتُحذف النسخ الفارغة فقط.
if (!getSetting(db, 'dedupeDuplicateOrders20261224')) {
  const plan = planDuplicateOrderCleanup(db);
  if (!plan.deletable) {
    setSetting(db, 'dedupeDuplicateOrders20261224', JSON.stringify({ ...plan, deleted: 0 }));
    bootMigrated = true;
  } else {
    const backup = tursoConfigured() ? await backupDb() : null;
    if (tursoConfigured() && !backup?.ok) {
      console.warn('أُجّل تنظيف الطلبات المكررة: تعذرت نسخة Turso الاحتياطية قبل الحذف');
    } else if (!getSetting(db, 'dedupeDuplicateOrders20261224')) {
      // إن استعاد النسخ قاعدة أحدث أُعيد فتحها داخل backupDb، والتنظيف
      // يعيد حساب خطته على القاعدة الحالية، ونسختها في Turso أصلًا.
      const result = cleanupDuplicateOrders(db, 'system-dedupe');
      setSetting(db, 'dedupeDuplicateOrders20261224', JSON.stringify(result));
      bootMigrated = true;
      console.log(`تنظيف الطلبات المكررة: حُذفت ${result.deleted} نسخة فارغة من ${result.groups} مجموعة، وبقيت ${result.keptDuplicates} نسخة تحمل بيانات مختلفة`);
    }
  }
}
// إعادة وتأكيد مرة واحدة (2026-12-24) بأمر ميلود: طلبية كرسي الصلاة
// لرقم الهاتف 913260203 تعود لتظهر في جدول الطلبات (يُلغى حذفها
// الافتراضي إن كانت مخفية) وتصير «مؤكدة» من قاعدة البيانات عند أول
// إقلاع بعد النشر، دون اختيار نسخة منتج آخر لنفس الرقم مكانها ودون
// مساس بباقي الطلبيات. لا تغيير قبل نسخة Turso الاحتياطية:
// إن فشل النسخ يُؤجَّل للإقلاع التالي ولا يُعلَّم منجزًا. وإن لم توجد
// الطلبية بعد لا يُعلَّم أيضًا، فيُعاد عند الإقلاع التالي حتى توجد.
if (!getSetting(db, CONFIRM_PHONE_ONCE_KEY)) {
  const plan = planConfirmOrderByPhone(db, CONFIRM_PHONE_ONCE_PHONE);
  if (!plan.found) {
    console.warn(`أُجّلت إعادة طلبية ${CONFIRM_PHONE_ONCE_PHONE} إلى الجدول: الرقم غير موجود في قاعدة البيانات بعد`);
  } else if (!plan.needsChange) {
    setSetting(db, CONFIRM_PHONE_ONCE_KEY, JSON.stringify(plan));
    bootMigrated = true;
  } else {
    const backup = tursoConfigured() ? await backupDb() : null;
    if (tursoConfigured() && !backup?.ok) {
      console.warn(`أُجّلت إعادة طلبية ${CONFIRM_PHONE_ONCE_PHONE} إلى الجدول: تعذرت نسخة Turso الاحتياطية قبل التغيير`);
    } else if (!getSetting(db, CONFIRM_PHONE_ONCE_KEY)) {
      // إن استعاد النسخ قاعدة أحدث أُعيد فتحها داخل backupDb، والتأكيد
      // يعيد البحث في القاعدة الحالية، ونسختها قبل التغيير في Turso.
      const result = confirmOrderByPhone(db, CONFIRM_PHONE_ONCE_PHONE, 'system-confirm');
      if (result.found) {
        setSetting(db, CONFIRM_PHONE_ONCE_KEY, JSON.stringify(result));
        bootMigrated = true;
        console.log(`إعادة مرة واحدة: طلبية ${CONFIRM_PHONE_ONCE_PHONE} (#${(result.orderIds || [result.orderId]).join(', #')}) عادت لتظهر في الجدول وصارت مؤكدة من قاعدة البيانات`);
      } else {
        console.warn(`أُجّلت إعادة طلبية ${CONFIRM_PHONE_ONCE_PHONE} إلى الجدول: الرقم غير موجود في قاعدة البيانات بعد`);
      }
    }
  }
}
// ضبط حساب اليوم مرة واحدة (2026-12-24) بأمر ميلود: فترة اليوم فقط
// 26 واردة و1 مؤكدة، والنقص من المكررات وحدها لا من طلبيات حقيقية.
// يعمل بعد تأكيد رقم الهاتف أعلاه حتى يدخل في حساب المؤكدة. لا حذف
// قبل نسخة Turso الاحتياطية: إن فشل النسخ يُؤجَّل للإقلاع التالي ولا
// يُعلَّم منجزًا. وإن تعذّر بلوغ العددين بحذف نسخ مكررة فقط دون حذف
// مرفوعة أو حقيقية لا يُحذف شيء ولا يُعلَّم منجزًا، ويُذكر السبب.
if (!getSetting(db, TODAY_COUNTS_ONCE_KEY)) {
  const plan = planTodayDuplicateCounts(db);
  if (!plan.feasible) {
    console.warn(`أُجّل ضبط حساب اليوم ${plan.day} إلى ${plan.targetIncoming} واردة و${plan.targetConfirmed} مؤكدة: ${plan.reason}`);
  } else if (!plan.needsChange) {
    setSetting(db, TODAY_COUNTS_ONCE_KEY, JSON.stringify(plan));
    bootMigrated = true;
  } else {
    const backup = tursoConfigured() ? await backupDb() : null;
    if (tursoConfigured() && !backup?.ok) {
      console.warn('أُجّل ضبط حساب اليوم: تعذرت نسخة Turso الاحتياطية قبل حذف المكررات');
    } else if (!getSetting(db, TODAY_COUNTS_ONCE_KEY)) {
      // إن استعاد النسخ قاعدة أحدث أُعيد فتحها داخل backupDb، والضبط
      // يعيد حساب خطته على القاعدة الحالية، ونسختها في Turso أصلًا.
      const result = fixTodayDuplicateCounts(db, 'system-today-counts');
      if (result.feasible && result.afterIncoming === result.targetIncoming
        && result.afterConfirmed === result.targetConfirmed) {
        setSetting(db, TODAY_COUNTS_ONCE_KEY, JSON.stringify(result));
        bootMigrated = true;
        console.log(`ضبط حساب اليوم ${result.day}: حُذفت ${result.deleted} نسخة مكررة فقط، فصارت الواردة ${result.afterIncoming} والمؤكدة ${result.afterConfirmed}`);
      } else {
        console.warn(`أُجّل ضبط حساب اليوم ${result.day}: ${result.reason || 'لم يبلغ الحساب الهدف بحذف المكررات فقط'}`);
      }
    }
  }
}
// إصدار إشارة الرفراش الإجباري مرة واحدة عند أول إقلاع بعد النشر:
// كل الحسابات المفتوحة تلتقطها مع نبضة الحضور وتعيد جلب البيانات
// من قاعدة البيانات في نفس الوقت تقريبًا، مرة واحدة لكل حساب.
if (!getSetting(db, FORCE_REFRESH_ALL_KEY)) {
  setSetting(db, FORCE_REFRESH_ALL_KEY,
    JSON.stringify({ id: FORCE_REFRESH_ALL_ID, issuedAt: nowIso() }));
  bootMigrated = true;
  console.log('أُصدرت إشارة رفراش إجباري مرة واحدة لكل الحسابات المفتوحة');
}
if (IS_VERCEL) console.warn('تنبيه Vercel: قاعدة البيانات في /tmp مؤقتة وغير دائمة؛ اضبط APP_SECRET في متغيرات البيئة');

// سر التشفير: من env أو ملف محلي داخل مجلد البيانات (مستبعد من Git)
let APP_SECRET = String(process.env.APP_SECRET || '').trim();
const WEAK_APP_SECRETS = new Set([
  'change-me', 'changeme', 'secret', 'password', 'korvex-secret',
  'replace-with-a-long-random-secret', 'ضع_هنا_سرًا_عشوائيًا_طويلًا_32_حرفًا_على_الأقل',
]);
if (!APP_SECRET) {
  const secretFile = join(DATA_DIR, '.app-secret');
  if (existsSync(secretFile)) APP_SECRET = readFileSync(secretFile, 'utf8').trim();
  if (!APP_SECRET) {
    APP_SECRET = randomBytes(32).toString('hex');
    writeFileSync(secretFile, APP_SECRET, { mode: 0o600 });
    console.warn('تنبيه: لم يُضبط APP_SECRET، تم توليد سر محلي في مجلد البيانات');
  }
}
if (APP_SECRET.length < 32 || WEAK_APP_SECRETS.has(APP_SECRET.toLowerCase())) {
  // v287: رفض الإقلاع في v286 أسقط الإنتاج كله (FUNCTION_INVOCATION_FAILED)
  // لأن APP_SECRET المضبوط في Vercel أقصر من 32. لا نغيّر قيمة السر هنا:
  // الأسرار المشفرة والجلسات القائمة مربوطة بها، وتغييرها ييتّمها. نحذّر
  // بصوت عالٍ في السجلات ونكمل، والتدوير إلى سر ≥32 يتم بخطة هجرة واعية.
  console.error('تحذير أمني: APP_SECRET أقصر من 32 حرفًا أو placeholder؛ دوّره إلى سر عشوائي طويل مع هجرة الأسرار المشفرة');
}
// v467: بعد التصفير الكامل لا تعود تكاملات البيئة القديمة من
// تلقاء نفسها (شيت/شركة توصيل/Meta/تيليغرام/مدير env)، وإلا
// امتلأت القاعدة الصفرية فورًا. الربط الجديد يكون من إعدادات
// قاعدة البيانات نفسها بعد إنشاء الحساب الأول.
const envIntegrationAllowed = () => !hasFullWipeMarker(mainDb);
const envValue = (name) => envIntegrationAllowed() ? process.env[name] : undefined;
const telegramStatus = (workspaceId) => publicTelegramStatus(mainDb, workspaceId,
  { ...process.env, TELEGRAM_CHAT_ID: envValue('TELEGRAM_CHAT_ID') || '' });
// إعدادات افتراضية من env عند أول تشغيل
for (const [key, env] of [['spreadsheetId', 'SPREADSHEET_ID'], ['sheetName', 'SHEET_NAME'],
  ['serviceAccountPath', 'GOOGLE_SERVICE_ACCOUNT_PATH'], ['accuratessEndpoint', 'ACCURATESS_ENDPOINT'],
  ['accuratessUsername', 'ACCURATESS_USERNAME']]) {
  if (envValue(env) && !getSetting(db, key)) setSetting(db, key, envValue(env));
}
if (envValue('ACCURATESS_PASSWORD') && !getSetting(db, 'accuratessPasswordEnc')) {
  setSetting(db, 'accuratessPasswordEnc', encryptSecret(APP_SECRET, envValue('ACCURATESS_PASSWORD')));
}
// روابط الشيتات والتوكنات تُحفظ مشفرة بمفتاح البيئة، والقديم الصريح
// يُهاجر مرة واحدة ثم يُمسح صريحه، مع توافق رجعي عند القراءة.
for (const key of ['appsScriptUrl', 'appsScriptPushUrl', 'appsScriptToken', 'webhookSecret']) {
  const plain = getSetting(db, key);
  if (plain && !String(plain).startsWith('enc:')) {
    setSetting(db, key + 'Enc', encryptSecret(APP_SECRET, plain));
    setSetting(db, key, '');
  }
}
try {
  for (const ch of db.prepare("SELECT id, fetch_url FROM sales_channels WHERE fetch_url <> ''").all()) {
    db.prepare('UPDATE sales_channels SET fetch_url_enc=?, fetch_url=? WHERE id=?')
      .run(encryptSecret(APP_SECRET, ch.fetch_url), '', ch.id);
  }
} catch { /* قاعدة قديمة قبل عمود التشفير */ }
// أول مدير من env (لا بعد تصفير v467: الإعداد الأول فارغ حقًا)
if (envValue('ADMIN_USERNAME') && envValue('ADMIN_PASSWORD') &&
    !db.prepare('SELECT id FROM users LIMIT 1').get()) {
  db.prepare('INSERT INTO users(username, full_name, password_hash, role, original_role, active, created_at) VALUES(?,?,?,?,?,?,?)')
    .run(envValue('ADMIN_USERNAME'), String(envValue('ADMIN_FULL_NAME') || '').trim(), hashPassword(envValue('ADMIN_PASSWORD')), 'admin', 'admin', 1, nowIso());
  console.log('تم إنشاء أول مدير من متغيرات البيئة');
}
ensurePersonCodes(db); ensureCrmTables(db);
// طلب ميلود 2026-12-26: المؤكدة غير المسلمة من 2026-12-05 إلى
// CONF-004 وقبلها إلى ADM-001؛ المسلمة لا تُمس هنا أبدًا.
splitConfirmedAttributionByDate(db, { skipDelivered: true });
// طلب ميلود 2026-12-26 أخيرًا (يلغي الـ85): Sara CONF-004 صفر
// مستلمة والعد من اليوم، ويُحذف معرفها من كل مسلمة سابقة حتى لا
// تُعرض لها، وبياناتها لاحقًا فقط من اليوم.
zeroConf004DeliveredBeforeToday(db);
// الملغاة منذ أكثر من 24 ساعة تُخفى افتراضيًا وحدها عند كل إقلاع أيضًا
autoHideCancelledOrders(db);
if (totalChanges(db) !== bootChanges) {
  bumpDbVersion(db);
  await backupDb();
}

// لا روابط قدرية ولا أسماء حسابات مدمجة في الكود: التكاملات من
// الإعدادات المشفرة أو متغيرات البيئة فقط، والغياب يفشل مغلقًا.
function deliveryCredentials() {
  const storedUsername = String(getSetting(db, 'accuratessUsername') || '').trim();
  const envUsername = String(envValue('ACCURATESS_USERNAME') || '').trim();
  const envPassword = String(envValue('ACCURATESS_PASSWORD') || '').trim();
  // v298: بيانات البيئة لصاحب المنصة وحده. مساحته قد تكون الرئيسية (1)
  // أو مساحة مستأجر باسمه نفسه (رابطه الشخصي)، فحصرها في 1 كان يجعل
  // المزامنة تقول «غير مربوطة» رغم v297. مستأجر آخر لا يرثها أبدًا،
  // إلا إن ضبط اسم حساب الشركة نفسه المضبوط في البيئة فكلمة مرور
  // البيئة لذلك الحساب بعينه.
  let platformOwnerWorkspace = activeWorkspaceId === 1;
  if (!platformOwnerWorkspace) {
    try {
      const owner = String(workspaceOwnerUsername(activeWorkspaceId) || '').trim().toLowerCase();
      const platformOwner = String(workspaceOwnerUsername(1) || '').trim().toLowerCase();
      platformOwnerWorkspace = !!owner && owner === platformOwner;
    } catch { platformOwnerWorkspace = false; }
  }
  const username = storedUsername || (platformOwnerWorkspace ? envUsername : '');
  let password = decryptSecret(APP_SECRET, getSetting(db, 'accuratessPasswordEnc'));
  // اسم حساب الشركة ليس إثبات ملكية: كلمة مرور البيئة لمساحة صاحب
  // المنصة وحدها، ولا تُنسخ أبدًا داخل قاعدة مستأجر.
  if (!password && platformOwnerWorkspace && envPassword) {
    password = envPassword;
    if (activeWorkspaceId === 1) {
      try { setSetting(db, 'accuratessPasswordEnc', encryptSecret(APP_SECRET, password)); } catch { /* البيئة تكفي للتشغيل */ }
      if (!storedUsername && username) { try { setSetting(db, 'accuratessUsername', username); } catch { /* */ } }
    }
  }
  return { username, password: String(password || '').trim() };
}
function deliveryClient() {
  const { username, password } = deliveryCredentials();
  return new Accuratess({
    endpoint: getSetting(db, 'accuratessEndpoint', 'https://forsan.lg.accuratess.com:8443/graphql'),
    username, password,
  });
}
function vapidKeys() {
  let publicKey = getSetting(db, 'vapidPublicKey');
  let privateJwk = decryptSecret(APP_SECRET, getSetting(db, 'vapidPrivateKeyEnc'));
  if (!publicKey || !privateJwk) {
    const generated = generateVapidKeys();
    publicKey = generated.publicKey; privateJwk = generated.privateJwk;
    setSetting(db, 'vapidPublicKey', publicKey);
    setSetting(db, 'vapidPrivateKeyEnc', encryptSecret(APP_SECRET, privateJwk));
  }
  return { publicKey, privateJwk, subject: process.env.VAPID_SUBJECT || 'mailto:admin@dorvilo.local' };
}
async function notifyPush({ title, body, url = '/overview', tag = 'dorvilo', roles = null, userIds = null }) {
  const pushDb = db;
  try {
    const rows = pushDb.prepare(`SELECT ps.*, u.role FROM push_subscriptions ps
      JOIN users u ON u.id = ps.user_id WHERE u.active = 1`).all()
      .filter((r) => (!roles || roles.includes(r.role)) && (!userIds || userIds.includes(r.user_id)));
    if (!rows.length) return { sent: 0 };
    const vapid = vapidKeys();
    let sent = 0;
    await Promise.all(rows.map(async (row) => {
      try {
        const r = await sendWebPush(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          { title, body, url, tag }, vapid);
        if (r.ok) sent++;
        if ([404, 410].includes(r.status)) {
          pushDb.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(row.endpoint);
        }
      } catch { /* اشتراك جهاز واحد لا يكسر الحدث */ }
    }));
    return { sent };
  } catch { return { sent: 0 }; }
}
const notifyPushLater = (event) => { void notifyPush(event); };
// مراقبة العمل لحظة بلحظة (ميلود 2026-12-27): تُقيَّم كل دقيقة
// بمؤقت الأتمتة ومع نبضة الحضور/bootstrap. إشعارات المنصة تُنشأ
// بمفاتيح ثابتة، وتيليغرام لا يُختم مرسلًا إلا بعد نجاح إرساله فعلًا
// حتى لا يضيع إن لم يكن مربوطًا بعد؛ وبعد نهاية العمل لا شيء منها.
const telegramChatIdForWorkspace = (workspaceId = activeWorkspaceId) =>
  telegramLinkForWorkspace(mainDb, workspaceId)?.chat_id
  || (Number(workspaceId) === 1 ? envValue('TELEGRAM_CHAT_ID') || '' : '');
function telegramWebhookSecret(create = false) {
  ensureWorkspaceRegistry();
  const fromEnv = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  let secret = decryptSecret(APP_SECRET, getSetting(mainDb, 'telegramWebhookSecretEnc')) || '';
  if (!secret && create) {
    secret = randomBytes(32).toString('base64url');
    setSetting(mainDb, 'telegramWebhookSecretEnc', encryptSecret(APP_SECRET, secret));
  }
  return secret;
}
async function setupTelegramWebhook() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return { configured: false, ok: false, reason: 'TELEGRAM_BOT_TOKEN غير مضبوط في بيئة الخادم' };
  const base = String(process.env.PUBLIC_BASE_URL || `https://${PUBLIC_BASE_DOMAIN}`).replace(/\/$/, '');
  const secret = telegramWebhookSecret(true);
  try {
    const tgBase = (() => { const v = String(process.env.TELEGRAM_API_BASE_URL || '').trim().replace(/\/$/, '');
      if (/^https:\/\//.test(v)) return v;
      if (process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(v)) return v;
      return 'https://api.telegram.org'; })();
    const r = await fetch(`${tgBase}/bot${token}/setWebhook`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: `${base}/api/telegram/webhook`, secret_token: secret,
        allowed_updates: ['message'], drop_pending_updates: false }),
      signal: AbortSignal.timeout(10000), redirect: 'error',
    });
    let payload = null; try { payload = await r.json(); } catch { /* */ }
    return { configured: true, ok: r.ok && payload?.ok !== false, status: r.status,
      reason: r.ok ? '' : String(payload?.description || `Telegram HTTP ${r.status}`).split(token).join('[redacted]').slice(0, 300) };
  } catch (e) {
    return { configured: true, ok: false,
      reason: String(e.message || e).split(token).join('[redacted]').slice(0, 300) };
  }
}
const workMonitorTelegramAttempts = new Map();
// v408 ميلود (السرعة): تقييم مراقبة العمل يمسح كل الطلبيات، وكان
// يُعاد مع كل نبضة حضور (15 ثانية) وكل bootstrap فتتكدس النبضات
// خلف القفل التسلسلي. النتيجة تُحفظ 45 ثانية لكل مساحة/مستخدم/
// إصدار قاعدة؛ المؤقّت الدقيقي يقيّم من جديد وينشئ الإشعارات.
// (التعريف أعلى قرب bootstrapCache لأن ترحيل التصفير v467 يعيد فتح
// القاعدة قبل الوصول إلى هنا، وإبطال الكاش يحتاجه فورًا.)
function workMonitorState(user = null) {
  // v438: بلا دقيقة ساعة في المفتاح؛ TTL 15 ثانية + إصدار القاعدة يكفيان
  const cacheKey = `${activeWorkspaceId}|${user?.id || 0}|${user?.role || ''}|${getDbVersionSafe()}`;
  const hit = workMonitorCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 15000) return hit.state;
  try {
    autoHideCancelledOrders(db);
    const state = evaluateWorkMonitor(db, { user, presence: presenceSeen, workspaceId: activeWorkspaceId, conditions: telegramFeaturesForWorkspace(mainDb, activeWorkspaceId) });
    const telegram = telegramStatus(activeWorkspaceId);
    const telegramChatId = telegramLinkForWorkspace(mainDb, activeWorkspaceId)?.chat_id
      || (activeWorkspaceId === 1 ? envValue('TELEGRAM_CHAT_ID') || '' : '');
    for (const rawEvent of state.telegramEvents || []) {
      if (!telegramChatId) continue;
      // مجموعة بأكثر من خاصية (مشاكل الشحنات) ترسل مرة واحدة بما
      // فعّله صاحب البزنس من خصائصها فقط، لا رسالة لكل خاصية.
      const eventFeatures = rawEvent.features?.length ? rawEvent.features
        : (rawEvent.feature ? [rawEvent.feature] : []);
      const event = filterTelegramEventForFeatures(rawEvent,
        eventFeatures.filter((f) => telegramFeatureEnabled(mainDb, activeWorkspaceId, f)));
      if (!event) continue;
      // التغييرات فقط: خطة الإرسال تقارن بلقطة آخر مجموعة أُرسلت،
      // فلا تُعاد قائمة كاملة لتغيّر صغير، وبتهدئة ساعتين للمجموعة.
      const plan = planWorkMonitorTelegram(db, event);
      if (!plan.send) continue;
      const attemptKey = `${activeWorkspaceId}:${event.groupKey || event.key}`;
      const last = workMonitorTelegramAttempts.get(attemptKey) || 0;
      if (Date.now() - last < 5 * 60 * 1000) continue;
      workMonitorTelegramAttempts.set(attemptKey, Date.now());
      const eventDb = db;
      void sendTelegramNotification(plan.text, process.env, telegramChatId).then((r) => {
        if (r.sent) recordWorkMonitorTelegramSent(eventDb, event, plan.text);
        if (r.blocked) markTelegramChatInactive(mainDb, telegramChatId);
      }).catch(() => {});
    }
    const { telegramEvents, ...safe } = state;
    // إعدادات التحكم كاملة للمدير وحده حصرًا (ميلود 2026-12-27):
    // العامل يرى ظهور الإشعارات وأنيميشن الفقاعات في لوحته فقط،
    // بلا وقت عمل ولا عتبات تتبع ولا حالة تيليغرام في أي رد.
    let out;
    if (user && user.role !== 'admin') {
      const { config, tracking, ...appearance } = safe;
      out = appearance;
    } else out = { ...safe, telegramConfigured: telegram.botConfigured && telegram.linked, telegram };
    workMonitorCache.set(cacheKey, { at: Date.now(), state: out });
    if (workMonitorCache.size > 100) workMonitorCache.delete(workMonitorCache.keys().next().value);
    return out;
  } catch (e) {
    console.warn('تعذّرت مراقبة العمل:', e.message);
    const fallback = { active: false, workTimeActive: false, serverNow: nowIso(),
      priorityOrderIds: [], animatedOrderIds: [], bubbleAlerts: {}, counts: {},
      bubbleAttentionOrderIds: [], bubbleAttentionShipmentCodes: [],
      orderBubbleAllAlert: false, shipmentBubbleAlerts: {},
      shipmentWorkerBubbleAlerts: {}, animatedShipmentCodes: [] };
    if (user && user.role !== 'admin') return fallback;
    return { ...fallback, config: getWorkMonitorConfig(db), tracking: getTrackingConfig(db),
      telegramConfigured: false, telegram: telegramStatus(activeWorkspaceId) };
  }
}
// واتساب الزبائن (v487 ميلود): ثلاث رسائل فقط، كل واحدة مرة واحدة:
// دخول الطلبية، وصول الشحنة لمدينته، وعدم القدرة على التواصل هاتفيًا.
// لا رفع ولا تعذر تسليم ولا تسليم. الإعدادات في
// التطبيقات، والتوكن مشفر في قاعدة المساحة ولا يظهر أبدًا، وبلا
// توكن/رقم/قالب معتمد لا يُرسل شيء ويُسجَّل السبب. قاعدة المساحة
// والإعدادات تُحجز لحظة الحدث حتى لا يختلط إرسال متأخر بمساحة أخرى.
function whatsappConfigNow() {
  // ميلود: نفس تطبيق إطلاق الإعلانات ونفس التوكن المخزن، لا تطبيق
  // ولا توكن منفصل لواتساب. أول اتصال Meta Ads نشط بتوكن محفوظ.
  const metaConn = listMetaConnections(db).find((c) => c.active && c.token_enc)
    || listMetaConnections(db).find((c) => c.token_enc);
  const token = (metaConn ? decryptSecret(APP_SECRET, metaConn.token_enc) : '')
    || (activeWorkspaceId === 1 ? envValue('WHATSAPP_TOKEN') || envValue('WHATSAPP_ACCESS_TOKEN') || '' : '');
  return whatsappConfig(getSetting, db, { token,
    // رقم الإرسال Oranos المسجل بأمر ميلود للمنصة الأصلية.
    envPhoneNumberId: activeWorkspaceId === 1 ? WHATSAPP_SENDER.phoneNumberId : '' });
}
function queueCustomerWhatsApp(event, { orderId = null, phone = '', name = '', product = '',
  tracking = '', extra = '', dedupeKey = '' } = {}) {
  try {
    const capturedDb = db;
    const config = whatsappConfigNow();
    if (config.events[event] === false) return;
    let o = null;
    if (orderId) o = capturedDb.prepare('SELECT customer_name, product, phone, total, wilaya, commune FROM orders WHERE id=?').get(orderId);
    void queueWhatsAppEvent(capturedDb, config, {
      event, orderId,
      phone: phone || o?.phone || '',
      params: whatsappTemplateParams(event, {
        name: name || o?.customer_name || '', product: product || o?.product || '',
        total: extra && event === 'order_received' ? extra
          : (o?.total != null ? `${o.total} د.ل` : '') }),
      // مفتاح واحد بالطلبية دائمًا: لا تتكرر الرسالة بتغير الشحنة.
      dedupeKey: orderId ? `${event}:${orderId}` : (dedupeKey || `${event}:${phone}`),
      nowIso,
    }).catch((e) => console.warn('تعذر إرسال واتساب للزبون:', e.message));
  } catch (e) { console.warn('تعذر تجهيز واتساب للزبون:', e.message); }
}
async function notifyAllChannels(event){
  createNotification(db,{userId:event.userId||null,role:event.role||'',type:event.type||'info',title:event.title,body:event.body||'',url:event.url||'/overview',entity:event.entity||'',entityId:event.entityId||'',dedupeKey:event.dedupeKey||''});
  // الإشعارات داخل المنصة فقط بأمر ميلود: لا Push على الحاسوب أبدًا.
  if (event.telegram) {
    const chatId = telegramLinkForWorkspace(mainDb, activeWorkspaceId)?.chat_id
      || (activeWorkspaceId === 1 ? envValue('TELEGRAM_CHAT_ID') || '' : '');
    if (chatId) {
      const r = await sendTelegramNotification(formatTelegramMessage({ icon: '🔔', title: event.title, summary: escTelegram(event.body || '') }), process.env, chatId);
      if (r.blocked) markTelegramChatInactive(mainDb, chatId);
    }
  }
}
// خبر جديد داخل المنصة (طلب جديد/معلومة شركة/تغيّر حالة): إشعار
// داخلي يراه المدير وعمال التأكيد (عدا صاحب الإجراء) فيرنّ صوته
// ويظهر بانرًا علويًا، زائد Push للجهاز. شارة الاعلانات ليست له.
function notifyEvent(event) {
  try {
    // v471: حدث بلا مفتاح صريح مفتاحه ثابت من هويته، لا عشوائي
    // يتكرر عند كل مزامنة ويعود بعد قراءته وحذفه من القاعدة.
    const base = event.dedupeKey || `auto-event:${createHash('sha256')
      .update([event.type || 'event', event.entity || '', String(event.entityId || ''),
        event.title || '', event.body || ''].join('|')).digest('hex')}`;
    const roles = event.roles || ['admin', 'confirmation'];
    // حدث تيليغرام فقط (حالة إنشاء الشحنة عند الرفع): صاحب البزنس
    // فعّله بنفسه، ولا بانر داخل المنصة لفعل قام به هو للتو.
    let createdAny = !!event.telegramOnly;
    // أمر ميلود 2026-12-27 (v389): إشعارات الأدمن والعامل متساوية
    // رغم وجود عامل واحد — نفس الإشعار بنفس النص يُسجَّل في قاعدة
    // البيانات نسخةً لكل دور. كان صاحب الإجراء يُستبعد فتصل أخبار
    // عمل العامل للأدمن وحده، وطلبية غير مسندة لا تصل العامل أصلًا.
    // حصر العمال بطلبياتهم يبقى: لا بث بنصوص طلبيات الغير، وبطلبية
    // بلا صاحب محدد يصل كل عمال التأكيد فلا يضيع عنهم.
    if (!event.telegramOnly) {
      let scopedWorkerIds = [];
      if (roles.includes('confirmation')) {
        let orderIds = Array.isArray(event.orderIds) ? event.orderIds.map(Number).filter(Boolean) : [];
        if (!orderIds.length && event.entity === 'order' && Number(event.entityId)) orderIds = [Number(event.entityId)];
        if (!orderIds.length && event.entity === 'shipment' && event.entityId) {
          const linked = resolveShipmentOrder(String(event.entityId));
          if (linked) orderIds = [linked.id];
        }
        if (orderIds.length) {
          // طلبية جديدة من الشيت قد لا تكون مسندة بعد لحظة الإشعار
          try { assignUnassignedOrders(db); } catch { /* الإشعار لا يكسر الإسناد */ }
          const owners = new Set();
          for (const oid of orderIds) {
            const o = db.prepare('SELECT assigned_to_id, worked_by_id, confirmed_by_id FROM orders WHERE id=?').get(oid);
            for (const uid of [o?.assigned_to_id, o?.worked_by_id, o?.confirmed_by_id])
              if (uid) owners.add(Number(uid));
          }
          // صاحب قد يكون الأدمن نفسه؛ نسخة العامل لعمال التأكيد فقط
          scopedWorkerIds = [...owners].filter((id) => {
            try { return db.prepare("SELECT role FROM users WHERE id=?").get(id)?.role === 'confirmation'; }
            catch { return false; }
          });
        }
      }
      const payload = { type: event.type || 'info', title: event.title, body: event.body || '',
        url: event.url || '/orders', entity: event.entity || '', entityId: event.entityId || '',
        dedupeKey: base };
      if (roles.includes('admin') && roles.includes('confirmation'))
        createdAny = createNotificationBothRoles(db,
          { ...payload, workerIds: scopedWorkerIds.length ? scopedWorkerIds : null }).created || createdAny;
      else if (roles.includes('admin'))
        createdAny = createNotification(db, { ...payload, role: 'admin', dedupeKey: `${base}:admin` }).created || createdAny;
      else if (roles.includes('confirmation'))
        createdAny = createNotificationBothRoles(db,
          { ...payload, workerIds: scopedWorkerIds.length ? scopedWorkerIds : null }).created || createdAny;
    }
    if (!createdAny) return;
    // تيليغرام حسب خصائص صاحب البزنس المحفوظة في قاعدة البيانات:
    // لا يُرسل إلا ما فعّله بنفسه في بوب أب ربط تيليغرام.
    // كل حدث لخاصيته وحدها، فلا رسالتان لحدث واحد. حالات شركة
    // التوصيل كلها متزامنة: المهمة بخصائصها (تعذر/خرجت/سُلّمت/
    // رجعت) وبقية الحالات الـ11 بخاصية «تغيّرت حالة شحنة عند الشركة».
    const telegramFeature = event.telegramFeature || { new_order: 'new_orders',
      carrier_pkh: 'shipment_pickup_deferred', carrier_pkd: 'shipment_received',
      carrier_delivered: 'shipment_delivered', carrier_returned: 'shipment_returned',
      carrier_problem: 'shipment_failed',
      payout: 'payouts', deferred_due: 'deferred_confirmed' }[event.type];
    if (telegramFeature && telegramFeatureEnabled(mainDb, activeWorkspaceId, telegramFeature)) {
      const ids = (Array.isArray(event.orderIds) && event.orderIds.length ? event.orderIds
        : event.entity === 'order' && Number(event.entityId) ? [Number(event.entityId)] : [])
        .map(Number).filter(Boolean);
      let refs = [];
      try {
        refs = ids.map((id) => db.prepare(`SELECT o.id, o.phone, o.quantity,
            COALESCE((SELECT cs.code FROM company_shipments cs WHERE cs.ref_number='ORD-'||o.id ORDER BY cs.company_created_at DESC LIMIT 1),
              (SELECT sh.code FROM shipments sh WHERE sh.order_id=o.id AND sh.code<>'' LIMIT 1), '') AS tracking_code,
            (SELECT cs.attempts FROM company_shipments cs WHERE cs.ref_number='ORD-'||o.id ORDER BY cs.company_created_at DESC LIMIT 1) AS attempts,
            (SELECT COALESCE(cs.delivered_amount, cs.price) FROM company_shipments cs WHERE cs.ref_number='ORD-'||o.id ORDER BY cs.company_created_at DESC LIMIT 1) AS amount
          FROM orders o WHERE o.id=?`).get(id)).filter(Boolean);
        if (!refs.length && event.entity === 'shipment' && event.entityId) {
          const cs = db.prepare('SELECT code AS tracking_code, recipient_mobile AS phone, attempts FROM company_shipments WHERE code=?')
            .get(String(event.entityId));
          if (cs) refs = [{ id: null, ...cs }];
        }
      } catch { refs = []; }
      const chatId = telegramChatIdForWorkspace(activeWorkspaceId);
      // منع تكرار تيليغرام بمفتاح ثابت للحدث: يُحجز المفتاح قبل
      // الإرسال فلا ترسل نسختا خادم/مزامنتان نفس الرسالة، ويُحرَّر
      // الحجز إن فشل الإرسال فعلًا حتى لا يضيع التنبيه.
      if (chatId && !claimTelegramSentKey(db, base, chatId)) return;
      if (chatId) {
        // معرف الطلبية في قاعدة البيانات والهاتف دائمًا، وكود التتبع
        // لو متوفر فقط — بعد الشحن، قبل الشحن غير متوفر فلا يُذكر.
        const refLines = refs.map((r) => telegramRefCard({ id: r.id || null, phone: r.phone || '', trackingCode: r.tracking_code || '' }));
        const icon = { new_orders: '🆕', shipment_delivered: '✅', shipment_returned: '↩️',
          shipment_failed: '❌', shipment_pickup_deferred: '⏳', shipment_received: '📥',
          payouts: '💰', deferred_confirmed: '⏰' }[telegramFeature] || '🔔';
        const hint = { shipment_failed: 'اتصل بالزبون أو صحّح العنوان ثم اطلب إعادة التوصيل.',
          shipment_returned: 'تابع رجوعها للمخزن وحدّث المخزون عند وصولها.',
          new_orders: 'أكّدها مع الزبون في أقرب وقت.',
          deferred_confirmed: 'ارفعها لشركة التوصيل الآن.' }[telegramFeature] || '';
        const text = formatTelegramMessage({ icon, title: event.title,
          summary: escTelegram(event.body || ''), lines: refLines, hint });
        const claimDb = db; const claimKey = base;
        void sendTelegramNotification(text, process.env, chatId)
          .then((r) => {
            if (r.blocked) markTelegramChatInactive(mainDb, chatId);
            if (!r.sent && claimKey) releaseTelegramSentKey(claimDb, claimKey, chatId);
          }).catch(() => {
            if (claimKey) releaseTelegramSentKey(claimDb, claimKey, chatId);
          });
      }
    }
    // حدث مكرر بمفتاح ثابت لم يُنشئ أي إشعار: لا بانر ولا صوت ثانية.
    // والإشعار داخل المنصة فقط (بانر + جرس + صوت) بأمر ميلود
    // 2026-12-27: لا إشعارات على الحاسوب كله أبدًا، فلا Push هنا.
  } catch (e) { console.warn('تعذّر إشعار الحدث:', e.message); }
}
// موعد رفع «مؤكدة مؤجلة»: يُقبل ISO أو datetime-local ويُخزن ISO.
function parseDeferredUploadAt(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  // v452: موعد مستحيل تقويميًا يُرفض ولا يدوّره Date ليوم آخر
  const isoDay = /^(\d{4}-\d{2}-\d{2})(?=[T ])/.exec(raw);
  if (isoDay && normalizeStoredDay(isoDay[1]) !== isoDay[1]) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
// عند وصول موعد رفع مؤكدة مؤجلة يُنشأ إشعار داخل المنصة مرة واحدة
// لكل طلبية وموعد (مفتاح ثابت)، للمدير وعاملها صاحبها. يُفحص عند
// فتح المنصة (bootstrap) بلا مؤقتات خارجية؛ والواجهة تعرض البانر
// والأنيميشن ما دامت مستحقة ولم تُرفع.
const lastDeferredDueCheckAtByWorkspace = new Map();
function checkDeferredDueNotifications(force = false) {
  // v419: مؤقّت الفحص لكل مساحة على حدة؛ فحص مساحة لا يحجب أخرى 30 ثانية.
  const lastDeferredDueCheckAt = lastDeferredDueCheckAtByWorkspace.get(activeWorkspaceId) || 0;
  if (!force && Date.now() - lastDeferredDueCheckAt < 30000) return;
  lastDeferredDueCheckAtByWorkspace.set(activeWorkspaceId, Date.now());
  try {
    const due = db.prepare(`SELECT id, customer_name, product, deferred_upload_at FROM orders
      WHERE status=? AND deferred_upload_at IS NOT NULL AND deferred_upload_at<=?
      ORDER BY deferred_upload_at ASC, id ASC LIMIT 5000`).all(CONFIRMED_DEFERRED_STATUS, nowIso());
    for (const o of due) {
      notifyEvent({ type: 'deferred_due', title: 'حان وقت رفع طلبية مؤكدة مؤجلة',
        body: `طلبية #${o.id}${o.customer_name ? ' — ' + o.customer_name : ''}${o.product ? ' · ' + o.product : ''} صارت متاحة للرفع إلى شركة التوصيل الآن`,
        url: '/orders', entity: 'order', entityId: o.id,
        dedupeKey: `deferred-due:${o.id}:${o.deferred_upload_at}` });
    }
  } catch (e) { console.warn('تعذّر فحص المؤكدة المؤجلة المستحقة:', e.message); }
}
// إشعار واحد لكل طلبية جديدة/مؤكدة من الشيت بمفتاح ثابت: إعادة
// المزامنة مهما تكررت لا تُظهر نفس الطلبية «جديدة» عشر مرات.
function notifySheetOrders(result, sourceLabel, { baseline = false } = {}) {
  // v420: الإشعار لدخول الطلب لا لإدخاله في القاعدة: يشعر فقط
  // طابع شيت كامل حديث؛ طلب أمس والقديم وبلا تاريخ صالح يدخل
  // بصمت. v475 ميلود: خط الأساس الأول لم يعد يصمت الحديثة (طلبية
  // السيت مع أول سحب بعد الربط لم ترن)، ومحاولة حديثة بنفس
  // الهاتف والمنتج ترن ولو لم تدخل ثانية بهوية هاتف+منتج.
  const timezone = getWorkMonitorConfig(db).timezone;
  const now = new Date();
  const attempts = [
    ...(result.insertedIds || []).map((id) => ({ id, dateRaw: null, dedupeKey: `new-order:${id}` })),
    ...(result.duplicateFresh || []),
  ];
  for (const attempt of attempts) {
    const id = attempt.id;
    const o = db.prepare('SELECT customer_name, product, phone, day, date_raw FROM orders WHERE id=?').get(id);
    const realPhone = /^09\d{8}$/.test(String(o?.phone || '')) || /^9\d{8}$/.test(String(o?.phone || ''));
    if (!o || !realPhone || !String(o.product || '').trim()) continue;
    if (!sheetOrderNotifyDecision({ baseline, dateRaw: attempt.dateRaw || o.date_raw, now, timezone })) continue;
    queueCustomerWhatsApp('order_received', { orderId: id, dedupeKey: `order_received:${id}` });
    notifyEvent({ type: 'new_order', title: 'طلب جديد من الشيت',
      body: `طلبية #${id}${o?.customer_name ? ' — ' + o.customer_name : ''}${o?.product ? ' · ' + o.product : ''} (${sourceLabel})`,
      url: '/orders', tag: `new-order-${id}`, entity: 'order', entityId: id,
      dedupeKey: attempt.dedupeKey });
  }
  // أمر ميلود 2026-12-27 (v390): تغيير حالة الطلب لا يُرسل إشعارًا
  // أبدًا — لا مفردًا ولا جماعيًا ولا تأكيدًا من الشيت. الإشعارات
  // هي التي تأتي من الخارج (طلب جديد/شركة توصيل/دفعة/ملاحظة ساعي)
  // أو خصائص التتبع ومراقبة العمل فقط، وكل تغيير حالة له نفس
  // الصوت في واجهة من غيّره وحده.
}
function sheetConfig() {
  return {
    spreadsheetId: getSetting(db, 'spreadsheetId'),
    sheetName: getSetting(db, 'sheetName', 'Sheet1'),
    sa: activeWorkspaceId > 1
      || (!envIntegrationAllowed() && !getSetting(db, 'serviceAccountPath'))
      ? null : loadServiceAccount({ path: getSetting(db, 'serviceAccountPath'),
        env: envIntegrationAllowed() ? process.env : {} }),
    appsScriptUrl: decryptSecret(APP_SECRET, getSetting(db, 'appsScriptUrlEnc')) || getSetting(db, 'appsScriptUrl') || (activeWorkspaceId > 1 ? '' : envValue('APPS_SCRIPT_URL') || ''),
    appsScriptToken: decryptSecret(APP_SECRET, getSetting(db, 'appsScriptTokenEnc')) || getSetting(db, 'appsScriptToken') || (activeWorkspaceId > 1 ? '' : envValue('APPS_SCRIPT_TOKEN') || ''),
    appsScriptPushUrl: decryptSecret(APP_SECRET, getSetting(db, 'appsScriptPushUrlEnc')) || getSetting(db, 'appsScriptPushUrl') || (activeWorkspaceId > 1 ? '' : envValue('APPS_SCRIPT_PUSH_URL') || ''),
  };
}
// كتابة حالة/اتصالات/ملاحظات في الشيت الرئيسي لطلبات الشيت وحده
// (source='sheet' بلا قناة): صف CSV/قناة برقم صف مشابه لا يكتب فوق
// صف طلبية أخرى في الشيت الرئيسي. الهاتف يُرسل ليتحقق منه السكربت.
// كتابة الشيت مرتبة لكل طلبية على حدة (لا تتجاوز كتابة أحدث
// أقدم منها) ومُنتظرة: فشلها يرجع تحذيرًا ظاهرًا لا نارًا ونسيانًا.
const sheetPushChains = new Map();
async function pushOrdersToSheet(orders) {
  let cfg = null;
  try { cfg = sheetConfig(); } catch (e) {
    console.warn('إعدادات الشيت غير صالحة:', e.message);
    return 'تعذرت الكتابة في الشيت: إعدادات الشيت غير صالحة';
  }
  if (!cfg || !(cfg.appsScriptUrl || cfg.appsScriptPushUrl || (cfg.spreadsheetId && cfg.sa))) return '';
  const jobs = [];
  for (const order of orders) {
    if (!order.sheet_row || order.channel_id || (order.source && order.source !== 'sheet')) continue;
    const payload = { status: order.status, calls: order.calls, notes: order.notes,
      phone: order.phone, product: order.product, orderId: order.id };
    const key = `${activeWorkspaceId}:${order.id}`;
    const prev = sheetPushChains.get(key) || Promise.resolve();
    const job = prev.catch(() => {}).then(() => (cfg.appsScriptUrl || cfg.appsScriptPushUrl)
      ? pushUpdateViaAppsScript(cfg.appsScriptPushUrl || cfg.appsScriptUrl, cfg.appsScriptToken, cfg.sheetName, order.sheet_row, payload)
      : writeOrderBack(cfg.sa, cfg.spreadsheetId, cfg.sheetName, order.sheet_row, payload));
    sheetPushChains.set(key, job);
    jobs.push(job.finally(() => {
      if (sheetPushChains.get(key) === job) sheetPushChains.delete(key);
    }));
  }
  if (!jobs.length) return '';
  const settled = await Promise.allSettled(jobs);
  const failed = settled.filter((x) => x.status === 'rejected');
  if (failed.length) {
    console.warn('فشلت الكتابة في الشيت:', failed[0].reason?.message);
    return `حُفظ التغيير في المنصة لكن تعذرت كتابته في الشيت (${failed.length} طلبية) — أعد المحاولة`;
  }
  return '';
}
function publicSettings() {
  let productWeights = {}, studies = [], adAccounts = [];
  try { studies = JSON.parse(getSetting(db, 'studies', '[]')); } catch { /* */ }
  try { adAccounts = JSON.parse(getSetting(db, 'adAccounts', '[]')); } catch { /* */ }
  try { productWeights = JSON.parse(getSetting(db, 'productWeights', '{}')); } catch { /* ignore */ }
  // قيمة JSON صالحة الشكل لكن خاطئة النوع (null مثلًا) لا تكسر الرفع
  // بـTypeError يظهر «خطأ داخلي» (v304).
  if (!Array.isArray(studies)) studies = [];
  if (!Array.isArray(adAccounts)) adAccounts = [];
  if (!productWeights || typeof productWeights !== 'object' || Array.isArray(productWeights)) productWeights = {};
  // قسم «التطبيقات»: اتصالات Meta Ads (توكن + حسابات متعددة لنفس التوكن)
  // محفوظة في قاعدة البيانات، ولا يرجع التوكن للواجهة أبدًا — «محفوظ» فقط.
  const metaApps = listMetaConnections(db).map(publicMetaConnection);
  const appAccounts = metaApps.filter((a) => a.active).flatMap((a) => a.adAccounts);
  return {
    sheetName: getSetting(db, 'sheetName', 'Sheet1'),
    appsScriptConfigured: !!(getSetting(db, 'appsScriptUrlEnc') || getSetting(db, 'appsScriptUrl') || (activeWorkspaceId === 1 && envValue('APPS_SCRIPT_URL'))),
    appsScriptTokenSet: !!(getSetting(db, 'appsScriptTokenEnc') || getSetting(db, 'appsScriptToken') || (activeWorkspaceId === 1 && envValue('APPS_SCRIPT_TOKEN'))),
    sheetConfigured: activeWorkspaceId > 1 ? !!(getSetting(db, 'appsScriptUrlEnc') || getSetting(db, 'appsScriptUrl')) : !!(getSetting(db, 'appsScriptUrlEnc') || getSetting(db, 'appsScriptUrl') || envValue('APPS_SCRIPT_URL') || (getSetting(db, 'spreadsheetId') && (getSetting(db, 'serviceAccountPath') || envValue('GOOGLE_SERVICE_ACCOUNT_JSON') || envValue('GOOGLE_SERVICE_ACCOUNT_PATH')))),
    accuratessEndpoint: getSetting(db, 'accuratessEndpoint', 'https://forsan.lg.accuratess.com:8443/graphql'),
    accuratessUsername: deliveryCredentials().username,
    deliveryConfigured: (() => { const c = deliveryCredentials(); return !!(c.username && c.password); })(),
    // v368: الشركات المربوطة فعلًا لاختيارها في بوب أب الرفع؛ تاجر
    // يتعامل مع أكثر من شركة يختار أي واحدة تُرفع لها الطلبية.
    linkedDeliveryCompanies: (() => {
      const c = deliveryCredentials();
      return [
        ...((c.username && c.password) ? [{ id: 'forsan', name: 'الفرسان' }] : []),
        ...(getSetting(db, 'almayarVerified') === '1' ? [{ id: 'almayar', name: 'المعيار' }] : []),
      ]; })(),
    // v409 ميلود: المعيار عندها API رسمي موثق علنًا
    // (app.almayardelivery.com/developers): مفتاح mk_live_/mk_test_
    // من لوحة التاجر، Bearer، GET /cities وPOST /shipments. المفتاح
    // يُحفظ مشفرًا في مساحة صاحبه ويُختبر فعليًا عند الحفظ، ولا
    // تُعرض للرفع إلا بعد نجاح الاختبار.
    almayarUsername: getSetting(db, 'almayarUsername', ''),
    almayarEndpoint: getSetting(db, 'almayarEndpoint', 'https://app.almayardelivery.com/api/integration/v1'),
    almayarCredentialsSet: !!getSetting(db, 'almayarPasswordEnc'),
    almayarStatus: getSetting(db, 'almayarVerified') === '1' ? 'linked'
      : getSetting(db, 'almayarPasswordEnc') ? 'prepared' : 'awaiting-link',
    deliveryUsernameSet: !!deliveryCredentials().username,
    deliveryPasswordSet: !!deliveryCredentials().password,
    senderZoneId: getSetting(db, 'senderZoneId'), senderSubzoneId: getSetting(db, 'senderSubzoneId'),
    productWeights, studies,
    // الحسابات القديمة في الإعدادات + حسابات تطبيقات Meta Ads، بلا تكرار
    adAccounts: [...new Set([...adAccounts, ...appAccounts].map((a) => String(a).replace(/^act_/, '')))],
    // حسابات الإعدادات القديمة وحدها: قائمة الإعدادات تعدّل/تحذف هذه فقط،
    // وحسابات التطبيقات تُدار من قسم التطبيقات حتى لا تختلط القائمتان
    legacyAdAccounts: [...new Set(adAccounts.map((a) => String(a).replace(/^act_/, '')))],
    metaApps,
    workMonitor: getWorkMonitorConfig(db),
    workMonitorTimezones: WORK_MONITOR_TIMEZONES,
    tracking: getTrackingConfig(db),
    telegram: telegramStatus(activeWorkspaceId),
    whatsapp: publicWhatsAppConfig(whatsappConfigNow()),
    metaConfigured: !!((activeWorkspaceId === 1 && (envValue('MetaToken') || envValue('META_ACCESS_TOKEN')))
      || metaApps.some((a) => a.active && a.tokenSaved && a.adAccounts.length)),
  };
}


// ---------- عامل التأكيد: ما يراه فقط، من الخادم أيضًا ----------
// يرى نظرة عامة وإحصائيات المنتجات والتتبع والشحن وأسعار الشحن، وخانات
// المرفوعة/الواردة/المؤكدة/المستلمة/قيد التوصيل/المرتجعة وفلتر حالات ما قبل الشحن
// ونسبتي التأكيد والتوصيل وجدول الطلبات. بيانات المال (المستحق/المحصّل/
// السحبات/سعر الشراء/المخزون/الإنفاق/الفايدة) لا تصل إليه في أي رد،
// والأقسام المحجوبة تُرفض من الخادم لا تُخفى من الواجهة فقط.
const isConfirmation = (user) => user?.role === 'confirmation';
const pickFields = (row, fields) => Object.fromEntries(
  fields.filter((f) => row && row[f] !== undefined).map((f) => [f, row[f]]));
const CONFIRMATION_SHIPMENT_FIELDS = [
  'id', 'order_id', 'assigned_to_id', 'assigned_worker', 'code', 'ref_number', 'service_id', 'service_name',
  'zone_id', 'subzone_id', 'zone_name', 'subzone_name', 'status_code',
  'status_name', 'tracking_url', 'sku', 'sheet_product_name', 'variant_name',
  'variant_sku', 'variant_partial', 'description', 'recipient_name',
  'recipient_mobile', 'recipient_address', 'recipient_zone',
  'recipient_subzone', 'attempts', 'pieces_count', 'company_notes', 'company_admin_notes', 'cancellation_reason_id',
  'delivered_or_returned_date', 'company_created_at', 'created_at', 'updated_at',
];
const confirmationShipment = (row) => (row ? pickFields(row, CONFIRMATION_SHIPMENT_FIELDS) : row);
const confirmationStats = (stats) => pickFields(stats, [
  'total', 'confirmed', 'confirmationRate', 'cancelled', 'noAnswer', 'byStatus',
  'shipped', 'delivered', 'returned', 'deliveryRate',
]);
const confirmationCatalogStats = (stats) => pickFields(stats || {}, [
  'uploaded', 'delivered', 'returned', 'inTransit', 'deliveryRate',
]);
// كتالوج عامل التأكيد لاختيار المنتج المحلي ومنتج الشركة فقط:
// أسماء ومتغيرات وSKU، بلا إحصائيات منتجات ولا مخزون ولا مال.
const confirmationCatalog = (catalog) => (catalog || []).map((pr) => ({
  id: pr.id, sheet_name: pr.sheet_name,
  variants: (pr.variants || []).map((v) => ({
    id: v.id, product_id: v.product_id, variant_name: v.variant_name, sku: v.sku,
  })),
}));
function confirmationSettings() {
  const full = publicSettings();
  return {
    sheetName: full.sheetName, sheetConfigured: full.sheetConfigured,
    deliveryConfigured: full.deliveryConfigured,
    linkedDeliveryCompanies: full.linkedDeliveryCompanies,
    // إعدادات التحكم (وقت العمل/تيليغرام/خصائص التتبع) للمدير وحده
    // حصرًا؛ العامل يصله فقط أثرها في لوحته: صوت الإشعارات يعمل أو لا.
    tracking: { notificationSound: full.tracking?.notificationSound !== false },
    // الدراسات بما يحتاجه جدول الطلبات فقط: الاسم والكلمات والمقاسات/الألوان،
    // بلا جملة ولا مخزون ولا كلمات إعلانات.
    studies: [],
    productWeights: {}, adAccounts: [], legacyAdAccounts: [], metaApps: [],
    metaConfigured: false,
  };
}
const settingsForUser = (user) => (isConfirmation(user) ? confirmationSettings() : publicSettings());
const catalogForUser = (user, catalog) => (isConfirmation(user) ? confirmationCatalog(catalog) : catalog);
const shipmentPiecesCount = (row) => {
  if (Number(row?.pieces_count) > 0) return Math.round(Number(row.pieces_count));
  let raw = row?.raw_json;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
  const fromProducts = Array.isArray(raw?.shipmentProducts)
    ? raw.shipmentProducts.reduce((a, it) => a + (Number(it?.quantity) || 0), 0) : 0;
  if (fromProducts > 0) return Math.round(fromProducts);
  return Number(raw?.piecesCount) > 0 ? Math.round(Number(raw.piecesCount)) : null;
};
// v441 ميلود: معلومات عامل التأكيد تصل مع الطلبية/الشحنة نفسها
// (الاسم والمعرف واسم المستخدم والحالة)، فلا تختفي إن فرغت قائمة
// العمال في الواجهة أثناء تحديث صامت أو غاب العامل عنها لأي سبب.
const confirmationWorkerInfoMap = () => {
  try {
    return new Map(db.prepare(`SELECT id, username, full_name, person_code, worker_code, active
      FROM users WHERE role='confirmation'
        AND (workspace_id IS NULL OR workspace_id=?) ORDER BY id`)
      .all(activeWorkspaceId)
      .map((w) => [Number(w.id), { id: w.id, username: w.username || '',
        fullName: w.full_name || '', displayName: displayName(w),
        personCode: w.person_code || w.worker_code || '', active: !!w.active }]));
  } catch { return new Map(); }
};
const attachConfirmationWorker = (rows, infoMap = confirmationWorkerInfoMap()) =>
  (rows || []).map((row) => {
    if (!row || typeof row !== 'object') return row;
    let workerId = Number(row.assigned_to_id || row.worked_by_id || row.confirmed_by_id || 0);
    if (!workerId && row.order_id) {
      try {
        const o = db.prepare('SELECT assigned_to_id, worked_by_id, confirmed_by_id FROM orders WHERE id=?')
          .get(row.order_id);
        workerId = Number(o?.assigned_to_id || o?.worked_by_id || o?.confirmed_by_id || 0);
        if (workerId && row.assigned_to_id == null) row = { ...row, assigned_to_id: workerId };
      } catch { /* بلا طلبية مرتبطة لا معلومة عامل */ }
    }
    const info = workerId ? infoMap.get(workerId) : null;
    return info ? { ...row, assigned_worker: info } : row;
  });
const shipmentsForUser = (user, rows) => attachConfirmationWorker(rows || []).map((row) => {
  // الخام والتفاصيل والهيستوري في قاعدة البيانات فقط؛ bootstrap يحمل
  // عدد القطع المستخرج وحده، فلا ميغابايتات raw مع كل تحميل/تحديث صامت.
  const { raw_json, detail_raw_json, history_raw_json, ...clean } = row || {};
  clean.pieces_count = shipmentPiecesCount(row);
  return isConfirmation(user) ? confirmationShipment(clean) : clean;
});
// تفاصيل شحنة الشركة لعامل التأكيد: التتبع والحالة والزبون والمنتج فقط،
// بلا سعر ولا محصّل ولا مستحق ولا رسوم ولا دفع.
function confirmationShipmentDetail(detail) {
  if (!detail || typeof detail !== 'object') return detail;
  const out = pickFields(detail, [
    'code', 'refNumber', 'description', 'status', 'recipientName',
    'recipientMobile', 'recipientAddress', 'recipientZone', 'recipientSubzone',
    'service', 'branch', 'originBranch', 'returnStatus', 'inWarehouse',
    'piecesCount', 'returnPiecesCount', 'weight', 'attempts', 'notes', 'adminNotes', 'cancellationReasonId',
    'createdAt', 'updatedAt', 'deliveryDate', 'deliveredOrReturnedDate', 'trackingUrl', 'sku', 'variant_name',
    'variant_sku', 'variant_partial', 'sheet_product_name',
  ]);
  if (Array.isArray(detail.history)) {
    out.history = detail.history.map((h) => pickFields(h, ['status', 'branch', 'originBranch', 'createdAt', 'updatedAt', 'notes', 'adminNotes', 'cancellationReasonId']));
  }
  return out;
}

// ---------- أدوات HTTP ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
  // ضغط الردود الكبيرة (bootstrap) يقلل زمن التحميل على اتصال ضعيف
  if (body.length > 4096 && /\bgzip\b/.test(res.req?.headers?.['accept-encoding'] || '')) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(status, headers);
    return res.end(gzipSync(body));
  }
  res.writeHead(status, headers);
  res.end(body);
}
function logAudit(user, action, entity = '', entityId = '', details = '') {
  const a = actorSnapshot(user || 'النظام');
  try { db.prepare('INSERT INTO audit_log(actor_id, actor, actor_code, actor_name, actor_username, role, action, entity, entity_id, details, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(a.id, a.name, a.code, a.name, a.username, user?.role || '', action, entity, String(entityId ?? ''), String(details).slice(0, 500), nowIso()); } catch { /* التدقيق لا يكسر العمل */ }
}
const cleanFullName = (v) => String(v || '').trim().replace(/\s+/g, ' ');
const fullNameError = (v, required = false) => {
  const name = cleanFullName(v);
  if (required && name.length < 2) return 'أدخل الاسم الكامل';
  if (name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return 'الاسم الكامل 80 حرفًا على الأكثر';
  return '';
};
const fail = (res, status, message) => sendJson(res, status, { error: message });
const usernameError = (v) => {
  if (typeof v !== 'string') return 'أدخل اسم المستخدم';
  const name = v.trim();
  if (name.length < 2 || name.length > 40 || /[\s\u0000-\u001f\u007f]/.test(name)) {
    return 'اسم المستخدم من حرفين إلى 40 حرفًا وبلا مسافات';
  }
  return '';
};
// اسم مستخدم التسجيل هو رابط صاحب البزنس الفرعي نفسه، فصيغته واحدة
// في الفحص اللحظي أثناء الكتابة وفي التسجيل النهائي حتى لا يختلفا.
const RESERVED_SIGNUP_USERNAMES = new Set(['www', 'api', 'admin', 'login', 'signup', 'pricing', 'privacy', 'overview', 'orders', 'support', 'annonces', 'korvex', 'cod-orders-platform']);
const signupUsernameError = (username) => (!/^[a-z0-9][a-z0-9-]{2,29}$/.test(username) || RESERVED_SIGNUP_USERNAMES.has(username))
  ? 'اسم المستخدم يكون بالإنجليزية الصغيرة وأرقام وشرطة فقط، 3 إلى 30 حرفًا، لأنه سيكون رابطك الشخصي'
  : '';
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const validDateOnly = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === v;
};
const trustProxyHeaders = () => IS_VERCEL || process.env.TRUST_PROXY === '1';
function clientIp(req) {
  // أول قيمة XFF يكتبها العميل نفسه فيمكن تدويرها لتجاوز حدود المعدل؛
  // ترويسة المنصة أولًا، وإلا آخر قيمة أضافها أقرب وسيط موثوق.
  let forwarded = '';
  if (trustProxyHeaders()) {
    forwarded = String(req.headers['x-vercel-forwarded-for'] || '').split(',')[0].trim()
      || String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop() || '';
  }
  return (forwarded || req.socket?.remoteAddress || 'unknown').slice(0, 128);
}
function requestHost(req) {
  return String((trustProxyHeaders() ? req.headers['x-forwarded-host'] : '') || req.headers.host || '')
    .split(',')[0].trim().toLowerCase();
}
const rateBuckets = new Map();
function rateRetryAfter(key, limit, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) return 0;
  return bucket.count >= limit ? Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) : 0;
}
function recordRate(key, windowMs) {
  const now = Date.now();
  if (rateBuckets.size > 10000) {
    for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k);
    while (rateBuckets.size > 10000) rateBuckets.delete(rateBuckets.keys().next().value);
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
  else bucket.count++;
}
function enforceRate(res, key, limit, windowMs, message = 'طلبات كثيرة، انتظر قليلًا ثم حاول مجددًا') {
  const retry = rateRetryAfter(key, limit, windowMs);
  if (!retry) return true;
  res.setHeader('Retry-After', String(retry));
  fail(res, 429, message);
  return false;
}
function validateMutationRequest(req, res, path) {
  if (!['POST','PUT','PATCH','DELETE'].includes(req.method)) return true;
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  // webhook SofizPay خادم-لخادم وتوقيعه RSA هو المصادقة، لا Origin.
  if (path === '/api/webhooks/sofizpay') return true;
  if (fetchSite === 'cross-site') { fail(res, 403, 'طلب مرفوض: مصدر غير مطابق'); return false; }
  const origin = String(req.headers.origin || '');
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host.toLowerCase(); } catch { originHost = 'invalid'; }
    if (!originHost || originHost !== requestHost(req)) {
      fail(res, 403, 'طلب مرفوض: مصدر غير مطابق'); return false;
    }
  } else if (req.headers.referer && fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    fail(res, 403, 'طلب مرفوض: مصدر غير مطابق'); return false;
  }
  if (path !== '/api/webhooks/accuratess' && path !== '/api/webhooks/sofizpay') {
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const hasBody = Number(req.headers['content-length'] || 0) > 0 || !!req.headers['transfer-encoding'];
    if ((hasBody || ['POST','PUT','PATCH'].includes(req.method)) && contentType !== 'application/json') {
      fail(res, 415, 'نوع محتوى الطلب يجب أن يكون application/json'); return false;
    }
  }
  return true;
}
function bodyLimitFor(path) {
  if (['/api/login','/api/signup','/api/logout'].includes(path)) return 32 * 1024;
  if (path === '/api/webhooks/accuratess' || path === '/api/telegram/webhook' || path === '/api/webhooks/sofizpay') return 128 * 1024;
  if (path === '/api/import/csv') return 10 * 1024 * 1024;
  if (path === '/api/account') return 1024 * 1024;
  if (path.startsWith('/api/orders/bulk') || path === '/api/orders/ship-bulk') return 2 * 1024 * 1024;
  return 5 * 1024 * 1024;
}
function readBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolveBody, reject) => {
    const chunks = []; let bytes = 0; let settled = false;
    const declared = Number(req.headers['content-length'] || 0);
    const failBody = (status, message) => {
      if (settled) return; settled = true; clearTimeout(timer);
      const err = new Error(message); err.status = status; reject(err);
    };
    const timer = setTimeout(() => { req.destroy(); failBody(408, 'انتهت مهلة إرسال جسم الطلب'); }, 15000);
    timer.unref?.();
    if (declared > maxBytes) { req.pause(); failBody(413, 'الطلب كبير جدًا'); return; }
    req.on('data', (c) => {
      if (settled) return;
      bytes += c.length;
      if (bytes > maxBytes) { req.pause(); failBody(413, 'الطلب كبير جدًا'); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return; settled = true; clearTimeout(timer);
      const data = Buffer.concat(chunks).toString('utf8');
      if (!data) return resolveBody({});
      let parsed;
      try { parsed = JSON.parse(data); } catch { const e = new Error('جسم الطلب ليس JSON صالحًا'); e.status = 400; return reject(e); }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const e = new Error('جسم الطلب يجب أن يكون كائن JSON'); e.status = 400; return reject(e);
      }
      resolveBody(parsed);
    });
    req.on('aborted', () => failBody(400, 'انقطع إرسال جسم الطلب'));
    req.on('error', (e) => failBody(400, 'تعذر قراءة جسم الطلب: ' + e.message));
  });
}
function sessionTokens(req) {
  const tokens = [];
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)session=([^;]+)/);
  if (m) { try { tokens.push(decodeURIComponent(m[1])); } catch { /* كوكي تالف */ } }
  const auth = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (auth && !tokens.includes(auth[1].trim())) tokens.push(auth[1].trim());
  return tokens.filter(Boolean);
}
function cookieToken(req) { return sessionTokens(req)[0] || ''; }
function sessionUserFromRequest(database, req) {
  for (const token of sessionTokens(req)) {
    const found = userFromSession(database, token, APP_SECRET);
    if (found) return found;
  }
  return null;
}
function setSessionCookie(req, res, token, expires) {
  const secure = IS_VERCEL || (trustProxyHeaders() && req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';
  const domain = WILDCARD_DOMAIN_ACTIVE ? `; Domain=.${PUBLIC_BASE_DOMAIN}` : '';
  res.setHeader('Set-Cookie', `session=${encodeURIComponent(token)}; HttpOnly; Path=/${domain}; SameSite=Lax; Expires=${new Date(expires).toUTCString()}${secure}`);
}

// ---------- حسابي: بيانات صاحب الحساب وحده ----------
// لا مفهوم «سوبر أدمن» منفصل في المنصة: أعلى دور هو admin، وكلمة
// مرور السوبر أدمن في الواجهة هي كلمة مرور حساب المدير نفسه حرفيًا.
// البريد والصورة لا يرجعان إلا لصاحبهما (me/login/bootstrap/account)،
// ولا يدخلان قائمة الأعضاء أبدًا، وكلمة المرور لا ترجع بأي صيغة.
const accountRow = (id) => db.prepare(
  'SELECT id, username, role, active, email, phone, full_name, person_code, worker_code, avatar_data, password_must_change, password_prompt_seen, created_at, workspace_id FROM users WHERE id = ?').get(id);
const accountWorkspaceId = (row) => activeWorkspaceId > 1 ? activeWorkspaceId : (Number(row?.workspace_id) || 1);
const publicAccount = (row) => row ? {
  id: row.id, username: row.username, fullName: row.full_name || '', personCode: row.person_code || row.worker_code || '',
  displayName: displayName(row), role: row.role, active: !!row.active,
  email: row.email || '', phone: row.phone || '', avatar: row.avatar_data || '', passwordMustChange: !!row.password_must_change, passwordPromptSeen: !!row.password_prompt_seen,
  workspaceId: accountWorkspaceId(row),
  personalPath: personalPathForWorkspace(accountWorkspaceId(row)),
  personalUrl: personalUrlForWorkspace(accountWorkspaceId(row)),
  personalUrlActive: WILDCARD_DOMAIN_ACTIVE && !!workspaceOwnerUsername(accountWorkspaceId(row)),
} : null;
const ownAccount = (user) => user ? (publicAccount(accountRow(user.id)) || user) : user;
// سياسة كلمة مرور قوية للإنشاء والتغيير فقط؛ الحسابات الحالية لا تُقفل،
// ومن لا تستوفي كلمته السياسة عند دخوله يُطلب منه تغييرها بنفسه.
const COMMON_PASSWORDS = new Set(['password','password1','password123','12345678','123456789','1234567890','qwerty123','admin123','letmein123','1111111111','0000000000','123456789a','abcd123456','iloveyou1','football1','sunshine1','princess1','welcome123','login12345','passw0rd1']);
function passwordPolicyError(password, username = '') {
  if (typeof password !== 'string') return 'كلمة المرور يجب أن تكون نصًا';
  const pw = password;
  if (pw.length < 10) return 'كلمة المرور 10 أحرف على الأقل';
  if (pw.length > 256) return 'كلمة المرور 256 حرفًا كحد أقصى';
  if (!/[A-Za-z\u0600-\u06FF]/.test(pw) || !/\d/.test(pw)) return 'كلمة المرور تحتاج حرفًا ورقمًا على الأقل';
  const lowerPw = pw.toLowerCase(); const lowerUser = String(username || '').trim().toLowerCase();
  if (lowerUser && (lowerPw === lowerUser
    || (lowerPw.startsWith(lowerUser) && /^[0-9_.-]*$/.test(lowerPw.slice(lowerUser.length)))))
    return 'كلمة المرور لا تكون اسم المستخدم أو اسم المستخدم مع أرقام';
  if (COMMON_PASSWORDS.has(lowerPw) || lowerPw.includes('password') || lowerPw.includes('qwerty')
    || /(.)\1{7,}/.test(lowerPw)) return 'كلمة المرور شائعة جدًا، اختر غيرها';
  return '';
}
const loginAttemptKey = (req, username) => `${String(username || '').trim().toLowerCase()}|${clientIp(req)}`;
const DUMMY_PASSWORD_HASH = hashPassword('dummy-password-for-timing-2026');
// صورة شخصية مضغوطة في المتصفح (256px) وتُحفظ data URI في القاعدة:
// تحقق خادمي من النوع والحجم وبصمة الملف، فلا يُحفظ أي محتوى آخر.
function validAvatarData(v) {
  if (v === null || v === '') return '';
  const m = String(v).match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m || String(v).length > 400000) return null;
  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch { return null; }
  if (!buf.length || buf.length > 300000) return null;
  const magicOk = m[1] === 'jpeg' ? (buf[0] === 0xff && buf[1] === 0xd8)
    : m[1] === 'png' ? buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return magicOk ? String(v) : null;
}

// v465: طلبية بتاريخ مستقبلي (خطأ شيت) كانت تتصدر الترتيب وتدفع
// طلبيات اليوم خارج أول 1000 فتظهر خانات اليوم ناقصة حتى يكتمل
// جلب كل الصفحات. اليوم وما قبله أولًا دائمًا، والمستقبلي أخيرًا.
const allOrders = () => db.prepare(`SELECT * FROM orders
  ORDER BY (day > date('now','+1 hour')) ASC, day DESC, hour DESC, id DESC`).all();
const visibleOrders = (user) => { assignUnassignedOrders(db); const rows = allOrders();
  return isConfirmation(user) ? rows.filter((o) => orderBelongsToWorker(o, user.id)) : rows; };
// v401 ميلود: تحميل الطلبيات بصفحات — bootstrap يحمل الصفحة الأولى
// فقط (1000) والواجهة تجلب الباقي بالخلفية من /api/orders/page حتى
// تكتمل البيانات حرفيًا، فلا رد واحد بعشرات الميغابايتات عند 20 ألف
// طلبية ولا تغيير في أي حساب أو عدّاد بعد اكتمال الصفحات.
const ORDERS_PAGE_SIZE = 1000;
const ordersPageWhere = (user) => isConfirmation(user)
  ? { sql: 'WHERE (assigned_to_id=? OR worked_by_id=? OR confirmed_by_id=?)',
      args: [user.id, user.id, user.id] }
  : { sql: '', args: [] };
const ordersPageTotal = (user) => {
  const w = ordersPageWhere(user);
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM orders ${w.sql}`).get(...w.args)?.n || 0);
};
const ordersPageRows = (user, offset, limit) => {
  assignUnassignedOrders(db);
  const w = ordersPageWhere(user);
  return db.prepare(`SELECT * FROM orders ${w.sql}
    ORDER BY (day > date('now','+1 hour')) ASC, day DESC, hour DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...w.args, limit, offset);
};
// مؤشر ترقيم ثابت (يوم/ساعة/معرف): إدخال أو حذف أثناء الجلب لا
// يُسقط صفًا ولا يكرره كما تفعل الإزاحة.
const encodeCursor = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const decodeCursor = (v) => { try { return JSON.parse(Buffer.from(String(v || ''), 'base64url').toString()); } catch { return null; } };
const orderCursorOf = (o) => o ? encodeCursor([o.day || '', o.hour ?? -1, o.id]) : null;
const visibleShipments = (user, rows, orders) => { if (!isConfirmation(user)) return rows;
  const ids = new Set(orders.map((o) => o.id)); return (rows || []).filter((x) => ids.has(x.order_id)); };
// ربط شحنة الشركة بطلبيتها لإعادة الإسناد في تاب shipments حتى
// لو غاب مرجع ORD (رفع يدوي عند الشركة): كود الشحنة المحلية أولًا،
// ثم المرجع، ثم هاتف+منتج وحيد لا لبس فيه. بلا ربط مؤكد لا إسناد.
const attachShipmentOrderLink = (rows, orders, localShipments) => {
  const byCode = new Map((localShipments || []).filter((x) => x.code && x.order_id).map((x) => [x.code, x.order_id]));
  const byId = new Map((orders || []).map((o) => [o.id, o]));
  // v431: خريطة هاتف+منتج مرة واحدة بدل ترشيح كل الطلبيات لكل شحنة.
  const byPhoneProduct = new Map();
  for (const o of orders || []) {
    const k = `${normalizePhone(o.phone)}|${o.product}`;
    if (!byPhoneProduct.has(k)) byPhoneProduct.set(k, new Map());
    byPhoneProduct.get(k).set(o.id, o);
  }
  for (const [k, m] of byPhoneProduct) byPhoneProduct.set(k, [...m.values()]);
  return (rows || []).map((x) => {
    let orderId = byCode.get(x.code) || Number(/^ORD-([1-9]\d*)$/.exec(String(x.ref_number || ''))?.[1] || 0) || null;
    if (!orderId && x.recipient_mobile && x.sheet_product_name) {
      const cands = byPhoneProduct.get(
        `${normalizePhone(x.recipient_mobile)}|${x.sheet_product_name}`) || [];
      if (cands.length === 1) orderId = cands[0].id;
    }
    const order = orderId ? byId.get(orderId) : null;
    return order ? { ...x, order_id: order.id, assigned_to_id: order.assigned_to_id ?? null } : x;
  });
};
const visibleCompanyShipments = (user, rows, orders, shipments) => { if (!isConfirmation(user)) return rows;
  const ids = new Set(orders.map((o) => o.id));
  const refs = new Set(orders.map((o) => `ORD-${o.id}`)); const codes = new Set((shipments||[]).map((x)=>x.code).filter(Boolean));
  return (rows || []).filter((x) => ids.has(x.order_id) || refs.has(x.ref_number) || codes.has(x.code)); };
// حلّ طلبية شحنة شركة واحدة بنفس ترتيب الربط: كود الشحنة المحلية،
// ثم مرجع ORD-<id>، ثم هاتف+منتج وحيد لا لبس فيه. يُستعمل لصلاحية
// الحذف/التفاصيل ولإرجاع الطلبية «مؤكدة» بعد حذف شحنة يدوية بلا ORD.
const resolveShipmentOrder = (code, extra = {}) => {
  const local = db.prepare('SELECT order_id FROM shipments WHERE code=?').get(code);
  const comp = db.prepare('SELECT ref_number, recipient_mobile, sheet_product_name FROM company_shipments WHERE code=?').get(code);
  const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(extra.refNumber || comp?.ref_number || ''))?.[1] || 0);
  const orderId = local?.order_id || refId || null;
  if (orderId) return db.prepare('SELECT * FROM orders WHERE id=?').get(orderId) || null;
  const phone = normalizePhone(extra.recipientMobile || comp?.recipient_mobile || '');
  const product = extra.sheetProductName || comp?.sheet_product_name || '';
  if (!phone || !product) return null;
  const cands = db.prepare('SELECT * FROM orders WHERE product=?').all(product)
    .filter((o) => normalizePhone(o.phone) === phone);
  return cands.length === 1 ? cands[0] : null;
};
const attachPhoneProfiles = (orders, user = null) => { const profiles = refreshPhoneProfiles(db, { workerId: isConfirmation(user) ? user.id : null });
  // bootstrap يحمل ملخص الشارة فقط؛ تاريخ الهاتف الكامل يُجلب عند الضغط،
  // فلا يتكرر تاريخ كل هاتف داخل كل طلبية عند كل تحميل.
  return orders.map((o) => {
    const c = profiles.get(normalizePhone(o.phone));
    return { ...o, phone_profile: c ? pickFields(c, [
      'phone', 'name', 'total', 'delivered', 'returned', 'cancelled',
      'confirmed', 'rate', 'flag', 'duplicates', 'lastAt',
    ]) : null };
  }); };
const stripNulls = (row) => Object.fromEntries(
  Object.entries(row || {}).filter(([, v]) => v !== null));
// شكل طلبية bootstrap نفسه حرفيًا لكل صفحة، فلا فرق بين الصفحة
// الأولى وبقية الصفحات في أي حقل أو صلاحية.
const shapeOrdersForUser = (rows, user) =>
  attachConfirmationWorker(attachOrderRisk(db, attachPhoneProfiles(rows, user), user)).map((row) => {
    const { sheet_data, dedupe_key, ...o } = row;
    if (isConfirmation(user)) for (const f of ['assignment_source','worked_by_id','worked_at','confirmed_by_id']) delete o[f];
    return stripNulls(o);
  });
// طلبيات مع معرف SKU المحفوظ على شحنتها عند الرفع: مخرجات شركة التوصيل
// لا تعيد معرفات المنتجات (hasProducts فقط)، فهذا هو ربط المعرف الحقيقي
// لشحنات الشركة عبر refNumber، ويعمل في الكواليس فقط.
const ordersForLink = () => db.prepare(`SELECT o.id, o.product, o.phone, o.assigned_to_id, o.quantity, o.variant, o.notes,
    o.sheet_notes, o.status, o.day, o.created_at,
    CASE WHEN COALESCE(o.variant,'')='' THEN o.sheet_data ELSE '' END AS sheet_data,
    s.sku AS shipment_sku, s.code AS shipment_code,
    s.sheet_product_name AS shipment_sheet_product_name
  FROM orders o LEFT JOIN shipments s ON s.order_id = o.id
  ORDER BY o.day DESC, o.hour DESC, o.id DESC`).all();
const lightTableCache = new WeakMap();
function lightTableCols(table) {
  let byTable = lightTableCache.get(db);
  if (!byTable) { byTable = new Map(); lightTableCache.set(db, byTable); }
  if (!byTable.has(table)) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
      .filter((c) => !['raw_json', 'detail_raw_json', 'history_raw_json'].includes(c));
    byTable.set(table, cols);
  }
  return byTable.get(table);
}
function lightTableRows(table, orderBy = '') {
  const cols = lightTableCols(table);
  // raw_json يُقرأ فقط إن غاب SKU المحفوظ، لاستخراج معرف حقيقي إن وُجد؛
  // غير ذلك لا يغادر قاعدة البيانات ولا يبطئ bootstrap.
  return db.prepare(`SELECT ${cols.join(', ')},
      CASE WHEN COALESCE(sku,'')='' THEN raw_json ELSE '' END AS raw_json
    FROM ${table} ${orderBy}`).all();
}
const allShipments = () => lightTableRows('shipments', 'ORDER BY id DESC');
const allCompanyShipmentsLight = () => lightTableRows('company_shipments', 'ORDER BY company_created_at DESC, code DESC');
// قسم «المنتجات»: منتج الشيت ومتغيراته بمعرفات SKU عند شركة التوصيل،
// وإحصائيات الشركة مجمعة على مستوى المنتج عبر كل متغيراته
const catalogWithStats = (orders, companyShipments, opts = {}) => {
  const catalog = opts.catalog || listCatalog(db);
  const linkedOrders = opts.linkedOrders || ordersForLink();
  const enriched = opts.enrichedCompanyShipments
    || enrichCompanyShipments(catalog, companyShipments, linkedOrders);
  const aggregated = aggregateCatalogStats(catalog, enriched, linkedOrders, { enriched: true });
  // لقطات الإحصائيات المجمّعة تُحفظ في قاعدة البيانات (تُكتب عند التغيّر فقط)
  saveCatalogStatsSnapshots(db, aggregated);
  // المخزون لكل معرف وحده (كميته الخاصة) مع مجموع المنتج باسمه من الشيت
  const inventory = computeCatalogInventory(catalog, enriched, linkedOrders, { enriched: true });
  aggregated.forEach((pr, i) => {
    pr.inventory = inventory[i]?.inventory || null;
    pr.unassignedInventory = inventory[i]?.unassignedInventory || null;
    const invById = new Map((inventory[i]?.variants || []).map((v) => [v.id, v.inventory]));
    (pr.variants || []).forEach((v) => { v.inventory = invById.get(v.id) || null; });
  });
  return aggregated;
};

// ---------- منطق الشحن ----------
// رفع فعلي = شحنة محلية أو مرجع ORD-<id> عند الشركة. نص الحالة وحده
// لا يثبت رفعًا، ووجود الشحنة يجمّد حالة الطلبية عند «مرفوعة».
function orderCarrierShipment(orderId) {
  // v419: RJCT وحدها ليست رفعًا؛ لا تجمّد الحالة ولا تمنع إعادة الرفع.
  const local = db.prepare("SELECT * FROM shipments WHERE order_id=? AND COALESCE(status_code,'')<>'RJCT' ORDER BY id LIMIT 1").get(orderId);
  if (local) return local;
  try {
    return db.prepare("SELECT * FROM company_shipments WHERE ref_number=? AND COALESCE(status_code,'')<>'RJCT' ORDER BY company_created_at LIMIT 1")
      .get(`ORD-${orderId}`) || null;
  } catch { return null; }
}
// v451 ميلود: «مرفوع مسبقًا» نجاح متحقق لا فشل — انقطاع أثناء رفع
// جماعي كان يبلّغ المرفوعة فعلًا فاشلة عند إعادة الرفع. الخطأ يحمل
// العلامة وكود الشحنة الموجودة، والرفع الجماعي يعيده ناجحًا بعلامة.
function alreadyUploadedError(orderId) {
  const existing = orderCarrierShipment(orderId);
  return Object.assign(
    httpError(409, `الطلب ${orderId} مرفوع مسبقًا لشركة التوصيل`),
    { alreadyUploaded: true, code: existing?.code || '' });
}
function ensureShipmentAttempts() {
  db.exec(`CREATE TABLE IF NOT EXISTS shipment_attempts (
    order_id INTEGER PRIMARY KEY, ref_number TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending', error TEXT NOT NULL DEFAULT '',
    company TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  const cols = db.prepare('PRAGMA table_info(shipment_attempts)').all().map((c) => c.name);
  if (!cols.includes('company')) {
    try { db.exec("ALTER TABLE shipment_attempts ADD COLUMN company TEXT NOT NULL DEFAULT ''"); } catch { /* */ }
  }
}
function markOrderUploaded(orderId, companyCreatedAt = null, actor = 'system', code = '') {
  const order = db.prepare('SELECT id, status, created_at FROM orders WHERE id=?').get(orderId);
  if (!order) return false;
  if (!orderCarrierShipment(orderId)) {
    // شحنة وحيدة RJCT (أو لا شحنة غير مرفوضة): ترجع بانتظار الرفع.
    if (order.status === UPLOADED_STATUS) {
      db.prepare("UPDATE orders SET status='مؤكدة', updated_at=? WHERE id=?").run(nowIso(), orderId);
      addEvent(db, orderId, { type: 'status', from: UPLOADED_STATUS, to: 'مؤكدة',
        source: 'delivery', actor,
        note: code ? `شحنة ${code} مرفوضة RJCT: رجعت بانتظار إعادة الرفع` : 'لا شحنة غير مرفوضة: رجعت بانتظار الرفع' });
    }
    return false;
  }
  if (order.status === UPLOADED_STATUS) return false;
  // v419: بديل confirmed_at الوحيد تاريخ دخول النظام created_at،
  // لا يوم الشيت ولا تاريخ إنشاء الشحنة عند الشركة.
  db.prepare(`UPDATE orders SET status=?, confirmed_at=COALESCE(confirmed_at, created_at),
    cancelled_at=NULL, updated_at=? WHERE id=?`)
    .run(UPLOADED_STATUS, nowIso(), orderId);
  addEvent(db, orderId, { type: 'status', from: order.status || '', to: UPLOADED_STATUS,
    source: 'delivery', actor,
    note: code ? `شحنة شركة التوصيل ${code}` : 'شحنة موجودة عند شركة التوصيل' });
  return true;
}

// v409 ميلود: رفع المعيار عبر API الرسمي الموثق
// (app.almayardelivery.com/developers): مفتاح Bearer، مدن/مناطق
// الشركة تُطابَق بأسماء مناطقنا الموحدة، POST /shipments بمرجع
// ORD-<id> وIdempotency-Key فلا شحنة مكررة عند إعادة المحاولة.
// cod_amount هو النهائي شامل الشحن ورسوم التوصيل على التاجر
// (merchant) حتى لا تُضاف فوق ما يدفعه الزبون مرة ثانية.
const normalizeArName = (v) => String(v || '').trim()
  .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/\s+/g, ' ');
async function almayarRequest(pathname, { method = 'GET', body, idempotencyKey } = {}) {
  const endpoint = String(getSetting(db, 'almayarEndpoint',
    'https://app.almayardelivery.com/api/integration/v1')).trim().replace(/\/$/, '');
  const key = decryptSecret(APP_SECRET, getSetting(db, 'almayarPasswordEnc'));
  if (!key) throw httpError(400, 'مفتاح API المعيار غير مضبوط — اربط الشركة من شركات التوصيل');
  await assertSafeOutboundUrl(endpoint + pathname, { label: 'رابط المعيار' });
  let res;
  try {
    res = await fetch(endpoint + pathname, { method, headers: {
      Authorization: `Bearer ${key}`, 'Accept-Language': 'ar',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    }, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000) });
  } catch { throw httpError(502, 'تعذر الوصول إلى API المعيار'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 400/422 رفض صريح مؤكد: لم تُنشأ شحنة، فيُحذف أثر المحاولة
    // ولا تبقى الطلبية محبوسة «غامضة» بلا مخرج.
    throw httpError([400, 401, 403, 422].includes(res.status) ? 400 : 502,
      `المعيار رفضت الطلب: ${data?.error?.message || res.status}`);
  }
  return data?.data ?? data;
}
// v431: مبلغ التحصيل هو مجموع الطلبية حرفيًا دائمًا عند كل شركة،
// لا إعادة حساب سعر+شحن ولا رسم منطقة بديلًا عن delevery المتفق.
function collectionTotal(order) {
  const total = Number(order?.total);
  if (!Number.isFinite(total) || total <= 0) {
    throw httpError(400, `الطلب ${order?.id}: مجموع الطلبية غير معروف أو صفر — لم تُرفع حتى لا يُحصَّل مبلغ مخترع`);
  }
  return Math.round(total * 100) / 100;
}
const shippingInFlight = new Set();
async function shipOrderAlmayar(order, params, actor, lockHooks = null) {
  const external = async (fn) => {
    if (!lockHooks) return fn();
    lockHooks.release();
    try { return await fn(); } finally { await lockHooks.reacquire(); }
  };
  if (!isConfirmedStatus(order.status)) {
    throw httpError(409, `الطلب ${order.id} غير مؤكد (حالته: ${order.status || 'بدون حالة'})`);
  }
  if (order.status === MANUAL_UPLOADED_STATUS) {
    throw httpError(409, `الطلب ${order.id} مُعلّم «${MANUAL_UPLOADED_STATUS}» — غيّر حالته إلى مؤكدة أولًا إن أردت رفعه من المنصة`);
  }
  if (orderCarrierShipment(order.id)) {
    throw alreadyUploadedError(order.id);
  }
  ensureShipmentAttempts();
  if (db.prepare('SELECT order_id FROM shipment_attempts WHERE order_id=?').get(order.id)) {
    try { await syncAlmayarShipments(); } catch { /* الحسم أدناه */ }
    if (deliveryClient().configured) {
      try { await syncCompanyShipments(actor, { lockHooks }); } catch { /* */ }
    }
    if (orderCarrierShipment(order.id)) {
      throw alreadyUploadedError(order.id);
    }
    if (db.prepare('SELECT order_id FROM shipment_attempts WHERE order_id=?').get(order.id)) {
      throw httpError(409, `الطلب ${order.id}: محاولة رفع سابقة غامضة — لا تعيد الرفع لشركة أخرى، زامِن الشركات لحسمها بمرجع ORD-${order.id}`);
    }
  }
  const resolvedZone = resolveCustomerZone(order, params);
  if (!resolvedZone) {
    throw httpError(400, `الطلب ${order.id}: حدّد المنطقة والمنطقة الفرعية من قائمة أسعار العميل أولًا`);
  }
  const zoneName = String(resolvedZone.zone.name).trim();
  const subzoneName = String(resolvedZone.subzone.name).trim();
  const shippingFee = order.delevery !== null && order.delevery !== undefined && order.delevery !== ''
    ? Number(order.delevery)
    : (Number.isFinite(Number(resolvedZone.subzone.fee)) ? Number(resolvedZone.subzone.fee) : null);
  const finalPrice = collectionTotal(order);
  const cities = await external(() => almayarRequest('/cities'));
  const cityList = Array.isArray(cities) ? cities : (cities?.items || []);
  const city = cityList.find((c) => normalizeArName(c.name) === normalizeArName(zoneName))
    || cityList.find((c) => normalizeArName(c.name).includes(normalizeArName(zoneName))
      || normalizeArName(zoneName).includes(normalizeArName(c.name)));
  if (!city) throw httpError(400, `المعيار لا تعرف منطقة «${zoneName}» في قائمتها — لم تُرفع الطلبية`);
  let areaId = null;
  const areas = await external(() => almayarRequest(`/cities/${city.id}/areas`)).catch(() => []);
  const areaList = Array.isArray(areas) ? areas : (areas?.items || []);
  if (areaList.length) {
    const area = areaList.find((a) => normalizeArName(a.name) === normalizeArName(subzoneName))
      || areaList.find((a) => normalizeArName(a.name).includes(normalizeArName(subzoneName))
        || normalizeArName(subzoneName).includes(normalizeArName(a.name)));
    if (!area) throw httpError(400, `المعيار لا تعرف منطقة «${subzoneName}» داخل ${zoneName} — لم تُرفع الطلبية`);
    areaId = area.id;
  }
  const catalog = listCatalog(db);
  const resolvedVariant = resolveShipmentVariant(catalog, order, params);
  const chosenNotes = String(order.notes || '').trim();
  const explicitChoice = !!(params.variantId || params.sku
    || /^(?:variant:\d+|sku\s*\d+|\d+)$/i.test(chosenNotes)
    || (resolvedVariant?.product?.variants || []).some((v) =>
      v.variant_name && String(v.variant_name).trim() === chosenNotes));
  if (!explicitChoice || !resolvedVariant?.variant?.sku
      || !/^\d+$/.test(String(resolvedVariant.variant.sku))) {
    throw httpError(400, `الطلب ${order.id}: اختر المتغير بمعرف SKU في خانة «المنتج» أولًا — لا رفع للمعيار بمتغير مخمّن`);
  }
  assertShipmentStockAvailable(catalog,
    allCompanyShipmentsLight(), ordersForLink(), order, resolvedVariant,
    { carrierAuthoritative: false });
  const description = [resolvedVariant?.product?.sheet_name || order.product,
    resolvedVariant?.variant?.variant_name].filter(Boolean).join(' — ');
  db.prepare(`INSERT INTO shipment_attempts(order_id, ref_number, state, company, created_at, updated_at)
    VALUES(?,?,'pending','almayar',?,?)`).run(order.id, `ORD-${order.id}`, nowIso(), nowIso());
  let created;
  try {
    created = await external(() => almayarRequest('/shipments', { method: 'POST',
    idempotencyKey: `korvex-ord-${order.id}`,
    body: {
      reference: `ORD-${order.id}`,
      recipient: { name: order.customer_name || '', phone: String(order.phone || ''),
        address: [zoneName, subzoneName].join(' / '),
        city_id: city.id, ...(areaId ? { area_id: areaId } : {}) },
      cod_amount: finalPrice, delivery_fee_payer: 'merchant',
      payment_type: 'collect', request_type: 'FDP',
      package: { description, pieces: Math.max(1, Number(order.quantity) || 1),
        can_open: true },
      ...(order.order_notes ? { notes: String(order.order_notes) } : {}),
    } }));
  } catch (e) {
    if (e.status === 400) {
      db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
    } else {
      db.prepare(`INSERT INTO shipment_attempts(order_id, ref_number, state, company, error, created_at, updated_at)
        VALUES(?,?,'ambiguous','almayar',?,?,?)
        ON CONFLICT(order_id) DO UPDATE SET state='ambiguous', company='almayar', error=excluded.error, updated_at=excluded.updated_at`)
        .run(order.id, `ORD-${order.id}`, String(e.message || '').slice(0, 500), nowIso(), nowIso());
    }
    throw e;
  }
  const code = String(created?.code || '').trim();
  if (!code) {
    db.prepare("UPDATE shipment_attempts SET state='ambiguous', error='رد بلا كود تتبع', updated_at=? WHERE order_id=?")
      .run(nowIso(), order.id);
    throw httpError(502, 'المعيار ردّت بلا كود تتبع — لم تُعلَّم الطلبية مرفوعة ولا تعيد الرفع');
  }
  const statusName = created?.status_label || created?.status || 'جديدة';
  db.exec('BEGIN');
  try {
    // v433: إعادة رفع بعد RJCT تستبدل صف المرفوضة لا تصطدم بـUNIQUE
    db.prepare("DELETE FROM company_shipments WHERE ref_number=? AND COALESCE(status_code,'')='RJCT'").run(`ORD-${order.id}`);
    db.prepare(`INSERT INTO shipments(order_id, code, ref_number, service_id, zone_id, subzone_id, zone_name,
      subzone_name, status_code, status_name, price, shipping_fee, tracking_url, sku, sheet_product_name, raw_json, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(order_id) DO UPDATE SET code=excluded.code, ref_number=excluded.ref_number,
        service_id=excluded.service_id, zone_id=excluded.zone_id, subzone_id=excluded.subzone_id,
        zone_name=excluded.zone_name, subzone_name=excluded.subzone_name,
        status_code=excluded.status_code, status_name=excluded.status_name, price=excluded.price,
        shipping_fee=excluded.shipping_fee, tracking_url=excluded.tracking_url, sku=excluded.sku,
        sheet_product_name=excluded.sheet_product_name, raw_json=excluded.raw_json,
        updated_at=excluded.updated_at`).run(order.id, code, `ORD-${order.id}`,
      0, Number(resolvedZone.zone.id), Number(resolvedZone.subzone.id), zoneName, subzoneName,
      String(created?.stage || created?.status || 'pending'), statusName, finalPrice, shippingFee,
      '', resolvedVariant?.variant?.sku || '',
      resolvedVariant?.product?.sheet_name || order.product || '',
      JSON.stringify({ ...(created || {}), _korvexCompany: 'almayar' }), nowIso(), nowIso());
    db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, status_name,
      price, delivery_fees, tracking_url, company_created_at, recipient_name, recipient_mobile,
      recipient_zone, recipient_subzone, description, sku, sheet_product_name, raw_json, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`)
      .run(code, `ORD-${order.id}`, String(created?.stage || 'pending'), statusName,
        finalPrice, shippingFee, '', nowIso(), order.customer_name || '',
        String(order.phone || ''), zoneName, subzoneName, description,
        resolvedVariant?.variant?.sku || '',
        resolvedVariant?.product?.sheet_name || order.product || '',
        JSON.stringify(created || {}), nowIso());
    db.prepare("UPDATE orders SET status='مرفوعة لشركة التوصيل', deferred_upload_at=NULL, confirmed_at=COALESCE(confirmed_at, created_at), updated_at=? WHERE id=?").run(nowIso(), order.id);
    addEvent(db, order.id, { type: 'shipment', from: order.status || 'بدون حالة',
      to: `${statusName} (${code})`, source: 'delivery', actor,
      note: `رُفع للمعيار · ${zoneName} / ${subzoneName}` });
    db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  return db.prepare('SELECT * FROM shipments WHERE order_id=? ORDER BY id DESC LIMIT 1').get(order.id);
}
// v433: مزامنة وحذف المعيار عبر API المعيار نفسها، لا عبر عميل
// الفرسان. الحالة تُطابَق بأسماء مراحلها إلى أكواد المنصة، والمجهول
// يبقى كما أرسلته الشركة بلا اختراع.
const ALMAYAR_STATUS_MAP = { delivered: 'DTR', completed: 'DTR', returned: 'RTRN',
  return: 'RTRN', rejected: 'RJCT', cancelled: 'RJCT', canceled: 'RJCT',
  out_for_delivery: 'OFD', shipped: 'PKD', received: 'PKD', pending: 'PKR',
  new: 'PKR', failed: 'DEX' };
const isAlmayarShipmentRow = (row) => {
  try { return JSON.parse(row?.raw_json || '{}')._korvexCompany === 'almayar'; }
  catch { return false; }
};
async function syncAlmayarShipments() {
  if (getSetting(db, 'almayarVerified') !== '1') return { skipped: true };
  const data = await almayarRequest('/shipments');
  const list = Array.isArray(data) ? data : (data?.items || data?.shipments || []);
  let changed = 0;
  const money = (v) => {
    const n = typeof v === 'number' ? v
      : (typeof v === 'string' && /^-?\d+(\.\d{1,2})?$/.test(v.trim()) ? Number(v) : NaN);
    return Number.isFinite(n) && n >= 0 && n <= 1000000 ? n : null;
  };
  ensureShipmentAttempts();
  let deletedCodes = new Set();
  try { deletedCodes = new Set(db.prepare('SELECT code FROM deleted_company_shipments').all().map((r) => String(r.code))); } catch { /* */ }
  for (const item of list) {
    const code = String(item?.code || item?.tracking_code || '').trim();
    if (!code || deletedCodes.has(code)) continue; // v459 شاهد الحذف كالفرسان
    const rawStatus = String(item?.stage || item?.status || '').trim();
    const statusCode = ALMAYAR_STATUS_MAP[rawStatus.toLowerCase()] || 'PKR'; // v459 مجهولة = قيد توصيل لا اختفاء
    const statusName = String(item?.status_label || item?.status_name || rawStatus || statusCode);
    const collected = money(item?.collected_amount ?? item?.cod_collected ?? null);
    const deliveryFees = money(item?.delivery_fees ?? item?.delivery_fee ?? null);
    const deliveredAt = item?.delivered_at || item?.returned_at || null;
    // شحنة أُنشئت عند المعيار وضاع ردّها: مرجعها ORD-<id> يتبنّاها
    // محليًا ويحسم المحاولة الغامضة بدل بقائها مجهولة للأبد.
    const reference = String(item?.reference || item?.ref_number || '').trim();
    const refMatch = reference.match(/^ORD-(\d+)$/);
    if (refMatch && !db.prepare('SELECT code FROM company_shipments WHERE code=?').get(code)) {
      const orderId = Number(refMatch[1]);
      const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
      if (order) {
        db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, status_name,
          price, delivery_fees, company_created_at, recipient_name, recipient_mobile,
          recipient_zone, recipient_subzone, description, sheet_product_name, raw_json, updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`)
          .run(code, reference, statusCode, statusName,
            money(item?.cod_amount) ?? Number(order.total) ?? null, deliveryFees,
            String(item?.created_at || nowIso()), order.customer_name || '',
            String(order.phone || ''), order.wilaya || '', order.commune || '',
            String(item?.description || order.product || ''), order.product || '',
            JSON.stringify({ ...(item || {}), _korvexCompany: 'almayar' }), nowIso());
        changed++;
      }
    }
    const prevAlmayar = db.prepare('SELECT status_code, recipient_mobile, recipient_name, recipient_zone FROM company_shipments WHERE code=?').get(code);
    for (const table of ['shipments', 'company_shipments']) {
      const info = db.prepare(`UPDATE ${table} SET status_code=?, status_name=?,
        raw_json=?, updated_at=? WHERE code=?
        AND (COALESCE(status_code,'')<>? OR COALESCE(status_name,'')<>?)`)
        .run(statusCode, statusName,
          JSON.stringify({ ...(item || {}), _korvexCompany: 'almayar' }), nowIso(), code,
          statusCode, statusName);
      changed += info.changes || 0;
    }
    if (prevAlmayar && prevAlmayar.status_code !== statusCode) {
      const waEvent = whatsappEventForCarrierStatus(statusCode, `${statusName} ${item?.notes || ''} ${item?.admin_notes || ''}`);
      if (waEvent) queueCustomerWhatsApp(waEvent, {
        orderId: refMatch ? Number(refMatch[1]) : null,
        phone: prevAlmayar.recipient_mobile || '', name: prevAlmayar.recipient_name || '',
        tracking: code, extra: prevAlmayar.recipient_zone || '',
        dedupeKey: `${waEvent}:${code}` });
    }
    if (refMatch) {
      const attempt = db.prepare('SELECT * FROM shipment_attempts WHERE order_id=?')
        .get(Number(refMatch[1]));
      if (attempt && db.prepare('SELECT code FROM company_shipments WHERE code=?').get(code)) {
        markOrderUploaded(Number(refMatch[1]), item?.created_at || null, 'system', code);
        db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(Number(refMatch[1]));
        changed++;
      }
    }
    if (collected !== null) {
      try { db.prepare(`UPDATE company_shipments SET collected_amount=?,
        customer_due=CASE WHEN ? > 0 THEN ? ELSE customer_due END WHERE code=?`)
        .run(collected, collected, collected, code); } catch { /* */ }
      try { db.prepare('UPDATE shipments SET collected_amount=? WHERE code=?')
        .run(collected, code); } catch { /* */ }
    }
    if (deliveryFees !== null) {
      try { db.prepare('UPDATE company_shipments SET delivery_fees=? WHERE code=?')
        .run(deliveryFees, code); } catch { /* */ }
    }
    if (deliveredAt) {
      try { db.prepare('UPDATE company_shipments SET delivered_or_returned_date=?, delivery_date=? WHERE code=?')
        .run(String(deliveredAt), String(deliveredAt), code); } catch { /* */ }
    }
  }
  return { checked: list.length, changed };
}
async function deleteAlmayarShipment(code) {
  // حذف عند المعيار نفسها؛ رفضها يرجع خطأ ولا يُحذف محليًا.
  try {
    await almayarRequest(`/shipments/${encodeURIComponent(code)}`, { method: 'DELETE' });
    return { deleted: true };
  } catch (e) {
    if (/404|not found|غير موجود/i.test(String(e.message || ''))) return { alreadyDeleted: true };
    throw e;
  }
}
async function shipOrder(order, params, actor, lockHooks = null) {
  const flightKey = `${activeWorkspaceId}:${order.id}`;
  if (shippingInFlight.has(flightKey))
    throw httpError(409, `الطلب ${order.id}: رفع آخر جارٍ الآن — انتظر نتيجته ولا تعيد الرفع`);
  shippingInFlight.add(flightKey);
  try { return await shipOrderInner(order, params, actor, lockHooks); }
  finally { shippingInFlight.delete(flightKey); }
}
async function shipOrderInner(order, params, actor, lockHooks = null) {
  const external = async (fn) => {
    if (!lockHooks) return fn();
    lockHooks.release();
    try { return await fn(); } finally { await lockHooks.reacquire(); }
  };
  params = params && typeof params === 'object' ? params : {};
  // v368: اختيار شركة التوصيل من بوب أب الرفع. المربوطة فعلًا وحدها
  // تُقبل؛ شركة غير مربوطة تُرفض صراحة ولا تُرفع الطلبية لغيرها صامتًا.
  if (params.deliveryCompanyId === 'almayar') {
    if (getSetting(db, 'almayarVerified') !== '1') {
      throw httpError(400, 'المعيار غير مربوطة بعد — أدخل مفتاح API من شركات التوصيل');
    }
    return shipOrderAlmayar(order, params, actor, lockHooks);
  }
  if (params.deliveryCompanyId !== undefined && params.deliveryCompanyId !== null
    && params.deliveryCompanyId !== '' && params.deliveryCompanyId !== 'forsan') {
    throw httpError(400, 'شركة التوصيل المختارة غير مربوطة بعد — اربطها أولًا من شركات التوصيل');
  }
  for (const [field, label] of [['serviceId', 'خدمة الشحن'], ['zoneId', 'المنطقة'],
    ['subzoneId', 'المنطقة الفرعية'], ['variantId', 'المتغير']]) {
    if (params[field] !== undefined && params[field] !== null && params[field] !== ''
      && (!Number.isInteger(Number(params[field])) || Number(params[field]) <= 0)) {
      throw httpError(400, `${label} يجب أن تكون معرفًا رقميًا صحيحًا`);
    }
  }
  if (params.sku !== undefined && params.sku !== null && params.sku !== ''
    && !/^\d+$/.test(String(params.sku).trim())) {
    throw httpError(400, 'معرف SKU يجب أن يكون رقمًا كما هو عند شركة التوصيل');
  }
  if (params.weight !== undefined && params.weight !== null && params.weight !== ''
    && (!Number.isFinite(Number(params.weight)) || Number(params.weight) <= 0 || Number(params.weight) > 1000)) {
    throw httpError(400, 'وزن الشحنة يجب أن يكون رقمًا أكبر من صفر');
  }
  for (const field of ['address', 'phone', 'dimensions', 'openableCode', 'zoneName', 'subzoneName']) {
    if (params[field] !== undefined && params[field] !== null && typeof params[field] !== 'string') {
      throw httpError(400, `حقل ${field} يجب أن يكون نصًا`);
    }
    if (typeof params[field] === 'string' && params[field].length > 500) {
      throw httpError(400, `حقل ${field} طويل جدًا`);
    }
  }
  // حالة الشيت حرفيًا: مؤكدة/تم التأكيد كلها تأكيد. «مرفوعة» بلا شحنة
  // فعلية فخ قديم لا يمنع الرفع الحقيقي؛ الممنوع شحنة/مرجع شركة موجود.
  if (!isConfirmedStatus(order.status)) {
    throw httpError(409, `الطلب ${order.id} غير مؤكد (حالته: ${order.status || 'بدون حالة'})`);
  }
  if (order.status === MANUAL_UPLOADED_STATUS) {
    throw httpError(409, `الطلب ${order.id} مُعلّم «${MANUAL_UPLOADED_STATUS}» — غيّر حالته إلى مؤكدة أولًا إن أردت رفعه من المنصة`);
  }
  if (orderCarrierShipment(order.id)) {
    throw alreadyUploadedError(order.id);
  }
  ensureShipmentAttempts();
  let priorAttempt = db.prepare('SELECT * FROM shipment_attempts WHERE order_id=?').get(order.id);
  if (priorAttempt && /غير مضبوطة/.test(String(priorAttempt.error || ''))) {
    // خطأ «غير مضبوطة» يحدث قبل أي نداء للشركة حتمًا: لم تُنشأ شحنة،
    // فالمحاولة ليست غامضة ولا تحجب الرفع (891/899/906/911/916).
    db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
    priorAttempt = null;
  }
  if (priorAttempt) {
    // حسم تلقائي بمزامنة كاملة قبل الحجب: مرجع موجود = مرفوعة،
    // وسحب مكتمل بلا مرجع = لم تُنشأ فيُكمل الرفع في نفس الطلب.
    if (!deliveryClient().configured) {
      throw httpError(400, `الطلب ${order.id}: بيانات حساب شركة التوصيل غير مضبوطة في الإعدادات`);
    }
    try {
      if (priorAttempt.company === 'almayar') {
        try { await syncAlmayarShipments(); } catch { /* الحسم أدناه */ }
      }
      await syncCompanyShipments(actor, { lockHooks });
    } catch (e) {
      // فشل الحسم لا يفتح باب رفع مكرر ولا يظهر «خطأ داخلي» مجهولًا:
      // المحاولة تبقى، والرسالة تقول إن الحسم نفسه تعذر (v304).
      console.error(`تعذر حسم محاولة رفع الطلب ${order.id} بمزامنة الشركة:`, e);
      if (e.status) throw e;
      throw httpError(502, `الطلب ${order.id}: تعذر حسم محاولة الرفع السابقة بمزامنة شركة التوصيل — لا تعيد الرفع حتى تنجح المزامنة بمرجع ORD-${order.id}`);
    }
    if (orderCarrierShipment(order.id)) {
      throw alreadyUploadedError(order.id);
    }
    if (db.prepare('SELECT order_id FROM shipment_attempts WHERE order_id=?').get(order.id)) {
      throw httpError(409, `الطلب ${order.id}: محاولة رفع سابقة غامضة عند شركة التوصيل — لا تعيد الرفع، زامِن الشركة أولًا لحسمها بمرجع ORD-${order.id}`);
    }
  }
  if (!deliveryClient().configured) {
    throw httpError(400, `الطلب ${order.id}: بيانات حساب شركة التوصيل غير مضبوطة في الإعدادات`);
  }
  if (!Number.isInteger(Number(order.quantity)) || Number(order.quantity) < 1
    || Number(order.quantity) > 100000) {
    throw httpError(400, `الطلب ${order.id}: الكمية يجب أن تكون عددًا صحيحًا موجبًا`);
  }
  const serviceId = Number(params.serviceId || deliveryZonesStatic.serviceId || 1);
  let resolvedZone = resolveCustomerZone(order, params);
  if (!resolvedZone) {
    throw httpError(400, `الطلب ${order.id}: حدّد المنطقة والمنطقة الفرعية من قائمة أسعار العميل أولًا بزر تعديل في جدول الطلبات`);
  }
  let { zone: zoneObj, subzone: subzoneObj } = resolvedZone;
  let zoneId = Number(zoneObj.id);
  let subzoneId = Number(subzoneObj.id);
  let zoneName = String(zoneObj.name).trim();
  let subzoneName = String(subzoneObj.name).trim();
  // تثبيت الحسم على الطلبية نفسها حتى لا تعود المعرفات القديمة في
  // الرفع التالي أو الجدول؛ السعر والمجموع لا يُمسان هنا.
  if (Number(order.zone_id) !== zoneId || Number(order.subzone_id) !== subzoneId
    || String(order.wilaya || '').trim() !== zoneName
    || String(order.commune || '').trim() !== subzoneName
    || String(order.subzone_name || '').trim() !== subzoneName) {
    db.prepare(`UPDATE orders SET wilaya=?, commune=?, subzone_name=?,
      zone_id=?, subzone_id=?, canonical_zone_id=?, canonical_subzone_id=?, updated_at=? WHERE id=?`)
      .run(zoneName, subzoneName, subzoneName, zoneId, subzoneId,
        zoneObj.canonicalId || null, subzoneObj.canonicalId || null, nowIso(), order.id);
    order.wilaya = zoneName; order.commune = subzoneName;
    order.subzone_name = subzoneName; order.zone_id = zoneId; order.subzone_id = subzoneId;
  }
  // total في المنصة = سعر المنتج + سعر الشحن، ويبقى كما هو للعرض والشيت.
  // v348 لشركة التوصيل: السعر النهائي = سعر المنتج + تكلفة شحن منطقة
  // المستلم، ويُرسل بنوع سعر INCLD (شامل مصاريف الشحن) مباشرة،
  // فلا تضيف الشركة الشحن فوقه مرة ثانية.
  const deliveryFee = order.delevery !== null && order.delevery !== undefined && order.delevery !== ''
    ? Number(order.delevery)
    : (subzoneObj && Number.isFinite(Number(subzoneObj.fee)) ? Number(subzoneObj.fee) : null);
  // سعر المنتج من عمود price في الشيت إن وُجد، وإلا يُشتق: total − delevery
  const productPrice = order.price !== null && order.price !== undefined && order.price !== ''
    ? Math.max(0, Number(order.price))
    : (deliveryFee === null ? null : Math.max(0, (Number(order.total) || 0) - deliveryFee));
  if (productPrice === null || !Number.isFinite(productPrice) || productPrice < 0
    || productPrice > 100000000) throw httpError(400, `الطلب ${order.id}: سعر المنتج غير صالح أو سعر شحن المنطقة الفرعية غير معروف — حدّد السعر والمنطقة الفرعية`);
  // ربط SKU: يُرسل مع كل طلبية أولًا بالشكل الصحيح الذي تفرضه أخطاء
  // خادم الشركة الحي: shipmentProducts وحده بلا weight/piecesCount/price
  // في الأعلى وبلا typeCode داخل المنتج. إن رفضته الشركة صراحة لأن
  // المعرف غير مسجل في منتجات الحساب عندها أو مخزونها غير كافٍ، نرجع
  // لشكل الرفع الناجح الحالي حتى لا ينكسر الرفع. اسم المتغير التفصيلي
  // يُضاف إلى وصف الشحنة description (v340)، وnotes محجوزة للملاحظات
  // الفعلية وحدها، والمعرف محفوظ عندنا على الشحنة مع كود التتبع.
  const catalog = listCatalog(db);
  const resolvedVariant = resolveShipmentVariant(catalog, order, params);
  // لا رفع بلا اختيار صريح للمتغير التفصيلي في خانة «المنتج» (أو
  // variantId/sku في الطلب): مقاس الشيت وحده لا يحدد معرف SKU، ومن
  // الاختيار يُحفظ المعرف على الشحنة فيُقرأ اسمه وسعر شرائه
  // من قاعدة بياناتنا عند المرتجعات والمسلّمة والفائدة.
  // اعتماد SKU وحده كما أمر ميلود: لا رفع جديد بلا متغير مسجل بمعرفه
  // مختار صراحة في خانة «المنتج» (variant:… / SKU … / اسم متغير مسجل
  // حرفيًا) أو variantId/sku في الطلب. مقاس الشيت وحده («1») أو وصف
  // شركة قديم أو اسم الشيت لا يحدد معرفًا، فلا يُرفع ولا يُخمَّن؛
  // وبذلك كل رفع جديد يُحفظ معرفه عندنا
  // وكود التتبع على الشحنة فيُقرأ متغيره من قاعدتنا حتمًا عند الرجوع.
  const chosenNotes = String(order.notes || '').trim();
  const explicitChoice = !!(params.variantId || params.sku
    || /^(?:variant:\d+|sku\s*\d+|\d+)$/i.test(chosenNotes)
    || (resolvedVariant?.product?.variants || []).some((v) =>
      v.variant_name && String(v.variant_name).trim() === chosenNotes));
  if (!explicitChoice || !resolvedVariant?.variant?.sku
    || !/^\d+$/.test(String(resolvedVariant.variant.sku))) {
    throw httpError(400, `الطلب ${order.id}: اختر المتغير بمعرف SKU في خانة «المنتج» أولًا — المتغير يُحدَّد بمعرفه وحده، وإن لم يكن مسجلًا سجّله بمعرفه في قسم «المنتجات» ثم اختره`);
  }
  if (!order.phone || !/^09\d{8}$/.test(normalizePhone(params.phone || order.phone))) {
    throw httpError(400, 'رقم هاتف الزبون مفقود أو غير صالح للرفع');
  }
  // المخزون المعروف صفرًا أو أقل من كمية الطلبية: لا رفع ولا شحنة للشركة،
  // والخطأ يظهر توستًا أحمر في المفرد والجماعي. بلا كمية مدخلة لا منع.
  // نفس صفوف شحنات الشركة التي تحسب منها صفحة المخزون الباقي، حتى
  // لا يقول الرفع «المخزون 0» والعرض يقول غير ذلك (v302).
  assertShipmentStockAvailable(catalog,
    allCompanyShipmentsLight(), ordersForLink(), order, resolvedVariant);
  const shipmentVariantName = String(resolvedVariant.variant.variant_name || '').trim();
  // الوصف: المنتج — المتغير فقط، بلا كمية (v353: الكمية في حقل
  // الكمية الخاص بها في API الشركة، والمتغير يضيفه buildShipmentInputs).
  const shipmentDescriptionBase = `${resolvedVariant?.product?.sheet_name || (/^(?:SKU\s*\d+|variant:\d+)$/i.test(String(order.notes || '').trim()) ? order.product : (order.notes || order.product))}`;
  const shipmentDescription = [shipmentDescriptionBase,
    shipmentVariantName && !shipmentDescriptionBase.includes(shipmentVariantName) ? shipmentVariantName : '']
    .filter(Boolean).join(' — ');
  // notes عند الشركة للملاحظات الفعلية فقط: ملاحظة الطلبية المكتوبة
  // عندنا، و«شحن مجاني» إن طُلب؛ اسم المتغير لم يعد يدخلها (v340).
  const shipmentNotes = [String(order.order_notes || '').trim(),
    params.freeShipping ? 'شحن مجاني' : ''].filter(Boolean).join(' — ') || undefined;
  const weights = publicSettings().productWeights;
  const weightRaw = Number(params.weight || weights[order.product] || 1);
  const weight = Number.isFinite(weightRaw) && weightRaw > 0 ? weightRaw : 1;
  const client = deliveryClient();
  let senderZone = senderZoneForShipment();
  let address = params.address || `${subzoneName} - ${zoneName}`;
  const phoneFormats = (() => {
    let ph = String(params.phone || order.phone || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\.0+$/, '').replace(/[^\d]/g, '');
    if (ph.startsWith('00218')) ph = ph.slice(5); else if (ph.startsWith('218')) ph = ph.slice(3);
    ph = ph.replace(/^0+/, ''); if (ph.length > 9) ph = ph.slice(-9);
    return ['0' + ph];
  })();
  // فحص رسوم حي (query بلا إنشاء) لترتيب المرشحين فقط، لا بوابة:
  // v307 وثق به وحده، فإما نجح الرسوم ورفض الإنشاء المنطقة بلا أزواج
  // ظاهرة، أو رفض الرسوم زوجًا يقبله الإنشاء. الحكم النهائي saveShipment
  // نفسه: رفض منطقة صريح (تحقق 400) يعني لم تُنشأ شحنة، فيُجرَّب
  // الزوج التالي بأمان، وإن رُفضت كلها تظهر الأزواج المجرّبة حرفيًا.
  const senderCandidates = [];
  {
    const seenSender = new Set();
    for (const cand of [senderZone, { zone: { id: 1 }, subzone: { id: 1 } }, { zone: { id: 0 }, subzone: { id: 0 } }]) {
      const key = `${cand.zone.id}/${cand.subzone.id}`;
      if (!seenSender.has(key)) { seenSender.add(key); senderCandidates.push(cand); }
    }
  }
  const recipientCandidates = recipientZoneCandidates(order, params, resolvedZone);
  // تكلفة شحن المنطقة لكل زوج مرشح: رسم الفرعية في قائمة أسعار العميل،
  // والشحن المجاني (delevery=0 أو freeShipping) يبقى صفرًا كما هو.
  // v431: التحصيل = مجموع الطلبية حرفيًا مهما كان مرشح المنطقة،
  // وfreeShipping ملاحظة فقط لا يغير المبلغ (المجاني delevery=0 في المجموع).
  const finalPrice = collectionTotal(order);
  const shippingCostFor = () => (deliveryFee === null ? null : deliveryFee);
  const finalPriceFor = () => finalPrice;
  // v309: قائمة أسعار العميل مربوطة بالخدمة؛ خدمة 1 المفروضة قد لا
  // تكون خدمة الحساب النشطة فترفض الشركة كل منطقة. خدمات الحساب
  // النشطة مرشحة عند رفض منطقة صريح (قبل الإنشاء، لا تكرار).
  const serviceCandidates = [Number(serviceId)];
  try {
    for (const svc of await external(() => client.services())) {
      const id = Number(svc?.id);
      if (Number.isInteger(id) && id > 0 && !serviceCandidates.includes(id)
        && serviceCandidates.length < 5) serviceCandidates.push(id);
    }
  } catch { /* الخدمة الحالية وحدها */ }
  let pricedPair = null;
  probe:
  for (const svcId of serviceCandidates)
  for (const senderCand of senderCandidates) {
    for (const cand of recipientCandidates) {
      try {
        const fees = await external(() => client.fees({ serviceId: svcId, weight,
          price: finalPriceFor(cand) ?? productPrice, priceTypeCode: 'INCLD',
          recipientZoneId: Number(cand.zone.id),
          recipientSubzoneId: Number(cand.subzone.id),
          senderZoneId: Number(senderCand.zone.id),
          senderSubzoneId: Number(senderCand.subzone.id) }));
        // رد رسوم فارغ ليس نجاحًا مسعّرًا (v308): لا يُختار به زوج.
        if (!fees || typeof fees !== 'object') continue;
        pricedPair = { svcId, senderCand, cand }; break probe;
      } catch (e) {
        if (isZoneRejection(e)) continue;
        // خطأ غير منطقة في الفحص لا يحجب ولا يختار: الإنشاء هو الحكم.
        break probe;
      }
    }
  }
  const pairAttempts = [];
  {
    const seenPair = new Set();
    const addPair = (svcId, senderCand, cand) => {
      const key = `${svcId}:${senderCand.zone.id}/${senderCand.subzone.id}->${cand.zone.id}/${cand.subzone.id}`;
      if (!seenPair.has(key)) { seenPair.add(key); pairAttempts.push({ svcId, senderCand, cand }); }
    };
    if (pricedPair) addPair(pricedPair.svcId, pricedPair.senderCand, pricedPair.cand);
    for (const svcId of serviceCandidates)
      for (const senderCand of senderCandidates)
        for (const cand of recipientCandidates) addPair(svcId, senderCand, cand);
  }
  const buildInputsFor = (svcId, senderCand, cand) => buildShipmentInputs({
    serviceId: Number(svcId),
    senderZoneId: Number(senderCand.zone.id) || undefined,
    senderSubzoneId: Number(senderCand.subzone.id) || undefined,
    recipientZoneId: Number(cand.zone.id),
    recipientSubzoneId: Number(cand.subzone.id),
    recipientName: order.customer_name,
    recipientAddress: params.address || `${cand.subzone.name} - ${cand.zone.name}`,
    refNumber: `ORD-${order.id}`,
    priceTypeCode: 'INCLD',
    paymentTypeCode: 'COLC', typeCode: 'FDP', openableCode: 'Y',
    senderAddress: '.', senderMobile: /^\+?[\d\s-]{7,20}$/.test(String(deliveryCredentials().username || '')) ? deliveryCredentials().username : undefined,
    description: `${shipmentDescriptionBase}${params.dimensions ? ` (${params.dimensions})` : ''}`,
    notes: shipmentNotes,
    size: { length: 30, width: 20, height: 10 },
  }, {
    sku: resolvedVariant.variant.sku,
    variantName: shipmentVariantName,
    productPrice,
    shipmentPrice: finalPriceFor(cand),
    quantity: order.quantity,
    weight,
  });
  db.prepare(`INSERT INTO shipment_attempts(order_id, ref_number, state, company, created_at, updated_at)
    VALUES(?,?,'pending','forsan',?,?)`).run(order.id, `ORD-${order.id}`, nowIso(), nowIso());
  let created = null; let lastErr = null; let createdServiceId = Number(serviceId);
  let chosenShippingCost = shippingCostFor(resolvedZone);
  let chosenFinalPrice = finalPriceFor(resolvedZone);
  const triedPairs = []; let zoneRejection = null;
  for (const { svcId, senderCand, cand } of pairAttempts) {
    const shipmentInputs = buildInputsFor(svcId, senderCand, cand);
    try {
      try {
        created = await external(() => client.createShipment({
          ...shipmentInputs.withSku, recipientMobile: phoneFormats[0],
        }));
      } catch (e) {
        if (!isShipmentProductRejection(e)) throw e;
        created = await external(() => client.createShipment({
          ...shipmentInputs.fallback, recipientMobile: phoneFormats[0],
        }));
      }
    } catch (e) {
      lastErr = e;
      if (isZoneRejection(e)) {
        zoneRejection = e;
        triedPairs.push(`خدمة ${svcId} مرسل ${senderCand.zone.id}/${senderCand.subzone.id} ← ${cand.zone.name}/${cand.subzone.name} (${cand.zone.id}/${cand.subzone.id})`);
        continue;
      }
      if (e.status === 400 || e.phase === 'login') {
        db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
      } else {
        db.prepare("UPDATE shipment_attempts SET state='ambiguous', error=?, updated_at=? WHERE order_id=?")
          .run(String(e.message || '').slice(0, 500), nowIso(), order.id);
      }
      if (!e.status) {
        console.error(`خطأ غير مصنف عند رفع الطلب ${order.id} لشركة التوصيل:`, e);
        throw httpError(502, `الطلب ${order.id}: تعذر تأكيد نتيجة الرفع عند شركة التوصيل — لا تعيد الرفع، زامِن الشركة لحسم المحاولة بمرجع ORD-${order.id}`);
      }
      throw e;
    }
    if (created) {
      createdServiceId = svcId;
      chosenShippingCost = shippingCostFor(cand);
      chosenFinalPrice = finalPriceFor(cand);
      senderZone = senderCand;
      zoneObj = cand.zone; subzoneObj = cand.subzone;
      zoneId = Number(cand.zone.id); subzoneId = Number(cand.subzone.id);
      zoneName = String(cand.zone.name).trim();
      subzoneName = String(cand.subzone.name).trim();
      if (!params.address) address = `${subzoneName} - ${zoneName}`;
      db.prepare(`UPDATE orders SET wilaya=?, commune=?, subzone_name=?,
        zone_id=?, subzone_id=?, canonical_zone_id=?, canonical_subzone_id=?, updated_at=? WHERE id=?`)
        .run(zoneName, subzoneName, subzoneName, zoneId, subzoneId,
          zoneObj.canonicalId || null, subzoneObj.canonicalId || null, nowIso(), order.id);
      order.wilaya = zoneName; order.commune = subzoneName;
      order.subzone_name = subzoneName; order.zone_id = zoneId; order.subzone_id = subzoneId;
      break;
    }
  }
  if (!created && zoneRejection) {
    db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
    throw httpError(400, `الطلب ${order.id}: شركة التوصيل رفضت منطقة كل الأزواج المجرّبة عند الإنشاء [${triedPairs.join('؛ ')}] — ${zoneRejection.message}`);
  }
  if (!created) {
    db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
    throw lastErr || httpError(502, 'فشل إنشاء الشحنة عند شركة التوصيل');
  }
  if (!String(created.code || '').trim()) {
    db.prepare("UPDATE shipment_attempts SET state='ambiguous', error='رد بلا كود تتبع', updated_at=? WHERE order_id=?")
      .run(nowIso(), order.id);
    throw httpError(502, 'شركة التوصيل ردّت بلا كود تتبع — لم تُعلَّم الطلبية مرفوعة ولا تعيد الرفع، زامِن الشركة لحسم المحاولة بمرجعها');
  }
  // الحفظ المحلي يطابق ما أُرسل فعلًا: price النهائي شامل الشحن
  // (INCLD) ورسم الشحن تكلفة منطقة الزوج الذي نجح إنشاؤه.
  if (!db.prepare('SELECT id FROM orders WHERE id=?').get(order.id)) {
    db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
    throw httpError(409, `الطلب ${order.id} حُذف أثناء الرفع، لكن الشحنة أُنشئت عند الشركة بكود ${created.code} — احذفها من الشركة أو زامِنها، ولا تعيد الرفع`);
  }
  const shippingFee = Number.isFinite(Number(chosenShippingCost)) ? Number(chosenShippingCost) : null;
  const shipmentPrice = Number.isFinite(Number(chosenFinalPrice)) ? Number(chosenFinalPrice) : productPrice;
  const statusCode = created?.status?.code || 'PKR';
  db.exec('BEGIN');
  try {
  db.prepare("DELETE FROM company_shipments WHERE ref_number=? AND COALESCE(status_code,'')='RJCT'").run(`ORD-${order.id}`);
  db.prepare(`INSERT INTO shipments(order_id, code, ref_number, service_id, zone_id, subzone_id, zone_name,
    subzone_name, status_code, status_name, price, shipping_fee, tracking_url, sku, sheet_product_name, raw_json, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(order_id) DO UPDATE SET code=excluded.code, ref_number=excluded.ref_number,
      service_id=excluded.service_id, zone_id=excluded.zone_id, subzone_id=excluded.subzone_id,
      zone_name=excluded.zone_name, subzone_name=excluded.subzone_name,
      status_code=excluded.status_code, status_name=excluded.status_name, price=excluded.price,
      shipping_fee=excluded.shipping_fee, tracking_url=excluded.tracking_url, sku=excluded.sku,
      sheet_product_name=excluded.sheet_product_name, raw_json=excluded.raw_json,
      updated_at=excluded.updated_at`).run(order.id, created?.code || '', `ORD-${order.id}`,
    Number(createdServiceId), Number(zoneId), Number(subzoneId), zoneName, subzoneName, statusCode,
    created?.status?.name || SHIPMENT_STATUS_AR[statusCode] || statusCode, shipmentPrice, shippingFee,
    safeTrackingUrl(created?.trackingUrl), resolvedVariant?.variant?.sku || '',
    resolvedVariant?.product?.sheet_name || order.product || '', JSON.stringify(created || {}), nowIso(), nowIso());
  if (created?.code) db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, status_name,
    price, delivery_fees, tracking_url, company_created_at, recipient_name, recipient_mobile,
    recipient_zone, recipient_subzone, description, sku, sheet_product_name, raw_json, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET
      sku=CASE WHEN excluded.sku <> '' THEN excluded.sku ELSE company_shipments.sku END,
      sheet_product_name=CASE WHEN excluded.sheet_product_name <> '' THEN excluded.sheet_product_name ELSE company_shipments.sheet_product_name END`)
    .run(created.code, `ORD-${order.id}`, statusCode,
      created?.status?.name || SHIPMENT_STATUS_AR[statusCode] || statusCode, shipmentPrice, shippingFee,
      safeTrackingUrl(created?.trackingUrl), nowIso(), order.customer_name || '', phoneFormats[0], zoneName, subzoneName,
      shipmentDescription, resolvedVariant?.variant?.sku || '',
      resolvedVariant?.product?.sheet_name || order.product || '',
      JSON.stringify(created || {}), nowIso());
  // الرفع لا يحرّك تاريخ التأكيد ولا يُنقص المؤكدة: confirmed_at يبقى
  // كما كان، وإن غاب يُثبَّت على دخول الطلبية لا لحظة الرفع فلا تنتقل
  // مؤكدة فترة سابقة إلى اليوم عند رفعها (ميلود 2026-12-27).
  db.prepare("UPDATE orders SET status='مرفوعة لشركة التوصيل', deferred_upload_at=NULL, confirmed_at=COALESCE(confirmed_at, created_at), updated_at=? WHERE id=?").run(nowIso(), order.id);
  addEvent(db, order.id, {
    type: 'shipment', from: order.status || 'بدون حالة',
    to: `${SHIPMENT_STATUS_AR[statusCode] || statusCode} (${created?.code || ''})`,
    source: 'delivery', actor,
    note: ['رُفع لشركة التوصيل', resolvedVariant?.variant?.variant_name || '',
      resolvedVariant?.variant?.sku ? `SKU ${resolvedVariant.variant.sku}` : '',
      `${zoneName} / ${subzoneName}`].filter(Boolean).join(' · '),
  });
  db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(order.id);
  db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* لا معاملة مفتوحة */ }
    // الشحنة أُنشئت عند الشركة فعلًا وكودها معروف: فشل الحفظ المحلي
    // لا يحوّلها «خطأ داخلي» ولا يفتح رفعًا ثانيًا. المحاولة تبقى
    // غامضة بكودها، والمزامنة التالية تتبنى شحنة ORD-<id> نفسها.
    console.error(`أُنشئت شحنة الطلب ${order.id} عند الشركة (${created.code}) وتعذر حفظها محليًا:`, e);
    try {
      db.prepare(`INSERT INTO shipment_attempts(order_id, ref_number, state, company, error, created_at, updated_at)
        VALUES(?,?,'ambiguous','forsan',?,?,?)
        ON CONFLICT(order_id) DO UPDATE SET state='ambiguous', company='forsan', error=excluded.error, updated_at=excluded.updated_at`)
        .run(order.id, `ORD-${order.id}`,
          `code:${created.code} ${String(e.message || '').slice(0, 400)}`, nowIso(), nowIso());
    } catch (attemptErr) { console.error('تعذر حفظ محاولة الشحنة المنشأة:', attemptErr); }
    throw httpError(502, `الطلب ${order.id}: أُنشئت الشحنة عند شركة التوصيل بكود ${created.code} لكن تعذر حفظها في المنصة — لا تعيد الرفع، زامِن شركة التوصيل لاعتمادها بمرجع ORD-${order.id}`);
  }
  // حالة إنشاء الشحنة عند الشركة (غالبًا PKR طلب شحن) متزامنة مع
  // تيليغرام بخاصية «تغيّرت حالة شحنة عند الشركة» إن فعّلها صاحب
  // البزنس، بلا بانر داخل المنصة لفعل قام به هو للتو.
  if (created?.code) {
    const ev = carrierStatusEvent(statusCode, created?.status?.name);
    if (ev) notifyEvent({ type: ev.type, telegramFeature: ev.feature, telegramOnly: true,
      title: ev.title,
      body: `طلبية #${order.id} · ${created.code}: ${ev.name} (${ev.code})${order.customer_name ? ' — ' + order.customer_name : ''} · ${zoneName} / ${subzoneName}`,
      url: '/shipments', entity: 'order', entityId: order.id,
      dedupeKey: `carrier:${created.code}:->${ev.code}:created`, roles: ['admin'] });
  }
  // إرسال الطلبية المرفوعة إلى الشيت في الخلفية: فشله لا يلغي الرفع ولا يُبطئ الرد
  let cfg = null;
  try { cfg = sheetConfig(); } catch (e) { console.warn('إعدادات الشيت غير صالحة، لم يُرسل الرفع للشيت:', e.message); }
  if (cfg && (cfg.appsScriptPushUrl || cfg.appsScriptUrl)) {
    sendOrderToSheet(cfg.appsScriptPushUrl || cfg.appsScriptUrl, cfg.appsScriptToken, cfg.sheetName,
      { ...order, zone_id: Number(zoneId), subzone_id: Number(subzoneId) }, CUSTOMER_PRICE_ZONES)
      .catch((e) => console.warn('فشل إرسال الطلبية إلى الشيت:', e.message));
  }
  return db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(order.id);
}

function updateShipmentStatus(shipment, { statusCode, statusName, deliveredAmount, collectedAmount, paidToCustomer, trackingUrl, branchName = '', originBranchName = '', attempts = null, notes = '', cancellationReasonId = null }, source, actor = '') {
  const name = statusName || SHIPMENT_STATUS_AR[statusCode] || statusCode;
  // التحديث التلقائي كل دقيقة: لا كتابة إن لم يتغير شيء فعليًا،
  // وإلا بدت القاعدة "معدَّلة" كل دقيقة وأُعيد نسخها كاملة إلى Turso.
  const sameAmount = (a, b) => a == null || Number(a) === Number(b);
  const noteChanged = (notes && notes !== (shipment.company_notes || ''))
    || (cancellationReasonId != null && Number(cancellationReasonId) !== Number(shipment.cancellation_reason_id));
  if (shipment.status_code === statusCode && shipment.status_name === name
    && sameAmount(deliveredAmount, shipment.delivered_amount)
    && sameAmount(collectedAmount, shipment.collected_amount)
    && (paidToCustomer ? 1 : shipment.paid_to_customer) === shipment.paid_to_customer
    && (!trackingUrl || trackingUrl === shipment.tracking_url) && !noteChanged) return;
  db.prepare(`UPDATE shipments SET status_code=?, status_name=?,
    delivered_amount=COALESCE(?, delivered_amount), collected_amount=COALESCE(?, collected_amount),
    paid_to_customer=?, tracking_url=COALESCE(NULLIF(?, ''), tracking_url),
    company_notes=CASE WHEN ? <> '' THEN ? ELSE company_notes END,
    cancellation_reason_id=COALESCE(?, cancellation_reason_id),
    updated_at=? WHERE id=?`)
    .run(statusCode, name, deliveredAmount ?? null, collectedAmount ?? null,
      paidToCustomer ? 1 : shipment.paid_to_customer, safeTrackingUrl(trackingUrl),
      notes || '', notes || '', cancellationReasonId ?? null, nowIso(), shipment.id);
  if (shipment.status_code !== statusCode || noteChanged) {
    addEvent(db, shipment.order_id, {
      type: 'delivery_status', from: shipment.status_name || shipment.status_code,
      to: name, source, actor,
      note: [shipment.code ? `كود ${shipment.code}` : '',
        originBranchName && branchName ? `من فرع ${originBranchName} إلى فرع ${branchName}`
          : branchName ? `الفرع: ${branchName}` : '',
        attempts !== null && attempts !== undefined ? `المحاولات: ${attempts}` : '',
        notes || '',
        cancellationReasonId !== null && cancellationReasonId !== undefined
          ? `سبب الإرجاع/الإلغاء عند الشركة: رقم ${cancellationReasonId}` : ''].filter(Boolean).join(' · '),
    });
  }
}


// ---------- جلب شحنات شركة التوصيل كل ساعة ----------
// كل ما رُفع للشركة سواء من المنصة أو خارجها: تُجلب كل شحنات الحساب من
// الـAPI وتُخزّن في company_shipments، ومنها تُحسب خانات الفترة (المرفوعة
// بتاريخ الإنشاء، المسلّمة/المرتجعة بتاريخ التسليم/الرجوع، المستحق وتكلفة
// المرتجعات من حقول الشركة نفسها).
// كشف سحب شركة التوصيل: الـAPI لا يعرض عملية payout ولا تاريخ دفع،
// الإشارة الوحيدة paidToCustomer لكل شحنة ومبلغها customerDue. عند انتقال
// شحنة موجودة من غير مدفوعة إلى مدفوعة أثناء الجلب يُسجَّل سحب تلقائي
// بمجموع مستحقات الشحنات المنتقلة، ويُحفظ كل كود في company_paid_shipments
// حتى لا يُحسب مرتين. ولمرة واحدة بعد هذا التحديث تُفحص الشحنات المدفوعة
// التي تغيّرت اليوم أصلًا (سحب اليوم الذي جُلب قبل التحديث) بنفس الطريقة.
const algiersToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(new Date());
const algiersDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' });
const algiersDayOf = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const dayOnly = normalizeStoredDay(raw);
  if (dayOnly) return dayOnly;
  // v452: datetime مستحيل تقويميًا («2026-02-31T…Z») كان Date
  // يدوّره ليوم آخر؛ يُرفض فيسقط الحساب لبديل سليم كالواجهة.
  const isoDay = /^(\d{4}-\d{2}-\d{2})(?=[T ])/.exec(raw);
  if (isoDay && normalizeStoredDay(isoDay[1]) !== isoDay[1]) return '';
  const d = new Date(raw.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : algiersDayFmt.format(d);
};
// لقطة تفاصيل الطرد وقت كشف السحب: تُخزّن مع السحب نفسه في
// company_paid_shipments (إضافة فقط) حتى يعرض البوب اب الطرود المسلّمة
// والمرتجعة ومستحق كل طرد كما كان وقت السحب، لا كما صار لاحقًا.
const PAYOUT_SHIPMENT_TEXT_FIELDS = ['status_code', 'status_name', 'ref_number',
  'recipient_name', 'recipient_mobile', 'recipient_zone', 'recipient_subzone',
  'service_name', 'description', 'sku', 'sheet_product_name', 'company_notes'];
const PAYOUT_SHIPMENT_FIELDS = [...PAYOUT_SHIPMENT_TEXT_FIELDS,
  'price', 'total_amount', 'delivery_fees', 'delivered_amount', 'collected_amount',
  'return_fees', 'attempts', 'delivered_or_returned_date', 'company_created_at', 'cancellation_reason_id',
  'extra_weight_fees', 'collection_fees', 'collected_fees', 'all_due_fees',
  'returning_due_fees', 'returned_value', 'post_fees', 'tax', 'delivery_commission'];
const payoutShipmentValue = (c, field) => (PAYOUT_SHIPMENT_TEXT_FIELDS.includes(field)
  ? String(c[field] || '') : (c[field] ?? null));
// سحبات قديمة كُشفت قبل تخزين اللقطة: تُملأ الحقول الفارغة فقط من بيانات
// الشركة المخزنة أصلًا في company_shipments، ولا يُكتب فوق لقطة موجودة.
function backfillPayoutShipmentDetails(payoutId = null) {
  const rows = db.prepare(`SELECT cps.*,
      ${PAYOUT_SHIPMENT_FIELDS.map((f) => `cs.${f} AS cs_${f}`).join(', ')}
    FROM company_paid_shipments cps
    JOIN company_shipments cs ON cs.code = cps.code
    WHERE (? IS NULL OR cps.payout_id = ?)`).all(payoutId, payoutId);
  for (const row of rows) {
    const sets = [], params = [];
    for (const field of PAYOUT_SHIPMENT_FIELDS) {
      const current = row[field], stored = row[`cs_${field}`];
      if ((current === null || current === undefined || current === '')
          && stored !== null && stored !== undefined && stored !== '') {
        sets.push(`${field} = ?`); params.push(stored);
      }
    }
    if (sets.length) {
      db.prepare(`UPDATE company_paid_shipments SET ${sets.join(', ')} WHERE code = ?`)
        .run(...params, row.code);
    }
  }
}

const roundMoney = (v) => Math.round((Number(v) || 0) * 100) / 100;
const PAYOUT_LINK_SOURCES = {
  original_company: 'ربط أصلي وقت كشف السحب من شركة التوصيل',
  stored_link: 'ربط مخزن أصلًا في قاعدة البيانات',
  reconstructed: 'أُعيد بناء الربط من سجلات شحنات مدفوعة محفوظة، وليس ربطًا أصليًا من الشركة',
  manual_allocation: 'خُصّصت الطلبيات لهذا السحب اليدوي بأقدم المستحقات أولًا، وليست دفعة أصلية من الشركة',
};
function payoutOrderId(row) {
  if (row.order_id) return Number(row.order_id);
  const byCode = row.code ? db.prepare('SELECT order_id FROM shipments WHERE code = ?').get(row.code) : null;
  if (byCode?.order_id) return Number(byCode.order_id);
  const m = String(row.ref_number || '').match(/^ORD-(\d+)$/);
  if (m && db.prepare('SELECT id FROM orders WHERE id = ?').get(Number(m[1]))) return Number(m[1]);
  return null;
}
function insertPayoutShipment(payoutId, row, allocatedAmount, linkSource) {
  const cols = ['payout_id', 'code', 'order_id', 'amount', 'shipment_amount', 'link_source', 'linked_at', ...PAYOUT_SHIPMENT_FIELDS];
  const shipmentAmount = row.customer_due ?? row.due_amount ?? row.shipment_amount ?? row.amount ?? null;
  const info = db.prepare(`INSERT OR IGNORE INTO payout_shipments(${cols.join(', ')})
    VALUES(${cols.map(() => '?').join(',')})`).run(
    payoutId, row.code, payoutOrderId(row), roundMoney(allocatedAmount),
    shipmentAmount === null ? null : roundMoney(shipmentAmount), linkSource, nowIso(),
    ...PAYOUT_SHIPMENT_FIELDS.map((f) => payoutShipmentValue(row, f)));
  return info.changes > 0;
}
function syncStoredPayoutLinks() {
  const rows = db.prepare(`SELECT * FROM company_paid_shipments
    WHERE payout_id IS NOT NULL AND code NOT IN
      (SELECT code FROM payout_shipments WHERE payout_id = company_paid_shipments.payout_id)`).all();
  let added = 0;
  for (const row of rows) if (insertPayoutShipment(row.payout_id, row, row.amount, 'stored_link')) added++;
  return added;
}
function payoutLinkedTotal(payoutId) {
  const row = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total FROM payout_shipments WHERE payout_id = ?').get(payoutId);
  return { count: row.n, total: roundMoney(row.total) };
}
// مرشحو إعادة البناء: سجلات مدفوعة محفوظة غير مرتبطة بسحب، أو شحنات
// شركة مدفوعة لم تدخل سجل المدفوعة أصلًا. لا يُربط شيء بالتخمين: يلزم
// تطابق مبلغ السحب، أو تطابق عدد الشحنات المكتوب في مرجعه وتاريخ الكشف.
function payoutReconstructionCandidates() {
  const byCode = new Map();
  const stored = db.prepare(`SELECT *, amount AS shipment_amount FROM company_paid_shipments
    WHERE payout_id IS NULL AND code NOT IN (SELECT code FROM payout_shipments)`).all();
  for (const row of stored) byCode.set(row.code, { ...row, candidate_source: 'company_paid_shipments' });
  const company = db.prepare(`SELECT cs.*, cs.customer_due AS amount, cs.customer_due AS shipment_amount,
      date(cs.updated_at, '+1 hour') AS detected_date, cs.updated_at AS created_at
    FROM company_shipments cs
    WHERE cs.paid_to_customer = 1 AND cs.customer_due IS NOT NULL
      AND cs.code NOT IN (SELECT code FROM company_paid_shipments)
      AND cs.code NOT IN (SELECT code FROM payout_shipments)`).all();
  for (const row of company) if (!byCode.has(row.code)) byCode.set(row.code, { ...row, candidate_source: 'company_shipments' });
  return [...byCode.values()].sort((a, b) =>
    String(a.detected_date || '').localeCompare(String(b.detected_date || ''))
    || String(a.created_at || '').localeCompare(String(b.created_at || ''))
    || String(a.code).localeCompare(String(b.code)));
}
let payoutReconstructionSignature = '';
function reconstructPayoutLinks() {
  syncStoredPayoutLinks();
  const payouts = db.prepare('SELECT * FROM payouts ORDER BY payout_date, id').all()
    .map((x) => ({ ...x, linked: payoutLinkedTotal(x.id) }))
    .filter((x) => Math.abs(roundMoney(x.amount - x.linked.total)) > 0.005);
  if (!payouts.length) return 0;
  const candidates = payoutReconstructionCandidates();
  const signature = [payouts.map((x) => `${x.id}:${x.linked.count}:${x.linked.total}`).join(','),
    candidates.length, candidates.at(-1)?.code || '', candidates.at(-1)?.created_at || ''].join('|');
  if (signature === payoutReconstructionSignature) return 0;
  payoutReconstructionSignature = signature;
  const pool = [...candidates];
  let linked = 0;
  for (const payout of payouts) {
    const remaining = roundMoney(payout.amount - payout.linked.total);
    if (remaining <= 0) continue;
    const refCount = Number(String(payout.reference || '').match(/(\d+)\s*شحنة/)?.[1] || 0);
    const wantedCount = refCount > payout.linked.count ? refCount - payout.linked.count : 0;
    let chosen = null;
    // نافذة متصلة بتاريخ كشف لا يتجاوز تاريخ السحب، مجموعها مبلغه بالضبط
    for (let start = 0; start < pool.length && !chosen; start++) {
      let total = 0;
      for (let end = start; end < pool.length; end++) {
        const row = pool[end];
        if (String(row.detected_date || '') > payout.payout_date) break;
        total = roundMoney(total + (Number(row.amount) || 0));
        const count = end - start + 1;
        if (Math.abs(total - remaining) <= 0.005 && (!wantedCount || count === wantedCount)) {
          chosen = pool.slice(start, end + 1); break;
        }
        if (wantedCount && count >= wantedCount) break;
        if (!wantedCount && count >= 500) break;
      }
    }
    // أو كل مكشوفات تاريخ السحب نفسه إن طابقت عدد مرجعه (34 شحنة مثلًا)،
    // ويُعرض فرق المبلغ بصدق إن تغيّر مستحق شحنة بعد السحب
    if (!chosen && wantedCount) {
      const sameDay = pool.filter((r) => r.detected_date === payout.payout_date);
      if (sameDay.length === wantedCount) chosen = sameDay;
    }
    if (!chosen?.length) continue;
    for (const row of chosen) {
      if (insertPayoutShipment(payout.id, row, row.amount, 'reconstructed')) linked++;
      if (row.candidate_source === 'company_paid_shipments') {
        db.prepare('UPDATE company_paid_shipments SET payout_id = ? WHERE code = ? AND payout_id IS NULL')
          .run(payout.id, row.code);
      } else {
        const cols = ['code', 'amount', 'payout_id', 'detected_date', 'created_at', ...PAYOUT_SHIPMENT_FIELDS];
        db.prepare(`INSERT OR IGNORE INTO company_paid_shipments(${cols.join(', ')})
          VALUES(${cols.map(() => '?').join(',')})`).run(row.code, roundMoney(row.amount), payout.id,
          row.detected_date || payout.payout_date, nowIso(),
          ...PAYOUT_SHIPMENT_FIELDS.map((f) => payoutShipmentValue(row, f)));
      }
      pool.splice(pool.indexOf(row), 1);
    }
  }
  if (linked) payoutReconstructionSignature = '';
  return linked;
}
// سحب يدوي مستقبلي: تُخصّص أقدم طلبيات مسلّمة/مرتجعة غير مخصصة أولًا
// حتى مبلغه، والشحنة الأخيرة قد تُقسّم بين سحبين بمبلغ مخصص صريح.
function allocateManualPayoutShipments(payout) {
  if (!payout || payout.source === 'company') return 0;
  let remaining = roundMoney(payout.amount - payoutLinkedTotal(payout.id).total);
  if (remaining <= 0) return 0;
  const until = payout.period_to || payout.payout_date;
  const rows = db.prepare(`SELECT cs.*, cs.customer_due AS shipment_amount,
      COALESCE((SELECT SUM(ps.amount) FROM payout_shipments ps WHERE ps.code = cs.code), 0) AS allocated
    FROM company_shipments cs
    WHERE cs.status_code IN ('DTR','RTRN','RTS','RCV','OTR') AND cs.customer_due IS NOT NULL
      AND date(COALESCE(cs.delivered_or_returned_date, cs.company_created_at)) <= date(?)
      AND cs.code NOT IN (SELECT code FROM company_paid_shipments WHERE payout_id IS NOT NULL AND payout_id <> ?)
    ORDER BY date(COALESCE(cs.delivered_or_returned_date, cs.company_created_at)), cs.code`).all(until, payout.id);
  let added = 0;
  for (const row of rows) {
    if (remaining <= 0.005) break;
    const unallocated = roundMoney((Number(row.customer_due) || 0) - (Number(row.allocated) || 0));
    if (Math.abs(unallocated) <= 0.005) continue;
    let take = 0;
    if (unallocated > 0) take = Math.min(unallocated, remaining);
    else if (remaining + unallocated >= 0) take = unallocated;
    else continue;
    if (insertPayoutShipment(payout.id, row, take, 'manual_allocation')) added++;
    else {
      // نفس الشحنة خُصّص جزء منها لهذا السحب من قبل: زد الجزء لا صفًا مكررًا
      const upd = db.prepare('UPDATE payout_shipments SET amount = ROUND(amount + ?, 2) WHERE payout_id = ? AND code = ?')
        .run(take, payout.id, row.code);
      if (upd.changes) added++;
    }
    remaining = roundMoney(remaining - take);
  }
  return added;
}
function ensurePayoutLinks() {
  backfillPayoutShipmentDetails();
  reconstructPayoutLinks();
}
function payoutDetails(id) {
  ensurePayoutLinks();
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(id);
  if (!payout) return null;
  const stored = db.prepare(`SELECT * FROM payout_shipments WHERE payout_id = ?
    ORDER BY CASE WHEN status_code = 'DTR' THEN 0
      WHEN status_code IN ('RTRN','RTS','RCV','OTR') THEN 1 ELSE 2 END, code`).all(id);
  const linkedOrders = ordersForLink();
  const orderById = new Map(linkedOrders.map((o) => [o.id, o]));
  const shipments = enrichCompanyShipments(listCatalog(db), stored, linkedOrders).map((row) => {
    const order = orderById.get(row.order_id) || null;
    return { ...row,
      recipient_name: row.recipient_name || order?.customer_name || '',
      recipient_mobile: row.recipient_mobile || order?.phone || '',
      recipient_zone: row.recipient_zone || order?.wilaya || '',
      recipient_subzone: row.recipient_subzone || order?.commune || '',
      sheet_product_name: row.sheet_product_name || order?.product || '',
      order_product: order?.product || '',
    };
  });
  const sources = [...new Set(shipments.map((x) => x.link_source).filter(Boolean))];
  const allocatedTotal = roundMoney(shipments.reduce((a, x) => a + (Number(x.amount) || 0), 0));
  return { payout, shipments, linkSummary: {
    sources, sourceLabels: sources.map((x) => PAYOUT_LINK_SOURCES[x] || x),
    reconstructed: sources.includes('reconstructed') || sources.includes('manual_allocation'),
    allocatedTotal, difference: roundMoney(payout.amount - allocatedTotal),
    complete: Math.abs(roundMoney(payout.amount - allocatedTotal)) <= 0.005,
  } };
}
function ensureCompanyPayoutPending() {
  db.exec(`CREATE TABLE IF NOT EXISTS company_payout_pending (
    code TEXT PRIMARY KEY, payload_json TEXT NOT NULL DEFAULT '{}', detected_at TEXT NOT NULL)`);
}
function recordDetectedCompanyPayout(candidates) {
  ensureCompanyPayoutPending();
  const dueOf = (c) => {
    const v = c.customer_due ?? c.due_amount ?? c.amount;
    return v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
  };
  const fresh = (candidates || []).filter((c) => c.code && dueOf(c) !== null
    && !db.prepare('SELECT code FROM company_paid_shipments WHERE code = ?').get(c.code));
  if (!fresh.length) return null;
  const amount = Math.round(fresh.reduce((a, c) => a + dueOf(c), 0) * 100) / 100;
  // مجموع غير موجب (مرتجعات وحدها): تبقى معلّقة لتقاصّ مع دفعة قادمة
  if (amount <= 0) return null;
  const today = algiersToday();
  let payoutId = null;
  db.exec('BEGIN');
  try {
    const info = db.prepare(`INSERT INTO payouts(amount, payout_date, period, period_from, period_to, reference, note, created_by, source, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(amount, today, 'all', null, null,
      `${fresh.length} شحنة مدفوعة`, 'كُشف تلقائيًا من paidToCustomer في بيانات شركة التوصيل',
      'شركة التوصيل', 'company', nowIso());
    payoutId = Number(info.lastInsertRowid);
    const cols = ['code', 'amount', 'payout_id', 'detected_date', 'created_at', ...PAYOUT_SHIPMENT_FIELDS];
    const ins = db.prepare(`INSERT OR IGNORE INTO company_paid_shipments(${cols.join(', ')})
      VALUES(${cols.map(() => '?').join(',')})`);
    for (const c of fresh) {
      ins.run(c.code, dueOf(c), payoutId, today, nowIso(),
        ...PAYOUT_SHIPMENT_FIELDS.map((f) => payoutShipmentValue(c, f)));
      insertPayoutShipment(payoutId, { ...c, customer_due: dueOf(c) }, dueOf(c), 'original_company');
      db.prepare('DELETE FROM company_payout_pending WHERE code=?').run(c.code);
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId);
  if (payout) notifyEvent({ type: 'payout', amount, title: 'دفعة مالية جديدة', body: `وصلت دفعة ${amount} من شركة التوصيل · رقم الدفعة #${payout.id}`, url: '/payouts', tag: `payout-${payout.id}`, entity: 'payout', entityId: payout.id, dedupeKey: `payout:${payout.id}` });
  return payout;
}
function processPendingCompanyPayouts() {
  ensureCompanyPayoutPending();
  const rows = db.prepare('SELECT payload_json FROM company_payout_pending ORDER BY detected_at, code').all();
  if (!rows.length) return null;
  const candidates = rows.map((r) => { try { return JSON.parse(r.payload_json); } catch { return null; } })
    .filter(Boolean)
    .map((c) => {
      // مستحق أحدث من الشركة إن وصل بعد الرصد (تفاصيل/قائمة لاحقة)
      const stored = db.prepare('SELECT customer_due FROM company_shipments WHERE code=?').get(c.code);
      return stored?.customer_due !== null && stored?.customer_due !== undefined
        ? { ...c, customer_due: stored.customer_due } : c;
    });
  return recordDetectedCompanyPayout(candidates);
}
function detectStoredCompanyPayoutOnce() {
  if (getSetting(db, 'companyPayoutBackfill20261220')) return null;
  setSetting(db, 'companyPayoutBackfill20261220', nowIso());
  // updated_at بصيغة ISO UTC والجزائر UTC+1 بلا توقيت صيفي
  const rows = db.prepare(`SELECT code, customer_due AS amount, ${PAYOUT_SHIPMENT_FIELDS.join(', ')}
    FROM company_shipments
    WHERE paid_to_customer = 1 AND date(updated_at, '+1 hour') = ?
    AND code NOT IN (SELECT code FROM company_paid_shipments)`).all(algiersToday());
  return recordDetectedCompanyPayout(rows);
}

// بنود اقتطاعات الشركة كما هي في نوع Shipment بالوثائق: القائمة والتفاصيل
// تطلبانها كلها، لكن شحنة موجودة قبل إصلاح الحفظ قد تكون بنودها فارغة،
// أو ترجع القائمة بلا بنود وتصل في التفاصيل فقط. نحفظ ما يصل من التفاصيل
// ولا نمسح بندًا محفوظًا بقيمة فارغة من قائمة لاحقة.
const COMPANY_FEE_FIELDS = [
  ['price', 'price'], ['amount', 'amount'], ['total_amount', 'totalAmount'],
  ['delivery_fees', 'deliveryFees'], ['extra_weight_fees', 'extraWeightFees'],
  ['collection_fees', 'collectionFees'], ['collected_fees', 'collectedFees'],
  ['delivered_amount', 'deliveredAmount'], ['collected_amount', 'collectedAmount'],
  ['customer_due', 'customerDue'], ['pending_collection_amount', 'pendingCollectionAmount'],
  ['return_fees', 'returnFees'], ['returning_due_fees', 'returningDueFees'],
  ['returned_value', 'returnedValue'], ['all_due_fees', 'allDueFees'],
  ['post_fees', 'postFees'], ['tax', 'tax'], ['delivery_commission', 'deliveryCommission'],
];
function saveCompanyShipmentFees(code, detail) {
  if (!code || !detail) return false;
  const sets = COMPANY_FEE_FIELDS.map(([col]) => `${col}=COALESCE(?, ${col})`).join(', ');
  const values = COMPANY_FEE_FIELDS.map(([, field]) => detail[field] ?? null);
  const info = db.prepare(`UPDATE company_shipments SET ${sets},
    price_type_code=CASE WHEN ? <> '' THEN ? ELSE price_type_code END,
    company_fees_checked_at=?, company_fees_checked_status=COALESCE(NULLIF(?, ''), status_code)
    WHERE code=?`).run(...values, detail.priceType?.code || '', detail.priceType?.code || '',
    nowIso(), detail.status?.code || '', code);
  // لقطة طرد السحب إن وُجدت: املأ بنودها الفارغة من نفس التفاصيل
  const paidSets = COMPANY_FEE_FIELDS
    .filter(([col]) => !['pending_collection_amount', 'customer_due'].includes(col))
    .map(([col]) => `${col}=COALESCE(${col}, ?)`).join(', ');
  const paidValues = COMPANY_FEE_FIELDS
    .filter(([col]) => !['pending_collection_amount', 'customer_due'].includes(col))
    .map(([, field]) => detail[field] ?? null);
  db.prepare(`UPDATE company_paid_shipments SET ${paidSets},
    price_type_code=CASE WHEN price_type_code = '' THEN ? ELSE price_type_code END
    WHERE code=?`).run(...paidValues, detail.priceType?.code || '', code);
  return info.changes > 0;
}

// جلب شركة التوصيل كل 5 دقائق حرفيًا، لا كل ساعة: البيانات الجديدة
// تصل وحدها دون رفراش، والاستحقاق يحرس تعدد الحسابات المفتوحة.
const COMPANY_SYNC_INTERVAL_MS = 5 * 60 * 1000;
let companySyncRunning = false;
function companySyncDue() {
  const last = getSetting(db, 'companyShipmentsLastSyncAt');
  return !last || Date.now() - Date.parse(last) >= COMPANY_SYNC_INTERVAL_MS;
}
function applyCompanyWebhookNotes() {
  const rows = db.prepare('SELECT * FROM company_webhook_notes').all();
  let applied = 0;
  for (const row of rows) {
    for (const table of ['company_shipments', 'shipments']) {
      const r = db.prepare(`UPDATE ${table} SET
        company_notes=CASE WHEN ? <> '' THEN ? ELSE company_notes END,
        cancellation_reason_id=COALESCE(?, cancellation_reason_id)
        WHERE code=?`).run(row.company_notes || '', row.company_notes || '',
        row.cancellation_reason_id ?? null, row.code);
      applied += r.changes || 0;
    }
  }
  return applied;
}

async function syncCompanyShipments(actor = 'auto', { dueOnly = false, collectCodes = false, yieldLock = null, lockHooks = null } = {}) {
  if (companySyncRunning) return { skipped: true, reason: 'running' };
  if (dueOnly && !companySyncDue()) {
    return { skipped: true, reason: 'not-due', lastSyncAt: getSetting(db, 'companyShipmentsLastSyncAt') || null };
  }
  const client = deliveryClient();
  if (!client.configured) return { skipped: true, reason: 'not-configured' };
  companySyncRunning = true;
  let checked = 0, changed = 0, imported = 0, pagesFetched = 0, remoteTotal = 0, remoteLastPage = 0, syncComplete = false;
  const seenCodes = new Set(); const statusCounts = {};
  const paidTransitions = [];
  const catalog = listCatalog(db);
  const ordersForLinkRows = ordersForLink();
  try {
    // v370: الجلب الخارجي كله بلا قفل قاعدة البيانات (lockHooks)،
    // فلا يقف تحديث الشيت ولا الواجهة خلف شركة التوصيل، والكتابة
    // وحدها تحت القفل. الصفحات تُجلب بالتوازي بعد معرفة آخر صفحة
    // من الصفحة الأولى، والتفاصيل بالتوازي كذلك، فزمن التحديث زمن
    // أبطأ طلب لا مجموع كل الطلبات متتابعة كما كان.
    const externalPhase = async (fn) => {
      if (!lockHooks) { await yieldLock?.(); return fn(); }
      lockHooks.release();
      try { return await fn(); } finally { await lockHooks.reacquire(); }
    };
    const mapParallel = async (items, limit, fn) => {
      const out = new Array(items.length); let next = 0;
      await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
      }));
      return out;
    };
    const fetchedPages = await externalPhase(async () => {
      const first = await client.listShipments(1, 100);
      if (!first || !Array.isArray(first.data)) {
        throw httpError(502, 'رد شركة التوصيل بلا قائمة شحنات صالحة');
      }
      const pages = [first];
      const lastPage = Number(first?.paginatorInfo?.lastPage) || 0;
      if (lastPage > 10000) throw httpError(502, 'عدد صفحات شركة التوصيل غير معقول، أُوقف السحب حمايةً');
      if (lastPage > 1) {
        const rest = await mapParallel(
          Array.from({ length: lastPage - 1 }, (_, i) => i + 2), 4,
          async (page) => {
            const remote = await client.listShipments(page, 100);
            if (!remote || !Array.isArray(remote.data)) {
              throw httpError(502, 'رد شركة التوصيل بلا قائمة شحنات صالحة');
            }
            return remote;
          });
        pages.push(...rest);
      } else if (!first?.paginatorInfo && first.data.length >= 100) {
        for (let page = 2; ; page++) {
          if (page > 10000) throw httpError(502, 'عدد صفحات شركة التوصيل غير معقول، أُوقف السحب حمايةً');
          const remote = await client.listShipments(page, 100);
          if (!remote || !Array.isArray(remote.data)) {
            throw httpError(502, 'رد شركة التوصيل بلا قائمة شحنات صالحة');
          }
          pages.push(remote);
          if (remote.data.length < 100) break;
        }
      }
      return pages;
    });
    // v436: الربط والموجود والمحذوف تُحمَّل مرة واحدة للدفعة كلها؛
    // إثراء كل شحنة وحدها كان يعيد بناء خرائط كل الطلبيات لكل شحنة.
    const existingCompanyByCode = new Map(db.prepare(
      'SELECT code, raw_json, paid_to_customer, sku, sheet_product_name, status_code, company_updated_at, delivery_date, company_notes FROM company_shipments')
      .all().map((row) => [row.code, row]));
    let deletedCompanyCodes = new Set();
    try {
      deletedCompanyCodes = new Set(db.prepare('SELECT code FROM deleted_company_shipments')
        .all().map((row) => row.code));
    } catch { /* جدول الشواهد يُنشأ عند الإقلاع */ }
    const rawJsonByCode = new Map();
    const linkedByCode = new Map();
    {
      const inputs = [];
      const seenInput = new Set();
      for (const page of fetchedPages) for (const r of page?.data || []) {
        if (!r.code || seenInput.has(r.code)) continue;
        seenInput.add(r.code);
        const rawJson = JSON.stringify(r);
        rawJsonByCode.set(r.code, rawJson);
        const existingCompany = existingCompanyByCode.get(r.code);
        inputs.push({
          code: r.code, ref_number: r.refNumber || '', description: r.description || '',
          sku: extractShipmentSkus(r)[0] || existingCompany?.sku || '',
          sheet_product_name: existingCompany?.sheet_product_name || '', raw_json: rawJson,
        });
      }
      for (const linked of enrichCompanyShipments(catalog, inputs, ordersForLinkRows))
        linkedByCode.set(linked.code, linked);
    }
    // كل الصفحات حرفيًا بلا سقف 50: نتبع hasMorePages/lastPage حتى
    // آخر شحنة، بكل الحالات مسلمة ومرتجعة وقيد توصيل ومرفوضة.
    for (const remote of fetchedPages) {
      pagesFetched++;
      const seenBeforePage = seenCodes.size;
      remoteTotal = Number(remote?.paginatorInfo?.total) || remoteTotal;
      remoteLastPage = Number(remote?.paginatorInfo?.lastPage) || remoteLastPage;
      for (const r of remote?.data || []) {
        if (!r.code || seenCodes.has(r.code)) continue;
        seenCodes.add(r.code);
        // v364: شحنة حُذفت من الشركة بزر الحذف لا تعود بالمزامنة أبدًا
        if (deletedCompanyCodes.has(r.code)) continue;
        checked++;
        const statusCode = r.status?.code || '';
        statusCounts[statusCode] = (statusCounts[statusCode] || 0) + 1;
        // لا إعادة كتابة لشحنة لم يتغير أي حقل فيها (raw_json يلخّصها كلها)
        const rawJson = rawJsonByCode.get(r.code) || JSON.stringify(r);
        const existingCompany = existingCompanyByCode.get(r.code);
        // الربط بالمعرف في الكواليس: من رد الشركة إن وُجد، وإلا من طلبية
        // المنصة التي رفعت الشحنة؛ المعروض لاحقًا اسم منتج الشيت فقط.
        const linked = linkedByCode.get(r.code) || { sku: '', sheet_product_name: '' };
        if (existingCompany && !existingCompany.paid_to_customer && r.paidToCustomer) {
          const candidate = {
            code: r.code, due_amount: r.customerDue ?? null,
            status_code: r.status?.code || '', status_name: r.status?.name || '',
            ref_number: r.refNumber || '', price: r.price ?? null,
            total_amount: r.totalAmount ?? null, delivery_fees: r.deliveryFees ?? null,
            delivered_amount: r.deliveredAmount ?? null,
            collected_amount: r.collectedAmount ?? null, return_fees: r.returnFees ?? null,
            attempts: r.attempts ?? null,
            delivered_or_returned_date: r.deliveredOrReturnedDate || null,
            recipient_name: r.recipientName || '', recipient_mobile: r.recipientMobile || '',
            recipient_zone: r.recipientZone?.name || '',
            recipient_subzone: r.recipientSubzone?.name || '',
            service_name: r.service?.name || '', description: r.description || '',
            sku: linked.sku || '', sheet_product_name: linked.sheet_product_name || '',
            company_created_at: r.createdAt || null, company_notes: '',
            cancellation_reason_id: r.cancellationReasonId ?? null,
            company_amount: r.amount ?? null, extra_weight_fees: r.extraWeightFees ?? null,
            collection_fees: r.collectionFees ?? null, collected_fees: r.collectedFees ?? null,
            all_due_fees: r.allDueFees ?? null, returning_due_fees: r.returningDueFees ?? null,
            returned_value: r.returnedValue ?? null, post_fees: r.postFees ?? null,
            tax: r.tax ?? null, delivery_commission: r.deliveryCommission ?? null,
            customer_due: r.customerDue ?? null,
          };
          paidTransitions.push(candidate);
          // حفظ دائم لحظة الرصد: فشل صفحة لاحقة لا يضيّع السحب
          ensureCompanyPayoutPending();
          db.prepare(`INSERT OR IGNORE INTO company_payout_pending(code, payload_json, detected_at)
            VALUES(?,?,?)`).run(r.code, JSON.stringify(candidate), nowIso());
        }
        if (existingCompany?.raw_json !== rawJson) {
          changed++;
          db.prepare(`INSERT INTO company_shipments(code, ref_number, status_code, status_name, price, total_amount, delivery_fees, delivered_amount, collected_amount, collected, paid_to_customer, delivered_or_returned_date, tracking_url, company_created_at, recipient_name, recipient_mobile, recipient_address, recipient_zone, recipient_subzone, service_name, customer_due, pending_collection_amount, return_fees, all_due_fees, collected_fees, attempts, description, sku, sheet_product_name, company_notes, amount, extra_weight_fees, collection_fees, returning_due_fees, returned_value, post_fees, tax, delivery_commission, price_type_code, company_updated_at, delivery_date, raw_json, updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET ref_number=CASE WHEN excluded.ref_number <> '' THEN excluded.ref_number ELSE company_shipments.ref_number END, status_code=CASE WHEN excluded.status_code <> '' THEN excluded.status_code ELSE company_shipments.status_code END, status_name=CASE WHEN excluded.status_name <> '' THEN excluded.status_name ELSE company_shipments.status_name END, price=COALESCE(excluded.price, company_shipments.price), total_amount=COALESCE(excluded.total_amount, company_shipments.total_amount), delivery_fees=COALESCE(excluded.delivery_fees, company_shipments.delivery_fees), delivered_amount=COALESCE(excluded.delivered_amount, company_shipments.delivered_amount), collected_amount=COALESCE(excluded.collected_amount, company_shipments.collected_amount), collected=excluded.collected, paid_to_customer=excluded.paid_to_customer, delivered_or_returned_date=COALESCE(excluded.delivered_or_returned_date, company_shipments.delivered_or_returned_date), tracking_url=CASE WHEN excluded.tracking_url <> '' THEN excluded.tracking_url ELSE company_shipments.tracking_url END, company_created_at=COALESCE(excluded.company_created_at, company_shipments.company_created_at), recipient_name=CASE WHEN excluded.recipient_name <> '' THEN excluded.recipient_name ELSE company_shipments.recipient_name END, recipient_mobile=CASE WHEN excluded.recipient_mobile <> '' THEN excluded.recipient_mobile ELSE company_shipments.recipient_mobile END, recipient_address=CASE WHEN excluded.recipient_address <> '' THEN excluded.recipient_address ELSE company_shipments.recipient_address END, recipient_zone=CASE WHEN excluded.recipient_zone <> '' THEN excluded.recipient_zone ELSE company_shipments.recipient_zone END, recipient_subzone=CASE WHEN excluded.recipient_subzone <> '' THEN excluded.recipient_subzone ELSE company_shipments.recipient_subzone END, service_name=CASE WHEN excluded.service_name <> '' THEN excluded.service_name ELSE company_shipments.service_name END, customer_due=COALESCE(excluded.customer_due, company_shipments.customer_due), pending_collection_amount=COALESCE(excluded.pending_collection_amount, company_shipments.pending_collection_amount), return_fees=COALESCE(excluded.return_fees, company_shipments.return_fees), all_due_fees=COALESCE(excluded.all_due_fees, company_shipments.all_due_fees), collected_fees=COALESCE(excluded.collected_fees, company_shipments.collected_fees), attempts=COALESCE(excluded.attempts, company_shipments.attempts), description=CASE WHEN excluded.description <> '' THEN excluded.description ELSE company_shipments.description END, amount=COALESCE(excluded.amount, company_shipments.amount), extra_weight_fees=COALESCE(excluded.extra_weight_fees, company_shipments.extra_weight_fees), collection_fees=COALESCE(excluded.collection_fees, company_shipments.collection_fees), returning_due_fees=COALESCE(excluded.returning_due_fees, company_shipments.returning_due_fees), returned_value=COALESCE(excluded.returned_value, company_shipments.returned_value), post_fees=COALESCE(excluded.post_fees, company_shipments.post_fees), tax=COALESCE(excluded.tax, company_shipments.tax), delivery_commission=COALESCE(excluded.delivery_commission, company_shipments.delivery_commission), price_type_code=CASE WHEN excluded.price_type_code <> '' THEN excluded.price_type_code ELSE company_shipments.price_type_code END, company_notes=CASE WHEN excluded.company_notes <> '' THEN excluded.company_notes ELSE company_shipments.company_notes END, company_updated_at=COALESCE(excluded.company_updated_at, company_shipments.company_updated_at), delivery_date=COALESCE(excluded.delivery_date, company_shipments.delivery_date), sku=CASE WHEN excluded.sku <> '' THEN excluded.sku ELSE company_shipments.sku END, sheet_product_name=CASE WHEN excluded.sheet_product_name <> '' THEN excluded.sheet_product_name ELSE company_shipments.sheet_product_name END, raw_json=excluded.raw_json, updated_at=excluded.updated_at`)
            .run(r.code, r.refNumber || '', r.status?.code || '', r.status?.name || '', r.price ?? null, r.totalAmount ?? null, r.deliveryFees ?? null, r.deliveredAmount ?? null, r.collectedAmount ?? null, r.collected ? 1 : 0, r.paidToCustomer ? 1 : 0, r.deliveredOrReturnedDate || null, safeTrackingUrl(r.trackingUrl), r.createdAt || null, r.recipientName || '', r.recipientMobile || '', r.recipientAddress || '', r.recipientZone?.name || '', r.recipientSubzone?.name || '', r.service?.name || '', r.customerDue ?? null, r.pendingCollectionAmount ?? null, r.returnFees ?? null, r.allDueFees ?? null, r.collectedFees ?? null, r.attempts ?? null, r.description || '', linked.sku || '', linked.sheet_product_name || '', '', r.amount ?? null, r.extraWeightFees ?? null, r.collectionFees ?? null, r.returningDueFees ?? null, r.returnedValue ?? null, r.postFees ?? null, r.tax ?? null, r.deliveryCommission ?? null, r.priceType?.code || '', r.updatedAt || null, r.deliveryDate || null, rawJson, nowIso());
        }
        if (existingCompany && r.status?.code && existingCompany.status_code !== r.status.code) {
          // كل حالة من الشركة متزامنة مع المنصة وتيليغرام بخاصيتها.
          // المفتاح بالانتقال ووقت تحديث الشركة: دورة تعذر→خارجة→
          // تعذر تُشعِر كل مرة، وإعادة نفس المزامنة لا تُشعِر ثانية.
          const ev = carrierStatusEvent(r.status.code, r.status?.name);
          const ordId = Number(/^ORD-(\d+)$/.exec(r.refNumber || '')?.[1] || 0) || null;
          const waEvent = whatsappEventForCarrierStatus(r.status.code, `${r.status?.name || ''} ${r.notes || ''} ${r.adminNotes || ''}`);
          if (waEvent) queueCustomerWhatsApp(waEvent, { orderId: ordId,
            phone: r.recipientMobile || '', name: r.recipientName || '',
            tracking: r.code, extra: r.recipientZone?.name || '',
            dedupeKey: `${waEvent}:${r.code}` });
          if (ev) notifyEvent({
            type: ev.type, telegramFeature: ev.feature, title: ev.title,
            body: `${ordId ? 'طلبية #' + ordId + ' · ' : ''}${r.code}: ${SHIPMENT_STATUS_AR[existingCompany.status_code] || existingCompany.status_code || '—'} ← ${ev.name} (${ev.code})${r.recipientName ? ' — ' + r.recipientName : ''}${r.recipientZone?.name ? ' · ' + r.recipientZone.name + (r.recipientSubzone?.name ? ' / ' + r.recipientSubzone.name : '') : ''}${r.attempts != null ? ' · محاولات الاتصال: ' + r.attempts : ''}${r.branch?.name ? ' · الفرع: ' + r.branch.name : ''}`,
            url: '/shipments', tag: `shipment-${r.code}-${ev.code}`,
            entity: ordId ? 'order' : 'shipment', entityId: ordId || r.code,
            dedupeKey: `carrier:${r.code}:${existingCompany.status_code || ''}->${ev.code}:${r.updatedAt || ''}`,
            roles: ['admin', 'confirmation'],
          });
        }
        if (existingCompany?.raw_json === rawJson
            && ((!existingCompany.company_updated_at && r.updatedAt)
              || (!existingCompany.delivery_date && r.deliveryDate))) {
          db.prepare(`UPDATE company_shipments SET
            company_updated_at=COALESCE(company_updated_at, ?),
            delivery_date=COALESCE(delivery_date, ?) WHERE code=?`)
            .run(r.updatedAt || null, r.deliveryDate || null, r.code);
        }
        if (existingCompany?.raw_json === rawJson
            && ((linked.sku && !existingCompany.sku)
              || (linked.sheet_product_name && !existingCompany.sheet_product_name))) {
          changed++;
          db.prepare(`UPDATE company_shipments SET
            sku=CASE WHEN ? <> '' THEN ? ELSE sku END,
            sheet_product_name=CASE WHEN ? <> '' THEN ? ELSE sheet_product_name END
            WHERE code=?`).run(linked.sku || '', linked.sku || '',
            linked.sheet_product_name || '', linked.sheet_product_name || '', r.code);
        }
        // ربط شحنة المنصة بطلبيتها عبر refNumber وتحديث حالتها من نفس الجلب
        const m = /^ORD-(\d+)$/.exec(r.refNumber || '');
        let order = m ? db.prepare('SELECT id FROM orders WHERE id = ?').get(Number(m[1])) : null;
        if (!order) {
          // الربط بكود التتبع N704xxxx: شحنة المنصة المحفوظة بهذا الكود
          // عند الرفع ومعرف SKU عليها، حتى إن انكسر المرجع في الجلب.
          const byCode = db.prepare('SELECT * FROM shipments WHERE code = ?').get(r.code);
          if (byCode) {
            if ((linked.sku && !byCode.sku)
              || (linked.sheet_product_name && !byCode.sheet_product_name)) {
              db.prepare(`UPDATE shipments SET
                sku=CASE WHEN ? <> '' THEN ? ELSE sku END,
                sheet_product_name=CASE WHEN ? <> '' THEN ? ELSE sheet_product_name END
                WHERE id=?`).run(linked.sku || '', linked.sku || '',
                linked.sheet_product_name || '', linked.sheet_product_name || '', byCode.id);
            }
            if (r.status?.code) updateShipmentStatus(byCode, {
              statusCode: r.status.code, statusName: r.status.name,
              deliveredAmount: r.deliveredAmount, collectedAmount: r.collectedAmount,
              paidToCustomer: r.paidToCustomer, trackingUrl: r.trackingUrl,
              branchName: r.branch?.name || '', originBranchName: r.originBranch?.name || '',
              attempts: r.attempts ?? null, notes: '',
            }, 'delivery', actor);
            markOrderUploaded(byCode.order_id, r.createdAt, actor, r.code);
          }
          continue;
        }
        const existing = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(order.id);
        if (existing && existing.code && existing.code !== r.code) {
          // شحنة شركة ثانية لنفس الطلبية: لا تُدمج حالتها على الأولى
          console.warn('شحنة شركة ثانية لطلبية واحدة، لم تُدمج:', order.id, existing.code, r.code);
          markOrderUploaded(order.id, r.createdAt, actor, r.code);
          continue;
        }
        if (!existing) {
          db.prepare(`INSERT INTO shipments(order_id, code, ref_number, status_code, status_name,
            delivered_amount, collected_amount, paid_to_customer, tracking_url, sku, sheet_product_name, raw_json, created_at, updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(order.id, r.code, r.refNumber, r.status?.code || '',
            r.status?.name || '', r.deliveredAmount ?? null, r.collectedAmount ?? null,
            r.paidToCustomer ? 1 : 0, safeTrackingUrl(r.trackingUrl), linked.sku || '',
            linked.sheet_product_name || '', rawJson, nowIso(), nowIso());
          imported++;
        } else {
          if ((linked.sku && !existing.sku)
              || (linked.sheet_product_name && !existing.sheet_product_name)) {
            db.prepare(`UPDATE shipments SET
              sku=CASE WHEN ? <> '' THEN ? ELSE sku END,
              sheet_product_name=CASE WHEN ? <> '' THEN ? ELSE sheet_product_name END
              WHERE id=?`).run(linked.sku || '', linked.sku || '',
              linked.sheet_product_name || '', linked.sheet_product_name || '', existing.id);
          }
          if (r.status?.code) updateShipmentStatus(existing, {
            statusCode: r.status.code, statusName: r.status.name,
            deliveredAmount: r.deliveredAmount, collectedAmount: r.collectedAmount,
            paidToCustomer: r.paidToCustomer, trackingUrl: r.trackingUrl,
            branchName: r.branch?.name || '', originBranchName: r.originBranch?.name || '',
            attempts: r.attempts ?? null, notes: '',
          }, 'delivery', actor);
        }
        markOrderUploaded(order.id, r.createdAt, actor, r.code);
      }
      const info = remote?.paginatorInfo;
      const hasMore = info ? (info.hasMorePages ?? (Number(info.currentPage) < Number(info.lastPage)))
        : (remote?.data || []).length >= 100;
      if (!hasMore) { syncComplete = true; break; }
      if (!(remote?.data || []).length) break;
      if (seenCodes.size === seenBeforePage) break; // صفحة مكررة بلا جديد
    }
    // حسم محاولات الرفع الغامضة: مرجع موجود عند الشركة = أُنشئت،
    // وسحب مكتمل بلا مرجع = لم تُنشأ فيُسمح بالرفع من جديد.
    ensureShipmentAttempts();
    for (const a of db.prepare('SELECT * FROM shipment_attempts').all()) {
      const found = db.prepare('SELECT code, company_created_at FROM company_shipments WHERE ref_number=?').get(a.ref_number);
      if (found) {
        markOrderUploaded(a.order_id, found.company_created_at, actor, found.code);
        db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(a.order_id);
      } else if (syncComplete && a.company !== 'almayar' && (a.state === 'ambiguous'
          || Date.parse(a.created_at || '') < Date.now() - 10 * 60 * 1000)) {
        // pending حديثة = رفع جارٍ الآن؛ حذفها يفتح رفعًا مكررًا.
        db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(a.order_id);
      }
    }
    // بعد سحب كامل: «مرفوعة» بلا شحنة ولا مرجع شركة رفع وهمي قديم
    // يرجع مؤكدة بانتظار الرفع الفعلي فلا يبقى محبوسًا مخفيًا.
    for (const o of syncComplete ? db.prepare(`SELECT id FROM orders WHERE status=?
      AND id NOT IN (SELECT order_id FROM shipments WHERE COALESCE(status_code,'')<>'RJCT')
      AND ('ORD-' || id) NOT IN (SELECT ref_number FROM company_shipments WHERE COALESCE(status_code,'')<>'RJCT')`).all(UPLOADED_STATUS) : []) {
      db.prepare("UPDATE orders SET status='مؤكدة', updated_at=? WHERE id=?").run(nowIso(), o.id);
      addEvent(db, o.id, { type: 'status', from: UPLOADED_STATUS, to: 'مؤكدة',
        source: 'delivery', actor,
        note: 'لا شحنة لها عند شركة التوصيل بعد سحب كامل: رجعت بانتظار الرفع الفعلي' });
      changed++;
    }
    applyCompanyWebhookNotes();
    // ملاحظة رجل التوصيل للمرتجعات: notes في القائمة ملاحظة التاجر للسائق
    // وترجع فارغة، فنجلب تفاصيل كل مرتجع بلا ملاحظة (adminNotes/history)
    // ونحفظ ما يصل. حد 25 في الجلب الواحد، وتُعاد المحاولة عند تغيّر
    // الحالة أو بعد يوم، فتُحدَّث الشحنات الموجودة لا الجديدة فقط.
    let notesFetched = 0;
    const needNotes = db.prepare(`SELECT code, status_code FROM company_shipments
      WHERE status_code IN ('DEX','HTR','RTS','OTR','RCV','RTRN','RJCT')
        AND (TRIM(COALESCE(company_notes,'')) = '' OR TRIM(COALESCE(company_admin_notes,'')) = '')
        AND (company_notes_checked_at IS NULL
          OR company_notes_checked_status <> status_code
          OR company_notes_checked_at < datetime('now','-1 day'))
      ORDER BY delivered_or_returned_date DESC LIMIT 25`).all();
    const fetchedNotes = await externalPhase(() => mapParallel(needNotes, 5, async (row) => {
      try { return { notes: courierNotesOf(await client.shipmentNotes(row.code)) }; }
      catch (e) { return { error: e }; }
    }));
    for (const [rowIndex, row] of needNotes.entries()) {
      try {
        if (fetchedNotes[rowIndex].error) throw fetchedNotes[rowIndex].error;
        const notes = fetchedNotes[rowIndex].notes;
        if (notes.courier || notes.admin) notesFetched++;
        for (const table of ['company_shipments', 'shipments']) {
          db.prepare(`UPDATE ${table} SET
            company_notes=CASE WHEN ? <> '' AND TRIM(COALESCE(company_notes,'')) = '' THEN ? ELSE company_notes END,
            company_admin_notes=CASE WHEN ? <> '' AND TRIM(COALESCE(company_admin_notes,'')) = '' THEN ? ELSE company_admin_notes END
            WHERE code=?`).run(notes.courier, notes.courier, notes.admin, notes.admin, row.code);
        }
      } catch (e) { console.warn('تعذر جلب ملاحظة المرتجع', row.code, e.message); }
      db.prepare(`UPDATE company_shipments SET company_notes_checked_at=?, company_notes_checked_status=? WHERE code=?`)
        .run(nowIso(), row.status_code, row.code);
      changed++;
    }

    // اقتطاعات الشركة للموجودة: مسلّمة/مرتجعة بلا بنود رسوم (حُفظت قبل
    // الإصلاح، أو القائمة رجعت بلا بنود) تُطلب تفاصيلها من API وتُحفظ
    // بنودها، حتى تظهر في بوب ابات الخانات لا للجديدة فقط. حد 25 في
    // الجلب الواحد، وتُعاد المحاولة عند تغيّر الحالة أو بعد يوم.
    let feesFetched = 0;
    const feeMissing = COMPANY_FEE_FIELDS.map(([col]) => `${col} IS NULL`).join(' OR ');
    const needFees = db.prepare(`SELECT code, status_code FROM company_shipments
      WHERE status_code IN ('DTR','RTRN','RCV','RTS','OTR','DEX')
        AND (${feeMissing})
        AND (company_fees_checked_at IS NULL
          OR company_fees_checked_status <> status_code
          OR company_fees_checked_at < datetime('now','-1 day'))
      ORDER BY delivered_or_returned_date DESC LIMIT 25`).all();
    const needSkuEarly = db.prepare(`SELECT code FROM company_shipments
      WHERE status_code IN ('RTS','OTR','RCV','RTRN','DEX')
        AND TRIM(COALESCE(sku,'')) = ''
        AND (company_sku_checked_at IS NULL
          OR company_sku_checked_status <> status_code
          OR company_sku_checked_at < datetime('now','-1 day'))
      ORDER BY delivered_or_returned_date DESC LIMIT 25`).all();
    const detailCodes = [...new Set([...needFees.map((r) => r.code), ...needSkuEarly.map((r) => r.code)])];
    const fetchedDetails = new Map(await externalPhase(() => mapParallel(detailCodes, 5, async (code) => {
      try { return [code, { detail: await client.shipmentDetail(code) }]; }
      catch (e) { return [code, { error: e }]; }
    })));
    for (const row of needFees) {
      try {
        const got = fetchedDetails.get(row.code);
        if (got?.error) throw got.error;
        const detail = got?.detail;
        if (detail && saveCompanyShipmentFees(row.code, detail)) feesFetched++;
        else db.prepare(`UPDATE company_shipments SET company_fees_checked_at=?, company_fees_checked_status=? WHERE code=?`)
          .run(nowIso(), row.status_code, row.code);
      } catch (e) {
        console.warn('تعذر جلب اقتطاعات الشحنة', row.code, e.message);
        db.prepare(`UPDATE company_shipments SET company_fees_checked_at=?, company_fees_checked_status=? WHERE code=?`)
          .run(nowIso(), row.status_code, row.code);
      }
      changed++;
    }
    // معرف منتج المرتجع: إن لم يكن كود تتبعه N مسجلًا عندنا بمعرف
    // محفوظ، نطلب تفاصيله من شركة التوصيل ونقارن أي معرف منتج فيها
    // مع SKU قاعدة بياناتنا؛ لا يُحفظ إلا إن طابق متغيرًا مسجلًا.
    // حد 25 في الجلب، وتُعاد المحاولة عند تغيّر الحالة أو بعد يوم.
    let skuFetched = 0;
    const catalogSkus = new Set(catalog.flatMap((pr) => (pr.variants || [])
      .map((v) => String(v.sku || '')).filter(Boolean)));
    const needSku = db.prepare(`SELECT code, status_code FROM company_shipments
      WHERE status_code IN ('RTS','OTR','RCV','RTRN','DEX')
        AND TRIM(COALESCE(sku,'')) = ''
        AND (company_sku_checked_at IS NULL
          OR company_sku_checked_status <> status_code
          OR company_sku_checked_at < datetime('now','-1 day'))
      ORDER BY delivered_or_returned_date DESC LIMIT 25`).all();
    for (const row of needSku) {
      try {
        const got = fetchedDetails.get(row.code)
          || await externalPhase(async () => {
            try { return { detail: await client.shipmentDetail(row.code) }; }
            catch (e) { return { error: e }; }
          });
        if (got?.error) throw got.error;
        const detail = got?.detail;
        const companySku = extractShipmentSkus(detail).find((v) => catalogSkus.has(v)) || '';
        if (companySku) {
          skuFetched++;
          for (const table of ['company_shipments', 'shipments']) {
            db.prepare(`UPDATE ${table} SET sku=? WHERE code=?
              AND TRIM(COALESCE(sku,'')) = ''`).run(companySku, row.code);
          }
        }
      } catch (e) { console.warn('تعذر جلب معرف منتج المرتجع', row.code, e.message); }
      db.prepare(`UPDATE company_shipments SET company_sku_checked_at=?, company_sku_checked_status=? WHERE code=?`)
        .run(nowIso(), row.status_code, row.code);
      changed++;
    }
    if (syncComplete) setSetting(db, 'companyShipmentsLastSyncAt', nowIso());
    // بعد مزامنة الشركة: مسلمة سابقة لليوم لا تبقى باسم CONF-004،
    // والمسلمة من اليوم المنسوبة إليها تبقى لها ويبدأ عدّها.
    try { if (activeWorkspaceId === 1) zeroConf004DeliveredBeforeToday(db); } catch (e) { console.warn('تعذر تصفير مسلمة CONF-004 بعد مزامنة الشركة:', e.message); }
    try { if (activeWorkspaceId === 1) repairUploadedDate20261227(db); } catch (e) { console.warn('تعذر تصحيح تاريخ مرفوعة 2026-12-27 بعد مزامنة الشركة:', e.message); }
    const detectedPayout = processPendingCompanyPayouts() || detectStoredCompanyPayoutOnce();
    return { checked, changed, imported, notesFetched, feesFetched, skuFetched, detectedPayout, syncComplete,
      pagesFetched, remoteTotal: remoteTotal || checked, statusCounts,
      ...(collectCodes ? { codes: [...seenCodes] } : {}),
      lastSyncAt: getSetting(db, 'companyShipmentsLastSyncAt'),
      companyTotal: db.prepare('SELECT COUNT(*) c FROM company_shipments').get().c };
  } finally { companySyncRunning = false; }
}

// ---------- سحب كل بيانات شركة التوصيل حرفيًا ----------
// القائمة بكل الصفحات أولًا، ثم تفاصيل وهيستوري كل شحنة بعينها على
// دفعات قابلة للاستئناف حتى لا تضيع النتيجة عند انتهاء مهلة طلب
// Vercel. لا حذف، لا تكرار (code مفتاح، والهيستوري بمفتاح محتواه)،
// ولا تغيير لحالة طلبية المنصة اليدوية: المكتوب بيانات الشركة فقط.
function saveCompanyShipmentFullDetail(code, detail) {
  if (!code || !detail) return { historyCount: 0, historyInserted: 0 };
  // v364: المحذوفة من الشركة لا تعود بتفاصيلها إلى اللوحات
  try {
    if (db.prepare('SELECT code FROM deleted_company_shipments WHERE code=?').get(code))
      return { historyCount: 0, historyInserted: 0 };
  } catch { /* جدول الشواهد يُنشأ عند الإقلاع */ }
  if (detail.code && detail.code !== code) {
    throw httpError(502, `تفاصيل شركة التوصيل لكود آخر (${detail.code}) غير المطلوب (${code})`);
  }
  db.prepare(`INSERT OR IGNORE INTO company_shipments(code, ref_number, status_code, status_name,
    company_created_at, company_updated_at, raw_json, updated_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run(code, detail.refNumber || '', detail.status?.code || '', detail.status?.name || '',
      detail.createdAt || null, detail.updatedAt || null, JSON.stringify(detail), nowIso());
  saveCompanyShipmentFees(code, detail);
  const notes = courierNotesOf(detail);
  // v483 ميلود: لا يُسجَّل أي مسار زمني (سجل حالات الشركة) إلا
  // لطلبية دخلت من السيت حرفيًا (مصدرها sheet/channel ومرتبطة
  // بمرجع ORD أو شحنة محلية)؛ شحنات الشركة وحدها بلا مسار محفوظ.
  const siteOrderId = Number(/^ORD-([1-9]\d*)$/.exec(String(detail.refNumber || ''))?.[1] || 0)
    || Number(db.prepare('SELECT order_id FROM shipments WHERE code=?').get(code)?.order_id || 0);
  const siteOrder = siteOrderId
    ? db.prepare('SELECT source FROM orders WHERE id=?').get(siteOrderId) : null;
  const recordTimeline = !!siteOrder && ['sheet', 'channel'].includes(siteOrder.source);
  const history = recordTimeline && Array.isArray(detail.history) ? detail.history : [];
  if (!recordTimeline) {
    try { db.prepare('DELETE FROM company_shipment_history WHERE code=?').run(code); } catch { /* */ }
  }
  let historyInserted = 0;
  const insHistory = db.prepare(`INSERT INTO company_shipment_history
    (code, history_key, status_code, status_name, notes, admin_notes,
     cancellation_reason_id, company_created_at, company_updated_at, raw_json, fetched_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(code, history_key) DO UPDATE SET
      status_code=excluded.status_code, status_name=excluded.status_name,
      notes=CASE WHEN excluded.notes <> '' THEN excluded.notes ELSE company_shipment_history.notes END,
      admin_notes=CASE WHEN excluded.admin_notes <> '' THEN excluded.admin_notes ELSE company_shipment_history.admin_notes END,
      cancellation_reason_id=COALESCE(excluded.cancellation_reason_id, company_shipment_history.cancellation_reason_id),
      company_created_at=COALESCE(excluded.company_created_at, company_shipment_history.company_created_at),
      company_updated_at=COALESCE(excluded.company_updated_at, company_shipment_history.company_updated_at),
      raw_json=excluded.raw_json, fetched_at=excluded.fetched_at`);
  for (const h of history) {
    const raw = JSON.stringify(h || {});
    const key = createHash('sha256').update(raw).digest('hex');
    const before = db.prepare('SELECT id FROM company_shipment_history WHERE code=? AND history_key=?').get(code, key);
    insHistory.run(code, key, h?.status?.code || '', h?.status?.name || '',
      String(h?.notes || ''), String(h?.adminNotes || ''),
      h?.cancellationReasonId ?? detail.cancellationReasonId ?? null,
      h?.createdAt || null, h?.updatedAt || null, raw, nowIso());
    if (!before) historyInserted++;
  }
  db.prepare(`UPDATE company_shipments SET
    ref_number=CASE WHEN ? <> '' THEN ? ELSE ref_number END,
    status_code=CASE WHEN ? <> '' THEN ? ELSE status_code END,
    status_name=CASE WHEN ? <> '' THEN ? ELSE status_name END,
    collected=?, paid_to_customer=?,
    delivered_or_returned_date=COALESCE(?, delivered_or_returned_date),
    delivery_date=COALESCE(?, delivery_date),
    tracking_url=CASE WHEN ? <> '' THEN ? ELSE tracking_url END,
    company_created_at=COALESCE(?, company_created_at),
    company_updated_at=COALESCE(?, company_updated_at),
    recipient_name=CASE WHEN ? <> '' THEN ? ELSE recipient_name END,
    recipient_mobile=CASE WHEN ? <> '' THEN ? ELSE recipient_mobile END,
    recipient_address=CASE WHEN ? <> '' THEN ? ELSE recipient_address END,
    recipient_zone=CASE WHEN ? <> '' THEN ? ELSE recipient_zone END,
    recipient_subzone=CASE WHEN ? <> '' THEN ? ELSE recipient_subzone END,
    service_name=CASE WHEN ? <> '' THEN ? ELSE service_name END,
    attempts=COALESCE(?, attempts),
    description=CASE WHEN ? <> '' THEN ? ELSE description END,
    company_notes=CASE WHEN ? <> '' THEN ? ELSE company_notes END,
    company_admin_notes=CASE WHEN ? <> '' THEN ? ELSE company_admin_notes END,
    cancellation_reason_id=COALESCE(?, cancellation_reason_id),
    detail_raw_json=?, history_raw_json=?,
    company_notes_checked_at=?, company_notes_checked_status=COALESCE(NULLIF(?, ''), status_code),
    company_fees_checked_at=?, company_fees_checked_status=COALESCE(NULLIF(?, ''), status_code),
    company_sku_checked_at=?, company_sku_checked_status=COALESCE(NULLIF(?, ''), status_code),
    company_full_synced_at=?, company_full_sync_error='', updated_at=?
    WHERE code=?`).run(
    detail.refNumber || '', detail.refNumber || '',
    detail.status?.code || '', detail.status?.code || '',
    detail.status?.name || '', detail.status?.name || '',
    detail.collected ? 1 : 0, detail.paidToCustomer ? 1 : 0,
    detail.deliveredOrReturnedDate || null, detail.deliveryDate || null,
    safeTrackingUrl(detail.trackingUrl), safeTrackingUrl(detail.trackingUrl),
    detail.createdAt || null, detail.updatedAt || null,
    detail.recipientName || '', detail.recipientName || '',
    detail.recipientMobile || detail.recipientPhone || '', detail.recipientMobile || detail.recipientPhone || '',
    detail.recipientAddress || '', detail.recipientAddress || '',
    detail.recipientZone?.name || '', detail.recipientZone?.name || '',
    detail.recipientSubzone?.name || '', detail.recipientSubzone?.name || '',
    detail.service?.name || '', detail.service?.name || '',
    detail.attempts ?? null,
    detail.description || '', detail.description || '',
    notes.courier, notes.courier, notes.admin, notes.admin,
    detail.cancellationReasonId ?? null,
    JSON.stringify(recordTimeline ? detail : { ...detail, history: [] }), JSON.stringify(history),
    nowIso(), detail.status?.code || '', nowIso(), detail.status?.code || '',
    nowIso(), detail.status?.code || '', nowIso(), nowIso(), code);
  for (const table of ['shipments']) {
    db.prepare(`UPDATE ${table} SET
      company_notes=CASE WHEN ? <> '' THEN ? ELSE company_notes END,
      company_admin_notes=CASE WHEN ? <> '' THEN ? ELSE company_admin_notes END,
      cancellation_reason_id=COALESCE(?, cancellation_reason_id)
      WHERE code=?`).run(notes.courier, notes.courier, notes.admin, notes.admin,
      detail.cancellationReasonId ?? null, code);
  }
  const linked = enrichCompanyShipments(listCatalog(db), [{
    code, ref_number: detail.refNumber || '', description: detail.description || '',
    sku: extractShipmentSkus(detail)[0] || '', raw_json: JSON.stringify(detail),
  }], ordersForLink())[0];
  if (linked?.sku || linked?.sheet_product_name) {
    for (const table of ['company_shipments', 'shipments']) {
      db.prepare(`UPDATE ${table} SET
        sku=CASE WHEN ? <> '' AND TRIM(COALESCE(sku,'')) = '' THEN ? ELSE sku END,
        sheet_product_name=CASE WHEN ? <> '' AND TRIM(COALESCE(sheet_product_name,'')) = '' THEN ? ELSE sheet_product_name END
        WHERE code=?`).run(linked.sku || '', linked.sku || '',
        linked.sheet_product_name || '', linked.sheet_product_name || '', code);
    }
  }
  const local = db.prepare('SELECT * FROM shipments WHERE code=?').get(code);
  if (local && detail.status?.code) {
    updateShipmentStatus(local, {
      statusCode: detail.status.code, statusName: detail.status.name,
      deliveredAmount: detail.deliveredAmount, collectedAmount: detail.collectedAmount,
      paidToCustomer: detail.paidToCustomer, trackingUrl: detail.trackingUrl,
      branchName: detail.branch?.name || '', originBranchName: detail.originBranch?.name || '',
      attempts: detail.attempts ?? null, notes: notes.courier || '',
      cancellationReasonId: detail.cancellationReasonId ?? null,
    }, 'delivery', 'system');
    markOrderUploaded(local.order_id, detail.createdAt, 'system', code);
  } else if (/^ORD-\d+$/.test(detail.refNumber || '')) {
    markOrderUploaded(Number(detail.refNumber.slice(4)), detail.createdAt, 'system', code);
  }
  try { repairUploadedDate20261227(db); } catch { /* المزامنة التالية تصحح التاريخ */ }
  return { historyCount: history.length, historyInserted };
}
function companyFullSyncProgress(runId) {
  const run = runId
    ? db.prepare('SELECT * FROM company_full_sync_runs WHERE id=?').get(runId)
    : db.prepare('SELECT * FROM company_full_sync_runs ORDER BY id DESC LIMIT 1').get();
  if (!run) return null;
  const counts = db.prepare(`SELECT
      COUNT(*) total,
      SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) done,
      SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) pending,
      SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) errors,
      SUM(history_count) history_entries
    FROM company_full_sync_items WHERE run_id=?`).get(run.id);
  const total = Number(counts.total) || 0;
  const done = Number(counts.done) || 0;
  const errors = Number(counts.errors) || 0;
  const processed = done + errors;
  return { ...run, total, done, pending: Number(counts.pending) || 0, errors,
    processed, remaining: Math.max(0, total - processed),
    history_entries: Number(counts.history_entries) || 0,
    percent: total ? Math.round((processed / total) * 100) : (run.status === 'completed' ? 100 : 0),
    complete: run.status === 'completed' || run.status === 'failed',
    errorItems: db.prepare(`SELECT code, attempts, error FROM company_full_sync_items
      WHERE run_id=? AND status='error' ORDER BY code LIMIT 20`).all(run.id) };
}
function updateCompanyFullSyncRun(runId, patch = {}) {
  const progress = companyFullSyncProgress(runId);
  if (!progress) return null;
  const status = patch.status || progress.status;
  db.prepare(`UPDATE company_full_sync_runs SET status=?, pages=?, remote_total=?,
    listed=?, stored=?, details=?, history_entries=?, errors=?, error=?,
    updated_at=?, finished_at=? WHERE id=?`).run(
    status, patch.pages ?? progress.pages, patch.remoteTotal ?? progress.remote_total,
    patch.listed ?? progress.listed, patch.stored ?? progress.stored,
    progress.done, progress.history_entries, progress.errors,
    patch.error ?? progress.error, nowIso(),
    ['completed', 'failed'].includes(status) ? (progress.finished_at || nowIso()) : null,
    runId);
  return companyFullSyncProgress(runId);
}
async function runCompanyFullSyncBatch(actor, { restart = false, batchSize = 25 } = {}) {
  const client = deliveryClient();
  if (!client.configured) return { skipped: true, reason: 'not-configured', run: companyFullSyncProgress() };
  if (companySyncRunning) return { skipped: true, reason: 'running', run: companyFullSyncProgress() };
  let run = db.prepare("SELECT * FROM company_full_sync_runs WHERE status='running' ORDER BY id DESC LIMIT 1").get();
  let listResult = null;
  if (!run && restart) {
    const a = actorSnapshot(actor);
    const info = db.prepare(`INSERT INTO company_full_sync_runs
      (status, actor_id, actor_code, actor_name, started_at, updated_at)
      VALUES('running',?,?,?,?,?)`).run(a.id, a.code, a.name, nowIso(), nowIso());
    run = db.prepare('SELECT * FROM company_full_sync_runs WHERE id=?').get(Number(info.lastInsertRowid));
    try {
      listResult = await syncCompanyShipments(actor, { collectCodes: true });
      if (listResult.skipped) throw httpError(409, 'جارٍ جلب آخر لشركة التوصيل الآن، أعد المحاولة بعد لحظات');
      const ins = db.prepare(`INSERT OR IGNORE INTO company_full_sync_items
        (run_id, code, status, updated_at) VALUES(?,?,'pending',?)`);
      for (const code of listResult.codes || []) ins.run(run.id, code, nowIso());
      updateCompanyFullSyncRun(run.id, { pages: listResult.pagesFetched || 0,
        remoteTotal: listResult.remoteTotal || listResult.checked || 0,
        listed: listResult.checked || 0, stored: listResult.companyTotal || 0 });
    } catch (e) {
      updateCompanyFullSyncRun(run.id, { status: 'failed', error: e.message });
      throw e;
    }
  }
  if (!run) return { skipped: true, reason: 'no-run', run: companyFullSyncProgress() };
  const size = Math.min(50, Math.max(1, Number(batchSize) || 25));
  const items = db.prepare(`SELECT code FROM company_full_sync_items
    WHERE run_id=? AND (status='pending' OR (status='error' AND attempts < 3))
    ORDER BY code LIMIT ?`).all(run.id, size);
  if (items.length) {
    companySyncRunning = true;
    try {
      await client.login();
      let cursor = 0;
      const worker = async () => {
        while (cursor < items.length) {
          const { code } = items[cursor++];
          try {
            const detail = await client.shipmentFullDetail(code);
            if (!detail?.code) throw httpError(502, 'شركة التوصيل لم ترجع تفاصيل الشحنة');
            const saved = saveCompanyShipmentFullDetail(code, detail);
            db.prepare(`UPDATE company_full_sync_items SET status='done',
              attempts=attempts+1, history_count=?, error='', updated_at=?
              WHERE run_id=? AND code=?`).run(saved.historyCount, nowIso(), run.id, code);
          } catch (e) {
            console.warn('تعذر سحب تفاصيل شحنة الشركة', code, e.message);
            db.prepare(`UPDATE company_full_sync_items SET status='error',
              attempts=attempts+1, error=?, updated_at=? WHERE run_id=? AND code=?`)
              .run(String(e.message || e).slice(0, 500), nowIso(), run.id, code);
            db.prepare('UPDATE company_shipments SET company_full_sync_error=? WHERE code=?')
              .run(String(e.message || e).slice(0, 500), code);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
    } finally { companySyncRunning = false; }
  }
  let progress = companyFullSyncProgress(run.id);
  const retryable = db.prepare(`SELECT COUNT(*) c FROM company_full_sync_items
    WHERE run_id=? AND (status='pending' OR (status='error' AND attempts < 3))`).get(run.id).c;
  if (!retryable) {
    progress = updateCompanyFullSyncRun(run.id, { status: 'completed',
      error: progress.errors ? `${progress.errors} شحنة تعذر جلب تفاصيلها بعد 3 محاولات` : '' });
    setSetting(db, 'companyFullSyncLastAt', nowIso());
    setSetting(db, 'companyShipmentsLastSyncAt', nowIso());
  } else {
    progress = updateCompanyFullSyncRun(run.id, {});
  }
  return { run: progress, list: listResult ? {
    checked: listResult.checked, pagesFetched: listResult.pagesFetched,
    remoteTotal: listResult.remoteTotal, statusCounts: listResult.statusCounts,
    companyTotal: listResult.companyTotal } : null };
}
// مؤقّت خادم يفحص الاستحقاق كل دقيقة وعند الإقلاع حتى لا يعتمد
// الجلب على بقاء نسخة Vercel حيّة؛ الجلب الفعلي مرة كل 5 دقائق فقط.
// كل جلب يفحص إصدار Turso أولًا ويُنسخ إن تغيّر شيء، كسحب القنوات تمامًا.
async function runAutomaticCompanySync() {
  const holder = { release: null };
  try {
    holder.release = await acquireDbLock(120000, -1);
    // غير مستحق: لا رحلة Turso ولا مسك للقفل بلا عمل (كل دقيقة سابقًا)
    activateMainDb();
    const cs = await syncDbFromTurso(30000);
    if (cs && cs.ok === false && !cs.restored) return;
    const before = totalChanges(db);
    await syncCompanyShipments('auto', { dueOnly: true, yieldLock: makeDbLockYielder(holder) });
    try { await syncAlmayarShipments(); } catch { /* المعيار غير مربوطة/خطأ عابر */ }
    if (totalChanges(db) !== before) {
      bumpDbVersion(db);
      await backupDb();
    }
    let tenantChanged = false;
    for (const workspaceId of allWorkspaceIds()) {
      if (workspaceId <= 1) continue;
      try {
        activateWorkspace(workspaceId);
        const beforeTenant = totalChanges(db);
        if (companySyncDue()) await syncCompanyShipments('auto', { dueOnly: true });
        try { await syncAlmayarShipments(); } catch { /* */ }
        tenantChanged = finalizeTenantBackground(workspaceId, beforeTenant) || tenantChanged;
      } catch (e) { console.warn(`تعذرت مزامنة شركة مساحة ${workspaceId}:`, e.message); }
    }
    activateMainDb();
    if (tenantChanged) await backupDb();
  } catch (e) { console.warn('تعذر الجلب التلقائي لشحنات شركة التوصيل:', e.message); }
  finally { holder.release?.(); }
}
setTimeout(() => { void runAutomaticCompanySync(); }, 45000).unref?.();
setInterval(() => { void runAutomaticCompanySync(); }, 60 * 1000).unref?.();

// ---------- قنوات البيع: سحب Google Sheets كل 3 دقائق، الجديد فقط ----------
const channelRow = (c) => c ? { ...c, fetch_url: decryptSecret(APP_SECRET, c.fetch_url_enc) || c.fetch_url || '' } : c;
const allChannels = () => db.prepare('SELECT * FROM sales_channels ORDER BY id').all().map(channelRow);
const publicChannel = (c) => { const { fetch_url, fetch_url_enc, ...rest } = channelRow(c) || {}; return { ...rest, fetchUrlSaved: !!(fetch_url || fetch_url_enc) }; };
const publicChannels = () => allChannels().map(publicChannel);
// سحبات الأموال من شركة التوصيل (payout): كل سحب مرتبط بفترة فلتر الزمن
// التي جُمع فيها المال، فيُخصم من «المستحق لك» في تلك الفترة وفي «الكل».
const PAYOUT_PERIODS = ['today', 'yesterday', '3d', 'week', 'month', 'all'];
const allPayouts = (withSummary = false) => {
  if (withSummary) ensurePayoutLinks();
  const rows = db.prepare('SELECT * FROM payouts ORDER BY payout_date DESC, id DESC').all();
  if (!withSummary) return rows;
  // ملخص كل دفعة من لقطات طرودها المرتبطة بها بعينها فقط؛ الدفعة
  // اليدوية بلا لقطات تبقى بلا أعداد (تظهر «—» في الواجهة، لا اختراع).
  const sums = db.prepare(`SELECT payout_id,
      COUNT(*) AS parcel_count,
      SUM(CASE WHEN status_code='DTR' THEN 1 ELSE 0 END) AS delivered_count,
      SUM(CASE WHEN status_code IN ('RTRN','RTS','RCV','OTR') THEN 1 ELSE 0 END) AS returned_count,
      SUM(CASE WHEN status_code='RJCT' THEN 1 ELSE 0 END) AS cancelled_count,
      SUM(amount) AS parcels_due,
      SUM(COALESCE(collected_amount, delivered_amount)) AS collected_total,
      COUNT(COALESCE(collected_amount, delivered_amount)) AS collected_known,
      SUM(return_fees) AS return_fees_total, COUNT(return_fees) AS return_fees_known,
      SUM(all_due_fees) AS all_due_fees_total, COUNT(all_due_fees) AS all_due_fees_known,
      SUM(delivery_fees) AS delivery_fees_total, COUNT(delivery_fees) AS delivery_fees_known
    FROM payout_shipments GROUP BY payout_id`).all();
  const byId = new Map(sums.map((x) => [x.payout_id, x]));
  return rows.map((r) => ({ ...r, summary: byId.get(r.id) || null }));
};
let channelSyncRunning = false;
// v369: جلب الشيت من Google هو الجزء البطيء، فانفصل عن الكتابة:
// الجلب يحدث بلا قفل قاعدة البيانات (لا يجمّد الواجهة ولا سحب
// الشركة ولا تحديث البيانات)، والكتابة وحدها تحت القفل كالمعتاد.
const fetchChannelRows = (channel) => fetchRowsViaAppsScript(channel.fetch_url, '', 'Sheet1');
// v481 ميلود: طلبات المتجر لا تُحفظ في قاعدة البيانات لتوفير
// المساحة؛ تُسحب من Google Sheet نفسه عند عرض لوحة المتجر.
// كاش ذاكرة قصير فقط (30 ثانية) بلا أي تخزين في القاعدة.
const storeSheetOrdersCache = new Map();
function storeSheetConfig(workspaceId) {
  const disabled = getSetting(db, 'storeSheetDisabled') === '1';
  const passUrl = disabled ? ''
    : decryptSecret(APP_SECRET, getSetting(db, 'storeSheetReceiverUrlEnc'))
    || decryptSecret(APP_SECRET, getSetting(db, 'appsScriptUrlEnc'))
    || getSetting(db, 'appsScriptUrl')
    || (workspaceId === 1 ? envValue('APPS_SCRIPT_URL') : '');
  const passToken = decryptSecret(APP_SECRET, getSetting(db, 'storeSheetReceiverTokenEnc'))
    || decryptSecret(APP_SECRET, getSetting(db, 'appsScriptTokenEnc'))
    || getSetting(db, 'appsScriptToken')
    || (workspaceId === 1 ? envValue('APPS_SCRIPT_TOKEN') : '');
  // v481 ميلود: حقلان في بطاقة Google Sheet — تمرير الطلبات
  // للشيت، وسحب الطلبات منه وعرضها في لوحة تحكم المتجر.
  // بلا رابط سحب خاص يُستعمل رابط التمرير نفسه كما كان.
  const pullUrl = disabled ? ''
    : decryptSecret(APP_SECRET, getSetting(db, 'storeSheetPullUrlEnc'))
    || passUrl;
  const pullToken = decryptSecret(APP_SECRET, getSetting(db, 'storeSheetPullTokenEnc'))
    || passToken;
  return { passUrl, passToken, pullUrl, pullToken,
    url: pullUrl, token: pullToken,
    sheetName: getSetting(db, 'sheetName', 'Sheet1') };
}
async function fetchStoreSheetOrders(workspaceId, cfg) {
  if (!cfg.url) return { orders: [], error: '' };
  const key = workspaceId + ':' + createHash('sha256').update(cfg.url).digest('hex');
  const hit = storeSheetOrdersCache.get(key);
  if (hit && Date.now() - hit.at < 30000) return hit.value;
  try {
    const rows = await fetchRowsViaAppsScript(cfg.url, cfg.token, cfg.sheetName);
    const orders = channelRowsToOrders(rows,
      { id: null, name: 'store', start_row: 2 });
    const value = { orders, error: '' };
    storeSheetOrdersCache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) {
    return { orders: [], error: e.message || 'تعذر سحب طلبات الشيت' };
  }
}
function applyChannelRows(channel, rows, actor = 'auto') {
  // قناة حُذفت أثناء الجلب بلا قفل: لا تُدخل طلبياتها بعد حذفها
  if (!db.prepare('SELECT id FROM sales_channels WHERE id=?').get(channel.id)) {
    return { inserted: 0, skipped: 0, statusChanged: 0, duplicateSkipped: 0,
      deletedSkipped: 0, testSkipped: 0, metadataOnly: true,
      message: `قناة ${channel.name}: حُذفت أثناء السحب` };
  }
  // v420: أول تطبيق ناجح لهذه القناة/الربط خط أساس صامت بلا
  // إشعارات، ويُختم بعد نجاحه وحده فخطأ جلب لا يستهلكه.
  const baseline = !db.prepare('SELECT baseline_done FROM sales_channels WHERE id=?')
    .get(channel.id)?.baseline_done;
  const orders = channelRowsToOrders(rows, channel);
  const changesBefore = totalChanges(db);
  const result = upsertOrders(db, orders, { source: 'channel', actor, insertOnly: true, ...planOrderOpts() });
  // لا جديد ولا تأكيد ولا أي كتابة طلبية: التغيير الوحيد ختم آخر
  // سحب، فلا نسخ كامل للقاعدة إلى Turso قبل الرد ولا إفراغ كاش
  // bootstrap — هذا وحده كان يضيف ثواني لكل ضغطة تحديث بلا جديد.
  const metadataOnly = totalChanges(db) === changesBefore;
  // الشيت إدخال أول مرة فقط: لا تحديث للموجود أبدًا إلا تأكيد الشيت
  // وحده فيُحفظ مؤكدة في قاعدة البيانات، ونفس الهاتف والمنتج مكرر لا يمر.
  const msg = `${result.inserted} جديد، ${result.skipped - (result.testSkipped || 0)} موجود مسبقًا`
    + (result.statusChanged ? `، ${result.statusChanged} مؤكدة حُفظت في قاعدة البيانات` : '')
    + (result.duplicateSkipped ? ` (منها ${result.duplicateSkipped} نفس الهاتف والمنتج)` : '')
    + (result.testSkipped ? `، ${result.testSkipped} باسم test تُجاهلت` : '');
  db.prepare('UPDATE sales_channels SET last_sync_at=?, last_result=?, baseline_done=1, updated_at=? WHERE id=?')
    .run(nowIso(), msg, nowIso(), channel.id);
  notifySheetOrders(result, channel.name, { baseline });
  return { ...result, metadataOnly, message: `قناة ${channel.name}: ${msg}` };
}
async function syncChannel(channel, actor = 'auto', yieldLock = null) {
  await yieldLock?.();
  const rows = await fetchChannelRows(channel);
  return applyChannelRows(channel, rows, actor);
}
async function syncAllChannels(actor = 'auto', { dueOnly = false, yieldLock = null, lockHooks = null } = {}) {
  if (channelSyncRunning) return [];
  channelSyncRunning = true;
  const results = [];
  try {
    // مستحقة إن لم تُسحب قط أو مرّت ~3 دقائق (150 ثانية هامش حتى لا يفوتها
    // مؤقّت الثلاث دقائق بسبب انحراف ثوانٍ فيحوّلها إلى ست دقائق).
    const dueBefore = Date.now() - 60 * 1000;
    const channels = allChannels().filter((c) => c.active
      && (!dueOnly || !c.last_sync_at || Date.parse(c.last_sync_at) <= dueBefore));
    if (!channels.length) return results;
    // v369: كل القنوات تُجلب بالتوازي وبلا قفل (lockHooks يحرّر قفل
    // الطلب/المؤقّت أثناء الجلب ويستعيده قبل الكتابة)، فزمن السحب
    // زمن أبطأ قناة وحدها، وبقية المنصة تعمل أثناءه بلا انتظار.
    let fetched;
    if (lockHooks) {
      lockHooks.release();
      try {
        fetched = await Promise.allSettled(channels.map((ch) => fetchChannelRows(ch)));
      } finally { await lockHooks.reacquire(); }
    } else {
      await yieldLock?.();
      fetched = await Promise.allSettled(channels.map((ch) => fetchChannelRows(ch)));
    }
    channels.forEach((ch, i) => {
      const f = fetched[i];
      try {
        if (f.status === 'rejected') throw f.reason;
        results.push({ channelId: ch.id, ok: true, ...applyChannelRows(ch, f.value, actor) });
      } catch (e) {
        db.prepare('UPDATE sales_channels SET last_sync_at=?, last_result=?, updated_at=? WHERE id=?')
          .run(nowIso(), 'خطأ: ' + e.message, nowIso(), ch.id);
        results.push({ channelId: ch.id, ok: false, metadataOnly: true, error: e.message });
      }
    });
  } finally { channelSyncRunning = false; }
  return results;
}
// سحب تلقائي كل 3 دقائق: مؤقّت خادم، وسحب مستحق عند الإقلاع/الدخول حتى
// لا تعتمد القنوات على بقاء نسخة Vercel حيّة ثلاث دقائق كاملة. كل سحب
// يفحص إصدار Turso أولًا، ويُرفع dbVersion ويُنسخ إن تغيّر شيء، فلا تختفي
// القنوات أو الطلبات المسحوبة بكتابة نسخة قديمة فوقها.
async function runAutomaticChannelSync() {
  const holder = { release: null };
  try {
    holder.release = await acquireDbLock(120000, -1);
    activateMainDb();
    const dueBefore = Date.now() - 60 * 1000;
    const mainDue = allChannels().some((c) => c.active && (!c.last_sync_at || Date.parse(c.last_sync_at) <= dueBefore));
    if (mainDue) { const cs = await syncDbFromTurso(30000);
      if (cs && cs.ok === false && !cs.restored) return; }
    const before = totalChanges(db);
    // v369: الجلب بلا قفل، والنسخ إلى Turso عند تغيير طلبيات فعلي
    // فقط؛ ختم آخر سحب وحده لا يستحق نسخ القاعدة كاملة كل 3 دقائق.
    const results = mainDue ? await syncAllChannels('auto', { dueOnly: true, lockHooks: {
      release: () => { holder.release?.(); holder.release = null; },
      reacquire: async () => {
        holder.release = await acquireDbLock(120000, -1);
        const cs = await syncDbFromTurso(30000);
        if (cs && cs.ok === false && !cs.restored) throw new Error('مزامنة Turso فشلت — أُوقف سحب القنوات');
        activateMainDb();
      },
    } }) : [];
    const realChange = results.some((r) => !r.metadataOnly)
      || totalChanges(db) - before > results.length;
    if (realChange) {
      bumpDbVersion(db);
      await backupDb();
    }
    // v433: قنوات بقية المشتركين تُسحب تلقائيًا أيضًا
    let tenantChanged = false;
    for (const workspaceId of allWorkspaceIds()) {
      if (workspaceId <= 1) continue;
      try {
        activateWorkspace(workspaceId);
        const dueB = Date.now() - 150 * 1000;
        if (!allChannels().some((c) => c.active
          && (!c.last_sync_at || Date.parse(c.last_sync_at) <= dueB))) continue;
        const beforeTenant = totalChanges(db);
        await syncAllChannels('auto', { dueOnly: true });
        tenantChanged = finalizeTenantBackground(workspaceId, beforeTenant) || tenantChanged;
      } catch (e) { console.warn(`تعذر سحب قنوات مساحة ${workspaceId}:`, e.message); }
    }
    activateMainDb();
    if (tenantChanged) await backupDb();
  } catch (e) { console.warn('تعذر السحب التلقائي لقنوات البيع:', e.message); }
  finally { holder.release?.(); }
}
setTimeout(() => { void runAutomaticChannelSync(); }, 30000).unref?.();
setInterval(() => { void runAutomaticChannelSync(); }, 3 * 60 * 1000).unref?.();

// الملغاة تُخفى افتراضيًا وحدها بعد 24 ساعة من إلغائها: مؤقّت خادم كل
// 15 دقيقة (وعند الإقلاع وفي bootstrap) حتى لا تنتظر فتح الواجهة،
// ويُنسخ إن تغيّر شيء كسحب القنوات تمامًا.
async function runAutoHideCancelled() {
  let release = null;
  try {
    release = await acquireDbLock(120000, -1);
    const cs = await syncDbFromTurso(30000);
    if (cs && cs.ok === false && !cs.restored) return;
    const before = totalChanges(db);
    autoHideCancelledOrders(db);
    if (totalChanges(db) !== before) {
      bumpDbVersion(db);
      await backupDb();
    }
  } catch (e) { console.warn('تعذر الإخفاء التلقائي للملغاة:', e.message); }
  finally { release?.(); }
}
setInterval(() => { void runAutoHideCancelled(); }, 15 * 60 * 1000).unref?.();

// أتمتة CRM بمؤقت خادم مستقل كل دقيقة، لا تنتظر فتح الواجهة أو
// تحديثها. على Vercel يعمل ما دامت نسخة الخادم حية؛ وكل تشغيل يفحص
// Turso أولًا ويُنسخ إن أنشأ تنبيهًا/مهمة/إعادة توزيع، كالمزامنات.
async function runAutomaticCrmAutomations() {
  let release = null;
  try {
    release = await acquireDbLock(120000, -1);
    const cs = await syncDbFromTurso(30000);
    if (cs && cs.ok === false && !cs.restored) return;
    activateMainDb(); ensureWorkspaceRegistry();
    const before = totalChanges(mainDb);
    workMonitorState(null);
    // كل صاحب بزنس مربوط بتيليغرام تُقيَّم مراقبة عمله ولو لم يفتح
    // المنصة، فتصله رسائل الأتمتة في محادثته هو لا محادثة غيره.
    for (const workspaceId of allWorkspaceIds()) {
      if (workspaceId <= 1) continue;
      try {
        activateWorkspace(workspaceId);
        const beforeTenant = totalChanges(db);
        autoHideCancelledOrders(db);
        workMonitorState(null);
        checkDeferredDueNotifications(true);
        finalizeTenantBackground(workspaceId, beforeTenant);
      } catch (e) { console.warn(`تعذرت أتمتة مساحة ${workspaceId}:`, e.message); }
    }
    activateMainDb();
    if (totalChanges(mainDb) !== before) {
      bumpDbVersion(mainDb);
      await backupDb();
    }
  } catch (e) { console.warn('تعذرت أتمتة CRM التلقائية:', e.message); }
  finally { release?.(); }
}
setTimeout(() => { void runAutomaticCrmAutomations(); }, 60000).unref?.();
setInterval(() => { void runAutomaticCrmAutomations(); }, 60 * 1000).unref?.();

// ---------- Ads Manager: سحب أوتوماتيكي كل 15 دقيقة + حفظ اللقطات ----------
// مؤقّت الخادم يسحب إنفاق كل اتصالات Meta Ads وحساباتها لكل فترات العرض
// ويحفظ لقطة لكل فترة في قاعدة البيانات؛ الواجهة المفتوحة تقرأ اللقطة
// صامتًا فتتحدث الخانات في مكانها دون توست ودون تحديث الصفحة. زر السحب
// اليدوي يبقى للسحب الفوري (force). احترام حدود Meta: سحب واحد فقط في
// المرة عبر طابور، والحسابات تسلسليًا، وخطأ التوكن/الصلاحيات يهدّئ ذلك
// الحساب ساعة كاملة في السحب الأوتوماتيكي فلا تتكرر المحاولة بعنف،
// وخطأ حد الطلبات يهدّئه نصف ساعة. السحب اليدوي وحده يتجاوز التهدئة.
const META_AUTO_INTERVAL_MS = Math.max(1000,
  Number(process.env.META_ADS_AUTO_SYNC_INTERVAL_MS) || 5 * 60 * 1000);
const META_SPEND_PRESETS = ['today', 'yesterday', 'last_3d', 'last_7d', 'last_14d', 'last_30d', 'last_90d', 'maximum'];
// v438 إعلانات: الدورة الأوتوماتيكية كانت تسحب ست فترات × كل الحسابات
// كل خمس دقائق (منها maximum الأثقل) فتقف طلبات الفترة المعروضة
// والسحب اليدوي خلفها؛ اليوم وآخر شهر أوتوماتيكيًا، وبقية الفترات
// تُسحب عند اختيارها في الواجهة (فحص الاستحقاق نفسه).
const META_AUTO_PRESETS = ['today', 'last_30d'];
// فترات Meta الجاهزة last_3d/last_7d/last_30d تعني أيامًا سابقة بلا
// اليوم، بينما فترات الواجهة تشمل اليوم (اليوم، آخر 3 أيام = اليوم
// وقبله يومان…). لذلك يُطلب الإنفاق بنطاق تاريخ صريح مطابق لفترة
// الواجهة حرفيًا بتوقيت الجزائر، لا بـdate_preset منزاح يومًا.
const META_PRESET_DAYS_BACK = { today: 0, yesterday: 1, last_3d: 2, last_7d: 6, last_14d: 13, last_30d: 29, last_90d: 89 };
function metaRangeForPreset(preset, from = '', to = '') {
  if (preset.startsWith('custom:')) return { since: from, until: to };
  if (!(preset in META_PRESET_DAYS_BACK)) return null; // maximum: بلا نطاق
  const back = META_PRESET_DAYS_BACK[preset];
  const endBack = preset === 'yesterday' ? 1 : 0;
  const day = (daysBack) => {
    const d = new Date(`${algiersToday()}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - daysBack);
    return d.toISOString().slice(0, 10);
  };
  return { since: day(back), until: day(endBack) };
}
// مفتاح اللقطة يشمل نطاقها: لقطة «اليوم» من أمس أو بنطاق قديم منزاح
// لا تُقرأ أبدًا كإنفاق فترة اليوم، بل تُسحب من جديد فورًا.
const metaSnapshotKey = (preset, from = '', to = '') => {
  const range = metaRangeForPreset(preset, from, to);
  return range ? `${preset}:${range.since}:${range.until}` : preset;
};
let metaAutoCycleRunning = false;
// v438 إعلانات: طابور بأولوية — السحب اليدوي (force) يتقدم على
// دورات الأوتوماتيكي المنتظرة بدل الوقوف خلف ست فترات × كل الحسابات،
// وسحب واحد جارٍ في المرة كما كان حرفيًا.
const metaSyncPending = [];
let metaSyncRunning = false;
function enqueueMetaSync(task, priority = 0) {
  return new Promise((resolve, reject) => {
    metaSyncPending.push({ task, priority, resolve, reject });
    if (metaSyncRunning) return;
    metaSyncRunning = true;
    (async () => {
      while (metaSyncPending.length) {
        let best = 0;
        for (let i = 1; i < metaSyncPending.length; i++)
          if (metaSyncPending[i].priority > metaSyncPending[best].priority) best = i;
        const item = metaSyncPending.splice(best, 1)[0];
        try { item.resolve(await item.task()); } catch (e) { item.reject(e); }
      }
      metaSyncRunning = false;
    })();
  });
}
const parseJsonArray = (raw) => {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};
function collectMetaSources() {
  const sources = [];
  for (const conn of listMetaConnections(db)) {
    if (!conn.active) continue;
    const pub = publicMetaConnection(conn);
    const token = decryptSecret(APP_SECRET, conn.token_enc);
    if (token && pub.adAccounts.length) {
      sources.push({ token, accounts: pub.adAccounts, connectionId: conn.id, connectionName: pub.name });
    }
  }
  const envToken = activeWorkspaceId > 1 ? '' : envValue('MetaToken') || envValue('META_ACCESS_TOKEN');
  if (envToken) {
    let legacyAccounts = [];
    try { legacyAccounts = JSON.parse(getSetting(db, 'adAccounts', '[]')); } catch { /* */ }
    if (legacyAccounts.length) {
      sources.push({ token: envToken, accounts: legacyAccounts, connectionId: null, connectionName: 'MetaToken' });
    }
  }
  return sources;
}
const metaSourceAccounts = (sources) => [...new Set(sources
  .flatMap((s) => s.accounts.map((a) => String(a).replace(/^act_/, ''))))];
function readMetaSnapshot(preset, from = '', to = '') {
  const row = db.prepare('SELECT * FROM meta_spend_snapshots WHERE preset = ?')
    .get(metaSnapshotKey(preset, from, to));
  if (!row) return null;
  const campaigns = dedupeMetaCampaigns(parseJsonArray(row.campaigns_json));
  const accountTotals = dedupeMetaAccountTotals(parseJsonArray(row.account_totals_json));
  return {
    preset: row.preset,
    fetchedAt: row.fetched_at || null,
    lastAttemptAt: row.last_attempt_at || null,
    campaigns,
    accountTotals,
    errors: parseJsonArray(row.errors_json),
    accounts: parseJsonArray(row.accounts_json),
    // v452: يُشتق من مجاميع الحسابات بعملاتها، لا من عمود قديم
    // جمع عدديًا عبر عملات مختلطة؛ المختلط/الفارغ null
    grossSpend: metaGrossSpend(accountTotals.length
      ? accountTotals : metaAccountTotalsFromCampaigns(campaigns)),
  };
}
function metaSnapshotResponse(snapshot, preset, extra = {}) {
  const campaigns = dedupeMetaCampaigns(snapshot?.campaigns || []);
  // v439: المجموع الكلي من مجموع مستوى الحساب كما يعرضه Ads Manager
  // لكل حساب مرة واحدة، لا جمع صفوف الحملات (تكرار/حملة محذوفة يفرّقانه).
  // لقطة قديمة بلا مجاميع حسابات: تُشتق من حملاتها بعد منع التكرار.
  let accountTotals = dedupeMetaAccountTotals(snapshot?.accountTotals || []);
  if (!accountTotals.length && campaigns.length)
    accountTotals = metaAccountTotalsFromCampaigns(campaigns);
  const attribution = attributeCampaignSpend(listCatalog(db), campaigns);
  const lastAt = Date.parse(snapshot?.fetchedAt || snapshot?.lastAttemptAt || '') || 0;
  return {
    campaigns, preset, errors: snapshot?.errors || [],
    fetchedAt: snapshot?.fetchedAt || null,
    lastAttemptAt: snapshot?.lastAttemptAt || null,
    accounts: snapshot?.accounts || [],
    // v452: لا مجموع مختلط العملات (10 USD + 20 EUR + 30 فارغة
    // ليست 60): null عند الاختلاط/الفراغ، والتفصيل لكل حساب
    // بعملته في accountTotals، والربح في الواجهة USD وحيدة فقط
    grossSpend: metaGrossSpend(accountTotals),
    grossSpendCurrency: metaSpendCurrency(accountTotals),
    accountTotals,
    currencies: [...new Set(accountTotals.map((t) => t.currency).filter(Boolean))],
    range: metaRangeForPreset(preset, extra.from || '', extra.to || ''),
    // v472: الرد كان يكرر كل حملة ثلاث مرات (campaigns وداخل
    // byProduct وunassigned) والواجهة لا تستعمل من byProduct إلا
    // اسم المنتج وإنفاقه؛ تُرسل المجاميع فقط بنفس الأرقام.
    byProduct: attribution.byProduct.map(({ campaigns: _c, ...rest }) => rest),
    unassigned: [],
    totalSpend: metaGrossSpend(accountTotals) === null ? null : attribution.totalSpend,
    unassignedSpend: metaGrossSpend(accountTotals) === null ? null : attribution.unassignedSpend,
    autoSyncIntervalMs: META_AUTO_INTERVAL_MS,
    nextAutoSyncAt: lastAt ? new Date(lastAt + META_AUTO_INTERVAL_MS).toISOString() : null,
    ...extra,
  };
}
function metaSnapshotDue(snapshot, accounts) {
  if (!snapshot) return true;
  const sameAccounts = [...(snapshot.accounts || [])].sort().join(',')
    === [...accounts].sort().join(',');
  if (!sameAccounts) return true;
  const lastAt = Math.max(Date.parse(snapshot.fetchedAt || '') || 0,
    Date.parse(snapshot.lastAttemptAt || '') || 0);
  return !lastAt || Date.now() - lastAt >= META_AUTO_INTERVAL_MS;
}
function readMetaCooldowns() {
  try {
    const v = JSON.parse(getSetting(db, 'metaAdsCooldowns', '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
// خطأ توكن/صلاحيات برسالة عربية واضحة + مدة تهدئة للسحب الأوتوماتيكي
function metaErrorInfo(id, err) {
  const code = Number(err?.code || 0);
  const sub = Number(err?.error_subcode || 0);
  if (code === 190 || sub === 463 || sub === 467) {
    return { cooldownMs: 60 * 60 * 1000,
      text: `الحساب ${id}: التوكن منتهي أو غير صالح — جدّد التوكن في قسم التطبيقات (Meta Ads) ثم اسحب من جديد` };
  }
  if (code === 10 || code === 200 || code === 294 || /permission|ads_read/i.test(err?.message || '')) {
    return { cooldownMs: 60 * 60 * 1000,
      text: `الحساب ${id}: التوكن بلا صلاحية قراءة الإعلانات (ads_read) أو الحساب غير مسند له — أصلح الصلاحية ثم اسحب من جديد` };
  }
  if (code === 17 || code === 32 || code === 613) {
    return { cooldownMs: 30 * 60 * 1000,
      text: `الحساب ${id}: ميتا حدّت الطلبات مؤقتًا — انتظر قليلًا ثم اسحب من جديد` };
  }
  return { cooldownMs: 0, text: `الحساب ${id}: ${err?.message || 'خطأ من ميتا'}` };
}
// سحب فترة واحدة وحفظ لقطتها. لا يُستدعى إلا داخل طابور metaSyncQueue
// (سحب واحد في المرة)، ولا يمسك قفل قاعدة البيانات أثناء طلبات Meta حتى
// لا تتجمد الواجهة؛ القفل لقراءة المصادر/اللقطة قبلًا وللحفظ بعدًا فقط.
async function performMetaSpendSync(preset, { force = false, automatic = false, from = '', to = '', connectionId = null, workspaceId = 1 } = {}) {
  let sources = [], previous = null, cooldowns = {};
  let release = await acquireDbLock();
  try {
    await syncDbFromTurso();
    activateWorkspace(workspaceId);
    sources = collectMetaSources();
    if (connectionId !== null && connectionId !== undefined) {
      const allSources = sources;
      sources = allSources.filter((x) => Number(x.connectionId) === Number(connectionId));
      if (!sources.length) {
        const conn = listMetaConnections(db).find((x) => Number(x.id) === Number(connectionId));
        throw Object.assign(new Error(conn
          ? `تطبيق «${publicMetaConnection(conn).name}» موقوف أو بلا توكن/حسابات إعلانية`
          : 'تطبيق الإعلانات غير موجود'), { status: conn ? 400 : 404 });
      }
      // حسابات اللقطة كل المصادر، حتى لا تُحذف حملات التطبيقات الأخرى
      sources.allAccounts = metaSourceAccounts(allSources);
    }
    previous = readMetaSnapshot(preset, from, to);
    cooldowns = readMetaCooldowns();
  } finally { release(); }
  if (!sources.length) {
    return { configured: false, success: false, snapshot: previous,
      errors: ['Meta Ads غير مربوط بعد: أضف التوكن وحساباته من قسم التطبيقات'] };
  }
  const accounts = sources.allAccounts || metaSourceAccounts(sources);
  // v438 إعلانات: فحص الاستحقاق يُعاد داخل الطابور؛ طلبات الخلفية
  // المتكررة (كل دقيقة/تركيز) لنفس الفترة كانت كلها تسحب من ميتا
  // تباعًا رغم أن أولها حدّث اللقطة للتو.
  if (!force && connectionId === null || (!force && connectionId === undefined)) {
    if (previous && !metaSnapshotDue(previous, accounts)) {
      let response = null;
      const release2 = await acquireDbLock();
      try {
        await syncDbFromTurso();
        activateWorkspace(workspaceId);
        response = metaSnapshotResponse(previous, preset, { cached: true, stale: !previous.fetchedAt, from, to });
      } finally { release2(); }
      return { configured: true, success: true, snapshot: previous, response, errors: previous.errors || [] };
    }
  }
  const graphBaseRaw = (process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');
  let graphBase = '';
  try {
    const graphUrl = new URL(graphBaseRaw);
    const localTest = process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1'
      && ['localhost','127.0.0.1','::1'].includes(graphUrl.hostname.toLowerCase());
    if ((graphUrl.protocol !== 'https:' && !(localTest && graphUrl.protocol === 'http:'))
      || graphUrl.username || graphUrl.password) throw new Error('bad graph base');
    graphBase = graphUrl.toString().replace(/\/$/, '');
  } catch {
    return { configured: true, success: false, snapshot: previous,
      errors: ['رابط Meta Graph في إعدادات الخادم غير آمن أو غير صالح'] };
  }
  const successful = new Set();
  const failedOrSkipped = new Set();
  const freshCampaigns = [];
  const freshAccountTotals = [];
  let errors = [];
  const cooldownUpdates = new Map(); // مفتاح -> {until,error} أو null للمسح
  // v472: الحسابات كانت تُسحب تسلسليًا حسابًا بعد حساب، وكل حساب
  // ينتظر صفحات حملاته ثم طلب مجموع الحساب بعده، فتتضاعف المهلة
  // بعدد الحسابات. الآن: حتى 3 حسابات بالتوازي، ومجموع الحساب
  // يُطلب بالتوازي مع صفحات حملاته، وصفحات الحملات 500 بدل 200.
  // الأرقام والحسابات نفسها حرفيًا: نفس الطلبات والمجاميع ومنع
  // التكرار والتهدئة، واتصال ثانٍ لنفس الحساب يبقى احتياطًا يُجرَّب
  // فقط إن فشل الأول كما كان، وترتيب النتائج بترتيب الحسابات الأول.
  const metaJobs = [];
  const metaJobByAccount = new Map();
  for (const source of sources) {
    for (const acc of source.accounts) {
      const id = String(acc).replace(/^act_/, '');
      let job = metaJobByAccount.get(id);
      if (!job) { job = { id, attempts: [] }; metaJobByAccount.set(id, job); metaJobs.push(job); }
      if (!job.attempts.some((s) => (s.connectionId ?? 'env') === (source.connectionId ?? 'env')))
        job.attempts.push(source);
    }
  }
  const runMetaAccountJob = async (job) => {
    const id = job.id;
    const jobErrors = [];
    for (const source of job.attempts) {
      const cooldownKey = `${source.connectionId ?? 'env'}:${id}`;
      const cooldown = cooldowns[cooldownKey];
      if (automatic && !force && cooldown && Date.parse(cooldown.until || '') > Date.now()) {
        // تهدئة خطأ توكن/حد طلبات: لا طلب لميتا لهذا الحساب في هذه الدورة
        if (cooldown.error) jobErrors.push(cooldown.error);
        continue;
      }
      const accountCampaigns = [];
      let accountError = null;
      const metaRange = metaRangeForPreset(preset, from, to);
      const dateQuery = metaRange
        ? `time_range=${encodeURIComponent(JSON.stringify(metaRange))}`
        : `date_preset=${preset}`;
      // مجموع مستوى الحساب بالتوازي مع صفحات الحملات لا بعدها؛
      // فشله وحده لا يُسقط الحساب (البديل جمع حملاته أدناه)،
      // وإن فشلت الحملات يُهمل مجموعه كما كان حرفيًا.
      const accountTotalPromise = (async () => {
        try {
          const ar = await fetch(`${graphBase}/act_${id}/insights?level=account&fields=spend,account_currency&${dateQuery}`,
            { headers: { Authorization: `Bearer ${source.token}` },
              signal: AbortSignal.timeout(20000), redirect: 'error' });
          const aj = await readLimitedJson(ar, 1024 * 1024, 'Meta Ads');
          if (ar.ok && aj && typeof aj === 'object' && !aj.error && Array.isArray(aj.data)) {
            return { accountId: id, connectionId: source.connectionId,
              spend: aj.data.reduce((a, row) => a + (Number(row?.spend) || 0), 0),
              currency: aj.data.find((row) => row?.account_currency)?.account_currency || '' };
          }
        } catch { /* بديل الحملات أدناه */ }
        return null;
      })();
      let nextUrl = `${graphBase}/act_${id}/insights?level=campaign&fields=campaign_id,campaign_name,spend,impressions,clicks,actions,account_currency&${dateQuery}&limit=500`;
      // كل صفحات الحملات، لا أول صفحة فقط
      for (let page = 0; nextUrl && page < 20; page++) {
        // لا يتبع paging.next لمضيف آخر ومعه التوكن أبدًا
        try {
          if (new URL(nextUrl).origin !== new URL(graphBase).origin) {
            accountError = { cooldownMs: 0, text: `الحساب ${id}: رابط تصفح Meta غير موثوق، أوقف السحب` };
            break;
          }
        } catch {
          accountError = { cooldownMs: 0, text: `الحساب ${id}: رابط تصفح Meta غير صالح، أوقف السحب` };
          break;
        }
        let r;
        try {
          r = await fetch(nextUrl, { headers: { Authorization: `Bearer ${source.token}` },
            signal: AbortSignal.timeout(20000), redirect: 'error' });
        } catch {
          accountError = { cooldownMs: 0,
            text: `الحساب ${id}: تعذر الاتصال بميتا أو انتهت المهلة، حاول مجددًا` };
          break;
        }
        const j = await readLimitedJson(r, 10 * 1024 * 1024, 'Meta Ads');
        if (!j || typeof j !== 'object' || Array.isArray(j)) {
          accountError = { cooldownMs: 0,
            text: `الحساب ${id}: رد Meta غير صالح (${r.status})، بقيت اللقطة السابقة` };
          break;
        }
        if (j.error) { accountError = metaErrorInfo(id, j.error); break; }
        if (!r.ok || !Array.isArray(j.data)
          || j.data.some((row) => !row || typeof row !== 'object' || Array.isArray(row)
            || (row.actions !== undefined && !Array.isArray(row.actions))
            || !Number.isFinite(Number(row.spend ?? 0))
            || !Number.isFinite(Number(row.impressions ?? 0))
            || !Number.isFinite(Number(row.clicks ?? 0)))) {
          accountError = { cooldownMs: 0,
            text: `الحساب ${id}: رد Meta غير صالح (${r.status})، بقيت اللقطة السابقة` };
          break;
        }
        for (const row of j.data || []) accountCampaigns.push({ accountId: id, campaignId: row.campaign_id,
          connectionId: source.connectionId,
          name: row.campaign_name, spend: Number(row.spend || 0),
          currency: row.account_currency || '', impressions: Number(row.impressions || 0),
          clicks: Number(row.clicks || 0),
          purchases: (Array.isArray(row.actions) ? row.actions : [])
            .filter((a) => a && typeof a === 'object' && a.action_type === 'offsite_conversion.fb_pixel_purchase')
            .reduce((a, x) => a + (Number.isFinite(Number(x.value)) ? Number(x.value) : 0), 0) });
        nextUrl = j.paging?.next || null;
      }
      if (accountError) {
        jobErrors.push(accountError.text);
        if (accountError.cooldownMs) {
          cooldownUpdates.set(cooldownKey, {
            until: new Date(Date.now() + accountError.cooldownMs).toISOString(),
            error: accountError.text,
          });
        }
        continue; // اتصال آخر لنفس الحساب إن وجد، كما كان
      }
      // v439: مجموع الحساب نفسه من Meta (level=account) هو ما يعرضه
      // Ads Manager كليًا؛ جمع الحملات قد يزيد بتكرار صف أو ينقص
      // بحملة محذوفة.
      let accountTotal = await accountTotalPromise;
      if (accountTotal && !accountTotal.currency)
        accountTotal.currency = accountCampaigns.find((c) => c.currency)?.currency || '';
      if (!accountTotal) {
        accountTotal = metaAccountTotalsFromCampaigns(accountCampaigns)[0]
          || { accountId: id, connectionId: source.connectionId, spend: 0, currency: '' };
        accountTotal.connectionId = source.connectionId;
      }
      cooldownUpdates.set(cooldownKey, null);
      return { id, ok: true, campaigns: accountCampaigns, accountTotal, errors: [] };
    }
    return { id, ok: false, campaigns: [], accountTotal: null, errors: jobErrors };
  };
  const metaJobResults = new Array(metaJobs.length);
  let metaJobNext = 0;
  await Promise.all(Array.from(
    { length: Math.min(3, metaJobs.length) }, async () => {
      while (metaJobNext < metaJobs.length) {
        const i = metaJobNext++;
        metaJobResults[i] = await runMetaAccountJob(metaJobs[i]);
      }
    }));
  for (const result of metaJobResults) {
    if (result.ok) {
      successful.add(result.id);
      // نجاح اتصال لاحق يمحو خطأ الاتصال الفاشل لنفس الحساب،
      // فلا يبقى «سحب جزئي» كاذبًا والبيانات محدثة فعلًا.
      errors = errors.filter((text) => !text.startsWith(`الحساب ${result.id}:`));
      freshCampaigns.push(...result.campaigns);
      if (result.accountTotal) freshAccountTotals.push(result.accountTotal);
    } else {
      failedOrSkipped.add(result.id);
      errors.push(...result.errors);
    }
  }
  const success = successful.size > 0;
  // حساب فشل/مهدّأ تبقى حملاته من اللقطة السابقة كما هي مع تنبيه بالخطأ،
  // فلا يهبط الإنفاق فجأة لصفر بسبب توكن حساب واحد
  const selectedAccounts = new Set(metaSourceAccounts(sources));
  const keptCampaigns = (previous?.campaigns || [])
    .filter((c) => accounts.includes(String(c.accountId))
      && (!selectedAccounts.has(String(c.accountId)) || failedOrSkipped.has(String(c.accountId))));
  const campaigns = dedupeMetaCampaigns(success
    ? [...freshCampaigns, ...keptCampaigns] : (previous?.campaigns || []));
  const keptTotals = dedupeMetaAccountTotals(previous?.accountTotals || [])
    .filter((t) => accounts.includes(String(t.accountId))
      && (!selectedAccounts.has(String(t.accountId)) || failedOrSkipped.has(String(t.accountId))));
  const accountTotals = success
    ? dedupeMetaAccountTotals([...freshAccountTotals,
        ...(keptTotals.length ? keptTotals
          : metaAccountTotalsFromCampaigns(keptCampaigns))])
    : dedupeMetaAccountTotals(previous?.accountTotals || []);
  const uniqueErrors = [...new Set(errors)];
  const attemptAt = nowIso();
  const snapshot = {
    preset,
    fetchedAt: success ? attemptAt : (previous?.fetchedAt || null),
    lastAttemptAt: attemptAt,
    campaigns, accountTotals, errors: uniqueErrors, accounts,
    // v452: null عند اختلاط العملات/فراغها لا مجموع عددي مختلط
    grossSpend: metaGrossSpend(accountTotals.length
      ? accountTotals : metaAccountTotalsFromCampaigns(campaigns)),
  };
  let response = null;
  release = await acquireDbLock();
  try {
    await syncDbFromTurso();
    activateWorkspace(workspaceId);
    const before = totalChanges(db);
    db.prepare(`INSERT INTO meta_spend_snapshots
      (preset, fetched_at, last_attempt_at, campaigns_json, errors_json, accounts_json, gross_spend, account_totals_json, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(preset) DO UPDATE SET fetched_at=excluded.fetched_at,
        last_attempt_at=excluded.last_attempt_at, campaigns_json=excluded.campaigns_json,
        errors_json=excluded.errors_json, accounts_json=excluded.accounts_json,
        gross_spend=excluded.gross_spend, account_totals_json=excluded.account_totals_json,
        updated_at=excluded.updated_at`)
      .run(metaSnapshotKey(preset, from, to), snapshot.fetchedAt, snapshot.lastAttemptAt, JSON.stringify(campaigns),
        JSON.stringify(uniqueErrors), JSON.stringify(accounts),
        // عمود gross_spend NOT NULL تاريخيًا؛ الرد يُشتق دائمًا من
        // account_totals_json بعملاتها فلا يظهر هذا الصفر مجموعًا
        snapshot.grossSpend ?? 0,
        JSON.stringify(accountTotals), attemptAt);
    if (cooldownUpdates.size) {
      const current = readMetaCooldowns();
      for (const [key, value] of cooldownUpdates) {
        if (value) current[key] = value; else delete current[key];
      }
      setSetting(db, 'metaAdsCooldowns', JSON.stringify(current));
    }
    setSetting(db, 'metaAdsLastAttemptAt', attemptAt);
    if (success) setSetting(db, 'metaAdsLastSuccessAt', attemptAt);
    setSetting(db, 'metaAdsLastError', uniqueErrors[0] || '');
    response = metaSnapshotResponse(snapshot, preset, { cached: false, stale: !success, from, to });
    if (connectionId !== null && connectionId !== undefined) {
      const appCampaigns = campaigns.filter((c) => Number(c.connectionId) === Number(connectionId)
        || (!c.connectionId && selectedAccounts.has(String(c.accountId))));
      const appAccountTotals = dedupeMetaAccountTotals(accountTotals
        .filter((t) => selectedAccounts.has(String(t.accountId))));
      response = { ...response, connectionId: Number(connectionId),
        connectionName: sources[0]?.connectionName || '', appCampaigns,
        // v452: appSpend كـgrossSpend: null عند الاختلاط/الفراغ
        // مع تفصيل حسابات التطبيق كلٌّ بعملته
        appSpend: metaGrossSpend(appAccountTotals),
        appCurrency: metaSpendCurrency(appAccountTotals),
        appAccountTotals };
    }
    if (totalChanges(db) !== before) {
      bumpDbVersion(db);
      await backupDb();
    }
  } finally { release(); }
  // فشل كل الحسابات في سحب يدوي خطأ صريح كما كان؛ الأوتوماتيكي يبقي
  // اللقطة السابقة ويسجل المحاولة/التهدئة دون إزعاج
  if (force && !success) {
    throw Object.assign(new Error(uniqueErrors.join(' · ') || 'تعذر سحب بيانات Ads Manager'),
      { status: 502, snapshot, response });
  }
  return { configured: true, success, snapshot, response, errors: uniqueErrors };
}
const syncMetaSpendPreset = (preset, options = {}) =>
  enqueueMetaSync(() => performMetaSpendSync(preset, options), options.force ? 1 : 0);
// دورة أوتوماتيكية: الفترات المستحقة فقط (لقطتها أقدم من 5 دقائق أو
// حساباتها تغيّرت)، فترة بعد فترة داخل نفس الطابور فلا يتداخل سحبان
async function runAutomaticMetaSync() {
  if (metaAutoCycleRunning) return;
  metaAutoCycleRunning = true;
  try {
    let duePresets = [];
    const release = await acquireDbLock();
    try {
      await syncDbFromTurso(30000);
      activateMainDb();
      const sources = collectMetaSources();
      if (!sources.length) return;
      const accounts = metaSourceAccounts(sources);
      duePresets = META_AUTO_PRESETS.filter((preset) =>
        metaSnapshotDue(readMetaSnapshot(preset), accounts));
    } finally { release(); }
    for (const preset of duePresets) {
      await syncMetaSpendPreset(preset, { automatic: true, workspaceId: 1 });
    }
  } catch (e) {
    console.warn('تعذر السحب الأوتوماتيكي من Ads Manager:', e.message);
  } finally { metaAutoCycleRunning = false; }
}
setTimeout(() => { void runAutomaticMetaSync(); },
  Math.min(META_AUTO_INTERVAL_MS, 45000)).unref?.();
setInterval(() => { void runAutomaticMetaSync(); }, META_AUTO_INTERVAL_MS).unref?.();

// ---------- الخادم ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2' };

const staticCache = new Map();
let lastBootstrapMaintenanceAt = 0;
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  // v433: بكسلات المتجر وحدها مسموحة في صفحات المتجر؛ بقية المنصة
  // تبقى مغلقة كما كانت. كانت CSP تحجب Meta/TikTok تمامًا فلا حدث يصل.
  const isStorefrontPage = /^\/(shop\/|product\/|storefront\.html)/.test(String(req.url || '').split('?')[0]);
  res.setHeader('Content-Security-Policy', isStorefrontPage
    ? "default-src 'self'; script-src 'self' https://connect.facebook.net https://analytics.tiktok.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://www.facebook.com https://connect.facebook.net https://analytics.tiktok.com https://*.tiktok.com; worker-src 'self'; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; frame-src https://www.rednote.com"
    : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; frame-src https://www.rednote.com");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (process.env.VERCEL || (trustProxyHeaders() && req.headers['x-forwarded-proto'] === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ error: 'رابط الطلب غير صالح' })); }
  const path = url.pathname;
  try {
    if (!path.startsWith('/api/')) {
      // روابط نظيفة بلا #: /overview و/orders و/product/… تخدم هيكل
      // المنصة نفسه، فيعمل التحديث والفتح المباشر والرجوع/التقدم.
      const SPA_ROUTES = ['login','store','overview','orders','search','earnings','products','shipments','fees','inventory','payouts','channels','apps','members','subscriptions','delivery-companies','settings','annonces','winning-products'];
      const rawSegs = path.replace(/^\//, '').split('/');
      const segs = rawSegs.length > 1 && rawSegs[rawSegs.length - 1] === '' ? rawSegs.slice(0, -1) : rawSegs;
      let decodedSegs;
      try { decodedSegs = segs.map((seg) => decodeURIComponent(seg)); }
      catch { return sendStatusPage(res, 404, 'الرابط غير موجود', 'هذا الرابط غير صالح أو غير موجود.'); }
      const seg = decodedSegs[0] || '';
      const publicDir = join(ROOT, 'public');
      const staticFile = path.slice(1);
      const staticFull = resolve(join(publicDir, staticFile));
      const isStaticFile = !!staticFile && !staticFile.includes('/')
        && staticFull.startsWith(publicDir + sep) && existsSync(staticFull) && statSync(staticFull).isFile();
      // v407 ميلود: بادئة مكررة /miloud26/miloud26/login لا تبقى
      // أبدًا؛ تُصحَّح فورًا لرابط واحد نظيف ثم يحسمه منطق المسار.
      if (decodedSegs.length >= 2 && seg && decodedSegs[1] === seg
        && !SPA_ROUTES.includes(seg) && !['product', 'pricing', 'privacy', 'signup'].includes(seg)
        && !seg.includes('.')) {
        const dupView = decodedSegs[2] || 'overview';
        const dupUser = (dupView === 'login' || dupView === 'signup')
          ? sessionUserFromRequest(mainDb, req) : null;
        if (dupUser) return sendRedirect(res, safeHomeForUser(dupUser));
        return sendRedirect(res, '/' + decodedSegs.slice(1).map(encodeURIComponent).join('/') + url.search);
      }
      // v407: روابط الدخول/التسجيل بكل صيغها (/login و/signup
      // و/<username>/login و/<username>/signup): مسجل الدخول يُوجَّه
      // للوحته مباشرة، وبعد الخروج وحده تظهر الفورم عاديًا.
      const authView = (decodedSegs.length === 1 && ['login', 'signup'].includes(seg)) ? seg
        : (decodedSegs.length === 2 && ['login', 'signup'].includes(decodedSegs[1]) && seg
          && !SPA_ROUTES.includes(seg) && seg !== 'product'
          && !['pricing', 'privacy', 'signup'].includes(seg) && !isStaticFile) ? decodedSegs[1] : '';
      let authFile = '';
      if (authView) {
        const readAccess = () => decodedSegs.length === 2
          ? tenantPageAccess(req, seg, authView) : routeAccess(req, authView);
        let access = readAccess();
        if (access.status !== 302 && tursoConfigured()) {
          const releaseAuthLock = await acquireDbLock(30000, 1);
          try {
            await syncDbFromTurso(access.status === 404 ? 0 : 30000);
            activateMainDb(); access = readAccess();
          } finally { releaseAuthLock(); }
        }
        if (access.status === 302) return sendRedirect(res, access.location);
        if (access.status !== 200) return sendStatusPage(res, access.status, access.title, access.message, access.links);
        authFile = authView === 'signup' ? 'signup.html' : 'index.html';
      }
      // رابط مخصص بمسار: /<username>/overview و/<username>/orders…
      // لا يُفتح إلا إن كانت مساحة العمل موجودة فعلًا، ولا يحوّل
      // صاحب جلسة أخرى صامتًا إلى لوحته من رابط غيره أو رابط وهمي.
      const tenantRoute = !!seg && !authView && !SPA_ROUTES.includes(seg) && seg !== 'product'
        && !['pricing', 'privacy', 'signup'].includes(seg) && !isStaticFile
        && (decodedSegs.length === 1
          || (decodedSegs.length === 2 && SPA_ROUTES.includes(decodedSegs[1]))
          || (decodedSegs.length === 3 && decodedSegs[1] === 'product' && !!decodedSegs[2]));
      // رابط المتجر subdomain: https://<username>.korvex-solution.vercel.app/
      // الكود يخدمه فور توفر wildcard (نطاق خاص)؛ تحت vercel.app
      // المضيف الفرعي لا يُحلّ في DNS فالرابط العامل /shop/<username>.
      const reqHost = String(req.headers.host || '').split(':')[0].toLowerCase();
      const subOwner = reqHost.endsWith('.' + PUBLIC_BASE_DOMAIN)
        ? reqHost.slice(0, -(PUBLIC_BASE_DOMAIN.length + 1)) : '';
      const isSubShop = !!subOwner && !subOwner.includes('.')
        && (path === '/' || (decodedSegs.length === 2 && seg === 'product' && !!decodedSegs[1]));
      if (tenantRoute && !isSubShop) {
        const view = decodedSegs.length === 1 ? 'overview'
          : decodedSegs[1] === 'product' ? 'product' : decodedSegs[1];
        const access = tenantPageAccess(req, seg, view);
        if (access.status === 302) return sendRedirect(res, access.location);
        if (access.status !== 200) return sendStatusPage(res, access.status, access.title, access.message, access.links);
      } else if (!isSubShop && ((decodedSegs.length === 1 && SPA_ROUTES.includes(seg) && seg !== 'login')
        || (decodedSegs.length === 2 && seg === 'product' && !!decodedSegs[1]))) {
        const view = seg === 'product' ? 'product' : seg;
        const access = routeAccess(req, view);
        if (access.status === 302) return sendRedirect(res, access.location);
        if (access.status !== 200) return sendStatusPage(res, access.status, access.title, access.message, access.links);
      }
      const isSpa = (decodedSegs.length === 1 && SPA_ROUTES.includes(seg))
        || (decodedSegs.length === 2 && seg === 'product' && !!decodedSegs[1])
        || tenantRoute;
      // لا source maps ولا ملفات إعدادات/مصدر عبر الرابط العام أبدًا
      if (/\.(map|env|ya?ml|toml|lock|md|mjs|cjs|ts|tsx|jsx)$/i.test(staticFile) || staticFile.startsWith('.')) {
        return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
      }
      if (['index.html','landing.html','pricing.html','privacy.html','signup.html','storefront.html','winning-products.html'].includes(staticFile)) {
        return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
      }
      // v409: واجهة متجر الزبائن العامة /shop/<username> وصفحة
      // منتجه /shop/<username>/product/<code> بلا تسجيل دخول.
      const isShop = isSubShop || (seg === 'shop' && decodedSegs.length >= 2 && !!decodedSegs[1]);
      // v494: صفحة المنتجات المربحة خارج public/ أصلًا حتى لا يخدمها
      // Vercel كملف ثابت عام؛ لا تصل إلا بعد حارس الجلسة والاشتراك أعلاه،
      // من الرابط العام لحساب صاحب الجلسة أو من رابطه الشخصي المخصص.
      const isWinning = seg === 'winning-products'
        || (tenantRoute && decodedSegs[1] === 'winning-products');
      const file = authFile || (isShop ? 'storefront.html' : path === '/' ? 'landing.html' : path === '/pricing' || path === '/pricing/' ? 'pricing.html' : path === '/privacy' || path === '/privacy/' ? 'privacy.html' : path === '/signup' || path === '/signup/' ? 'signup.html' : isWinning ? 'winning-products.html' : isSpa ? 'index.html' : staticFile);
      const full = isWinning && !authFile
        ? resolve(join(ROOT, 'private', 'winning-products.html'))
        : resolve(join(publicDir, file));
      const privateWinning = resolve(join(ROOT, 'private', 'winning-products.html'));
      if (!((full === publicDir || full.startsWith(publicDir + sep)) || full === privateWinning)
        || !existsSync(full) || !statSync(full).isFile()) {
        return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
      }
      const cacheControl = isWinning && !authFile ? 'private, no-store'
        : url.searchParams.has('v')
        ? 'public, max-age=31536000, immutable'
        : file === 'index.html' || file === 'landing.html' || file === 'pricing.html' || file === 'privacy.html' || file === 'signup.html' || file === 'storefront.html' || file === 'winning-products.html' ? 'no-cache' : 'public, max-age=3600';
      // كاش ذاكرة + gzip للأصول النصية: لا قراءة قرص ولا بايتات زائدة
      // عند كل فتح، خاصة app.js وbrand.css الكبيرين.
      let entry = staticCache.get(full);
      if (!entry) { const buf = readFileSync(full); entry = { buf, gz: /\.(js|css|html|json|svg|webmanifest)$/.test(file) ? gzipSync(buf) : null }; staticCache.set(full, entry); }
      const headers = { 'Content-Type': MIME[extname(full)] || (file.endsWith('.webmanifest') ? 'application/manifest+json' : 'application/octet-stream'), 'Cache-Control': cacheControl, Vary: 'Accept-Encoding' };
      if (entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
        headers['Content-Encoding'] = 'gzip'; headers['Content-Length'] = entry.gz.length;
        res.writeHead(200, headers); return res.end(entry.gz);
      }
      headers['Content-Length'] = entry.buf.length;
      res.writeHead(200, headers); return res.end(entry.buf);
    }

    // على Vercel تصل الروابط المخصصة والمجهولة إلى هنا عبر rewrites،
    // فيتحقق الخادم من وجود مساحة العمل ومن جلسة صاحبها قبل خدمة
    // هيكل المنصة؛ الرابط الوهمي 404 صريح ولا يدخل لوحة أي حساب.
    if (path === '/api/health' && req.method === 'GET') {
      let phoneRatios = null;
      try {
        const raw = getSetting(mainDb, PHONE_RATIOS_PRESERVED_20261230_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed) phoneRatios = { source: parsed.source || '',
          phones: Number(parsed.phones) || 0,
          outcomes: Number(parsed.outcomes) || 0 };
      } catch { /* علامة النسب إضافية في health */ }
      return sendJson(res, 200, { ok: true, version: 494,
        turso: tursoConfigured(), sync: lastTursoSyncDiag, phoneRatios });
    }
    if (path === '/api/not-found') {
      return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
    }
    if (path === '/api/app-page') {
      const view = String(url.searchParams.get('view') || 'overview');
      if (![...ADMIN_VIEWS, ...CONFIRMATION_VIEWS, 'login', 'signup'].includes(view)) {
        return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
      }
      let access = routeAccess(req, view);
      // صفحة دخول/تسجيل بلا جلسة محليًا قد تكون الجلسة في جيل أحدث
      // عند نسخة خادم أخرى: زامِن ثم أعد الفحص قبل عرض الفورم.
      if ((access.status !== 200 || ((view === 'login' || view === 'signup') && !access.user))
        && tursoConfigured()) {
        const releasePageLock = await acquireDbLock(30000, 1);
        try { await syncDbFromTurso(30000); activateMainDb(); access = routeAccess(req, view); }
        finally { releasePageLock(); }
      }
      if (access.status === 302) return sendRedirect(res, access.location);
      if (access.status !== 200) return sendStatusPage(res, access.status, access.title, access.message, access.links);
      const pageHtml = view === 'winning-products'
        ? readFileSync(join(ROOT, 'private', 'winning-products.html'))
        : readFileSync(join(ROOT, 'public', view === 'signup' ? 'signup.html' : 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': view === 'winning-products' ? 'private, no-store' : 'no-cache' });
      return res.end(pageHtml);
    }
    if (path === '/api/tenant-page') {
      const tenant = String(url.searchParams.get('tenant') || '').trim();
      const view = String(url.searchParams.get('view') || 'overview');
      if (![...ADMIN_VIEWS, ...CONFIRMATION_VIEWS, 'login', 'signup'].includes(view)) {
        return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
      }
      // v407: بادئة مكررة وصلت عبر rewrites ‏(/miloud26/miloud26/login)
      // تُصحَّح لرابط واحد نظيف؛ مقطع ثانٍ مختلف يبقى 404 كما كان.
      const dup = String(url.searchParams.get('dup') || '').trim();
      if (dup) {
        if (dup.toLowerCase() !== tenant.toLowerCase()) {
          return sendStatusPage(res, 404, 'الصفحة غير موجودة', 'هذه الصفحة غير موجودة. تأكد من الرابط أو ارجع إلى الصفحة الرئيسية.');
        }
        const dupUser = (view === 'login' || view === 'signup')
          ? sessionUserFromRequest(mainDb, req) : null;
        if (dupUser) return sendRedirect(res, safeHomeForUser(dupUser));
        const product = String(url.searchParams.get('product') || '').trim();
        const clean = view === 'product' && product
          ? `/${encodeURIComponent(tenant)}/product/${encodeURIComponent(product)}`
          : `/${encodeURIComponent(tenant)}/${view}`;
        return sendRedirect(res, clean);
      }
      let access = tenantPageAccess(req, tenant, view);
      if ((access.status !== 200 || ((view === 'login' || view === 'signup') && !access.user))
        && tursoConfigured()) {
        const releaseTenantLock = await acquireDbLock(30000, 1);
        try {
          await syncDbFromTurso(access.status === 404 ? 0 : 30000);
          activateMainDb();
          access = tenantPageAccess(req, tenant, view);
        } finally { releaseTenantLock(); }
      }
      if (access.status === 302) return sendRedirect(res, access.location);
      if (access.status !== 200) return sendStatusPage(res, access.status, access.title, access.message, access.links);
      const tenantHtml = view === 'winning-products'
        ? readFileSync(join(ROOT, 'private', 'winning-products.html'))
        : readFileSync(join(ROOT, 'public', view === 'signup' ? 'signup.html' : 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': view === 'winning-products' ? 'private, no-store' : 'no-cache' });
      return res.end(tenantHtml);
    }

    // فحص اسم المستخدم لحظي (هدف ميلود: 0.1 ثانية كحد أقصى): إن كان
    // الاسم مأخوذًا محليًا أو صيغته خاطئة يُرد فورًا، وإن بدا متاحًا
    // تُزامَن نسخة Turso الأحدث أولًا (مرة كل ثانية كحد أقصى، وقفل
    // بانتظار 60ms فقط حتى لا يتجمد الفحص خلف نسخ جارٍ) ثم يُعاد
    // الفحص: نسخة خادم أخرى قد سجلت الاسم للتو، والقراءة المحلية
    // وحدها كانت تقول «متاح» لاسم مسجل فعلًا (test2026).
    if (path === '/api/signup/username-check' && req.method === 'GET') {
      if (!enforceRate(res, `username-check:${clientIp(req)}`, 300, 60 * 1000)) return;
      recordRate(`username-check:${clientIp(req)}`, 60 * 1000);
      const startedAt = performance.now();
      const username = String(url.searchParams.get('username') || '').trim().toLowerCase();
      ensureWorkspaceRegistry();
      const usernameTaken = () => !!mainDb.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username)
        || !!mainDb.prepare('SELECT id FROM workspaces WHERE lower(owner_username) = ?').get(username);
      let checkUnknown = false;
      if (username && !signupUsernameError(username) && !usernameTaken() && tursoConfigured()) {
        const lockPromise = acquireDbLock();
        const releaseCheckLock = await Promise.race([
          lockPromise,
          new Promise((resolveRace) => setTimeout(() => resolveRace(null), 60)),
        ]);
        if (releaseCheckLock) {
          try {
            const syncResult = await syncDbFromTurso(1000);
            if (syncResult && syncResult.ok === false) checkUnknown = true;
          } catch { checkUnknown = true; }
          finally { releaseCheckLock(); }
        } else {
          checkUnknown = true;
          void lockPromise.then((releaseLate) => releaseLate()).catch(() => {});
        }
      }
      let payload;
      if (!username) payload = { username, status: 'empty', available: false, message: '' };
      else if (signupUsernameError(username)) {
        payload = { username, status: 'invalid', available: false, message: signupUsernameError(username) };
      } else if (usernameTaken()) {
        payload = { username, status: 'taken', available: false, message: 'اسم المستخدم موجود مسبقًا، اختر اسمًا آخر' };
      } else if (checkUnknown) {
        payload = { username, status: 'unknown', available: false, message: 'تعذر التحقق الآن، أعد المحاولة بعد لحظات' };
      } else {
        payload = { username, status: 'available', available: true, message: 'اسم المستخدم متاح',
          personalUrl: `https://${username}.${PUBLIC_BASE_DOMAIN}/overview` };
      }
      res.setHeader('Server-Timing', `username-check;dur=${(performance.now() - startedAt).toFixed(2)}`);
      return sendJson(res, 200, payload);
    }

    if (!validateMutationRequest(req, res, path)) return;
    if (path === '/api/signup' && req.method === 'POST') {
      if (!enforceRate(res, `signup:${clientIp(req)}`, 20, 60 * 60 * 1000)) return;
      recordRate(`signup:${clientIp(req)}`, 60 * 60 * 1000);
    }
    // جسم الطلب يُقرأ قبل قفل القاعدة: عميل بطيء/خبيث لا يحجز المنصة
    // كلها أثناء إرسال جسمه، والحد يختلف حسب حساسية المسار.
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
      ? await readBody(req, bodyLimitFor(path)) : {};
    // طلبات API متسلسلة داخل العملية، وقبل كل طلب نفحص إصدار Turso: إن
    // سبقتنا نسخة خادم أخرى نستعيد الأحدث أولًا فلا نعرض/نبني على قديم.
    let releaseDbLock = await acquireDbLock(30000, 1);
    let lockHeld = true;
    const releaseOnce = () => { if (lockHeld) { lockHeld = false; releaseDbLock(); } };
    // سحب Ads Manager لا يمسك قفل القاعدة أثناء طلبات Meta (حتى لا تتجمد
    // الواجهة ولا يحدث جمود مع مؤقّت السحب الأوتوماتيكي): يُحرَّر القفل
    // قبل السحب ويُستعاد بعده قبل الرد
    const releaseDbLockTemporarily = () => releaseOnce();
    let requestWorkspaceId = 1;
    const reacquireDbLock = async (tursoMaxAgeMs = 0) => {
      if (!lockHeld) {
        releaseDbLock = await acquireDbLock(30000, 1);
        lockHeld = true;
        const rs = await syncDbFromTurso(0);
        if (rs && rs.ok === false && !rs.restored) {
          throw Object.assign(new Error('تعذر التأكد من أحدث البيانات الآن — لم يُكتب شيء، أعد المحاولة بعد لحظات'), { status: 503 });
        }
        activateWorkspace(requestWorkspaceId);
      }
    };
    res.once('finish', releaseOnce);
    let ended = false;
    // إغلاق العميل الاتصال لا يحرر القفل والمعالج ما زال يكتب:
    // القفل يبقى حتى ينتهي المعالج وحفظه، وإلا كتب طلبان معًا.
    let endCompleted = false;
    res.once('close', () => { if (endCompleted) releaseOnce(); });
    // فحص إصدار Turso عند كل تعديل فعلي، وللقراءة مرة كل 30 ثانية كحد
    // أقصى، والنبضة بلا فحص إطلاقًا (لا تعدّل إلا آخر ظهور، ونسخها
    // مستثنى أصلًا): كانت كل نبضة/قراءة تمسك القفل برحلة Turso كاملة.
    // v434 ميلود: أرقام لا تُحدّث وإشعارات مقروءة تعود بعد الرفراش —
    // فحص Turso مهدّأ (5-10 ثوانٍ) كان يجعل نسخة خادم قديمة تخدم
    // الخانات وتعيد إنشاء إشعار قُرئ وحُذف في نسخة أخرى. القراءات
    // الحاملة للأرقام/الإشعارات مزامنة فورية دائمًا كقراءات المتجر.
    // v451: نسخة متفرعة معزولة لا تخدم أي API حتى تعود لحقيقة
    // Turso؛ محاولة الاستعادة عند كل طلب، والفشل 503 صريح بدل
    // جدول/أرقام من فرع لا يعرفه الخادم الدائم.
    if (dbForkQuarantine && !(await recoverForkedInstance())) {
      return sendJson(res, 503, {
        error: 'تعذر التأكد من أحدث البيانات الآن — أعد المحاولة بعد لحظات',
        sync: lastTursoSyncDiag });
    }
    let preSyncResult = null;
    if (path === '/api/presence' || path === '/api/bootstrap'
      || path === '/api/crm/notifications' || path === '/api/orders/page'
      || path === '/api/shipments/page' || path === '/api/stats'
      || path === '/api/store'
      || path.startsWith('/api/storefront/')
      || path === '/api/orders/bulk-hide' || path === '/api/orders/bulk-delete'
      || (req.method === 'DELETE' && /^\/api\/orders\/\d+$/.test(path))) {
      // v446 ميلود: حذف يقول غير موجودة ثم تعود الطلبية في الجدول —
      // نسخة خادم قديمة فشل فحص Turso عندها (مهلة 1.5 ثانية) كانت
      // تتابع بالمحلي القديم وكاش bootstrap فتخدم المحذوفة، بينما
      // نسخة أحدث ترد على الحذف بالمفقودة. المسارات الحاملة للطلبيات
      // لا تخدم قديمًا أبدًا: إعادة فحص مرة، فإن فشل ردّ صريح 503
      // يعيد العميل المحاولة بدل جدول كاذب.
      let korvexSync = await syncDbFromTurso();
      if (korvexSync && korvexSync.ok === false && !korvexSync.restored) korvexSync = await syncDbFromTurso();
      preSyncResult = korvexSync;
      if (korvexSync && korvexSync.ok === false && !korvexSync.restored) {
        return fail(res, 503, 'تعذر التأكد من أحدث البيانات الآن — أعد المحاولة بعد لحظات');
      }
    }
    // v426: قراءات المتجر ولوحته مزامنة فورية دائمًا؛ فحص عمره 30 ثانية
    // كان يجعل منتجًا أُضيف للتو يختفي من القائمة والمتجر حتى تحديثات
    // متكررة، لأن نسخة خادم أخرى تخدم قاعدة قبل الإضافة.
    else if (req.method === 'GET' && (path === '/api/store'
      || path.startsWith('/api/storefront/')
      || path === '/api/cron/tick'
      || (path === '/api/meta/spend' && url.searchParams.get('force') === '1'))) preSyncResult = await syncDbFromTurso();
    else if (req.method === 'GET') preSyncResult = await syncDbFromTurso(10000);
    // v369: سحب الشيت مصدره خارجي وإدخاله أول مرة فقط، فبناءه على
    // فحص Turso عمره ثوانٍ آمن (أي أحدث يُستعاد عند النسخ والسحب
    // التالي يعيد الإدخال)؛ الفحص القسري كان رحلة شبكة قبل كل ضغطة.
    else preSyncResult = await syncDbFromTurso();
    // v450: أي تعديل (بما فيه سحب الشيت/الشركة ورفع الشحنات) لا
    // يُبنى على نسخة لم تثبت حداثتها. تعارض استُعيد فيه الأحدث
    // آمن للمتابعة؛ خطأ/تعارض غير مستعاد يوقف قبل أي أثر خارجي.
    const isMutationRequest = req.method !== 'GET' || path === '/api/cron/tick'
      || (path === '/api/meta/spend' && url.searchParams.get('force') === '1');
    if (isMutationRequest
        && preSyncResult && preSyncResult.ok === false && !preSyncResult.restored) {
      // v456: الدخول على نسخة فارغة يعيد المزامنة بمهلة واسعة قبل
      // أي 503، فمهلة الميتا الباردة وحدها كانت تحجب المدير والعامل.
      if (path === '/api/login') {
        for (let attempt = 0; attempt < 3
          && preSyncResult && preSyncResult.ok === false && !preSyncResult.restored; attempt++) {
          preSyncResult = await syncDbFromTurso(0, { timeoutMs: 10000 });
        }
      }
      if (preSyncResult && preSyncResult.ok === false && !preSyncResult.restored) {
        return fail(res, 503, 'تعذر التأكد من أحدث البيانات الآن — لم يُنفَّذ شيء، أعد المحاولة بعد لحظات');
      }
    }
    // v431: لا تفكيك لقاعدة المستأجر في كل طلب؛ السجل يُقرأ من
    // mainDb مباشرة، والتبديل يحدث فقط عند اختلاف المساحة.
    ensureWorkspaceRegistry();
    const registryUser = sessionUserFromRequest(mainDb, req);
    requestWorkspaceId = Number(registryUser?.workspaceId) || 1;
    // v404: ليبيا فقط؛ أي مساحة فرعية قديمة ترجع لمساحة صاحبها الأصلية
    // فلا تُفتح بياناتها ولا تُحذف، وكوكي السوق القديم بلا أي أثر.
    requestWorkspaceId = baseWorkspaceId(requestWorkspaceId);
    const subdomain = hostSubdomain(req);
    if (subdomain && registryUser && workspaceOwnerUsername(requestWorkspaceId) !== subdomain) {
      return fail(res, 403, 'هذا الرابط خاص بصاحب بزنس آخر، ادخل من رابطك الشخصي');
    }
    // v436: طلب المتجر العام بلا جلسة كان يغلق قاعدة المستأجر ثم
    // يعيد فتحها داخل المعالج عند كل طلبية؛ مساحته تُحسم هنا أولًا
    // فتبقى مفتوحة بين طلبيات نفس المتجر.
    const storefrontOwnerMatch = path.match(/^\/api\/storefront\/([A-Za-z0-9_.-]+)/);
    if (storefrontOwnerMatch) {
      const wsId = workspaceIdForOwner(decodeURIComponent(storefrontOwnerMatch[1]));
      if (wsId) requestWorkspaceId = wsId;
    }
    let sessionUser = registryUser;
    if (requestWorkspaceId > 1 && path !== '/api/login' && path !== '/api/signup' && path !== '/api/signup/username-check') {
      activateWorkspace(requestWorkspaceId);
    } else if (activeWorkspaceId > 1
        && (requestWorkspaceId <= 1 || path === '/api/login'
          || path === '/api/signup' || path === '/api/signup/username-check')) {
      activateMainDb();
    }
    if (registryUser && requestWorkspaceId > 1 && path !== '/api/login' && path !== '/api/signup' && path !== '/api/signup/username-check' && !storefrontOwnerMatch) {
      const tenantRow = db.prepare('SELECT id, username, role, active FROM users WHERE lower(username)=lower(?)').get(registryUser.username);
      sessionUser = tenantRow && tenantRow.active ? { id: tenantRow.id, username: tenantRow.username, role: tenantRow.role, active: !!tenantRow.active, workspaceId: requestWorkspaceId } : null;
    }
    const changesAtStart = totalChanges(db);
    const mainChangesAtStart = totalChanges(mainDb);
    // على Vercel قد تتجمد النسخة فور إرسال الرد، فلا مؤقّت مؤجل: أي تعديل
    // فعلي يُرفع dbVersion ويُنتظر نسخه إلى Turso قبل إنهاء الرد. إن رُفض
    // النسخ لأن Turso أحدث، تُستعاد الأحدث ويُعاد فتح القاعدة داخل backupDb.
    // v369: سحب شيت بلا أي تغيير طلبيات (ختم آخر سحب فقط) لا يُنسخ
    // إلى Turso ولا يفرّغ كاش bootstrap قبل الرد؛ الختم وحده إن ضاع
    // بموت النسخة يعني سحبًا مستحقًا أبكر، لا ضياع بيانات أبدًا.
    let metadataOnlyChange = false;
    let presenceDurableChange = false;
    // v431: تعديل تحقق المعالج نفسه من بقائه بعد النسخ الدائم؛
    // لا نسخ ثانٍ في نهاية الرد إن لم يتغير شيء بعده، فلا تعارض
    // متأخر يمحو منتجًا قيل عنه «حُفظ».
    let durableAtChanges = null, durableAtMainChanges = null;
    // v450 تحقق: writeHead المبكر كان يرسل 200 قبل فحص الحفظ الدائم
    // فيستحيل تحويله 503. الترويسات تُحتجز هنا ولا تخرج إلا بعد
    // ثبوت الحفظ، وعند الفشل يخرج 503 حقيقي بلا كوكي جلسة.
    const realWriteHead = res.writeHead.bind(res);
    const realSetHeader = res.setHeader.bind(res);
    let capturedStatus = null, capturedHeaders = null;
    const pendingHeaders = new Map();
    res.setHeader = (k, v) => { pendingHeaders.set(String(k).toLowerCase(), [k, v]); return res; };
    res.writeHead = (status, headers) => { capturedStatus = status; capturedHeaders = headers || {}; return res; };
    const end = res.end.bind(res);
    res.end = (...args) => {
      if (ended) return res;
      ended = true;
      (async () => {
        try {
          if (!lockHeld || activeWorkspaceId !== requestWorkspaceId) {
            throw Object.assign(new Error('مساحة الطلب غير نشطة عند الحفظ النهائي'), { status: 503 });
          }
          const alreadyDurable = durableAtChanges !== null
            && totalChanges(db) === durableAtChanges
            && totalChanges(mainDb) === durableAtMainChanges;
          if ((path !== '/api/presence' || presenceDurableChange) && !metadataOnlyChange && !alreadyDurable && (totalChanges(db) !== changesAtStart || totalChanges(mainDb) !== mainChangesAtStart)) {
            // أي تعديل فعلي يفرّغ كاش bootstrap قبل خروج الرد، فلا
            // يقدّم الطلب التالي بيانات قبل التعديل مهما كان مصدره.
            invalidateBootstrapCache(requestWorkspaceId);
            bumpDbVersion(db);
            let backupResult = await backupDb();
            if (backupResult && !backupResult.ok && !backupResult.restored) {
              // v451: إعادة نسخ واحدة للعابر؛ فإن بقي الفشل فالنسخة
              // متفرعة: تعود لحقيقة Turso قبل الرد أو تُعزل 503،
              // فلا يبقى التعديل المرفوض حيًا فيها يظهر في الجدول
              // بينما نسخة أخرى تقول «غير موجودة عند الخادم»، ولا
              // يُنسخ فرعها لاحقًا فوق الحقيقة فيُحيي المحذوفة.
              backupResult = await backupDb();
              if (backupResult && !backupResult.ok && !backupResult.restored) {
                dbForkQuarantine = true;
                await recoverForkedInstance();
              }
            }
            if (backupResult && !backupResult.ok && isMutationRequest
              && (capturedStatus ?? res.statusCode) >= 200 && (capturedStatus ?? res.statusCode) < 300) {
              // لا نجاح قبل ثبوت الحفظ الدائم: التعديل لم يُعتمد،
              // والرد يقول ذلك صراحة بدل نجاح كاذب.
              capturedStatus = 503;
              capturedHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
              pendingHeaders.delete('set-cookie');
              args = [JSON.stringify({ error: 'تعذر حفظ التغيير في قاعدة البيانات الدائمة الآن — لم يُعتمد، أعد المحاولة بعد لحظات' })];
            }
          }
        } catch (e) {
          console.warn('تعذر حفظ تعديل الطلب:', e.message);
          if (isMutationRequest && (capturedStatus ?? res.statusCode) >= 200 && (capturedStatus ?? res.statusCode) < 300) {
            capturedStatus = 503;
            capturedHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
            pendingHeaders.delete('set-cookie');
            args = [JSON.stringify({ error: 'تعذر حفظ التغيير في قاعدة البيانات الدائمة الآن — لم يُعتمد، أعد المحاولة بعد لحظات' })];
          }
        }
        finally {
          endCompleted = true;
          try {
            // استعادة الأصليين أولًا: writeHead الداخلي يستدعي
            // setHeader، ولو بقي المحتجِز لضاعت ترويسات الرد.
            res.setHeader = realSetHeader;
            res.writeHead = realWriteHead;
            for (const [k, v] of pendingHeaders.values()) realSetHeader(k, v);
            if (capturedStatus !== null) realWriteHead(capturedStatus, capturedHeaders || {});
          } catch { /* العميل أغلق */ }
          end(...args); if (res.destroyed) releaseOnce();
        }
      })();
      return res;
    };
    ensurePersonCodes(db);
    const user = sessionUser ? { ...sessionUser, ...ownAccount(sessionUser) } : null;
    if (user) touchPresence(user.id);
    const need = (perm) => {
      if (!user) { fail(res, 401, 'سجّل الدخول أولًا'); return false; }
      if (!can(user, perm)) { fail(res, 403, 'ليست لديك صلاحية لهذا الإجراء'); return false; }
      return true;
    };

    // --- المصادقة والإعداد الأول ---
    // v453 ميلود: نسخة خادم محلية فارغة فشلت مزامنتها مع Turso
    // كانت ترد setupRequired=true فتختفي بطاقتا الدخول وتظهر
    // «إعداد أول مدير» على منصة فيها مستخدمون، ثم يفشل الإعداد
    // نفسه 503. الإعداد لا يُدّعى إلا لقاعدة رئيسية فارغة حقًا
    // بعد مزامنة مثبتة: وجود مستخدمين محليًا يحسم false دائمًا،
    // والفراغ مع Turso مهيأ بلا مزامنة ناجحة مجهول لا حقيقة،
    // فيُرد 503 وتبقى بطاقتا الدخول في الواجهة. الحساب من سجل
    // القاعدة الرئيسية لا قاعدة مساحة نشطة قد تكون فارغة.
    const platformHasUsers = () => {
      ensureWorkspaceRegistry();
      return !!mainDb.prepare('SELECT id FROM users LIMIT 1').get()
        || !!mainDb.prepare(
          "SELECT id FROM workspaces WHERE owner_username <> '' OR db_blob IS NOT NULL LIMIT 1").get();
    };
    if (path === '/api/me' && req.method === 'GET') {
      let hasUsers = platformHasUsers();
      if (!hasUsers && tursoConfigured()) {
        let syncResult = preSyncResult;
        // v456: نسخة فارغة مهلة ميتا القصيرة تنتهي قبل رد Turso
        // البارد (503 في ~3 ثوانٍ = مهلتان)؛ الدخول يعيد بمهلة
        // واسعة حتى تستعيد النسخة قاعدتها فعلًا.
        for (let attempt = 0; attempt < 3
          && (!syncResult || (syncResult.ok === false && !syncResult.restored)); attempt++) {
          syncResult = await syncDbFromTurso(0, { timeoutMs: 10000 });
          if (platformHasUsers()) break;
        }
        if (!syncResult || (syncResult.ok === false && !syncResult.restored)) {
          // رمز/حالة المزامنة فقط للتشخيص، بلا رسائل أو بيانات.
          return sendJson(res, 503, {
            error: 'تعذر التأكد من أحدث البيانات الآن — أعد المحاولة بعد لحظات',
            syncCode: syncResult?.errorCode || null,
            syncStatus: syncResult?.status || null,
            syncAction: syncResult?.action || null,
          });
        }
        hasUsers = platformHasUsers();
      }
      return sendJson(res, 200, { setupRequired: !hasUsers, user: ownAccount(user) });
    }
    if (path === '/api/signup' && req.method === 'POST' && !platformHasUsers()) {
      // v469 ميلود: لا واجهة ولا مسار إعداد منفصل؛ أول مدير يُنشأ من
      // بطاقة التسجيل كصاحب بزنس في login نفسها عبر التسجيل.
      activateMainDb(); requestWorkspaceId = 1;
      const { username, password } = body;
      const setupUsernameError = usernameError(username);
      if (setupUsernameError) return fail(res, 400, setupUsernameError);
      if (typeof body.fullName !== 'string') return fail(res, 400, 'أدخل الاسم الكامل');
      const setupNameError = fullNameError(body.fullName, true);
      if (setupNameError) return fail(res, 400, setupNameError);
      const setupPwError = passwordPolicyError(password, username);
      if (setupPwError) return fail(res, 400, setupPwError);
      const info = db.prepare('INSERT INTO users(username, full_name, password_hash, role, original_role, active, created_at) VALUES(?,?,?,?,?,?,?)')
        .run(String(username).trim(), cleanFullName(body.fullName), hashPassword(password), 'admin', 'admin', 1, nowIso());
      ensurePersonCodes(db);
      const s = createSession(db, { id: Number(info.lastInsertRowid), username: String(username).trim(), role: 'admin' }, APP_SECRET);
      setSessionCookie(req, res, s.token, s.expires);
      return sendJson(res, 201, { user: ownAccount({ id: Number(info.lastInsertRowid) }) });
    }
    if (path === '/api/signup' && req.method === 'POST') {
      // تسجيل مباشر بأمر ميلود: بلا تحقق هاتف/بريد وبلا موافقة،
      // وتُجهَّز له قاعدة بيانات مستقلة فارغة بكل جداول المنصة منظمة
      // ليعمل من الصفر، ثم يدخلها فورًا ولا يرى بيانات أي مستخدم آخر.
      const fullName = cleanFullName(body.fullName);
      const phone = String(body.phone || '').trim();
      const username = String(body.username || '').trim().toLowerCase();
      if (typeof body.password !== 'string' || typeof body.username !== 'string' || typeof body.phone !== 'string') return fail(res, 400, 'املأ الاسم الكامل ورقم الهاتف واسم المستخدم وكلمة المرور');
      const password = body.password;
      if (!fullName || !phone || !username || !password) return fail(res, 400, 'املأ الاسم الكامل ورقم الهاتف واسم المستخدم وكلمة المرور');
      const signupNameError = fullNameError(fullName, true);
      if (signupNameError) return fail(res, 400, signupNameError);
      if (!/^\+?[0-9][0-9\s-]{6,19}$/.test(phone) || phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15) {
        return fail(res, 400, 'رقم الهاتف غير صالح');
      }
      const signupFormatError = signupUsernameError(username);
      if (signupFormatError) return fail(res, 400, signupFormatError);
      const signupPwError = passwordPolicyError(password, username);
      if (signupPwError) return fail(res, 400, signupPwError);
      activateMainDb(); ensureWorkspaceRegistry();
      if (mainDb.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username)
        || mainDb.prepare('SELECT id FROM workspaces WHERE lower(owner_username) = ?').get(username)) return fail(res, 409, 'اسم المستخدم موجود مسبقًا، اختر اسمًا آخر');
      const created = createWorkspaceDatabase({ fullName, phone, username, password });
      requestWorkspaceId = created.workspaceId;
      const registry = mainDb.prepare('SELECT id, username, role FROM users WHERE lower(username)=lower(?)').get(username);
      const s = createSession(mainDb, { id: registry.id, username: registry.username, role: registry.role }, APP_SECRET);
      // لا 201 وهمي: الحجز يجب أن يصل Turso ويثبت بعد أي استعادة،
      // وإلا أُلغيت الجلسة ورُد خطأ واضح بدل حساب يختفي واسم يتكرر.
      if (tursoConfigured()) {
        const backupResult = await backupDb();
        activateMainDb(); ensureWorkspaceRegistry();
        const stillThere = mainDb.prepare('SELECT id FROM workspaces WHERE id=? AND lower(owner_username)=lower(?)').get(created.workspaceId, username)
          && mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id=?').get(username, created.workspaceId);
        if (!backupResult?.ok || backupResult.action === 'restored' || !stillThere) {
          try { destroySession(mainDb, s.token); } catch { /* */ }
          return fail(res, stillThere ? 503 : 409, stillThere
            ? 'تعذر حفظ التسجيل الآن، أعد المحاولة بعد لحظات'
            : 'اسم المستخدم موجود مسبقًا، اختر اسمًا آخر');
        }
        activateWorkspace(created.workspaceId);
      }
      setSessionCookie(req, res, s.token, s.expires);
      return sendJson(res, 201, { user: { ...ownAccount({ id: created.tenantUserId }), workspaceId: created.workspaceId, personalPath: personalPathForWorkspace(created.workspaceId), personalUrl: personalUrlForWorkspace(created.workspaceId), personalUrlActive: WILDCARD_DOMAIN_ACTIVE } });
    }
    if (path === '/api/login' && req.method === 'POST') {
      if (!enforceRate(res, `login-fail:${clientIp(req)}`, 30, 15 * 60 * 1000,
        'محاولات دخول كثيرة، انتظر 15 دقيقة ثم حاول مجددًا')) return;
      const attemptKey = loginAttemptKey(req, body.username);
      const attempt = db.prepare('SELECT * FROM login_attempts WHERE attempt_key = ?').get(attemptKey);
      if (attempt?.locked_until && attempt.locked_until > nowIso()) {
        return fail(res, 429, 'محاولات دخول كثيرة، انتظر 15 دقيقة ثم حاول مجددًا');
      }
      const row = db.prepare('SELECT * FROM users WHERE lower(username) = lower(?)').get(String(body.username || '').trim());
      const passwordOk = typeof body.password === 'string' && await verifyPasswordAsync(body.password, row?.password_hash || DUMMY_PASSWORD_HASH);
      if (!row || !row.active || !passwordOk) {
        recordRate(`login-fail:${clientIp(req)}`, 15 * 60 * 1000);
        const windowFresh = attempt && Date.parse(attempt.window_started_at) > Date.now() - 15 * 60 * 1000;
        const failures = windowFresh ? Number(attempt.failures || 0) + 1 : 1;
        try { db.prepare('DELETE FROM login_attempts WHERE window_started_at < ?')
          .run(new Date(Date.now() - 864e5).toISOString()); } catch { /* تنظيف فقط */ }
        db.prepare(`INSERT INTO login_attempts(attempt_key, failures, window_started_at, locked_until)
          VALUES(?,?,?,?) ON CONFLICT(attempt_key) DO UPDATE SET failures=excluded.failures,
          window_started_at=excluded.window_started_at, locked_until=excluded.locked_until`)
          .run(attemptKey, failures, windowFresh ? attempt.window_started_at : nowIso(),
            failures >= 8 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null);
        return fail(res, 401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
      }
      const roleIntent = String(body.roleIntent || body.authRole || '');
      if (roleIntent && !['admin', 'confirmation', 'owner', 'worker'].includes(roleIntent)) {
        return fail(res, 400, 'نوع الدخول غير معروف');
      }
      const intentRole = roleIntent === 'owner' ? 'admin' : roleIntent === 'worker' ? 'confirmation' : roleIntent;
      if (intentRole && intentRole !== row.role) {
        return fail(res, 403, intentRole === 'admin'
          ? 'هذا الحساب حساب عامل، ادخل من بطاقة الدخول كعامل'
          : 'هذا الحساب حساب صاحب بزنس، ادخل من بطاقة الدخول كصاحب بزنس');
      }
      db.prepare('DELETE FROM login_attempts WHERE attempt_key = ?').run(attemptKey);
      // لا قفل للحساب الحالي: إن لم تستوفِ كلمته السياسة يُطلب تغييرها
      // منه بنفسه في الواجهة، ويبقى دخوله وعمله قائمين.
      if (passwordPolicyError(body.password || '', row.username) && !row.password_must_change) {
        try { db.prepare('UPDATE users SET password_must_change=1, password_prompt_seen=0 WHERE id=?').run(row.id); }
        catch { db.prepare('UPDATE users SET password_must_change=1 WHERE id=?').run(row.id); }
        row.password_must_change = 1; row.password_prompt_seen = 0;
      }
      const workspaceId = baseWorkspaceId(Number(row.workspace_id) || 1);
      requestWorkspaceId = workspaceId;
      if (workspaceId > 1) {
        activateWorkspace(workspaceId);
        const tenantRow = db.prepare('SELECT * FROM users WHERE lower(username)=lower(?)').get(row.username);
        if (!tenantRow || !tenantRow.active) return fail(res, 401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
        if (row.password_must_change && !tenantRow.password_must_change) {
          try { db.prepare('UPDATE users SET password_must_change=1, password_prompt_seen=0 WHERE id=?').run(tenantRow.id); }
          catch { db.prepare('UPDATE users SET password_must_change=1 WHERE id=?').run(tenantRow.id); }
          tenantRow.password_must_change = 1; tenantRow.password_prompt_seen = 0;
        }
        const s = createSession(mainDb, { id: row.id, username: row.username, role: row.role }, APP_SECRET);
        setSessionCookie(req, res, s.token, s.expires);
        tenantRow.workspace_id = workspaceId;
        return sendJson(res, 200, { user: { ...publicAccount(tenantRow), workspaceId } });
      }
      const s = createSession(db, { id: row.id, username: row.username, role: row.role }, APP_SECRET);
      setSessionCookie(req, res, s.token, s.expires);
      return sendJson(res, 200, { user: publicAccount(row) });
    }
    if (path === '/api/logout' && req.method === 'POST') {
      for (const token of sessionTokens(req)) {
        destroySession(db, token);
        if (activeWorkspaceId > 1) destroySession(mainDb, token);
      }
      const secure = IS_VERCEL || (trustProxyHeaders() && req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';
      // v407: الخروج يمسح كوكي الجلسة بكل صيغه (بلا نطاق وبنطاق
      // wildcard إن وُجد) والتوكن ملغي في القاعدة أعلاه، فلا جلسة
      // شبحية توجّه للوحة بعد الخروج.
      const cleared = [`session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`];
      if (WILDCARD_DOMAIN_ACTIVE) {
        cleared.push(`session=; HttpOnly; Path=/; Domain=.${PUBLIC_BASE_DOMAIN}; SameSite=Lax; Max-Age=0${secure}`);
      }
      res.setHeader('Set-Cookie', cleared);
      return sendJson(res, 200, { ok: true });
    }

    // --- الاشتراكات: تاب صاحب البزنس (المدير) وحده ---
    // v408 ميلود: الدفع تجريبي بلا أي بطاقة لتجربة خوارزمية الدفع:
    // يضغط اشترك فيظهر بوب أب «ادفع»، يضغط «تم الدفع» فيُشترك
    // ويُفعَّل تلقائيًا فورًا. لا بوابة تقفل أي حساب أو بيانات.
    if (path === '/api/subscription' && req.method === 'GET') {
      if (!need('admin')) return;
      return sendJson(res, 200, subscriptionState());
    }
    if (path === '/api/subscription/pay' && req.method === 'POST') {
      if (!need('admin')) return;
      // الحي لا يعرف دفعًا تجريبيًا: fail-closed حتى لا تفعيل بلا بوابة.
      if (sofizpayConfig().mode === 'live')
        return fail(res, 403, 'الدفع عبر SofizPay فقط في الوضع الحي');
      const plan = SUBSCRIPTION_PLANS.find((p) => p.id === body.plan || p.name === body.plan);
      const months = Number(body.durationMonths);
      if (!plan) return fail(res, 400, 'اختر باقة صحيحة');
      if (![1, 6, 12].includes(months)) return fail(res, 400, 'اختر مدة صحيحة: شهر أو 6 أو 12');
      const amount = subscriptionPriceLyd(plan, months);
      activateSubscription(plan, months, { amountLyd: amount, mode: 'trial-no-card' });
      logAudit(user, 'تفعيل اشتراك تجريبي بلا بطاقة', 'subscription', plan.id,
        `${plan.name} · ${months} شهرًا · ${amount} د.ل`);
      return sendJson(res, 200, { ok: true, paid: amount, currency: 'LYD',
        trialNoCard: true, ...subscriptionState() });
    }
    // v481 SofizPay checkout من الخادم: جلسة مركزية أولًا، ثم إنشاء
    // معاملة عند البوابة؛ إن رفضت شبكة الخادم (403 من بيئة الاستضافة)
    // يرجع رابط البوابة نفسه ليفتحه متصفح الزبون (redirect=yes)،
    // والـwebhook الموقّع وحده يفعّل في الحالتين.
    if (path === '/api/subscription/checkout' && req.method === 'POST') {
      if (!need('admin')) return;
      const plan = SUBSCRIPTION_PLANS.find((p) => p.id === body.plan || p.name === body.plan);
      const months = Number(body.durationMonths);
      if (!plan) return fail(res, 400, 'اختر باقة صحيحة');
      if (![1, 6, 12].includes(months)) return fail(res, 400, 'اختر مدة صحيحة: شهر أو 6 أو 12');
      const config = sofizpayConfig();
      const amountDzd = sofizpayAmountDzd(config, plan.id, months);
      if (amountDzd == null || !(amountDzd > 0))
        return fail(res, 503, 'أسعار SofizPay بالدينار الجزائري غير مهيأة بعد');
      if (!config.account) return fail(res, 503, 'حساب استقبال SofizPay غير مهيأ');
      const fullName = String(body.fullName || user.fullName || user.username || '').trim();
      const phone = String(body.phone || user.phone || '').trim();
      const email = String(body.email || user.email || '').trim();
      if (!fullName || !phone || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        return fail(res, 400, 'أكمل الاسم الكامل والهاتف والبريد الإلكتروني للدفع');
      ensurePaymentSessions();
      const ref = 'KX-' + randomBytes(9).toString('hex').toUpperCase();
      const token = randomBytes(18).toString('hex');
      const amountLyd = subscriptionPriceLyd(plan, months);
      mainDb.prepare(`INSERT INTO payment_sessions
        (ref,token,workspace_id,username,plan,duration_months,amount_dzd,amount_lyd,mode,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
        .run(ref, token, requestWorkspaceId, user.username || '', plan.id, months,
          amountDzd, amountLyd, config.mode, nowIso(), nowIso());
      const params = { amountDzd, fullName, phone, email,
        returnUrl: `https://${PUBLIC_BASE_DOMAIN}/subscriptions?payment=return&ref=${ref}`,
        webhookUrl: sofizpayWebhookUrl(token), invoiceId: ref,
        memo: `KORVEX ${plan.id} ${months}m` };
      const browserUrl = sofizpayCheckoutUrl(config, { ...params, redirect: 'yes' });
      let checkoutUrl = browserUrl, viaBrowser = true, providerError = '';
      releaseDbLockTemporarily();
      try {
        const r = await fetch(sofizpayCheckoutUrl(config, params),
          { signal: AbortSignal.timeout(20000),
            headers: { Accept: 'application/json' } });
        const data = await r.json().catch(() => null);
        if (r.ok && data?.payment_url) {
          checkoutUrl = data.payment_url; viaBrowser = false;
          await reacquireDbLock();
          ensurePaymentSessions();
          mainDb.prepare(`UPDATE payment_sessions SET provider_transaction_id=?,
            order_number=?, updated_at=? WHERE ref=?`)
            .run(String(data.transaction_id || ''), String(data.cib_transaction_id || ''),
              nowIso(), ref);
        } else providerError = `SofizPay ${r.status}`;
      } catch (e) { providerError = e.message; }
      finally { await reacquireDbLock(); }
      logAudit(user, 'إنشاء جلسة دفع SofizPay', 'subscription', plan.id,
        `${ref} · ${config.mode} · ${amountDzd} دج`);
      return sendJson(res, 200, { ok: true, ref, mode: config.mode,
        amountDzd, currency: 'DZD', checkoutUrl, viaBrowser,
        ...(providerError ? { providerNote: providerError } : {}) });
    }
    // v481 webhook SofizPay: توقيع RSA + success + order_status=2 +
    // عملة 012 + مطابقة مبلغ الجلسة، وانتقال حالة مرة واحدة.
    // sandbox يوسم الجلسة مدفوعة اختبارًا ولا يفعّل اشتراكًا حقيقيًا.
    if (path === '/api/webhooks/sofizpay' && req.method === 'POST') {
      ensurePaymentSessions();
      const token = String(url.searchParams.get('token') || '');
      const session = token
        ? mainDb.prepare('SELECT * FROM payment_sessions WHERE token=?').get(token) : null;
      if (!session) return fail(res, 404, 'جلسة دفع غير معروفة');
      const publicKey = session.mode === 'sandbox' && process.env.SOFIZPAY_PUBLIC_KEY_PEM
        ? process.env.SOFIZPAY_PUBLIC_KEY_PEM : SOFIZPAY_PUBLIC_KEY_PEM;
      if (!verifySofizpayWebhook(body, sofizpayWebhookUrl(token), publicKey))
        return fail(res, 401, 'توقيع SofizPay غير صحيح');
      const expectedCentimes = Math.round(Number(session.amount_dzd) * 100);
      if (Number(body.amount) !== expectedCentimes)
        return fail(res, 400, 'مبلغ الدفع لا يطابق جلسة الاشتراك');
      if (session.order_number && String(body.order_number || '') !== String(session.order_number))
        return fail(res, 400, 'رقم طلب الدفع لا يطابق الجلسة');
      if (session.status === 'paid' || session.status === 'paid_sandbox')
        return sendJson(res, 200, { ok: true, duplicate: true });
      if (!sofizpayPaid(body)) {
        mainDb.prepare(`UPDATE payment_sessions SET status='failed',
          provider_transaction_id=COALESCE(provider_transaction_id,?),
          order_number=COALESCE(order_number,?), updated_at=?
          WHERE ref=? AND status IN ('pending','failed')`)
          .run(String(body.transaction_id || ''), String(body.order_number || ''),
            nowIso(), session.ref);
        return sendJson(res, 200, { ok: true, paid: false });
      }
      const nextStatus = session.mode === 'live' ? 'paid' : 'paid_sandbox';
      const upd = mainDb.prepare(`UPDATE payment_sessions SET status=?,
        provider_transaction_id=?, order_number=?, paid_at=?, updated_at=?
        WHERE ref=? AND status IN ('pending','failed')`)
        .run(nextStatus, String(body.transaction_id || ''),
          String(body.order_number || ''), nowIso(), nowIso(), session.ref);
      if (!Number(upd.changes)) return sendJson(res, 200, { ok: true, duplicate: true });
      if (session.mode === 'live') {
        const plan = SUBSCRIPTION_PLANS.find((p) => p.id === session.plan);
        try {
          activateWorkspace(session.workspace_id);
          activateSubscription(plan, Number(session.duration_months), {
            amountLyd: Number(session.amount_lyd),
            amountDzd: Number(session.amount_dzd),
            mode: 'sofizpay-live', providerRef: session.ref });
        } finally {
          activateMainDb(); requestWorkspaceId = 1;
        }
      }
      return sendJson(res, 200, { ok: true, paid: true, mode: session.mode });
    }

    // v409 ميلود: نبضة خادم مستقلة عن أي تبويب مفتوح — مهمة Muse
    // المجدولة تضربها كل 5 دقائق فتُسحب القنوات/الشركة وتُقيَّم
    // مراقبة العمل وتيليغرام ولو المنصة مغلقة في المتصفح.
    // v410: الضرب الخارجي بلا تسجيل دخول مقبول (كان 401 فلا يعمل
    // تيليغرام والمنصة مغلقة) بأمان: لا بيانات في الرد أبدًا،
    // نبضة واحدة كل 4 دقائق كحد أقصى مهما كثر الضرب، وforce
    // للسر/Vercel Cron وحدهما. الإرسال نفسه حسب الإعدادات ومرة
    // واحدة لكل إشعار بمفاتيح ثابتة تُحجز قبل الإرسال.
    if (path === '/api/cron/tick' && (req.method === 'GET' || req.method === 'POST')) {
      requestWorkspaceId = 1; // النبضة عمل منصة لا مساحة جلسة مستأجر
      const cronSecret = process.env.CRON_SECRET || '';
      const auth = String(req.headers.authorization || '');
      // رأس x-vercel-cron قابل للتزوير من أي عميل؛ الثقة للسر فقط.
      const trusted = !!(cronSecret && auth === `Bearer ${cronSecret}`);
      if (!trusted && !enforceRate(res, `cron-tick:${clientIp(req)}`, 60, 60 * 60 * 1000)) return;
      if (!trusted) recordRate(`cron-tick:${clientIp(req)}`, 60 * 60 * 1000);
      const lastTick = Number(getSetting(mainDb, 'cronTickAt') || 0);
      if (Date.now() - lastTick < 4 * 60 * 1000
        && !(trusted && url.searchParams.get('force') === '1')) {
        return sendJson(res, 200, { ok: true, skipped: 'recent-tick' });
      }
      setSetting(mainDb, 'cronTickAt', String(Date.now()));
      // التقييم والإرسال يحدثان داخل هذه النبضة نفسها قبل الرد،
      // فلا يعتمدان على بقاء نسخة الخادم حية بعدها.
      const results = {};
      // نحن داخل قفل الطلب أصلًا: العمل مباشرة بلا مؤقّتات تنتظر قفلًا
      try {
        activateMainDb();
        const ch = await syncAllChannels('cron', { dueOnly: true });
        results.channels = ch.length;
      } catch (e) { results.channels = e.message; }
      try {
        activateMainDb();
        if (companySyncDue()) await syncCompanyShipments('cron', { dueOnly: true });
        results.company = true;
      } catch (e) { results.company = e.message; }
      try {
        activateMainDb();
        workMonitorState(null);
        checkDeferredDueNotifications(true);
        let tenantChanged = false;
        for (const workspaceId of allWorkspaceIds()) {
          if (workspaceId <= 1) continue;
          try {
            activateWorkspace(workspaceId);
            const beforeTenant = totalChanges(db);
            await syncAllChannels('cron', { dueOnly: true });
            if (companySyncDue()) await syncCompanyShipments('cron', { dueOnly: true });
            try { await syncAlmayarShipments(); } catch { /* */ }
            workMonitorState(null);
            checkDeferredDueNotifications(true);
            tenantChanged = finalizeTenantBackground(workspaceId, beforeTenant) || tenantChanged;
          } catch { /* مساحة واحدة لا توقف الباقي */ }
        }
        activateMainDb();
        if (tenantChanged) await backupDb();
        results.automations = true;
      } catch (e) { results.automations = e.message; }
      // إرسالات تيليغرام غير متزامنة: ننتظر لحظات قبل الرد حتى
      // تخرج فعلًا قبل تجميد نسخة الخادم.
      await new Promise((r) => setTimeout(r, 3000));
      // لا تفاصيل/أخطاء داخلية في رد نبضة خارجية بلا تسجيل دخول
      void results;
      return sendJson(res, 200, { ok: true });
    }

    // --- المتجر v409: تاب فوق نظرة عامة، تحكم المدير وحده ---
    // فئات/منتجات/تخصيص في قاعدة مساحة صاحبها وحدها، وعرض مباشر
    // للزبائن على /shop/<username>. طلب الزبون يدخل KORVEX نفسها
    // بلا تكرار (نفس منطق القنوات) ويُرسل للشيت المرتبط إن وُجد.
    if (path === '/api/store' && req.method === 'GET') {
      if (!need('admin')) return;
      seedStoreIfOwner(db, activeWorkspaceId, getSetting, setSetting);
      const storeWsId = activeWorkspaceId;
      const storeSheetCfg = storeSheetConfig(storeWsId);
      let sheetOrders = { orders: [], error: '' };
      if (storeSheetCfg.url) {
        releaseDbLockTemporarily();
        try { sheetOrders = await fetchStoreSheetOrders(storeWsId, storeSheetCfg); }
        finally { await reacquireDbLock(30000); activateWorkspace(storeWsId); }
      }
      const data = storeData(db, getSetting);
      return sendJson(res, 200, { ...data,
        zones: CANONICAL_ZONES.libya.zones.map((z) => ({
          id: z.canonicalId, name: z.name,
          fee: data.zoneFees[z.canonicalId] ?? z.subzones[0]?.currentFee ?? 0,
          defaultFee: z.subzones[0]?.currentFee ?? 0,
          subzones: z.subzones.length })),
        // v472 ميلود: ربط لوحة التحكم مع المتجر — متجر جديد فارغ
        // غير مربوط تظهر له واجهة الربط المقفلة، ومتجر قائم فيه
        // منتجات/فئات/تخصيص مربوط أصلًا فلا ينكسر عمل بائع قديم.
        linked: !!getSetting(db, 'storeDashboardLinkedAt')
          || data.products.length > 0 || data.categories.length > 0
          || !!(data.settings.storeLogo || data.settings.storeTagline
            || (data.settings.storeName
              && !['متجري', 'المتجر الليبي'].includes(data.settings.storeName))),
        linkedUsername: getSetting(db, 'storeDashboardLinkedUsername') || '',
        ownerUsername: workspaceOwnerUsername(activeWorkspaceId),
        sheetLinked: !!storeSheetCfg.passUrl,
        sheetPassLinked: !!storeSheetCfg.passUrl,
        sheetPullLinked: !!storeSheetCfg.pullUrl,
        // v481 ميلود: طلبات المتجر تُسحب من Google Sheet نفسه
        // ولا تُحفظ في قاعدة البيانات؛ الإحصائيات وأحدث الطلبات
        // من صفوف الشيت مباشرة، ولا طلب يمر للوحة المنصة.
        sheetOrdersError: sheetOrders.error || '',
        ...(() => {
          const rows = sheetOrders.orders || [];
          const today = algiersToday();
          const revenue = rows.reduce((a, o) => a + (Number(o.total) || 0), 0);
          const daily = new Map(), top = new Map();
          for (const o of rows) {
            if (o.day) daily.set(o.day, (daily.get(o.day) || 0) + 1);
            const t = top.get(o.product) || { product: o.product, orders: 0, revenue: 0 };
            t.orders++; t.revenue += Number(o.total) || 0; top.set(o.product, t);
          }
          return {
            stats: {
              products: data.products.length,
              activeProducts: data.products.filter((x) => x.active).length,
              categories: data.categories.length,
              storeOrders: rows.length,
              ordersToday: rows.filter((o) => o.day === today).length,
              revenue,
              avgOrder: rows.length ? Math.round(revenue / rows.length) : 0,
            },
            dailyOrders: [...daily.entries()].sort().map(([day, n]) => ({ day, n })),
            topProducts: [...top.values()].sort((a, b) => b.orders - a.orders).slice(0, 5),
          };
        })(),
        recentOrders: [...(sheetOrders.orders || [])].reverse().slice(0, 100)
          .map((o) => ({
            id: o.sheet_row, product_code: '', product: o.product,
            customer_name: o.customer_name, phone: o.phone,
            wilaya: o.wilaya, commune: o.commune, quantity: o.quantity,
            variant: o.variant, color: '', size: '',
            delivery_method: '', bundle_label: o.offer || '',
            cross_sell_name: '', price: o.price, delevery: o.delevery,
            total: o.total, sheet_status: o.sheet_status || 'في الشيت',
            created_at: o.date_raw || o.day || '',
          })) });
    }
    // v472 ميلود: ربط لوحة التحكم مع المتجر بكود تحقق — الضغط
    // على «ربط» يولّد كودًا يظهر في البوب أب لينسخه، ثم يضعه مع
    // اسم المستخدم المسجل في لوحة التحكم فيتحقق الخادم ويربط.
    // بعد الربط تسجيل دخول واحد وتوجيه مباشر للوحة المتجر، ولا
    // طريق من المتجر للوحة المنصة (أزرار العكس محذوفة v465).
    // v474 ميلود: فحص اسم المستخدم قبل إرسال الكود — موجود في
    // قواعد البيانات أو لا، وزر الإرسال معطّل حتى اسم صحيح.
    const storeLinkUsernameState = (username) => {
      const mine = [user.username, workspaceOwnerUsername(activeWorkspaceId)]
        .map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
      let exists = false;
      try {
        ensureWorkspaceRegistry();
        exists = !!mainDb.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username)
          || !!mainDb.prepare('SELECT id FROM workspaces WHERE lower(owner_username) = ?').get(username);
      } catch { exists = mine.includes(username); }
      return { exists, correct: exists && mine.includes(username) };
    };
    if (path === '/api/store/link/username-check' && req.method === 'GET') {
      if (!need('admin')) return;
      if (!enforceRate(res, `store-link-usercheck:${user.id}`, 120, 60 * 1000)) return;
      recordRate(`store-link-usercheck:${user.id}`, 60 * 1000);
      const username = String(url.searchParams.get('username') || '').trim().toLowerCase();
      if (!username) return sendJson(res, 200, { username, exists: false, correct: false,
        status: 'empty', message: '' });
      const { exists, correct } = storeLinkUsernameState(username);
      return sendJson(res, 200, { username, exists, correct,
        status: correct ? 'correct' : exists ? 'exists-not-yours' : 'not-found',
        message: correct ? '✓ اسم المستخدم موجود وصحيح'
          : exists ? '✕ اسم المستخدم موجود لكنه ليس حساب لوحة تحكمك'
          : '✕ اسم المستخدم غير موجود في قواعد البيانات' });
    }
    // v474 ميلود: الكود لا يظهر في لوحة تحكم المتجر أبدًا؛ يُرسل
    // إلى لوحة منصة KORVEX الأصلية وحدها في بوب أب هناك، لضمان
    // الربط الصحيح والتأكد من اليوزر.
    if (path === '/api/store/link/code' && req.method === 'POST') {
      if (!need('admin')) return;
      if (!enforceRate(res, `store-link-code:${user.id}`, 10, 60 * 60 * 1000)) return;
      recordRate(`store-link-code:${user.id}`, 60 * 60 * 1000);
      const username = String(body.username || '').trim().toLowerCase();
      const { exists, correct } = storeLinkUsernameState(username);
      if (!exists) {
        return fail(res, 400, 'اسم المستخدم غير موجود في قواعد البيانات');
      }
      if (!correct) {
        return fail(res, 400, 'اسم المستخدم موجود لكنه ليس حساب لوحة تحكمك');
      }
      const code = String(randomInt(100000, 1000000));
      setSetting(db, 'storeLinkCodeHash',
        createHash('sha256').update(`${username}:${code}`).digest('hex'));
      setSetting(db, 'storeLinkCodePlain', code);
      setSetting(db, 'storeLinkCodeUsername', username);
      setSetting(db, 'storeLinkCodeExpiresAt', String(Date.now() + 10 * 60 * 1000));
      setSetting(db, 'storeLinkCodeAttempts', '0');
      return sendJson(res, 200, { ok: true, sentTo: 'platform', expiresInSeconds: 600,
        message: 'أُرسل كود التحقق إلى لوحة تحكم المنصة KORVEX الأصلية، ستجده هناك في بوب أب' });
    }
    if (path === '/api/store/link/pending-code' && req.method === 'GET') {
      if (!need('admin')) return;
      // البوب أب في لوحة المنصة الأصلية وحدها، لا لوحة المتجر.
      if (String(req.headers['x-korvex-surface'] || '') !== 'platform') {
        return sendJson(res, 200, { ok: true, code: null });
      }
      const username = getSetting(db, 'storeLinkCodeUsername') || '';
      const code = getSetting(db, 'storeLinkCodePlain') || '';
      const expiresAt = Number(getSetting(db, 'storeLinkCodeExpiresAt')) || 0;
      const { correct } = username ? storeLinkUsernameState(username) : { correct: false };
      if (!code || !correct || Date.now() > expiresAt) {
        return sendJson(res, 200, { ok: true, code: null });
      }
      return sendJson(res, 200, { ok: true, code, username, expiresAt });
    }
    if (path === '/api/store/link/verify' && req.method === 'POST') {
      if (!need('admin')) return;
      if (!enforceRate(res, `store-link-verify:${user.id}`, 20, 60 * 60 * 1000)) return;
      recordRate(`store-link-verify:${user.id}`, 60 * 60 * 1000);
      const username = String(body.username || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      const savedHash = getSetting(db, 'storeLinkCodeHash') || '';
      const savedUser = getSetting(db, 'storeLinkCodeUsername') || '';
      const expiresAt = Number(getSetting(db, 'storeLinkCodeExpiresAt')) || 0;
      const attempts = Number(getSetting(db, 'storeLinkCodeAttempts')) || 0;
      const mine = [user.username, workspaceOwnerUsername(activeWorkspaceId)]
        .map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
      if (!mine.includes(username) || username !== savedUser) {
        return fail(res, 400, 'اسم المستخدم لا يطابق حساب لوحة التحكم المسجل');
      }
      if (!savedHash || Date.now() > expiresAt) {
        return fail(res, 400, 'انتهت صلاحية كود التحقق، اطلب كودًا جديدًا');
      }
      if (attempts >= 5) {
        return fail(res, 429, 'محاولات كثيرة، اطلب كود تحقق جديدًا');
      }
      const given = createHash('sha256').update(`${username}:${code}`).digest();
      const saved = Buffer.from(savedHash, 'hex');
      if (saved.length !== given.length || !timingSafeEqual(given, saved)) {
        setSetting(db, 'storeLinkCodeAttempts', String(attempts + 1));
        return fail(res, 400, 'كود التحقق غير صحيح');
      }
      setSetting(db, 'storeDashboardLinkedAt', nowIso());
      setSetting(db, 'storeDashboardLinkedUsername', username);
      setSetting(db, 'storeLinkCodeHash', '');
      setSetting(db, 'storeLinkCodePlain', '');
      setSetting(db, 'storeLinkCodeExpiresAt', '');
      setSetting(db, 'storeLinkCodeAttempts', '0');
      logAudit(user, 'ربط لوحة التحكم مع المتجر', 'store-link', '', username);
      return sendJson(res, 200, { ok: true, linked: true, linkedUsername: username });
    }
    if (path === '/api/store/shipping' && req.method === 'PUT') {
      if (!need('admin')) return;
      const zoneFees = saveStoreShipping(db, body, setSetting);
      logAudit(user, 'أسعار توصيل المتجر', 'store-shipping', '', '');
      return sendJson(res, 200, { zoneFees, ...storeData(db, getSetting) });
    }
    if (path === '/api/store/settings' && req.method === 'PUT') {
      if (!need('admin')) return;
      ensureStoreTables(db);
      // v433: التحقق كله قبل أي حفظ؛ قيمة مرفوضة لا تبقى مخزنة.
      if (body.storeTemplate !== undefined
        && !STORE_TEMPLATES.includes(String(body.storeTemplate))) {
        return fail(res, 400, 'قالب غير معروف');
      }
      for (const k of STORE_PROTECTION_KEYS) {
        if (body[k] !== undefined && !['0', '1'].includes(String(body[k]))) {
          return fail(res, 400, 'خاصية حماية غير صالحة');
        }
      }
      for (const k of ['storeMetaPixelId', 'storeTiktokPixelId']) {
        if (body[k] !== undefined && String(body[k]).trim()
          && !/^[A-Za-z0-9_-]{5,64}$/.test(String(body[k]).trim())) {
          return fail(res, 400, 'معرف بكسل غير صالح');
        }
      }
      for (const key of STORE_SETTING_KEYS) {
        if (body[key] === undefined) continue;
        const maxLen = key === 'storeFavicon' ? 400000 : 2000;
        if (typeof body[key] !== 'string' || body[key].length > maxLen) {
          return fail(res, 400, `إعداد ${key} غير صالح`);
        }
        const value = body[key].trim();
        if (key === 'storeFavicon' && value
          && !/^https:\/\//.test(value)
          && !/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) {
          return fail(res, 400, 'أيقون المتجر غير صالح');
        }
        setSetting(db, key, value);
      }
      // v424: القالب والحماية والبكسل تُتحقق قبل الحفظ في القاعدة
      if (body.storeTemplate !== undefined
        && !STORE_TEMPLATES.includes(String(body.storeTemplate))) {
        return fail(res, 400, 'قالب غير معروف');
      }
      for (const k of STORE_PROTECTION_KEYS) {
        if (body[k] !== undefined && !['0', '1'].includes(String(body[k]))) {
          return fail(res, 400, 'خاصية حماية غير صالحة');
        }
      }
      for (const k of ['storeMetaPixelId', 'storeTiktokPixelId']) {
        if (body[k] !== undefined && String(body[k]).trim()
          && !/^[A-Za-z0-9_-]{5,64}$/.test(String(body[k]).trim())) {
          return fail(res, 400, 'معرف بكسل غير صالح');
        }
      }
      // v481 ميلود: بطاقة Google Sheet بحقلين — رابط تمرير
      // الطلبات إلى الشيت، ورابط سحب الطلبات منه وعرضها في
      // لوحة تحكم المتجر. يُخزنان مشفرين في قاعدة البيانات،
      // والطلبات نفسها لا تُحفظ فيها أبدًا.
      const validSheetScriptUrl = (url) => {
        const localTest = process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1'
          && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url);
        if (!url || localTest) return true;
        try {
          const u = new URL(url);
          return u.protocol === 'https:'
            && u.hostname.toLowerCase() === 'script.google.com'
            && !u.username && !u.password;
        } catch { return false; }
      };
      if (body.storeSheetReceiverUrl !== undefined) {
        const url = String(body.storeSheetReceiverUrl || '').trim();
        if (!validSheetScriptUrl(url)) {
          return fail(res, 400, 'رابط تمرير الطلبات يجب أن يكون رابط نشر Google الرسمي https://script.google.com/.../exec');
        }
        setSetting(db, 'storeSheetReceiverUrlEnc', url ? encryptSecret(APP_SECRET, url) : '');
        setSetting(db, 'storeSheetDisabled', url ? '0' : '1');
        storeSheetOrdersCache.clear();
      }
      if (body.storeSheetPullUrl !== undefined) {
        const url = String(body.storeSheetPullUrl || '').trim();
        if (!validSheetScriptUrl(url)) {
          return fail(res, 400, 'رابط سحب الطلبات يجب أن يكون رابط نشر Google الرسمي https://script.google.com/.../exec');
        }
        setSetting(db, 'storeSheetPullUrlEnc', url ? encryptSecret(APP_SECRET, url) : '');
        storeSheetOrdersCache.clear();
      }
      if (body.storeSheetReceiverToken !== undefined) {
        const tok = String(body.storeSheetReceiverToken || '').trim();
        setSetting(db, 'storeSheetReceiverTokenEnc', tok ? encryptSecret(APP_SECRET, tok) : '');
      }
      if (body.storeSheetPullToken !== undefined) {
        const tok = String(body.storeSheetPullToken || '').trim();
        setSetting(db, 'storeSheetPullTokenEnc', tok ? encryptSecret(APP_SECRET, tok) : '');
      }
      // v423: الاسم والوصف يُخزنان في الميتا داتا نفسها.
      if (body.storeName !== undefined) setSetting(db, 'storeMetaTitle', String(body.storeName).trim());
      if (body.storeDescription !== undefined) {
        setSetting(db, 'storeMetaDescription', String(body.storeDescription).trim());
      }
      // v465 ميلود: قالب لا يثبت ويرجع للأصل — الرد لا يُقال ناجحًا
      // إلا والقيمة المقروءة من القاعدة هي المرسلة حرفيًا.
      if (body.storeTemplate !== undefined
        && getSetting(db, 'storeTemplate') !== String(body.storeTemplate).trim()) {
        return fail(res, 503, 'تعذر تثبيت القالب في قاعدة البيانات الآن، أعد المحاولة بعد لحظات');
      }
      logAudit(user, 'تخصيص المتجر', 'store', '', '');
      return sendJson(res, 200, storeData(db, getSetting));
    }
    if (path === '/api/store/categories' && req.method === 'POST') {
      if (!need('admin')) return;
      ensureStoreTables(db);
      const name = String(body.name || '').trim();
      if (!name) return fail(res, 400, 'اسم الفئة مطلوب');
      const info = db.prepare(`INSERT INTO store_categories(name, sort_order, active, created_at, updated_at)
        VALUES(?,?,?,?,?)`).run(name, Number(body.sortOrder) || 0,
        body.active === false ? 0 : 1, nowIso(), nowIso());
      return sendJson(res, 201, { id: Number(info.lastInsertRowid),
        ...storeData(db, getSetting) });
    }
    const storeCatMatch = path.match(/^\/api\/store\/categories\/(\d+)$/);
    if (storeCatMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
      if (!need('admin')) return;
      ensureStoreTables(db);
      const id = Number(storeCatMatch[1]);
      if (!db.prepare('SELECT id FROM store_categories WHERE id=?').get(id))
        return fail(res, 404, 'الفئة غير موجودة');
      if (req.method === 'DELETE') {
        db.prepare("UPDATE store_products SET category_id=NULL, category_name='' WHERE category_id=?").run(id);
        db.prepare('DELETE FROM store_categories WHERE id=?').run(id);
      } else {
        const name = String(body.name || '').trim();
        if (!name) return fail(res, 400, 'اسم الفئة مطلوب');
        db.prepare(`UPDATE store_categories SET name=?, sort_order=?, active=?, updated_at=?
          WHERE id=?`).run(name, Number(body.sortOrder) || 0,
          body.active === false ? 0 : 1, nowIso(), id);
        db.prepare('UPDATE store_products SET category_name=? WHERE category_id=?').run(name, id);
      }
      return sendJson(res, 200, storeData(db, getSetting));
    }
    // v431: منتج لوحة المتجر لا يُقال عنه حُفظ إلا بعد نسخه إلى
    // القاعدة الدائمة والتحقق من بقائه؛ إن استُعيدت نسخة أحدث
    // ومحته أُعيد تطبيقه مرة، وإن تعذر الحفظ رُد خطأ واضح لا نجاح وهمي.
    const saveProductDurable = async (apply, verify) => {
      let product = apply();
      if (!tursoConfigured()) return product;
      for (let attempt = 0; attempt < 2; attempt++) {
        const wsId = requestWorkspaceId;
        const result = await backupDb();
        activateWorkspace(wsId);
        ensureStoreTables(db);
        const still = verify(product);
        if (result?.ok && result.action !== 'restored' && still) {
          durableAtChanges = totalChanges(db);
          durableAtMainChanges = totalChanges(mainDb);
          return product;
        }
        if (attempt === 0 && !still) { product = apply(); continue; }
        if (attempt === 0 && !result?.ok) continue;
        return null;
      }
      return null;
    };
    if (path === '/api/store/products' && req.method === 'POST') {
      if (!need('admin')) return;
      seedStoreIfOwner(db, activeWorkspaceId, getSetting, setSetting);
      const product = await saveProductDurable(
        () => saveStoreProduct(db, body),
        (saved) => { const r = db.prepare(
            'SELECT cross_sell, cross_sell_code FROM store_products WHERE code=?')
            .get(saved?.code);
          return !!r && !!r.cross_sell === !!saved?.crossSell
            && (r.cross_sell_code || '') === (saved?.crossSellCode || ''); });
      if (!product) return fail(res, 503, 'تعذر حفظ المنتج في قاعدة البيانات الآن، أعد المحاولة بعد لحظات');
      logAudit(user, 'إنشاء منتج متجر', 'store-product', product.code, product.name);
      return sendJson(res, 201, { product, ...storeData(db, getSetting) });
    }
    const storeProdMatch = path.match(/^\/api\/store\/products\/(\d+)$/);
    if (storeProdMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
      if (!need('admin')) return;
      ensureStoreTables(db);
      const id = Number(storeProdMatch[1]);
      if (!db.prepare('SELECT id FROM store_products WHERE id=?').get(id))
        return fail(res, 404, 'المنتج غير موجود');
      if (req.method === 'DELETE') {
        const gone = await saveProductDurable(() => {
          db.exec('BEGIN');
          try {
            const goneCode = db.prepare('SELECT code FROM store_products WHERE id=?').get(id)?.code;
            db.prepare('DELETE FROM store_product_images WHERE product_id=?').run(id);
            db.prepare('DELETE FROM store_products WHERE id=?').run(id);
            // v465: حذف هدف كروس سيل يفك الروابط المشيرة إليه
            if (goneCode) db.prepare(`UPDATE store_products
              SET cross_sell=0, cross_sell_code='' WHERE cross_sell_code=?`).run(goneCode);
            db.exec('COMMIT');
          } catch (e) {
            try { db.exec('ROLLBACK'); } catch { /* لا معاملة */ }
            throw e;
          }
          return true;
        }, () => !db.prepare('SELECT id FROM store_products WHERE id=?').get(id));
        if (!gone) return fail(res, 503, 'تعذر حذف المنتج من قاعدة البيانات الآن، أعد المحاولة بعد لحظات');
        return sendJson(res, 200, storeData(db, getSetting));
      }
      const product = await saveProductDurable(
        () => saveStoreProduct(db, body, id),
        (saved) => { const r = db.prepare(
            'SELECT cross_sell, cross_sell_code FROM store_products WHERE id=?').get(id);
          return !!r && !!r.cross_sell === !!saved?.crossSell
            && (r.cross_sell_code || '') === (saved?.crossSellCode || ''); });
      if (!product) return fail(res, 503, 'تعذر حفظ المنتج في قاعدة البيانات الآن، أعد المحاولة بعد لحظات');
      return sendJson(res, 200, { product, ...storeData(db, getSetting) });
    }
    // واجهة الزبائن العامة: بلا تسجيل دخول، بيانات المتجر النشطة
    // ومناطق الشحن الموحدة (ليبيا 133/481) كما في المنصة حرفيًا.
    const storefrontMatch = path.match(/^\/api\/storefront\/([A-Za-z0-9_.-]+)(\/order)?$/);
    if (storefrontMatch) {
      const owner = decodeURIComponent(storefrontMatch[1]);
      let wsId = workspaceIdForOwner(owner);
      if (!wsId && tursoConfigured()) {
        // v454 ميلود: نسخة خادم فارغة فشلت مزامنتها كانت ترد
        // «المتجر غير موجود» 404 لمتجر موجود فعلًا. غياب المالك
        // محليًا لا يُدّعى إلا بعد مزامنة مثبتة: إعادة مزامنة
        // قسرية مرة، فإن بقيت غير مثبتة فالرد 503 صريح لا 404
        // كاذب، وإن ظهر المالك بعدها تُفتح مساحته في نفس الطلب.
        // v457: كالدخول في v456 — مهلة ميتا 1.5 ثانية على نسخة
        // باردة تنتهي قبل رد Turso فتبقى فارغة؛ المتجر يعيد
        // المزامنة بمهلة واسعة حتى يستعيد قاعدته في نفس الطلب.
        let retrySync = null;
        for (let attempt = 0; attempt < 3 && !wsId; attempt++) {
          retrySync = await syncDbFromTurso(0, { timeoutMs: 10000 });
          wsId = workspaceIdForOwner(owner);
          if (retrySync && retrySync.ok !== false) break;
        }
        if (!wsId && retrySync && retrySync.ok === false && !retrySync.restored) {
          // v456: رمز/سبب المزامنة فقط في الرد للتشخيص الحي،
          // بلا رسائل خطأ خام أو أي بيانات.
          return sendJson(res, 503, {
            error: 'تعذر التأكد من أحدث البيانات الآن — أعد المحاولة بعد لحظات',
            sync: { status: retrySync.status || '', action: retrySync.action || '',
              errorCode: retrySync.errorCode || null,
              reason: retrySync.conflict?.reason || null },
          });
        }
        if (wsId) requestWorkspaceId = wsId;
      }
      if (!wsId) return fail(res, 404, 'المتجر غير موجود');
      activateWorkspace(wsId);
      seedStoreIfOwner(db, wsId, getSetting, setSetting);
      if (!storefrontMatch[2] && req.method === 'GET') {
        const data = storeData(db, getSetting, { publicOnly: true });
        return sendJson(res, 200, { ...data, ownerUsername: owner,
          zones: CANONICAL_ZONES.libya.zones.map((z) => ({
            id: z.canonicalId, name: z.name,
            subzones: z.subzones.map((sz) => ({ id: sz.canonicalId,
              name: sz.name,
              fee: data.zoneFees[z.canonicalId] ?? sz.currentFee })) })) });
      }
      if (storefrontMatch[2] && req.method === 'POST') {
        if (!enforceRate(res, `store-order:${clientIp(req)}`, 30, 60 * 60 * 1000)) return;
        recordRate(`store-order:${clientIp(req)}`, 60 * 60 * 1000);
        const data = storeData(db, getSetting, { publicOnly: true });
        const product = data.products.find((x) => x.code === String(body.productCode || ''));
        if (!product) return fail(res, 404, 'المنتج غير موجود أو مخفي');
        const name = String(body.customerName || '').trim();
        const phone = String(body.phone || '').replace(/\s+/g, '');
        // v424 الحماية: كل خاصية تُفعّل وتُعطّل من لوحة المتجر
        const prot = data.settings || {};
        if (prot.storeProtectHoneypot !== '0' && String(body.website || '').trim()) {
          return sendJson(res, 201, { ok: true, success: true, orderId: null });
        }
        const phoneOk = prot.storeProtectPhone === '0'
          ? /^0?\d{9,10}$/.test(phone) : /^09\d{8}$/.test(phone);
        if (!name || !phoneOk) {
          return fail(res, 400, 'أدخل الاسم ورقم هاتف صحيحًا');
        }
        // v433: اسم test لا يرى نجاحًا بلا طلبية؛ رفض صريح قبل الحارس.
        if (name.toLowerCase().split(/[^a-z0-9]+/).some((t) => /^test\d*$/.test(t))) {
          return fail(res, 400, 'أدخل اسمك الحقيقي لإتمام الطلب');
        }
        const zone = CANONICAL_ZONES.libya.zones
          .find((z) => z.canonicalId === Number(body.zoneId));
        const subzone = zone?.subzones
          .find((sz) => sz.canonicalId === Number(body.subzoneId));
        if (!zone || !subzone) return fail(res, 400, 'اختر منطقة التوصيل');
        // v429 الباندل المختار: سعره النهائي وكميته من بيانات المنتج
        // في الخادم لا من المتصفح، ويُرسل مع الطلب شيتًا أو منصة.
        const bundle = body.bundle && product.bundleEnabled
          && product.bundlePrice != null && product.bundleQuantity >= 2
          ? product : null;
        const quantity = bundle ? product.bundleQuantity
          : Math.max(1, Math.floor(Number(body.quantity) || 1));
        // v433: كمية بلا سقف كانت تقبل مليونًا؛ سقف واقعي 100.
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
          return fail(res, 400, 'الكمية يجب أن تكون بين 1 و100');
        }
        // لون/مقاس غير موجودين في المنتج يُرفضان لا يُقبلان صامتًا.
        const colorIn = String(body.color || '').trim();
        const sizeIn = String(body.size || '').trim();
        if ((product.clr?.length && colorIn && !product.clr.includes(colorIn))
          || (product.size?.length && sizeIn && !product.size.includes(sizeIn))) {
          return fail(res, 400, 'اختر لونًا ومقاسًا من خيارات المنتج');
        }
        // إعداد المنزل/المكتب يعمل فعلًا: الطريقة المختارة يجب أن
        // تكون مفعّلة، وتُرسل مع الطلب شيتًا أو منصة.
        const deliveryMethod = String(body.deliveryMethod || 'home') === 'office' ? 'office' : 'home';
        if ((deliveryMethod === 'home' && prot.storeDeliveryHome === '0')
          || (deliveryMethod === 'office' && prot.storeDeliveryOffice !== '1')) {
          return fail(res, 400, 'طريقة التوصيل المختارة غير متاحة في هذا المتجر');
        }
        const deliveryMethodLabel = deliveryMethod === 'office' ? 'توصيل للمكتب' : 'توصيل للمنزل';
        const variant = [body.color, body.size].map((x) => String(x || '').trim())
          .filter(Boolean).join('/');
        const cross = !bundle && quantity === 1 && body.crossSell && product.crossSell
          ? data.products.find((x) => x.code === product.crossSellCode) : null;
        const itemsPrice = bundle ? Number(product.bundlePrice)
          : product.price * quantity + (cross ? cross.price : 0);
        // فورم libya-store حرفيًا: l-10 رسم ثابت 50 طرابلس/80 خارجها،
        // وغيره رسم المنطقة الفرعية الموحدة، ومجاني قطعتين أو cross-sell.
        const fee = quantity >= 2 || cross ? 0
          : product.code === 'l-10' ? (zone.name.trim() === 'طرابلس' ? 50 : 80)
          : Number(data.zoneFees[zone.canonicalId] ?? subzone.currentFee) || 0;
        const nowDate = new Date();
        const bundleLabel = bundle
          ? `${product.bundleName || 'عرض الباندل'} (${quantity} قطع بـ ${itemsPrice} دل)` : '';
        const orderName = bundle ? `${product.name} — ${bundleLabel}`
          : cross ? `${product.name} + ${cross.name}` : product.name;
        // v431: حد طلبيات الباقة قبل أي توجيه، برسالة عامة للزبون
        // لا تكشف باقة البائع.
        if (planLimitBlock('orders')) {
          return fail(res, 503, 'المتجر غير متاح لاستقبال طلبيات جديدة الآن، يرجى المحاولة لاحقًا');
        }
        // v431: منع التكرار من الخادم بسجل حارس ذري بنفس الرقم وكود
        // المنتج، يعمل في مسار الشيت والمنصة معًا (طلب الشيت لا يدخل
        // orders أصلًا فكان الفحص القديم لا يراه أبدًا)، و24 ساعة
        // حرفية بمعامل ISO، والمطالبة قبل الإرسال فلا سباق متوازٍ.
        let guardClaim = null;
        if (prot.storeProtectDuplicate !== '0') {
          ensureStoreTables(db);
          const phoneKey = phone.replace(/\D/g, '').slice(-9);
          const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          const claimedAt = nowDate.toISOString();
          const info = db.prepare(`INSERT INTO store_order_guard(phone_key, product_code, claimed_at)
            VALUES(?,?,?) ON CONFLICT(phone_key, product_code)
            DO UPDATE SET claimed_at=excluded.claimed_at, route='', order_id=NULL
            WHERE store_order_guard.claimed_at <= ?`)
            .run(phoneKey, product.code, claimedAt, cutoff);
          if (!info.changes) {
            return fail(res, 409, 'طلبك مسجل من قبل بنفس الرقم والمنتج، سنتصل بك للتأكيد');
          }
          guardClaim = { phoneKey, code: product.code, claimedAt };
        }
        const releaseGuard = () => {
          if (!guardClaim) return;
          try { db.prepare(`DELETE FROM store_order_guard
            WHERE phone_key=? AND product_code=? AND claimed_at=?`)
            .run(guardClaim.phoneKey, guardClaim.code, guardClaim.claimedAt); } catch { /* */ }
          guardClaim = null;
        };
        // v481 ميلود: قناة واحدة فقط هي Google Sheet حرفيًا،
        // وطلب المتجر لا يُحفظ في قاعدة البيانات أبدًا لتوفير
        // المساحة؛ يُعرض لاحقًا بسحبه من الشيت نفسه.
        const storeCfg = storeSheetConfig(wsId);
        const sheetUrl = storeCfg.passUrl;
        if (!sheetUrl) {
          releaseGuard();
          return fail(res, 503, 'المتجر غير جاهز لاستقبال الطلبات الآن، يرجى المحاولة لاحقًا');
        }
        const sheetToken = storeCfg.passToken;
        const storeOrderRef = 'store-' + randomBytes(8).toString('hex');
        try {
          releaseDbLockTemporarily();
          try {
          await sendOrderToSheet(sheetUrl, sheetToken,
            getSetting(db, 'sheetName', 'Sheet1'), {
              id: storeOrderRef, date_raw: nowDate.toISOString(),
              product: orderName, customer_name: name, phone,
              wilaya: zone.name, commune: subzone.name, quantity,
              variant: [variant, bundle ? bundleLabel : '', deliveryMethodLabel].filter(Boolean).join(' | '),
              bundle: bundle ? bundleLabel : '', offer: bundle ? bundleLabel : '',
              price: itemsPrice, delevery: fee, total: itemsPrice + fee,
              zone_id: subzone.companies?.forsan?.zoneId || null,
              subzone_id: subzone.companies?.forsan?.subzoneId || null,
              subzone_name: subzone.name,
            }, deliveryZonesStatic.zones || []);
          } finally { await reacquireDbLock(30000); activateWorkspace(wsId); }
        } catch (e) {
          releaseGuard();
          console.warn('تعذر إرسال طلب المتجر للشيت:', e.message);
          return fail(res, 502, 'تعذر إرسال الطلب، يرجى المحاولة مرة أخرى');
        }
        storeSheetOrdersCache.clear();
        if (guardClaim) db.prepare(`UPDATE store_order_guard SET route='sheet', order_id=NULL
          WHERE phone_key=? AND product_code=? AND claimed_at=?`)
          .run(guardClaim.phoneKey, guardClaim.code, guardClaim.claimedAt);
        return sendJson(res, 201, { ok: true, success: true, orderId: null,
          routed: 'sheet', total: itemsPrice + fee, delevery: fee });
      }
    }

    // --- حسابي (صفحة الإعدادات للمدير فقط ضمن قاعدة المدير فقط) ---
    // الحقول شخصية لصاحب الحساب، لكن الصفحة ونقاطها لا تُفتح لغير
    // المدير حتى لا تظهر تعديلات الحزمة لأي دور آخر. كل عملية على
    // حساب الجلسة نفسه حصرًا: لا معرف في المسار أو الجسم يُقبل.
    if (path === '/api/account' && req.method === 'GET') {
      if (!need('read')) return;
      return sendJson(res, 200, { user: ownAccount(user), superAdminSeparate: false });
    }
    if (path === '/api/account' && req.method === 'PATCH') {
      if (!need('read')) return;
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      if (!row) return fail(res, 404, 'الحساب غير موجود');
      for (const field of ['username', 'fullName', 'email']) {
        if (body[field] !== undefined && typeof body[field] !== 'string') {
          return fail(res, 400, `حقل ${field} يجب أن يكون نصًا`);
        }
      }
      const username = body.username === undefined ? row.username : String(body.username).trim();
      const fullName = body.fullName === undefined ? (row.full_name || '') : cleanFullName(body.fullName);
      const email = body.email === undefined ? (row.email || '') : String(body.email).trim().toLowerCase();
      const accountNameError = fullNameError(fullName, body.fullName !== undefined);
      if (accountNameError) return fail(res, 400, accountNameError);
      const accountUsernameError = usernameError(username);
      if (accountUsernameError) return fail(res, 400, accountUsernameError);
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return fail(res, 400, 'البريد الإلكتروني غير صالح');
      }
      let avatar = row.avatar_data || '';
      if (body.avatar !== undefined) {
        avatar = validAvatarData(body.avatar);
        if (avatar === null) return fail(res, 400, 'الصورة غير صالحة: صورة JPEG أو PNG أو WebP مضغوطة فقط');
      }
      if (username !== row.username && activeWorkspaceId > 1
        && workspaceOwnerUsername(activeWorkspaceId) === row.username) {
        return fail(res, 403, 'اسم المستخدم هو رابطك الشخصي ولا يتغير');
      }
      const identityChanged = username !== row.username || email !== (row.email || '');
      if (identityChanged && !(await verifyPasswordAsync(body.currentPassword || '', row.password_hash))) {
        return fail(res, 403, 'أدخل كلمة المرور الحالية الصحيحة لتغيير اسم المستخدم أو البريد');
      }
      if (db.prepare('SELECT id FROM users WHERE id <> ? AND lower(username) = lower(?)').get(user.id, username)
        || (activeWorkspaceId > 1 && mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id<>?').get(username, activeWorkspaceId))) {
        return fail(res, 409, 'اسم المستخدم موجود مسبقًا');
      }
      if (email && db.prepare('SELECT id FROM users WHERE id <> ? AND lower(email) = lower(?)').get(user.id, email)) {
        return fail(res, 409, 'البريد الإلكتروني مستعمل في حساب آخر');
      }
      const wasWorkspaceOwner = workspaceOwnerUsername(activeWorkspaceId) === row.username;
      db.prepare('UPDATE users SET username=?, full_name=?, email=?, avatar_data=? WHERE id=?')
        .run(username, fullName, email, avatar, user.id);
      if (wasWorkspaceOwner)
        mainDb.prepare('UPDATE workspaces SET owner_username=?, updated_at=? WHERE id=?').run(username, nowIso(), activeWorkspaceId);
      // اسم المستخدم داخل التوكن الموقّع: تغييره يبطل الجلسات القديمة
      // كلها ويصدر جلسة جديدة لهذا الجهاز وحده حتى لا يُقفل عليه.
      if (username !== row.username) {
        revokeUserSessions(db, user.id);
        if (activeWorkspaceId > 1) {
          const oldRegistry = mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id=?')
            .get(row.username, activeWorkspaceId);
          if (oldRegistry) revokeUserSessions(mainDb, oldRegistry.id);
        }
        const s = activeWorkspaceId > 1
          ? createRegistrySession(username, row.role)
          : createSession(db, { id: user.id, username, role: row.role }, APP_SECRET);
        setSessionCookie(req, res, s.token, s.expires);
      }
      return sendJson(res, 200, { user: ownAccount(user) });
    }
    if (path === '/api/account/password' && req.method === 'POST') {
      if (!need('read')) return;
      // scope=super يعني كلمة مرور السوبر أدمن، وهي هنا كلمة مرور
      // حساب المدير نفسه إذ لا دور أعلى منه في المنصة (حدّ مصرّح به
      // في الواجهة)، فالمسار والتحقق والإبطال واحد حرفيًا.
      if (body.scope !== undefined && !['account', 'super'].includes(body.scope)) {
        return fail(res, 400, 'نطاق كلمة المرور غير معروف');
      }
      if (body.scope === 'super' && user.role !== 'admin') return fail(res, 403, 'كلمة مرور المدير للمدير فقط');
      if (!enforceRate(res, `password-change:${user.id}:${clientIp(req)}`, 10, 15 * 60 * 1000)) return;
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      if (!row) return fail(res, 404, 'الحساب غير موجود');
      if (!(await verifyPasswordAsync(body.currentPassword || '', row.password_hash))) {
        recordRate(`password-change:${user.id}:${clientIp(req)}`, 15 * 60 * 1000);
        return fail(res, 403, 'كلمة المرور الحالية غير صحيحة');
      }
      const next = String(body.newPassword || '');
      const pwError = passwordPolicyError(next, row.username);
      if (pwError) return fail(res, 400, pwError);
      if (next !== String(body.confirmPassword || '')) {
        return fail(res, 400, 'تأكيد كلمة المرور لا يطابق كلمة المرور الجديدة');
      }
      if (await verifyPasswordAsync(next, row.password_hash)) {
        return fail(res, 400, 'كلمة المرور الجديدة هي الحالية نفسها');
      }
      try { db.prepare('UPDATE users SET password_hash=?, password_must_change=0, password_prompt_seen=1 WHERE id=?').run(hashPassword(next), user.id); }
      catch { db.prepare('UPDATE users SET password_hash=?, password_must_change=0 WHERE id=?').run(hashPassword(next), user.id); }
      if (activeWorkspaceId > 1) {
        try { mainDb.prepare('UPDATE users SET password_hash=?, password_must_change=0, password_prompt_seen=1 WHERE lower(username)=lower(?) AND workspace_id=?').run(hashPassword(next), row.username, activeWorkspaceId); } catch { /* المزامنة تنقلها */ }
      }
      // إبطال كل الجلسات القديمة (صفوفًا وتوكنات موقّعة)، ثم جلسة
      // جديدة لهذا الجهاز وحده حتى يكمل المدير دون إعادة دخول.
      revokeUserSessions(db, user.id);
      if (activeWorkspaceId > 1) {
        const reg = mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id=?').get(row.username, activeWorkspaceId);
        if (reg) revokeUserSessions(mainDb, reg.id);
      }
      const s = activeWorkspaceId > 1
        ? createRegistrySession(row.username, row.role)
        : createSession(db, { id: user.id, username: row.username, role: row.role }, APP_SECRET);
      setSessionCookie(req, res, s.token, s.expires);
      return sendJson(res, 200, { ok: true, user: ownAccount(user),
        message: 'تغيّرت كلمة المرور وأُبطلت كل الجلسات القديمة' });
    }


    if (path === '/api/account/password-prompt/ack' && req.method === 'POST') {
      if (!need('read')) return;
      try { db.prepare('UPDATE users SET password_prompt_seen=1 WHERE id=?').run(user.id); } catch { /* عمود جديد */ }
      if (activeWorkspaceId > 1) {
        try { mainDb.prepare('UPDATE users SET password_prompt_seen=1 WHERE lower(username)=lower(?) AND workspace_id=?').run(user.username, activeWorkspaceId); } catch { /* */ }
      }
      return sendJson(res, 200, { ok: true });
    }
    // --- Webhook بوت تيليغرام المركزي ---
    // الزبون يضغط زر الربط في المنصة ثم Start في البوت؛ الكود المخفي
    // في الرابط يصل هنا مع معرف محادثته فيُربط بصاحب البزنس وحده.
    if (path === '/api/telegram/webhook' && req.method === 'POST') {
      if (!enforceRate(res, `telegram-webhook:${clientIp(req)}`, 120, 60 * 1000)) return;
      const secret = telegramWebhookSecret(false);
      const given = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const secretOk = !!secret && timingSafeEqual(
        createHash('sha256').update(given).digest(),
        createHash('sha256').update(secret).digest());
      if (!secretOk) return fail(res, 401, 'سر ويبهوك تيليغرام غير صحيح');
      const message = body.message && typeof body.message === 'object' ? body.message : null;
      const chatId = message?.chat?.id;
      const text = String(message?.text || '').trim().slice(0, 500);
      if (!chatId || message?.chat?.type !== 'private') return sendJson(res, 200, { ok: true });
      const reply = async (replyText) => {
        const r = await sendTelegramNotification(replyText, process.env, String(chatId));
        if (r.blocked) markTelegramChatInactive(mainDb, String(chatId));
      };
      const startMatch = text.match(/^\/start(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?$/)
        || text.match(/^(KORVEX[-_\s]?[A-Fa-f0-9]{6}[-_\s]?[A-Fa-f0-9]{6}[-_\s]?[A-Fa-f0-9]{6})$/);
      const pastedCode = startMatch?.[1] || '';
      if (pastedCode) {
        const link = consumeTelegramLinkCode(mainDb, pastedCode, {
          chatId: String(chatId),
          telegramUserId: String(message.from?.id || ''),
          telegramUsername: String(message.from?.username || ''),
        });
        await reply(link
          ? formatTelegramMessage({ icon: '✅', title: 'تم الربط وتفعيل الخصائص بنجاح',
              summary: `صاحب البزنس: ${tgBold(link.owner_username || '')}`,
              lines: ['إشعارات تيليغرام تصلك هنا حسب اختياراتك المحفوظة في المنصة.',
                `لإلغاء الربط في أي وقت: ${tgCode('/unlink')}`] })
          : formatTelegramMessage({ icon: '⚠️', title: 'الكود غير صالح',
              summary: 'الكود منتهٍ أو مستعمل أو غير صحيح.',
              lines: ['ارجع إلى منصة KORVEX ← الإعدادات ← «ربط تيليغرام» ← «حفظ وربط» لتوليد كود جديد ثم الصقه هنا.'] }));
        return sendJson(res, 200, { ok: true });
      }
      if (/^\/start(?:@[A-Za-z0-9_]+)?$/.test(text)) {
        const link = telegramLinkForChat(mainDb, String(chatId));
        await reply(link
          ? formatTelegramMessage({ icon: '✅', title: 'حسابك مربوط بـ KORVEX',
              summary: `صاحب البزنس: ${tgBold(link.owner_username || '')}`,
              lines: ['إشعاراتك تصلك هنا تلقائيًا حسب خصائصك المفعّلة.',
                `لإلغاء الربط: ${tgCode('/unlink')}`] })
          : formatTelegramMessage({ icon: '🚀', title: 'مرحبًا بك في KORVEX',
              summary: 'لربط حسابك والحصول على الإشعارات هنا:',
              lines: ['1️⃣ ادخل منصة KORVEX ← الإعدادات\n2️⃣ اضغط «ربط تيليغرام» واختر الخصائص\n3️⃣ اضغط «حفظ وربط» والصق الكود الوحيد هنا'] }));
        return sendJson(res, 200, { ok: true });
      }
      if (/^\/(unlink|stop)(?:@[A-Za-z0-9_]+)?$/.test(text)) {
        const removed = unlinkTelegramChat(mainDb, String(chatId));
        await reply(formatTelegramMessage(removed
          ? { icon: '🔌', title: 'أُلغي ربط تيليغرام بـ KORVEX',
              summary: 'لن تصلك إشعارات بعد الآن. لإعادة الربط ولّد كودًا جديدًا من إعدادات المنصة.' }
          : { icon: 'ℹ️', title: 'حسابك غير مربوط بـ KORVEX',
              summary: 'ادخل إعدادات المنصة واضغط «ربط تيليغرام» ثم الصق الكود هنا.' }));
        return sendJson(res, 200, { ok: true });
      }
      if (/^\/(help|orders|status|account)(?:@[A-Za-z0-9_]+)?(?:\s+.*)?$/.test(text)) {
        const link = telegramLinkForChat(mainDb, String(chatId));
        await reply(link
          ? formatTelegramMessage({ icon: '✅', title: 'حسابك مربوط بـ KORVEX',
              summary: 'إشعارات مراقبة العمل والتوصيل تصلك هنا تلقائيًا حسب خصائصك المفعّلة.',
              lines: [`لإلغاء الربط: ${tgCode('/unlink')}`,
                'لتعديل الخصائص: منصة KORVEX ← الإعدادات ← «تعديل تيليغرام».'] })
          : formatTelegramMessage({ icon: 'ℹ️', title: 'حسابك غير مربوط بعد',
              summary: 'ادخل منصة KORVEX ← الإعدادات ← «ربط تيليغرام»، اختر الخصائص ثم «حفظ وربط» والصق الكود الوحيد هنا.' }));
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 200, { ok: true });
    }
    // --- Webhook شركة التوصيل (بدون جلسة، بسر إلزامي) ---
    // بلا سر مضبوط لا يُقبل أي webhook: وإلا استطاع أي شخص تزوير حالة
    // شحنة ومبلغها وملاحظة ساعيها بتخمين كود التتبع.
    if (path === '/api/webhooks/accuratess' && req.method === 'POST') {
      if (!enforceRate(res, `webhook-fail:${clientIp(req)}`, 30, 15 * 60 * 1000)) return;
      const whOwner = hostSubdomain(req) || String(req.headers['x-workspace-username'] || body.workspaceUsername || '').trim().toLowerCase();
      if (whOwner) {
        ensureWorkspaceRegistry();
        const whWs = mainDb.prepare('SELECT id FROM workspaces WHERE lower(owner_username)=lower(?)').get(whOwner);
        if (!whWs) {
          recordRate(`webhook-fail:${clientIp(req)}`, 15 * 60 * 1000);
          return fail(res, 401, 'سر webhook غير صحيح');
        }
        requestWorkspaceId = Number(whWs.id);
        activateWorkspace(requestWorkspaceId);
      }
      const secret = decryptSecret(APP_SECRET, getSetting(db, 'webhookSecretEnc')) || getSetting(db, 'webhookSecret');
      const givenSecret = String(req.headers['x-webhook-secret'] || '');
      const secretOk = !!secret && timingSafeEqual(
        createHash('sha256').update(givenSecret).digest(),
        createHash('sha256').update(String(secret)).digest());
      if (!secretOk) {
        recordRate(`webhook-fail:${clientIp(req)}`, 15 * 60 * 1000);
        return fail(res, 401, 'سر webhook غير صحيح');
      }
      if (body.shipmentCode !== undefined && (typeof body.shipmentCode !== 'string' || body.shipmentCode.length > 64)) {
        return fail(res, 400, 'كود الشحنة في webhook غير صالح');
      }
      if (body.shipmentId !== undefined && body.shipmentId !== null
        && (!Number.isInteger(Number(body.shipmentId)) || Number(body.shipmentId) <= 0)) {
        return fail(res, 400, 'معرف الشحنة في webhook غير صالح');
      }
      if (body.shipmentStatusCode !== undefined
        && (typeof body.shipmentStatusCode !== 'string' || !(body.shipmentStatusCode in SHIPMENT_STATUS_AR))) {
        return fail(res, 400, 'كود حالة الشحنة في webhook غير صالح');
      }
      if (body.deliveredAmount !== undefined && body.deliveredAmount !== null
        && (!Number.isFinite(Number(body.deliveredAmount)) || Number(body.deliveredAmount) < 0)) {
        return fail(res, 400, 'مبلغ التسليم في webhook غير صالح');
      }
      if (body.notes !== undefined && body.notes !== null
        && (typeof body.notes !== 'string' || body.notes.length > 2000)) {
        return fail(res, 400, 'ملاحظة webhook غير صالحة');
      }
      if (body.cancellationReasonId !== undefined && body.cancellationReasonId !== null
        && (!Number.isInteger(Number(body.cancellationReasonId)) || Number(body.cancellationReasonId) < 0)) {
        return fail(res, 400, 'معرف سبب الإلغاء في webhook غير صالح');
      }
      if (body.refNumber !== undefined && body.refNumber !== null
        && (typeof body.refNumber !== 'string' || body.refNumber.length > 64)) {
        return fail(res, 400, 'مرجع الشحنة في webhook غير صالح');
      }
      // الهوية بكود التتبع أو مرجع ORD-<id> فقط: shipmentId معرف عند
      // الشركة لا معرف صفنا المحلي، فلا يُطابَق به أبدًا.
      const whCodeIn = String(body.shipmentCode || '').trim();
      // شحنة محذوفة من الشركة بشاهدها: ويبهوك متأخر لا يعيد إنشاء
      // ملاحظة ولا إشعار ولا صف شركة.
      if (whCodeIn) {
        try {
          if (db.prepare('SELECT code FROM deleted_company_shipments WHERE code=?').get(whCodeIn))
            return sendJson(res, 200, { ok: true, ignored: 'deleted' });
        } catch { /* لا جدول شواهد بعد */ }
      }
      const whRef = String(body.refNumber || '').trim();
      const refOrderId = /^ORD-(\d+)$/.exec(whRef)?.[1];
      let shipment = whCodeIn
        ? db.prepare('SELECT * FROM shipments WHERE code = ?').get(whCodeIn) : null;
      if (!shipment && refOrderId) {
        shipment = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(Number(refOrderId));
      }
      if (shipment && whCodeIn && shipment.code && shipment.code !== whCodeIn) {
        return fail(res, 409, 'كود الشحنة لا يطابق مرجعها في webhook');
      }
      if (shipment && refOrderId && Number(refOrderId) !== shipment.order_id) {
        return fail(res, 409, 'مرجع الشحنة لا يطابق كودها في webhook');
      }
      // الحالة قبل هذا الويبهوك من صف الشركة أو المحلي: بها يُعرف
      // الانتقال الحقيقي، وتكرار نفس الحالة (الشركة قد ترسل مرتين)
      // لا يُشعِر ثانية، ودورة تعذر→خارجة→تعذر تُشعِر كل مرة.
      const whPrevCompany = whCodeIn
        ? db.prepare('SELECT status_code FROM company_shipments WHERE code=?').get(whCodeIn) : null;
      const whPrevCode = whPrevCompany?.status_code || shipment?.status_code || '';
      const terminalStatuses = ['DTR', 'RTRN', 'RJCT'];
      const replayRegression = terminalStatuses.includes(whPrevCode)
        && body.shipmentStatusCode && body.shipmentStatusCode !== whPrevCode;
      if (shipment && body.shipmentStatusCode && !replayRegression) {
        updateShipmentStatus(shipment, {
          statusCode: body.shipmentStatusCode,
          deliveredAmount: body.shipmentStatusCode === 'DTR' ? (body.deliveredAmount ?? null) : null,
          collectedAmount: null, // webhook لا يرسل المحصّل: لا يُخترع من المسلم
          notes: body.notes || '', cancellationReasonId: body.cancellationReasonId ?? null,
        }, 'webhook');
        markOrderUploaded(shipment.order_id, null, 'webhook', shipment.code);
        if (body.shipmentStatusCode === 'DTR') {
          try { if (activeWorkspaceId === 1) zeroConf004DeliveredBeforeToday(db); } catch { /* المزامنة التالية تصحح النسبة */ }
        }
      }
      // شركة التوصيل مصدر خاناتها: حدّث صف الشركة أيضًا لا المحلي وحده
      const whCompanyCode = whCodeIn || shipment?.code || '';
      if (whCompanyCode && body.shipmentStatusCode && !replayRegression) {
        db.prepare(`UPDATE company_shipments SET status_code=?, status_name=?,
          delivered_amount=CASE WHEN ?='DTR' THEN COALESCE(?, delivered_amount) ELSE delivered_amount END,
          collected_amount=collected_amount,
          delivered_or_returned_date=CASE WHEN ? IN ('DTR','RTRN')
            THEN COALESCE(delivered_or_returned_date, ?) ELSE delivered_or_returned_date END,
          updated_at=? WHERE code=?`)
          .run(body.shipmentStatusCode, SHIPMENT_STATUS_AR[body.shipmentStatusCode] || body.shipmentStatusCode,
            body.shipmentStatusCode, body.deliveredAmount ?? null,
            body.shipmentStatusCode, nowIso(), nowIso(), whCompanyCode);
      }
      // ملاحظة رجل التوصيل عند قرار الحالة (ومنها الرجوع النهائي) وسبب
      // الإلغاء يصلان في webhook فقط: يُحفظان كما هما دون اختراع سبب.
      const whCode = String(body.shipmentCode || shipment?.code || '');
      if (whCode && (body.notes || body.cancellationReasonId != null)) {
        db.prepare(`INSERT INTO company_webhook_notes(code, status_code, company_notes, cancellation_reason_id, received_at)
          VALUES(?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET
          status_code=CASE WHEN excluded.status_code <> '' THEN excluded.status_code ELSE company_webhook_notes.status_code END,
          company_notes=CASE WHEN excluded.company_notes <> '' THEN excluded.company_notes ELSE company_webhook_notes.company_notes END,
          cancellation_reason_id=COALESCE(excluded.cancellation_reason_id, company_webhook_notes.cancellation_reason_id),
          received_at=excluded.received_at`).run(whCode, String(body.shipmentStatusCode || ''),
          String(body.notes || ''), body.cancellationReasonId ?? null, nowIso());
        for (const table of ['company_shipments', 'shipments']) {
          db.prepare(`UPDATE ${table} SET
            company_notes=CASE WHEN ? <> '' THEN ? ELSE company_notes END,
            cancellation_reason_id=COALESCE(?, cancellation_reason_id)
            WHERE code=?`).run(String(body.notes || ''), String(body.notes || ''),
            body.cancellationReasonId ?? null, whCode);
        }
      }
      if (whCode && body.notes) {
        const linkedOrder=db.prepare('SELECT o.* FROM orders o LEFT JOIN shipments s ON s.order_id=o.id WHERE s.code=? OR o.id=?').get(whCode,Number(/^ORD-([1-9]\d*)$/.exec(String(body.refNumber||''))?.[1] || 0)||-1);
        const courierNote = notifyCourierNote(db,{code:whCode,note:String(body.notes),order:linkedOrder});
        if (courierNote?.created && telegramFeatureEnabled(mainDb, activeWorkspaceId, 'courier_notes')) {
          const chatId = telegramChatIdForWorkspace(activeWorkspaceId);
          // حجز مفتاح تيليغرام كالأحداث المفردة: تكرار الويبهوك أو
          // نسختا خادم لا ترسلان نفس الملاحظة مرتين، والفشل يحرره.
          if (chatId && claimTelegramSentKey(db, courierNote.dedupeKey, chatId)) {
            const claimDb = db;
            void sendTelegramNotification(formatTelegramMessage({ icon: '📝', title: 'ملاحظة ساعي جديدة',
              summary: `<blockquote>${escTelegram(String(body.notes).slice(0, 300))}</blockquote>`,
              lines: [telegramRefCard({ id: linkedOrder?.id || null, phone: linkedOrder?.phone || '', trackingCode: whCode })] }), process.env, chatId)
              .then((r) => {
                if (r.blocked) markTelegramChatInactive(mainDb, chatId);
                if (!r.sent) releaseTelegramSentKey(claimDb, courierNote.dedupeKey, chatId);
              }).catch(() => releaseTelegramSentKey(claimDb, courierNote.dedupeKey, chatId));
          }
        }
      }
      if (whCode && body.shipmentStatusCode && !replayRegression
          && whPrevCode !== body.shipmentStatusCode) {
        const ev = carrierStatusEvent(body.shipmentStatusCode);
        const waEvent = whatsappEventForCarrierStatus(body.shipmentStatusCode, `${body.shipmentStatusName || ''} ${body.notes || ''} ${body.adminNotes || ''}`);
        if (waEvent) queueCustomerWhatsApp(waEvent, {
          orderId: shipment?.order_id || Number(/^ORD-(\d+)$/.exec(String(body.refNumber || ''))?.[1] || 0) || null,
          tracking: whCode,
          dedupeKey: `${waEvent}:${whCode}` });
        const whOrderId = shipment?.order_id || Number(/^ORD-(\d+)$/.exec(String(body.refNumber || ''))?.[1] || 0) || null;
        if (ev) notifyEvent({
          type: ev.type, telegramFeature: ev.feature, title: ev.title,
          body: `${whOrderId ? 'طلبية #' + whOrderId + ' · ' : ''}${whCode}: ${SHIPMENT_STATUS_AR[whPrevCode] || whPrevCode || '—'} ← ${ev.name} (${ev.code})${body.deliveryTypeCode ? ' · نوع التسليم: ' + body.deliveryTypeCode : ''}${body.returnTypeCode ? ' · نوع الإرجاع: ' + body.returnTypeCode : ''}${body.cancellationReasonId != null ? ' · سبب الإلغاء عند الشركة: رقم ' + body.cancellationReasonId : ''}${body.notes ? ' — ' + String(body.notes).slice(0, 120) : ''}`,
          url: '/shipments', tag: `shipment-${whCode}-${ev.code}`,
          entity: whOrderId ? 'order' : 'shipment', entityId: whOrderId || whCode,
          dedupeKey: `carrier:${whCode}:${whPrevCode}->${ev.code}:${body.updatedAt || body.eventId || body.event_id || ''}`,
          roles: ['admin', 'confirmation'],
        });
      }
      invalidateBootstrapCache();
      return sendJson(res, 200, { ok: true });
    }

    // --- PWA Push: اشتراك كل مستخدم/جهاز بموافقته ---
    if (path === '/api/push/public-key' && req.method === 'GET') {
      if (!need('read')) return;
      return sendJson(res, 200, { publicKey: vapidKeys().publicKey });
    }
    if (path === '/api/push/subscribe' && req.method === 'POST') {
      if (!need('read')) return;
      const endpoint = String(body.endpoint || '');
      const p256dh = String(body.keys?.p256dh || '');
      const auth = String(body.keys?.auth || '');
      if (!isAllowedPushEndpoint(endpoint) || endpoint.length > 2000
        || !/^[A-Za-z0-9_-]+$/.test(p256dh) || p256dh.length > 200
        || !/^[A-Za-z0-9_-]+$/.test(auth) || auth.length > 200) {
        return fail(res, 400, 'اشتراك إشعارات غير صالح');
      }
      const existingPush = db.prepare('SELECT user_id FROM push_subscriptions WHERE endpoint=?').get(endpoint);
      if (existingPush && Number(existingPush.user_id) !== Number(user.id)) {
        return fail(res, 409, 'اشتراك الإشعارات هذا مرتبط بحساب آخر');
      }
      db.prepare(`INSERT INTO push_subscriptions(endpoint, user_id, p256dh, auth, user_agent, created_at, updated_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET
        p256dh=excluded.p256dh, auth=excluded.auth, user_agent=excluded.user_agent, updated_at=excluded.updated_at
        WHERE push_subscriptions.user_id=excluded.user_id`)
        .run(endpoint, user.id, p256dh, auth, String(req.headers['user-agent'] || '').slice(0, 300), nowIso(), nowIso());
      return sendJson(res, 201, { ok: true });
    }
    if (path === '/api/push/unsubscribe' && req.method === 'POST') {
      if (!need('read')) return;
      if (typeof body.endpoint !== 'string' || !body.endpoint || body.endpoint.length > 2000) {
        return fail(res, 400, 'اشتراك إشعارات غير صالح');
      }
      const info = db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?')
        .run(body.endpoint, user.id);
      return sendJson(res, 200, { ok: true, removed: info.changes });
    }
    if (path === '/api/push/test' && req.method === 'POST') {
      if (!need('read')) return;
      const r = await notifyPush({ title: 'KORVEX', body: 'إشعارات المنصة تعمل على هذا الجهاز', url: '/overview', tag: 'dorvilo-test', userIds: [user.id] });
      return sendJson(res, 200, { ok: true, sent: r.sent });
    }


    // --- CRM: زبائن بالهاتف، مهام متابعة، سجل تدقيق، أداء فريق ---
    // كلها من بيانات حقيقية موجودة (طلبات/شحنات/أحداث)، بلا اختراع،
    // والمال لا يخرج لعامل التأكيد: لا أسعار شراء ولا محصّل ولا ربح.
    const phoneProfileMatch = path.match(/^\/api\/orders\/(\d+)\/phone-profile$/);
    if (phoneProfileMatch && req.method === 'GET') {
      if (!need('read')) return;
      if (!['admin', 'confirmation'].includes(user.role)) return fail(res, 403, 'ملف الهاتف للمدير وعامل التأكيد');
      const order = db.prepare('SELECT * FROM orders WHERE id=?').get(Number(phoneProfileMatch[1]));
      if (!order) return fail(res, 404, 'الطلب غير موجود');
      if (isConfirmation(user) && !orderBelongsToWorker(order, user.id)) return fail(res, 403, 'هذه الطلبية ليست من عملك');
      const profile = refreshPhoneProfiles(db, { workerId: isConfirmation(user) ? user.id : null }).get(normalizePhone(order.phone)) || null;
      return sendJson(res, 200, { profile });
    }
    if (path === '/api/crm/customers' && req.method === 'GET') {
      if (!need('admin')) return;
      const profiles = refreshPhoneProfiles(db);
      let customers = [...profiles.values()];
      if (isConfirmation(user)) {
        const ownPhones = new Set(visibleOrders(user).map((o) => normalizePhone(o.phone)));
        customers = customers.filter((c) => ownPhones.has(c.phone));
      }
      customers.sort((a, b) => b.total - a.total || String(b.lastAt).localeCompare(String(a.lastAt)));
      return sendJson(res, 200, { customers });
    }
    if (path === '/api/crm/tasks' && req.method === 'GET') {
      if (!need('admin')) return;
      const tasks = user.role === 'admin'
        ? db.prepare('SELECT * FROM crm_tasks ORDER BY (status = ?) ASC, due_at ASC, id DESC LIMIT 500').all('منجزة')
        : db.prepare('SELECT * FROM crm_tasks WHERE assignee_id = ? OR created_by_id = ? OR created_by = ? ORDER BY (status = ?) ASC, due_at ASC, id DESC LIMIT 500').all(user.id, user.id, user.username, 'منجزة');
      const workers = db.prepare("SELECT id, username, full_name, person_code, worker_code, role FROM users WHERE active = 1 AND (workspace_id IS NULL OR workspace_id=1) AND role IN ('admin','confirmation') ORDER BY id").all().map(publicPerson);
      return sendJson(res, 200, { tasks, workers });
    }
    if (path === '/api/crm/tasks' && req.method === 'POST') {
      if (!need('admin')) return;
      if (typeof body.title !== 'string' || !body.title.trim()) return fail(res, 400, 'أدخل عنوان المهمة');
      const title = body.title.trim().slice(0, 200);
      for (const field of ['assigneeId', 'orderId']) {
        if (body[field] !== undefined && body[field] !== null && body[field] !== ''
          && (!Number.isInteger(Number(body[field])) || Number(body[field]) <= 0)) {
          return fail(res, 400, `معرف ${field} غير صالح`);
        }
      }
      if (body.dueAt !== undefined && body.dueAt !== null && body.dueAt !== ''
        && (typeof body.dueAt !== 'string' || isNaN(Date.parse(body.dueAt)))) {
        return fail(res, 400, 'تاريخ استحقاق المهمة غير صالح');
      }
      const assigneeRow = body.assigneeId ? db.prepare('SELECT id, username, full_name, person_code, worker_code FROM users WHERE id = ? AND active = 1 AND (workspace_id IS NULL OR workspace_id=1)').get(Number(body.assigneeId)) : null;
      if (body.assigneeId && !assigneeRow) return fail(res, 400, 'المسند إليه غير موجود أو موقوف');
      const assignee = assigneeRow ? publicPerson(assigneeRow) : null;
      const order = body.orderId ? db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(body.orderId)) : null;
      if (body.orderId && !order) return fail(res, 404, 'الطلب غير موجود');
      // عامل التأكيد لا يجلب هاتف/اسم زبون طلبية ليست من عمله عبر مهمة
      if (order && isConfirmation(user) && !orderBelongsToWorker(order, user.id)) {
        return fail(res, 403, 'هذه الطلبية ليست من عملك');
      }
      const taskActor = actorSnapshot(user);
      const info = db.prepare(`INSERT INTO crm_tasks(title, type, status, due_at, assignee_id, assignee_name, assignee_code, order_id, phone, customer_name, note, created_by, created_by_id, created_by_code, created_by_name, created_at, updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(title, String(body.type || 'اتصال').slice(0, 40), 'مفتوحة',
        String(body.dueAt || '').slice(0, 40), assignee?.id || user.id, assignee?.displayName || user.displayName,
        assignee?.personCode || user.personCode || '',
        order?.id || null, String(body.phone || order?.phone || '').slice(0, 30),
        String(body.customerName || order?.customer_name || '').slice(0, 120),
        String(body.note || '').slice(0, 1000), taskActor.name, taskActor.id, taskActor.code, taskActor.name, nowIso(), nowIso());
      logAudit(user, 'إنشاء مهمة', 'task', Number(info.lastInsertRowid), title);
      return sendJson(res, 201, { task: db.prepare('SELECT * FROM crm_tasks WHERE id = ?').get(Number(info.lastInsertRowid)) });
    }
    const taskMatch = path.match(/^\/api\/crm\/tasks\/(\d+)$/);
    if (taskMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
      if (!need('admin')) return;
      const task = db.prepare('SELECT * FROM crm_tasks WHERE id = ?').get(Number(taskMatch[1]));
      if (!task) return fail(res, 404, 'المهمة غير موجودة');
      if (user.role !== 'admin' && task.assignee_id !== user.id && task.created_by_id !== user.id && task.created_by !== user.username)
        return fail(res, 403, 'هذه المهمة ليست لك');
      if (req.method === 'DELETE') {
        if (user.role !== 'admin') return fail(res, 403, 'حذف المهام للمدير');
        db.prepare('DELETE FROM crm_tasks WHERE id = ?').run(task.id);
        logAudit(user, 'حذف مهمة', 'task', task.id, task.title);
        return sendJson(res, 200, { ok: true });
      }
      if (body.status !== undefined && !['مفتوحة', 'قيد التنفيذ', 'منجزة', 'مؤجلة'].includes(body.status)) {
        return fail(res, 400, 'حالة المهمة غير معروفة');
      }
      if (body.dueAt !== undefined && body.dueAt !== null && body.dueAt !== ''
        && (typeof body.dueAt !== 'string' || isNaN(Date.parse(body.dueAt)))) {
        return fail(res, 400, 'تاريخ استحقاق المهمة غير صالح');
      }
      if (body.note !== undefined && typeof body.note !== 'string') return fail(res, 400, 'ملاحظة المهمة يجب أن تكون نصًا');
      const status = body.status !== undefined ? body.status : task.status;
      db.prepare('UPDATE crm_tasks SET status = ?, due_at = ?, note = ?, updated_at = ?, done_at = ? WHERE id = ?')
        .run(status, body.dueAt !== undefined ? String(body.dueAt).slice(0, 40) : task.due_at,
          body.note !== undefined ? String(body.note).slice(0, 1000) : task.note, nowIso(),
          status === 'منجزة' ? nowIso() : null, task.id);
      logAudit(user, 'تحديث مهمة', 'task', task.id, `${task.title} ← ${status}`);
      return sendJson(res, 200, { task: db.prepare('SELECT * FROM crm_tasks WHERE id = ?').get(task.id) });
    }
    // استرجاع قاعدة البيانات من أجيال Turso المحفوظة — للمدير فقط.
    // المعاينة تنزّل الجيل لملف مؤقت وتتحقق منه وتقارن الحالات دون
    // لمس الحية. الاسترجاع يأخذ أولًا لقطة قسرية للحالة الحالية كجيل
    // محفوظ، ثم وضعان: statuses يعيد حالات الطلبيات فقط ويبقي كل عمل
    // لاحق آخر، وfull يستبدل القاعدة كلها بعد إثبات النسخة.
    if (path === '/api/admin/db-backups' && req.method === 'GET') {
      if (!need('admin')) return;
      if (activeWorkspaceId !== 1) return fail(res, 403, 'نسخ قاعدة المنصة لصاحب المنصة فقط');
      try {
        const listed = await tursoListGenerations();
        return sendJson(res, 200, { ...listed, currentVersion: getDbVersionSafe() });
      } catch (e) { return fail(res, 502, e.message); }
    }
    if ((path === '/api/admin/db-backups/preview' || path === '/api/admin/db-backups/restore') && req.method === 'POST') {
      if (!need('admin')) return;
      if (activeWorkspaceId !== 1) return fail(res, 403, 'نسخ قاعدة المنصة لصاحب المنصة فقط');
      if (typeof body.gen !== 'string' || !body.gen.trim() || body.gen.length > 200) {
        return fail(res, 400, 'اختر جيل النسخة الاحتياطية');
      }
      const gen = body.gen.trim();
      // التحقق من وضع الاسترجاع وتأكيده قبل تنزيل أي جيل أو لمس أي شيء
      if (path.endsWith('/restore')) {
        if (body.mode !== undefined && !['statuses', 'full'].includes(body.mode)) {
          return fail(res, 400, 'وضع الاسترجاع غير معروف: statuses أو full');
        }
        if (body.confirm !== 'RESTORE') return fail(res, 400, 'الاسترجاع يحتاج تأكيدًا صريحًا');
      }
      const tmpPath = `${DB_PATH}.restore-preview-${Date.now()}`;
      let previewDb = null;
      try {
        const info = await tursoDownloadGeneration(gen, tmpPath);
        previewDb = new DatabaseSync(tmpPath, { readOnly: true });
        const backupOrders = previewDb.prepare('SELECT id, status, dedupe_key, phone, product FROM orders').all();
        const currentOrders = db.prepare('SELECT id, status, dedupe_key, phone, product FROM orders').all();
        const currentById = new Map(currentOrders.map((o) => [o.id, o]));
        const backupById = new Map(backupOrders.map((o) => [o.id, o.status]));
        // الهوية id + dedupe_key + هاتف + منتج: id وحده لا يكفي إن أعيد استعماله
        const sameIdentity = (a, b) => a && b && a.dedupe_key === b.dedupe_key
          && a.phone === b.phone && a.product === b.product;
        const statusDiff = backupOrders.filter((o) => sameIdentity(currentById.get(o.id), o)
          && currentById.get(o.id).status !== o.status);
        const comparison = {
          backupOrders: backupOrders.length, currentOrders: currentOrders.length,
          statusDiffCount: statusDiff.length,
          onlyInBackup: backupOrders.filter((o) => !currentById.has(o.id)).length,
          onlyInCurrent: currentOrders.filter((o) => !backupById.has(o.id)).length,
          statusDiffSample: statusDiff.slice(0, 20).map((o) => ({ id: o.id, current: currentById.get(o.id)?.status, backup: o.status })),
        };
        if (path.endsWith('/preview')) {
          return sendJson(res, 200, { ok: true, generation: info, comparison });
        }
        const mode = body.mode === 'full' ? 'full' : 'statuses';
        if (mode === 'full') {
          const activeAdmin = previewDb.prepare(
            "SELECT id FROM users WHERE role='admin' AND active=1 AND COALESCE(workspace_id,1)=1 LIMIT 1").get();
          if (!activeAdmin) {
            return fail(res, 409, 'جيل النسخة بلا مدير نشط في مساحة المنصة — رُفض الاستبدال الكامل');
          }
          previewDb.close(); previewDb = null;
          const trial = openDb(tmpPath);
          trial.close();
          previewDb = new DatabaseSync(tmpPath, { readOnly: true });
        }
        // لا مسح ولا استبدال قبل إثبات النسخة (تم أعلاه) ولقطة الحالية.
        const preRestore = await tursoSnapshotNow(db, DB_PATH, 'pre-restore');
        if (!preRestore.ok) return fail(res, 502, 'تعذرت لقطة الحالة الحالية قبل الاسترجاع، لم يُغيَّر شيء');
        if (mode === 'statuses') {
          let restored = 0; const skippedShipped = [];
          db.exec('BEGIN');
          try {
            for (const o of statusDiff) {
              const current = db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
              if (!current) continue;
              let target = o.status;
              if (target === UPLOADED_STATUS && !orderCarrierShipment(o.id)) target = 'مؤكدة';
              if (orderCarrierShipment(o.id) && target !== UPLOADED_STATUS) {
                skippedShipped.push(o.id); continue;
              }
              if (current.status === target) continue;
              const at = nowIso();
              db.prepare(`UPDATE orders SET status=?,
                confirmed_at=CASE WHEN ? THEN COALESCE(confirmed_at, ?) WHEN ? THEN NULL ELSE confirmed_at END,
                confirmed_by_id=CASE WHEN ? THEN NULL ELSE confirmed_by_id END,
                cancelled_at=CASE WHEN ? THEN ? ELSE NULL END,
                hidden_from_table=hidden_from_table,
                updated_at=? WHERE id=?`)
                .run(target,
                  isConfirmedStatus(target) && !isConfirmedStatus(current.status) ? 1 : 0, at,
                  !isConfirmedStatus(target) && isConfirmedStatus(current.status) ? 1 : 0,
                  !isConfirmedStatus(target) && isConfirmedStatus(current.status) ? 1 : 0,
                  isCancelledStatus(target) ? 1 : 0, at,
                  at, o.id);
              addEvent(db, o.id, { type: 'status', from: current.status || '', to: target,
                source: 'restore', actor: user, note: `استرجاع حالات من جيل ${gen}` });
              restored++;
            }
            db.exec('COMMIT');
          } catch (e) { db.exec('ROLLBACK'); throw e; }
          logAudit(user, 'استرجاع حالات طلبيات', 'backup', gen, `${restored} حالة، تخطي مرفوعة ${skippedShipped.length}`);
          const after = db.prepare('SELECT id, status FROM orders').all();
          const afterById = new Map(after.map((o) => [o.id, o.status]));
          const remainingDiff = backupOrders.filter((o) => afterById.has(o.id) && afterById.get(o.id) !== o.status).length;
          return sendJson(res, 200, { ok: true, mode, restoredStatuses: restored,
            skippedShipped, remainingDiff, preRestoreGen: preRestore.gen, generation: info, comparison });
        }
        // استبدال كامل: إصدار النسخة المسترجعة يُرفع فوق الحالي حتى لا
        // تعيدها نسخة خادم أخرى، ثم تُنسخ كجيل جديد يراه الجميع.
        const versionBefore = getDbVersionSafe();
        previewDb.close(); previewDb = null;
        const restoredDb = new DatabaseSync(tmpPath);
        try {
          restoredDb.prepare("INSERT INTO settings(key, value) VALUES('dbVersion', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .run(String(versionBefore + 1));
        } finally { restoredDb.close(); }
        try { db.close(); } catch { /* مغلق */ }
        const rollbackPath = `${DB_PATH}.pre-restore-rollback-${Date.now()}`;
        for (const suffix of ['-wal', '-shm']) { try { unlinkSync(DB_PATH + suffix); } catch { /* لا يوجد */ } }
        renameSync(DB_PATH, rollbackPath);
        try {
          renameSync(tmpPath, DB_PATH);
          reopenDb(versionBefore + 1);
        } catch (e) {
          try { unlinkSync(DB_PATH); } catch { /* غير موجود */ }
          renameSync(rollbackPath, DB_PATH);
          reopenDb(versionBefore);
          throw e;
        }
        const published = await backupDb();
        if (published && !published.ok) {
          return fail(res, 409,
            `استُبدلت القاعدة محليًا لكن نشرها الدائم لم يثبت (${published.action || published.status}) — جيل ما قبل الاسترجاع محفوظ ${preRestore.gen}`);
        }
        try { unlinkSync(rollbackPath); } catch { /* يُنظَّف لاحقًا */ }
        const counts = { orders: Number(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n),
          users: Number(db.prepare('SELECT COUNT(*) AS n FROM users WHERE workspace_id IS NULL OR workspace_id=1').get().n) };
        return sendJson(res, 200, { ok: true, mode, preRestoreGen: preRestore.gen,
          generation: info, comparison, counts, published: published?.action || null });
      } catch (e) {
        return fail(res, 502, e.message);
      } finally {
        try { previewDb?.close(); } catch { /* مغلق */ }
        try { unlinkSync(tmpPath); } catch { /* نُقل أو حُذف */ }
      }
    }
    if (path === '/api/crm/audit' && req.method === 'GET') {
      if (!need('admin')) return;
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 200);
      const rows = q
        ? db.prepare('SELECT * FROM audit_log WHERE actor LIKE ? OR actor_name LIKE ? OR actor_code LIKE ? OR action LIKE ? OR entity_id LIKE ? OR details LIKE ? ORDER BY id DESC LIMIT 500').all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
        : db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 500').all();
      // أحداث الطلبات القديمة تظهر أيضًا حتى لا يبدأ السجل فارغًا
      const events = db.prepare(`SELECT id, actor, actor_id, actor_code, actor_name, actor_username, type AS action, 'order' AS entity, CAST(order_id AS TEXT) AS entity_id,
        (from_value || ' ← ' || to_value) AS details, created_at FROM order_events ORDER BY id DESC LIMIT 500`).all();
      const merged = [...rows.map((r) => ({ ...r, source: 'audit' })), ...events.map((e) => ({ ...e, role: '', source: 'order_event' }))]
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 500);
      const extra=[
        ...db.prepare('SELECT id,action,entity,entity_id,details,created_at FROM automation_runs ORDER BY id DESC LIMIT 200').all().map(r=>({...r,actor:'النظام',actor_name:'النظام',actor_code:'',role:'automation',source:'automation'})),
        ...db.prepare("SELECT id,type AS action,entity,entity_id,(title||' — '||body) AS details,created_at FROM notifications WHERE type<>'db_backup_failed' ORDER BY id DESC LIMIT 200").all().map(r=>({...r,actor:'النظام',actor_name:'النظام',actor_code:'',role:'notification',source:'notification'})),
        ...db.prepare('SELECT id,status AS action,\'order\' AS entity,CAST(order_id AS TEXT) AS entity_id,(\'إعادة اتصال: \'||status||\' · \'||due_at||\' · \'||state) AS details,created_at FROM callback_reminders ORDER BY id DESC LIMIT 200').all().map(r=>({...r,actor:'النظام',actor_name:'النظام',actor_code:'',role:'callback',source:'callback'}))];
      const all=[...merged,...extra].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,1000)
        .filter(r=>!q||JSON.stringify(r).toLowerCase().includes(q.toLowerCase()));
      return sendJson(res, 200, { audit: all });
    }
    if (path === '/api/crm/team' && req.method === 'GET') {
      if (!need('admin')) return;
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 7));
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const users = db.prepare('SELECT id, username, full_name, person_code, worker_code, role, active, last_seen_at FROM users WHERE workspace_id IS NULL OR workspace_id=1 ORDER BY id').all().map(publicPerson);
      const ev = db.prepare('SELECT actor, actor_id, actor_username, type, to_value, COUNT(*) n FROM order_events WHERE created_at >= ? GROUP BY actor, actor_id, actor_username, type, to_value').all(since);
      const au = db.prepare('SELECT actor, actor_id, actor_username, action, COUNT(*) n FROM audit_log WHERE created_at >= ? GROUP BY actor, actor_id, actor_username, action').all(since);
      const tasksDone = db.prepare("SELECT assignee_id, assignee_name AS actor, COUNT(*) n FROM crm_tasks WHERE status = 'منجزة' AND done_at >= ? GROUP BY assignee_id, assignee_name").all(since);
      const team = users.map((u) => {
        const mine = ev.filter((e) => e.actor_id === u.id || (!e.actor_id && (e.actor_username === u.username || e.actor === u.username)));
        const myAudit = au.filter((a) => a.actor_id === u.id || (!a.actor_id && (a.actor_username === u.username || a.actor === u.username)));
        return { ...u, days,
          confirmed: mine.filter((e) => e.type === 'status' && isConfirmedStatus(e.to_value)).reduce((a, e) => a + e.n, 0),
          statusChanges: mine.filter((e) => e.type === 'status').reduce((a, e) => a + e.n, 0),
          calls: mine.filter((e) => e.type === 'calls').reduce((a, e) => a + e.n, 0),
          uploads: myAudit.filter((a) => a.action === 'رفع لشركة التوصيل').reduce((a, e) => a + e.n, 0),
          exports: myAudit.filter((a) => a.action === 'تصدير').reduce((a, e) => a + e.n, 0),
          tasksDone: tasksDone.filter((t) => t.assignee_id === u.id || (!t.assignee_id && t.actor === u.username)).reduce((a,t)=>a+t.n,0) };
      });
      return sendJson(res, 200, { team, days, since });
    }

    if (path === '/api/crm/search' && req.method === 'GET') {
      if (!need('read')) return;
      if (!['admin','confirmation'].includes(user.role)) return fail(res,403,'البحث للمدير وعامل التأكيد');
      const q=(url.searchParams.get('q')||'').slice(0,200);
      const scope=isConfirmation(user)?new Set(visibleOrders(user).map(o=>o.id)):null;
      const found=searchCrm(db,q,{orderIds:scope});
      const searchOrders = attachOrderRisk(db,attachPhoneProfiles(found.orders, user), user).map((o) => {
        if (!isConfirmation(user)) return o;
        const { assigned_to_id, assigned_at, assignment_source, worked_by_id, worked_at, confirmed_by_id, sheet_data, dedupe_key, ...own } = o;
        return own;
      });
      return sendJson(res,200,{q,orders:searchOrders,companyShipments:found.companyShipments,totals:found.totals,truncated:found.truncated});
    }
    if (path === '/api/crm/notifications' && req.method === 'GET') {
      if (!need('read')) return;
      return sendJson(res,200,{notifications:listNotifications(db,user,100),callbacksDue:dueCallbacks(db,user),
        telegramConfigured:user.role==='admin'&&telegramStatus(activeWorkspaceId).botConfigured&&telegramStatus(activeWorkspaceId).linked,telegram:telegramStatus(activeWorkspaceId)});
    }
    if (path === '/api/crm/notifications/read' && req.method === 'POST') {
      if (!need('read')) return;
      if (body.ids !== undefined && !Array.isArray(body.ids)) return fail(res, 400, 'ids يجب أن تكون مصفوفة');
      // v410 ميلود: «تعليم الكل كمقروء» كان يرسل معرفات الظاهر في
      // اللوحة فقط (أول 100 مكررًا مدمجًا)، فيبقى الباقي في القاعدة
      // ويظهر ثانية بعد الرفراش. all:true يحذف كل نسخ صاحب الطلب
      // وحده من القاعدة، والمتبقي يُعاد للواجهة لتتأكد قبل إخفاء العدد.
      const ids = body.all === true ? null : Array.isArray(body.ids)
        ? [...new Set(body.ids.map(Number).filter((x) => Number.isInteger(x) && x > 0))] : [];
      if (ids && ids.length > 500) return fail(res, 400, 'معرفات إشعارات كثيرة جدًا');
      const read = markNotificationsRead(db,user,ids);
      return sendJson(res,200,{ok:true,read,remaining:countNotifications(db,user)});
    }
    if (path === '/api/crm/finance-discrepancies' && req.method === 'GET') {
      if (!need('admin')) return;
      return sendJson(res,200,{discrepancies:financeDiscrepancies(db)});
    }
    if (path === '/api/telegram/status' && req.method === 'GET') {
      if (!need('admin')) return;
      return sendJson(res, 200, { telegram: telegramStatus(activeWorkspaceId) });
    }
    if (path === '/api/telegram/link' && req.method === 'POST') {
      if (!need('admin')) return;
      const owner = workspaceOwnerUsername(activeWorkspaceId) || user.username;
      const wasLinked = !!telegramLinkForWorkspace(mainDb, activeWorkspaceId);
      const features = normalizeTelegramFeatures(body.features);
      const { code, expiresAt } = createTelegramLinkCode(mainDb,
        { workspaceId: activeWorkspaceId, ownerUsername: owner, features,
          operation: wasLinked ? 'edit' : 'link' });
      const botUsername = telegramBotUsername();
      // إعداد الويبهوك تلقائيًا عند الحفظ حتى لا يحتاج زرًا آخر.
      void setupTelegramWebhook().catch(() => {});
      logAudit(user, wasLinked ? 'تعديل خصائص تيليغرام وتوليد كود' : 'حفظ وربط تيليغرام وتوليد كود',
        'telegram', activeWorkspaceId, owner);
      return sendJson(res, 200, { ok: true, code, expiresAt, features,
        url: `https://t.me/${botUsername}`,
        telegram: telegramStatus(activeWorkspaceId) });
    }
    if (path === '/api/telegram/link' && req.method === 'DELETE') {
      if (!need('admin')) return;
      const removed = unlinkTelegramWorkspace(mainDb, activeWorkspaceId);
      logAudit(user, 'إلغاء ربط تيليغرام', 'telegram', activeWorkspaceId, removed ? 'أُلغي' : 'لم يكن مربوطًا');
      return sendJson(res, 200, { ok: true, removed,
        telegram: telegramStatus(activeWorkspaceId) });
    }
    if (path === '/api/telegram/webhook/setup' && req.method === 'POST') {
      if (!need('admin')) return;
      if (activeWorkspaceId !== 1) return fail(res, 403, 'إعداد ويبهوك البوت المركزي لصاحب المنصة فقط');
      const result = await setupTelegramWebhook();
      logAudit(user, 'إعداد ويبهوك تيليغرام', 'telegram', '', result.ok ? 'تم' : (result.reason || 'فشل'));
      return sendJson(res, result.ok ? 200 : 400,
        { result, error: result.ok ? '' : (result.reason || 'تعذر إعداد الويبهوك') });
    }
    if (path === '/api/crm/telegram/test' && req.method === 'POST') {
      if (!need('admin')) return;
      const chatId = telegramChatIdForWorkspace(activeWorkspaceId);
      if (!chatId) return fail(res, 400, 'اربط تيليغرام أولًا من زر «ربط تيليغرام»');
      const result = await sendTelegramNotification(formatTelegramMessage({ icon: '✅',
        title: 'تنبيهات تيليغرام تعمل', summary: 'هذا اختبار من منصة KORVEX — الربط سليم والإشعارات ستصلك بهذا الشكل.' }), process.env, chatId);
      if (result.blocked) markTelegramChatInactive(mainDb, chatId);
      logAudit(user,'اختبار تنبيه تلغرام','telegram',activeWorkspaceId,result.sent?'أُرسل':(result.reason||'لم يُرسل'));
      return sendJson(res,result.sent?200:400,{result,error:result.sent?'':(result.reason||'تعذر إرسال تلغرام'),
        telegram: telegramStatus(activeWorkspaceId)});
    }
    // --- البيانات ---
    if (path === '/api/bootstrap' && req.method === 'GET') {
      if (!need('read')) return;
      // صيانة دورية لا مع كل تحميل: الإخفاء التلقائي له مؤقّته أيضًا،
      // وملء تفاصيل السحبات لا يحتاج مسحًا عند كل bootstrap/تحديث صامت.
      checkDeferredDueNotifications();
      ensureCrmTables(db);
      // v471: مفتاح الكاش يحمل عدد الإشعارات الكلي وغير المقروء أيضًا؛
      // حذف صف أوسط لا يغيّر MAX(id) فكان ممكنًا أن يخدم الكاش جرسًا
      // فيه المحذوف إن لم يتغير إصدار القاعدة في هذه النسخة.
      const bootCounts = db.prepare("SELECT (SELECT COUNT(*) FROM orders) o,(SELECT COUNT(*) FROM shipments) s,(SELECT COUNT(*) FROM company_shipments) c,(SELECT COUNT(*) FROM payouts) p,(SELECT COALESCE(MAX(id),0) FROM notifications) n,(SELECT COUNT(*) FROM notifications WHERE read_at IS NOT NULL) nr,(SELECT COUNT(*) FROM notifications) nt,(SELECT COUNT(*) FROM notifications WHERE read_at IS NULL) nu").get();
      const bootKey = `${activeWorkspaceId}|${user.id}|${user.role}|${getDbVersionSafe()}|${bootCounts.o},${bootCounts.s},${bootCounts.c},${bootCounts.p},${bootCounts.n},${bootCounts.nr},${bootCounts.nt},${bootCounts.nu}|${new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Algiers'}).format(new Date())}`;
      // v438 أرقام: مفتاح الكاش كان يحمل دقيقة الساعة فانتهى كل دقيقة
      // وأُعيد بناء bootstrap كاملًا رغم TTL خمس دقائق وبلا أي تغيير؛
      // الإبطال عند أي تعديل + العدّادات + اليوم حدود كافية للحداثة.
      const bootHit = bootstrapCache.get(bootKey);
      // مفتاح الكاش إصدار القاعدة + العدّادات وأي تعديل يفرّغه، فلا
      // حاجة لانتهاء 20 ثانية كان يجعل كل رفراش بعدها يعيد بناء
      // bootstrap كاملًا (~نصف ثانية) رغم أن البيانات لم تتغير.
      if (bootHit && Date.now() - bootHit.at < 300000) { // v435: المفتاح إصدار+عدّادات+يوم، فلا إعادة بناء كل دقيقة بلا تغيير؛ تنبيهات الوقت تصل بالنبضة
        // الرد المضغوط نفسه من الكاش: لا أتمتة ولا صيانة ولا
        // JSON.stringify ولا gzip من جديد (الأتمتة لها مؤقّتها كل دقيقة)
        const useGz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...(useGz ? { 'Content-Encoding': 'gzip' } : {}) });
        return res.end(useGz ? bootHit.gz : bootHit.body);
      }
      if (Date.now() - lastBootstrapMaintenanceAt > 15 * 60 * 1000) {
        lastBootstrapMaintenanceAt = Date.now();
        autoHideCancelledOrders(db);
        backfillPayoutShipmentDetails();
      }
      detectStoredCompanyPayoutOnce();
        const ordersRaw = visibleOrders(user);
      // الصفحة الأولى فقط تُشكَّل وتُرسل؛ الإحصائيات والكتالوج
      // والشحنات تُحسب من الكل خادميًا كما كانت حرفيًا.
      const orders = shapeOrdersForUser(ordersRaw.slice(0, ORDERS_PAGE_SIZE), user);
      const ordersPage = { total: ordersRaw.length, offset: 0,
        limit: ORDERS_PAGE_SIZE, returned: orders.length,
        cursor: orderCursorOf(ordersRaw[orders.length - 1]),
        hasMore: ordersRaw.length > orders.length };
      const catalog = listCatalog(db);
      const linkedOrders = ordersForLink();
      // v438 أرقام: إثراء الشحنات المحلية كلها كان لعرض أول 1000 فقط؛
      // الإحصائيات والربط يعملان على الخام، والإثراء للصفحة المعروضة.
      const shipmentsAll = allShipments();
      const shipments = visibleShipments(user, shipmentsAll, ordersRaw);
      const companyAll = enrichCompanyShipments(catalog, allCompanyShipmentsLight(), linkedOrders);
      const companyShipments = visibleCompanyShipments(user, attachShipmentOrderLink(companyAll, linkedOrders, shipmentsAll), ordersRaw, shipments);
      const stats = computeStats(ordersRaw, shipments);
      // مراقبة العمل تُقيَّم قبل قراءة الإشعارات: كانت الإشعارات
      // تُقرأ أولًا ثم تُنشأ إشعارات المراقبة بعدها في نفس الطلب،
      // فيرجع أول Bootstrap للعامل بلا إشعاراته رغم إنشائها.
      const bootWorkMonitor = workMonitorState(user);
      const bootPayload = {
        dbVersion: getDbVersionSafe(),
        user: ownAccount(user), orders, ordersPage,
        // v408 ميلود: الشحنات بصفحات مثل الطلبيات — أول 1000 فقط
        // في bootstrap والباقي بالخلفية من /api/shipments/page.
        shipments: shipmentsForUser(user, enrichCompanyShipments(catalog, shipments.slice(0, ORDERS_PAGE_SIZE), linkedOrders)).map(stripNulls),
        shipmentsPage: { total: shipments.length, offset: 0, limit: ORDERS_PAGE_SIZE,
          returned: Math.min(shipments.length, ORDERS_PAGE_SIZE),
          cursor: shipments[Math.min(shipments.length, ORDERS_PAGE_SIZE) - 1]?.id ?? null,
          hasMore: shipments.length > ORDERS_PAGE_SIZE },
        companyShipments: shipmentsForUser(user, companyShipments.slice(0, ORDERS_PAGE_SIZE)).map(stripNulls),
        companyShipmentsPage: { total: companyShipments.length, offset: 0, limit: ORDERS_PAGE_SIZE,
          returned: Math.min(companyShipments.length, ORDERS_PAGE_SIZE),
          cursor: (() => { const last = companyShipments[Math.min(companyShipments.length, ORDERS_PAGE_SIZE) - 1];
            return last ? encodeCursor([last.company_created_at || '', last.code || '']) : null; })(),
          hasMore: companyShipments.length > ORDERS_PAGE_SIZE },
        settings: settingsForUser(user),
        productCatalog: catalogForUser(user, catalogWithStats(ordersRaw, companyShipments, { catalog, linkedOrders, enrichedCompanyShipments: companyShipments })),
        products: [...new Set(ordersRaw.map((o) => o.product).filter(Boolean))],
        stats: isConfirmation(user) ? {} : stats,
        statuses: PRE_SHIPMENT_STATUSES,
        channels: isConfirmation(user) ? [] : publicChannels(),
        payouts: user.role === 'admin' ? allPayouts(true) : [],
        companyLastSyncAt: getSetting(db, 'companyShipmentsLastSyncAt') || null,
        workers: ['admin','confirmation'].includes(user.role) ? db.prepare("SELECT id,username,full_name,person_code,worker_code,active,product_assignment_enabled,assigned_product,assigned_products,daily_cap FROM users WHERE role='confirmation' AND (workspace_id IS NULL OR workspace_id=?) ORDER BY id").all(activeWorkspaceId).map((w) => isConfirmation(user) ? publicPerson({ id: w.id, username: w.username, full_name: w.full_name, person_code: w.person_code, worker_code: w.worker_code, active: w.active }) : publicPerson(w)) : [],
        notifications: listNotifications(db,user,50), notificationsTotal: countNotifications(db,user), callbacksDue: dueCallbacks(db,user),
        workMonitor: bootWorkMonitor,
        // فروقات المالية حُذفت من الواجهة، فلا تُحسب ولا تُرسل مع كل تحميل
        financeDiscrepancies: [],
      };
      const bootBody = JSON.stringify(bootPayload);
      const bootGz = gzipSync(bootBody, { level: 6 });
      bootstrapCache.set(bootKey, { at: Date.now(), body: bootBody, gz: bootGz });
      if (bootstrapCache.size > 20) bootstrapCache.delete(bootstrapCache.keys().next().value);
      const useGz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...(useGz ? { 'Content-Encoding': 'gzip' } : {}) });
      return res.end(useGz ? bootGz : bootBody);
    }
    // v401: بقية صفحات الطلبيات — نفس صلاحية bootstrap ونفس الشكل،
    // والعامل لا يرى إلا طلبياته في كل صفحة كما في الأولى حرفيًا.
    if (path === '/api/orders/page' && req.method === 'GET') {
      if (!need('read')) return;
      const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
      const limit = Math.min(ORDERS_PAGE_SIZE,
        Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || ORDERS_PAGE_SIZE)));
      const total = ordersPageTotal(user);
      const cursor = decodeCursor(url.searchParams.get('cursor'));
      let rows;
      if (Array.isArray(cursor) && cursor.length === 3) {
        assignUnassignedOrders(db);
        const w = ordersPageWhere(user);
        const where = w.sql ? `${w.sql} AND` : 'WHERE';
        rows = db.prepare(`SELECT * FROM orders ${where}
          (COALESCE(day,'') < ? OR (COALESCE(day,'') = ? AND COALESCE(hour,-1) < ?)
           OR (COALESCE(day,'') = ? AND COALESCE(hour,-1) = ? AND id < ?))
          ORDER BY day DESC, hour DESC, id DESC LIMIT ?`)
          .all(...w.args, cursor[0], cursor[0], cursor[1], cursor[0], cursor[1], cursor[2], limit + 1);
      } else rows = ordersPageRows(user, offset, limit + 1);
      const hasMore = rows.length > limit;
      rows = rows.slice(0, limit);
      const orders = shapeOrdersForUser(rows, user);
      return sendJson(res, 200, { orders,
        ordersPage: { total, offset, limit, returned: orders.length,
          cursor: orderCursorOf(rows[rows.length - 1]), hasMore } });
    }
    // v408: بقية صفحات الشحنات (محلية/شركة) بنفس صلاحية bootstrap
    // وشكله، والعامل لا يرى إلا شحنات طلبياته في كل صفحة.
    if (path === '/api/shipments/page' && req.method === 'GET') {
      if (!need('read')) return;
      const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
      const limit = Math.min(ORDERS_PAGE_SIZE,
        Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || ORDERS_PAGE_SIZE)));
      const kind = url.searchParams.get('kind') === 'company' ? 'company' : 'local';
      // v438 أرقام: صفحة شحنات المدير كانت تحمل كل الطلبيات والشحنات
      // وشحنات الشركة وتثريها كلها لتقطع 1000؛ الآن القطع في SQL
      // والإثراء والربط للصفحة وحدها، بنفس الترتيب والمؤشر حرفيًا.
      if (!isConfirmation(user)) {
        const table = kind === 'company' ? 'company_shipments' : 'shipments';
        const cols = lightTableCols(table);
        const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n || 0);
        const rawCursor = url.searchParams.get('cursor');
        let where = '', args = [], start = offset;
        if (rawCursor && kind === 'local' && Number.isFinite(Number(rawCursor))) {
          where = 'WHERE id < ?'; args = [Number(rawCursor)];
          start = Number(db.prepare('SELECT COUNT(*) AS n FROM shipments WHERE id >= ?')
            .get(Number(rawCursor))?.n || 0);
        } else if (rawCursor && kind === 'company') {
          const cur = decodeCursor(rawCursor);
          if (Array.isArray(cur)) {
            where = `WHERE (COALESCE(company_created_at,'') < ?
              OR (COALESCE(company_created_at,'') = ? AND COALESCE(code,'') < ?))`;
            args = [String(cur[0] || ''), String(cur[0] || ''), String(cur[1] || '')];
            start = total - Number(db.prepare(
              `SELECT COUNT(*) AS n FROM company_shipments ${where}`).get(...args)?.n || 0);
          }
        }
        const orderBy = kind === 'company'
          ? 'ORDER BY company_created_at DESC, code DESC' : 'ORDER BY id DESC';
        const sliceRaw = db.prepare(`SELECT ${cols.join(', ')},
            CASE WHEN COALESCE(sku,'')='' THEN raw_json ELSE '' END AS raw_json
          FROM ${table} ${where} ${orderBy} LIMIT ? OFFSET ?`)
          .all(...args, limit, where ? 0 : offset);
        const catalog = listCatalog(db);
        // طلبيات الربط للصفحة وحدها: بالمرجع ORD أو بكود الشحنة
        const refIds = [...new Set(sliceRaw.map((x) =>
          Number(/^ORD-([1-9]\d*)$/.exec(String(x.ref_number || ''))?.[1] || 0)).filter(Boolean))];
        const codes = [...new Set(sliceRaw.map((x) => String(x.code || '').trim()).filter(Boolean))];
        let linkedOrders = [];
        if (refIds.length || codes.length) {
          const conds = [], qargs = [];
          if (refIds.length) { conds.push(`o.id IN (${refIds.map(() => '?').join(',')})`); qargs.push(...refIds); }
          if (codes.length) { conds.push(`s.code IN (${codes.map(() => '?').join(',')})`); qargs.push(...codes); }
          linkedOrders = db.prepare(`SELECT o.id, o.product, o.phone, o.assigned_to_id, o.quantity, o.variant, o.notes,
              o.sheet_notes, o.status, o.day, o.created_at,
              CASE WHEN COALESCE(o.variant,'')='' THEN o.sheet_data ELSE '' END AS sheet_data,
              s.sku AS shipment_sku, s.code AS shipment_code,
              s.sheet_product_name AS shipment_sheet_product_name
            FROM orders o LEFT JOIN shipments s ON s.order_id = o.id
            WHERE ${conds.join(' OR ')}`).all(...qargs);
        }
        let slice = enrichCompanyShipments(catalog, sliceRaw, linkedOrders);
        if (kind === 'company') {
          slice = attachShipmentOrderLink(slice, linkedOrders, sliceRaw);
          // ربط هاتف+منتج الوحيد لما لم يُربط بالمرجع/الكود (كما كان)
          slice = slice.map((x) => {
            if (x.order_id || !x.recipient_mobile || !x.sheet_product_name) return x;
            const cands = db.prepare('SELECT id, assigned_to_id, phone FROM orders WHERE product=?')
              .all(x.sheet_product_name)
              .filter((o) => normalizePhone(o.phone) === normalizePhone(x.recipient_mobile));
            return cands.length === 1
              ? { ...x, order_id: cands[0].id, assigned_to_id: cands[0].assigned_to_id ?? null } : x;
          });
        }
        const pageRows = shipmentsForUser(user, slice).map(stripNulls);
        const lastRow = slice[slice.length - 1];
        return sendJson(res, 200, { rows: pageRows,
          page: { total, offset: start, limit, returned: pageRows.length,
            cursor: kind === 'local' ? (lastRow?.id ?? null)
              : (lastRow ? encodeCursor([lastRow.company_created_at || '', lastRow.code || '']) : null),
            hasMore: start + slice.length < total } });
      }
      const ordersRaw = visibleOrders(user);
      const catalog = listCatalog(db);
      const linkedOrders = ordersForLink();
      const shipmentsAll = allShipments();
      const shipments = visibleShipments(user, shipmentsAll, ordersRaw);
      let rows;
      if (kind === 'company') {
        const companyAll = enrichCompanyShipments(catalog, allCompanyShipmentsLight(), linkedOrders);
        rows = visibleCompanyShipments(user,
          attachShipmentOrderLink(companyAll, linkedOrders, shipmentsAll), ordersRaw, shipments);
      } else rows = shipments;
      let start = offset;
      const rawCursor = url.searchParams.get('cursor');
      if (rawCursor && kind === 'local') {
        const cid = Number(rawCursor);
        const idx = rows.findIndex((r) => Number(r.id) < cid);
        start = idx < 0 ? rows.length : idx;
      } else if (rawCursor && kind === 'company') {
        const cur = decodeCursor(rawCursor);
        if (Array.isArray(cur)) {
          const idx = rows.findIndex((r) => String(r.company_created_at || '') < String(cur[0] || '')
            || (String(r.company_created_at || '') === String(cur[0] || '')
              && String(r.code || '') < String(cur[1] || '')));
          start = idx < 0 ? rows.length : idx;
        }
      }
      const sliceRaw = rows.slice(start, start + limit);
      const slice = kind === 'local'
        ? enrichCompanyShipments(catalog, sliceRaw, linkedOrders) : sliceRaw;
      const pageRows = shipmentsForUser(user, slice).map(stripNulls);
      const lastRow = slice[slice.length - 1];
      return sendJson(res, 200, { rows: pageRows,
        page: { total: rows.length, offset: start, limit, returned: pageRows.length,
          cursor: kind === 'local' ? (lastRow?.id ?? null)
            : (lastRow ? encodeCursor([lastRow.company_created_at || '', lastRow.code || '']) : null),
          hasMore: start + slice.length < rows.length } });
    }
    // --- قسم «المنتجات»: اسم الشيت + كل متغير باسمه ومعرفه وسعر شرائه ---
    if (path === '/api/products' && req.method === 'GET') {
      if (!need('admin')) return;
      const own = visibleOrders(user); const ownShips = visibleShipments(user, allShipments(), own);
      const ownCompany = visibleCompanyShipments(user, db.prepare('SELECT * FROM company_shipments').all(), own, ownShips);
      return sendJson(res, 200, { productCatalog: catalogForUser(user, catalogWithStats(own, ownCompany)) });
    }
    if (path === '/api/products' && req.method === 'POST') {
      if (!need('admin')) return;
      const product = saveCatalogProduct(db, { sheetName: body.sheetName, purchasePrice: body.purchasePrice, variants: body.variants, campaignNames: body.campaignNames });
      return sendJson(res, 201, { product, productCatalog: catalogWithStats(allOrders(),
        db.prepare('SELECT * FROM company_shipments').all()) });
    }
    const variantStockMatch = path.match(/^\/api\/products\/variants\/(\d+)\/stock$/);
    if (variantStockMatch && req.method === 'PATCH') {
      if (!need('admin')) return;
      if (!('initial' in body)) return fail(res, 400, 'أرسل المخزون الابتدائي initial (أو null لمسحه)');
      setVariantStock(db, Number(variantStockMatch[1]), body.initial);
      return sendJson(res, 200, { productCatalog: catalogWithStats(allOrders(),
        db.prepare('SELECT * FROM company_shipments').all()) });
    }
    const catalogStockMatch = path.match(/^\/api\/products\/(\d+)\/stock$/);
    if (catalogStockMatch && req.method === 'PATCH') {
      if (!need('admin')) return;
      if (!('initial' in body)) return fail(res, 400, 'أرسل المخزون الابتدائي initial (أو null لمسحه)');
      setProductStock(db, Number(catalogStockMatch[1]), body.initial);
      return sendJson(res, 200, { productCatalog: catalogWithStats(allOrders(),
        db.prepare('SELECT * FROM company_shipments').all()) });
    }
    const catalogMatch = path.match(/^\/api\/products\/(\d+)$/);
    if (catalogMatch && req.method === 'PATCH') {
      if (!need('admin')) return;
      const product = saveCatalogProduct(db, { id: Number(catalogMatch[1]), sheetName: body.sheetName, purchasePrice: body.purchasePrice, variants: body.variants, campaignNames: body.campaignNames });
      return sendJson(res, 200, { product, productCatalog: catalogWithStats(allOrders(),
        db.prepare('SELECT * FROM company_shipments').all()) });
    }
    if (catalogMatch && req.method === 'DELETE') {
      if (!need('admin')) return;
      const count = deleteCatalogProduct(db, Number(catalogMatch[1]));
      if (!count) return fail(res, 404, 'المنتج غير موجود');
      return sendJson(res, 200, { ok: true, count, productCatalog: catalogWithStats(allOrders(),
        db.prepare('SELECT * FROM company_shipments').all()) });
    }
    // --- قسم «التطبيقات»: أول تطبيق Meta Ads ---
    // إنشاء/فتح: توكن + حسابات إعلانية متعددة لنفس التوكن، واتصالات
    // متعددة، وكل شيء محفوظ في قاعدة البيانات. التوكن يُحفظ مشفرًا بمفتاح
    // الخادم ولا يرجع للواجهة أبدًا (يظهر «محفوظ» فقط)، والمدير فقط.
    if (path === '/api/apps' && req.method === 'GET') {
      if (!need('admin')) return;
      return sendJson(res, 200, { apps: listMetaConnections(db).map(publicMetaConnection),
        settings: publicSettings() });
    }
    if (path === '/api/apps/whatsapp' && req.method === 'GET') {
      if (!need('admin')) return;
      return sendJson(res, 200, { whatsapp: publicWhatsAppConfig(whatsappConfigNow()),
        messages: recentWhatsAppMessages(db, 20), settings: publicSettings() });
    }
    if (path === '/api/apps/whatsapp' && req.method === 'POST') {
      if (!need('admin')) return;
      try {
        saveWhatsAppConfig(setSetting, db, body, {
          encryptToken: (t) => encryptSecret(APP_SECRET, t) });
      } catch (e) { return fail(res, e.status || 400, e.message); }
      return sendJson(res, 200, { whatsapp: publicWhatsAppConfig(whatsappConfigNow()),
        messages: recentWhatsAppMessages(db, 20), settings: publicSettings() });
    }
    if (path === '/api/apps/whatsapp/test' && req.method === 'POST') {
      if (!need('admin')) return;
      const config = whatsappConfigNow();
      if (!config.token || !config.phoneNumberId)
        return fail(res, 400, 'واتساب غير مهيأ: اربط تطبيق Meta Ads بتوكنه وأدخل معرف رقم واتساب أولًا');
      const to = normalizeWhatsAppPhone(body.phone, config.countryCode);
      if (!to) return fail(res, 400, 'رقم هاتف الاختبار غير صالح');
      const event = String(body.event || 'order_received');
      const template = config.templates[event];
      if (!template) return fail(res, 400, 'حدث واتساب غير معروف');
      try {
        const r = await sendWhatsAppTemplate(config, { phone: to, template,
          params: whatsappTemplateParams(event, { name: 'زبوننا', product: 'طلبك', total: '—' }) });
        return sendJson(res, 200, { ok: true, messageId: r.messageId });
      } catch (e) { return fail(res, e.status || 502, e.message); }
    }
    if (path === '/api/apps/meta-ads' && req.method === 'POST') {
      if (!need('admin')) return;
      if (body.token !== undefined && typeof body.token !== 'string') return fail(res, 400, 'توكن Meta Ads يجب أن يكون نصًا');
      if (body.active !== undefined && typeof body.active !== 'boolean') return fail(res, 400, 'active يجب أن تكون true أو false');
      const token = String(body.token || '').trim();
      const app = saveMetaConnection(db, {
        name: body.name,
        tokenEnc: token ? encryptSecret(APP_SECRET, token) : '',
        adAccounts: body.adAccounts, active: body.active,
      });
      return sendJson(res, 201, { app, apps: listMetaConnections(db).map(publicMetaConnection),
        settings: publicSettings() });
    }

    const metaAppSyncMatch = path.match(/^\/api\/apps\/meta-ads\/(\d+)\/sync$/);
    if (metaAppSyncMatch && req.method === 'POST') {
      if (!need('admin')) return;
      const presetRaw = String(body.preset || url.searchParams.get('preset') || 'last_30d');
      const from = String(body.from || url.searchParams.get('from') || '');
      const to = String(body.to || url.searchParams.get('to') || '');
      const validDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v)
        && !isNaN(new Date(`${v}T00:00:00Z`))
        && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
      if (presetRaw === 'custom' && (!validDate(from) || !validDate(to) || from > to || to > algiersToday())) {
        return fail(res, 400, 'تاريخا الفترة المخصصة غير صالحين');
      }
      if (presetRaw !== 'custom' && !META_SPEND_PRESETS.includes(presetRaw)) {
        return fail(res, 400, 'فترة سحب Meta Ads غير معروفة');
      }
      const preset = presetRaw === 'custom' ? `custom:${from}:${to}` : presetRaw;
      let result = null, syncError = null;
      releaseDbLockTemporarily();
      try {
        result = await syncMetaSpendPreset(preset, { force: true, from, to, workspaceId: requestWorkspaceId,
          connectionId: Number(metaAppSyncMatch[1]) });
      } catch (e) { syncError = e; }
      await reacquireDbLock();
      if (syncError) return fail(res, syncError.status || 502, syncError.message);
      return sendJson(res, 200, result.response);
    }
    const metaAppMatch = path.match(/^\/api\/apps\/meta-ads\/(\d+)$/);
    if (metaAppMatch && req.method === 'PATCH') {
      if (!need('admin')) return;
      if (body.token !== undefined && typeof body.token !== 'string') return fail(res, 400, 'توكن Meta Ads يجب أن يكون نصًا');
      if (body.active !== undefined && typeof body.active !== 'boolean') return fail(res, 400, 'active يجب أن تكون true أو false');
      const token = String(body.token || '').trim();
      const app = saveMetaConnection(db, {
        id: Number(metaAppMatch[1]), name: body.name,
        // فارغ عند التعديل: يبقى التوكن المحفوظ كما هو دون عرضه
        tokenEnc: token ? encryptSecret(APP_SECRET, token) : '',
        adAccounts: body.adAccounts, active: body.active,
      });
      return sendJson(res, 200, { app, apps: listMetaConnections(db).map(publicMetaConnection),
        settings: publicSettings() });
    }
    if (metaAppMatch && req.method === 'DELETE') {
      if (!need('admin')) return;
      const count = deleteMetaConnection(db, Number(metaAppMatch[1]));
      if (!count) return fail(res, 404, 'اتصال Meta Ads غير موجود');
      return sendJson(res, 200, { ok: true, count,
        apps: listMetaConnections(db).map(publicMetaConnection), settings: publicSettings() });
    }
    // --- معاملات مالية: سحبات payout من شركة التوصيل ---
    if (path === '/api/payouts' && req.method === 'GET') {
      if (!need('admin')) return;
      return sendJson(res, 200, { payouts: allPayouts(true) });
    }
    if (path === '/api/payouts' && req.method === 'POST') {
      if (!need('admin')) return;
      const amount = Math.round(Number(body.amount) * 100) / 100;
      if (typeof body.amount === 'boolean' || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
        return fail(res, 400, 'مبلغ السحب يجب أن يكون رقمًا أكبر من صفر');
      }
      const period = String(body.period || 'all');
      if (!PAYOUT_PERIODS.includes(period)) return fail(res, 400, 'فترة السحب غير معروفة');
      const dateOk = (v) => v === undefined || v === null || v === '' || validDateOnly(v);
      if (!dateOk(body.payoutDate) || !dateOk(body.periodFrom) || !dateOk(body.periodTo)) {
        return fail(res, 400, 'التاريخ يجب أن يكون تاريخًا حقيقيًا بصيغة YYYY-MM-DD');
      }
      if (body.periodFrom && body.periodTo && String(body.periodFrom) > String(body.periodTo)) {
        return fail(res, 400, 'بداية فترة السحب بعد نهايتها');
      }
      for (const field of ['reference', 'note']) {
        if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') {
          return fail(res, 400, `حقل ${field} يجب أن يكون نصًا`);
        }
      }
      const payoutDate = String(body.payoutDate || nowIso().slice(0, 10));
      const payoutActor = actorSnapshot(user);
      const info = db.prepare(`INSERT INTO payouts(amount, payout_date, period, period_from, period_to, reference, note, created_by, created_by_id, created_by_code, created_by_name, created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(amount, payoutDate, period,
        body.periodFrom ? String(body.periodFrom) : null,
        body.periodTo ? String(body.periodTo) : null,
        String(body.reference || '').trim().slice(0, 200),
        String(body.note || '').trim().slice(0, 500),
        payoutActor.name, payoutActor.id, payoutActor.code, payoutActor.name, nowIso());
      const createdPayout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(Number(info.lastInsertRowid));
      allocateManualPayoutShipments(createdPayout);
      return sendJson(res, 201, payoutDetails(createdPayout.id));
    }
    const payoutMatch = path.match(/^\/api\/payouts\/(\d+)$/);
    if (payoutMatch && req.method === 'GET') {
      if (!need('admin')) return;
      const details = payoutDetails(Number(payoutMatch[1]));
      if (!details) return fail(res, 404, 'السحب غير موجود');
      return sendJson(res, 200, details);
    }
    // السحبات مهمة وتُخزّن فقط: لا حذف ولا تعديل لأي سحب من الـAPI أبدًا،
    // لا للمدير ولا لغيره، حتى لا تضيع معاملات مالية مسجلة في قاعدة البيانات.
    if (payoutMatch && req.method !== 'GET') {
      if (!need('admin')) return;
      return fail(res, 403, 'حذف أو تعديل السحبات ممنوع: السحبات محفوظة في قاعدة البيانات ولا تُحذف');
    }
    if (path === '/api/stats' && req.method === 'GET') {
      if (!need('admin')) return;
      const product = url.searchParams.get('product') || '';
      // v438 أرقام: visibleOrders كانت تُستدعى مرتين (مسح كامل مضاعف)،
      // وشحنات منتج محدد كانت من كل الطلبيات لا من طلبياته فاختلفت
      // أعداد الشحن/التسليم عن أعداد الطلبيات في نفس الرد.
      const orders = visibleOrders(user).filter((o) => !product || o.product === product);
      const stats = computeStats(orders, visibleShipments(user, allShipments(), orders));
      return sendJson(res, 200, isConfirmation(user) ? confirmationStats(stats) : stats);
    }
    const eventsMatch = path.match(/^\/api\/orders\/(\d+)\/events$/);
    if (eventsMatch && req.method === 'GET') {
      if (!need('read')) return;
      const orderId = Number(eventsMatch[1]);
      const evOrder = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
      if (!evOrder) return fail(res, 404, 'الطلب غير موجود');
      if (isConfirmation(user) && !orderBelongsToWorker(evOrder, user.id)) return fail(res, 403, 'هذه الطلبية ليست من عملك');
      const parseSavedJson = (raw) => {
        try { const v = JSON.parse(raw || 'null'); return v && typeof v === 'object' ? v : null; }
        catch { return null; }
      };
      let events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id ASC').all(orderId);
      const shipmentRow = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(orderId) || null;
      let companyRow = shipmentRow?.code
        ? db.prepare('SELECT * FROM company_shipments WHERE code=?').get(shipmentRow.code)
        : db.prepare('SELECT * FROM company_shipments WHERE ref_number=? ORDER BY updated_at DESC LIMIT 1').get(`ORD-${orderId}`);
      // v466 ميلود: إكمال الخط الزمني والتعرف بالهاتف — شحنة يدوية
      // عند الشركة بلا مرجع ولا كود محلي تُربط بهاتف+منتج وحيد لا
      // لبس فيه، فيظهر تاريخها الكامل في خط الطلبية الزمني.
      if (!companyRow) {
        try {
          const phoneCore = (v) => { let d = String(v || '').replace(/\D/g, '');
            if (d.startsWith('00218')) d = d.slice(5);
            else if (d.startsWith('218') && d.length > 10) d = d.slice(3);
            return d.replace(/^0+/, ''); };
          const core = phoneCore(evOrder.phone);
          if (core.length >= 9) {
            const cands = db.prepare('SELECT * FROM company_shipments').all()
              .filter((x) => phoneCore(x.recipient_mobile) === core
                && [x.sheet_product_name, x.description].some((p) => p
                  && (String(p).includes(evOrder.product)
                    || String(evOrder.product).includes(String(p).trim()))));
            if (cands.length === 1) companyRow = cands[0];
          }
        } catch { /* لا جدول شركة */ }
      }
      // تاريخ الرقم كاملًا من قاعدة البيانات: كل طلبيات نفس الهاتف
      // ونتائج توصيله المسجلة، فتُعرف الطلبية برقمها أيضًا.
      let phoneHistory = { phone: evOrder.phone || '', orders: [], delivered: 0, returned: 0, rate: null };
      try {
        const norm = normalizePhone;
        const myPhone = norm(evOrder.phone);
        if (myPhone) {
          const all = db.prepare(`SELECT id, product, status, day, created_at, phone,
            assigned_to_id, worked_by_id, confirmed_by_id FROM orders ORDER BY id ASC`).all()
            .filter((o) => norm(o.phone) === myPhone)
            .filter((o) => !isConfirmation(user) || orderBelongsToWorker(o, user.id));
          phoneHistory.orders = all.map((o) => ({ id: o.id, product: o.product,
            status: o.status || '', day: o.day || String(o.created_at || '').slice(0, 10) }));
          try {
            for (const r of db.prepare('SELECT phone, outcome FROM phone_outcome_history').all()) {
              if (norm(r.phone) !== myPhone) continue;
              if (r.outcome === 'delivered') phoneHistory.delivered++;
              else if (r.outcome === 'returned') phoneHistory.returned++;
            }
          } catch { /* لا سجل بعد */ }
          const decided = phoneHistory.delivered + phoneHistory.returned;
          phoneHistory.rate = decided ? Math.round(phoneHistory.delivered / decided * 100) : null;
        }
      } catch { /* تاريخ الهاتف إضافي لا يكسر التفاصيل */ }
      const shipmentCode = shipmentRow?.code || companyRow?.code || '';
      let companyHistory = shipmentCode
        ? db.prepare(`SELECT * FROM company_shipment_history WHERE code=?
            ORDER BY COALESCE(company_created_at, fetched_at) ASC, id ASC`).all(shipmentCode)
        : [];
      if (!companyHistory.length && companyRow?.history_raw_json) {
        const saved = parseSavedJson(companyRow.history_raw_json);
        if (Array.isArray(saved)) companyHistory = saved.map((h, i) => ({
          id: `saved-${i}`, code: shipmentCode,
          status_code: h?.status?.code || '', status_name: h?.status?.name || '',
          notes: h?.notes || '', admin_notes: h?.adminNotes || '',
          cancellation_reason_id: h?.cancellationReasonId ?? null,
          company_created_at: h?.createdAt || null, company_updated_at: h?.updatedAt || null,
          raw_json: JSON.stringify(h || {}), fetched_at: companyRow.company_full_synced_at || companyRow.updated_at || '',
        }));
      }
      companyHistory = companyHistory.map((h) => {
        const raw = parseSavedJson(h.raw_json) || {};
        const out = { ...h, raw: isConfirmation(user)
          ? pickFields(raw, ['status', 'branch', 'originBranch', 'createdAt', 'updatedAt', 'notes', 'adminNotes', 'cancellationReasonId'])
          : raw };
        delete out.raw_json; delete out.history_key;
        return out;
      });
      const webhookNotes = shipmentCode
        ? db.prepare('SELECT * FROM company_webhook_notes WHERE code=?').get(shipmentCode) || null : null;
      let audit = db.prepare(`SELECT * FROM audit_log
        WHERE entity IN ('order','orders') AND (entity_id=? OR entity_id LIKE ?)
        ORDER BY id ASC`).all(String(orderId), `%${orderId}%`)
        .filter((a) => String(a.entity_id).split(',').map((x) => x.trim()).includes(String(orderId)));
      let tasks = db.prepare('SELECT * FROM crm_tasks WHERE order_id=? ORDER BY created_at ASC, id ASC').all(orderId);
      const payoutShipments = user.role === 'admin'
        ? db.prepare(`SELECT ps.*, p.payout_date, p.amount AS payout_amount, p.reference AS payout_reference
            FROM payout_shipments ps JOIN payouts p ON p.id=ps.payout_id
            WHERE ps.order_id=? OR (? <> '' AND ps.code=?)
            ORDER BY p.payout_date ASC, ps.id ASC`).all(orderId, shipmentCode, shipmentCode)
        : [];
      const companyDetailRaw = parseSavedJson(companyRow?.detail_raw_json);
      const shipmentRaw = parseSavedJson(shipmentRow?.raw_json);
      const orderOut = { ...evOrder };
      delete orderOut.dedupe_key;
      if (isConfirmation(user)) {
        // أحداث السعر والإسناد تحمل مالًا/هوية عامل آخر: لا تصل لعامل التأكيد
        events = events.filter((e) => e.type !== 'price' && e.type !== 'assignment');
        audit = audit.filter((a) => !/سعر|مبلغ|سحب|مستحق|محص/.test(`${a.action} ${a.details}`));
        tasks = tasks.map((t) => pickFields(t, ['id','title','type','status','due_at','note','created_at','updated_at','done_at']));
        for (const f of ['assigned_to_id','assigned_at','assignment_source','worked_by_id','worked_at','confirmed_by_id','sheet_data','dedupe_key']) delete orderOut[f];
      }
      const companyOut = companyRow ? { ...companyRow } : null;
      if (companyOut) {
        delete companyOut.detail_raw_json; delete companyOut.history_raw_json; delete companyOut.raw_json;
      }
      const shipmentOut = shipmentRow ? { ...shipmentRow } : null;
      if (shipmentOut) delete shipmentOut.raw_json;
      const assignedRow = evOrder.assigned_to_id
        ? db.prepare('SELECT id, username, full_name, person_code, worker_code FROM users WHERE id=?').get(evOrder.assigned_to_id)
        : null;
      const assignedWorker = assignedRow ? {
        name: assignedRow.full_name || assignedRow.username || '',
        code: assignedRow.person_code || assignedRow.worker_code || '',
        assignedAt: evOrder.assigned_at || null,
      } : null;
      return sendJson(res, 200, {
        order: orderOut, events, audit, tasks, payoutShipments, assignedWorker,
        shipment: isConfirmation(user) ? confirmationShipment(shipmentOut) : shipmentOut,
        shipmentRaw: isConfirmation(user) ? confirmationShipmentDetail(shipmentRaw) : shipmentRaw,
        companyShipment: isConfirmation(user) ? confirmationShipment(companyOut) : companyOut,
        companyDetail: isConfirmation(user) ? confirmationShipmentDetail(companyDetailRaw) : companyDetailRaw,
        companyHistory, webhookNotes, phoneHistory,
      });
    }

    // v477 ميلود: زر «إضافة طلب» في صفحة الطلبيات — بوب أب بنفس
    // تفاصيل جدول/شيت الطلبيات، والمنتج دروب داون من منتجات المنصة
    // المتاحة (قسم المنتجات + منتجات الطلبيات الموجودة) يختار منها،
    // وتتسجل كأنها جاءت من الشيت نفسه: نفس صف الشيت حرفيًا يمر
    // بمسار channelRowsToOrders/upsertOrders الوحيد (هوية هاتف+منتج،
    // إسناد، حد باقة، واردة اليوم) مع إشعار طلب جديد. للمدير فقط
    // ككل التعديلات الجديدة ما لم يسمِّ ميلود دورًا آخر.
    if (path === '/api/orders/manual' && req.method === 'POST') {
      if (!need('admin')) return;
      const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
      const catalog = listCatalog(db);
      const available = [...new Set([
        ...catalog.map((p) => String(p.sheet_name || '').trim()),
        ...db.prepare("SELECT DISTINCT product FROM orders WHERE TRIM(COALESCE(product,''))<>''")
          .all().map((r) => String(r.product || '').trim()),
      ].filter(Boolean))];
      const product = text(body.product);
      if (!available.length)
        return fail(res, 400, 'لا منتجات متاحة في المنصة بعد — أضف منتجًا من قسم المنتجات أولًا');
      if (!available.includes(product))
        return fail(res, 400, 'اختر المنتج من قائمة منتجات المنصة المتاحة');
      const customerName = text(body.customer_name);
      if (!customerName) return fail(res, 400, 'أدخل اسم الزبون');
      if (customerName.toLowerCase() === 'test')
        return fail(res, 400, 'اسم الزبون «test» لا يُسجل في المنصة');
      const phone = normalizePhone(text(body.phone, 40));
      if (!/^09\d{8}$/.test(phone))
        return fail(res, 400, 'أدخل رقم هاتف ليبي صحيحًا بصيغة 09xxxxxxxx');
      const quantity = Number(body.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000)
        return fail(res, 400, 'الكمية يجب أن تكون رقمًا صحيحًا من 1 إلى 1000');
      const money = (v) => (v === '' || v == null ? null : Number(v));
      const price = money(body.price);
      if (price === null || !Number.isFinite(price) || price < 0 || price > 1000000)
        return fail(res, 400, 'أدخل سعر المنتج رقمًا غير سالب');
      let delevery = money(body.delevery);
      if (delevery !== null && (!Number.isFinite(delevery) || delevery < 0 || delevery > 1000000))
        return fail(res, 400, 'سعر التوصيل يجب أن يكون رقمًا غير سالب');
      // المنطقة/الفرعية من قائمة أسعار العميل وحدها بمعرفاتها؛
      // الأسماء تُؤخذ من القائمة لا من العميل.
      let zone = null, subzone = null;
      if (body.zoneId !== '' && body.zoneId != null) {
        zone = CUSTOMER_PRICE_ZONES.find((z) => String(z.id) === String(body.zoneId)) || null;
        if (!zone) return fail(res, 400, 'المنطقة المختارة غير موجودة في قائمة المناطق');
        if (body.subzoneId !== '' && body.subzoneId != null) {
          subzone = (zone.subzones || []).find((x) => String(x.id) === String(body.subzoneId)) || null;
          if (!subzone) return fail(res, 400, 'المنطقة الفرعية لا تتبع المنطقة المختارة');
        }
      } else if (body.subzoneId !== '' && body.subzoneId != null) {
        return fail(res, 400, 'اختر المنطقة أولًا ثم الفرعية');
      }
      if (delevery === null)
        delevery = subzone && Number.isFinite(Number(subzone.fee)) ? Number(subzone.fee) : 0;
      const total = price + delevery;
      const status = text(body.status, 60) === 'بدون حالة' ? '' : text(body.status, 60);
      const manualStatuses = PRE_SHIPMENT_STATUSES.filter((s) =>
        ![CONFIRMED_DEFERRED_STATUS, 'مؤجلة', MANUAL_UPLOADED_STATUS].includes(s));
      if (status !== '' && !manualStatuses.includes(status))
        return fail(res, 400, 'حالة الطلب غير معروفة');
      const calls = text(body.calls, 20);
      if (!['', '1 لا يرد', '2 لا يرد', '3 لا يرد', '4 لا يرد', '5 لا يرد'].includes(calls))
        return fail(res, 400, 'عدد الاتصالات غير معروف');
      // المتغير: من متغيرات المنتج المسجلة إن اختير بمعرفه (يُحفظ
      // variant:<id> كما في الجدول)، أو نص لون/مقاس في عمود Variant.
      let variantText = text(body.variant);
      let variantNote = '';
      if (body.variantId !== '' && body.variantId != null) {
        const owner = catalog.find((p) => String(p.sheet_name || '').trim() === product);
        const variant = (owner?.variants || [])
          .find((v) => String(v.id) === String(body.variantId)) || null;
        if (!variant) return fail(res, 400, 'المتغير المختار لا يتبع هذا المنتج');
        variantText = String(variant.variant_name || '').trim() || variantText;
        variantNote = `variant:${variant.id}`;
      }
      const notes = text(body.notes, 2000);
      // طابع الشيت نفسه بتوقيت الجزائر لحظة الإضافة: تدخل واردة اليوم.
      const alg = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Algiers', day: '2-digit', month: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date()).map((x) => [x.type, x.value]));
      const dateRaw = `${Number(alg.day)}/${Number(alg.month)} - ${Number(alg.hour)}H : ${Number(alg.minute)}M`;
      const header = ['Date', 'Product', 'full name', 'Phone', 'Wilaya', 'Commune',
        'Quantity', 'Variant', 'price', 'delevery', 'total', 'حالة الطلب',
        'عدد الاتصالات', 'ملاحظات'];
      const row = [dateRaw, product, customerName, phone, zone?.name || '',
        subzone?.name || '', quantity, variantText, price, delevery, total,
        status, calls, notes];
      const orders = channelRowsToOrders([header, row],
        { id: null, name: '', start_row: 2 });
      if (!orders.length) return fail(res, 400, 'تعذر تسجيل الطلبية — تحقق من الحقول');
      orders[0].sheet_row = null;
      orders[0].notes = variantNote;
      const result = upsertOrders(db, orders,
        { source: 'manual', actor: user, insertOnly: true, ...planOrderOpts() });
      if (!result.inserted) {
        if (result.planSkipped)
          return fail(res, 400, 'وصلت حد طلبيات هذا الشهر في باقتك — رقِّ الباقة لإضافة طلبية جديدة');
        return fail(res, 409, 'طلبية بنفس الهاتف والمنتج موجودة أصلًا في المنصة، فلا تدخل مرة ثانية');
      }
      const id = result.insertedIds[0];
      db.prepare(`UPDATE orders SET order_notes=?, zone_id=?, subzone_id=?,
        canonical_zone_id=?, canonical_subzone_id=?,
        subzone_name=? WHERE id=?`)
        .run(notes, zone?.id ?? null, subzone?.id ?? null,
          zone?.canonicalId ?? null, subzone?.canonicalId ?? null,
          subzone?.name || '', id);
      invalidateBootstrapCache();
      logAudit(user, 'إضافة طلب يدويًا', 'order', id, `${customerName} · ${product}`);
      queueCustomerWhatsApp('order_received', { orderId: id, dedupeKey: `order_received:${id}` });
      notifyEvent({ type: 'new_order', title: 'طلب جديد',
        body: `طلبية #${id} — ${customerName} · ${product} (أُضيفت يدويًا)`,
        url: '/orders', tag: `new-order-${id}`, entity: 'order', entityId: id,
        dedupeKey: `new-order:${id}` });
      const order = shapeOrdersForUser(
        [db.prepare('SELECT * FROM orders WHERE id=?').get(id)], user)[0];
      return sendJson(res, 201, { ok: true, order });
    }
    if (path === '/api/orders/bulk-status' && req.method === 'POST') {
      if (!need('confirm')) return;
      if (!Array.isArray(body.orderIds)) return fail(res, 400, 'orderIds يجب أن تكون مصفوفة');
      if (body.orderIds.length > 1000) return fail(res, 400, 'طلبات محددة كثيرة جدًا (1000 كحد أقصى)');
      let ids = [...new Set(body.orderIds.map(Number).filter((x) => Number.isInteger(x) && x > 0))];
      if (isConfirmation(user)) ids = ids.filter((id) => { const o=db.prepare('SELECT * FROM orders WHERE id=?').get(id); return o && orderWritableByWorker(o,user.id); });
      const rawStatus = typeof body.status === 'string' ? body.status.trim() : null;
      const status = rawStatus === 'بدون حالة' ? '' : rawStatus;
      if (status === null || (status !== '' && !PRE_SHIPMENT_STATUSES.includes(status))) {
        return fail(res, 400, status === UPLOADED_STATUS
          ? '«مرفوعة لشركة التوصيل» لا تُعيَّن يدويًا — ارفع الطلبية فعليًا بزر الرفع'
          : 'حالة ما قبل شحن غير معروفة');
      }
      if (!ids.length) return fail(res, 400, 'لم تُحدد طلبات');
      const bulkDeferredAt = status === CONFIRMED_DEFERRED_STATUS
        ? parseDeferredUploadAt(body.deferred_upload_at) : null;
      if (status === CONFIRMED_DEFERRED_STATUS && !bulkDeferredAt) {
        return fail(res, 400, 'اختر متى تُرفع الطلبية المؤكدة المؤجلة إلى شركة التوصيل');
      }
      const bulkCallbackAt = status === 'مؤجلة' ? parseDeferredUploadAt(body.callback_at) : null;
      if (status === 'مؤجلة' && !bulkCallbackAt) {
        return fail(res, 400, 'اختر تاريخ إعادة الاتصال المتفق عليه مع الزبون');
      }
      let count = 0; const skipped = []; const changed = [];
      db.exec('BEGIN');
      try { for (const id of ids) {
        const before = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
        // ذات شحنة فعلية مجمّدة عند مرفوعة: لا خروج جماعي منها.
        // مؤكدة مؤجلة بنفس الحالة تُحدَّث بموعدها الجديد فقط.
        if (!before || (before.status === status && status !== CONFIRMED_DEFERRED_STATUS && status !== 'مؤجلة') || orderCarrierShipment(id)) { skipped.push(id); continue; }
        const at = nowIso();
        const confirmTransition = isConfirmedStatus(status) && !isConfirmedStatus(before.status);
        const leavingConfirm = !isConfirmedStatus(status) && isConfirmedStatus(before.status);
        db.prepare(`UPDATE orders SET status=?,
          confirmed_at=CASE WHEN ? THEN COALESCE(confirmed_at, ?) WHEN ? THEN NULL ELSE confirmed_at END,
          confirmed_by_id=CASE WHEN ? THEN NULL ELSE confirmed_by_id END,
          cancelled_at=CASE WHEN ? THEN ? ELSE NULL END,
          manual_uploaded_at=CASE WHEN ? THEN COALESCE(manual_uploaded_at, ?) WHEN ? THEN NULL ELSE manual_uploaded_at END,
          deferred_upload_at=?, callback_at=?,
          hidden_from_table=hidden_from_table,
          updated_at=? WHERE id=?`)
          .run(status, (confirmTransition || status === CONFIRMED_DEFERRED_STATUS) ? 1 : 0, at, leavingConfirm ? 1 : 0,
            leavingConfirm ? 1 : 0, isCancelledStatus(status) ? 1 : 0, at,
            status === MANUAL_UPLOADED_STATUS ? 1 : 0, at,
            status !== MANUAL_UPLOADED_STATUS && before.status === MANUAL_UPLOADED_STATUS ? 1 : 0,
            bulkDeferredAt, bulkCallbackAt,
            at, id);
        count++; changed.push({ ...before, status });
        markWorked(db,id,user,status,confirmTransition);
        scheduleCallback(db,db.prepare('SELECT * FROM orders WHERE id=?').get(id),status);
        addEvent(db, id, { type: 'status', from: before.status || '', to: status, source: 'bulk', actor: user, note: status === 'مؤجلة' && bulkCallbackAt ? `إعادة الاتصال: ${bulkCallbackAt}` : '' });
      } db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
      logAudit(user, 'تغيير حالة جماعي', 'orders', ids.join(','), `إلى: ${status || 'بدون حالة'} (${count})`);
      if (whatsappEventForOrderStatus(status)) for (const o of changed)
        queueCustomerWhatsApp('contact_unreachable', { orderId: o.id,
          dedupeKey: `contact_unreachable:${o.id}` });
      // v390: تغيير الحالة الجماعي بلا إشعار (انظر notifySheetOrders).
      // كتابة الشيت كالمفرد: طلبات الشيت الرئيسي فقط وبمعرف هاتفها
      releaseDbLockTemporarily();
      let sheetWarning;
      try { sheetWarning = await pushOrdersToSheet(changed); }
      finally { await reacquireDbLock(30000); }
      return sendJson(res, 200, { ok: true, count, skipped, sheetWarning });
    }
    if (path === '/api/orders/bulk-hide' && req.method === 'POST') {
      if (!need('confirm')) return;
      if (!Array.isArray(body.orderIds)) return fail(res, 400, 'orderIds يجب أن تكون مصفوفة');
      if (body.orderIds.length > 1000) return fail(res, 400, 'طلبات محددة كثيرة جدًا (1000 كحد أقصى)');
      if (body.hidden !== undefined && typeof body.hidden !== 'boolean') return fail(res, 400, 'hidden يجب أن تكون true أو false');
      const ids = [...new Set(body.orderIds.map(Number).filter((x) => Number.isInteger(x) && x > 0))];
      if (!ids.length) return fail(res, 400, 'لم تُحدد طلبات');
      // حذف افتراضي: تُمحى من جدول الطلبات فقط، بلا أي حذف فعلي من قاعدة
      // البيانات وبلا شواهد حذف؛ تبقى الطلبية محسوبة في كل الإحصائيات.
      // v446: طلبية موجودة لكن ليست من عمل العامل الآن كانت تُصفّى
      // بصمت فيرد العدّ صفرًا وتقول الواجهة «غير موجودة» وهي معروضة.
      // تُسمّى notOwnIds صراحة فتفرّق الواجهة بين المفقودة وليست لك.
      let notOwnIds = [];
      if (isConfirmation(user)) { const ownIds = ids.filter((id)=>{const o=db.prepare('SELECT * FROM orders WHERE id=?').get(id); return o&&orderBelongsToWorker(o,user.id);}); notOwnIds = ids.filter((id)=>!ownIds.includes(id) && db.prepare('SELECT id FROM orders WHERE id=?').get(id)); ids.length=0; ids.push(...ownIds); }
      const hidden = body.hidden === false ? 0 : 1;
      // v437 ميلود: حذف يقول صفر والطلبيات تظهر — الرد يسمّي المفقود
      // والموجود أصلًا بنفس الحالة صراحة، فلا نجاح صامت بعدّ صفر.
      const existingHide = new Map(ids.map((id) => [id,
        db.prepare('SELECT hidden_from_table FROM orders WHERE id=?').get(id)]));
      // v446: المفقودة تُحسب من الطلب الأصلي قبل تصفية العامل؛
      // حسابها بعد التصفية كان يجعلها فارغة دائمًا عند العامل فلا
      // تعرف الواجهة أي معرف تمسح وتبقى الشبحية معروضة.
      const missingIds = [...new Set(body.orderIds.map(Number).filter((x) => Number.isInteger(x) && x > 0))]
        .filter((id) => !db.prepare('SELECT id FROM orders WHERE id=?').get(id));
      const alreadyIds = ids.filter((id) => existingHide.get(id)
        && Number(existingHide.get(id).hidden_from_table) === hidden);
      const upd = db.prepare('UPDATE orders SET hidden_from_table=?, updated_at=? WHERE id=? AND hidden_from_table<>?');
      let count = 0;
      db.exec('BEGIN');
      try {
        for (const id of ids) {
          const info = upd.run(hidden, nowIso(), id, hidden);
          if (info.changes) { count++; addEvent(db, id, { type: hidden ? 'hide' : 'unhide', from: hidden ? 'ظاهرة في الجدول' : 'مخفية من الجدول', to: hidden ? 'مخفية من الجدول' : 'ظاهرة في الجدول', source: 'bulk', actor: user }); }
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      invalidateBootstrapCache();
      return sendJson(res, 200, { ok: true, count, hidden: Boolean(hidden),
        requested: ids.length + notOwnIds.length + missingIds.length, missingIds, alreadyIds, notOwnIds });
    }
    if (path === '/api/orders/bulk-delete' && req.method === 'POST') {
      if (!need('admin')) return;
      if (!Array.isArray(body.orderIds)) return fail(res, 400, 'orderIds يجب أن تكون مصفوفة');
      if (body.orderIds.length > 1000) return fail(res, 400, 'طلبات محددة كثيرة جدًا (1000 كحد أقصى)');
      const ids = [...new Set(body.orderIds.map(Number).filter((x) => Number.isInteger(x) && x > 0))];
      if (!ids.length) return fail(res, 400, 'لم تُحدد طلبات');
      // حذف نهائي من قاعدة البيانات مع شاهد يمنع عودتها عند سحب قنوات البيع
      // v437: المعرّفات الميتة (تحديد قديم/كاش) تُسمّى في الرد، فعدّ
      // صفر لا يمر كنجاح والواجهة تفرّغ التحديد وتحدّث فورًا.
      const missingIds = ids.filter((id) =>
        !db.prepare('SELECT id FROM orders WHERE id=?').get(id));
      const count = deleteOrders(db, ids, user);
      if (count) logAudit(user, 'حذف نهائي جماعي', 'orders', ids.join(','), `حُذفت ${count}`);
      invalidateBootstrapCache();
      return sendJson(res, 200, { ok: true, count, requested: ids.length, missingIds });
    }
    const orderMatch = path.match(/^\/api\/orders\/(\d+)$/);
    if (orderMatch && req.method === 'DELETE') {
      if (!need('admin')) return;
      const id = Number(orderMatch[1]);
      if (!db.prepare('SELECT id FROM orders WHERE id=?').get(id)) return fail(res, 404, 'الطلب غير موجود');
      const count = deleteOrders(db, [id], user);
      if (count) logAudit(user, 'حذف نهائي', 'order', id, `حُذفت ${count}`);
      // كالحذف الجماعي حرفيًا: كاش bootstrap يُفرَّغ هنا صراحة،
      // لا اعتمادًا على غلاف نهاية الرد وحده
      invalidateBootstrapCache();
      return sendJson(res, 200, { ok: true, count });
    }
    if (orderMatch && req.method === 'PATCH') {
      if (!user) { fail(res, 401, 'سجّل الدخول أولًا'); return; }
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderMatch[1]));
      if (!order) return fail(res, 404, 'الطلب غير موجود');
      // عامل الشحن يجهّز الطلبية للرفع (المتغير بمعرفه والمنطقة والفرعية
      // وملاحظاتها) فلا يقف زر الرفع عاجزًا، لكنه لا يغيّر حالة التأكيد
      // ولا الاتصالات ولا الأسعار ولا الكمية. التأكيد والمدير كما كانا،
      // والمشاهد لا يعدّل شيئًا.
      if (!can(user, 'confirm')) return fail(res, 403, 'الأدوار حاليًا مدير وعامل تأكيد فقط');
      // v433: تعديلان متزامنان لا يفوز الأخير بصمت؛ من يرسل نسخته
      // القديمة بعد تعديل غيره يأخذ 409 صريحًا ويعيد التحميل.
      if (body.expectedUpdatedAt !== undefined
        && String(body.expectedUpdatedAt || '') !== String(order.updated_at || '')) {
        return fail(res, 409, 'عدّل شخص آخر هذه الطلبية للتو — حدّث الصفحة وراجعها قبل الحفظ');
      }
      if (isConfirmation(user) && !orderWritableByWorker(order, user.id)) return fail(res, 403, 'هذه الطلبية ليست من عملك');
      // v348: سعر المنتج متاح للمدير وعامل التأكيد (على طلبياته) من
      // بوب أب الضغط على السعر؛ الشحن والإجمالي لا يعدّلهما العامل
      // مباشرة، الإجمالي يُحسب هنا من السعر + الشحن المحفوظ.
      if (isConfirmation(user) && ['delevery', 'total'].some((f) => body[f] !== undefined)) {
        return fail(res, 403, 'تعديل الشحن أو الإجمالي للمدير فقط');
      }
      if ((body.price !== undefined || body.quantity !== undefined) && orderCarrierShipment(order.id)) {
        return fail(res, 409, 'هذه الطلبية مرفوعة فعليًا لشركة التوصيل — سعرها وكميتها لا يتغيران');
      }
      for (const field of ['status', 'calls', 'notes', 'order_notes', 'variant', 'wilaya', 'commune', 'subzone_name']) {
        if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') {
          return fail(res, 400, `حقل ${field} يجب أن يكون نصًا`);
        }
      }
      const rawStatus = body.status !== undefined ? String(body.status ?? '').trim() : order.status;
      const status = rawStatus === 'بدون حالة' ? '' : rawStatus;
      if (status.length > 80) return fail(res, 400, 'حالة الطلب طويلة جدًا');
      if (body.status !== undefined && status !== order.status) {
        if (status === UPLOADED_STATUS) {
          return fail(res, 400, '«مرفوعة لشركة التوصيل» لا تُعيَّن يدويًا — ارفع الطلبية فعليًا بزر الرفع');
        }
        if (status !== '' && !PRE_SHIPMENT_STATUSES.includes(status)) {
          return fail(res, 400, 'حالة طلب غير معروفة');
        }
        if (orderCarrierShipment(order.id)) {
          return fail(res, 409, 'هذه الطلبية مرفوعة فعليًا لشركة التوصيل — حالتها لا تتغير يدويًا');
        }
      }
      // «مؤكدة مؤجلة» بلا موعد رفع لا تُحفظ: البوب أب يرسل الموعد مع
      // الحالة، ويُخزن في القاعدة؛ الخروج منها يمسح الموعد.
      let deferredUploadAt = status === CONFIRMED_DEFERRED_STATUS
        ? (body.deferred_upload_at !== undefined
          ? parseDeferredUploadAt(body.deferred_upload_at) : (order.deferred_upload_at || null))
        : null;
      if (status === CONFIRMED_DEFERRED_STATUS && !deferredUploadAt) {
        return fail(res, 400, 'اختر متى تُرفع الطلبية المؤكدة المؤجلة إلى شركة التوصيل');
      }
      // «مؤجلة» غير المؤكدة: بوب أب تاريخ إعادة الاتصال المتفق عليه
      // مع الزبون إلزامي عند تغيير الحالة إليها، ويُخزن في القاعدة.
      let callbackAt = status === 'مؤجلة'
        ? (body.callback_at !== undefined ? parseDeferredUploadAt(body.callback_at) : (order.callback_at || null))
        : null;
      if (status === 'مؤجلة' && !callbackAt) {
        return fail(res, 400, 'اختر تاريخ إعادة الاتصال المتفق عليه مع الزبون');
      }
      const calls = body.calls !== undefined ? String(body.calls ?? '').slice(0, 100) : order.calls;
      const notes = body.notes !== undefined ? String(body.notes ?? '').slice(0, 500) : order.notes;
      const orderNotes = body.order_notes !== undefined ? String(body.order_notes ?? '').slice(0, 2000) : (order.order_notes || '');
      const moneyOk = (v) => typeof v !== 'boolean' && Number.isFinite(Number(v))
        && Number(v) >= 0 && Number(v) <= 100000000;
      if (body.quantity !== undefined && (typeof body.quantity === 'boolean'
        || !Number.isInteger(Number(body.quantity)) || Number(body.quantity) < 1 || Number(body.quantity) > 100000)) {
        return fail(res, 400, 'الكمية يجب أن تكون عددًا صحيحًا 1 على الأقل');
      }
      if (body.total !== undefined && !moneyOk(body.total)) return fail(res, 400, 'السعر يجب أن يكون رقمًا غير سالب');
      if (body.price !== undefined && body.price !== null && !moneyOk(body.price)) return fail(res, 400, 'سعر المنتج يجب أن يكون رقمًا غير سالب');
      if (body.delevery !== undefined && body.delevery !== null && !moneyOk(body.delevery)) return fail(res, 400, 'سعر الشحن يجب أن يكون رقمًا غير سالب');
      for (const field of ['zone_id', 'subzone_id']) {
        if (body[field] !== undefined && body[field] !== null && body[field] !== ''
          && (!Number.isInteger(Number(body[field])) || Number(body[field]) <= 0)) {
          return fail(res, 400, `معرف ${field} غير صالح`);
        }
      }
      const quantity = body.quantity !== undefined ? Number(body.quantity) : order.quantity;
      const variant = body.variant !== undefined ? String(body.variant ?? '').slice(0, 500) : (order.variant || '');
      const delevery = body.delevery !== undefined ? (body.delevery === null ? null : Math.max(0, Number(body.delevery))) : (order.delevery ?? null);
      // الشحن الفعلي المحفوظ: delevery إن وُجد، وإلا ما يفصل total عن
      // سعر المنتج القديم، حتى لا يضيع عند تعديل السعر وحده.
      const oldProductPrice = order.price !== null && order.price !== undefined
        ? Number(order.price)
        : (delevery !== null ? Math.max(0, (Number(order.total) || 0) - delevery) : null);
      const savedShipping = delevery !== null ? delevery
        : (oldProductPrice !== null ? Math.max(0, (Number(order.total) || 0) - oldProductPrice) : 0);
      let price = body.price !== undefined
        ? (body.price === null ? null : Math.round(Math.max(0, Number(body.price)) * 100) / 100)
        : (order.price ?? null);
      // تغيير الكمية وحده: سعر المنتج الجديد يُحسب فورًا بنفس سعر
      // القطعة الحالي (السعر القديم ÷ الكمية القديمة × الجديدة)
      // ويُحفظ مباشرة مع الإجمالي، بلا خطوة ثانية.
      if (body.price === undefined && body.quantity !== undefined
        && quantity !== Number(order.quantity) && Number(order.quantity) > 0
        && oldProductPrice !== null && Number.isFinite(oldProductPrice)) {
        price = Math.round((oldProductPrice / Number(order.quantity)) * quantity * 100) / 100;
      }
      const total = body.total !== undefined ? Math.max(0, Number(body.total))
        : (price !== null ? Math.round((price + savedShipping) * 100) / 100 : order.total);
      const wilaya = body.wilaya !== undefined ? String(body.wilaya ?? '').slice(0, 200) : order.wilaya;
      const commune = body.commune !== undefined ? String(body.commune ?? '').slice(0, 200) : order.commune;
      const subzoneName = body.subzone_name !== undefined ? String(body.subzone_name ?? '').slice(0, 200) : (order.subzone_name || '');
      let zoneId = body.zone_id !== undefined ? (Number(body.zone_id) || null) : order.zone_id;
      let subzoneId = body.subzone_id !== undefined ? (Number(body.subzone_id) || null) : order.subzone_id;
      // تعديل المنطقة من جدول الطلبيات: قائمة أسعار العميل المدعومة فقط.
      // أي منطقة/فرعية خارجها (أو فرعية لا تنتمي لمنطقتها) تُرفض،
      // والأسماء ورسم التوصيل تُؤخذ من القائمة نفسها لا من المتصفح.
      let zoneWilaya = wilaya, zoneCommune = commune, zoneSubzoneName = subzoneName;
      let canonicalZoneId = order.canonical_zone_id || null;
      let canonicalSubzoneId = order.canonical_subzone_id || null;
      let zoneDelevery = delevery, zoneTotal = total;
      if (body.zone_id !== undefined || body.subzone_id !== undefined
        || body.wilaya !== undefined || body.commune !== undefined || body.subzone_name !== undefined) {
        const zoneObj = CUSTOMER_PRICE_ZONES.find((x) => String(x.id) === String(zoneId));
        const subzoneObj = zoneObj?.subzones?.find((x) => String(x.id) === String(subzoneId));
        if (!zoneObj || !subzoneObj) {
          return fail(res, 400, 'اختر منطقة ومنطقة فرعية من قائمة أسعار العميل المدعومة عند شركة التوصيل');
        }
        zoneId = Number(zoneObj.id); subzoneId = Number(subzoneObj.id);
        canonicalZoneId = zoneObj.canonicalId || null;
        canonicalSubzoneId = subzoneObj.canonicalId || null;
        zoneWilaya = String(zoneObj.name).trim();
        zoneCommune = String(subzoneObj.name).trim();
        zoneSubzoneName = String(subzoneObj.name).trim();
        const fee = Number(subzoneObj.fee);
        // رسم الفرعية من قائمة العميل، مع حفظ التوصيل المجاني (0) كما هو
        if (Number.isFinite(fee) && delevery !== 0) {
          zoneDelevery = fee;
          if (price !== null) zoneTotal = price + fee;
        }
      }
      const patchAt = nowIso();
      const confirmTransition = status !== order.status && isConfirmedStatus(status)
        && !isConfirmedStatus(order.status);
      const leavingConfirm = status !== order.status && !isConfirmedStatus(status)
        && isConfirmedStatus(order.status);
      db.exec('BEGIN');
      try {
      db.prepare(`UPDATE orders SET status=?, calls=?, notes=?, order_notes=?, quantity=?, variant=?, price=?, delevery=?, total=?, wilaya=?, commune=?, subzone_name=?, zone_id=?, subzone_id=?, canonical_zone_id=?, canonical_subzone_id=?,
        confirmed_at=CASE WHEN ? THEN COALESCE(confirmed_at, ?) WHEN ? THEN NULL ELSE confirmed_at END,
        confirmed_by_id=CASE WHEN ? THEN NULL ELSE confirmed_by_id END,
        cancelled_at=CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE cancelled_at END,
        manual_uploaded_at=CASE WHEN ? THEN COALESCE(manual_uploaded_at, ?) WHEN ? THEN NULL ELSE manual_uploaded_at END,
        deferred_upload_at=?, callback_at=?,
        hidden_from_table=hidden_from_table,
        updated_at=? WHERE id=?`)
        .run(status, calls, notes, orderNotes, quantity, variant, price, zoneDelevery, zoneTotal, zoneWilaya, zoneCommune, zoneSubzoneName, zoneId, subzoneId, canonicalZoneId, canonicalSubzoneId,
          (confirmTransition || status === CONFIRMED_DEFERRED_STATUS) ? 1 : 0, patchAt, leavingConfirm ? 1 : 0, leavingConfirm ? 1 : 0,
          isCancelledStatus(status) && status !== order.status ? 1 : 0, patchAt,
          !isCancelledStatus(status) ? 1 : 0,
          status === MANUAL_UPLOADED_STATUS && status !== order.status ? 1 : 0, patchAt,
          status !== MANUAL_UPLOADED_STATUS && order.status === MANUAL_UPLOADED_STATUS ? 1 : 0,
          deferredUploadAt, callbackAt,
          patchAt, order.id);
      if (price !== (order.price ?? null) || zoneDelevery !== (order.delevery ?? null) || zoneTotal !== order.total) {
        const money = (p, d, t) => `منتج ${p ?? '—'} + شحن ${d ?? '—'} = ${t ?? '—'}`;
        addEvent(db, order.id, { type: 'price', from: money(order.price, order.delevery, order.total),
          to: money(price, zoneDelevery, zoneTotal), source: 'manual', actor: user });
      }
      if (zoneWilaya !== order.wilaya || zoneCommune !== order.commune || zoneSubzoneName !== (order.subzone_name || '')
        || zoneId !== order.zone_id || subzoneId !== order.subzone_id) {
        addEvent(db, order.id, { type: 'zone',
          from: `${order.wilaya || ''} / ${order.commune || ''} / ${order.subzone_name || ''}`,
          to: `${zoneWilaya || ''} / ${zoneCommune || ''} / ${zoneSubzoneName || ''}`, source: 'manual', actor: user });
      }
      if (quantity !== order.quantity) addEvent(db, order.id, { type: 'quantity', from: String(order.quantity), to: String(quantity), source: 'manual', actor: user });
      if (variant !== (order.variant || '')) addEvent(db, order.id, { type: 'variant', from: order.variant || '', to: variant, source: 'manual', actor: user });
      if (status !== order.status) addEvent(db, order.id, { type: 'status', from: order.status, to: status, source: 'manual', actor: user,
        note: status === CONFIRMED_DEFERRED_STATUS && deferredUploadAt ? `الرفع إلى شركة التوصيل: ${deferredUploadAt}` : status === 'مؤجلة' && callbackAt ? `إعادة الاتصال: ${callbackAt}` : '' });
      else if (status === 'مؤجلة' && callbackAt !== (order.callback_at || null)) {
        addEvent(db, order.id, { type: 'status', from: status, to: status, source: 'manual', actor: user,
          note: `تغيّر موعد إعادة الاتصال: ${callbackAt}` });
      }
      else if (status === CONFIRMED_DEFERRED_STATUS && deferredUploadAt !== (order.deferred_upload_at || null)) {
        addEvent(db, order.id, { type: 'status', from: status, to: status, source: 'manual', actor: user,
          note: `تغيّر موعد الرفع إلى شركة التوصيل: ${deferredUploadAt}` });
      }
      if (calls !== order.calls) addEvent(db, order.id, { type: 'calls', from: order.calls, to: calls, source: 'manual', actor: user });
      if (notes !== order.notes) addEvent(db, order.id, { type: 'notes', from: order.notes, to: notes, source: 'manual', actor: user });
      if (orderNotes !== (order.order_notes || '')) addEvent(db, order.id, { type: 'order_notes', from: order.order_notes || '', to: orderNotes, source: 'manual', actor: user });
      if (status !== order.status) logAudit(user, 'تغيير حالة', 'order', order.id, `${order.status || 'بدون حالة'} ← ${status || 'بدون حالة'}`);
      if (calls !== order.calls) logAudit(user, 'محاولات اتصال', 'order', order.id, `${order.calls || '—'} ← ${calls || '—'}`);
      markWorked(db, order.id, user, status, confirmTransition); scheduleCallback(db,db.prepare('SELECT * FROM orders WHERE id=?').get(order.id),status);
      db.exec('COMMIT');
      } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
      if (whatsappEventForOrderStatus(status)
        && (status !== order.status || calls !== order.calls))
        queueCustomerWhatsApp('contact_unreachable', { orderId: order.id,
          dedupeKey: `contact_unreachable:${order.id}` });
      // v390: تغيير الحالة المفرد بلا إشعار (انظر notifySheetOrders).
      // v436: ملف الهاتف يُعاد حسابه عند الإرفاق أسفلًا ببصمة كاش.
      releaseDbLockTemporarily();
      let sheetWarning;
      try { sheetWarning = await pushOrdersToSheet([{ ...order, status, calls, notes }]); }
      finally { await reacquireDbLock(30000); }
      return sendJson(res, 200, { order: attachPhoneProfiles([db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id)], user)[0], sheetWarning });
    }

    // --- قنوات البيع ---
    if (path === '/api/channels' && req.method === 'GET') {
      if (!need('admin')) return;
      // الرابط يخرج للمدير وحده هنا ليملأ نموذج التعديل، ولا يخرج في bootstrap
      return sendJson(res, 200, { channels: allChannels().map(({ fetch_url_enc, ...c }) => c) });
    }
    if (path === '/api/channels' && req.method === 'POST') {
      if (!need('admin')) return;
      if (typeof body.name !== 'string' || !body.name.trim()) return fail(res, 400, 'أدخل اسم القناة');
      const name = body.name.trim().slice(0, 200);
      const fetchUrl = String(body.fetchUrl || '').trim();
      if (body.startRow !== undefined && (!Number.isInteger(Number(body.startRow))
        || Number(body.startRow) < 2 || Number(body.startRow) > 1000000)) {
        return fail(res, 400, 'صف بداية السحب يجب أن يكون 2 على الأقل');
      }
      const startRow = Math.max(2, Number(body.startRow) || 2);
      try { await assertSafeOutboundUrl(fetchUrl, { label: 'رابط سحب الداتا' }); }
      catch (e) { return fail(res, e.status || 400, e.message); }
      const info = db.prepare(`INSERT INTO sales_channels(name, fetch_url, fetch_url_enc, start_row, active, created_at, updated_at)
        VALUES(?,?,?,?,?,?,?)`).run(name, '', encryptSecret(APP_SECRET, fetchUrl), startRow, 1, nowIso(), nowIso());
      const channel = channelRow(db.prepare('SELECT * FROM sales_channels WHERE id=?').get(Number(info.lastInsertRowid)));
      let sync = null;
      try { sync = await syncChannel(channel, user); } catch (e) { sync = { ok: false, error: e.message }; }
      return sendJson(res, 201, { channel: publicChannel(db.prepare('SELECT * FROM sales_channels WHERE id=?').get(channel.id)), sync });
    }
    if (path === '/api/channels/sync-all' && req.method === 'POST') {
      if (!need('read')) return;
      if (isConfirmation(user) && !body.dueOnly) return fail(res, 403, 'مزامنة قنوات البيع يدويًا للمدير فقط');
      const channelResults = await syncAllChannels(user, { dueOnly: !!body.dueOnly,
        lockHooks: { release: releaseDbLockTemporarily, reacquire: () => reacquireDbLock(30000) } });
      if (channelResults.length && channelResults.every((r) => r.metadataOnly)) metadataOnlyChange = true;
      if (isConfirmation(user)) return sendJson(res, 200, { ok: true, dueOnly: true });
      return sendJson(res, 200, { results: channelResults, channels: publicChannels() });
    }
    const channelMatch = path.match(/^\/api\/channels\/(\d+)(\/sync)?$/);
    if (channelMatch) {
      // الصلاحية قبل كشف وجود القناة من عدمه لأي طلب غير مخوّل
      if (channelMatch[2] && req.method === 'POST') { if (!need('sync')) return; }
      else if (req.method === 'PATCH' || req.method === 'DELETE') { if (!need('admin')) return; }
      else return fail(res, 404, 'مسار غير موجود');
      const channel = channelRow(db.prepare('SELECT * FROM sales_channels WHERE id=?').get(Number(channelMatch[1])));
      if (!channel) return fail(res, 404, 'القناة غير موجودة');
      if (channelMatch[2] && req.method === 'POST') {
        if (!need('sync')) return;
        try {
          const sync = await syncChannel(channel, user);
          return sendJson(res, 200, { ...sync,
            channel: isConfirmation(user) ? null : publicChannel(db.prepare('SELECT * FROM sales_channels WHERE id=?').get(channel.id)) });
        } catch (e) {
          // تعذّر سحب القناة خطأ مصدر لا انهيار خادم: يُقال سببه للعامل
          // ويبقى آخر خطأ محفوظًا على القناة كما في سحب الكل.
          return fail(res, 502, e.message || 'تعذر سحب قناة البيع');
        }
      }
      if (req.method === 'PATCH') {
        if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
          return fail(res, 400, 'أدخل اسم القناة');
        }
        if (body.startRow !== undefined && (!Number.isInteger(Number(body.startRow))
          || Number(body.startRow) < 2 || Number(body.startRow) > 1000000)) {
          return fail(res, 400, 'صف بداية السحب يجب أن يكون 2 على الأقل');
        }
        if (body.active !== undefined && typeof body.active !== 'boolean') {
          return fail(res, 400, 'active يجب أن تكون true أو false');
        }
        if (body.fetchUrl !== undefined && String(body.fetchUrl).trim()) {
          try { await assertSafeOutboundUrl(String(body.fetchUrl).trim(), { label: 'رابط سحب الداتا' }); }
          catch (e) { return fail(res, e.status || 400, e.message); }
        }
        const nextFetchUrl = String(body.fetchUrl ?? channel.fetch_url).trim() || channel.fetch_url;
        // تغيير رابط السحب ربط جديد: أول سحب بعده خط أساس صامت.
        const relinked = nextFetchUrl !== String(channel.fetch_url || '');
        db.prepare(`UPDATE sales_channels SET name=?, fetch_url=?, fetch_url_enc=?, start_row=?, active=?,
            baseline_done=CASE WHEN ? THEN 0 ELSE baseline_done END, updated_at=? WHERE id=?`)
          .run(String(body.name ?? channel.name).trim() || channel.name, '',
            encryptSecret(APP_SECRET, nextFetchUrl),
            Math.max(2, Number(body.startRow ?? channel.start_row) || 2),
            body.active === undefined ? channel.active : (body.active ? 1 : 0),
            relinked ? 1 : 0, nowIso(), channel.id);
        return sendJson(res, 200, { channel: publicChannel(db.prepare('SELECT * FROM sales_channels WHERE id=?').get(channel.id)) });
      }
      if (req.method === 'DELETE') {
        db.prepare('DELETE FROM sales_channels WHERE id=?').run(channel.id);
        return sendJson(res, 200, { ok: true });
      }
    }

    // --- مزامنة واستيراد/تصدير ---
    if (path === '/api/sync/sheet' && req.method === 'POST') {
      if (!need('read')) return;
      if (isConfirmation(user) && !body.dueOnly && !body.instant) return fail(res, 403, 'مزامنة الشيت يدويًا للمدير فقط');
      // مسار سحب واحد حرفيًا: إن وُجدت قنوات بيع نشطة تُسحب هي وحدها،
      // ولا يُسحب الشيت المباشر معها في نفس الضغطة أبدًا (ذلك ما كرّر
      // كل الطلبيات). بلا قنوات نشطة يكون الشيت المباشر هو المسار.
      const activeChannels = allChannels().filter((c) => c.active);
      if (activeChannels.length) {
        // v369: الجلب من Google بلا قفل القاعدة، فلا يقف تحديث
        // البيانات ولا سحب الشركة خلفه، والكتابة تحت القفل كالمعتاد.
        const results = await syncAllChannels(user, {
          dueOnly: !!body.dueOnly && !body.instant,
          lockHooks: { release: releaseDbLockTemporarily, reacquire: () => reacquireDbLock(30000) },
        });
        if (results.length && results.every((r) => r.metadataOnly)) metadataOnlyChange = true;
        if (isConfirmation(user)) return sendJson(res, 200, { ok: true, dueOnly: true, path: 'channels', inserted: results.reduce((a, x) => a + (x.inserted || 0), 0), statusChanged: results.reduce((a, x) => a + (x.statusChanged || 0), 0) });
        if (!results.length) {
          return sendJson(res, 200, { path: 'channels', inserted: 0, updated: 0, statusChanged: 0,
            message: 'جارٍ سحب الشيت الآن، حدّث بعد لحظات' });
        }
        const sum = (k) => results.reduce((a, x) => a + (x[k] || 0), 0);
        const failed = results.filter((x) => !x.ok).length;
        return sendJson(res, 200, { path: 'channels', results,
          inserted: sum('inserted'), updated: 0, statusChanged: sum('statusChanged'),
          duplicateSkipped: sum('duplicateSkipped'), deletedSkipped: sum('deletedSkipped'), testSkipped: sum('testSkipped'),
          message: `مزامنة الشيت: ${sum('inserted')} جديد`
            + (sum('statusChanged') ? `، ${sum('statusChanged')} مؤكدة حُفظت في قاعدة البيانات` : '')
            + (failed ? `، تعذّر سحب ${failed} قناة` : '') });
      }
      // سحب تلقائي مستحق: حسابات مفتوحة كثيرة لا تسحب الشيت المباشر
      // معًا كل مرة؛ مرة كل ~3 دقائق تكفي، واليدوي بلا dueOnly فوري.
      if (body.dueOnly && !body.instant) {
        const lastDirect = Date.parse(getSetting(db, 'directSheetLastSyncAt') || '') || 0;
        if (lastDirect && Date.now() - lastDirect < 60 * 1000) {
          return sendJson(res, 200, { path: 'sheet', skipped: true, reason: 'not-due',
            inserted: 0, updated: 0, statusChanged: 0, duplicateSkipped: 0,
            message: 'سحب الشيت غير مستحق بعد' });
        }
      }
      const cfg = sheetConfig();
      if (!cfg.appsScriptUrl && !cfg.spreadsheetId) return fail(res, 400, 'اضبط رابط Apps Script أو Spreadsheet ID في الإعدادات أولًا');
      if (!cfg.appsScriptUrl && !cfg.sa) return fail(res, 400, 'حساب خدمة Google غير مضبوط (مسار ملف أو GOOGLE_SERVICE_ACCOUNT_JSON)');
      // v369: الجلب الخارجي بلا قفل القاعدة كمسار القنوات حرفيًا
      let rows;
      releaseDbLockTemporarily();
      try {
        rows = cfg.appsScriptUrl
          ? await fetchRowsViaAppsScript(cfg.appsScriptUrl, cfg.appsScriptToken, cfg.sheetName)
          : await readSheetRows(cfg.sa, cfg.spreadsheetId, cfg.sheetName);
      } finally { await reacquireDbLock(30000); }
      const orders = rows.slice(1).map((r, i) => rowToOrder(r, i + 2)).filter((o) => o.date_raw || o.phone);
      const changesBeforeUpsert = totalChanges(db);
      const result = upsertOrders(db, orders, { source: 'sheet', actor: user, insertOnly: true, ...planOrderOpts() });
      if (totalChanges(db) === changesBeforeUpsert) metadataOnlyChange = true;
      // v420: أول سحب لربط الشيت المباشر خط أساس صامت، وبصمة
      // الربط (معرف/رابط/ورقة) تغييرها يعيد خط الأساس. ربط مسحوب
      // قبل هذا الإصلاح خط أساسه منجز فلا يصمت سحبه التالي.
      const directLinkKey = createHash('sha256')
        .update(`${cfg.spreadsheetId || ''}|${cfg.sheetName || ''}|${cfg.appsScriptUrl || ''}`).digest('hex');
      let directBaseline = getSetting(db, 'directSheetBaselineDone') !== directLinkKey;
      if (directBaseline && !getSetting(db, 'directSheetBaselineDone')
        && getSetting(db, 'directSheetLastSyncAt')) directBaseline = false;
      notifySheetOrders(result, 'الشيت', { baseline: directBaseline });
      setSetting(db, 'directSheetBaselineDone', directLinkKey);
      setSetting(db, 'directSheetLastSyncAt', nowIso());
      if (isConfirmation(user)) return sendJson(res, 200, { ok: true, dueOnly: true, path: 'sheet', inserted: result.inserted || 0, statusChanged: result.statusChanged || 0 });
      return sendJson(res, 200, { path: 'sheet', ...result, message: `مزامنة الشيت: ${result.inserted} جديد`
        + (result.statusChanged ? `، ${result.statusChanged} مؤكدة حُفظت في قاعدة البيانات` : '') });
    }
    if (path === '/api/import/csv' && req.method === 'POST') {
      if (!need('sync')) return;
      if (!body.csv || typeof body.csv !== 'string') return fail(res, 400, 'أرسل محتوى CSV');
      if (body.csv.length > 5000000) return fail(res, 413, 'ملف CSV كبير جدًا');
      // استيراد المدير الخارجي كوردود الشيت حرفيًا: بنية الأعمدة
      // نفسها، إدخال مرة واحدة بهوية هاتف+منتج، والموجود لا يُلمس
      // ولا تتغير حالته، وغير المطابق يُرفض ويُبلَّغ. غير المدير
      // يبقى على مسار CSV القديم كما كان (قاعدة المدير فقط).
      if (user.role === 'admin') {
        const { orders, rejected } = parseExternalOrdersCsv(body.csv);
        const result = upsertOrders(db, orders,
          { source: 'csv', actor: user, insertOnly: true, ...planOrderOpts() });
        const rejectedText = rejected.length
          ? `، رُفض ${rejected.length} صف غير مطابق (${rejected.map((x) => `صف ${x.row}: ${x.reason}`).join('؛ ')})`
          : '';
        const deletedText = '';
        return sendJson(res, 200, { ...result, rejected,
          message: `استيراد خارجي: ${result.inserted} جديد، ${result.duplicateSkipped} مكرر هاتف+منتج لم يدخل، الموجود لم يتغير${result.planSkipped ? `، ${result.planSkipped} تجاوز حد طلبيات الباقة الشهري لم يدخل` : ''}${deletedText}${rejectedText}` });
      }
      const orders = csvToOrders(body.csv).filter((o) => o.date_raw || o.phone);
      // قاعدة البيانات مصدر الحقيقة للكل: الاستيراد إدخال أول مرة فقط،
      // فلا يعدّل عاملٌ بملفٍ طلبيات موجودة (له أو لغيره) ولا حالاتها.
      const result = upsertOrders(db, orders, { source: 'csv', actor: user, insertOnly: true, ...planOrderOpts() });
      return sendJson(res, 200, { ...result, message: `استيراد CSV: ${result.inserted} جديد فقط، والموجود لم يتغير${result.planSkipped ? `، ${result.planSkipped} تجاوز حد طلبيات الباقة الشهري لم يدخل` : ''}` });
    }
    // v435 ميلود: تصدير منتجات وحسابات أيضًا، وطلبيات بفلتر/فترة —
    // للمدير فقط، والمحتوى من القاعدة حرفيًا بلا أرقام مخترعة.
    if ((path === '/api/export/products.csv' || path === '/api/export/payouts.csv')
      && req.method === 'GET') {
      if (!need('admin')) return;
      const escCsv = (v) => { let x = String(v ?? '');
        if (/^\s*[=+\-@\t\r]/.test(x)) x = `'${x}`;
        return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
      let head, lines, filename;
      if (path.endsWith('products.csv')) {
        head = ['المنتج', 'المتغير', 'SKU', 'سعر الشراء', 'المخزون'];
        lines = [];
        for (const pr of listCatalog(db)) {
          if (!pr.variants?.length) lines.push([pr.sheet_name, '', '', pr.purchase_price ?? '', '']);
          for (const v of pr.variants || [])
            lines.push([pr.sheet_name, v.name || '', v.sku || '',
              v.effective_purchase_price ?? '', v.stock_qty ?? '']);
        }
        filename = 'products.csv';
      } else {
        const from = url.searchParams.get('from') || '';
        const to = url.searchParams.get('to') || '';
        head = ['التاريخ', 'المبلغ', 'الحالة', 'ملاحظات'];
        lines = allPayouts(false)
          .filter((x) => (!from || String(x.payout_date || '') >= from)
            && (!to || String(x.payout_date || '') <= to))
          .map((x) => [x.payout_date || '', x.amount ?? '', x.status || '', x.notes || '']);
        filename = 'payouts.csv';
      }
      logAudit(user, 'تصدير', filename, '', `تصدير ${lines.length} صفًا`);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Exported-Count': String(lines.length),
        'X-Export-Total-Matched': String(lines.length), 'X-Export-Truncated': '0' });
      return res.end('\uFEFF' + [head.join(','), ...lines.map((l) => l.map(escCsv).join(','))].join('\n'));
    }
    if (path === '/api/export/csv' && (req.method === 'GET' || req.method === 'POST')) {
      if (!need('read')) return;
      // v342: التصدير للمدير فقط؛ عامل التأكيد لا يرى زره ولا يصدّر.
      if (isConfirmation(user)) return fail(res, 403, 'تصدير الطلبات غير متاح لعامل التأكيد');
      if (user.role === 'admin') {
        const filter = req.method === 'POST' && body.filter && typeof body.filter === 'object'
          ? body.filter : null;
        if (filter) {
          // v450: بلا day سليم تسقط الفترة لتاريخ الدخول بتوقيت
          // الجزائر فلا تختفي الطلبية، والاقتطاع عند 10000 يُعلن
          // في الترويسات والتدقيق لا صامتًا أبدًا.
          const matched = allOrders().filter((o) => {
            const orderDay = normalizeStoredDay(o.day) || algiersDayOf(o.created_at);
            return (!filter.status || (o.status || 'بدون حالة') === filter.status
              || (filter.status === 'مؤكدة' && isConfirmedStatus(o.status)))
            && (!filter.product || o.product === filter.product)
            && (!filter.from || (orderDay && orderDay >= filter.from))
            && (!filter.to || (orderDay && orderDay <= filter.to))
            && (filter.includeHidden === true || !o.hidden_from_table);
          });
          const orders = matched.slice(0, 10000);
          const truncated = matched.length > orders.length;
          logAudit(user, 'تصدير', 'orders-filter', '',
            `تصدير ${orders.length} طلبية بالفلتر${truncated ? ` (اقتُطع من ${matched.length} عند حد 10000)` : ''}`);
          res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="orders-filter.csv"',
            'X-Exported-Count': String(orders.length), 'X-Missing-Count': '0',
            'X-Export-Total-Matched': String(matched.length),
            'X-Export-Limit': '10000',
            'X-Export-Truncated': truncated ? '1' : '0' });
          return res.end(ordersToCsv(orders));
        }
        const rawIds = req.method === 'POST'
          ? (Array.isArray(body.ids) ? body.ids : [])
          : String(url.searchParams.get('ids') || '').split(',');
        if (rawIds.length > 1000) return fail(res, 400, 'طلبات محددة كثيرة جدًا (1000 كحد أقصى)');
        const ids = [...new Set(rawIds
          .map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))];
        if (!ids.length) {
          return fail(res, 400, 'حدّد طلبات أولًا: التصدير للمحددة فقط، ولا يُصدَّر الكل دون تحديد');
        }
        const byId = new Map(allOrders().map((o) => [o.id, o]));
        // v434 ميلود: تحديد فيه طلبية حُذفت (من تبويب/عامل آخر) كان
        // يفشل التصدير كله. يُصدَّر الموجود فعلًا ويُعلن العدد الحقيقي
        // والمفقود في الترويسات، والفشل فقط إن لم يوجد أي محدد.
        const missing = ids.filter((id) => !byId.has(id));
        const orders = ids.filter((id) => byId.has(id)).map((id) => byId.get(id));
        if (!orders.length) {
          return fail(res, 400, 'الطلبات المحددة لم تعد موجودة — حدّث الصفحة وحدّد من جديد');
        }
        logAudit(user, 'تصدير', 'orders', orders.map((o) => o.id).join(','), `تصدير ${orders.length} طلبية محددة${missing.length ? ` (تخطي ${missing.length} محذوفة)` : ''}`);
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="orders-selected.csv"',
          'X-Exported-Count': String(orders.length), 'X-Missing-Count': String(missing.length),
          // v452: إعلان الاقتطاع في كل مسارات التصدير التي تقرأها
          // الواجهة، لا مسار الفلتر وحده
          'X-Export-Total-Matched': String(ids.length),
          'X-Export-Limit': '1000', 'X-Export-Truncated': '0' });
        return res.end(ordersToCsv(orders));
      }
      const product = url.searchParams.get('product') || '';
      const orders = allOrders().filter((o) => !product || o.product === product);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="orders.csv"',
        'X-Exported-Count': String(orders.length), 'X-Missing-Count': '0',
        'X-Export-Total-Matched': String(orders.length), 'X-Export-Truncated': '0' });
      return res.end(ordersToCsv(orders));
    }

    // v399: ملخص سجل المناطق الموحّد وشركاته وحالة مطابقة كل شركة؛
    // السجل الكامل في src/canonical-zones.json.
    if (path === '/api/delivery/canonical-zones' && req.method === 'GET') {
      if (!need('read')) return;
      const reg = CANONICAL_ZONES.libya;
      return sendJson(res, 200, { version: CANONICAL_ZONES.version, market: 'LY',
        methodology: CANONICAL_ZONES.methodology, companies: reg.companies,
        zones: reg.zones.length,
        subzones: reg.zones.reduce((a, z) => a + z.subzones.length, 0) });
    }
    if ((path === '/api/delivery/zones' || path === '/api/delivery/subzones') && req.method === 'GET') {
      if (!need('read')) return;
      if (path === '/api/delivery/zones') return sendJson(res, 200, { zones: CUSTOMER_PRICE_ZONES.map((z) => url.searchParams.get('full') === '1'
        ? { id: z.id, name: z.name, canonicalId: z.canonicalId, code: z.code, subzones: (z.subzones || []).map((x) => ({ id: x.id, name: x.name, fee: x.fee, canonicalId: x.canonicalId, code: x.code, averageFee: x.averageFee })) }
        : { id: z.id, name: z.name }) });
      const z = CUSTOMER_PRICE_ZONES.find((x) => String(x.id) === String(url.searchParams.get('zoneId')));
      return sendJson(res, 200, { subzones: (z?.subzones || []).map((x) => ({ id: x.id, name: x.name, fee: x.fee, canonicalId: x.canonicalId, code: x.code, averageFee: x.averageFee })) });
    }
    // --- شركة التوصيل ---
    if (path.startsWith('/api/delivery/') || path.startsWith('/api/delivery-companies/') || path === '/api/company/full-sync' || path === '/api/shipments/refresh' || /\/ship$/.test(path) || path === '/api/orders/ship-bulk') {
      // عامل التأكيد يرى التتبع والشحن وأسعار الشحن، وله صلاحية رفع
      // الطلبية المؤكدة لشركة التوصيل (مفردًا وجماعيًا) بعد تأكيدها،
      // وزر تحديث الشركة الفوري لكل الأدوار؛ خدمات/قوائم الشركة
      // لعامل الشحن وحده، ورد التحديث منقّى لعامل التأكيد بلا مال.
      const confirmationDeliveryRead = isConfirmation(user)
        && path === '/api/delivery/shipment';
      const confirmationShip = isConfirmation(user) && req.method === 'POST'
        && (/^\/api\/orders\/\d+\/ship$/.test(path) || path === '/api/orders/ship-bulk');
      if (path === '/api/delivery/products' || confirmationDeliveryRead || confirmationShip) { if (!need('read')) return; }
      else if (path !== '/api/shipments/refresh' && path !== '/api/company/full-sync' && !need('ship')) return;
      const client = deliveryClient();
      if (path === '/api/delivery/products') {
        const own = visibleOrders(user);
        const products = isConfirmation(user)
          ? [...new Set(own.map((o) => o.product).filter(Boolean))]
          : [...new Set([...listCatalog(db).map((pr) => pr.sheet_name),
            ...db.prepare("SELECT DISTINCT sheet_product_name FROM company_shipments WHERE sheet_product_name <> ''").all().map((r) => r.sheet_product_name)].filter(Boolean))];
        return sendJson(res, 200, { products });
      }
      if (path === '/api/delivery-companies/accuratess/test' && req.method === 'POST') {
        if (!need('admin')) return;
        const current = deliveryCredentials();
        const endpoint = String(body.accuratessEndpoint || getSetting(db, 'accuratessEndpoint', 'https://forsan.lg.accuratess.com:8443/graphql')).trim();
        const username = String(body.accuratessUsername || current.username || '').trim();
        const password = String(body.accuratessPassword || current.password || '').trim();
        if (!/^https:\/\//.test(endpoint)) return fail(res, 400, 'رابط شركة التوصيل يجب أن يبدأ بـ https://');
        if (!username || !password) return fail(res, 400, 'أدخل اسم مستخدم وكلمة مرور شركة التوصيل أولًا');
        if (username.length > 200 || password.length > 500 || endpoint.length > 2000) return fail(res, 400, 'بيانات شركة التوصيل غير صالحة');
        try { await assertSafeOutboundUrl(endpoint, { label: 'رابط شركة التوصيل' }); }
        catch (e) { return fail(res, e.status || 400, e.message); }
        const testClient = new Accuratess({ endpoint, username, password });
        await testClient.login();
        const services = await testClient.services().catch(() => []);
        logAudit(user, 'اختبار ربط شركة التوصيل', 'delivery-company', activeWorkspaceId, 'accuratess');
        return sendJson(res, 200, { ok: true, company: 'accuratess', username,
          services: (services || []).map((x) => ({ id: x.id, name: x.name })) });
      }
      if (path === '/api/delivery/services') { if (!need('admin')) return; return sendJson(res, 200, { services: await client.services() }); }
      if (path === '/api/delivery/dropdowns') { if (!need('admin')) return; return sendJson(res, 200, await client.dropdowns()); }
      // v310/v364: حذف الطلبية من شركة التوصيل فعليًا عبر الزر
      // مباشرة (للمدير فقط). ميلود 2026-12-27: لا رجوع إلى «مؤكدة»
      // أبدًا، وعند محوها من الشركة لا تظهر عنده مجددًا. لذلك:
      // الحذف عند الشركة أولًا بمعرفها الرقمي، وبعد نجاحه (أو ثبوت
      // أنها محذوفة عندها أصلًا) تُحذف الطلبية المرتبطة نهائيًا من
      // KORVEX بشواهد تمنع عودتها من الشيت، وشاهد بكود الشحنة يمنع
      // عودتها بالمزامنة. إن رفضت الشركة الحذف وهي موجودة عندها،
      // لا يُحذف شيء محليًا ولا يُخترع نجاح. لقطات الدفع لا تُمس.
      if (path === '/api/delivery/shipment/delete' && req.method === 'POST') {
        if (!need('admin')) return; // v342: حذف من الشركة للمدير فقط
        const code = String(body.code || '').trim();
        if (!code || code.length > 64) return fail(res, 400, 'أدخل كود الشحنة الصحيح');
        const localCompany = db.prepare(
          'SELECT code, ref_number, raw_json FROM company_shipments WHERE code=?').get(code);
        const localShipment = db.prepare(
          'SELECT code, ref_number, raw_json FROM shipments WHERE code=?').get(code);
        const localExists = !!(localCompany || localShipment);
        // NOT AUTHORIZED ليست «محذوفة»: هي رفض صلاحية والشحنة قد
        // تكون حية عند الشركة. المحذوفة أصلًا تُثبتها not found وحدها.
        const goneAtCarrier = (e) => /not found|غير موجود|does not exist/i
          .test(String(e?.message || ''));
        const unauthorizedAtCarrier = (e) => /not authorized|unauthorized|غير مصرح|forbidden/i
          .test(String(e?.message || ''));
        // المعرف الرقمي عند الشركة: من الجلب الخفيف، وإلا من raw_json
        // المحفوظ عند المزامنة/الرفع، حتى يُرسل الحذف فعليًا حتى لو
        // رجعت التفاصيل الكاملة NOT AUTHORIZED لحقل غير مصرح به.
        const localCompanyId = () => {
          for (const row of [localCompany, localShipment]) {
            try {
              const id = Number(JSON.parse(row?.raw_json || '{}')?.id);
              if (Number.isInteger(id) && id > 0) return id;
            } catch { /* raw_json غير صالح */ }
          }
          return 0;
        };
        const finishDeleted = (linkedOrder, alreadyDeleted) => {
          const orderId = linkedOrder?.id || null;
          try {
            db.exec(`CREATE TABLE IF NOT EXISTS deleted_company_shipments (
              code TEXT PRIMARY KEY, deleted_by TEXT NOT NULL DEFAULT '',
              deleted_at TEXT NOT NULL)`);
            db.prepare(`INSERT INTO deleted_company_shipments(code, deleted_by, deleted_at)
              VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET
              deleted_by=excluded.deleted_by, deleted_at=excluded.deleted_at`)
              .run(code, user?.username || '', nowIso());
          } catch { /* الشاهد حماية إضافية، الحذف نفسه تم عند الشركة */ }
          // كل أكواد الطلبية المرتبطة تُمحى بشواهدها، لا كود واحد
          // يترك شحنة ثانية حية تعود بالمزامنة بعد حذف الطلبية.
          const allCodes = new Set([code]);
          if (orderId) {
            for (const r of db.prepare('SELECT code FROM shipments WHERE order_id=?').all(orderId))
              if (r.code) allCodes.add(r.code);
            for (const r of db.prepare('SELECT code FROM company_shipments WHERE ref_number=?').all(`ORD-${orderId}`))
              if (r.code) allCodes.add(r.code);
          }
          for (const c of allCodes) {
            try { db.prepare(`INSERT INTO deleted_company_shipments(code, deleted_by, deleted_at)
              VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET deleted_by=excluded.deleted_by,
              deleted_at=excluded.deleted_at`).run(c, user?.username || '', nowIso()); } catch { /* */ }
            db.prepare('DELETE FROM company_shipments WHERE code=?').run(c);
            db.prepare('DELETE FROM shipments WHERE code=?').run(c);
            try { db.prepare('DELETE FROM company_shipment_history WHERE code=?').run(c); } catch { /* */ }
            // لقطة دفع معلقة تبقى: حذف الشحنة لا يمحو مالًا بانتظار المقاصة.
            try { db.prepare('DELETE FROM company_webhook_notes WHERE code=?').run(c); } catch { /* */ }
          }
          let orderDeleted = false;
          if (orderId) {
            try { db.prepare('DELETE FROM shipment_attempts WHERE order_id=?').run(orderId); } catch { /* جدول اختياري */ }
            // حذف نهائي بشواهد dedupe/هاتف+منتج: لا رجوع مؤكدة،
            // ولا عودة من سحب الشيت، ولقطة الدفع تبقى منفصلة الرابط.
            orderDeleted = deleteOrders(db, [orderId], user) > 0;
          }
          logAudit(user, 'حذف من شركة التوصيل', 'shipment', code,
            alreadyDeleted
              ? `الشحنة ${code} محذوفة عند شركة التوصيل أصلًا، حُذفت من KORVEX نهائيًا${orderId ? ` مع الطلبية #${orderId}` : ''} ولن تظهر مجددًا`
              : `حُذفت الشحنة ${code} من شركة التوصيل مباشرة وحُذفت من KORVEX نهائيًا${orderId ? ` مع الطلبية #${orderId}` : ''} ولن تظهر مجددًا`);
          return sendJson(res, 200, { ok: true, code, orderId, alreadyDeleted,
            orderDeleted, orderStatus: null,
            message: alreadyDeleted
              ? `الشحنة ${code} محذوفة عند شركة التوصيل أصلًا، وحُذفت الآن من KORVEX نهائيًا${orderId ? ` مع الطلبية #${orderId}` : ''} ولن تظهر مجددًا`
              : `حُذفت الشحنة ${code} من شركة التوصيل مباشرة، وحُذفت من KORVEX نهائيًا${orderId ? ` مع الطلبية #${orderId}` : ''} ولن تظهر مجددًا` });
        };
        // v433: شحنة المعيار تُحذف عند المعيار نفسها، لا عبر الفرسان
        if (isAlmayarShipmentRow(localCompany) || isAlmayarShipmentRow(localShipment)) {
          const refId = Number(/^ORD-([1-9]\d*)$/.exec(String(
            localCompany?.ref_number || localShipment?.ref_number || ''))?.[1] || 0) || null;
          const localOid = db.prepare('SELECT order_id FROM shipments WHERE code=?').get(code)?.order_id || null;
          const linked = (localOid || refId)
            ? db.prepare('SELECT * FROM orders WHERE id=?').get(localOid || refId) || null : null;
          const r = await deleteAlmayarShipment(code);
          return finishDeleted(linked, !!r.alreadyDeleted);
        }
        // جلب خفيف أولًا: المعرف وقابلية الحذف فقط
        let basic = null, basicError = null;
        try { basic = await client.shipmentBasic(code); }
        catch (e) { basicError = e; }
        // v436: NOT AUTHORIZED من الجلب الخفيف لا توقف الحذف إن كان
        // المعرف الرقمي محفوظًا محليًا؛ يُرسل deleteShipment به مباشرة.
        if (basicError && !goneAtCarrier(basicError) && !unauthorizedAtCarrier(basicError)) throw basicError;
        if (!basic && !basicError && !localExists)
          return fail(res, 404, `الشحنة ${code} غير موجودة عند شركة التوصيل`);
        // ربط الحذف بالكود المحلي أو مرجع ORD وحدهما: هاتف+منتج
        // وحده لا يثبت أن هذه الشحنة لهذه الطلبية فلا يحذفها.
        const localOrderId = db.prepare('SELECT order_id FROM shipments WHERE code=?').get(code)?.order_id || null;
        const refOrderId = Number(/^ORD-([1-9]\d*)$/.exec(String(
          basic?.refNumber || localCompany?.ref_number || localShipment?.ref_number || ''))?.[1] || 0) || null;
        const linkedOrder = (localOrderId && refOrderId && Number(localOrderId) !== refOrderId)
          ? null
          : (localOrderId || refOrderId)
            ? db.prepare('SELECT * FROM orders WHERE id=?').get(localOrderId || refOrderId) || null
            : null;
        if (basic?.deletable === false) {
          return fail(res, 400,
            `شركة التوصيل لا تسمح بحذف الشحنة ${code} في حالتها الحالية (${basic.status?.name || basic.status?.code || 'غير معروفة'})`);
        }
        const companyId = Number(basic?.id) || localCompanyId();
        if (!companyId) {
          if (basicError && unauthorizedAtCarrier(basicError))
            return fail(res, 403, `شركة التوصيل رفضت الوصول للشحنة ${code} (NOT AUTHORIZED) فلم يُحذف شيء عندك — صلاحية الحساب عند الشركة ناقصة`);
          // لا معرف ولا وجود عند الشركة: محذوفة عندها أصلًا
          if (localExists) return finishDeleted(linkedOrder, true);
          return fail(res, 404, `الشحنة ${code} غير موجودة عند شركة التوصيل`);
        }
        // الحذف الفعلي عند الشركة عبر الزر مباشرة
        let deleted = false;
        try { deleted = await client.deleteShipment(companyId); }
        catch (e) {
          if (!goneAtCarrier(e) && !unauthorizedAtCarrier(e)) throw e;
          // NOT AUTHORIZED من الحذف نفسه: إن بقيت ظاهرة عند الشركة
          // بالجلب الخفيف فهي موجودة والحساب بلا صلاحية حذف — لا
          // حذف محلي ولا نجاح مخترع. وإن لم تعد ظاهرة فهي محذوفة
          // عندها أصلًا وتُمحى عندنا نهائيًا.
          let stillThere = null, stillError = null;
          try { stillThere = await client.shipmentBasic(code); } catch (err) { stillError = err; }
          if (stillThere || (stillError && !goneAtCarrier(stillError))) return fail(res, 403,
            `شركة التوصيل رفضت حذف الشحنة ${code} من المنصة (NOT AUTHORIZED) وهي ما تزال موجودة عندها، فلم يُحذف شيء عندك. صلاحية الحذف ناقصة في حساب الشركة`);
          if (localExists) return finishDeleted(linkedOrder, true);
          throw e;
        }
        if (!deleted) {
          let stillThere = null, stillError = null;
          try { stillThere = await client.shipmentBasic(code); } catch (err) { stillError = err; }
          if (!stillThere && (!stillError || goneAtCarrier(stillError)) && localExists)
            return finishDeleted(linkedOrder, true);
          return fail(res, 502, `رفضت شركة التوصيل حذف الشحنة ${code}`);
        }
        return finishDeleted(linkedOrder, false);
      }
      if (path === '/api/delivery/shipment') {
        const code = String(url.searchParams.get('code') || '').trim();
        if (!code || code.length > 64) return fail(res, 400, 'أدخل كود الشحنة الصحيح');
        const detail = await client.shipmentFullDetail(code);
        if (isConfirmation(user)) {
          const linkedOrder = resolveShipmentOrder(code, {
            refNumber: detail?.refNumber, recipientMobile: detail?.recipientMobile });
          if (!linkedOrder || !orderBelongsToWorker(linkedOrder, user.id))
            return fail(res, 403, 'هذه الشحنة ليست من عملك');
        }
        saveCompanyShipmentFullDetail(code, detail);
        const notes = courierNotesOf(detail);
        if (notes.courier) detail.notes = notes.courier;
        if (notes.admin) detail.adminNotes = notes.admin;
        const linked = enrichCompanyShipments(listCatalog(db), [{
          code, ref_number: detail?.refNumber || '', description: detail?.description || '',
          sku: extractShipmentSkus(detail)[0] || '', raw_json: JSON.stringify(detail || {}),
        }], ordersForLink())[0];
        if (linked.sku) {
          for (const table of ['company_shipments', 'shipments']) {
            db.prepare(`UPDATE ${table} SET sku=? WHERE code=?
              AND TRIM(COALESCE(sku,'')) = ''`).run(linked.sku, code);
          }
        }
        const storedCompany = db.prepare('SELECT company_notes, company_admin_notes, cancellation_reason_id FROM company_shipments WHERE code = ?').get(code) || {};
        const fullDetail = { ...detail,
          notes: detail.notes || storedCompany.company_notes || '',
          adminNotes: detail.adminNotes || storedCompany.company_admin_notes || '',
          cancellationReasonId: storedCompany.cancellation_reason_id ?? null,
          sku: linked.sku || '', variant_name: linked.variant_name || '', variant_sku: linked.variant_sku || '', variant_partial: linked.variant_partial || '', sheet_product_name: linked.sheet_product_name || '' };
        return sendJson(res, 200, { shipment: isConfirmation(user)
          ? confirmationShipmentDetail(fullDetail) : fullDetail });
      }
      if (path === '/api/delivery/zones' || path === '/api/delivery/subzones') {
        // داتا ثابتة داخل المشروع لتفادي GET من شركة التوصيل في كل مرة
        if (path === '/api/delivery/zones') return sendJson(res, 200, { zones: CUSTOMER_PRICE_ZONES.map((z) => ({ id: z.id, name: z.name, canonicalId: z.canonicalId, code: z.code })) });
        const z = CUSTOMER_PRICE_ZONES.find((x) => String(x.id) === String(url.searchParams.get('zoneId')));
        return sendJson(res, 200, { subzones: (z?.subzones || []).map((x) => ({ id: x.id, name: x.name, fee: x.fee, canonicalId: x.canonicalId, code: x.code, averageFee: x.averageFee })) });
      }
      if (path === '/api/delivery/fees' && req.method === 'POST') {
        if (isConfirmation(user)) return fail(res, 403, 'أسعار الشحن للمدير فقط');
        for (const field of ['recipientZoneId', 'recipientSubzoneId', 'serviceId', 'senderZoneId', 'senderSubzoneId']) {
          if (body[field] !== undefined && body[field] !== null && body[field] !== ''
            && (!Number.isInteger(Number(body[field])) || Number(body[field]) <= 0)) {
            return fail(res, 400, `معرف ${field} غير صالح`);
          }
        }
        for (const field of ['weight', 'price']) {
          if (body[field] !== undefined && body[field] !== null && body[field] !== ''
            && (typeof body[field] === 'boolean' || !Number.isFinite(Number(body[field]))
              || Number(body[field]) < 0 || Number(body[field]) > 100000000)) {
            return fail(res, 400, `قيمة ${field} غير صالحة`);
          }
        }
        if (!Number(body.recipientZoneId) || !Number(body.recipientSubzoneId)) return fail(res, 400, 'اختر المنطقة والمنطقة الفرعية أولًا');
        const fees = await client.fees({
          ...body,
          senderZoneId: body.senderZoneId || getSetting(db, 'senderZoneId') || 1,
          senderSubzoneId: body.senderSubzoneId || getSetting(db, 'senderSubzoneId') || 1,
        });
        const fee = (fees?.delivery || 0) + (fees?.weight || 0) + (fees?.collection || 0);
        // أسعار الشحن وحدها لعامل التأكيد، بلا محصّل من الزبون
        if (isConfirmation(user)) return sendJson(res, 200, {
          fees: pickFields(fees || {}, ['delivery', 'weight', 'collection', 'post', 'tax', 'return']),
          shippingFee: fee });
        return sendJson(res, 200, { fees, shippingFee: fee, collectedTotal: (Number(body.price) || 0) + fee });
      }
      const shipMatch = path.match(/^\/api\/orders\/(\d+)\/ship$/);
      if (shipMatch && req.method === 'POST') {
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(shipMatch[1]));
        if (!order) return fail(res, 404, 'الطلب غير موجود');
        if (isConfirmation(user) && !orderWritableByWorker(order, user.id)) return fail(res, 403, 'هذه الطلبية ليست من عملك');
        const shipment = await shipOrder(order, body, user, { release: releaseDbLockTemporarily, reacquire: () => reacquireDbLock(30000) });
        // نجاح الرفع لا يتحول «خطأ داخلي» بسبب تحديث جانبي بعده.
        try { markWorked(db, order.id, user, 'مؤكدة'); }
        catch (e) { console.warn('تعذر تحديث جانبي بعد رفع ناجح:', e.message); }
        logAudit(user, 'رفع لشركة التوصيل', 'order', order.id, `كود الشحنة ${shipment.code || ''}`);
        // رد الرفع لعامل التأكيد بلا سعر ولا رسوم ولا raw_json: كود
        // الشحنة وحالتها ومتغيرها فقط، فلا يتسرب مال الشركة إليه.
        return sendJson(res, 201, { shipment: isConfirmation(user)
          ? confirmationShipment(shipment) : shipment });
      }
      if (path === '/api/orders/ship-bulk' && req.method === 'POST') {
        if (!Array.isArray(body.orderIds) || !body.orderIds.length) return fail(res, 400, 'لم تُحدد طلبات للرفع');
        if (body.orderIds.length > 500) return fail(res, 400, 'طلبات رفع كثيرة جدًا (500 كحد أقصى)');
        const results = [];
        for (const id of [...new Set(body.orderIds.map(Number).filter(Boolean))]) {
          const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
          try {
            if (!order) throw new Error('الطلب غير موجود');
            if (isConfirmation(user) && !orderWritableByWorker(order, user.id)) throw new Error('هذه الطلبية ليست من عملك');
            const perOrder = body.orderZones && typeof body.orderZones === 'object'
              && !Array.isArray(body.orderZones)
              && body.orderZones[id] && typeof body.orderZones[id] === 'object'
              ? body.orderZones[id] : {};
            const shipment = await shipOrder(order,
              { ...body, ...perOrder, orderZones: undefined }, user,
              { release: releaseDbLockTemporarily, reacquire: () => reacquireDbLock(30000) });
            try { markWorked(db, order.id, user, 'مؤكدة'); } catch { /* جانبي */ }
            results.push({ orderId: id, ok: true, code: shipment.code });
          } catch (e) {
            if (e.alreadyUploaded) {
              // v451: مرفوعة فعلًا = نجاح متحقق بعلامة، لا فشل كاذب
              results.push({ orderId: id, ok: true, alreadyUploaded: true, code: e.code || '' });
              continue;
            }
            if (!e.status || e.status >= 500 && e.status !== 502) console.error(`خطأ رفع جماعي للطلب ${id}:`, e);
            results.push({ orderId: id, ok: false,
              error: (!e.status || e.status === 500)
                ? 'حدث خطأ داخلي في الخادم، حاول مجددًا بعد لحظات' : e.message });
          }
        }
        return sendJson(res, 200, { results });
      }
      if (path === '/api/company/full-sync' && req.method === 'GET') {
        if (!need('admin')) return;
        return sendJson(res, 200, { run: companyFullSyncProgress(Number(url.searchParams.get('runId')) || null) });
      }
      if (path === '/api/company/full-sync' && req.method === 'POST') {
        if (!need('admin')) return;
        const result = await runCompanyFullSyncBatch(user, {
          restart: !!body.restart, batchSize: body.batchSize });
        if (result.skipped && result.reason === 'not-configured') {
          return fail(res, 400, 'شركة التوصيل غير مربوطة بعد');
        }
        refreshPhoneProfiles(db);
        if (result.run?.complete && result.run.status === 'completed') {
          logAudit(user, 'سحب كل بيانات شركة التوصيل', 'company', result.run.id,
            `${result.run.listed} شحنة من ${result.run.pages} صفحة، تفاصيل ${result.run.done}، هيستوري ${result.run.history_entries}، أخطاء ${result.run.errors}`);
        }
        return sendJson(res, 200, result);
      }
      if (path === '/api/shipments/refresh' && req.method === 'POST') {
        // تحديث شركة التوصيل الفوري لكل الأدوار، عامل التأكيد أيضًا،
        // والجلب المستحق مرة كل 5 دقائق من دورة الواجهة الصامتة.
        const dueOnly = !!body.dueOnly && !body.instant;
        if (!need('read')) return;
        if (isConfirmation(user) && !dueOnly && !body.instant) return fail(res, 403, 'جلب بيانات شركة التوصيل يدويًا للمدير فقط');
        const result = await syncCompanyShipments(user, { dueOnly,
          lockHooks: { release: releaseDbLockTemporarily, reacquire: () => reacquireDbLock(30000) } });
        // v433: تحديث الشحنات يشمل المعيار أيضًا إن مربوطة
        try { result.almayar = await syncAlmayarShipments(); }
        catch (e) { result.almayar = { error: e.message }; }
        if (!result.changed && !result.imported && !result.almayar?.changed) metadataOnlyChange = true;
        refreshPhoneProfiles(db);
        // السحب المكتشف أثناء التحديث مالٌ: يخرج للمدير وحده، لا لعامل التأكيد
        const { detectedPayout, ...safeResult } = result;
        const ownShipments = shipmentsForUser(user, visibleShipments(user, allShipments(), visibleOrders(user)));
        if (isConfirmation(user)) return sendJson(res, 200, { ok: true, dueOnly, skipped: !!result.skipped, shipments: ownShipments });
        return sendJson(res, 200, { ...safeResult,
          ...(user.role === 'admin' ? { detectedPayout } : {}),
          shipments: ownShipments });
      }
    }

    // --- حضور العمال لايف: نبضة من المتصفح كل 15 ثانية ---
    if (path === '/api/presence' && req.method === 'POST') {
      if (!need('read')) return;
      touchPresence(user.id, true);
      // v471: بصمة جدول الإشعارات كله لا عدد صاحب النبضة وحده؛
      // تحديث صف مجموعة بنفس العدد، أو إنشاء نسخة العامل أثناء
      // نبضة المدير، كان يمر بلا حفظ دائم فيمحوه استرجاع نسخة
      // أخرى ويعود الإشعار بعد قراءته.
      const notifSig = () => { try { const r = db.prepare(`SELECT COUNT(*) n,
        COALESCE(MAX(id),0) mx, COALESCE(SUM(id),0) sm,
        COALESCE(SUM(LENGTH(title)+LENGTH(body)+LENGTH(member_keys)),0) ln,
        COALESCE(MAX(created_at),'') latest FROM notifications`).get();
        return `${r.n}|${r.mx}|${r.sm}|${r.ln}|${r.latest}`; } catch { return ''; } };
      const notifSigBeforePresence = notifSig();
      // النبضة كل 15 ثانية تحمل الإشعارات نفسها بعد تقييم المراقبة:
      // بلا هذا كان البانر والجرس ينتظران تحديث Bootstrap بعد دقائق
      // رغم أن الفقاعات تصل مع النبضة فورًا.
      const presenceWorkMonitor = workMonitorState(user);
      // v434: إشعار أنشأته النبضة يجب أن يُحفظ دائمًا ويُرفع إصداره،
      // وإلا محته استعادة نسخة أخرى وأُعيد إنشاؤه فيظهر مقروءًا عائدًا.
      if (notifSig() !== notifSigBeforePresence) presenceDurableChange = true;
      return sendJson(res, 200, { ok: true, serverNow: Date.now(), version: 494,
        // v420: النبضة تحمل إصدار البيانات وهوية الجلسة؛ الواجهة تجلب
        // Ba(true) عند تغيّر الإصدار فتصل تحديثات الطرف الآخر خلال ~15ث.
        dbVersion: getDbVersionSafe(),
        identity: `${activeWorkspaceId}:${String(user.username || '').trim().toLowerCase()}`,
        forceRefresh: forceRefreshSignal(), workMonitor: presenceWorkMonitor,
        notifications: listNotifications(db, user, 50), notificationsTotal: countNotifications(db, user), callbacksDue: dueCallbacks(db, user) });
    }

    // --- أرباح العامل وإعادة الإسناد ---
    const earningsRangeError = () => {
      const from = String(url.searchParams.get('from') || '');
      const to = String(url.searchParams.get('to') || '');
      if ((from && !validDateOnly(from)) || (to && !validDateOnly(to))) return 'تاريخا فترة الأرباح غير صالحين';
      if (from && to && from > to) return 'بداية فترة الأرباح بعد نهايتها';
      return '';
    };
    if (path === '/api/workers/me/earnings' && req.method === 'GET') {
      // أرباحي مخفية عن العمال مؤقتًا (Coming Soon): لا أرقام تخرج للعامل
      // حتى من الخادم. المدير وحده يرى أرباح العامل من بطاقته.
      if (!need('read')) return;
      return fail(res, 403, 'Coming Soon');
    }
    const workerEarningsMatch = path.match(/^\/api\/workers\/(\d+)\/earnings$/);
    if (workerEarningsMatch && req.method === 'GET') {
      if (!need('admin')) return;
      const rangeError = earningsRangeError();
      if (rangeError) return fail(res, 400, rangeError);
      const e = workerEarnings(db, Number(workerEarningsMatch[1]),
        String(url.searchParams.get('from') || ''), String(url.searchParams.get('to') || ''));
      if (!e || e.user.role !== 'confirmation') return fail(res, 404, 'عامل التأكيد غير موجود');
      return sendJson(res, 200, { earnings: e });
    }
    const workerResetMatch = path.match(/^\/api\/workers\/(\d+)\/reset-account$/);
    if (workerResetMatch && req.method === 'POST') {
      if (!need('admin')) return;
      const reset = resetWorkerAccount(db, Number(workerResetMatch[1]), user);
      if (!reset) return fail(res, 404, 'عامل التأكيد غير موجود');
      logAudit(user, 'إعادة تعيين حساب عامل تأكيد', 'user', reset.userId,
        `${reset.userName} (${reset.userCode}) — الحساب من جديد من ${reset.resetAt} دون حذف أي طلبية أو عملية أو مفاهمة`);
      return sendJson(res, 200, { reset, earnings: workerEarnings(db, reset.userId) });
    }
    const assignMatch = path.match(/^\/api\/orders\/(\d+)\/assign$/);
    if (assignMatch && req.method === 'POST') {
      if (!need('admin')) return; // v342: تغيير الإسناد للمدير فقط
      const order = db.prepare('SELECT * FROM orders WHERE id=?').get(Number(assignMatch[1]));
      if (!order) return fail(res, 404, 'الطلب غير موجود');
      if (body.workerId !== undefined && body.workerId !== null && body.workerId !== ''
        && (!Number.isInteger(Number(body.workerId)) || Number(body.workerId) <= 0)) {
        return fail(res, 400, 'معرف عامل التأكيد غير صالح');
      }
      const workerId = body.workerId ? Number(body.workerId) : null;
      if (workerId) {
        const w = db.prepare("SELECT id FROM users WHERE id=? AND role='confirmation' AND active=1 AND (workspace_id IS NULL OR workspace_id=1)").get(workerId);
        if (!w) return fail(res, 400, 'عامل التأكيد غير موجود أو موقوف');
      }
      db.prepare('UPDATE orders SET assigned_to_id=?, assigned_at=?, assignment_source=? WHERE id=?')
        .run(workerId, workerId ? nowIso() : null, workerId ? 'manual' : '', order.id);
      if (!workerId) assignUnassignedOrders(db);
      const assignedPerson = workerId ? publicPerson(db.prepare('SELECT id,username,full_name,person_code,worker_code FROM users WHERE id=?').get(workerId)) : null;
      const finalOrder = db.prepare('SELECT * FROM orders WHERE id=?').get(order.id);
      const finalPerson = finalOrder.assigned_to_id
        ? publicPerson(db.prepare('SELECT id,username,full_name,person_code,worker_code FROM users WHERE id=?').get(finalOrder.assigned_to_id)) : null;
      if (Number(order.assigned_to_id || 0) !== Number(finalOrder.assigned_to_id || 0)) {
        addEvent(db, order.id, { type: 'assignment', from: order.assigned_to_id ? String(order.assigned_to_id) : '',
          to: finalPerson ? `${finalPerson.displayName} (${finalPerson.personCode})` : '', source: 'manual', actor: user });
      }
      logAudit(user, 'إعادة إسناد طلبية', 'order', order.id, assignedPerson ? `إلى ${assignedPerson.displayName} (${assignedPerson.personCode})` : 'إلغاء الإسناد');
      return sendJson(res, 200, { order: db.prepare('SELECT * FROM orders WHERE id=?').get(order.id) });
    }

    // --- الأعضاء ---
    if (path === '/api/users' && req.method === 'GET') {
      if (!need('admin')) return;
      const now = Date.now();
      ensurePersonCodes(db); assignUnassignedOrders(db);
      const users = db.prepare('SELECT id, username, full_name, person_code, role, original_role, active, created_at, last_seen_at, worker_code, product_assignment_enabled, assigned_product, assigned_products, daily_cap FROM users WHERE workspace_id IS NULL OR workspace_id=1 ORDER BY id').all()
        .map((u) => {
          const lastMs = Math.max(presenceSeen.get(`${activeWorkspaceId}:${u.id}`) || 0,
            u.last_seen_at ? Date.parse(u.last_seen_at) || 0 : 0);
          return { ...publicPerson(u), last_seen_at: lastMs ? new Date(lastMs).toISOString() : null,
            online: !!u.active && lastMs > 0 && now - lastMs <= 60000,
            seconds_ago: lastMs ? Math.max(0, Math.round((now - lastMs) / 1000)) : null };
        });
      // قائمة منتجات خانة العامل هي قائمة تاب المنتجات حرفيًا،
      // فأي إضافة/تعديل/حذف هناك ينعكس فيها مباشرة.
      const products = listCatalog(db).map((x)=>x.sheet_name).filter(Boolean);
        const enriched = users.map((u) => u.role === 'confirmation'
          ? { ...u, earnings: workerEarnings(db, u.id) } : u);
        return sendJson(res, 200, { users: enriched, products, serverNow: now });
    }
    if (path === '/api/users' && req.method === 'POST') {
      if (!need('admin')) return;
      if (body.role === 'confirmation') {
        const block = planLimitBlock('workers');
        if (block) return fail(res, 403, block);
      }
      const { username, password, role } = body;
      const newUsernameError = usernameError(username);
      if (newUsernameError) return fail(res, 400, newUsernameError);
      if (typeof body.fullName !== 'string') return fail(res, 400, 'أدخل الاسم الكامل');
      const newNameError = fullNameError(body.fullName, true);
      if (newNameError) return fail(res, 400, newNameError);
      const userPwError = passwordPolicyError(password, username);
      if (userPwError) return fail(res, 400, userPwError);
      if (!ROLES.includes(role)) return fail(res, 400, 'دور غير معروف');
      if (mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?)').get(String(username).trim()))
        return fail(res, 409, 'اسم المستخدم موجود مسبقًا');
      try {
        const info = db.prepare('INSERT INTO users(username, full_name, password_hash, role, original_role, active, created_at, password_must_change) VALUES(?,?,?,?,?,?,?,1)')
          .run(String(username).trim(), cleanFullName(body.fullName), hashPassword(password), role, role, 1, nowIso());
        const newId = Number(info.lastInsertRowid); ensurePersonCodes(db); assignUnassignedOrders(db);
        logAudit(user, 'إضافة عضو', 'user', newId, `${cleanFullName(body.fullName)} · ${role}`);
        return sendJson(res, 201, { user: publicPerson(db.prepare('SELECT id,username,full_name,person_code,role,active,worker_code FROM users WHERE id=?').get(newId)) });
      } catch { return fail(res, 409, 'اسم المستخدم موجود مسبقًا'); }
    }
    const userMatch = path.match(/^\/api\/users\/(\d+)$/);
    if (userMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
      if (!need('admin')) return;
      const target = db.prepare('SELECT * FROM users WHERE id = ? AND (workspace_id IS NULL OR workspace_id=1)').get(Number(userMatch[1]));
      if (!target) return fail(res, 404, 'العضو غير موجود');
      const adminCount = db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin' AND active=1 AND (workspace_id IS NULL OR workspace_id=1)").get().c;
      const targetOriginalAdmin = (target.original_role || target.role) === 'admin';
      if (req.method === 'DELETE') {
        if (target.id === user.id) return fail(res, 400, 'لا يمكنك حذف نفسك');
        if (targetOriginalAdmin) return fail(res, 403, 'لا يمكن إزالة مدير أصلي');
        if (target.role === 'admin' && adminCount <= 1) return fail(res, 400, 'لا يمكن حذف آخر مدير');
        const redistribution = target.role === 'confirmation'
          ? redistributeWorkerOrders(db, target.id) : null;
        revokeUserSessions(db, target.id);
        if (activeWorkspaceId > 1) {
          const reg = mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id=?').get(target.username, activeWorkspaceId);
          if (reg) { revokeUserSessions(mainDb, reg.id); mainDb.prepare('DELETE FROM users WHERE id=?').run(reg.id); }
        }
        for (const [t, col] of [['notifications','user_id'],['worker_compensation','user_id']])
          try { db.prepare(`DELETE FROM ${t} WHERE ${col}=?`).run(target.id); } catch { /* */ }
        try { db.prepare('UPDATE crm_tasks SET assignee_id=NULL WHERE assignee_id=?').run(target.id); } catch { /* */ }
        try { db.prepare('UPDATE callback_reminders SET assignee_id=NULL WHERE assignee_id=?').run(target.id); } catch { /* */ }
        presenceSeen.delete(`${activeWorkspaceId}:${target.id}`);
        db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
        assignUnassignedOrders(db);
        logAudit(user, 'حذف عضو', 'user', target.id,
          `${displayName(target)} (${target.username}) · ${target.role}`
          + (redistribution ? ` · أُعيدت قسمة ${redistribution.reassigned} طلبية وبقيت ${redistribution.unassigned} بلا إسناد` : ''));
        return sendJson(res, 200, { ok: true, redistribution });
      }
      const role = body.role !== undefined ? body.role : target.role;
      if (body.role !== undefined && !ROLES.includes(role)) return fail(res, 400, 'الأدوار حاليًا مدير وعامل تأكيد فقط');
      // تعطيل/تخفيض النفس ممنوع خادميًا (حذف النفس ممنوع أعلاه)،
      // حتى لو وُجد مدير آخر — لا يقفل المدير على نفسه من الواجهة أو API
      if (target.id === user.id && body.active === false) return fail(res, 400, 'لا يمكنك تعطيل نفسك');
      if (target.id === user.id && body.role !== undefined && role !== target.role) return fail(res, 400, 'لا يمكنك تغيير دور نفسك');
      // المدير الأصلي (وُظّف مديرًا من الأصل) لا يُغيَّر دوره ولا يُوقَف؛
      // العامل المصعّد مديرًا يمكن إعادته غير مدير.
      if (targetOriginalAdmin && body.role !== undefined && role !== target.role) return fail(res, 403, 'لا يمكن تغيير دور مدير أصلي');
      if (targetOriginalAdmin && body.active === false) return fail(res, 403, 'لا يمكن إيقاف مدير أصلي');
      const active = body.active !== undefined ? (body.active ? 1 : 0) : target.active;
      if (target.role === 'admin' && adminCount <= 1 && (role !== 'admin' || !active)) {
        return fail(res, 400, 'لا يمكن إيقاف أو تخفيض آخر مدير');
      }
      if (body.active !== undefined && typeof body.active !== 'boolean') {
        return fail(res, 400, 'active يجب أن تكون true أو false');
      }
      if (body.password) { const resetPwError = passwordPolicyError(body.password, target.username); if (resetPwError) return fail(res, 400, resetPwError); }
      if (body.fullName !== undefined) {
        if (typeof body.fullName !== 'string') return fail(res, 400, 'أدخل الاسم الكامل');
        const memberNameError = fullNameError(body.fullName, true);
        if (memberNameError) return fail(res, 400, memberNameError);
      }
      // التحقق الكامل قبل أي كتابة: خطأ في التخصص/المفاهمة لا يترك
      // تعديلًا جزئيًا (دور/اسم تغيّرا ثم جاءت رسالة خطأ).
      let assignmentPlan = null;
      if (body.productAssignmentEnabled !== undefined || body.assignedProduct !== undefined || body.assignedProducts !== undefined || body.dailyCap !== undefined) {
        if (role !== 'confirmation') return fail(res, 400, 'المنتج المخصص لعامل التأكيد فقط');
        if (body.productAssignmentEnabled !== undefined && typeof body.productAssignmentEnabled !== 'boolean') {
          return fail(res, 400, 'productAssignmentEnabled يجب أن تكون true أو false');
        }
        if (body.assignedProducts !== undefined && !Array.isArray(body.assignedProducts)) {
          return fail(res, 400, 'assignedProducts يجب أن تكون مصفوفة');
        }
        if (body.assignedProduct !== undefined && typeof body.assignedProduct !== 'string') {
          return fail(res, 400, 'assignedProduct يجب أن يكون نصًا');
        }
        const enabled = body.productAssignmentEnabled !== undefined ? (body.productAssignmentEnabled ? 1 : 0) : target.product_assignment_enabled;
        let products=Array.isArray(body.assignedProducts)?body.assignedProducts.map(x=>String(x).trim()).filter(Boolean):null;
        if(!products){try{products=JSON.parse(target.assigned_products||'[]')}catch{products=[]}}
        if(body.assignedProduct!==undefined&&String(body.assignedProduct).trim()&&!products.includes(String(body.assignedProduct).trim()))products=[String(body.assignedProduct).trim()];
        products=[...new Set(products)].slice(0, 100);
        if (enabled && !products.length) return fail(res, 400, 'اختر منتجًا واحدًا على الأقل للعامل المخصص');
        if (body.dailyCap !== undefined && body.dailyCap !== null && body.dailyCap !== ''
          && (typeof body.dailyCap === 'boolean' || !Number.isFinite(Number(body.dailyCap))
            || Number(body.dailyCap) < 0 || Number(body.dailyCap) > 100000)) {
          return fail(res, 400, 'السقف اليومي غير صالح');
        }
        const cap=body.dailyCap!==undefined?(body.dailyCap===null||body.dailyCap===''?null:Math.round(Number(body.dailyCap))):(target.daily_cap??null);
        assignmentPlan = { enabled, products, cap };
      }
      let compensationPlan = null;
      if (body.compensation !== undefined) {
        if (role !== 'confirmation') return fail(res, 400, 'المفاهمة لعامل التأكيد فقط');
        if (!isPlainObject(body.compensation)) return fail(res, 400, 'المفاهمة غير صالحة');
        const c = body.compensation;
        if (c.type !== undefined && !['salary','commission'].includes(c.type)) return fail(res, 400, 'نوع المفاهمة غير معروف');
        if (c.basis !== undefined && !['confirmed','delivered'].includes(c.basis)) return fail(res, 400, 'أساس المفاهمة غير معروف');
        const type = c.type || 'commission';
        const basis = c.basis || 'delivered';
        const amount = Number(c.amount);
        if (typeof c.amount === 'boolean' || !Number.isFinite(amount) || amount < 0 || amount > 100000000) {
          return fail(res, 400, 'مبلغ الراتب/العمولة غير صالح');
        }
        compensationPlan = { type, basis, amount, currency: String(c.currency || 'LYD').slice(0,10) };
      }
      // v431: إعادة تفعيل عامل أو تحويل مدير لعامل تأكيد زيادة تخضع
      // لحد الباقة، وتعديل عامل نشط أصلًا يبقى مسموحًا فوق الحد.
      if (role === 'confirmation' && active
          && !(target.role === 'confirmation' && target.active)) {
        const block = planLimitBlock('workers');
        if (block) return fail(res, 403, block);
      }
      if (body.fullName !== undefined) {
        db.prepare('UPDATE users SET full_name=? WHERE id=?').run(cleanFullName(body.fullName), target.id);
      }
      db.prepare('UPDATE users SET role=?, active=? WHERE id=?').run(role, active, target.id);
      ensurePersonCodes(db);
      if (assignmentPlan) {
        const { enabled, products, cap } = assignmentPlan;
        db.prepare('UPDATE users SET product_assignment_enabled=?, assigned_product=?, assigned_products=?, daily_cap=? WHERE id=?')
          .run(enabled, enabled ? (products[0]||'') : '', JSON.stringify(enabled?products:[]), cap, target.id);
        logAudit(user,'تعديل تخصص/سقف عامل','user',target.id,`${displayName(target)} · منتجات: ${enabled?products.join('، '):'عام'} · سقف يومي: ${cap??'بلا سقف'}`);
      }
      if (compensationPlan) {
        const { type, basis, amount, currency } = compensationPlan;
        const compActor = actorSnapshot(user);
        db.prepare(`INSERT INTO worker_compensation(user_id,type,basis,amount,currency,updated_at,updated_by,updated_by_id,updated_by_code,updated_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET type=excluded.type,basis=excluded.basis,amount=excluded.amount,currency=excluded.currency,updated_at=excluded.updated_at,updated_by=excluded.updated_by,updated_by_id=excluded.updated_by_id,updated_by_code=excluded.updated_by_code,updated_by_name=excluded.updated_by_name`)
          .run(target.id, type, basis, amount, currency, nowIso(), compActor.name, compActor.id, compActor.code, compActor.name);
      }
      // تعطيل عامل التأكيد أو خروجه من الدور: طلبياته القابلة للعمل
      // تتقسم فورًا على النشطين الآخرين بنفس القواعد، وعمله السابق
      // وأرباحه باقيان. التفعيل يلتقط بلا إسناد عبر assignUnassignedOrders.
      let redistribution = null;
      if (target.role === 'confirmation' && target.active && (role !== 'confirmation' || !active)) {
        redistribution = redistributeWorkerOrders(db, target.id);
        logAudit(user, 'تعطيل عامل تأكيد وإعادة قسمة طلبياته', 'user', target.id,
          `${displayName(target)}: ${redistribution.reassigned} طلبية أُعيدت قسمتها، ${redistribution.unassigned} بلا إسناد لعدم وجود عامل نشط آخر`);
      }
      assignUnassignedOrders(db);
      if (!active || role !== target.role) {
        revokeUserSessions(db, target.id);
        if (activeWorkspaceId > 1) {
          const reg = mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id=?').get(target.username, activeWorkspaceId);
          if (reg) revokeUserSessions(mainDb, reg.id);
        }
      }
      if (body.password) {
        try { db.prepare('UPDATE users SET password_hash=?, password_must_change=1, password_prompt_seen=0 WHERE id=?').run(hashPassword(body.password), target.id); }
        catch { db.prepare('UPDATE users SET password_hash=?, password_must_change=1 WHERE id=?').run(hashPassword(body.password), target.id); }
        revokeUserSessions(db, target.id);
        if (activeWorkspaceId > 1) {
          const reg = mainDb.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND workspace_id=?').get(target.username, activeWorkspaceId);
          if (reg) {
            try { mainDb.prepare('UPDATE users SET password_hash=?, password_must_change=1, password_prompt_seen=0 WHERE id=?').run(hashPassword(body.password), reg.id); } catch { /* */ }
            revokeUserSessions(mainDb, reg.id);
          }
        }
      }
      const auditChanges = [];
      if (body.fullName !== undefined && cleanFullName(body.fullName) !== target.full_name) auditChanges.push('الاسم الكامل');
      if (role !== target.role) auditChanges.push(`الدور ${target.role} ← ${role}`);
      if (active !== target.active) auditChanges.push(active ? 'تفعيل' : 'تعطيل');
      if (compensationPlan) auditChanges.push(`المفاهمة ${compensationPlan.type}/${compensationPlan.basis}/${compensationPlan.amount} ${compensationPlan.currency}`);
      if (body.password) auditChanges.push('إعادة تعيين كلمة المرور');
      if (auditChanges.length) {
        logAudit(user, 'تعديل عضو حساس', 'user', target.id,
          `${displayName(target)} (${target.username}): ${auditChanges.join(' · ')}`);
      }
      return sendJson(res, 200, { user: publicPerson(db.prepare('SELECT id, username, full_name, person_code, role, active, created_at, worker_code, product_assignment_enabled, assigned_product, assigned_products, daily_cap FROM users WHERE id=?').get(target.id)), earnings: role==='confirmation' ? workerEarnings(db,target.id) : null, redistribution });
    }

    // --- إنفاق Meta Ads: لقطات محفوظة تُسحب أوتوماتيكيًا كل 5 دقائق ---
    // بلا force: تُقرأ اللقطة المحفوظة، وإن استحقت (أقدم من 5 دقائق أو
    // تغيّرت الحسابات) تُسحب هذه الفترة الآن صامتًا — فتتحدث الواجهة
    // المفتوحة في مكانها حتى لو تجمّد مؤقّت الخادم على Vercel.
    // force=1 من زر السحب اليدوي: سحب فوري يتجاوز التهدئة ويحفظ اللقطة.
    if (path === '/api/meta/spend' && req.method === 'GET') {
      if (!need('read')) return;
      // الفترة المخصصة تعديل للمدير فقط: غير المدير لا يستطيع طلبها
      // من الخادم أصلًا، وتُحفظ لقطتها بمفتاح تاريخيها وحده.
      const customFrom = url.searchParams.get('from') || '';
      const customTo = url.searchParams.get('to') || '';
      const validDate = (v) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
        const d = new Date(`${v}T00:00:00Z`);
        return !isNaN(d) && d.toISOString().slice(0, 10) === v;
      };
      if (url.searchParams.get('preset') === 'custom' && user.role !== 'admin') {
        return fail(res, 403, 'الفترة المخصصة متاحة للمدير فقط');
      }
      if (url.searchParams.get('preset') === 'custom'
          && (!validDate(customFrom) || !validDate(customTo) || customFrom > customTo
            || customTo > algiersToday())) {
        return fail(res, 400, 'تاريخا الفترة المخصصة غير صالحين');
      }
      const presetParam = url.searchParams.get('preset') || 'last_30d';
      if (presetParam !== 'custom' && !META_SPEND_PRESETS.includes(presetParam)) {
        return fail(res, 400, 'فترة إنفاق Meta Ads غير معروفة');
      }
      const preset = presetParam === 'custom'
        ? `custom:${customFrom}:${customTo}` : presetParam;
      const force = url.searchParams.get('force') === '1';
      // عامل التأكيد: زر التحديث الفوري فقط (force) يسحب ويحفظ اللقطة،
      // والرد تأكيد تحديث وحده بلا إنفاق ولا حملات؛ القراءة محجوبة.
      if (isConfirmation(user)) return fail(res, 403, 'إنفاق الإعلانات غير متاح لعامل التأكيد');
      const sources = collectMetaSources();
      if (!sources.length) {
        return fail(res, 400, 'Meta Ads غير مربوط بعد: أضف التوكن وحساباته من قسم التطبيقات');
      }
      if (!force) {
        const snapshot = readMetaSnapshot(preset, customFrom, customTo);
        if (!metaSnapshotDue(snapshot, metaSourceAccounts(sources))) {
          return sendJson(res, 200, metaSnapshotResponse(snapshot, preset,
            { cached: true, stale: !snapshot?.fetchedAt, from: customFrom, to: customTo }));
        }
      }
      let result = null, syncError = null;
      releaseDbLockTemporarily();
      try {
        result = await syncMetaSpendPreset(preset, { force, automatic: !force, from: customFrom, to: customTo, workspaceId: requestWorkspaceId });
      } catch (e) { syncError = e; }
      await reacquireDbLock();
      if (syncError) return fail(res, syncError.status || 502, syncError.message);
      if (!result.configured) {
        return fail(res, 400, 'Meta Ads غير مربوط بعد: أضف التوكن وحساباته من قسم التطبيقات');
      }
      if (isConfirmation(user)) return sendJson(res, 200, { ok: true, refreshedOnly: true });
      return sendJson(res, 200, result.response
        || metaSnapshotResponse(result.snapshot, preset, { cached: false, stale: !result.success, from: customFrom, to: customTo }));
    }

    // --- الإعدادات ---
    if (path === '/api/settings' && req.method === 'PUT') {
      if (!need('admin')) return;
      // التحقق الكامل قبل أي كتابة حتى لا تُحفظ نصف الإعدادات مع خطأ
      const allowed = ['spreadsheetId', 'sheetName', 'serviceAccountPath', 'accuratessEndpoint',
        'accuratessUsername', 'senderZoneId', 'senderSubzoneId',
        'almayarEndpoint', 'almayarUsername'];
      for (const key of allowed) {
        if (body[key] === undefined) continue;
        if (key === 'senderZoneId' || key === 'senderSubzoneId') {
          if (body[key] !== null && body[key] !== ''
            && (!Number.isInteger(Number(body[key])) || Number(body[key]) <= 0)) {
            return fail(res, 400, `معرف ${key} غير صالح`);
          }
        } else if (typeof body[key] !== 'string' || body[key].length > 2000) {
          return fail(res, 400, `إعداد ${key} يجب أن يكون نصًا`);
        }
      }
      if (body.accuratessEndpoint && !/^https:\/\//.test(body.accuratessEndpoint.trim())
          && !(process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1'
            && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(body.accuratessEndpoint.trim()))) {
        return fail(res, 400, 'رابط شركة التوصيل يجب أن يبدأ بـ https://');
      }
      for (const key of ['appsScriptUrl', 'appsScriptPushUrl', 'appsScriptToken', 'webhookSecret']) {
        if (body[key] === undefined) continue;
        if (typeof body[key] !== 'string' || body[key].length > 4000) {
          return fail(res, 400, `إعداد ${key} يجب أن يكون نصًا`);
        }
        if ((key === 'appsScriptUrl' || key === 'appsScriptPushUrl') && body[key].trim()
          && !/^https:\/\//.test(body[key].trim())) {
          return fail(res, 400, 'رابط Apps Script يجب أن يبدأ بـ https://');
        }
      }
      if (body.accuratessPassword !== undefined
        && (typeof body.accuratessPassword !== 'string' || body.accuratessPassword.length > 500)) {
        return fail(res, 400, 'كلمة مرور شركة التوصيل غير صالحة');
      }
      if (body.almayarPassword !== undefined
        && (typeof body.almayarPassword !== 'string' || body.almayarPassword.length > 500)) {
        return fail(res, 400, 'كلمة مرور المعيار غير صالحة');
      }
      if (body.almayarEndpoint && !/^https:\/\//.test(body.almayarEndpoint.trim())
          && !(process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1'
            && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(body.almayarEndpoint.trim()))) {
        return fail(res, 400, 'رابط المعيار يجب أن يبدأ بـ https://');
      }
      // v431: حد الشركات على انتقال مجموعة المربوطة بأي ترتيب:
      // الفرسان ثم المعيار أو العكس أو الاثنان في طلب واحد، وتدوير
      // بيانات شركة مربوطة أصلًا مسموح عند الحد وفوقه.
      {
        const creds = deliveryCredentials();
        const forsanBefore = !!(creds.username && creds.password);
        const almayarBefore = !!(getSetting(db, 'almayarPasswordEnc')
          && getSetting(db, 'almayarVerified') === '1');
        const forsanAfter = forsanBefore
          || !!((body.accuratessUsername || creds.username) && body.accuratessPassword);
        const almayarAfter = almayarBefore || !!body.almayarPassword;
        const before = (forsanBefore ? 1 : 0) + (almayarBefore ? 1 : 0);
        const after = (forsanAfter ? 1 : 0) + (almayarAfter ? 1 : 0);
        if (after > before) {
          const eff = effectivePlanLimits();
          if (eff && eff.limits.carriers != null && after > eff.limits.carriers) {
            return fail(res, 403, planLimitBlock('carriers')
              || `وصلت حد شركات التوصيل المربوطة (${eff.limits.carriers}). رقِّ الباقة من الاشتراكات لربط شركة أخرى.`);
          }
        }
      }
      if (body.productWeights !== undefined) {
        if (!isPlainObject(body.productWeights)) return fail(res, 400, 'productWeights يجب أن تكون كائنًا');
        for (const [k, v] of Object.entries(body.productWeights)) {
          if (typeof v === 'boolean' || !Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 1000) {
            return fail(res, 400, `وزن المنتج «${k}» غير صالح`);
          }
        }
      }
      if (body.studies !== undefined) {
        if (!Array.isArray(body.studies) || body.studies.length > 500
          || body.studies.some((st) => !isPlainObject(st))) {
          return fail(res, 400, 'studies يجب أن تكون مصفوفة كائنات');
        }
      }
      let cleanAdAccounts = null;
      if (body.adAccounts !== undefined) {
        if (!Array.isArray(body.adAccounts)) return fail(res, 400, 'adAccounts يجب أن تكون مصفوفة');
        cleanAdAccounts = body.adAccounts.map((a) => String(a).replace(/^act_/, '').trim()).filter(Boolean);
        if (cleanAdAccounts.some((a) => !/^\d+$/.test(a)) || cleanAdAccounts.length > 100) {
          return fail(res, 400, 'معرف حساب إعلاني غير صحيح في adAccounts');
        }
      }
      if (activeWorkspaceId > 1 && body.serviceAccountPath !== undefined) {
        return fail(res, 403, 'حساب خدمة Google للمنصة الرئيسية فقط، استعمل Apps Script الخاص بك');
      }
      let workMonitorCfg = null;
      if (body.workMonitor !== undefined) {
        if (!isPlainObject(body.workMonitor)) return fail(res, 400, 'إعدادات وقت العمل غير صالحة');
        workMonitorCfg = normalizeWorkMonitorConfig(body.workMonitor);
        if (workMonitorCfg.error) return fail(res, 400, workMonitorCfg.error);
      }
      let trackingCfg = null;
      if (body.tracking !== undefined) {
        if (!isPlainObject(body.tracking)) return fail(res, 400, 'خصائص التتبع غير صالحة');
        trackingCfg = normalizeTrackingConfig(body.tracking);
        if (trackingCfg.error) return fail(res, 400, trackingCfg.error);
      }
      if (body.webhookSecret && String(body.webhookSecret).length < 32) {
        return fail(res, 400, 'سر webhook يجب أن يكون 32 حرفًا على الأقل');
      }
      for (const key of ['appsScriptUrl', 'appsScriptPushUrl']) {
        if (!body[key]?.trim()) continue;
        try {
          const u = new URL(body[key].trim());
          const localTest = process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1'
            && ['localhost','127.0.0.1','::1'].includes(u.hostname.toLowerCase());
          if ((u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'script.google.com')
            && !(localTest && u.protocol === 'http:')) throw new Error('bad apps script host');
          if (u.username || u.password) throw new Error('credentials in url');
        } catch { return fail(res, 400, 'رابط Apps Script يجب أن يكون رابط نشر Google الرسمي https://script.google.com/.../exec'); }
      }
      if (body.accuratessEndpoint?.trim()) {
        try { await assertSafeOutboundUrl(body.accuratessEndpoint.trim(), { label: 'رابط شركة التوصيل' }); }
        catch (e) { return fail(res, e.status || 400, e.message); }
      }
      if (body.spreadsheetId && !/^[A-Za-z0-9_-]{10,200}$/.test(String(body.spreadsheetId).trim())) {
        return fail(res, 400, 'معرف Google Sheet غير صالح');
      }
      if (body.accuratessEndpoint !== undefined || body.accuratessUsername !== undefined || body.accuratessPassword) {
        const current = deliveryCredentials();
        const endpoint = String(body.accuratessEndpoint ?? getSetting(db, 'accuratessEndpoint', 'https://forsan.lg.accuratess.com:8443/graphql')).trim();
        const username = String(body.accuratessUsername ?? current.username ?? '').trim();
        const password = String(body.accuratessPassword || current.password || '').trim();
        if (!username || !password) return fail(res, 400, 'أدخل اسم مستخدم وكلمة مرور شركة التوصيل أولًا');
        const testClient = new Accuratess({ endpoint, username, password });
        await testClient.login();
      }
      if (body.almayarPassword) {
        const endpoint = String(body.almayarEndpoint
          ?? getSetting(db, 'almayarEndpoint', 'https://app.almayardelivery.com/api/integration/v1'))
          .trim().replace(/\/$/, '');
        try { await assertSafeOutboundUrl(endpoint + '/cities', { label: 'رابط المعيار' }); }
        catch (e) { return fail(res, e.status || 400, e.message); }
        let citiesRes;
        try {
          citiesRes = await fetch(endpoint + '/cities', { headers: {
            Authorization: `Bearer ${body.almayarPassword.trim()}`,
            'Accept-Language': 'ar' }, signal: AbortSignal.timeout(20000) });
        } catch { return fail(res, 502, 'تعذر الوصول إلى API المعيار لاختبار المفتاح'); }
        if (!citiesRes.ok) {
          return fail(res, 400, 'مفتاح API المعيار غير مقبول عند الشركة — تأكد منه ومن صلاحيات shipments');
        }
      }
      for (const key of allowed) if (body[key] !== undefined) setSetting(db, key, body[key]);
      if (workMonitorCfg) saveWorkMonitorConfig(db, workMonitorCfg);
      if (trackingCfg) saveTrackingConfig(db, trackingCfg);
      for (const key of ['appsScriptUrl', 'appsScriptPushUrl', 'appsScriptToken', 'webhookSecret']) {
        if (body[key] !== undefined) { setSetting(db, key + 'Enc', encryptSecret(APP_SECRET, body[key])); setSetting(db, key, ''); }
      }
      if (body.accuratessPassword) setSetting(db, 'accuratessPasswordEnc', encryptSecret(APP_SECRET, body.accuratessPassword));
      if (body.almayarPassword) {
        setSetting(db, 'almayarPasswordEnc', encryptSecret(APP_SECRET, body.almayarPassword.trim()));
        setSetting(db, 'almayarVerified', '1');
      }
      if (body.productWeights !== undefined) {
        setSetting(db, 'productWeights', JSON.stringify(body.productWeights));
      }
      if (body.studies !== undefined) {
        setSetting(db, 'studies', JSON.stringify(body.studies));
      }
      if (cleanAdAccounts) {
        setSetting(db, 'adAccounts', JSON.stringify(cleanAdAccounts));
      }
      const changedSettingKeys = Object.keys(body).filter((k) => [
        ...allowed, 'appsScriptUrl', 'appsScriptPushUrl', 'appsScriptToken', 'webhookSecret',
        'accuratessPassword', 'almayarPassword', 'productWeights', 'studies', 'adAccounts', 'workMonitor', 'tracking',
      ].includes(k));
      if (changedSettingKeys.length) {
        logAudit(user, 'تغيير إعدادات التكاملات', 'settings', activeWorkspaceId, changedSettingKeys.join(','));
      }
      return sendJson(res, 200, { settings: publicSettings() });
    }

    return fail(res, 404, 'مسار غير موجود');
  } catch (e) {
    let status = Number(e.status) >= 400 && Number(e.status) < 600 ? Number(e.status) : 500;
    let message = e.message || 'خطأ داخلي';
    if (status === 500 && /UNIQUE constraint/i.test(message)) {
      status = 409; message = 'هذه البيانات مسجلة أصلًا، لم يُحفظ شيء جديد';
    } else if (status === 500 && /CHECK constraint|FOREIGN KEY constraint/i.test(message)) {
      status = 400; message = 'بيانات غير صالحة أو مرتبطة بسجل غير موجود، لم يُحفظ شيء';
    } else if (status === 500) {
      // خطأ داخلي غير متوقع وحده يُخفى نصه (SQL/مسارات/تفاصيل).
      // أخطاء البوابة المقصودة 502/503 رسائلها واضحة للمستخدم أصلًا
      // (رفض/تعذر شركة التوصيل) وإخفاؤها كان سبب «خطأ داخلي» المجهول
      // عند رفع 899 رغم إصلاح v304 (v305).
      console.error(e);
      message = 'حدث خطأ داخلي في الخادم، حاول مجددًا بعد لحظات';
    } else if (status > 500) {
      console.error(e);
    }
    if (res.headersSent) return res.end();
    return fail(res, status, message);
  }
});

// على Vercel تُصدَّر الدالة ولا نستمع لمنفذ؛ محليًا وعلى السيرفرات نستمع كالمعتاد
server.headersTimeout = 15000;
server.requestTimeout = 180000;
server.keepAliveTimeout = 5000;
server.maxHeadersCount = 100;
server.maxRequestsPerSocket = 1000;
if (!IS_VERCEL) {
  // v436: مصالحة قاعدة المستأجر المفتوحة للرئيسية دوريًا عند خمول
  // القفل وعند إغلاق العملية، بدل نسخ صفحاتها عند كل طلبية.
  setInterval(() => {
    if (dbLockHeld || activeWorkspaceId <= 1 || !tenantDb) return;
    try { persistActiveWorkspace(); } catch { /* المحاولة التالية */ }
  }, 60000).unref?.();
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      try { if (tenantDb) persistActiveWorkspace(); }
      catch (e) { console.error('فشل حفظ المستأجر عند الإغلاق:', e.message); process.exit(1); }
      process.exit(0);
    });
  }
  server.listen(PORT, () => console.log(`منصة طلبات COD تعمل على http://localhost:${PORT}`));
}
export default server;
