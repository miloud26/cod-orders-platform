// اختبار نسخ/استعادة Turso بمحاكاة واجهة Hrana HTTP دون شبكة حقيقية
import assert from 'node:assert';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

process.env.TURSO_DATABASE_URL = 'libsql://fake.turso.io';
process.env.TURSO_AUTH_TOKEN = 'test-token';

// مخزن وهمي لجدولي النسخ الاحتياطي
const chunks = new Map(); // `${gen}:${id}` -> chunk (أجيال قديمة)
const contentChunks = new Map(); // hash -> chunk (v401)
const genChunks = new Map(); // `${gen}:${id}` -> hash (v401)
let meta = null;
const history = new Map(); // gen -> row
let failNextInsert = false;

globalThis.fetch = async (url, opts) => {
  assert.match(url, /^https:\/\/fake\.turso\.io\/v2\/pipeline$/);
  const { requests } = JSON.parse(opts.body);
  const results = requests.map((r) => {
    if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
    const { sql, args } = r.stmt;
    const vals = args.map((a) => a.value);
    const ok = (rows = [], affected = 0) => ({ type: 'ok', response: { type: 'execute', result: { rows: rows.map((row) => row.map((v) => ({ type: 'text', value: String(v) }))), affected_row_count: affected } } });
    if (sql.startsWith('CREATE TABLE') || sql.startsWith('ALTER TABLE')) return ok();
    if (sql.startsWith('SELECT hash, length(chunk) FROM __db_chunks')) {
      return ok(vals.filter((h) => contentChunks.has(h))
        .map((h) => [h, contentChunks.get(h).length]));
    }
    if (sql.startsWith('SELECT hash FROM __db_chunks')) {
      return ok([...contentChunks.keys()].map((h) => [h]));
    }
    if (sql.startsWith('INSERT INTO __db_chunks') || sql.startsWith('INSERT OR IGNORE INTO __db_chunks')) {
      if (failNextInsert) { failNextInsert = false; return { type: 'error', error: { message: 'simulated failure' } }; }
      contentChunks.set(vals[0], vals[1]); return ok();
    }
    if (sql.startsWith('INSERT INTO __db_gen_chunks')) {
      genChunks.set(`${vals[0]}:${vals[1]}`, vals[2]); return ok();
    }
    if (sql.startsWith('DELETE FROM __db_gen_chunks')) return ok();
    if (sql.startsWith('DELETE FROM __db_chunks')) return ok();
    if (sql.startsWith('SELECT c.chunk')) {
      const rows = [...genChunks.entries()]
        .filter(([k]) => k.startsWith(`${vals[0]}:`))
        .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]))
        .filter(([, h]) => contentChunks.has(h))
        .map(([, h]) => [contentChunks.get(h)]);
      return ok(rows);
    }
    if (sql.startsWith('INSERT INTO __db_backup_v2')) {
      if (failNextInsert) { failNextInsert = false; return { type: 'error', error: { message: 'simulated failure' } }; }
      chunks.set(`${vals[0]}:${vals[1]}`, vals[2]); return ok();
    }
    if (sql.startsWith('INSERT INTO __db_backup_meta')) {
      if (meta) return ok([], 0);
      meta = { gen: vals[0], sha256: vals[1], size: vals[2], version: Number(vals[3]), updatedAt: vals[4], fullWipe: Number(vals[5] || 0) }; return ok([], 1);
    }
    if (sql.startsWith('UPDATE __db_backup_meta')) {
      const oldGen = sql.includes('full_wipe_20261230') ? vals[6] : vals[5];
      const oldVersion = sql.includes('full_wipe_20261230') ? vals[7] : vals[6];
      if (!meta || meta.gen !== oldGen || (oldVersion !== undefined && meta.version !== Number(oldVersion))) return ok([], 0);
      meta = { gen: vals[0], sha256: vals[1], size: vals[2], version: Number(vals[3]), updatedAt: vals[4], fullWipe: Number(vals[5] || 0) }; return ok([], 1);
    }
    if (sql.startsWith('DELETE FROM __db_backup_v2')) {
      for (const k of [...chunks.keys()]) {
        if (sql.includes('<>') ? !k.startsWith(`${vals[0]}:`) : k.startsWith(`${vals[0]}:`)) chunks.delete(k);
      }
      return ok();
    }
    if (sql.startsWith('INSERT OR REPLACE INTO __db_backup_history')) {
      history.set(vals[0], vals); return ok([], 1);
    }
    if (sql.startsWith('DELETE FROM __db_backup_history')) { history.delete(vals[0]); return ok(); }
    if (sql.startsWith('SELECT gen FROM __db_backup_history WHERE gen')) {
      return ok(history.has(vals[0]) ? [[vals[0]]] : []);
    }
    if (sql.startsWith('SELECT gen FROM __db_backup_history')) {
      return ok([...history.values()].sort((a, b) => String(b[4]).localeCompare(String(a[4]))).map((r) => [r[0]]));
    }
    if (sql.startsWith('SELECT gen, sha256, size, db_version, updated_at, label')) {
      return ok([...history.values()].sort((a, b) => String(b[4]).localeCompare(String(a[4]))));
    }
    if (sql.startsWith('SELECT gen, sha256, size, db_version')) return ok(meta ? [[meta.gen, meta.sha256, meta.size, meta.version, meta.updatedAt || '', meta.fullWipe || 0]] : []);
    if (sql.startsWith('SELECT chunk')) {
      const rows = [...chunks.entries()]
        .filter(([k]) => k.startsWith(`${vals[0]}:`))
        .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]))
        .map(([, v]) => [v]);
      return ok(rows);
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
  return new Response(JSON.stringify({ results }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const { tursoBackupNow, tursoRestore, tursoRestoreDetailed, localDbHasData, tursoListGenerations, tursoDownloadGeneration, tursoSnapshotNow } = await import('../src/turso-backup.js');
const dir = mkdtempSync(join(tmpdir(), 'turso-test-'));
const dbPath = join(dir, 'app.db');

const db = new DatabaseSync(dbPath);
db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT); INSERT INTO users VALUES (1, 'miloud')");
db.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY)");
db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes VALUES (1, 'ملاحظة مهمة')");
db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES ('dbVersion', '1')");
assert.equal(localDbHasData(dbPath), true, 'قاعدة فيها مستخدم = بيانات حقيقية');
assert.equal((await tursoBackupNow(db, dbPath)).action, 'backed-up', 'النسخ الأول ينجح');
assert.equal(meta.version, 1, 'dbVersion محفوظ مع ميتا Turso');
const firstGen = meta.gen;
assert.equal((await tursoBackupNow(db, dbPath)).action, 'unchanged', 'نسخ بلا تغيير ينجح');
assert.equal(meta.gen, firstGen, 'بلا تغيير لا تُكتب نسخة جديدة في Turso');

