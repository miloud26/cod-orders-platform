// نسخ احتياطي دائم لقاعدة SQLite في Turso (libSQL) عبر HTTP.
//
// عقد النتائج (tursoBackupNow / tursoSyncIfNewer):
//   status='success'  : النسخ/الفحص نجح، أو لا تغيير، أو المحلي متقدم
//                       وينتظر النسخ (needsBackup). ok=true.
//   status='restored' : استُعيدت نسخة Turso فوق محلي قديم نظيف بلا
//                       تعديلات محلية غير منسوخة. ok=true، dbClosed=true
//                       وعلى المستدعي إعادة فتح القاعدة.
//   status='conflict' : تقدّم Turso وتفرّع المحلي معًا، أو خسرنا سباق
//                       CAS. التعديل المحلي محفوظ كجيل في history
//                       (conflict.preservedGen) ثم استُعيد الأحدث، أو
//                       تعذّر الحفظ فلم يُستبدل المحلي أصلًا.
//                       ok=false دائمًا: لا يجوز للخادم ادعاء أن تعديل
//                       الطلب حُفظ؛ عليه الرد 409/إعادة المحاولة بعد
//                       إعادة الفتح. dbReady=true إن أُعيد فتح الأحدث.
//   status='error'    : فشل Turso/الشبكة/الاستعادة. ok=false،
//                       safeToProceed=false (fail-closed)، والمحلي
//                       سليم ما لم يُذكر localIntact=false.
//
// الأصل (base): آخر جيل Turso نعرف أن المحلي مشتق منه، يُحفظ في
// settings المحلية فيبقى بعد إعادة إقلاع العملية. به نميّز المحلي
// القديم النظيف (يُستعاد فوقه بهدوء) من المتفرّع بتعديلات غير منسوخة
// (تعارض يُحفظ ولا يُكتب فوق الأحدث ولا يُفقد).
import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getDbVersion, hasFullWipeMarker, FULL_WIPE_20261230_KEY } from './db.js';
import { readLimitedJson } from './url-safety.js';

const URL_ = () => {
  const raw = (process.env.TURSO_DATABASE_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const localTest = process.env.ALLOW_PRIVATE_INTEGRATION_URLS === '1'
      && ['localhost', '127.0.0.1', '::1'].includes(u.hostname.toLowerCase());
    if ((u.protocol !== 'https:' && !(localTest && u.protocol === 'http:')) || u.username || u.password) return '';
    return u.toString().replace(/\/$/, '');
  } catch { return ''; }
};
const TOKEN = () => process.env.TURSO_AUTH_TOKEN || '';
export const tursoConfigured = () => !!(URL_() && TOKEN());
export const BACKUP_GENERATIONS_KEPT = 30;

// مهلات قصيرة للمسار الساخن (login/bootstrap/username-check): فحص
// الميتا SELECT واحد، فلا معنى لانتظار 3-10 ثوانٍ خلف قفل كتابة.
// نقل الأجزاء وحده تتناسب مهلته مع الحجم وبسقف.
const META_TIMEOUT_MS = 1500;
const USERNAME_TIMEOUT_MS = 1200;
const SMALL_WRITE_TIMEOUT_MS = 2500;
const transferTimeoutMs = (bytes) => Math.min(15000,
  Math.max(4000, 2500 + Math.ceil(Math.max(0, Number(bytes) || 0) / 262144) * 750));

