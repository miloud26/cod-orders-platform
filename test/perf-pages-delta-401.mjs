// v401 ميلود: تحميل الطلبيات بصفحات وعدم نسخ قاعدة المستأجر كاملة
// كل تعديل — bootstrap أول 1000، الباقي من /api/orders/page، وتعديل
// المستأجر يكتب الصفحات المتغيرة وحدها ويُركَّب صحيحًا بعد إعادة إقلاع.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const turso = readFileSync(join(ROOT, 'src/turso-backup.js'), 'utf8');
ok(serverJs.includes('version: 404'), 'health v401');
ok(app.includes('loadRemainingOrdersPages') && app.includes('/api/orders/page'),
  'الواجهة تجلب بقية الصفحات بالخلفية');
ok(turso.includes('__db_gen_chunks') && turso.includes('INSERT OR IGNORE INTO __db_chunks'),
  'Turso: أجزاء بمحتواها، المتغير وحده يُرفع');

const PORT = 3251; const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-pages-'));
const dbPath = join(tmp, 'test.db');
let proc = null; let jar = '';
const start = () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: dbPath, APP_SECRET: 'test-secret-pages-401-0123456789abcdef',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
};
const waitUp = async () => {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch { /* إقلاع */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('الخادم لم يقلع');
};
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}), ...(opts.headers || {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  start(); await waitUp();
  const signup = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'صاحب الصفحات', phone: '0912345678', username: 'pageowner',
    password: 'Pages401pass' }) });
  ok(signup.status === 201, 'تسجيل مستأجر جديد');
  const boot0 = await call('/api/bootstrap');
  const wsId = boot0.data.user?.workspaceId;
  ok(wsId > 1, 'مساحة مستأجر مستقلة');
  // 1500 طلبية وهمية باستيراد CSV الحقيقي عبر المنصة
  const lines = ['Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total'];
  for (let i = 1; i <= 1500; i++) {
    lines.push(`28/12/2026,منتج تجريبي,زبون ${i},091${1000000 + i},طرابلس,جنزور,1,,100,15,115`);
  }
  const imported = await call('/api/import/csv', { method: 'POST',
    body: JSON.stringify({ csv: lines.join('\n') }) });
  ok(imported.status === 200 && imported.data.inserted === 1500,
    `استُوردت 1500 طلبية (${imported.data.inserted})`);

  const boot = await call('/api/bootstrap');
  ok(boot.data.orders?.length === 1000, `bootstrap: الصفحة الأولى 1000 فقط (وصل ${boot.data.orders?.length}، مجموع ${boot.data.ordersPage?.total})`);
  ok(boot.data.ordersPage?.total === 1500 && boot.data.ordersPage?.hasMore === true,
    'bootstrap: المجموع الكلي وhasMore معلنان');
  const page2 = await call('/api/orders/page?offset=1000&limit=1000');
  ok(page2.data.orders?.length === 500 && page2.data.ordersPage?.hasMore === false,
    'الصفحة الثانية: الباقي 500 واكتملت');
  const ids = new Set([...boot.data.orders, ...page2.data.orders].map((o) => o.id));
  ok(ids.size === 1500, 'الصفحتان معًا كل الطلبيات بلا تكرار ولا نقص');

  // تعديل واحد في المستأجر: الصفحات المتغيرة وحدها تُكتب فوق الأساسية
  const main1 = new DatabaseSync(dbPath, { readOnly: true });
  const blobHash1 = createHash('sha256')
    .update(main1.prepare('SELECT db_blob FROM workspaces WHERE id=?').get(wsId).db_blob)
    .digest('hex');
  main1.close();
  const edit = await call('/api/orders/bulk-status', { method: 'POST',
    body: JSON.stringify({ orderIds: [boot.data.orders[0].id], status: 'مؤكدة' }) });
  ok(edit.status === 200, 'تعديل طلبية واحدة في المستأجر');
  await call('/api/bootstrap'); // يفرض الحفظ عند تبديل المساحة
  const main2 = new DatabaseSync(dbPath, { readOnly: true });
  const ws = main2.prepare(
    'SELECT db_blob, db_page_count FROM workspaces WHERE id=?').get(wsId);
  const deltaPages = main2.prepare(
    'SELECT COUNT(*) AS n FROM workspace_db_pages WHERE workspace_id=?').get(wsId).n;
  const blobHash2 = createHash('sha256').update(ws.db_blob).digest('hex');
  main2.close();
  ok(blobHash1 === blobHash2, 'القاعدة الأساسية لم تُنسخ من جديد عند التعديل');
  ok(deltaPages > 0 && deltaPages < ws.db_page_count / 2,
    `الصفحات المتغيرة وحدها مكتوبة (${deltaPages} من ${ws.db_page_count})`);

  // إعادة إقلاع: التركيب من الأساسية + الصفحات يرجع بالتعديل نفسه
  proc.kill(); await new Promise((r) => proc.once('exit', r));
  start(); await waitUp();
  const boot2 = await call('/api/bootstrap');
  ok(boot2.data.ordersPage?.total === 1500, 'بعد إعادة الإقلاع: كل الطلبيات موجودة');
  ok(boot2.data.orders?.some((o) => o.status === 'مؤكدة'),
    'بعد إعادة الإقلاع: التعديل مركّب من الصفحات المتغيرة');
  console.log(`\n${n} فحص ناجح`);
} finally {
  try { proc?.kill(); } catch { /* مغلق */ }
}