// فشل في منتصف نسخة ثانية يجب ألا يدمّر النسخة الأولى القابلة للاستعادة
db.exec("INSERT INTO notes VALUES (2, 'جديدة'); UPDATE settings SET value='2' WHERE key='dbVersion'");
failNextInsert = true;
assert.equal((await tursoBackupNow(db, dbPath)).ok, false, 'النسخ الفاشل يُبلَّغ');
db.close();
rmSync(dbPath);
assert.equal(existsSync(dbPath), false);
assert.equal(localDbHasData(dbPath), false, 'لا ملف = لا بيانات');
assert.equal(await tursoRestore(dbPath), true, 'الاستعادة من النسخة الأولى تنجح رغم فشل الثانية');

const restored = new DatabaseSync(dbPath, { readOnly: true });
assert.equal(restored.prepare('SELECT username FROM users WHERE id = 1').get().username, 'miloud');
assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 1, 'الملاحظة الأولى محفوظة');
restored.close();

// بعد الاستعادة تُكتب نسخة واحدة، ثم بلا تغيير لا نسخ جديد، وأي تغيير يُنسخ فورًا
const reopened = new DatabaseSync(dbPath);
const restoredGen = meta.gen;
assert.equal((await tursoBackupNow(reopened, dbPath)).action, 'unchanged');
assert.equal(meta.gen, restoredGen, 'بلا تغيير بعد الاستعادة لا نسخ جديد');
reopened.exec("INSERT INTO notes VALUES (3, 'بعد الاستعادة'); UPDATE settings SET value='2' WHERE key='dbVersion'");
assert.equal((await tursoBackupNow(reopened, dbPath)).action, 'backed-up');
assert.notEqual(meta.gen, restoredGen, 'أي تغيير حقيقي يُنسخ فورًا');
assert.equal(meta.version, 2, 'الإصدار الجديد في الميتا');
// الأجيال السابقة محفوظة للاسترجاع لا محذوفة، والمعاينة تتحقق بلا لمس الحية
const listed = await tursoListGenerations();
assert.ok(listed.generations.length >= 2, 'جيلان محفوظان على الأقل');
assert.ok(listed.generations.some((g) => g.gen === firstGen), 'الجيل الأول قبل التعديل باقٍ');
assert.ok(listed.generations.some((g) => g.current), 'الجيل الحالي معلّم');
const previewPath = join(dir, 'preview.db');
const preview = await tursoDownloadGeneration(firstGen, previewPath);
assert.equal(preview.integrity, 'ok', 'معاينة الجيل الأول سليمة');
assert.equal(preview.counts.users, 1);
const previewDb = new DatabaseSync(previewPath, { readOnly: true });
assert.equal(previewDb.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 1, 'الجيل الأول قبل الملاحظة الجديدة');
previewDb.close();
const snap = await tursoSnapshotNow(reopened, dbPath, 'pre-restore');
assert.equal(snap.ok, true, 'لقطة ما قبل الاسترجاع تنجح');
assert.ok((await tursoListGenerations()).generations.some((g) => g.gen === snap.gen && g.label === 'pre-restore'),
  'لقطة ما قبل الاسترجاع مسجلة كجيل');
