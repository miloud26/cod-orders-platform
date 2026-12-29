// v454 ميلود: متجر موجود ردّ «المتجر غير موجود» لأن نسخة خادم
// فارغة صُنّفت «بيانات بلا مستخدمين» (بذور إقلاع settings + صف
// سجل مساحة) فدخلت مسار تعارض، وفحص FK كان يرفض أجيالًا حقيقية
// فيها مراجع يتيمة. الفارغة حقًا استعادة نظيفة، واليتيم لا يمنع
// الاستعادة، وstorefront بلا مزامنة مثبتة يرد 503 لا 404 كاذبًا.
// بيانات وهمية فقط.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';

const ROOT = new URL('..', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'korvex-454-'));
const now = new Date().toISOString();

// مصدر حقيقي الشكل: مستخدم + مرجع خارجي يتيم (شحنة لطلبية محذوفة)
const srcPath = join(dir, 'src.db');
const src = openDb(srcPath);
src.prepare(`INSERT INTO users(username,password_hash,role,active,created_at,person_code)
  VALUES('miloud26','x','admin',1,?,'ADM-001')`).run(now);
try {
  src.prepare(`INSERT INTO shipments(order_id,code,status_code,created_at,updated_at)
    VALUES(999999,'ORPHAN454','DTR',?,?)`).run(now, now);
} catch { /* مخطط يمنع اليتيم عند الإدخال: FK وحده ليس موضوع الاختبار */ }
src.prepare(`INSERT INTO settings(key,value) VALUES('dbVersion','4540')
  ON CONFLICT(key) DO UPDATE SET value='4540'`).run();
src.close();