function tursoError(message, code, retryable = false) {
  return Object.assign(new Error(message), { code, retryable });
}
async function pipeline(requests, timeoutMs = SMALL_WRITE_TIMEOUT_MS, { allowErrors = false } = {}) {
  let res;
  try {
    res = await fetch(`${URL_()}/v2/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
      signal: AbortSignal.timeout(timeoutMs),
      keepalive: true,
    });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
      throw tursoError(`انتهت مهلة Turso (${timeoutMs}ms)`, 'TURSO_TIMEOUT', true);
    }
    throw tursoError(`تعذر الاتصال بـTurso: ${e?.message || e}`, 'TURSO_NETWORK', true);
  }
  const data = await readLimitedJson(res, 64 * 1024 * 1024, 'Turso');
  if (!res.ok) {
    throw tursoError(`Turso HTTP ${res.status}`, 'TURSO_HTTP', res.status === 429 || res.status >= 500);
  }
  const results = data.results || [];
  if (!allowErrors) {
    const err = results.find((r) => r.type === 'error');
    if (err) {
      const message = err.error?.message || 'Turso error';
      throw tursoError(message, 'TURSO_SQL', /locked|busy|timeout/i.test(message));
    }
  }
  return results;
}
const exec = (sql, args = []) => ({
  type: 'execute',
  stmt: {
    sql,
    args: args.map((v) => v === null || v === undefined ? { type: 'null' }
      : typeof v === 'number' ? (Number.isInteger(v)
        ? { type: 'integer', value: String(v) } : { type: 'float', value: v })
        : typeof v === 'boolean' ? { type: 'integer', value: v ? '1' : '0' }
          : { type: 'text', value: String(v) }),
  },
});
const CREATE = [
  exec('CREATE TABLE IF NOT EXISTS __db_backup_v2 (gen TEXT NOT NULL, id INTEGER NOT NULL, chunk TEXT NOT NULL, PRIMARY KEY (gen, id))'),
  // v401 ميلود: أجزاء بمحتواها — كل جيل قائمة بصمات، والجزء الذي
  // لم يتغير لا يُرفع من جديد عند كل تعديل. الأجيال القديمة في
  // __db_backup_v2 تبقى قابلة للاسترجاع كما هي حرفيًا.
  exec('CREATE TABLE IF NOT EXISTS __db_chunks (hash TEXT PRIMARY KEY, chunk TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT \'\')'),
  exec('CREATE TABLE IF NOT EXISTS __db_gen_chunks (gen TEXT NOT NULL, id INTEGER NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (gen, id))'),
  exec('CREATE TABLE IF NOT EXISTS __db_backup_meta (id INTEGER PRIMARY KEY CHECK (id = 1), gen TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, db_version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, full_wipe_20261230 INTEGER NOT NULL DEFAULT 0)'),
  // أجيال محفوظة للاسترجاع: نحتفظ بآخر 30 جيلًا، ومنها أجيال التعارض
  // (تعديلات محلية خسرت سباقًا) فلا تضيع بصمت.
  exec('CREATE TABLE IF NOT EXISTS __db_backup_history (gen TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size INTEGER NOT NULL, db_version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, label TEXT NOT NULL DEFAULT \'\', full_wipe_20261230 INTEGER NOT NULL DEFAULT 0)'),
];
const CREATE_CLAIMS = exec(
  'CREATE TABLE IF NOT EXISTS __username_claims (username TEXT PRIMARY KEY, claim_id TEXT NOT NULL, created_at TEXT NOT NULL)');
const cell = (row, i) => row?.[i]?.value;
const rowsOf = (result) => result?.response?.result?.rows || [];
const affected = (result) => Number(result?.response?.result?.affected_row_count || 0);
const cloneMeta = (meta) => (meta ? { ...meta } : null);
const safeVersion = (db) => { try { return getDbVersion(db); } catch { return 0; } };

let tablesEnsured = false;
let claimsEnsured = false;
// رحلة واحدة: CREATEs + ALTER القديم + جدول الحجوزات عند الحاجة.
// خطأ «العمود موجود» وحده يُتجاهل؛ أي خطأ آخر يفشل بصوت عالٍ.
async function ensureTables({ claims = false } = {}) {
  if (tablesEnsured && (!claims || claimsEnsured)) return;
  const requests = [...CREATE,
    exec('ALTER TABLE __db_backup_meta ADD COLUMN db_version INTEGER NOT NULL DEFAULT 0'),
    exec('ALTER TABLE __db_backup_meta ADD COLUMN full_wipe_20261230 INTEGER NOT NULL DEFAULT 0'),
    exec('ALTER TABLE __db_backup_history ADD COLUMN full_wipe_20261230 INTEGER NOT NULL DEFAULT 0')];
  if (claims) requests.push(CREATE_CLAIMS);
  const results = await pipeline(requests, SMALL_WRITE_TIMEOUT_MS, { allowErrors: true });
  for (const r of results) {
    if (r.type !== 'error') continue;
    if (/duplicate column|already exists/i.test(r.error?.message || '')) continue;
    throw tursoError(r.error?.message || 'Turso error', 'TURSO_SQL', false);
  }
  tablesEnsured = true;
  if (claims) claimsEnsured = true;
}

// v462 ميلود: تجهيز جداول الأجزاء استباقيًا عند أول مزامنة ناجحة
// القراءة، لا عند أول حفظ فقط؛ نسخ قديمة معزولة بحفظ يفشل
// «no such table: __db_chunks» تُفكّ بمجرد إنشاء الجدول من أي
// نسخة جديدة، وفشل التجهيز لا يحجب استعادة ممكنة بالأجزاء القديمة.
async function ensureChunkTablesQuietly() {
  try { await ensureTables(); }
  catch (e) { console.warn('تعذر تجهيز جداول أجزاء Turso:', e.message); }
}

// كاش ميتا قصير + دمج الطلبات المتزامنة: فحص sync ثم backupDb في
// الطلب نفسه كانا رحلتين؛ الآن backup يعيد استعمال ميتا عمرها أقل
// من ثانية، وحماية CAS تمنع الكتابة فوق ما تغيّر في الأثناء.
let metaCache = { known: false, meta: null, at: 0 };
let metaInFlight = null;
function setMetaCache(meta) { metaCache = { known: true, meta: cloneMeta(meta), at: Date.now() }; }
const META_SELECT = 'SELECT gen, sha256, size, db_version, updated_at, full_wipe_20261230 FROM __db_backup_meta WHERE id = 1';
function metaFromResult(result) {
  const row = rowsOf(result)[0];
  if (!row) return null;
  return {
    gen: cell(row, 0), sha256: cell(row, 1), size: Number(cell(row, 2)),
    version: Number(cell(row, 3) || 0), updatedAt: cell(row, 4) || '',
    fullWipe: Number(cell(row, 5) || 0) === 1,
  };
}
async function readMeta({ timeoutMs = META_TIMEOUT_MS, maxAgeMs = 0, force = false } = {}) {
  if (!force && metaCache.known && maxAgeMs > 0 && Date.now() - metaCache.at <= maxAgeMs) {
    return cloneMeta(metaCache.meta);
  }
  if (metaInFlight) return cloneMeta(await metaInFlight);
  metaInFlight = (async () => {
    let results;
    try {
      results = await pipeline([exec(META_SELECT)], timeoutMs);
    } catch (e) {
      if (!/no such (table|column)/i.test(e.message || '')) throw e;
      tablesEnsured = false;
      await ensureTables();
      results = await pipeline([exec(META_SELECT)], timeoutMs);
    }
    // v460 ميلود: نجاح قراءة الميتا لا يثبت وجود جداول الأجزاء؛
    // تعليمها «مؤكدة» هنا جعل حفظ التعارض يفشل حيًا
    // «no such table: __db_chunks» فتبقى النسخة الفارغة 503.
    const meta = metaFromResult(results[0]);
    setMetaCache(meta);
    return meta;
  })();
  try { return cloneMeta(await metaInFlight); }
  finally { metaInFlight = null; }
}

// ---------- الأصل المحلي (base) ----------
const BASE_KEYS = ['__tursoBaseGen', '__tursoBaseVersion', '__tursoBaseHash'];
let baseState = { gen: null, version: 0, hash: null, dbPath: null };
function setBase(base, dbPath) {
  if (!base?.gen) return;
  baseState = {
    gen: base.gen, version: Number(base.version || 0),
    hash: base.sha256 || base.hash || null, dbPath: dbPath || baseState.dbPath,
  };
}
function readMarker(db) {
  try {
    const rows = db.prepare('SELECT key, value FROM settings WHERE key IN (?,?,?)')
      .all(...BASE_KEYS);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    if (byKey.__tursoBaseGen) {
      return {
        gen: byKey.__tursoBaseGen,
        version: Number(byKey.__tursoBaseVersion || 0),
        hash: byKey.__tursoBaseHash || null,
      };
    }
  } catch { /* لا settings بعد */ }
  return null;
}
function hasFullWipeMarkerInFile(path) {
  let check = null;
  try {
    check = new DatabaseSync(path, { readOnly: true });
    return !!check.prepare('SELECT value FROM settings WHERE key = ?')
      .get(FULL_WIPE_20261230_KEY)?.value;
  } catch { return false; }
  finally { try { check?.close(); } catch { /* مغلقة */ } }
}
function readBase(db, dbPath) {
  if (baseState.gen && (!dbPath || baseState.dbPath === dbPath)) return { ...baseState };
  const marker = readMarker(db);
  if (marker) setBase(marker, dbPath);
  return marker;
}
function writeBase(db, base) {
  try {
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
    db.prepare(`INSERT INTO settings(key, value) VALUES(?,?),(?,?),(?,?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(BASE_KEYS[0], base.gen, BASE_KEYS[1], String(Number(base.version || 0)),
        BASE_KEYS[2], base.sha256 || base.hash || '');
    return true;
  } catch { return false; }
}
function writeBaseToFile(path, base) {
  let fileDb = null;
  try {
    fileDb = new DatabaseSync(path);
    return writeBase(fileDb, base);
  } catch { return false; }
  finally {
    try { fileDb?.close(); } catch { /* مغلقة */ }
    for (const suffix of ['-wal', '-shm']) { try { unlinkSync(path + suffix); } catch { /* لا يوجد */ } }
  }
}

// ---------- عقد النتائج ----------
function makeResult({
  status, action, version = 0, localVersion = null, remoteVersion = null,
  dbClosed = false, restored = false, conflict = null, error = null,
  errorCode = null, retryable = false, durable = false, dbReady = true,
  localIntact = true, preservedGen = null, needsBackup = false,
  needsSync = false, outcomeUnknown = false, dirtyDuringBackup = false,
  quarantinedPath = null,
}) {
  const ok = status === 'success' || status === 'restored';
  return {
    ok, status, action, version, localVersion, remoteVersion, dbClosed,
    restored, conflict, error, errorCode, retryable, durable, dbReady,
    localIntact, preservedGen, needsBackup, needsSync, outcomeUnknown,
    dirtyDuringBackup, quarantinedPath,
    // fail-closed صريح: الخادم لا يتابع كأن شيئًا لم يحدث عند
    // conflict/error، حتى لو كانت القاعدة جاهزة بعد إعادة الفتح.
    safeToProceed: ok,
    failClosed: !ok,
  };
}
const errorResult = (e, extra = {}) => makeResult({
  status: 'error', action: 'error',
  error: e?.message || String(e), errorCode: e?.code || 'TURSO_ERROR',
  retryable: !!e?.retryable, ...extra,
});

// تصنيف المحلي مقابل ميتا Turso والأصل المعروف.
function localHasUsers(db) {
  // «فارغة» تعني غياب بيانات العمل كلها لا المستخدمين وحدهم: طلبات
  // أو إعدادات محلية بلا مستخدمين فرع يُحفظ كتعارض لا يُستبدل بصمت.
  // v454 ميلود: نسخة خادم جديدة فارغة كانت تُصنَّف «بيانات بلا
  // مستخدمين» لأن إقلاعها يزرع مفاتيح ترحيل/تطهير مؤرخة في settings
  // وصف سجل مساحة (id=1 بلا صاحب/قاعدة) في workspaces، فتُجبَر على
  // مسار تعارض يحفظ الفراغ كجيل في Turso قبل أي استعادة، وأي فشل
  // فيه يتركها فارغة ترد «المتجر غير موجود» لمتجر موجود. بذور
  // الإقلاع وحدها ليست بيانات عمل: الفارغة حقًا استعادة نظيفة
  // مباشرة، وأي إعداد عمل حقيقي (اعتماد/رابط/اسم متجر) يبقى حارسًا.
  try {
    // v457 ميلود: جداول الأثر وحدها (تدقيق/إشعارات/أحداث/مهام/
    // شواهد حذف/هاتف) تكتبها مؤقتات نسخة فارغة فتصنّفها «بيانات
    // عمل» وتجبرها على تعارض حفظ فراغ يفشل TURSO_SQL، فتبقى بلا
    // مستخدمين ترد 503 على الدخول. بيانات العمل الحقيقية وحدها
    // حارس: مستخدمون/طلبيات/شحنات/منتجات/قنوات/متجر/سحبات/اشتراك.
    for (const table of ['users', 'orders', 'shipments', 'company_shipments',
      'products', 'product_variants', 'payouts', 'payout_shipments',
      'company_paid_shipments', 'company_payout_pending', 'sales_channels',
      'workspace_db_pages', 'store_products', 'store_categories',
      'store_product_images', 'store_zone_fees',
      'subscription_payments', 'workspace_subscription']) {
      try {
        if (Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n) > 0) return true;
      } catch { /* جدول غائب في مخطط أقدم */ }
    }
    try {
      // سجل المساحة الأصلية الفارغ وحده بذرة إقلاع؛ صاحب أو قاعدة
      // مستأجر أو مساحة إضافية بيانات حقيقية دائمًا.
      if (Number(db.prepare(`SELECT COUNT(*) AS n FROM workspaces
        WHERE id <> 1 OR owner_username <> '' OR db_blob IS NOT NULL`).get().n) > 0) return true;
    } catch { /* جدول غائب في مخطط أقدم */ }
    const settings = db.prepare(
      `SELECT key FROM settings WHERE value <> ''
        AND key NOT IN ('dbVersion', '__tursoBaseGen', '__tursoBaseVersion', '__tursoBaseHash')`).all();
    // مفاتيح بذور الإقلاع: ترحيلات/تطهيرات/إصلاحات مؤرخة أو مرقّمة
    // بنسخة (…20261224 / …Purge390 / …Backfill420) لا إعدادات عمل.
    // v456 ميلود: إن فشلت مزامنة الإقلاع (مهلة باردة) كتب الإقلاع
    // بعدها بذوره الدائمة: مفاتيح VAPID مولّدة، سر Webhook تيليغرام
    // مولّد، واعتماد شركة/شيت من متغيرات البيئة. تصنيفها «بيانات
    // عمل» كان يجبر النسخة الفارغة على تعارض يحفظ فراغها ويفشل،
    // فتبقى بلا مستخدمين ترد 503 على الدخول للأبد بينما نسخ أخرى
    // دخلت. هذه المفاتيح وحدها بذور إقلاع: الاستعادة فوقها لا
    // تفقد شيئًا (المولّد يُستبدل بحقيقي Turso، واعتماد البيئة
    // يُعاد زرعه)، وأي مفتاح آخر يبقى حارسًا كما كان.
    const BOOT_SEED_KEYS = new Set([
      'vapidPublicKey', 'vapidPrivateKeyEnc', 'telegramWebhookSecretEnc',
      'spreadsheetId', 'sheetName', 'serviceAccountPath',
      'accuratessEndpoint', 'accuratessUsername', 'accuratessPasswordEnc',
      'appsScriptUrlEnc', 'appsScriptPushUrlEnc', 'appsScriptTokenEnc',
      'webhookSecretEnc', 'workspaceId', 'cronTickAt',
      'directSheetLastSyncAt', 'companyShipmentsLastSyncAt', 'companyFullSyncLastAt',
      'metaAdsLastAttemptAt', 'metaAdsLastSuccessAt', 'metaAdsLastError', 'metaAdsCooldowns',
      'directSheetBaselineDone', 'almayarUsername', 'almayarEndpoint', 'almayarPasswordEnc',
      'almayarVerified', 'storeSeededLibya',
    ]);
    const seedKey = /(?:20\d{6}[a-z]?|v\d{3}|(?:Purge|Backfill|Repair|Migrate|Wipe|Clear|Dedupe|Revert|Baseline|Tombstones|notif\w*Read)\d*)$/i;
    void settings; void BOOT_SEED_KEYS; void seedKey;
    // v457: بلا بيانات عمل أساسية أعلاه، settings وحدها (بذور إقلاع
    // ومؤقتات تكتب مفاتيح جديدة باستمرار) ليست فرع عمل يُحفظ؛
    // الاستعادة النظيفة هي الحقيقة، وحارس الإعدادات كان يبقي
    // النسخة الفارغة في تعارض حفظ فراغ فاشل ترد 503 على الدخول.
    return false;
  } catch { return true; } // مجهول = بيانات محتملة، لا نستبدل بصمت
}
function classify(meta, localVersion, base, db) {
  if (!meta) return { kind: 'no-meta' };
  // v467: علامة التصفير حدّ زمني صلب. قاعدة محلية بعلامتها لا
  // تُستبدل أبدًا بجيل Turso بلا علامة (نسخة v466 دافئة أثناء
  // النشر)، وقاعدة قديمة بلا علامة لا تُحفظ ولا تُنسخ فوق جيل
  // ما بعد التصفير بل تستعيده نظيفًا.
  if (db && hasFullWipeMarker(db) && !meta.fullWipe) {
    return { kind: 'local-ahead', reason: 'post-full-wipe-local' };
  }
  if (db && !hasFullWipeMarker(db) && meta.fullWipe) {
    return { kind: 'clean-restore', reason: 'post-full-wipe-remote' };
  }
  // v459: فارغة بلا مستخدمين وبلا بيانات عمل لا شيء فيها يُحفظ،
  // فاستعادة نظيفة مهما كان إصدار بذور الإقلاع أو الأصل المجهول.
  // v467 استثناء وحيد: فراغ التصفير الكامل المقصود بعلامته وإصدار
  // أعلى من الجيل القديم حقيقة جديدة تُنسخ، لا فراغًا يُستبدل به.
  if (db && countUsersInDb(db) === 0 && !localHasUsers(db)
      && !(hasFullWipeMarker(db) && !meta.fullWipe)) {
    return { kind: 'clean-restore', reason: 'local-empty' };
  }
  if (base?.gen === meta.gen) {
    if (localVersion === meta.version) return { kind: 'current' };
    if (localVersion > meta.version) return { kind: 'local-ahead' };
    return { kind: 'conflict', reason: 'local-version-regressed' };
  }
  if (base?.gen) {
    // مؤشر Turso رجع لجيل أقدم (إصلاح جيل تالف مثلًا) والمحلي
    // مشتق من الأحدث: المحلي قد يكون النسخة السليمة الوحيدة من
    // الأحدث، فلا استعادة نظيفة فوقه أبدًا بل تعارض يُحفظ.
    // تساوي الإصدار مع جيل مختلف: الجيل يحمل وقت إنشائه، فالأقدم
    // من الأصل رجوع/فرع يُحفظ كتعارض، والأحدث تقدّم طبيعي (نسخ
    // خلفي بلا رفع إصدار الرئيسية) يُستعاد نظيفًا إن لم يتغير المحلي.
    const genTime = (g) => { const n = Number(String(g || '').split('-')[0]); return Number.isFinite(n) ? n : 0; };
    if (Number(base.version) > Number(meta.version)
      || (Number(base.version) === Number(meta.version) && genTime(meta.gen) <= genTime(base.gen))) {
      return { kind: 'conflict', reason: 'remote-regressed' };
    }
    if (db && countUsersInDb(db) === 0 && localHasUsers(db)) {
      return { kind: 'conflict', reason: 'local-data-without-users' };
    }
    // الأصل معروف وتحرّك Turso منذئذ: بلا تعديل محلي فوق الأصل
    // فالمحلي قديم نظيف، وأي زيادة فوق الأصل تفرّع حقيقي.
    return localVersion === base.version
      ? { kind: 'clean-restore', reason: 'remote-advanced' }
      : { kind: 'conflict', reason: 'remote-advanced-and-local-diverged' };
  }
  if (db && countUsersInDb(db) === 0 && localHasUsers(db)) {
    return { kind: 'conflict', reason: 'local-data-without-users' };
  }
  if (localVersion === 0 && db && !localHasUsers(db)) {
    return { kind: 'clean-restore', reason: 'local-empty' };
  }
  if (localVersion === meta.version) return { kind: 'unknown-equal' };
  // بلا أصل معروف لا نثبت النسب: الكتابة فوق Turso أو الاستعادة
  // فوق المحلي كلاهما قد يفقد فرعًا، فهو تعارض يُحفظ أولًا.
  return { kind: 'conflict', reason: 'unknown-ancestry' };
}

// ---------- لقطة/تنزيل/تركيب ----------
function snapshot(db, dbPath) {
  const tmp = `${dbPath}.backup-tmp-${randomBytes(4).toString('hex')}`;
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const buf = readFileSync(tmp);
    let version = safeVersion(db);
    try {
      const check = new DatabaseSync(tmp, { readOnly: true });
      try {
        const row = check.prepare("SELECT value FROM settings WHERE key = 'dbVersion'").get();
        if (row) version = Number(row.value || 0);
      } finally { check.close(); }
    } catch { /* الإصدار من المقبض الحي */ }
    return { buf, hash: createHash('sha256').update(buf).digest('hex'), version,
      fullWipe: hasFullWipeMarker(db) };
  } finally { try { unlinkSync(tmp); } catch { /* لا يوجد */ } }
}
function verifyBackupBuffer(buf, meta) {
  if (buf.length !== meta.size || createHash('sha256').update(buf).digest('hex') !== meta.sha256) {
    throw tursoError('نسخة Turso الاحتياطية غير سليمة (الحجم/البصمة)', 'TURSO_CORRUPT', false);
  }
  if (buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') {
    throw tursoError('نسخة Turso الاحتياطية ليست قاعدة SQLite', 'TURSO_CORRUPT', false);
  }
}
function verifyDownloadedDbFile(path, { structuralOnly = false } = {}) {
  let check;
  try {
    check = new DatabaseSync(path, { readOnly: true });
    const integrity = check.prepare('PRAGMA integrity_check').all()
      .map((r) => Object.values(r)[0]);
    if (!integrity.length || integrity.some((v) => v !== 'ok')) {
      throw tursoError(`فحص سلامة نسخة Turso فشل: ${integrity.join('; ') || 'لا نتيجة'}`,
        'TURSO_CORRUPT', false);
    }
    if (structuralOnly) return;
    // v454 ميلود: مراجع خارجية يتيمة (شحنة/سحب يشير لطلبية محذوفة
    // عمدًا) حالة بيانات تطبيق مشروعة في قاعدة حقيقية، لا تلف
    // بنيوي؛ جعلها بوابة استعادة في v450 كان يرفض كل جيل حقيقي
    // ويترك نسخة الخادم الفارغة بلا مستخدمين وبلا متجر. السلامة
    // البنيوية integrity_check أعلاه هي بوابة التلف، واليتامى
    // يُسجَّلون فقط ولا يمنعون تركيب نسخة سليمة البنية والبصمة.
    try {
      const fk = check.prepare('PRAGMA foreign_key_check').all();
      if (fk.length) console.warn(`نسخة Turso فيها ${fk.length} مرجع خارجي يتيم؛ تُستعاد كما هي بلا حذف`);
    } catch { /* فحص إرشادي فقط */ }
    const tables = new Set(check.prepare(
      "SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const required of ['users', 'orders', 'settings']) {
      if (!tables.has(required)) {
        throw tursoError(`نسخة Turso ناقصة جدول ${required}`, 'TURSO_CORRUPT', false);
      }
    }
    // قراءة العدد تثبت أن جدول المستخدمين نفسه قابل للقراءة.
    Number(check.prepare('SELECT COUNT(*) AS n FROM users').get().n);
  } catch (e) {
    if (e?.code === 'TURSO_CORRUPT') throw e;
    throw tursoError(`تعذر التحقق من نسخة Turso: ${e?.message || e}`,
      'TURSO_CORRUPT', false);
  } finally { try { check?.close(); } catch { /* مغلقة */ } }
}
async function downloadGenerationBuffer(meta, preRequests = []) {
  await ensureTables();
  const results = await pipeline(
    [...preRequests,
      exec(`SELECT c.chunk FROM __db_gen_chunks g
        JOIN __db_chunks c ON c.hash = g.hash WHERE g.gen = ? ORDER BY g.id`, [meta.gen]),
      exec('SELECT chunk FROM __db_backup_v2 WHERE gen = ? ORDER BY id', [meta.gen])],
    transferTimeoutMs(meta.size), { allowErrors: true });
  const manifestResult = results[preRequests.length];
  const legacyResult = results[preRequests.length + 1];
  const chunkResult = rowsOf(manifestResult).length ? manifestResult : legacyResult;
  if (chunkResult?.type === 'error') {
    throw tursoError(chunkResult.error?.message || 'Turso error', 'TURSO_SQL', false);
  }
  const rows = rowsOf(chunkResult);
  if (!rows.length) throw tursoError('أجزاء نسخة Turso مفقودة', 'TURSO_CORRUPT', false);
  // v450: أجزاء __db_chunks كلٌّ منها base64 مستقل بحشوه الخاص؛
  // وصلها نصيًا ثم فكها مرة واحدة يتوقف عند حشو أول جزء كامل
  // (131072 لا يقبل القسمة على 3) فتصبح كل نسخة أكبر من 128KiB
  // غير قابلة للاستعادة. الأجزاء القديمة __db_backup_v2 شرائح من
  // نص base64 واحد فتُوصل أولًا كما كانت.
  const buf = chunkResult === manifestResult
    ? Buffer.concat(rows.map((r) => Buffer.from(String(cell(r, 0) || ''), 'base64')))
    : Buffer.from(rows.map((r) => cell(r, 0)).join(''), 'base64');
  verifyBackupBuffer(buf, meta);
  return buf;
}
async function downloadToTmp(meta, dbPath, preRequests = []) {
  const buf = await downloadGenerationBuffer(meta, preRequests);
  const tmp = `${dbPath}.restore-tmp-${randomBytes(4).toString('hex')}`;
  writeFileSync(tmp, buf);
  try {
    // البصمة تثبت النقل لا سلامة المصدر: سلامة بنيوية ومراجع
    // خارجية وجداول لازمة قبل ختم الأصل أو تركيب الملف أو إصلاح
    // مؤشر Turso إلى هذا الجيل.
    verifyDownloadedDbFile(tmp);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* غير موجود */ }
    throw e;
  }
  // الأصل يُختم داخل الملف المستعاد قبل التركيب، فالفحص التالي
  // يعرف أنه مطابق لجيل Turso بلا VACUUM كامل للمقارنة.
  const basePersisted = writeBaseToFile(tmp, meta);
  if (!basePersisted) {
    try { unlinkSync(tmp); } catch { /* غير موجود */ }
    throw tursoError('تعذر ختم أصل نسخة Turso داخل الملف المستعاد',
      'TURSO_CORRUPT', false);
  }
  return { tmp, basePersisted };
}

