// v467: تصفير KORVEX الكامل — كل الصفوف صفر، البنية باقية،
// الفراغ المقصود يُنسخ إلى Turso ولا يرجع جيل قديم فوقه، ثم
// تُحذف كل الأجيال وحجوزات الأسماء السابقة. بيانات وهمية فقط.
import assert from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

process.env.TURSO_DATABASE_URL = 'https://fake.turso.io';
process.env.TURSO_AUTH_TOKEN = 'fake-token';

// Turso وهمي ينفذ SQL فعليًا في SQLite ذاكرة، فتُختبر عبارات
// الحذف والعدّ نفسها لا محاكاة شكلية لها.
const turso = new DatabaseSync(':memory:');
turso.exec(`
  CREATE TABLE __db_backup_v2 (gen TEXT NOT NULL, id INTEGER NOT NULL, chunk TEXT NOT NULL, PRIMARY KEY (gen, id));
  CREATE TABLE __db_chunks (hash TEXT PRIMARY KEY, chunk TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE __db_gen_chunks (gen TEXT NOT NULL, id INTEGER NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (gen, id));
  CREATE TABLE __db_backup_meta (id INTEGER PRIMARY KEY CHECK (id = 1), gen TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, db_version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
  CREATE TABLE __db_backup_history (gen TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size INTEGER NOT NULL, db_version INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, label TEXT NOT NULL DEFAULT '');
  CREATE TABLE __username_claims (username TEXT PRIMARY KEY, claim_id TEXT NOT NULL, created_at TEXT NOT NULL);
  INSERT INTO __db_backup_meta VALUES (1, 'old-gen', 'old-hash', 123, 41, '2026-12-29T00:00:00.000Z');
  INSERT INTO __db_backup_history VALUES ('old-gen', 'old-hash', 123, 41, '2026-12-29T00:00:00.000Z', '');
  INSERT INTO __db_chunks VALUES ('old-chunk-hash', 'b2xk', '2026-12-29T00:00:00.000Z');
  INSERT INTO __db_gen_chunks VALUES ('old-gen', 0, 'old-chunk-hash');
  INSERT INTO __db_backup_v2 VALUES ('old-gen', 0, 'b2xk');
  INSERT INTO __username_claims VALUES ('miloud26', 'old-claim', '2026-12-29T00:00:00.000Z');
`);
globalThis.fetch = async (url, opts) => {
  assert.match(url, /^https:\/\/fake\.turso\.io\/v2\/pipeline$/);
  const { requests } = JSON.parse(opts.body);
  const results = requests.map((r) => {
    if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
    const vals = r.stmt.args.map((a) => a.type === 'null' ? null
      : a.type === 'integer' ? Number(a.value) : a.value);
    try {
      if (/^\s*SELECT\b/i.test(r.stmt.sql)) {
        const rows = turso.prepare(r.stmt.sql).all(...vals)
          .map((row) => Object.values(row).map((v) => ({
            type: v === null ? 'null' : 'text', value: v === null ? undefined : String(v),
          })));
        return { type: 'ok', response: { type: 'execute', result: { rows, affected_row_count: 0 } } };
      }
      const info = turso.prepare(r.stmt.sql).run(...vals);
      return { type: 'ok', response: { type: 'execute', result: { rows: [], affected_row_count: Number(info.changes || 0) } } };
    } catch (e) {
      return { type: 'error', error: { message: e.message } };
    }
  });
  return new Response(JSON.stringify({ results }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
};

const {
  openDb, wipeAllPlatformData, hasFullWipeMarker,
  seedPhoneReliabilityTest20261227, getSetting, setSetting,
} = await import('../src/db.js');
const { ensureCrmTables } = await import('../src/crm.js');
const { ensureStoreTables, seedStoreIfOwner } = await import('../src/store.js');
const { ensureTelegramTables } = await import('../src/telegram.js');
const { tursoBackupNow, tursoSyncIfNewer, tursoPurgeAllExceptCurrent, tursoWipeResidueCounts } =
  await import('../src/turso-backup.js');

const dir = mkdtempSync(join(tmpdir(), 'korvex-full-wipe-467-'));
const dbPath = join(dir, 'app.db');
const db = openDb(dbPath);
ensureCrmTables(db);
ensureStoreTables(db);
ensureTelegramTables(db);
db.exec(`
  CREATE TABLE IF NOT EXISTS workspaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner_username TEXT NOT NULL UNIQUE,
    db_blob BLOB, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    parent_workspace_id INTEGER, db_page_size INTEGER,
    db_page_count INTEGER, tenant_db_version INTEGER);
  CREATE TABLE IF NOT EXISTS workspace_db_pages (
    workspace_id INTEGER NOT NULL, page_no INTEGER NOT NULL, page BLOB NOT NULL,
    PRIMARY KEY (workspace_id, page_no));
  CREATE TABLE IF NOT EXISTS subscription_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, plan TEXT NOT NULL,
    duration_months INTEGER NOT NULL, amount_lyd REAL NOT NULL,
    mode TEXT NOT NULL DEFAULT 'trial-no-card', paid_at TEXT NOT NULL);
`);
const now = new Date().toISOString();
db.prepare(`INSERT INTO users(username, full_name, password_hash, role, original_role, active, created_at)
  VALUES ('miloud26', 'Miloud', 'hash', 'admin', 'admin', 1, ?)`).run(now);
db.prepare(`INSERT INTO orders(dedupe_key, product, customer_name, phone, total, status, created_at, updated_at)
  VALUES ('old-order', 'منتج قديم', 'زبون', '0912345678', 100, 'مؤكدة', ?, ?)`).run(now, now);
db.prepare(`INSERT INTO payouts(amount, payout_date, period, created_at)
  VALUES (50, '2026-12-29', 'all', ?)`).run(now);
db.prepare(`INSERT INTO payout_shipments(payout_id, code, amount, linked_at)
  VALUES (1, 'OLD1', 50, ?)`).run(now);
db.prepare(`INSERT INTO company_paid_shipments(code, amount, payout_id, detected_date, created_at)
  VALUES ('OLD1', 50, 1, '2026-12-29', ?)`).run(now);
db.prepare(`INSERT INTO products(sheet_name, created_at, updated_at)
  VALUES ('منتج قديم', ?, ?)`).run(now, now);
db.prepare(`INSERT INTO store_categories(name, created_at, updated_at)
  VALUES ('فئة قديمة', ?, ?)`).run(now, now);
db.prepare(`INSERT INTO store_products(code, name, price, created_at, updated_at)
  VALUES ('old-1', 'منتج متجر قديم', 10, ?, ?)`).run(now, now);
db.prepare(`INSERT INTO workspaces(id, owner_username, db_blob, created_at, updated_at)
  VALUES (1, 'miloud26', NULL, ?, ?), (2, 'tenant', X'0102', ?, ?)`).run(now, now, now, now);
db.prepare('INSERT INTO workspace_db_pages VALUES (2, 0, X\'0304\')').run();
db.prepare(`INSERT INTO telegram_links(workspace_id, chat_id, linked_at, updated_at)
  VALUES (1, '123', ?, ?)`).run(now, now);
setSetting(db, 'dbVersion', '41');
setSetting(db, 'appsScriptUrlEnc', 'enc:old');
setSetting(db, 'accuratessPasswordEnc', 'enc:old');
db.exec("UPDATE automation_rules SET enabled = 0, config = '{\"custom\":true}'");
// نسب هواتف قبل التصفير: تبقى المجاميع فقط، بلا أكواد/طلبية/اسم.
for (const [key, phone, outcome, code] of [
  ['ship:OLD-D1', '0912345678', 'delivered', 'OLD-D1'],
  ['ship:OLD-D2', '0912345678', 'delivered', 'OLD-D2'],
  ['ship:OLD-R1', '0912345678', 'returned', 'OLD-R1'],
  ['ship:OLD-R2', '0923456789', 'returned', 'OLD-R2'],
  ['ship:OLD-R3', '0923456789', 'returned', 'OLD-R3'],
]) {
  db.prepare(`INSERT INTO phone_outcome_history
    (outcome_key, phone, outcome, status_code, shipment_code, order_id,
     attributed_worker_id, event_at, recorded_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`)
    .run(key, phone, outcome, outcome === 'delivered' ? 'DTR' : 'RTRN',
      code, now, now, now);
}
db.prepare(`INSERT INTO phone_profiles
  (phone, names, total_orders, delivered, returned, delivery_rate, history, updated_at)
  VALUES ('0912345678', '["زبون قديم"]', 3, 2, 1, 67, '[{"id":1}]', ?)`).run(now);

const tablesBefore = db.prepare(`SELECT name FROM sqlite_master
  WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map((r) => r.name);
const result = wipeAllPlatformData(db, { version: 41 });
assert.equal(result.version, 42, 'إصدار الفراغ أعلى من الجيل القديم');
assert.ok(result.deletedRows > 20, 'حُذفت صفوف البيانات الوهمية كلها');
assert.equal(hasFullWipeMarker(db), true, 'علامة التصفير ثابتة');
const tablesAfter = db.prepare(`SELECT name FROM sqlite_master
  WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map((r) => r.name);
assert.deepEqual(tablesAfter, tablesBefore, 'كل الجداول باقية بنفس التقسيم');
for (const [table, n] of Object.entries(result.counts)) {
  if (table === 'settings') assert.ok(n > 0, 'علامات تقنية فقط في settings');
  else if (table === 'workspaces') assert.equal(n, 1, 'مساحة أصلية فارغة واحدة');
  else if (table === 'phone_outcome_history') assert.equal(n, 5, 'نتائج النسب محفوظة');
  else if (table === 'phone_profiles') assert.equal(n, 2, 'ملفات النسب محفوظة');
  else assert.equal(n, 0, `${table} صفر بعد التصفير`);
}
assert.equal(db.prepare('SELECT owner_username, db_blob FROM workspaces WHERE id=1').get().owner_username, '');
assert.deepEqual(result.preservedPhoneRatios, { phones: 2, outcomes: 5 });
assert.deepEqual(db.prepare(`SELECT phone, delivered, returned, delivery_rate,
  names, history, total_orders FROM phone_profiles ORDER BY phone`).all(), [
  { phone: '0912345678', delivered: 2, returned: 1, delivery_rate: 67,
    names: '[]', history: '[]', total_orders: 3 },
  { phone: '0923456789', delivered: 0, returned: 2, delivery_rate: 0,
    names: '[]', history: '[]', total_orders: 2 },
], 'نسب التوصيل والإرجاع محفوظة بلا أسماء أو تاريخ طلبيات');
assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM phone_outcome_history
  WHERE shipment_code <> '' OR order_id IS NOT NULL
     OR attributed_worker_id IS NOT NULL`).get().n, 0,
  'لا كود شحنة أو طلبية أو مستخدم في النسب المحفوظة');
assert.deepEqual(db.prepare('SELECT name, seq FROM sqlite_sequence').all(),
  [{ name: 'workspaces', seq: 1 }],
  'المعرفات التلقائية رجعت للصفر عدا المساحة الأصلية 1');
for (const trigger of ['trg_payouts_no_delete', 'trg_payout_shipments_no_delete',
  'trg_company_paid_no_delete']) {
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name=?")
    .get(trigger), `${trigger} أُعيد بعد التصفير`);
}
assert.equal(seedStoreIfOwner(db, 1, getSetting, setSetting), false,
  'منتجات المتجر القديمة لا تُزرع بعد التصفير');
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM store_products').get().n, 0);
assert.equal(seedPhoneReliabilityTest20261227(db).skipped, true,
  'تجربة هاتف قديمة لا تعود بعد التصفير');

// استقبال بيانات جديدة بعد التصفير والمعرفات تبدأ من 1.
const user = db.prepare(`INSERT INTO users(username, full_name, password_hash, role, original_role, active, created_at)
  VALUES ('newowner', 'New Owner', 'hash', 'admin', 'admin', 1, ?)`).run(now);
assert.equal(Number(user.lastInsertRowid), 1, 'أول مستخدم جديد معرفه 1');
const order = db.prepare(`INSERT INTO orders(dedupe_key, product, customer_name, phone, total, status, created_at, updated_at)
  VALUES ('new-order', 'منتج جديد', 'زبون جديد', '0912345678', 20, '', ?, ?)`).run(now, now);
assert.equal(Number(order.lastInsertRowid), 1, 'أول طلبية جديدة معرفها 1');
// نرجع لحالة الفراغ المعلّم لاختبار نسخها فوق الجيل القديم.
db.exec('DELETE FROM orders; DELETE FROM users; DELETE FROM sqlite_sequence');
setSetting(db, 'dbVersion', '50');
setSetting(db, '__tursoBaseGen', 'old-gen');
setSetting(db, '__tursoBaseVersion', '41');
setSetting(db, '__tursoBaseHash', 'old-hash');
const backup = await tursoBackupNow(db, dbPath);
assert.equal(backup.ok, true, `نسخ الفراغ المقصود ينجح: ${backup.error || ''}`);
assert.equal(backup.action, 'backed-up');
assert.equal(turso.prepare('SELECT db_version FROM __db_backup_meta WHERE id=1').get().db_version, 50);
assert.equal(turso.prepare('SELECT COUNT(*) AS n FROM __db_backup_history').get().n, 2,
  'قبل الحذف النهائي الجيل القديم والفارغ موجودان');

// نسخة خادم فارغة جديدة تستعيد جيل التصفير نفسه ولا ترجع للقديم.
const freshPath = join(dir, 'fresh.db');
const freshDb = openDb(freshPath);
const sync = await tursoSyncIfNewer(freshDb, freshPath, { timeoutMs: 10000 });
assert.equal(sync.ok, true, `مزامنة النسخة الفارغة تنجح: ${sync.error || ''}`);
assert.equal(sync.restored, true);
const restored = new DatabaseSync(freshPath, { readOnly: true });
assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0,
  'لا مستخدم قديم يرجع من history');
assert.ok(restored.prepare("SELECT value FROM settings WHERE key='fullWipe20261230v467'").get(),
  'علامة التصفير في الجيل المستعاد');
assert.equal(restored.prepare(
  'SELECT COUNT(*) AS n FROM phone_outcome_history').get().n, 5,
  'نسب الهواتف في جيل Turso المستعاد');
restored.close();

const purge = await tursoPurgeAllExceptCurrent();
assert.equal(purge.ok, true);
assert.deepEqual(purge.counts, {
  historyGenerations: 1,
  otherGenerationChunks: 0,
  legacyChunks: 0,
  usernameClaims: 0,
  chunks: purge.counts.currentChunks,
  currentChunks: purge.counts.currentChunks,
});
assert.equal(turso.prepare('SELECT COUNT(*) AS n FROM __db_backup_history WHERE gen=?')
  .get('old-gen').n, 0, 'الجيل القديم محذوف نهائيًا');
assert.equal(turso.prepare(
  'SELECT full_wipe_20261230 AS f FROM __db_backup_meta WHERE id=1').get().f, 1,
  'جيل Turso الحالي موسوم ما بعد التصفير');

// سباق نشر: نسخة قديمة دافئة بمستخدم وإصدار أعلى لا تُحفظ في
// history ولا تُنسخ فوق التصفير؛ تستعيد الفراغ نظيفًا.
const oldPath = join(dir, 'old-warm.db');
const oldDb = openDb(oldPath);
oldDb.prepare(`INSERT INTO users(username, full_name, password_hash, role, active, created_at)
  VALUES ('oldwarm', 'Old Warm', 'hash', 'admin', 1, ?)`).run(now);
setSetting(oldDb, 'dbVersion', '999');
const oldBackup = await tursoBackupNow(oldDb, oldPath);
assert.equal(oldBackup.restored, true, 'النسخة القديمة تستعيد ما بعد التصفير');
assert.equal(turso.prepare('SELECT COUNT(*) AS n FROM __db_backup_history').get().n, 1,
  'النسخة القديمة لم تُحفظ في history');
const oldRestored = new DatabaseSync(oldPath, { readOnly: true });
assert.equal(oldRestored.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
oldRestored.close();

// مؤشر قديم بلا علامة وإصدار أعلى لا يركب فوق محلي معلّم؛
// المحلي ينسخ فوقه ثم يُنظَّف التاريخ لبقايا السباق.
turso.exec('UPDATE __db_backup_meta SET full_wipe_20261230=0, db_version=999 WHERE id=1');
const raceSync = await tursoSyncIfNewer(db, dbPath, { timeoutMs: 10000 });
assert.equal(raceSync.action, 'local-newer');
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
const raceBackup = await tursoBackupNow(db, dbPath);
assert.equal(raceBackup.ok, true, `نسخ ما بعد التصفير فوق مؤشر قديم: ${raceBackup.error || ''}`);
assert.equal(turso.prepare(
  'SELECT full_wipe_20261230 AS f FROM __db_backup_meta WHERE id=1').get().f, 1);
const residue = await tursoWipeResidueCounts();
assert.equal(residue.currentFullWipe, true);
assert.ok(residue.historyGenerations > 1, 'بقايا السباق ظاهرة للعدّ قبل التنظيف');
const finalPurge = await tursoPurgeAllExceptCurrent();
assert.equal(finalPurge.counts.historyGenerations, 1);
assert.equal(finalPurge.counts.usernameClaims, 0);

db.close();
turso.close();
rmSync(dir, { recursive: true, force: true });
console.log('full-wipe-467: كل الاختبارات ناجحة');