// Turso وهمي بنفس عقد pipeline
process.env.TURSO_DATABASE_URL = 'https://turso.invalid';
process.env.TURSO_AUTH_TOKEN = 'fake-token-454';
const contentChunks = new Map(); const genChunks = new Map();
const history = new Map(); let meta = null; let chunksTableExists = false; // v461: Turso قديم بلا __db_chunks
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const { requests } = JSON.parse(opts.body);
  const results = requests.map((r) => {
    if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
    const { sql, args } = r.stmt; const vals = args.map((a) => a.value);
    const ok = (rows = [], affected = 0) => ({ type: 'ok', response: { type: 'execute',
      result: { rows: rows.map((row) => row.map((v) => ({ type: 'text', value: String(v) }))),
        affected_row_count: affected } } });
    if (sql.startsWith('CREATE TABLE') || sql.startsWith('ALTER TABLE')) { if (sql.includes('__db_chunks')) chunksTableExists = true; return ok(); }
    if (sql.startsWith('SELECT hash, length(chunk)')) {
      if (!chunksTableExists) return { type: 'error', error: { message: 'SQLite error: no such table: __db_chunks' } };
      return ok(vals.filter((h) => contentChunks.has(h)).map((h) => [h, contentChunks.get(h).length]));
    }
    if (sql.startsWith('SELECT hash FROM __db_chunks'))
      return ok([...contentChunks.keys()].map((h) => [h]));
    if (sql.startsWith('INSERT INTO __db_chunks')) { contentChunks.set(vals[0], vals[1]); return ok(); }
    if (sql.startsWith('INSERT INTO __db_gen_chunks')) { genChunks.set(`${vals[0]}:${vals[1]}`, vals[2]); return ok(); }
    if (sql.startsWith('SELECT c.chunk'))
      return ok([...genChunks.entries()].filter(([k]) => k.startsWith(`${vals[0]}:`))
        .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]))
        .filter(([, h]) => contentChunks.has(h)).map(([, h]) => [contentChunks.get(h)]));
    if (sql.startsWith('INSERT OR REPLACE INTO __db_backup_history')) {
      const gen = vals[6];
      const manifest = [...genChunks.entries()].filter(([k]) => k.startsWith(`${gen}:`));
      const distinctPresent = new Set(manifest.map(([, h]) => h).filter((h) => contentChunks.has(h))).size;
      if (manifest.length !== Number(vals[7]) || distinctPresent !== Number(vals[9])) return ok([], 0);
      history.set(vals[0], vals); return ok([], 1);
    }
    if (sql.startsWith('SELECT gen FROM __db_backup_history WHERE gen'))
      return ok(history.has(vals[0]) ? [[vals[0]]] : []);
    if (sql.startsWith('INSERT INTO __db_backup_meta')) {
      if (meta) return ok([], 0);
      meta = { gen: vals[0], sha256: vals[1], size: vals[2], version: Number(vals[3]), updatedAt: vals[4] };
      return ok([], 1);
    }
    if (sql.startsWith('UPDATE __db_backup_meta')) {
      if (!meta || meta.gen !== vals[5]) return ok([], 0);
      meta = { gen: vals[0], sha256: vals[1], size: vals[2], version: Number(vals[3]), updatedAt: vals[4] };
      return ok([], 1);
    }
    if (sql.startsWith('SELECT gen, sha256, size, db_version, updated_at, label FROM __db_backup_history'))
      return ok([...history.values()]);
    if (sql.startsWith('SELECT gen, sha256, size, db_version'))
      return ok(meta ? [[meta.gen, meta.sha256, meta.size, meta.version, meta.updatedAt]] : []);
    if (sql.startsWith('SELECT chunk')) return ok([]);
    if (sql.startsWith('DELETE FROM')) return ok();
    throw new Error(`unexpected SQL: ${sql}`);
  });
  return new Response(JSON.stringify({ results }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const turso = await import('../src/turso-backup.js?storefront454=src');
const live = new DatabaseSync(srcPath);
const backed = await turso.tursoBackupNow(live, srcPath);
assert.equal(backed.action, 'backed-up', JSON.stringify(backed));
live.close();

// نسخة خادم فارغة: بذور إقلاع + صف سجل مساحة، بلا أي بيانات عمل
const freshPath = join(dir, 'fresh.db');
const fresh = openDb(freshPath);
fresh.exec(`CREATE TABLE IF NOT EXISTS workspaces(
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner_username TEXT NOT NULL UNIQUE,
  db_blob BLOB, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
fresh.prepare("INSERT OR IGNORE INTO workspaces(id,owner_username,db_blob,created_at,updated_at) VALUES(1,'',NULL,?,?)")
  .run(now, now);
// v456: بذور إقلاع دائمة كُتبت بعد فشل مزامنة الإقلاع (VAPID مولّد،
// سر webhook، اعتماد بيئة) لا تجعل الفارغة «بيانات عمل».
for (const k of ['vapidPublicKey', 'vapidPrivateKeyEnc', 'telegramWebhookSecretEnc',
  'accuratessUsername', 'accuratessPasswordEnc', 'spreadsheetId', 'cronTickAt']) {
  fresh.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(k, 'boot-seed');
}
assert.equal(fresh.prepare('SELECT COUNT(*) n FROM users').get().n, 0);
const historyBefore = history.size;
const tursoFresh = await import('../src/turso-backup.js?storefront454=fresh');
const synced = await tursoFresh.tursoSyncIfNewer(fresh, freshPath);
assert.equal(synced.status, 'restored', JSON.stringify(synced));
assert.equal(synced.conflict, null, 'فارغة حقًا لا تعارض ولا حفظ فراغ كجيل');
assert.equal([...history.values()].filter((v) => String(v[5] || '').startsWith('conflict')).length, 0,
  'لا جيل تعارض من قاعدة فارغة');
assert.ok(history.size >= historyBefore);
const restored = new DatabaseSync(freshPath, { readOnly: true });
assert.equal(restored.prepare("SELECT COUNT(*) n FROM users WHERE username='miloud26'").get().n, 1);
restored.close();

// v458: استعادة مفصّلة لنسخة معزولة فارغة بأصل قديم لا تحفظ الفراغ
{
  const qPath = join(dir, 'quarantined.db');
  const q = openDb(qPath);
  for (const [k, v] of [['__tursoBaseGen', 'old-gen'], ['__tursoBaseVersion', '9999'],
    ['dbVersion', '1'], ['vapidPublicKey', 'boot-seed']]) {
    q.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, v);
  }
  q.close();
  const tursoQ = await import('../src/turso-backup.js?storefront454=quarantine');
  const rec = await tursoQ.tursoRestoreDetailed(qPath);
  assert.equal(rec.status, 'restored', JSON.stringify(rec));
  assert.equal(rec.conflict, null);
  const qRestored = new DatabaseSync(qPath, { readOnly: true });
  assert.equal(qRestored.prepare("SELECT COUNT(*) n FROM users WHERE username='miloud26'").get().n, 1);
  qRestored.close();
}
globalThis.fetch = realFetch;
// خادم بمزامنة Turso مكسورة: storefront يرد 503 لا «غير موجود»
let port = 33454;
async function start(dbPath, extraEnv = {}) {
  const p = port++;
  const child = spawn('node', ['server.js'], { cwd: ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(p),
      DB_PATH: dbPath, APP_SECRET: 'test-secret-storefront-454-0123456789', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  const base = `http://localhost:${p}`;
  for (let i = 0; i < 240; i++) {
    try { const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) }); if (r.ok) return { child, base, log: () => log }; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill('SIGTERM'); throw new Error(`server did not start: ${log.slice(-800)}`);
}
{
  const broken = { TURSO_DATABASE_URL: 'https://127.0.0.1:9', TURSO_AUTH_TOKEN: 'fake-token-454',
    ALLOW_PRIVATE_INTEGRATION_URLS: '1' };
  const { child, base } = await start(join(dir, 'broken.db'), broken);
  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.ok(health.version >= 454);
    const sf = await fetch(`${base}/api/storefront/miloud26`);
    assert.equal(sf.status, 503, `مزامنة غير مثبتة = 503 لا 404، جاء ${sf.status}`);
  } finally { child.kill('SIGTERM'); }
}
{
  const { child, base } = await start(join(dir, 'plain.db'));
  try {
    const sf = await fetch(`${base}/api/storefront/miloud26`);
    assert.equal(sf.status, 404, 'بلا Turso وبلا متجر: 404 حقيقي');
  } finally { child.kill('SIGTERM'); }
}
assert.ok(Number(readFileSync(join(ROOT, 'server.js'), 'utf8').match(/version: (\d+)/)?.[1]) >= 454);
rmSync(dir, { recursive: true, force: true });
console.log('storefront-sync-454: ok');