// تسجيل history محروس بعدّ أجزاء الجيل: لو فشل جزء واستمرت رحلة
// pipeline لا يُسجَّل جيل ناقص كأنه قابل للاسترجاع.
const historyRequest = (meta, label, guardGen, chunkCount, distinctChunkCount) => exec(
  `INSERT OR REPLACE INTO __db_backup_history(gen, sha256, size, db_version, updated_at, label, full_wipe_20261230)
   SELECT ?,?,?,?,?,?,?
   WHERE (SELECT COUNT(*) FROM __db_gen_chunks WHERE gen = ?) = ?
     AND (SELECT COUNT(DISTINCT g.hash) FROM __db_gen_chunks g
          JOIN __db_chunks c ON c.hash = g.hash WHERE g.gen = ?) = ?`,
  [meta.gen, meta.sha256, meta.size, meta.version,
    meta.updatedAt || new Date().toISOString(), label, meta.fullWipe ? 1 : 0,
    guardGen, chunkCount, guardGen, distinctChunkCount]);

// بصمات الأجزاء المعروفة عند Turso: تُجلب مرة واحدة في العملية،
// وINSERT OR IGNORE يحرس ما رفعه خادم آخر بعدها.
let knownChunkHashes = null;
async function loadKnownChunkHashes() {
  if (knownChunkHashes) return knownChunkHashes;
  knownChunkHashes = new Set();
  try {
    await ensureTables();
    const results = await pipeline([exec('SELECT hash FROM __db_chunks')],
      transferTimeoutMs(1024 * 1024));
    for (const r of rowsOf(results[0])) knownChunkHashes.add(cell(r, 0));
  } catch { /* فارغة: OR IGNORE يكفي للسلامة */ }
  return knownChunkHashes;
}

// أجزاء الجيل المتغيرة وحدها + قائمة بصماته + تسجيله في history في
// رحلة واحدة. مؤشر CAS رحلة منفصلة بعد نجاحها، فلا يتحرك أبدًا
// إلى نسخة لم تكتمل أجزاؤها.
const CHUNK_BYTES = 131072;
async function generationRequests(gen, buf, historyEntries) {
  // v461: جداول الأجزاء تُجهَّز قبل أي قراءة/كتابة أجزاء دائمًا.
  await ensureTables();
  const requests = [];
  const now = new Date().toISOString();
  const parts = [];
  const distinct = new Map();
  for (let i = 0; i < buf.length; i += CHUNK_BYTES) {
    const part = buf.subarray(i, i + CHUNK_BYTES);
    const hash = createHash('sha256').update(part).digest('hex');
    parts.push(hash);
    if (!distinct.has(hash)) distinct.set(hash, part);
  }
  // v450: لا نثق بذاكرة «أجزاء معروفة» في العملية؛ نسخة أخرى قد
  // نظّفت جزءًا يتيمًا أو تلف محتواه. نتحقق الآن من وجود كل بصمة
  // في هذا الجيل وطول base64 الصحيح، ونعيد رفع الناقص/التالف.
  const existing = new Map();
  const hashes = [...distinct.keys()];
  for (let i = 0; i < hashes.length; i += 200) {
    const batch = hashes.slice(i, i + 200);
    const results = await pipeline([exec(
      `SELECT hash, length(chunk) FROM __db_chunks WHERE hash IN (${batch.map(() => '?').join(',')})`,
      batch)], SMALL_WRITE_TIMEOUT_MS);
    for (const r of rowsOf(results[0])) existing.set(cell(r, 0), Number(cell(r, 1)));
  }
  let uploadedBytes = 0;
  const fresh = new Set();
  for (const [hash, part] of distinct) {
    const encoded = part.toString('base64');
    if (existing.get(hash) !== encoded.length) {
      fresh.add(hash);
      uploadedBytes += part.length;
      requests.push(exec(
        `INSERT INTO __db_chunks(hash, chunk, created_at) VALUES(?,?,?)
         ON CONFLICT(hash) DO UPDATE SET chunk=excluded.chunk,
           created_at=excluded.created_at`,
        [hash, encoded, now]));
    }
  }
  parts.forEach((hash, id) => {
    requests.push(exec('INSERT INTO __db_gen_chunks(gen, id, hash) VALUES(?,?,?)',
      [gen, id, hash]));
  });
  for (const entry of historyEntries) {
    if (entry?.meta?.gen) {
      requests.push(historyRequest(entry.meta, entry.label || '', gen,
        parts.length, distinct.size));
    }
  }
  return {
    requests, chunkCount: parts.length, distinctChunkCount: distinct.size,
    uploadedBytes, freshHashes: fresh,
  };
}
async function preserveSnapshot(snap, label, remoteMeta = null) {
  const gen = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const entry = {
    gen, sha256: snap.hash, size: snap.buf.length, version: snap.version,
    updatedAt: new Date().toISOString(), label, fullWipe: !!snap.fullWipe,
  };
  const { requests, uploadedBytes, freshHashes } = await generationRequests(gen, snap.buf, [
    remoteMeta ? { meta: remoteMeta, label: '' } : null,
    { meta: entry, label },
  ]);
  await pipeline(requests, transferTimeoutMs(uploadedBytes));
  const check = await pipeline([exec(
    'SELECT gen FROM __db_backup_history WHERE gen = ?', [gen])],
  SMALL_WRITE_TIMEOUT_MS);
  if (!rowsOf(check[0]).length) {
    knownChunkHashes = null;
    throw tursoError('لم يُسجَّل جيل الحفظ لأن أجزاءه غير مكتملة في Turso',
      'TURSO_CORRUPT', true);
  }
  if (knownChunkHashes) for (const hash of freshHashes) knownChunkHashes.add(hash);
  return entry;
}

