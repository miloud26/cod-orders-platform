// نسخ احتياطي دائم لقاعدة SQLite في Turso (libSQL) عبر HTTP، مع حماية من
// كتابة نسخة خادم قديمة فوق بيانات أحدث: لكل قاعدة dbVersion في settings
// يُزاد عند كل تعديل ويُحفظ مع ميتا Turso. إن كانت نسخة Turso أحدث — أو
// تغيّر جيلها منذ آخر نسخة عرفتها هذه العملية — يُرفض النسخ وتُستعاد الأحدث.
// تُحفظ القاعدة مقسمة تحت "جيل" جديد، ولا يتحرك مؤشر الميتا إلا بشرط أن
// يكون الجيل القديم هو نفسه الذي قُرئ قبل الكتابة (مقارنة وتبديل ذريان)،
// فلا يفوز آخر كاتب في سباق بين نسخ Vercel المتعددة.
import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getDbVersion } from './db.js';

const URL_ = () => (process.env.TURSO_DATABASE_URL || '').replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
const TOKEN = () => process.env.TURSO_AUTH_TOKEN || '';
export const tursoConfigured = () => !!(URL_() && TOKEN());

async function pipeline(requests, timeoutMs = 10000) {
  const res = await fetch(`${URL_()}/v2/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Turso HTTP ${res.status}`);
  const err = (data.results || []).find((r) => r.type === 'error');
  if (err) throw new Error(err.error?.message || 'Turso error');
  return data.results || [];
}
const exec = (sql, args = []) => ({
  type: 'execute',
  stmt: { sql, args: args.map((v) => typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) }) },
});
const CREATE = [
  exec('CREATE TABLE IF NOT EXISTS __db_backup_v2 (gen TEXT NOT NULL, id INTEGER NOT NULL, chunk TEXT NOT NULL, PRIMARY KEY (gen, id))'),
  exec('CREATE TABLE IF NOT EXISTS __db_backup_meta (id INTEGER PRIMARY KEY CHECK (id = 1), gen TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, db_version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)'),
  // أجيال محفوظة للاسترجاع: قبل هذا الجدول كان الجيل السابق يُحذف فور
  // تحرك المؤشر، فلا توجد نسخة قبل آخر تعديل. الآن نحتفظ بآخر 30 جيلًا.
  exec('CREATE TABLE IF NOT EXISTS __db_backup_history (gen TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size INTEGER NOT NULL, db_version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, label TEXT NOT NULL DEFAULT \'\')'),
];
export const BACKUP_GENERATIONS_KEPT = 30;
const cell = (row, i) => row?.[i]?.value;
const affected = (result) => Number(result?.response?.result?.affected_row_count || 0);

// آخر جيل/بصمة عرفتهما هذه العملية: بهما نعرف إن غيّرت نسخة خادم أخرى
// قاعدة Turso منذ آخر مزامنة لنا، حتى لو تساوى رقم الإصدار أو تقدّم محليًا
// بتعديلات فرعية لم تُنسخ بعد.
let lastBackedUpHash = null;
let lastKnownGen = null;
let lastKnownVersion = 0;

