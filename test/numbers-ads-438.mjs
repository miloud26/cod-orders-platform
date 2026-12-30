// v438 أرقام/حسابات/إعلانات: بطء الحسابات، خانات KPI تتغير مع كل
// رفراش، ومشاكل تحديث Ads. بيانات وهمية فقط، خادم محلي، Meta وهمي.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');

// --- ثوابت الإصلاح ---
ok(!serverJs.includes('Math.floor(Date.now()/60000)}`;'),
  'مفتاح كاش bootstrap بلا دقيقة ساعة تنهيه كل دقيقة');
ok(serverJs.includes("const META_AUTO_PRESETS = ['today', 'last_30d'];"),
  'دورة Meta الأوتوماتيكية: اليوم وآخر شهر فقط، لا ست فترات منها maximum');
ok(serverJs.includes('options.force ? 1 : 0') && serverJs.includes('metaSyncPending'),
  'طابور Meta بأولوية للسحب اليدوي');
ok(serverJs.includes('فحص الاستحقاق يُعاد داخل الطابور'),
  'طلبات خلفية مكررة لنفس الفترة لا تسحب من ميتا تباعًا');
ok(app.includes('korvexPaIndex') && !app.includes('(K.companyShipments || []).filter(t => t.ref_number'),
  'Pa مفهرسة لا ترشّح كل الشحنات لكل طلبية');
ok(app.includes('korvexPrevShipments.length > K.shipments.length')
  && app.includes('korvexPrevCompany.length > K.companyShipments.length'),
  'تحديث صامت بلا تغيير يستعيد الشحنات كاملة لا أول 1000');
ok(app.includes('korvexMetaPartial') && app.includes('سحب جزئي: حساب لم يُحدَّث'),
  'خانة إنفاق الإعلانات تعرض المعروف مع تحذير جزئي بدل —');
ok(app.includes('t && r !== dt() && K.settings.metaConfigured'),
  'تغيّر الفترة أثناء سحب الخلفية يعيد السحب فورًا');

// --- Pa: نفس المعنى حرفيًا، بسرعة مفهرسة ---
{
  const grab = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));
  const code = grab('let korvexPaIndex', '\nfunction Za()');
  const K = { shipments: [], companyShipments: [] };
  const Ga = (e) => e.status === 'تم الرفع إلى شركة التوصيل يدويًا';
  const C = (s) => s;
  const { Pa } = new Function('K', 'Ga', 'C', `${code}; return { Pa };`)(K, Ga, C);
  K.shipments = [{ order_id: 1, status_code: 'RJCT' }, { order_id: 2, status_code: 'OTD' }];
  K.companyShipments = [{ ref_number: 'ORD-3', status_code: 'RJCT' },
    { ref_number: 'ORD-3', status_code: 'DTR' }, { ref_number: 'ORD-4', status_code: 'RJCT' }];
  ok(Pa({ id: 1, status: 'مؤكدة' }) === false, 'Pa: RJCT وحيدة ليست مرفوعة');
  ok(Pa({ id: 2, status: 'مؤكدة' }) === true, 'Pa: شحنة غير RJCT مرفوعة');
  ok(Pa({ id: 3, status: 'مؤكدة' }) === true, 'Pa: شركة DTR بعد RJCT مرفوعة');
  ok(Pa({ id: 4, status: 'مرفوعة لشركة التوصيل' }) === false, 'Pa: RJCT شركة وحدها ترجع للعمل');
  ok(Pa({ id: 9, status: 'مرفوعة لشركة التوصيل' }) === true, 'Pa: حالة مرفوعة بلا شحنة تبقى مخفية');
  ok(Pa({ id: 9, status: 'تم الرفع إلى شركة التوصيل يدويًا' }) === true, 'Pa: يدوية مرفوعة');
  // 15 ألف طلبية × 15 ألف شحنة: المفهرسة تنهي بسرعة، التربيعية لا
  K.shipments = Array.from({ length: 15000 }, (_, i) => ({ order_id: i + 1, status_code: 'OTD' }));
  K.companyShipments = Array.from({ length: 15000 }, (_, i) => ({ ref_number: `ORD-${i + 1}`, status_code: 'DTR' }));
  const t0 = performance.now();
  let up = 0;
  for (let i = 1; i <= 15000; i++) if (Pa({ id: i, status: 'مؤكدة' })) up++;
  const ms = performance.now() - t0;
  ok(up === 15000 && ms < 1000, `Pa ×15000 مفهرسة: ${ms.toFixed(0)}ms`);
}

