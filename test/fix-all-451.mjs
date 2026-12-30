// v451 ميلود «اصلح كل شيء»: نسخة خادم متفرعة تعود لحقيقة Turso أو
// تُعزل 503، حارس محذوفة/مخفية دائم مربوط بالحساب يشمل الشحنات،
// رفع جماعي «مرفوع مسبقًا» نجاح بعلامة. بيانات وهمية فقط.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
let passed = 0;
const ok = (cond, label) => { assert.ok(cond, label); passed++; console.log('✓', label); };

// ثابت: الحارس دائم مربوط بالهوية ويشمل الشحنات
ok(app.includes('korvexLoadGuard(korvexIdentity)') && app.includes('localStorage.setItem(korvexGuardKey("Gone")'),
  'حارس المحذوفة دائم في localStorage مربوط بهوية الحساب');
ok(!app.includes('sessionStorage.setItem(korvexGoneKey'), 'لا حارس محذوفة في sessionStorage يموت بالخروج');
ok(app.includes('korvexApplyGoneShipments(n.shipments)') && app.includes('korvexApplyGoneShipments(n.companyShipments'),
  'شحنات الطلبية المحذوفة تُصفّى من التتبع وشحنات الشركة');
ok(server.includes('dbForkQuarantine') && server.includes('recoverForkedInstance'),
  'عزل النسخة المتفرعة والعودة لحقيقة Turso في الخادم');
ok(server.includes('alreadyUploaded: true') && app.includes('مرفوعة مسبقًا'),
  'الرفع الجماعي يبلّغ المرفوع مسبقًا نجاحًا بعلامة');
ok(Number((server.match(/version: (\d+)/) || [])[1]) >= 452, 'النسخة');

// محاكاة Turso (Hrana HTTP) قابلة للإطفاء
const chunks = new Map(), contentChunks = new Map(), genChunks = new Map(), history = new Map();
let meta = null, tursoDown = false;
const tursoMock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { requests } = JSON.parse(body);
    // إطفاء الكتابات فقط: الفحص المسبق ينجح، التعديل يُطبق محليًا،
    // والنسخ الدائم يفشل — هذا هو التفرع الحقيقي الذي يراه ميلود
    if (tursoDown && requests.some((r) => /^(INSERT|UPDATE|DELETE)/.test(r.stmt?.sql || ''))) {
      res.writeHead(500); return res.end('write down');
    }
    const results = requests.map((r) => {
      if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
      const { sql, args } = r.stmt;
      const vals = args.map((a) => a.value);
      const okR = (rows = [], affected = 0) => ({ type: 'ok', response: { type: 'execute',
        result: { rows: rows.map((row) => row.map((v) => ({ type: 'text', value: String(v) }))),
          affected_row_count: affected } } });
      if (sql.startsWith('CREATE TABLE') || sql.startsWith('ALTER TABLE')) return okR();
      if (sql.startsWith('SELECT hash, length(chunk) FROM __db_chunks'))
        return okR(vals.filter((h) => contentChunks.has(h)).map((h) => [h, contentChunks.get(h).length]));
      if (sql.startsWith('SELECT hash FROM __db_chunks')) return okR([...contentChunks.keys()].map((h) => [h]));
      if (sql.includes('INTO __db_chunks')) { contentChunks.set(vals[0], vals[1]); return okR([], 1); }
      if (sql.startsWith('INSERT INTO __db_gen_chunks')) { genChunks.set(`${vals[0]}:${vals[1]}`, vals[2]); return okR([], 1); }
      if (sql.startsWith('DELETE FROM __db_gen_chunks') || sql.startsWith('DELETE FROM __db_chunks')) return okR();
      if (sql.startsWith('SELECT c.chunk')) {
        const rows = [...genChunks.entries()].filter(([k]) => k.startsWith(`${vals[0]}:`))
          .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]))
          .filter(([, h]) => contentChunks.has(h)).map(([, h]) => [contentChunks.get(h)]);
        return okR(rows);
      }
      if (sql.startsWith('INSERT INTO __db_backup_v2')) { chunks.set(`${vals[0]}:${vals[1]}`, vals[2]); return okR([], 1); }
      if (sql.startsWith('INSERT INTO __db_backup_meta')) {
        if (meta) return okR([], 0);
        meta = { gen: vals[0], sha256: vals[1], size: vals[2], version: Number(vals[3]), updatedAt: vals[4] };
        return okR([], 1);
      }
      if (sql.startsWith('UPDATE __db_backup_meta')) {
        if (!meta || meta.gen !== vals[5]) return okR([], 0);
        meta = { gen: vals[0], sha256: vals[1], size: vals[2], version: Number(vals[3]), updatedAt: vals[4] };
        return okR([], 1);
      }
      if (sql.includes('INTO __db_backup_history')) { history.set(vals[0], vals); return okR([], 1); }
      if (sql.startsWith('DELETE FROM __db_backup_history')) { history.delete(vals[0]); return okR(); }
      if (sql.startsWith('UPDATE __db_backup_history')) return okR([], 1);
      if (sql.startsWith('SELECT gen FROM __db_backup_history WHERE gen'))
        return okR(history.has(vals[0]) ? [[vals[0]]] : []);
      if (sql.startsWith('SELECT gen FROM __db_backup_history'))
        return okR([...history.values()].sort((a, b) => String(b[4]).localeCompare(String(a[4]))).map((r2) => [r2[0]]));
      if (sql.startsWith('SELECT gen, sha256, size, db_version, updated_at, label FROM __db_backup_history'))
        return okR([...history.values()].sort((a, b) => String(b[4]).localeCompare(String(a[4]))));
      if (sql.startsWith('SELECT gen, sha256, size, db_version'))
        return okR(meta ? [[meta.gen, meta.sha256, meta.size, meta.version, meta.updatedAt || '']] : []);
      if (sql.startsWith('SELECT chunk')) {
        const rows = [...chunks.entries()].filter(([k]) => k.startsWith(`${vals[0]}:`))
          .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1])).map(([, v]) => [v]);
        return okR(rows);
      }
      if (sql.startsWith('SELECT')) return okR([]);
      return okR([], 0);
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ results }));
  });
});
await new Promise((r) => tursoMock.listen(3458, r));