let tablesEnsured = false;
async function ensureTables() {
  if (tablesEnsured) return;
  await pipeline(CREATE);
  await pipeline([exec('ALTER TABLE __db_backup_meta ADD COLUMN db_version INTEGER NOT NULL DEFAULT 0')]).catch(() => { /* موجود */ });
  tablesEnsured = true;
}
// قراءة الميتا هي فحص كل طلب/إقلاع: SELECT واحد بمهلة قصيرة، بلا DDL
// (CREATE/ALTER) في المسار الساخن — الـDDL عند كل إقلاع بارد كان ينتظر
// قفل كتابة Turso أثناء نسخ تعديل آخر حتى مهلة 10 ثوانٍ كاملة، فيتجمّد
// login وbootstrap خلفه. الجداول موجودة منذ زمن؛ لا تُنشأ إلا إن غابت فعلًا.
async function readMeta() {
  const select = () => pipeline(
    [exec('SELECT gen, sha256, size, db_version, updated_at FROM __db_backup_meta WHERE id = 1')], 3000);
  let metaRes;
  try { metaRes = await select(); }
  catch (e) {
    if (!/no such (table|column)/i.test(e.message || '')) throw e;
    tablesEnsured = false;
    await ensureTables();
    metaRes = await select();
  }
  tablesEnsured = true;
  const meta = metaRes[0]?.response?.result?.rows?.[0];
  if (!meta) return null;
  return { gen: cell(meta, 0), sha256: cell(meta, 1), size: Number(cell(meta, 2)), version: Number(cell(meta, 3) || 0), updatedAt: cell(meta, 4) || '' };
}
function verifyBackupBuffer(buf, meta) {
  if (buf.length !== meta.size || createHash('sha256').update(buf).digest('hex') !== meta.sha256) {
    throw new Error('نسخة Turso الاحتياطية غير سليمة (الحجم/البصمة)');
  }
  if (buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') {
    throw new Error('نسخة Turso الاحتياطية ليست قاعدة SQLite');
  }
}
async function downloadGenerationBuffer(meta) {
  const results = await pipeline([exec('SELECT chunk FROM __db_backup_v2 WHERE gen = ? ORDER BY id', [meta.gen])]);
  const rows = results[0]?.response?.result?.rows || [];
  if (!rows.length) throw new Error('أجزاء نسخة Turso مفقودة');
  const buf = Buffer.from(rows.map((r) => cell(r, 0)).join(''), 'base64');
  verifyBackupBuffer(buf, meta);
  return buf;
}
async function downloadMeta(meta, dbPath) {
  const buf = await downloadGenerationBuffer(meta);
  const tmp = `${dbPath}.restore-tmp`;
  writeFileSync(tmp, buf);
  for (const suffix of ['-wal', '-shm']) { try { unlinkSync(dbPath + suffix); } catch { /* لا يوجد */ } }
  renameSync(tmp, dbPath);
  lastBackedUpHash = meta.sha256;
  lastKnownGen = meta.gen;
  lastKnownVersion = meta.version;
  console.log(`تمت استعادة قاعدة البيانات من Turso (الإصدار ${meta.version})`);
  return meta;
}
async function recordHistory(meta, label = '') {
  return recordHistoryMany([{ meta, label }]);
}
// تسجيل الجيلين (السابق والجديد) في pipeline واحد بدل رحلتين متسلسلتين
// أثناء انتظار رد التعديل (login مثلًا) لاكتمال النسخ.
async function recordHistoryMany(entries) {
  const rows = entries.filter((e) => e.meta?.gen);
  if (!rows.length) return;
  // الاحتفاظ مضمون لا أفضل جهد: فشل التسجيل يفشل النسخ ويُبلَّغ
  // للمدير، ولا يُبتلع بصمت. إعادة محاولة قصيرة لأعطال عابرة.
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await pipeline(rows.map(({ meta, label = '' }) => exec(
        'INSERT OR REPLACE INTO __db_backup_history(gen, sha256, size, db_version, updated_at, label) VALUES(?,?,?,?,?,?)',
        [meta.gen, meta.sha256, meta.size, meta.version, meta.updatedAt || new Date().toISOString(), label])));
      return;
    } catch (e) { lastError = e; }
  }
  throw new Error(`تعذر تسجيل جيل النسخة الاحتياطية ${rows[0].meta.gen} في الأجيال المحفوظة: ${lastError?.message || lastError}`);
}
// تنظيف الأجيال الزائدة ليس في مسار رد المستخدم: مرة كل 10 دقائق كحد
// أقصى لكل نسخة خادم (ويُؤجَّل بعد الإقلاع)، فلا SELECT+DELETEs مع كل
// تعديل. تجاوز 30 جيلًا مؤقتًا لا يفقد بيانات، بل يحتفظ بأكثر فقط.
let lastPruneAt = Date.now();
async function pruneHistoryThrottled(currentGen) {
  if (Date.now() - lastPruneAt < 10 * 60 * 1000) return;
  lastPruneAt = Date.now();
  await pruneHistory(currentGen);
}
async function pruneHistory(currentGen) {
  // فشل التنظيف يُبلَّغ أيضًا بدل ابتلاعه: الأجيال الزائدة تبقى
  // محفوظة (لا فقدان)، لكن المدير يعلم أن الحد لم يُفرض.
  const res = await pipeline([exec('SELECT gen FROM __db_backup_history ORDER BY updated_at DESC, gen DESC')]);
  const gens = (res[0]?.response?.result?.rows || []).map((r) => cell(r, 0));
  const keep = new Set(gens.slice(0, BACKUP_GENERATIONS_KEPT));
  if (currentGen) keep.add(currentGen);
  for (const gen of gens) {
    if (keep.has(gen)) continue;
    await pipeline([exec('DELETE FROM __db_backup_v2 WHERE gen = ?', [gen]),
      exec('DELETE FROM __db_backup_history WHERE gen = ?', [gen])]);
  }
}
// قائمة الأجيال المتاحة للاسترجاع (الحالي + المحفوظة)، للمدير فقط في الخادم.
export async function tursoListGenerations() {
  if (!tursoConfigured()) return { configured: false, generations: [] };
  await ensureTables();
  const meta = await readMeta();
  const res = await pipeline([exec('SELECT gen, sha256, size, db_version, updated_at, label FROM __db_backup_history ORDER BY updated_at DESC, gen DESC')]);
  const byGen = new Map();
  for (const r of res[0]?.response?.result?.rows || []) {
    byGen.set(cell(r, 0), { gen: cell(r, 0), sha256: cell(r, 1), size: Number(cell(r, 2)),
      version: Number(cell(r, 3) || 0), updatedAt: cell(r, 4) || '', label: cell(r, 5) || '', current: false });
  }
  if (meta) byGen.set(meta.gen, { ...meta, label: byGen.get(meta.gen)?.label || '', current: true });
  return { configured: true, currentGen: meta?.gen || null,
    generations: [...byGen.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) };
}
// تنزيل جيل محدد إلى ملف مؤقت والتحقق منه كاملًا (بصمة/حجم/SQLite/
// integrity_check/عدّادات) دون لمس القاعدة الحية إطلاقًا.
export async function tursoDownloadGeneration(gen, destPath) {
  if (!tursoConfigured()) throw new Error('Turso غير مربوط في بيئة الخادم');
  const { generations } = await tursoListGenerations();
  const meta = generations.find((g) => g.gen === gen);
  if (!meta) throw new Error('جيل النسخة الاحتياطية غير موجود');
  const buf = await downloadGenerationBuffer(meta);
  writeFileSync(destPath, buf);
  const check = new DatabaseSync(destPath, { readOnly: true });
  try {
    const integrity = check.prepare('PRAGMA integrity_check').get();
    const integrityValue = Object.values(integrity || {})[0];
    if (integrityValue !== 'ok') throw new Error(`فحص سلامة النسخة فشل: ${integrityValue}`);
    const count = (table) => { try { return Number(check.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n); } catch { return null; } };
    return { ...meta, integrity: 'ok',
      counts: { orders: count('orders'), users: count('users'), shipments: count('company_shipments'), payouts: count('payouts') } };
  } finally { check.close(); }
}
// لقطة قسرية للحالة الحالية كجيل محفوظ (قبل أي استرجاع) دون تحريك
// مؤشر الميتا، حتى تبقى الحالة قبل الاسترجاع قابلة للرجوع إليها.
export async function tursoSnapshotNow(db, dbPath, label = 'pre-restore') {
  if (!tursoConfigured()) return { ok: false, action: 'disabled' };
  await ensureTables();
  const meta = await readMeta();
  if (meta) await recordHistory(meta, 'current');
  const { buf, hash } = snapshot(db, dbPath);
  const version = getDbVersion(db);
  const gen = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const b64 = buf.toString('base64');
  const reqs = [...CREATE];
  for (let i = 0; i < b64.length; i += 200000) {
    reqs.push(exec('INSERT INTO __db_backup_v2(gen, id, chunk) VALUES(?,?,?)', [gen, i / 200000, b64.slice(i, i + 200000)]));
  }
  await pipeline(reqs);
  const entry = { gen, sha256: hash, size: buf.length, version, updatedAt: new Date().toISOString(), label };
  await recordHistory(entry, label);
  await pruneHistoryThrottled(meta?.gen);
  return { ok: true, action: 'snapshot', ...entry };
}
async function restoreMeta(meta, dbPath) {
  try { return await downloadMeta(meta, dbPath); } catch (e) {
    const fresh = await readMeta().catch(() => null);
    if (fresh && fresh.gen !== meta.gen) return downloadMeta(fresh, dbPath);
    throw e;
  }
}