// تنظيف الأجيال الزائدة خارج مسار الرد: رحلة DELETE واحدة، مرة كل
// 10 دقائق، وفشله يُسجَّل فقط — الأجيال الزائدة محفوظة لا مفقودة،
// ولا يحوّل نسخًا ناجحًا إلى «فاشل» في وجه المستخدم.
let lastPruneAt = Date.now();
function schedulePrune(currentGen) {
  if (Date.now() - lastPruneAt < 10 * 60 * 1000) return false;
  lastPruneAt = Date.now();
  // الأجيال الموسومة (تعارض/قبل استعادة) محفوظة دائمًا؛ التنظيف
  // للأجيال العادية وحدها بعد أحدث BACKUP_GENERATIONS_KEPT منها.
  const keep = `SELECT gen FROM __db_backup_history
    WHERE label = '' ORDER BY updated_at DESC, gen DESC
    LIMIT -1 OFFSET ${BACKUP_GENERATIONS_KEPT}`;
  void pipeline([
    exec(`DELETE FROM __db_backup_v2 WHERE gen IN (${keep}) AND gen <> ?`, [currentGen || '']),
    exec(`DELETE FROM __db_gen_chunks WHERE gen IN (${keep}) AND gen <> ?`, [currentGen || '']),
    exec(`DELETE FROM __db_backup_history WHERE gen IN (${keep}) AND gen <> ?`, [currentGen || '']),
    // أجزاء يتيمة أقدم من يوم: مهلة تحرس رفع خادم آخر لم يُسجَّل جيله بعد
    exec(`DELETE FROM __db_chunks WHERE created_at <> ''
      AND created_at < datetime('now', '-1 day')
      AND hash NOT IN (SELECT hash FROM __db_gen_chunks)`),
  ], 5000).then(() => { knownChunkHashes = null; })
    .catch((e) => console.warn('تعذر تنظيف أجيال Turso الزائدة:', e.message));
  return true;
}

// v402: جيل المؤشر تالف/ناقص الأجزاء (لا يُستعاد أبدًا والمنصة
// تظهر فارغة): نرجع لأحدث جيل عادي محفوظ سليم فيه مستخدمون،
// ونصلح المؤشر إليه بحارس CAS على الجيل التالف نفسه، فلا نكتب
// فوق جيل أحدث سليم وصل في الأثناء. أجيال التعارض/اللقطات
// الموسومة لا تُستعاد هنا أبدًا.
function countUsersInDb(db) {
  try { return Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n); }
  catch { return -1; }
}
function countUsersInFile(path) {
  const check = new DatabaseSync(path, { readOnly: true });
  try { return Number(check.prepare('SELECT COUNT(*) AS n FROM users').get().n); }
  finally { check.close(); }
}
async function downloadFallbackGeneration(corruptMeta, dbPath) {
  const results = await pipeline([
    exec('SELECT gen, sha256, size, db_version, updated_at, label, full_wipe_20261230 FROM __db_backup_history ORDER BY updated_at DESC, gen DESC'),
  ], SMALL_WRITE_TIMEOUT_MS);
  let fallbackAttempts = 0;
  for (const r of rowsOf(results[0])) {
    const entry = {
      gen: cell(r, 0), sha256: cell(r, 1), size: Number(cell(r, 2)),
      version: Number(cell(r, 3) || 0), updatedAt: cell(r, 4) || '',
      label: cell(r, 5) || '', fullWipe: Number(cell(r, 6) || 0) === 1,
    };
    if (entry.gen === corruptMeta.gen || entry.label) continue;
    // جيل ما بعد التصفير التالف لا يُستبدل بجيل قبله أبدًا.
    if (corruptMeta.fullWipe && !entry.fullWipe) continue;
    // v454: لا تنزيل كل الأجيال المحفوظة في طلب واحد؛ أحدث خمسة
    // أجيال عادية تكفي للرجوع، والباقي للمحاولة التالية/اليدوية.
    if (++fallbackAttempts > 5) break;
    let downloaded = null;
    try {
      downloaded = await downloadToTmp(entry, dbPath);
      if (!countUsersInFile(downloaded.tmp)) {
        throw tursoError('جيل بلا مستخدمين', 'TURSO_CORRUPT', false);
      }
    } catch {
      if (downloaded?.tmp) { try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ } }
      continue;
    }
    const repair = await pipeline([exec(
      `UPDATE __db_backup_meta SET gen=?, sha256=?, size=?, db_version=?, updated_at=?, full_wipe_20261230=?
       WHERE id=1 AND gen=?`,
      [entry.gen, entry.sha256, entry.size, entry.version,
        entry.updatedAt || new Date().toISOString(), entry.fullWipe ? 1 : 0,
        corruptMeta.gen],
    )], SMALL_WRITE_TIMEOUT_MS);
    if (!affected(repair[0])) {
      try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
      return null; // تحرّك المؤشر لجيل آخر: المزامنة التالية تحسم
    }
    console.warn(`جيل Turso الحالي تالف؛ أُصلح المؤشر إلى آخر جيل سليم ${entry.gen}`);
    return { entry, downloaded };
  }
  return null;
}

// استعادة الأحدث: التنزيل والتحقق والمقبض الحي مفتوح، ولا يُغلق
// ويُستبدل الملف إلا بعد سلامة النسخة. إن تغيّر المحلي أثناء
// التنزيل يُحفظ أحدثه كجيل تعارض قبل التركيب، فلا يضيع تعديل
// وصل في المنتصف.
async function restoreRemote({
  db, dbPath, meta, base, localVersion, conflict = null, preRequests = [],
}) {
  let remote = meta;
  let downloaded = null;
  let lastError = null;
  for (let attempt = 0; attempt < 2 && !downloaded; attempt++) {
    try {
      downloaded = await downloadToTmp(remote, dbPath, attempt === 0 ? preRequests : []);
    } catch (e) {
      lastError = e;
      if (e?.code === 'TURSO_CORRUPT') {
        const fallback = await downloadFallbackGeneration(remote, dbPath).catch(() => null);
        if (fallback) {
          downloaded = fallback.downloaded;
          remote = fallback.entry;
          if (conflict) {
            conflict = { ...conflict, remoteGen: remote.gen, remoteVersion: remote.version };
          }
          break;
        }
      }
      const fresh = await readMeta({ force: true }).catch(() => null);
      if (!fresh || fresh.gen === remote.gen) break;
      remote = fresh;
      if (conflict) {
        conflict = { ...conflict, remoteGen: fresh.gen, remoteVersion: fresh.version };
      }
    }
  }
  if (!downloaded) {
    return errorResult(lastError, {
      version: remote.version, localVersion, remoteVersion: remote.version,
      dbClosed: false, dbReady: true, localIntact: true,
      conflict, preservedGen: conflict?.preservedGen || null,
    });
  }
  // v467 حارس أخير: محلي بعلامة التصفير لا يُركَّب فوقه ملف
  // بلا علامة مهما كان إصداره أو سببه.
  if (hasFullWipeMarker(db) && !hasFullWipeMarkerInFile(downloaded.tmp)) {
    try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
    return makeResult({
      status: 'success', action: 'local-newer', version: localVersion,
      localVersion, remoteVersion: remote.version, dbClosed: false,
      durable: false, needsBackup: true,
    });
  }
  // v402: جيل المؤشر سليم الأجزاء لكنه قاعدة فارغة بلا مستخدمين
  // (نسخة خادم جديد كتبت فوق المؤشر): لا نركّبه إن وُجد جيل
  // محفوظ فيه مستخدمون، بل نرجع إليه ونصلح المؤشر.
  try {
    // v467: جيل فارغ بعلامة التصفير الكامل مقصود؛ لا رجوع منه
    // إلى جيل قديم فيه مستخدمون مهما بقي في history لحظتها.
    if (!countUsersInFile(downloaded.tmp)
        && !hasFullWipeMarkerInFile(downloaded.tmp)) {
      const fallback = await downloadFallbackGeneration(remote, dbPath).catch(() => null);
      if (fallback) {
        try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
        downloaded = fallback.downloaded;
        remote = fallback.entry;
        if (conflict) {
          conflict = { ...conflict, remoteGen: remote.gen, remoteVersion: remote.version };
        }
      }
    }
  } catch (e) {
    const fallback = await downloadFallbackGeneration(remote, dbPath).catch(() => null);
    if (!fallback) {
      try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
      return errorResult(e, {
        version: remote.version, localVersion, remoteVersion: remote.version,
        dbClosed: false, dbReady: true, localIntact: true, conflict,
        preservedGen: conflict?.preservedGen || null,
      });
    }
    try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
    downloaded = fallback.downloaded;
    remote = fallback.entry;
    if (conflict) {
      conflict = { ...conflict, remoteGen: remote.gen, remoteVersion: remote.version };
    }
  }
  let expectedLocalVersion = conflict?.preservedVersion ?? localVersion;
  for (let guard = 0; guard < 3; guard++) {
    const nowVersion = safeVersion(db);
    if (nowVersion === expectedLocalVersion) break;
    try {
      const snap = snapshot(db, dbPath);
      if (snap.hash !== remote.sha256) {
        const preserved = await preserveSnapshot(snap, 'conflict:changed-during-restore', remote);
        conflict = {
          ...(conflict || {}),
          reason: conflict?.reason || 'changed-during-restore',
          baseGen: base?.gen || null, baseVersion: base?.version ?? null,
          localVersion: snap.version, remoteGen: remote.gen,
          remoteVersion: remote.version, preservedGen: preserved.gen,
          preservedVersion: preserved.version,
        };
      }
      expectedLocalVersion = snap.version;
    } catch (e) {
      try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
      return makeResult({
        status: 'conflict', action: 'conflict', version: nowVersion,
        localVersion: nowVersion, remoteVersion: remote.version,
        dbClosed: false, restored: false, dbReady: true, localIntact: true,
        conflict: {
          ...(conflict || {}), reason: 'changed-during-restore',
          remoteGen: remote.gen, remoteVersion: remote.version,
          preservedGen: conflict?.preservedGen || null,
          preserveError: e.message,
        },
        error: `تعذر حفظ التعديل المحلي قبل الاستعادة: ${e.message}`,
        errorCode: e.code || 'PRESERVE_FAILED', retryable: !!e.retryable,
        preservedGen: conflict?.preservedGen || null,
      });
    }
    if (guard === 2 && safeVersion(db) !== expectedLocalVersion) {
      try { unlinkSync(downloaded.tmp); } catch { /* لا يوجد */ }
      return makeResult({
        status: 'conflict', action: 'conflict', version: safeVersion(db),
        localVersion: safeVersion(db), remoteVersion: remote.version,
        dbClosed: false, restored: false, dbReady: true, localIntact: true,
        conflict: {
          ...(conflict || {}), reason: 'local-keeps-changing',
          remoteGen: remote.gen, remoteVersion: remote.version,
          preservedGen: conflict?.preservedGen || null,
        },
        error: 'المحلي يتغير أثناء الاستعادة؛ لم يُستبدل',
        errorCode: 'LOCAL_CHANGING', retryable: true,
        preservedGen: conflict?.preservedGen || null,
      });
    }
  }
  try { db.close(); } catch { /* مغلق */ }
  try {
    for (const suffix of ['-wal', '-shm']) {
      try { unlinkSync(dbPath + suffix); } catch { /* لا يوجد */ }
    }
    renameSync(downloaded.tmp, dbPath);
  } catch (e) {
    return errorResult(e, {
      version: remote.version, localVersion, remoteVersion: remote.version,
      dbClosed: true, dbReady: existsSync(dbPath), localIntact: existsSync(dbPath),
      conflict, preservedGen: conflict?.preservedGen || null,
    });
  }
  setBase(remote, dbPath);
  setMetaCache(remote);
  console.log(`تمت استعادة قاعدة البيانات من Turso (الإصدار ${remote.version})`);
  if (conflict) {
    return makeResult({
      status: 'conflict', action: 'restored', version: remote.version,
      localVersion: conflict.localVersion ?? localVersion,
      remoteVersion: remote.version, dbClosed: true, restored: true,
      durable: true, dbReady: true, localIntact: false,
      conflict, preservedGen: conflict.preservedGen || null,
      error: 'تعارض نسخ: حُفظ التعديل المحلي كجيل محفوظ واستُعيد الأحدث؛ التعديل الأصلي ليس في القاعدة الحالية',
      errorCode: 'TURSO_CONFLICT', retryable: true,
    });
  }
  return makeResult({
    status: 'restored', action: 'restored', version: remote.version,
    localVersion, remoteVersion: remote.version, dbClosed: true,
    restored: true, durable: true, dbReady: true, localIntact: false,
  });
}