const PORT = 3457, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-451-'));
const dbPath = join(tmp, 't.db');
let proc = null, jar = '';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  const text = await r.text();
  let data = {}; try { data = JSON.parse(text); } catch {}
  return { status: r.status, data, text };
};
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: dbPath, APP_SECRET: 'korvex451-test-secret-0123456789',
    TURSO_DATABASE_URL: 'http://localhost:3458', TURSO_AUTH_TOKEN: 'fake-token',
    ALLOW_PRIVATE_INTEGRATION_URLS: '1',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  let errLog = '';
  proc.stderr.on('data', (c) => { errLog += c; });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'وهمي', username: 'korvex451', password: 'FakePass123' }) });
  ok(r.status === 201, `إعداد مدير وهمي مع Turso وهمي (${r.status})`);

  // طلبيتان وهميتان: واحدة مرفوعة فعلًا وواحدة غير مؤكدة
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  const nowIso = new Date().toISOString();
  const ins = db.prepare(`INSERT INTO orders(dedupe_key, day, product, customer_name, phone,
    total, status, source, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const shippedId = Number(ins.run('fake451-shipped', '2026-12-29', 'وهمي451', 'زبون', '0910000451',
    100, 'مؤكدة', 'sheet', nowIso, nowIso).lastInsertRowid);
  const pendingId = Number(ins.run('fake451-pending', '2026-12-29', 'وهمي451', 'زبون', '0910000452',
    100, 'بدون حالة', 'sheet', nowIso, nowIso).lastInsertRowid);
  db.prepare(`INSERT INTO shipments(order_id, code, status_code, created_at, updated_at)
    VALUES(?, 'FAKE451', 'OFD', ?, ?)`).run(shippedId, nowIso, nowIso);
  db.close();
  // تعديل صغير عبر API لنسخ البيانات الوهمية إلى Turso الوهمي
  r = await call('/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: [pendingId], hidden: true }) });
  ok(r.status === 200, `حفظ دائم قبل إطفاء Turso (${r.status})`);
  r = await call('/api/orders/bulk-hide', { method: 'POST',
    body: JSON.stringify({ orderIds: [pendingId], hidden: false }) });
  ok(r.status === 200, 'إظهارها وحفظه دائمًا');

  // رفع جماعي: المرفوعة مسبقًا نجاح بعلامة، وغير المؤكدة فشل حقيقي
  r = await call('/api/orders/ship-bulk', { method: 'POST',
    body: JSON.stringify({ orderIds: [shippedId, pendingId] }) });
  const byId = Object.fromEntries((r.data.results || []).map((x) => [x.orderId, x]));
  ok(r.status === 200 && byId[shippedId]?.ok === true && byId[shippedId]?.alreadyUploaded === true
    && byId[shippedId]?.code === 'FAKE451',
    `المرفوعة مسبقًا نجاح متحقق بعلامة وكودها (${JSON.stringify(byId[shippedId])})`);
  ok(byId[pendingId]?.ok === false, 'غير المؤكدة تبقى فشلًا حقيقيًا لا نجاحًا مخترعًا');

  // إطفاء Turso: حذف نهائي لا يُعتمد، والنسخة تُعزل 503 لا تخدم فرعًا
  tursoDown = true;
  r = await call('/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: [pendingId] }) });
  ok(r.status === 503, `حذف بلا حفظ دائم يرد 503 لا نجاح كاذب (${r.status})`);
  r = await call('/api/bootstrap');
  ok(r.status === 503, `النسخة المتفرعة معزولة: bootstrap يرد 503 لا جدول من الفرع (${r.status})`);

  // عودة Turso: النسخة تعود لحقيقته، والحذف غير المعتمد لم يحدث
  tursoDown = false;
  r = await call('/api/bootstrap');
  ok(r.status === 200, `بعد عودة Turso تستعيد النسخة وتخدم (${r.status}) ${errLog.slice(-300)}`);
  const ids = (r.data.orders || []).map((o) => o.id);
  ok(ids.includes(pendingId) && ids.includes(shippedId),
    'الحذف غير المعتمد لم يسُد: الطلبية باقية باتساق في الجدول والحقيقة معًا');
  // حذف الآن مع Turso حي: يُعتمد ولا يعود
  r = await call('/api/orders/bulk-delete', { method: 'POST',
    body: JSON.stringify({ orderIds: [pendingId] }) });
  ok(r.status === 200 && r.data.count === 1, `حذف مع حفظ دائم يُعتمد (${r.status})`);
  r = await call('/api/bootstrap');
  ok(!(r.data.orders || []).some((o) => o.id === pendingId),
    'المحذوفة المعتمدة لا تعود في الجدول');
} finally {
  if (proc) proc.kill('SIGKILL');
  tursoMock.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`fix-all-451: ${passed} ناجح`);
