// نسخ احتياطي دائم لقاعدة SQLite في Turso (libSQL) عبر HTTP
// تُحفظ القاعدة كاملة مقسمة في جدول __db_backup، وتُستعاد عند الإقلاع إن كانت المحلية فارغة.
import { readFileSync, writeFileSync, existsSync, statSync, unlinkSync } from 'node:fs';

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

export async function tursoRestore(dbPath) {
  if (!tursoConfigured()) return false;
  try {
    await pipeline([exec('CREATE TABLE IF NOT EXISTS __db_backup (id INTEGER PRIMARY KEY, chunk TEXT NOT NULL, updated_at TEXT)')]);
    const results = await pipeline([exec('SELECT chunk FROM __db_backup ORDER BY id')]);
    const rows = results[0]?.response?.result?.rows || [];
    if (!rows.length) return false;
    const b64 = rows.map((r) => r[0].value).join('');
    writeFileSync(dbPath, Buffer.from(b64, 'base64'));
    console.log('تمت استعادة قاعدة البيانات من Turso');
    return true;
  } catch (e) { console.warn('تعذرت الاستعادة من Turso:', e.message); return false; }
}

let timer = null, backing = false;
export function tursoBackupSoon(db, dbPath) {
  if (!tursoConfigured() || backing) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    backing = true;
    const tmp = `${dbPath}.backup-tmp`;
    try {
      try { unlinkSync(tmp); } catch { /* لا يوجد */ }
      db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      const b64 = readFileSync(tmp).toString('base64');
      const chunks = [];
      for (let i = 0; i < b64.length; i += 200000) chunks.push(b64.slice(i, i + 200000));
      const reqs = [exec('CREATE TABLE IF NOT EXISTS __db_backup (id INTEGER PRIMARY KEY, chunk TEXT NOT NULL, updated_at TEXT)'),
        exec('DELETE FROM __db_backup')];
      chunks.forEach((c, i) => reqs.push(exec('INSERT INTO __db_backup(id, chunk, updated_at) VALUES(?,?,?)',
        [i, c, new Date().toISOString()])));
      await pipeline(reqs);
      console.log(`تم النسخ الاحتياطي إلى Turso (${chunks.length} جزء)`);
    } catch (e) { console.warn('تعذر النسخ إلى Turso:', e.message); }
    finally { backing = false; try { unlinkSync(tmp); } catch { /* */ } }
  }, 4000);
}
export const localDbHasData = (dbPath) => existsSync(dbPath) && statSync(dbPath).size > 20000;