export async function tursoRestore(dbPath) {
  if (!tursoConfigured()) return false;
  try {
    const meta = await readMeta();
    if (!meta) return false;
    await restoreMeta(meta, dbPath);
    return true;
  } catch (e) { console.warn('تعذرت الاستعادة من Turso:', e.message); return false; }
}

function snapshot(db, dbPath) {
  const tmp = `${dbPath}.backup-tmp`;
  try { unlinkSync(tmp); } catch { /* لا يوجد */ }
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const buf = readFileSync(tmp);
    return { buf, hash: createHash('sha256').update(buf).digest('hex') };
  } finally { try { unlinkSync(tmp); } catch { /* */ } }
}

function tursoWins(meta, localVersion, localHash = null) {
  if (!meta) return false;
  if (meta.version > localVersion) return true;
  if (lastKnownGen && meta.gen !== lastKnownGen) return true;
  if (meta.version === localVersion && localHash && meta.sha256 !== localHash && lastKnownGen !== meta.gen) return true;
  return false;
}

// فحص قبل معالجة طلب/مزامنة: إن سبقتنا نسخة خادم أخرى نستعيد الأحدث أولًا
// بدل عرض بيانات قديمة أو البناء عليها. يغلق مقبض db قبل استبدال الملف؛
// على المستدعي إعادة فتحه إن عاد dbClosed=true.
export async function tursoSyncIfNewer(db, dbPath) {
  if (!tursoConfigured()) return { ok: true, action: 'disabled', version: getDbVersion(db), dbClosed: false };
  const localVersion = getDbVersion(db);
  let meta;
  try { meta = await readMeta(); } catch (e) {
    console.warn('تعذر فحص إصدار Turso:', e.message);
    return { ok: false, action: 'error', version: localVersion, dbClosed: false, error: e.message };
  }
  if (!meta) return { ok: true, action: 'no-meta', version: localVersion, dbClosed: false };
  if (lastKnownGen === meta.gen) {
    return { ok: true, action: 'current', version: Math.max(localVersion, meta.version), dbClosed: false };
  }
  let localHash = null;
  if (meta.version === localVersion && !lastKnownGen) {
    try { localHash = snapshot(db, dbPath).hash; } catch { /* */ }
    if (localHash === meta.sha256) {
      lastKnownGen = meta.gen; lastKnownVersion = meta.version; lastBackedUpHash = meta.sha256;
      return { ok: true, action: 'current', version: localVersion, dbClosed: false };
    }
  }
  if (!tursoWins(meta, localVersion, localHash)) {
    return { ok: true, action: 'local-newer', version: localVersion, dbClosed: false };
  }
  try { db.close(); } catch { /* مغلق */ }
  try {
    const restored = await restoreMeta(meta, dbPath);
    return { ok: true, action: 'restored', version: restored.version, dbClosed: true };
  } catch (e) {
    console.warn('تعذرت استعادة الأحدث من Turso:', e.message);
    return { ok: false, action: 'error', version: localVersion, dbClosed: true, error: e.message };
  }
}

