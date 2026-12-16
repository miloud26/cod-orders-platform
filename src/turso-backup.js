// نسخ احتياطي دائم لقاعدة SQLite في Turso (libSQL) عبر HTTP
// تُحفظ القاعدة كاملة مقسمة في جدول __db_backup_v2 تحت "جيل" (gen) جديد في كل نسخة،
// ولا يُحدَّث مؤشر __db_backup_meta إلى الجيل الجديد إلا بعد اكتمال كتابة كل أجزائه،
// فلا تُدمَّر النسخة السابقة أبدًا إن فشل النسخ في المنتصف.
// تُستعاد عند الإقلاع إن لم تكن المحلية تحتوي مستخدمين، مع التحقق من بصمة SHA-256.
import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const URL_ = () => (process.env.TURSO_DATABASE_URL || '').replace(/^libsql:\/\//, 'https://');
const TOKEN = () => process.env.TURSO_AUTH_TOKEN || '';
export const tursoConfigured = () => !!(URL_() && TOKEN());

async function pipeline(requests) {
  const res = await fetch(`${URL_()}/v2/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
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
  exec('CREATE TABLE IF NOT EXISTS __db_backup_meta (id INTEGER PRIMARY KEY CHECK (id = 1), gen TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, updated_at TEXT NOT NULL)'),
];
const cell = (row, i) => row?.[i]?.value;
// بصمة آخر نسخة ناجحة في هذه العملية: إن لم تتغير القاعدة منذها،
// النسخ من جديد هدر لصفوف كتابة Turso ووقت الرد. (بعد استعادة عند الإقلاع
// تُكتب نسخة واحدة أول مرة، ثم تتوقف النسخ ما لم يتغير شيء.)
let lastBackedUpHash = null;

export async function tursoRestore(dbPath) {
  if (!tursoConfigured()) return false;
  try {
    await pipeline(CREATE);
    const metaRes = await pipeline([exec('SELECT gen, sha256, size FROM __db_backup_meta WHERE id = 1')]);
    const meta = metaRes[0]?.response?.result?.rows?.[0];
    if (!meta) return false;
    const [gen, sha256, size] = [cell(meta, 0), cell(meta, 1), Number(cell(meta, 2))];
    const results = await pipeline([exec('SELECT chunk FROM __db_backup_v2 WHERE gen = ? ORDER BY id', [gen])]);
    const rows = results[0]?.response?.result?.rows || [];
    if (!rows.length) return false;
    const buf = Buffer.from(rows.map((r) => cell(r, 0)).join(''), 'base64');
    if (buf.length !== size || createHash('sha256').update(buf).digest('hex') !== sha256) {
      console.warn('نسخة Turso الاحتياطية غير سليمة (الحجم/البصمة) — لم تُستعد');
      return false;
    }
    if (buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') {
      console.warn('نسخة Turso الاحتياطية ليست قاعدة SQLite — لم تُستعد');
      return false;
    }
    const tmp = `${dbPath}.restore-tmp`;
    writeFileSync(tmp, buf);
    for (const suffix of ['-wal', '-shm']) { try { unlinkSync(dbPath + suffix); } catch { /* لا يوجد */ } }
    renameSync(tmp, dbPath);
    console.log('تمت استعادة قاعدة البيانات من Turso');
    return true;
  } catch (e) { console.warn('تعذرت الاستعادة من Turso:', e.message); return false; }
}

let backing = null, dirty = false, timer = null;

async function backupOnce(db, dbPath) {
  const tmp = `${dbPath}.backup-tmp`;
  try { unlinkSync(tmp); } catch { /* لا يوجد */ }
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const buf = readFileSync(tmp);
    const hash = createHash('sha256').update(buf).digest('hex');
    if (hash === lastBackedUpHash) return true; // لا تغيير منذ آخر نسخة ناجحة
    const b64 = buf.toString('base64');
    const chunks = [];
    for (let i = 0; i < b64.length; i += 200000) chunks.push(b64.slice(i, i + 200000));
    const gen = `${Date.now()}-${randomBytes(4).toString('hex')}`;
    const reqs = [...CREATE];
    chunks.forEach((c, i) => reqs.push(exec('INSERT INTO __db_backup_v2(gen, id, chunk) VALUES(?,?,?)', [gen, i, c])));
    await pipeline(reqs);
    // المؤشر يتحرك أخيرًا: حتى هذه اللحظة تبقى النسخة السابقة هي القابلة للاستعادة
    await pipeline([exec(
      'INSERT OR REPLACE INTO __db_backup_meta(id, gen, sha256, size, updated_at) VALUES(1,?,?,?,?)',
      [gen, hash, buf.length, new Date().toISOString()])]);
    lastBackedUpHash = hash;
    await pipeline([exec('DELETE FROM __db_backup_v2 WHERE gen <> ?', [gen])]).catch(() => { /* تنظيف فقط */ });
    console.log(`تم النسخ الاحتياطي إلى Turso (${chunks.length} جزء)`);
    return true;
  } finally { try { unlinkSync(tmp); } catch { /* */ } }
}

// نسخ فوري يُنتظر اكتماله — ضروري على Vercel لأن النسخة قد تتجمد بعد إرسال الرد
// فلا يعمل أي مؤقّت مؤجل. التعديلات الواردة أثناء النسخ تُعلَّم وتُنسخ في جولة تالية.
export function tursoBackupNow(db, dbPath) {
  if (!tursoConfigured()) return Promise.resolve(false);
  if (backing) { dirty = true; return backing; }
  backing = (async () => {
    try {
      do { dirty = false; await backupOnce(db, dbPath); } while (dirty);
      return true;
    } catch (e) { console.warn('تعذر النسخ إلى Turso:', e.message); return false; }
    finally { backing = null; }
  })();
  return backing;
}

export function tursoBackupSoon(db, dbPath) {
  if (!tursoConfigured()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { void tursoBackupNow(db, dbPath); }, 4000);
}

// المحلية "فيها بيانات تستحق الحفظ" إن كان فيها مستخدم واحد على الأقل.
// قاعدة فارغة أُنشئت للتو وزامنت الطلبات فقط لا تمنع الاستعادة من Turso.
export const localDbHasData = (dbPath) => {
  if (!existsSync(dbPath)) return false;
  try {
    const local = new DatabaseSync(dbPath, { readOnly: true });
    try { return Number(local.prepare('SELECT COUNT(*) AS n FROM users').get().n) > 0; }
    finally { local.close(); }
  } catch { return true; } // ملف موجود غير قابل للقراءة: لا نكتب فوقه
};