reopened.close();

// نسخة خادم قديمة (إصدار 1) تحاول الكتابة فوق الأحدث (إصدار 2):
// يُرفض نسخها وتُستعاد الأحدث مكان ملفها، فلا تختفي البيانات الجديدة.
const stalePath = join(dir, 'stale.db');
const stale = new DatabaseSync(stalePath);
stale.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT); INSERT INTO users VALUES (1, 'miloud')");
stale.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY)");
stale.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes VALUES (1, 'ملاحظة مهمة'), (99, 'من نسخة قديمة')");
stale.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES ('dbVersion', '1')");
const newestGen = meta.gen;
const staleModule = await import('../src/turso-backup.js?stale=1');
const staleResult = await staleModule.tursoBackupNow(stale, stalePath);
assert.equal(staleResult.action, 'restored', 'نسخ القديمة مرفوض والأحدث مستعادة');
assert.equal(staleResult.dbClosed, true, 'مقبض القديمة أُغلق قبل استبدال الملف');
assert.equal(meta.gen, newestGen, 'ميتا Turso لم تُكتب فوقها');
assert.equal(meta.version, 2);
const afterStale = new DatabaseSync(stalePath, { readOnly: true });
assert.equal(afterStale.prepare('SELECT COUNT(*) AS n FROM notes WHERE id = 99').get().n, 0, 'بيانات النسخة القديمة لا تسود');
assert.equal(afterStale.prepare('SELECT COUNT(*) AS n FROM notes WHERE id = 3').get().n, 1, 'البيانات الأحدث باقية');
afterStale.close();

// قاعدة جديدة فارغة من المستخدمين (زامنت طلبات فقط) لا تمنع الاستعادة
const emptyPath = join(dir, 'empty.db');
const empty = new DatabaseSync(emptyPath);
empty.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT); CREATE TABLE orders (id INTEGER PRIMARY KEY)');
empty.close();
assert.equal(localDbHasData(emptyPath), false, 'بلا مستخدمين = قابلة للاستبدال بالنسخة الدائمة');

// v402: جيل المؤشر ناقص الأجزاء لا يترك المنصة فارغة — تُستعاد
// آخر نسخة عادية سليمة فيها مستخدمون ويُصلح المؤشر إليها.
const corruptGen = meta.gen;
const victimHash = [...genChunks.entries()]
  .filter(([k]) => k.startsWith(`${corruptGen}:`))
  .map(([, h]) => h)
  .find((h) => ![...genChunks.entries()]
    .some(([k, other]) => !k.startsWith(`${corruptGen}:`) && other === h));
assert.ok(victimHash && contentChunks.delete(victimHash), 'حذف جزء من جيل المؤشر للمحاكاة');
const freshPath = join(dir, 'fresh.db');
const freshDb = new DatabaseSync(freshPath);
freshDb.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT); CREATE TABLE orders (id INTEGER PRIMARY KEY); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
freshDb.close();
const corruptModule = await import('../src/turso-backup.js?corrupt=1');
const recovered = await corruptModule.tursoRestoreDetailed(freshPath);
assert.equal(recovered.status, 'restored', 'الاسترجاع من آخر جيل سليم رغم تلف المؤشر');
assert.notEqual(meta.gen, corruptGen, 'المؤشر أُصلح بعيدًا عن الجيل التالف');
const recoveredDb = new DatabaseSync(freshPath, { readOnly: true });
assert.equal(recoveredDb.prepare('SELECT username FROM users WHERE id = 1').get().username, 'miloud',
  'المستخدمون رجعوا لا صفحة إعداد أول مدير');
recoveredDb.close();

rmSync(dir, { recursive: true, force: true });
console.log('turso-backup: كل الاختبارات ناجحة');