let backing = null, dirty = false, timer = null;

async function backupOnce(db, dbPath) {
  const localVersion = getDbVersion(db);
  const meta = await readMeta();
  // كل تعديل يرفع dbVersion، فتساوي الإصدار مع آخر جيل معروف يعني لا تعديل
  // منذ المزامنة — حتى لو اختلفت بصمة VACUUM بعد استعادة الملف.
  if (meta && lastKnownGen === meta.gen && localVersion === meta.version && localVersion === lastKnownVersion) {
    return { ok: true, action: 'unchanged', version: localVersion, dbClosed: false };
  }
  const { buf, hash } = snapshot(db, dbPath);
  if (meta && hash === meta.sha256) {
    lastKnownGen = meta.gen; lastKnownVersion = meta.version; lastBackedUpHash = hash;
    return { ok: true, action: 'unchanged', version: Math.max(localVersion, meta.version), dbClosed: false };
  }
  if (tursoWins(meta, localVersion, hash)) {
    console.warn(`رُفض النسخ إلى Turso: نسخته أحدث (إصدار ${meta.version} مقابل المحلي ${localVersion}) — تُستعاد الأحدث`);
    try { db.close(); } catch { /* مغلق */ }
    try {
      const restored = await restoreMeta(meta, dbPath);
      return { ok: true, action: 'restored', version: restored.version, dbClosed: true };
    } catch (e) { return { ok: false, action: 'error', version: meta.version, dbClosed: true, error: e.message }; }
  }
  if (hash === lastBackedUpHash && (!meta || lastKnownGen === meta.gen)) {
    return { ok: true, action: 'unchanged', version: localVersion, dbClosed: false };
  }
  const b64 = buf.toString('base64');
  const chunks = [];
  for (let i = 0; i < b64.length; i += 200000) chunks.push(b64.slice(i, i + 200000));
  const gen = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const reqs = [];
  chunks.forEach((c, i) => reqs.push(exec('INSERT INTO __db_backup_v2(gen, id, chunk) VALUES(?,?,?)', [gen, i, c])));
  await pipeline(reqs);
  // نسجل الجيل السابق والجديد في الأجيال المحفوظة قبل تحريك المؤشر:
  // إن ماتت العملية في المنتصف يبقى الجيلان قابلين للاسترجاع،
  // وفشل التسجيل يوقف النسخ قبل أن يضيع السابق.
  const newEntry = { gen, sha256: hash, size: buf.length, version: localVersion, updatedAt: new Date().toISOString() };
  await recordHistoryMany([{ meta }, { meta: newEntry }]);
  const pointer = meta
    ? exec('UPDATE __db_backup_meta SET gen=?, sha256=?, size=?, db_version=?, updated_at=? WHERE id=1 AND gen=? AND db_version=?',
      [gen, hash, buf.length, localVersion, newEntry.updatedAt, meta.gen, meta.version])
    : exec(`INSERT INTO __db_backup_meta(id, gen, sha256, size, db_version, updated_at)
        SELECT 1,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM __db_backup_meta WHERE id=1)`,
      [gen, hash, buf.length, localVersion, newEntry.updatedAt]);
  const pointerRes = await pipeline([pointer]);
  if (!affected(pointerRes[0])) {
    await pipeline([exec('DELETE FROM __db_backup_v2 WHERE gen = ?', [gen]),
      exec('DELETE FROM __db_backup_history WHERE gen = ?', [gen])]).catch(() => { /* تنظيف فقط */ });
    const fresh = await readMeta();
    if (!fresh) throw new Error('اختفت ميتا Turso أثناء النسخ');
    console.warn('رُفض النسخ إلى Turso: سبقتنا نسخة خادم أخرى — تُستعاد الأحدث');
    try { db.close(); } catch { /* مغلق */ }
    try {
      const restored = await restoreMeta(fresh, dbPath);
      return { ok: true, action: 'restored', version: restored.version, dbClosed: true };
    } catch (e) { return { ok: false, action: 'error', version: fresh.version, dbClosed: true, error: e.message }; }
  }
  lastBackedUpHash = hash;
  lastKnownGen = gen;
  lastKnownVersion = localVersion;
  // الجيلان سُجلا قبل تحريك المؤشر أعلاه؛ هنا يُنظَّف ما زاد عن الحد فقط.
  await pruneHistoryThrottled(gen);
  console.log(`تم النسخ الاحتياطي إلى Turso (الإصدار ${localVersion}، ${chunks.length} جزء)`);
  return { ok: true, action: 'backed-up', version: localVersion, dbClosed: false };
}