// --- en: مؤشر واحد = نفس تخصيص السحبات حرفيًا ---
{
  const grab = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));
  const code = grab('function en(e)', '\nconst tn =');
  const ships = [], payouts = [];
  for (let i = 0; i < 200; i++) ships.push({ status_code: i % 3 ? 'DTR' : 'RTS',
    delivered_or_returned_date: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`,
    customer_due: (i * 37) % 90 });
  for (let i = 0; i < 40; i++) payouts.push({ id: i + 1,
    payout_date: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, amount: (i * 53) % 400 });
  const K = { companyShipments: ships, payouts };
  const { en } = new Function('K', 'Ha', 'Wa', '_a',
    `${code}; return { en };`)(K, (x) => Number(x.customer_due) || 0,
    (d, p) => p === 'all' || String(d) >= '2026-12-15', ['RTS']);
  // مرجع بطيء بنفس المنطق القديم
  const brute = (period) => {
    const t = ships.filter((x) => x.status_code === 'DTR' || x.status_code === 'RTS')
      .map((x) => ({ date: x.delivered_or_returned_date, amount: x.customer_due,
        inView: period === 'all' || x.delivered_or_returned_date >= '2026-12-15' }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const a = [...payouts].sort((x, y) => String(x.payout_date).localeCompare(String(y.payout_date)) || x.id - y.id);
    let allocated = 0; const covering = [];
    for (const p of a) { let left = p.amount, got = 0;
      for (const row of t) { if (left <= 0) break; if (row.amount <= 0) continue;
        const take = Math.min(left, row.amount); row.amount -= take; left -= take;
        if (row.inView) got += take; }
      if (got > 0) { allocated += got; covering.push(p.id); } }
    return { allocated, covering: covering.reverse() };
  };
  for (const period of ['all', 'month']) {
    const got = en(period), want = brute(period);
    ok(got.allocated === want.allocated
      && got.covering.map((x) => x.id).join(',') === want.covering.join(','),
      `en(${period}) مؤشر واحد = التخصيص القديم (${got.allocated})`);
  }
}

// --- computeStats + enrich + كاش ملفات العامل ---
{
  const { computeStats } = await import('../src/orders.js');
  const orders = [
    { id: 1, status: 'مؤكدة', total: 100 }, { id: 2, status: 'مرفوعة لشركة التوصيل', total: 200 },
    { id: 3, status: 'ملغاة', total: 50 }, { id: 4, status: 'لم يتم الرد', total: 70 },
    { id: 5, status: 'جديد', total: 30 }];
  const ships = [
    { order_id: 1, status_code: 'DTR', collected_amount: 90, paid_to_customer: 1 },
    { order_id: 2, status_code: 'RTS', collected_amount: 0 },
    { order_id: 3, status_code: 'RJCT', collected_amount: 999 },
    { order_id: 99, status_code: 'DTR', collected_amount: 999 }];
  const s = computeStats(orders, ships);
  ok(s.total === 5 && s.confirmed === 2 && s.cancelled === 1 && s.noAnswer === 1
    && s.shipped === 2 && s.delivered === 1 && s.returned === 1 && s.collected === 90
    && s.confirmedValue === 300 && s.totalValue === 450,
    'computeStats مرور واحد بنفس الأرقام');
  const { enrichCompanyShipments } = await import('../src/products.js');
  const catalog = [{ id: 1, sheet_name: 'منتج أ', variants: [{ id: 11, sku: '123', variant_name: 'أسود' }] }];
  const enriched = enrichCompanyShipments(catalog,
    [{ code: 'N1', ref_number: '', sku: '0123', description: 'منتج أ', raw_json: '' }], []);
  ok(enriched[0].variant_name === 'أسود' && enriched[0].sheet_product_name === 'منتج أ',
    'enrich بلا raw_json يصل للمتغير بمعرفه');
}

// --- HTTP: مساحة وهمية كبيرة نسبيًا + Meta وهمي ---
const PORT = 3297, MPORT = 3298, BASE = `http://localhost:${PORT}`;
let metaRequests = [];
const metaMock = createServer((req, res) => {
  metaRequests.push(req.url);
  const account = req.url.match(/act_(\d+)\//)?.[1];
  setTimeout(() => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [{ campaign_id: `c${account}`,
      campaign_name: 'Camp', spend: account === '111' ? '10' : '5',
      impressions: '10', clicks: '1', actions: [] }] }));
  }, 250);
});
await new Promise((r) => metaMock.listen(MPORT, r));
const tmp = mkdtempSync(join(tmpdir(), 'korvex-numbers438-'));
const dbPath = join(tmp, 't.db');
let proc = null, jar = '';
const start = () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), DB_PATH: dbPath,
    APP_SECRET: 'numbers438-secret-0123456789abcdef',
    META_GRAPH_BASE_URL: `http://localhost:${MPORT}`, ALLOW_PRIVATE_INTEGRATION_URLS: '1',
    META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
};
const waitUp = async () => {
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('الخادم لم يقلع');
};
const call = async (path, opts = {}) => {
  const t0 = performance.now();
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})), ms: performance.now() - t0 };
};
try {
  start(); await waitUp();
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'أرقام', username: 'numbers438', password: 'NumbersPass123' }) });
  ok(r.status === 201, 'إعداد مدير وهمي');
  proc.kill(); await new Promise((res) => proc.once('exit', res));
  const N = 2500, statuses = ['مؤكدة', 'جديد', 'ملغاة', 'لم يتم الرد', 'مرفوعة لشركة التوصيل'];
  const codes = ['DTR', 'RTS', 'OTD', 'PKH', 'DTR'];
  const db = new DatabaseSync(dbPath);
  db.exec('BEGIN');
  const ins = db.prepare(`INSERT INTO orders(dedupe_key,day,hour,product,customer_name,phone,wilaya,commune,quantity,price,delevery,total,status,created_at,updated_at,confirmed_at)
    VALUES(?,?,?,?,?,?,?,?,1,100,15,115,?,?,?,?)`);
  const insS = db.prepare(`INSERT INTO shipments(order_id,code,ref_number,status_code,price,collected_amount,sheet_product_name,created_at,updated_at)
    VALUES(?,?,?,?,115,115,?,?,?)`);
  const insC = db.prepare(`INSERT INTO company_shipments(code,ref_number,status_code,price,collected_amount,customer_due,all_due_fees,company_created_at,recipient_name,recipient_mobile,recipient_zone,description,sheet_product_name,delivered_or_returned_date,updated_at)
    VALUES(?,?,?,115,115,100,15,?,?,?,?,?,?,?,?)`);
  let shipN = 0;
  for (let i = 1; i <= N; i++) {
    const day = `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, ts = `${day}T10:00:00.000Z`;
    ins.run(`n438-${i}`, day, i % 24, `منتج ${i % 7}`, `زبون ${i}`, `091${1000000 + i}`,
      'طرابلس', 'جنزور', statuses[i % 5], ts, ts, ts);
    if (i % 2 === 1) {
      insS.run(i, `N${700000 + i}`, `ORD-${i}`, codes[i % 5], `منتج ${i % 7}`, ts, ts);
      insC.run(`N${700000 + i}`, `ORD-${i}`, codes[i % 5], ts, `زبون ${i}`,
        `091${1000000 + i}`, 'طرابلس', `منتج ${i % 7}`, `منتج ${i % 7}`, day, ts);
      shipN++;
    }
  }
  db.exec('COMMIT'); db.close();
  start(); await waitUp(); jar = '';
  r = await call('/api/login', { method: 'POST', body: JSON.stringify({
    username: 'numbers438', password: 'NumbersPass123' }) });
  ok(r.status === 200, 'دخول');
  const boot1 = await call('/api/bootstrap');
  const boot2 = await call('/api/bootstrap');
  const boot3 = await call('/api/bootstrap');
  ok(boot1.data.ordersPage.total === N && boot1.data.shipmentsPage.total === shipN
    && boot1.data.companyShipmentsPage.total === shipN, 'bootstrap: مجاميع كاملة معلنة');
  ok(JSON.stringify(boot1.data.stats) === JSON.stringify(boot2.data.stats)
    && JSON.stringify(boot2.data.stats) === JSON.stringify(boot3.data.stats),
    'bootstrap ×3: نفس الإحصائيات حرفيًا بلا تغيير بيانات');
  console.log(`  bootstrap ms: ${boot1.ms.toFixed(0)} / ${boot2.ms.toFixed(0)} / ${boot3.ms.toFixed(0)}`);
  // سلسلة صفحات الشحنات بالمؤشر: كلها مرة واحدة
  for (const kind of ['local', 'company']) {
    let cursor = kind === 'local' ? boot1.data.shipmentsPage.cursor
      : boot1.data.companyShipmentsPage.cursor;
    const seen = new Set((kind === 'local' ? boot1.data.shipments
      : boot1.data.companyShipments).map((x) => x.code));
    let guard = 0;
    while (cursor !== null && guard++ < 10) {
      const page = await call(`/api/shipments/page?kind=${kind}&cursor=${encodeURIComponent(cursor)}&limit=1000`);
      ok(page.status === 200, `shipments/page ${kind} صفحة`);
      for (const row of page.data.rows) {
        assert.ok(!seen.has(row.code), `تكرار ${row.code}`);
        seen.add(row.code);
      }
      cursor = page.data.page.hasMore ? page.data.page.cursor : null;
      if (page.data.page.hasMore) assert.ok(cursor !== null, 'مؤشر للصفحة التالية');
    }
    ok(seen.size === shipN, `shipments/page ${kind}: ${seen.size}/${shipN} بلا تكرار ولا نقص`);
  }
  // إحصائيات منتج واحد: الشحنات من طلبياته وحده
  const prod = await call(`/api/stats?product=${encodeURIComponent('منتج 1')}`);
  const prodOrders = Math.floor((N - 1) / 7) + 1; // i%7==1
  ok(prod.data.total === prodOrders && prod.data.shipped <= prod.data.total,
    `stats منتج: طلبيات ${prod.data.total} وشحنات ${prod.data.shipped} من نفس النطاق`);
  // Meta: ثلاث طلبات خلفية متزامنة لنفس الفترة = سحب واحد لكل حساب
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'وهمي', token: 'fake-token', adAccounts: ['111', '222'], active: true }) });
  ok(r.status === 201, 'ربط Meta وهمي');
  metaRequests = [];
  const spends = await Promise.all([
    call('/api/meta/spend?preset=today'), call('/api/meta/spend?preset=today'),
    call('/api/meta/spend?preset=today')]);
  ok(spends.every((x) => x.status === 200 && x.data.grossSpend === 15),
    'Meta ×3 متزامنة: نفس الإنفاق 15');
  ok(metaRequests.length === 4,
    `Meta: حملات+مجموع حساب لكل حساب مرة واحدة لا ستة سحبات (${metaRequests.length})`);
  // أولوية اليدوي: شهر جارٍ، اليوم منتظر، يدوي أمس يتقدم على اليوم
  metaRequests = [];
  const order = [];
  const pMonth = call('/api/meta/spend?preset=last_30d').then(() => order.push('month'));
  await new Promise((res) => setTimeout(res, 60));
  const pToday = call('/api/meta/spend?preset=last_7d').then(() => order.push('week'));
  await new Promise((res) => setTimeout(res, 60));
  const pForce = call('/api/meta/spend?preset=yesterday&force=1').then(() => order.push('force'));
  await Promise.all([pMonth, pToday, pForce]);
  ok(order.indexOf('force') < order.indexOf('week'),
    `Meta: اليدوي يتقدم على المنتظر (${order.join('>')})`);
} finally {
  proc?.kill();
  metaMock.close();
}
console.log(`\n✅ numbers-ads-438: ${n} فحص ناجح`);