// تعارض قبل أي كتابة: حفظ المحلي كجيل history أولًا؛ إن فشل الحفظ
// لا استعادة ولا استبدال — المحلي يبقى كما هو والنتيجة conflict.
async function conflictRestore({ db, dbPath, meta, base, localVersion, reason, snap = null }) {
  // v467: لا حفظ لجيل قبل التصفير في history بعد ثبوت علامتها.
  if (meta?.fullWipe && !hasFullWipeMarker(db)) {
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  if (hasFullWipeMarker(db) && !meta?.fullWipe) {
    return makeResult({
      status: 'success', action: 'local-newer', version: localVersion,
      localVersion, remoteVersion: meta?.version ?? null, dbClosed: false,
      durable: false, needsBackup: true,
    });
  }
  let localSnap = snap;
  if (!localSnap) {
    try { localSnap = snapshot(db, dbPath); }
    catch (e) {
      return makeResult({
        status: 'error', action: 'error', version: localVersion,
        localVersion, remoteVersion: meta.version, dbClosed: false,
        restored: false, dbReady: true, localIntact: true,
        error: `تعذر أخذ لقطة المحلي قبل الاستعادة؛ لم يُستبدل: ${e.message}`,
        errorCode: e.code || 'SNAPSHOT_FAILED', retryable: !!e.retryable,
      });
    }
  }
  if (localSnap.hash === meta.sha256) {
    setBase(meta, dbPath);
    writeBase(db, meta);
    return makeResult({
      status: 'success', action: 'unchanged', version: meta.version,
      localVersion, remoteVersion: meta.version, durable: true,
    });
  }
  let preserved;
  try {
    preserved = await preserveSnapshot(localSnap, `conflict:${reason}`, meta);
  } catch (e) {
    return makeResult({
      status: 'conflict', action: 'conflict', version: localVersion,
      localVersion, remoteVersion: meta.version, dbClosed: false,
      restored: false, dbReady: true, localIntact: true,
      conflict: {
        reason, baseGen: base?.gen || null, baseVersion: base?.version ?? null,
        localVersion: localSnap.version, remoteGen: meta.gen,
        remoteVersion: meta.version, preservedGen: null,
        preserveError: e.message,
      },
      error: `تعذر حفظ التعديل المحلي المتعارض؛ لم يُستبدل المحلي: ${e.message}`,
      errorCode: e.code || 'PRESERVE_FAILED', retryable: !!e.retryable,
    });
  }
  return restoreRemote({
    db, dbPath, meta, base, localVersion,
    conflict: {
      reason, baseGen: base?.gen || null, baseVersion: base?.version ?? null,
      localVersion: localSnap.version, remoteGen: meta.gen,
      remoteVersion: meta.version, preservedGen: preserved.gen,
      preservedVersion: preserved.version,
    },
  });
}

function adoptCurrent(db, dbPath, meta, localVersion) {
  const marker = readMarker(db);
  if (marker?.gen !== meta.gen || marker?.version !== meta.version) writeBase(db, meta);
  setBase(meta, dbPath);
  return makeResult({
    status: 'success', action: 'unchanged', version: meta.version,
    localVersion, remoteVersion: meta.version, durable: true,
  });
}

// فحص خفيف بلا تنزيل: للخادم في bootstrap/login/username-check.
// يخبر إن تحرّك Turso عن الأصل المحلي، دون لمس الملف إطلاقًا.
export async function tursoMetaStatus(db, dbPath, opts = {}) {
  if (!tursoConfigured()) {
    return {
      ok: true, status: 'disabled', configured: false, changed: false,
      needsSync: false, needsBackup: false, safeToProceed: true,
      durable: false, meta: null, base: null, localVersion: db ? safeVersion(db) : null,
    };
  }
  const localVersion = db ? safeVersion(db) : null;
  let meta;
  try {
    meta = await readMeta({
      timeoutMs: opts.timeoutMs ?? META_TIMEOUT_MS,
      maxAgeMs: opts.maxAgeMs ?? 0,
    });
  } catch (e) {
    return {
      ok: false, status: 'error', configured: true, changed: null,
      needsSync: false, needsBackup: false, safeToProceed: false,
      failClosed: true, durable: false, meta: null, base: null,
      localVersion, error: e.message, errorCode: e.code || 'TURSO_ERROR',
      retryable: !!e.retryable,
    };
  }
  const base = db ? readBase(db, dbPath) : null;
  const cls = db ? classify(meta, localVersion, base, db) : { kind: meta ? 'unknown' : 'no-meta' };
  const status = {
    current: 'current', 'local-ahead': 'local-ahead', 'no-meta': 'no-meta',
    'clean-restore': 'changed', conflict: 'conflict-risk',
    'unknown-equal': 'changed', unknown: 'unknown',
  }[cls.kind] || 'unknown';
  const changed = status === 'changed' || status === 'conflict-risk';
  return {
    ok: !changed, status, configured: true, changed,
    needsSync: changed, needsBackup: cls.kind === 'local-ahead' || cls.kind === 'no-meta',
    safeToProceed: !changed, failClosed: changed, durable: cls.kind === 'current',
    meta, base, localVersion, reason: cls.reason || null,
  };
}

// فحص قبل معالجة طلب: إن سبقتنا نسخة خادم أخرى نستعيد الأحدث أولًا
// بدل عرض بيانات قديمة أو البناء عليها. عند dbClosed=true على
// المستدعي إعادة فتح القاعدة قبل أي استخدام.
export async function tursoSyncIfNewer(db, dbPath, opts = {}) {
  const localVersion = safeVersion(db);
  if (!tursoConfigured()) {
    return makeResult({
      status: 'success', action: 'disabled', version: localVersion,
      localVersion, durable: false,
    });
  }
  let meta;
  try {
    meta = await readMeta({
      timeoutMs: opts.timeoutMs ?? META_TIMEOUT_MS,
      maxAgeMs: opts.metaMaxAgeMs ?? 0,
    });
  } catch (e) {
    console.warn('تعذر فحص إصدار Turso:', e.message);
    return errorResult(e, {
      version: localVersion, localVersion, dbClosed: false,
      dbReady: true, localIntact: true, needsSync: true,
    });
  }
  if (!meta) {
    return makeResult({
      status: 'success', action: 'no-meta', version: localVersion,
      localVersion, durable: false, needsBackup: true,
    });
  }
  await ensureChunkTablesQuietly();
  const base = readBase(db, dbPath);
  // محلي بلا مستخدمين وميتا موجودة: الاستعادة دائمًا (مع رجوع
  // لآخر جيل فيه مستخدمون إن كان جيل المؤشر فارغًا/تالفًا)، إلا
  // فراغ تصفير v467 المقصود الأحدث إصدارًا من الجيل القديم.
  if (countUsersInDb(db) === 0 && !localHasUsers(db)
      && !(hasFullWipeMarker(db) && !meta.fullWipe)) {
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  const cls = classify(meta, localVersion, base, db);
  if (cls.kind === 'current') {
    const result = adoptCurrent(db, dbPath, meta, localVersion);
    return { ...result, action: 'current' };
  }
  if (cls.kind === 'local-ahead') {
    return makeResult({
      status: 'success', action: 'local-newer', version: localVersion,
      localVersion, remoteVersion: meta.version, durable: false,
      needsBackup: true,
    });
  }
  if (cls.kind === 'clean-restore') {
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  if (cls.kind === 'unknown-equal') {
    const snap = snapshot(db, dbPath);
    if (snap.hash === meta.sha256) {
      const result = adoptCurrent(db, dbPath, meta, localVersion);
      return { ...result, action: 'current' };
    }
    return conflictRestore({
      db, dbPath, meta, base, localVersion,
      reason: 'same-version-divergent', snap,
    });
  }
  return conflictRestore({
    db, dbPath, meta, base, localVersion, reason: cls.reason,
  });
}

async function backupOnce(db, dbPath, opts = {}) {
  const localVersion = safeVersion(db);
  let meta;
  try {
    // ميتا sync قبل لحظات تكفي: CAS يحرس المؤشر إن تحرّك Turso
    // في الأثناء، فلا رحلة قراءة ثانية في كل تعديل.
    meta = await readMeta({
      timeoutMs: opts.timeoutMs ?? META_TIMEOUT_MS,
      maxAgeMs: opts.metaMaxAgeMs ?? 750,
    });
  } catch (e) {
    return errorResult(e, {
      version: localVersion, localVersion, dbClosed: false,
      dbReady: true, localIntact: true, needsBackup: true,
    });
  }
  const base = readBase(db, dbPath);
  const cls = classify(meta, localVersion, base, db);
  if (cls.kind === 'current') return adoptCurrent(db, dbPath, meta, localVersion);
  if (cls.kind === 'clean-restore') {
    // المحلي قديم نظيف: لا تعديل محلي يضيع، والاستعادة نجاح صريح
    // لا «نسخ ناجح» — action/status يميّزانه.
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  if (cls.kind === 'conflict' || cls.kind === 'unknown-equal') {
    const snap = snapshot(db, dbPath);
    if (snap.hash === meta.sha256) return adoptCurrent(db, dbPath, meta, localVersion);
    return conflictRestore({
      db, dbPath, meta, base, localVersion,
      reason: cls.kind === 'unknown-equal' ? 'same-version-divergent' : cls.reason,
      snap,
    });
  }
  // قاعدة فارغة بلا مستخدمين لا تُنسخ فوق مؤشر موجود أبدًا:
  // تُستعاد النسخة الدائمة بدل كتابة الفراغ فوقها. استثناء v467
  // وحده فراغ التصفير الكامل المعلّم الأحدث من الجيل القديم.
  if (meta && countUsersInDb(db) === 0 && !localHasUsers(db)
      && !(hasFullWipeMarker(db) && !meta.fullWipe)) {
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  // local-ahead أو لا ميتا بعد: المحلي مشتق من الأصل الحالي،
  // فالكتابة آمنة بشرط CAS على الجيل الذي قرأناه.
  const snap = snapshot(db, dbPath);
  if (meta && snap.hash === meta.sha256) {
    return adoptCurrent(db, dbPath, meta, localVersion);
  }
  const gen = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const newEntry = {
    gen, sha256: snap.hash, size: snap.buf.length, version: snap.version,
    updatedAt: new Date().toISOString(), fullWipe: !!snap.fullWipe,
  };
  const pointer = (g, chunkCount, distinctChunkCount) => (meta
    ? exec(`UPDATE __db_backup_meta SET gen=?, sha256=?, size=?, db_version=?, updated_at=?, full_wipe_20261230=?
        WHERE id=1 AND gen=? AND db_version=?
          AND (SELECT COUNT(*) FROM __db_gen_chunks WHERE gen=?) = ?
          AND (SELECT COUNT(DISTINCT gc.hash) FROM __db_gen_chunks gc
               JOIN __db_chunks c ON c.hash = gc.hash WHERE gc.gen=?) = ?
          AND EXISTS (SELECT 1 FROM __db_backup_history WHERE gen=?)`,
    [gen, snap.hash, snap.buf.length, snap.version, newEntry.updatedAt,
      newEntry.fullWipe ? 1 : 0,
      meta.gen, meta.version, g, chunkCount, g, distinctChunkCount, g])
    : exec(`INSERT INTO __db_backup_meta(id, gen, sha256, size, db_version, updated_at, full_wipe_20261230)
        SELECT 1,?,?,?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM __db_backup_meta WHERE id=1)
          AND (SELECT COUNT(*) FROM __db_gen_chunks WHERE gen=?) = ?
          AND (SELECT COUNT(DISTINCT gc.hash) FROM __db_gen_chunks gc
               JOIN __db_chunks c ON c.hash = gc.hash WHERE gc.gen=?) = ?
          AND EXISTS (SELECT 1 FROM __db_backup_history WHERE gen=?)`,
    [gen, snap.hash, snap.buf.length, snap.version, newEntry.updatedAt,
      newEntry.fullWipe ? 1 : 0,
      g, chunkCount, g, distinctChunkCount, g]));
  const { requests, chunkCount, distinctChunkCount, uploadedBytes, freshHashes } = await generationRequests(gen, snap.buf, [
    meta ? { meta, label: '' } : null,
    { meta: newEntry, label: '' },
  ]);
  try {
    await pipeline(requests, transferTimeoutMs(uploadedBytes));
    if (knownChunkHashes) for (const hash of freshHashes) knownChunkHashes.add(hash);
  } catch (e) {
    // فشل رفع الأجزاء: المؤشر لم يُرسل أصلًا، فلا نجاح مُدّعى
    // والمحلي سليم؛ الجيل الناقص غير مسجل في history (حارس العدّ).
    return errorResult(e, {
      version: snap.version, localVersion: snap.version,
      remoteVersion: meta?.version ?? null, dbClosed: false,
      dbReady: true, localIntact: true,
    });
  }
  let results;
  try {
    results = await pipeline([pointer(gen, chunkCount, distinctChunkCount)], SMALL_WRITE_TIMEOUT_MS);
  } catch (e) {
    // مهلة/شبكة أثناء CAS: النتيجة مجهولة (قد يكون المؤشر تحرّك)،
    // فلا نجاح مُدّعى؛ الفحص التالي يطابق الجيل/البصمة ويتبنّاه.
    metaCache.known = false;
    return errorResult(e, {
      version: snap.version, localVersion: snap.version,
      remoteVersion: meta?.version ?? null, dbClosed: false,
      dbReady: true, localIntact: true, preservedGen: gen,
      outcomeUnknown: !!e.retryable,
    });
  }
  if (affected(results[0])) {
    setBase(newEntry, dbPath);
    setMetaCache(newEntry);
    writeBase(db, newEntry);
    schedulePrune(gen);
    console.log(`تم النسخ الاحتياطي إلى Turso (الإصدار ${snap.version})`);
    return makeResult({
      status: 'success', action: 'backed-up', version: snap.version,
      localVersion: snap.version, remoteVersion: snap.version,
      durable: true, preservedGen: gen,
    });
  }
  // خسرنا CAS أو لم يتحرك المؤشر: جيلنا محفوظ في history أصلًا
  // (لا يُحذف)، ونقرأ الميتا الطازجة للتمييز.
  let fresh;
  try { fresh = await readMeta({ force: true }); }
  catch (e) {
    return errorResult(e, {
      version: snap.version, localVersion: snap.version,
      remoteVersion: meta?.version ?? null, dbClosed: false,
      dbReady: true, localIntact: true, preservedGen: gen,
      outcomeUnknown: true,
    });
  }
  if (fresh?.gen === gen) {
    // كتابتنا وصلت فعلًا رغم رد CAS (سباق/إعادة): نجاح حقيقي.
    setBase(newEntry, dbPath);
    writeBase(db, newEntry);
    schedulePrune(gen);
    return makeResult({
      status: 'success', action: 'backed-up', version: snap.version,
      localVersion: snap.version, remoteVersion: snap.version,
      durable: true, preservedGen: gen,
    });
  }
  if (!fresh || (meta && fresh.gen === meta.gen && fresh.version === meta.version)) {
    knownChunkHashes = null;
    return makeResult({
      status: 'error', action: 'error', version: snap.version,
      localVersion: snap.version, remoteVersion: fresh?.version ?? null,
      dbClosed: false, dbReady: true, localIntact: true,
      preservedGen: gen, retryable: true,
      error: 'لم يتحرك مؤشر Turso ولم يتقدم جيل آخر؛ المحلي سليم ولم يُنسخ',
      errorCode: 'CAS_NOT_MOVED',
    });
  }
  console.warn('رُفض النسخ إلى Turso: سبقتنا نسخة خادم أخرى — التعديل المحلي محفوظ كجيل وتُستعاد الأحدث');
  return restoreRemote({
    db, dbPath, meta: fresh, base, localVersion: snap.version,
    conflict: {
      reason: 'cas-lost', baseGen: base?.gen || meta?.gen || null,
      baseVersion: base?.version ?? meta?.version ?? null,
      localVersion: snap.version, remoteGen: fresh.gen,
      remoteVersion: fresh.version, preservedGen: gen,
      preservedVersion: snap.version,
    },
    preRequests: [exec(
      'UPDATE __db_backup_history SET label = ? WHERE gen = ?',
      ['conflict:cas-lost', gen])],
  });
}

let backingState = null;
// يعيد عقد النتائج أعلاه. عند dbClosed=true أُغلق مقبض db واستُبدل
// الملف؛ على المستدعي إعادة فتح القاعدة قبل أي استخدام، وعند
// status='conflict' لا يُحسب تعديل الطلب محفوظًا مهما كان dbReady.
export function tursoBackupNow(db, dbPath, opts = {}) {
  if (!tursoConfigured()) {
    const localVersion = safeVersion(db);
    return Promise.resolve(makeResult({
      status: 'success', action: 'disabled', version: localVersion,
      localVersion, durable: false,
    }));
  }
  if (backingState) {
    if (backingState.dbPath === dbPath) {
      backingState.dirty = true;
      return backingState.promise;
    }
    return backingState.promise.catch(() => {})
      .then(() => tursoBackupNow(db, dbPath, opts));
  }
  const state = { dbPath, dirty: false, promise: null };
  state.promise = (async () => {
    try {
      let result;
      do {
        state.dirty = false;
        result = await backupOnce(db, dbPath, opts);
      } while (state.dirty && !result.dbClosed
        && result.status === 'success');
      if (state.dirty) {
        result = { ...result, dirtyDuringBackup: true };
        if (result.status === 'restored') {
          // تعديل وصل أثناء استعادة نظيفة قد لا يكون في الملف
          // الحالي: لا نجاح مُدّعى له.
          result = {
            ...result, ok: false, status: 'conflict',
            safeToProceed: false, failClosed: true,
            conflict: {
              reason: 'dirty-during-restore',
              localVersion: result.localVersion,
              remoteGen: null, remoteVersion: result.remoteVersion,
              preservedGen: null,
            },
            error: 'وصل تعديل أثناء الاستعادة؛ لا يُحسب محفوظًا',
            errorCode: 'TURSO_CONFLICT', retryable: true,
          };
        }
      }
      return result;
    } catch (e) {
      console.warn('تعذر النسخ إلى Turso:', e.message);
      const localVersion = safeVersion(db);
      return errorResult(e, {
        version: localVersion, localVersion, dbClosed: false,
        dbReady: true, localIntact: true,
      });
    } finally {
      if (backingState === state) backingState = null;
    }
  })();
  backingState = state;
  return state.promise;
}

let backupSoonTimer = null;
export function tursoBackupSoon(db, dbPath, onRestore) {
  if (!tursoConfigured()) return;
  clearTimeout(backupSoonTimer);
  backupSoonTimer = setTimeout(() => {
    void tursoBackupNow(db, dbPath).then((r) => {
      if (onRestore && (r.dbClosed || r.status === 'conflict' || r.status === 'error')) {
        onRestore(r);
      }
    });
  }, 4000).unref?.();
}

// ---------- الأجيال والاسترجاع اليدوي ----------
// قائمة الأجيال المتاحة للاسترجاع (الحالي + المحفوظة)، للمدير فقط.
// رحلة واحدة: الميتا + history معًا، وDDL عند غياب الجداول فقط.
export async function tursoListGenerations() {
  if (!tursoConfigured()) return { configured: false, generations: [] };
  const select = () => pipeline([
    exec(META_SELECT),
    exec('SELECT gen, sha256, size, db_version, updated_at, label, full_wipe_20261230 FROM __db_backup_history ORDER BY updated_at DESC, gen DESC'),
  ], SMALL_WRITE_TIMEOUT_MS);
  let results;
  try { results = await select(); }
  catch (e) {
    if (!/no such (table|column)/i.test(e.message || '')) throw e;
    tablesEnsured = false;
    await ensureTables();
    results = await select();
  }
  const meta = metaFromResult(results[0]);
  setMetaCache(meta);
  const byGen = new Map();
  for (const r of rowsOf(results[1])) {
    byGen.set(cell(r, 0), {
      gen: cell(r, 0), sha256: cell(r, 1), size: Number(cell(r, 2)),
      version: Number(cell(r, 3) || 0), updatedAt: cell(r, 4) || '',
      label: cell(r, 5) || '', fullWipe: Number(cell(r, 6) || 0) === 1,
      current: false,
    });
  }
  if (meta) {
    byGen.set(meta.gen, { ...meta, label: byGen.get(meta.gen)?.label || '', current: true });
  }
  return {
    configured: true, currentGen: meta?.gen || null,
    generations: [...byGen.values()]
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
  };
}
// تنزيل جيل محدد إلى ملف والتحقق منه كاملًا دون لمس القاعدة الحية.
export async function tursoDownloadGeneration(gen, destPath) {
  if (!tursoConfigured()) throw new Error('Turso غير مربوط في بيئة الخادم');
  const results = await pipeline([
    exec(META_SELECT),
    exec('SELECT gen, sha256, size, db_version, updated_at, label, full_wipe_20261230 FROM __db_backup_history WHERE gen = ?', [gen]),
  ], SMALL_WRITE_TIMEOUT_MS);
  const meta = metaFromResult(results[0]);
  setMetaCache(meta);
  const row = rowsOf(results[1]).find((r) => cell(r, 0) === gen);
  const entry = meta?.gen === gen ? { ...meta, label: row ? cell(row, 5) || '' : '', current: true }
    : row ? {
      gen: cell(row, 0), sha256: cell(row, 1), size: Number(cell(row, 2)),
      version: Number(cell(row, 3) || 0), updatedAt: cell(row, 4) || '',
      label: cell(row, 5) || '', fullWipe: Number(cell(row, 6) || 0) === 1,
      current: false,
    } : null;
  if (!entry) throw new Error('جيل النسخة الاحتياطية غير موجود');
  if (meta?.fullWipe && !entry.fullWipe) {
    throw new Error('جيل قبل التصفير الكامل v467 محظور ولا يُسترجع');
  }
  const buf = await downloadGenerationBuffer(entry);
  writeFileSync(destPath, buf);
  try { verifyDownloadedDbFile(destPath); }
  catch (e) {
    try { unlinkSync(destPath); } catch { /* غير موجود */ }
    throw e;
  }
  const check = new DatabaseSync(destPath, { readOnly: true });
  try {
    const count = (table) => {
      try { return Number(check.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n); }
      catch { return null; }
    };
    return {
      ...entry, integrity: 'ok',
      counts: {
        orders: count('orders'), users: count('users'),
        shipments: count('company_shipments'), payouts: count('payouts'),
      },
    };
  } finally { check.close(); }
}
// لقطة قسرية للحالة الحالية كجيل محفوظ دون تحريك مؤشر الميتا:
// رحلة قراءة ميتا + رحلة كتابة واحدة (أجزاء + تسجيل الجيلين).
export async function tursoSnapshotNow(db, dbPath, label = 'pre-restore') {
  if (!tursoConfigured()) return { ok: false, status: 'disabled', action: 'disabled' };
  const meta = await readMeta({ maxAgeMs: 750 });
  const snap = snapshot(db, dbPath);
  const entry = await preserveSnapshot(snap, label, meta);
  schedulePrune(meta?.gen);
  return {
    ok: true, status: 'success', action: 'snapshot', ...entry,
    remoteGen: meta?.gen || null, remoteVersion: meta?.version ?? null,
  };
}
// v467 ميلود: بعد نسخ قاعدة التصفير الفارغة إلى مؤشر Turso،
// تُحذف كل الأجيال والأجزاء وحجوزات أسماء المستخدمين السابقة،
// فلا تبقى بيانات قديمة قابلة للاسترجاع في history. الجيل الحالي
// الفارغ وحده يبقى، والتحقق بعدّ الصفوف جزء من النتيجة.
export async function tursoPurgeAllExceptCurrent() {
  if (!tursoConfigured()) {
    return { ok: false, status: 'disabled', error: 'Turso غير مربوط' };
  }
  await ensureTables({ claims: true });
  const meta = await readMeta({ force: true, timeoutMs: 10000 });
  if (!meta?.gen) throw tursoError('لا جيل حالي في Turso لحذف ما عداه', 'TURSO_CORRUPT', false);
  const results = await pipeline([
    exec('DELETE FROM __db_backup_v2 WHERE gen <> ?', [meta.gen]),
    exec('DELETE FROM __db_gen_chunks WHERE gen <> ?', [meta.gen]),
    exec('DELETE FROM __db_backup_history WHERE gen <> ?', [meta.gen]),
    exec(`DELETE FROM __db_chunks
      WHERE hash NOT IN (SELECT hash FROM __db_gen_chunks WHERE gen = ?)`, [meta.gen]),
    exec('DELETE FROM __username_claims'),
    exec(`SELECT
      (SELECT COUNT(*) FROM __db_backup_history),
      (SELECT COUNT(*) FROM __db_gen_chunks WHERE gen <> ?),
      (SELECT COUNT(*) FROM __db_backup_v2),
      (SELECT COUNT(*) FROM __username_claims),
      (SELECT COUNT(*) FROM __db_chunks),
      (SELECT COUNT(DISTINCT hash) FROM __db_gen_chunks WHERE gen = ?)`,
    [meta.gen, meta.gen]),
  ], 30000);
  const row = rowsOf(results[5])[0] || [];
  const counts = {
    historyGenerations: Number(cell(row, 0) || 0),
    otherGenerationChunks: Number(cell(row, 1) || 0),
    legacyChunks: Number(cell(row, 2) || 0),
    usernameClaims: Number(cell(row, 3) || 0),
    chunks: Number(cell(row, 4) || 0),
    currentChunks: Number(cell(row, 5) || 0),
  };
  knownChunkHashes = null;
  setMetaCache(meta);
  const ok = counts.historyGenerations === 1
    && counts.otherGenerationChunks === 0
    && counts.legacyChunks === 0
    && counts.usernameClaims === 0
    && counts.chunks === counts.currentChunks;
  if (!ok) {
    throw tursoError(`بقيت بيانات Turso قديمة بعد الحذف: ${JSON.stringify(counts)}`,
      'TURSO_PURGE_INCOMPLETE', true);
  }
  return { ok: true, status: 'success', action: 'purged', version: meta.version, counts };
}
// بقايا سباق النشر بعد التصفير: نسخة v466 دافئة قد تحفظ جيلًا
// قديمًا أو حجز اسم بعد الحذف الأول. قبل إنشاء الحساب الأول
// يفحص الإقلاع هذه العدّادات وينظّفها، وبعد بدء البيانات
// الجديدة لا يمسّ تاريخ النسخ العادي.
export async function tursoWipeResidueCounts() {
  if (!tursoConfigured()) return null;
  await ensureTables({ claims: true });
  const meta = await readMeta({ force: true, timeoutMs: 10000 });
  if (!meta?.gen) return { currentFullWipe: false, historyGenerations: 0,
    otherGenerationChunks: 0, legacyChunks: 0, usernameClaims: 0 };
  const results = await pipeline([exec(`SELECT
    (SELECT COUNT(*) FROM __db_backup_history),
    (SELECT COUNT(*) FROM __db_gen_chunks WHERE gen <> ?),
    (SELECT COUNT(*) FROM __db_backup_v2 WHERE gen <> ?),
    (SELECT COUNT(*) FROM __username_claims)`, [meta.gen, meta.gen])],
  SMALL_WRITE_TIMEOUT_MS);
  const row = rowsOf(results[0])[0] || [];
  return {
    currentFullWipe: !!meta.fullWipe,
    historyGenerations: Number(cell(row, 0) || 0),
    otherGenerationChunks: Number(cell(row, 1) || 0),
    legacyChunks: Number(cell(row, 2) || 0),
    usernameClaims: Number(cell(row, 3) || 0),
  };
}
// استعادة مفصّلة بلا مقبض حي: لا استبدال فوق محلي متفرّع قبل حفظه،
// ولا ابتلاع للخطأ — النتيجة بعقد status نفسه.
export async function tursoRestoreDetailed(dbPath, opts = {}) {
  if (!tursoConfigured()) {
    return makeResult({
      status: 'error', action: 'disabled', error: 'Turso غير مربوط',
      errorCode: 'TURSO_DISABLED', dbReady: existsSync(dbPath),
    });
  }
  let meta;
  try { meta = await readMeta({ force: true, timeoutMs: opts.timeoutMs ?? META_TIMEOUT_MS }); }
  catch (e) { return errorResult(e, { dbReady: existsSync(dbPath), localIntact: true }); }
  if (!meta) {
    return makeResult({
      status: 'success', action: 'no-meta', dbReady: existsSync(dbPath),
      durable: false, needsBackup: true,
    });
  }
  if (!existsSync(dbPath)) {
    let downloaded;
    try { downloaded = await downloadToTmp(meta, dbPath); }
    catch (e) {
      const fallback = e?.code === 'TURSO_CORRUPT'
        ? await downloadFallbackGeneration(meta, dbPath).catch(() => null) : null;
      if (!fallback) return errorResult(e, { dbReady: false, localIntact: false });
      downloaded = fallback.downloaded;
      meta = fallback.entry;
    }
    renameSync(downloaded.tmp, dbPath);
    setBase(meta, dbPath);
    return makeResult({
      status: 'restored', action: 'restored', version: meta.version,
      remoteVersion: meta.version, dbClosed: true, restored: true,
      durable: true, localIntact: false,
    });
  }
  let db;
  try {
    db = new DatabaseSync(dbPath);
    // فتح ملف تالف قد لا يرمي حتى أول قراءة بنيوية.
    verifyDownloadedDbFile(dbPath, { structuralOnly: true });
  } catch (e) {
    try { db?.close(); } catch { /* مغلقة */ }
    // محلي تالف وميتا سليمة: عزل التالف باسمه وتاريخه (لا حذف)،
    // ثم تنزيل جيل Turso المتحقق منه وتركيبه. فشل التنزيل يعيد
    // المعزول مكانه ويفشل مغلقًا؛ لا إقلاع بقاعدة فارغة أبدًا.
    const quarantine = `${dbPath}.corrupt-${Date.now()}`;
    try {
      renameSync(dbPath, quarantine);
      for (const suffix of ['-wal', '-shm']) {
        try { renameSync(dbPath + suffix, quarantine + suffix); } catch { /* لا يوجد */ }
      }
      let downloaded;
      try { downloaded = await downloadToTmp(meta, dbPath); }
      catch (downloadError) {
        const fallback = downloadError?.code === 'TURSO_CORRUPT'
          ? await downloadFallbackGeneration(meta, dbPath).catch(() => null) : null;
        if (!fallback) throw downloadError;
        downloaded = fallback.downloaded;
        meta = fallback.entry;
      }
      renameSync(downloaded.tmp, dbPath);
      setBase(meta, dbPath);
      return makeResult({
        status: 'restored', action: 'restored-corrupt-local',
        version: meta.version, remoteVersion: meta.version,
        dbClosed: true, restored: true, durable: true,
        localIntact: false, quarantinedPath: quarantine,
      });
    } catch (restoreError) {
      try {
        if (!existsSync(dbPath) && existsSync(quarantine)) {
          renameSync(quarantine, dbPath);
          for (const suffix of ['-wal', '-shm']) {
            try { renameSync(quarantine + suffix, dbPath + suffix); } catch { /* لا يوجد */ }
          }
        }
      } catch { /* يبقى المعزول باسمه للفحص */ }
      return errorResult(restoreError, {
        dbReady: false, localIntact: existsSync(dbPath),
        quarantinedPath: existsSync(quarantine) ? quarantine : null,
      });
    }
  }
  const localVersion = safeVersion(db);
  const base = readBase(db, dbPath);
  // v458 ميلود: استعادة نسخة معزولة فارغة (بلا مستخدمين وبلا
  // بيانات عمل، بذور إقلاع فقط) كانت تدخل تصنيف تعارض/تقدّم
  // محلي فتُجبَر على حفظ فراغها كجيل قبل الاستعادة، وأي فشل حفظ
  // يبقيها معزولة ترد 503 على كل API. الفارغة حقًا استعادة
  // نظيفة مباشرة هنا كما في tursoSyncIfNewer حرفيًا.
  if (countUsersInDb(db) === 0 && !localHasUsers(db)
      && !(hasFullWipeMarker(db) && !meta.fullWipe)) {
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  // فراغ تصفير v467 أحدث من مؤشر Turso: المحلي هو الحقيقة
  // المنتظرة النسخ، فلا حفظ تعارض ولا استعادة جيل قديم فوقه.
  if (hasFullWipeMarker(db) && !meta.fullWipe) {
    try { db.close(); } catch { /* مغلقة */ }
    return makeResult({
      status: 'success', action: 'local-newer', version: localVersion,
      localVersion, remoteVersion: meta.version, dbClosed: true,
      durable: false, needsBackup: true,
    });
  }
  const cls = classify(meta, localVersion, base, db);
  if (cls.kind === 'current') {
    const result = adoptCurrent(db, dbPath, meta, localVersion);
    try { db.close(); } catch { /* مغلقة */ }
    return { ...result, action: 'current', dbClosed: true };
  }
  if (cls.kind === 'clean-restore') {
    return restoreRemote({ db, dbPath, meta, base, localVersion });
  }
  let snap;
  try { snap = snapshot(db, dbPath); }
  catch (e) {
    try { db.close(); } catch { /* مغلقة */ }
    return errorResult(e, { dbReady: true, localIntact: true, dbClosed: true });
  }
  if (snap.hash === meta.sha256) {
    const result = adoptCurrent(db, dbPath, meta, localVersion);
    try { db.close(); } catch { /* مغلقة */ }
    return { ...result, action: 'current', dbClosed: true };
  }
  return conflictRestore({
    db, dbPath, meta, base, localVersion,
    reason: cls.kind === 'local-ahead' ? 'local-ahead-of-remote'
      : cls.kind === 'unknown-equal' ? 'same-version-divergent' : cls.reason,
    snap,
  });
}
// توافق رجعي: true عند استعادة/مطابقة، false عند غياب نسخة،
// وخطأ مرمي عند فشل/تعارض بدل false الصامتة (fail-open سابقًا).
export async function tursoRestore(dbPath) {
  const result = await tursoRestoreDetailed(dbPath);
  if (result.status === 'restored' || result.action === 'current') return true;
  if (result.action === 'no-meta' || result.errorCode === 'TURSO_DISABLED') return false;
  throw Object.assign(new Error(result.error || 'تعذرت الاستعادة من Turso'), { result });
}

// ---------- حجز اسم المستخدم ذريًا ----------
// التسجيل لا يحتاج مزامنة/نسخ القاعدة كاملة لضمان فرادة الاسم:
// حجز صغير في Turso بمفتاح الاسم، مشروط بأن ميتا Turso ما زالت
// عند الأصل الذي يعرفه هذا الخادم (وإلا فالمحلي قديم وقد يحمل
// اسمًا مسجلًا قبل نظام الحجز، فيجب المزامنة ثم إعادة المحاولة).
const SEED_MARKER = '__seed_complete__';
const normalizeUsername = (username) => String(username || '').trim().toLowerCase();
function usernameResult(status, username, extra = {}) {
  const ok = status === 'available' || status === 'claimed' || status === 'released';
  return {
    ok, status, username, available: status === 'available' ? true
      : status === 'taken' ? false : null,
    safeToProceed: ok, failClosed: !ok, ...extra,
  };
}
export async function tursoCheckUsername(db, dbPath, username, opts = {}) {
  const name = normalizeUsername(username);
  if (!name) return usernameResult('invalid', name);
  if (!tursoConfigured()) return usernameResult('disabled', name, { configured: false });
  const select = () => pipeline([
    exec('SELECT claim_id, created_at FROM __username_claims WHERE username = ?', [name]),
    exec(META_SELECT),
    exec('SELECT claim_id FROM __username_claims WHERE username = ?', [SEED_MARKER]),
  ], opts.timeoutMs ?? USERNAME_TIMEOUT_MS, { allowErrors: true });
  let results;
  try {
    results = await select();
    if (results[0]?.type === 'error'
      && /no such table/i.test(results[0].error?.message || '')) {
      claimsEnsured = false;
      await ensureTables({ claims: true });
      results = await select();
    }
  } catch (e) {
    return usernameResult('error', name, {
      error: e.message, errorCode: e.code || 'TURSO_ERROR',
      retryable: !!e.retryable,
    });
  }
  if (results[0]?.type === 'error') {
    return usernameResult('error', name, {
      error: results[0].error?.message || 'Turso error',
      errorCode: 'TURSO_SQL', retryable: false,
    });
  }
  const meta = results[1]?.type === 'error' ? null : metaFromResult(results[1]);
  if (results[1]?.type !== 'error') setMetaCache(meta);
  const base = db ? readBase(db, dbPath) : null;
  // بعد بذر كامل مرة واحدة يصير سجل الحجز مرجع الفرادة وحده:
  // التسجيلات اللاحقة تحجز أسماءها ذريًا، فلا حاجة لمزامنة القاعدة
  // كاملة لفحص اسم حتى لو قدمت النسخة المحلية.
  const seeded = rowsOf(results[2]).length > 0;
  const stale = !seeded && (meta ? base?.gen !== meta.gen : !!base?.gen);
  if (rowsOf(results[0]).length) {
    return usernameResult('taken', name, { stale, seeded, meta, base });
  }
  if (stale) {
    // لا «متاح» من نسخة قديمة: الخادم يزامن أو يرد «جارٍ التحقق».
    return usernameResult('stale', name, { meta, base, needsSync: true });
  }
  return usernameResult('available', name, { seeded, meta, base, claimRequired: true });
}
export async function tursoClaimUsername(db, dbPath, username, claimId, opts = {}) {
  const name = normalizeUsername(username);
  if (!name) return usernameResult('invalid', name);
  if (!tursoConfigured()) return usernameResult('disabled', name, { configured: false });
  const id = String(claimId || randomBytes(12).toString('hex'));
  try {
    await ensureTables({ claims: true });
    const base = db ? readBase(db, dbPath) : null;
    const results = await pipeline([exec(
      `INSERT INTO __username_claims(username, claim_id, created_at)
       SELECT ?, ?, ?
       WHERE (? IS NULL AND NOT EXISTS (SELECT 1 FROM __db_backup_meta WHERE id = 1))
          OR EXISTS (SELECT 1 FROM __db_backup_meta WHERE id = 1 AND gen = ?)
          OR EXISTS (SELECT 1 FROM __username_claims WHERE username = '__seed_complete__')
       ON CONFLICT(username) DO NOTHING`,
      [name, id, new Date().toISOString(), base?.gen || null, base?.gen || null],
    )], opts.timeoutMs ?? USERNAME_TIMEOUT_MS);
    if (affected(results[0])) {
      return usernameResult('claimed', name, { claimId: id, base });
    }
    const check = await tursoCheckUsername(db, dbPath, name, opts);
    if (check.status === 'taken') {
      const owner = await pipeline([
        exec('SELECT claim_id FROM __username_claims WHERE username = ?', [name]),
      ], opts.timeoutMs ?? USERNAME_TIMEOUT_MS).catch(() => []);
      if (cell(rowsOf(owner[0])[0], 0) === id) {
        return usernameResult('claimed', name, { claimId: id, base, idempotent: true });
      }
      return usernameResult('taken', name, { claimId: id, base });
    }
    return usernameResult('stale', name, {
      claimId: id, base, meta: check.meta || null, needsSync: true,
    });
  } catch (e) {
    return usernameResult('error', name, {
      claimId: id, error: e.message, errorCode: e.code || 'TURSO_ERROR',
      retryable: !!e.retryable,
    });
  }
}
// تحرير الحجز عند فشل التسجيل قبل قيام مساحة العمل فقط، وبنفس
// claimId حصرًا. بعد نجاح إنشاء المساحة لا يُحرَّر حتى لو تعارض
// النسخ: الاسم محفوظ في جيل التعارض والحجز يمنع تسجيله ثانية.
export async function tursoReleaseUsernameClaim(username, claimId, opts = {}) {
  const name = normalizeUsername(username);
  if (!name || !claimId) return usernameResult('invalid', name);
  if (!tursoConfigured()) return usernameResult('disabled', name, { configured: false });
  try {
    await ensureTables({ claims: true });
    const results = await pipeline([
      exec('DELETE FROM __username_claims WHERE username = ? AND claim_id = ?', [name, String(claimId)]),
    ], opts.timeoutMs ?? USERNAME_TIMEOUT_MS);
    return usernameResult(affected(results[0]) ? 'released' : 'not-owned', name,
      { claimId: String(claimId) });
  } catch (e) {
    return usernameResult('error', name, {
      claimId: String(claimId), error: e.message,
      errorCode: e.code || 'TURSO_ERROR', retryable: !!e.retryable,
    });
  }
}
// بذر حجوزات الأسماء الموجودة أصلًا (قبل نظام الحجز) من قاعدة
// مطابقة لميتا Turso فقط: الشرط على جيل الأصل يمنع بذرًا من نسخة
// قديمة يعيد اسمًا حُذف/تغيّر في الأحدث. رحلة واحدة لكل الدفعة.
export async function tursoSeedUsernameClaims(db, dbPath, usernames, opts = {}) {
  if (!tursoConfigured()) return { ok: false, status: 'disabled', seeded: 0, seededComplete: false };
  const names = [...new Set((usernames || []).map(normalizeUsername)
    .filter((n) => n && n !== SEED_MARKER))];
  try {
    await ensureTables({ claims: true });
  } catch (e) {
    return { ok: false, status: 'error', seeded: 0, seededComplete: false,
      error: e.message, errorCode: e.code || 'TURSO_ERROR', retryable: !!e.retryable };
  }
  const base = db ? readBase(db, dbPath) : null;
  const claimId = `seed:${base?.gen || 'local'}`;
  const now = new Date().toISOString();
  const currentBase = `(? IS NULL AND NOT EXISTS (SELECT 1 FROM __db_backup_meta WHERE id = 1))
          OR EXISTS (SELECT 1 FROM __db_backup_meta WHERE id = 1 AND gen = ?)`;
  let seeded = 0;
  for (let i = 0; i < names.length; i += 200) {
    let results;
    try {
      results = await pipeline(names.slice(i, i + 200).map((name) => exec(
        `INSERT INTO __username_claims(username, claim_id, created_at)
         SELECT ?, ?, ? WHERE ${currentBase}
         ON CONFLICT(username) DO NOTHING`,
        [name, claimId, now, base?.gen || null, base?.gen || null],
      )), SMALL_WRITE_TIMEOUT_MS);
    } catch (e) {
      return { ok: false, status: 'error', seeded, seededComplete: false,
        error: e.message, errorCode: e.code || 'TURSO_ERROR', retryable: !!e.retryable };
    }
    seeded += results.reduce((sum, r) => sum + affected(r), 0);
  }
  // علامة الاكتمال بعد نجاح كل الدفعات فقط، وبشرط الأصل الحالي:
  // بها يصير سجل الحجز مرجعًا بلا مزامنة قاعدة كاملة لاحقًا.
  // على الخادم تمرير كل أسماء users ومالكي workspaces، وإلا فالعلامة كاذبة.
  let marker;
  try {
    marker = await pipeline([exec(
      `INSERT INTO __username_claims(username, claim_id, created_at)
       SELECT ?, ?, ? WHERE ${currentBase}
       ON CONFLICT(username) DO UPDATE SET claim_id = excluded.claim_id,
         created_at = excluded.created_at`,
      [SEED_MARKER, base?.gen || 'local', now, base?.gen || null, base?.gen || null],
    )], SMALL_WRITE_TIMEOUT_MS);
  } catch (e) {
    return { ok: false, status: 'error', seeded, seededComplete: false,
      error: e.message, errorCode: e.code || 'TURSO_ERROR', retryable: !!e.retryable };
  }
  const seededComplete = affected(marker[0]) > 0;
  return {
    ok: seededComplete, status: seededComplete ? 'success' : 'stale',
    seeded, seededComplete, base,
  };
}

export const localDbHasData = (dbPath) => {
  if (!existsSync(dbPath)) return false;
  try {
    const local = new DatabaseSync(dbPath, { readOnly: true });
    try { return Number(local.prepare('SELECT COUNT(*) AS n FROM users').get().n) > 0; }
    finally { local.close(); }
  } catch { return true; }
};