// يعيد {ok, action, version, dbClosed}: عند action='restored' أُغلق مقبض db
// واستُبدل الملف بالأحدث، وعلى المستدعي إعادة فتح القاعدة قبل أي استخدام.
export function tursoBackupNow(db, dbPath) {
  if (!tursoConfigured()) return Promise.resolve({ ok: true, action: 'disabled', version: getDbVersion(db), dbClosed: false });
  if (backing) { dirty = true; return backing; }
  backing = (async () => {
    try {
      let result;
      do { dirty = false; result = await backupOnce(db, dbPath); } while (dirty && !result.dbClosed);
      return result;
    } catch (e) {
      console.warn('تعذر النسخ إلى Turso:', e.message);
      return { ok: false, action: 'error', version: getDbVersion(db), dbClosed: false, error: e.message };
    } finally { backing = null; }
  })();
  return backing;
}

export function tursoBackupSoon(db, dbPath, onRestore) {
  if (!tursoConfigured()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    void tursoBackupNow(db, dbPath).then((r) => { if (r.dbClosed && onRestore) onRestore(r); });
  }, 4000);
}

export const localDbHasData = (dbPath) => {
  if (!existsSync(dbPath)) return false;
  try {
    const local = new DatabaseSync(dbPath, { readOnly: true });
    try { return Number(local.prepare('SELECT COUNT(*) AS n FROM users').get().n) > 0; }
    finally { local.close(); }
  } catch { return true; }
};
