// v450: إصلاحات الفقاعات/البطاقات/الحسابات المثبتة من فرق الفحص.
// بيانات وهمية فقط: خادم محلي بقاعدة مؤقتة وحسابات Meta وهمية.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { IN_TRANSIT_CODES } from '../src/products.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const workers = readFileSync(join(ROOT, 'src/workers.js'), 'utf8');

// 5) OFD (المعيار out_for_delivery) قيد توصيل في كل القوائم
ok(app.includes('"OTD", "OFD", "DEX"') && app.includes('[ "OFD", "خارجة للتوصيل" ]'),
  'OFD في قائمة قيد التوصيل وبطاقاتها في الواجهة');
ok(IN_TRANSIT_CODES.includes('OFD'), 'OFD في IN_TRANSIT_CODES خادميًا');

// 1) فقاعات السايد بار تولد وتموت عند الصفر في التحديث التراكمي
ok(app.includes('s?.remove()') && app.includes('document.createElement("span")')
  && app.includes('korvexHasCount ? korvexNav.text : "!"'),
  'La التراكمية تنشئ الفقاعة عند 0←N وتحذفها عند N←0 وتنبيه نظرة عامة يظهر');
// 4) عدّاد الطلبات والتتبع = قيد التوصيل الآن فقط في الأدوار الثلاثة
ok((app.match(/count: \(K\.companyShipments \|\| \[\]\)\.filter\(p\)\.length/g) || []).length === 3,
  'عدّاد سايد بار الشحنات قيد التوصيل فقط (3 أدوار)');
// 2) فقاعة المدير مرشحة كفقاعات الحالات
ok(app.includes('z("in-transit", "قيد التوصيل الآن", [ ...M.values() ].reduce'),
  'فقاعة «قيد التوصيل الآن» للمدير بفلتر البحث/العامل/المنتج كالحالات');

// 3) الحذف/الإخفاء الجماعي: الناجح المثبت فقط والفشل معلن
ok(app.includes('doneIds: [], failedIds: []') && app.includes('n.failedIds.push(...t.slice(s))'),
  'korvexBulk يسجل الدفعات الناجحة والفاشلة');
ok(app.includes('korvexHideDone') && app.includes('korvexGoneIds')
  && (app.match(/partialError/g) || []).length >= 8,
  'الإخفاء والحذف النهائي وتغيير الحالة يطبقون الناجح فقط ويعلنون فشل الدفعة');

// 6) ختم تأكيد فاسد datetime لا يخفي المؤكدة (دوال الواجهة الحقيقية)
const grab = (start, end) => {
  const i = app.indexOf(start); const j = app.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`لم أجد ${start}`);
  return app.slice(i, j);
};
const E = (s) => String(s || '').includes('مؤكدة') || String(s || '').includes('مرفوعة');
const code = [
  grab('const korvexNormDay = e =>', '\n\n// v419'),
  grab('const korvexIdentityOf', '\nfunction M('),
  grab('function M(', '\n\nconst I ='),
  grab('function Wa(', '\nfunction za('),
].join('\n');
const { M } = new Function('E', 'Pa', 'K', `${code}; return { M };`)(E, () => true, {});
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = fmt.format(new Date());
const [y, mo, d] = today.split('-');
const corruptStamp = Number(d) > 12 ? `${y}-${d}-${mo}T00:00:00.000Z` : `${y}-29-12T00:00:00.000Z`;
const corruptDay = Number(d) > 12 ? today : '2026-12-29';
const corruptConfirmed = [{ status: 'مؤكدة', day: corruptDay,
  created_at: `${today}T10:00:00.000Z`, confirmed_at: corruptStamp }];
ok(M(corruptConfirmed, Number(d) > 12 ? 'today' : 'all').confirmedCount === 1,
  'confirmed_at فاسد بصيغة datetime يسقط لبديل سليم ولا تختفي المؤكدة');
const corruptNoDay = [{ status: 'مؤكدة', day: '', created_at: `${today}T10:00:00.000Z`,
  confirmed_at: corruptStamp }];
ok(M(corruptNoDay, 'today').confirmedCount === 1,
  'ختم فاسد بلا day يسقط لتاريخ الدخول السليم');
ok(!workers.includes('${o.day}T00:00:00.000Z')
  && (workers.match(/normalizeStoredDay\(o\.day\)/g) || []).length >= 2,
  'workers لا يختم confirmed_at من day فاسد (normalizeStoredDay)');

// 7) المستحق المتبقي السالب يظهر حقيقيًا
ok(app.includes('Je = "product" === K.view ? Oe : Oe - je')
  && app.includes('an = (e, t) => e - tn(t)'),
  'المستحق المتبقي بلا قص عند الصفر: مرتجع بعد سحب يظهر سالبًا');
// 8) تفاصيل المستحق/الصافي: الناقص «—» لا صفر
ok(app.includes('korvexDueVal') && app.includes('korvexCollectedVal')
  && app.includes('korvexReturnFeeVal') && app.includes('Pe(Oe)') && app.includes('Pe(Ge)'),
  'تفاصيل المستحق/الصافي والمحصّل ورسوم الرجوع «—» عند النقص كالبطاقة');
// 10) عملات Meta: لكل حساب عملته، الفارغة ليست USD، المختلطة لا تُجمع
ok(app.includes('korvexMetaUnknownCur') && app.includes('korvexMetaAcct')
  && app.includes('عملة غير معروفة') && app.includes('korvexMetaUsd = "USD" === korvexMetaSingleCur')
  && app.includes('korvexMetaCardValue = e => korvexMetaSingleCur ?'),
  'تفصيل Meta بعملة كل حساب والفارغة لا تُعامل USD في الربح والمختلطة لا تُجمع عدديًا');
// 9/11/12 خادميًا (وظيفيًا أدناه أيضًا)
ok(server.includes("attempted.has(`${source.connectionId ?? 'env'}:${id}`)"),
  'Meta: محاولة كل اتصال وحده فلا يحجب الفاشل الثاني');
ok(server.includes('const today = algiersToday()') && server.includes('algiersDayOf(o.created_at)'),
  'مبيعات المتجر «اليوم» واليومي بتوقيت Africa/Algiers');
ok(server.includes("'X-Export-Truncated'") && server.includes('normalizeStoredDay(o.day) || algiersDayOf(o.created_at)'),
  'تصدير الفلتر يعلن الاقتطاع ويسقط لـcreated_at عند غياب day');
ok(Number((server.match(/version: (\d+)/) || [])[1]) >= 452, 'النسخة');

// وظيفي: خادم وهمي + Meta وهمي
const PORT = 3450, MPORT = 3451, BASE = `http://localhost:${PORT}`;
const metaMock = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if ((req.headers.authorization || '').includes('bad-token'))
    return res.end(JSON.stringify({ error: { message: 'bad token', code: 190 } }));
  const account = req.url.match(/act_(\d+)\//)?.[1];
  const spend = { 111: '10', 222: '20', 333: '30' }[account] || '0';
  const currency = { 111: 'USD', 222: 'EUR' }[account]; // 333 بلا عملة
  if (req.url.includes('level=account'))
    return res.end(JSON.stringify({ data: [{ spend, ...(currency ? { account_currency: currency } : {}) }] }));
  return res.end(JSON.stringify({ data: [{ campaign_id: `c${account}`, campaign_name: 'وهمية',
    spend, impressions: '1', clicks: '0', actions: [],
    ...(currency ? { account_currency: currency } : {}) }] }));
});
await new Promise((r) => metaMock.listen(MPORT, r));
const tmp = mkdtempSync(join(tmpdir(), 'korvex-450-'));
const dbPath = join(tmp, 't.db');
let proc = null, jar = '';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, headers: r.headers, text: await r.text(),
    get data() { try { return JSON.parse(this.text); } catch { return {}; } } };
};
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: dbPath, APP_SECRET: 'korvex450-test-secret-0123456789',
    META_GRAPH_BASE_URL: `http://localhost:${MPORT}`,
    ALLOW_PRIVATE_INTEGRATION_URLS: '1', META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'وهمي', username: 'korvex450', password: 'FakePass123' }) });
  ok(r.status === 201, 'إعداد مدير وهمي');
  // 9) حساب 111 مربوط باتصالين: الأول فاشل والثاني ناجح
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'فاشل', token: 'bad-token', adAccounts: ['111'], active: true }) });
  ok(r.status === 201, 'ربط أول فاشل للحساب 111');
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'ناجح', token: 'good-token', adAccounts: ['111', '222', '333'], active: true }) });
  ok(r.status === 201, 'ربط ثانٍ ناجح لنفس الحساب مع 222 و333');
  r = await call('/api/meta/spend?preset=last_30d&force=1');
  const totals = Object.fromEntries((r.data.accountTotals || []).map((t) => [t.accountId, t]));
  ok(totals['111']?.spend === 10 && totals['111']?.currency === 'USD',
    `فشل الاتصال الأول لم يحجب الثاني: 111 سُحب $10 (${JSON.stringify(totals['111'])})`);
  ok(!(r.data.errors || []).length, 'لا خطأ جزئي كاذب بعد نجاح الاتصال الثاني');
  ok(totals['222']?.currency === 'EUR' && totals['333'] && !totals['333'].currency,
    'عملة كل حساب كما هي: 222 EUR و333 فارغة لا USD مخترعة');

  // بيانات وهمية مباشرة في القاعدة المؤقتة
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  const ins = db.prepare(`INSERT INTO orders(dedupe_key, day, product, customer_name, phone,
    total, status, source, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const nowIso = new Date().toISOString();
  // 12) بلا day ودخولها اليوم بتوقيت الجزائر
  ins.run('fake450-noday', '', 'وهمي450', 'زبون وهمي', '0910000450', 100, 'مؤكدة', 'sheet',
    `${today}T10:00:00.000Z`, nowIso);
  // 11) طلب متجر 00:30 بتوقيت الجزائر اليوم = 23:30 UTC أمس
  const storeAt = new Date(`${today}T00:30:00+01:00`).toISOString();
  ins.run('fake450-store', today, 'متجر450', 'زبون وهمي', '0910000451', 50, 'مؤكدة', 'store',
    storeAt, nowIso);
  r = await call('/api/export/csv', { method: 'POST', body: JSON.stringify({
    filter: { product: 'وهمي450', from: today, to: today } }) });
  ok(r.status === 200 && r.headers.get('x-exported-count') === '1'
    && r.headers.get('x-export-truncated') === '0',
    'تصدير الفترة يشمل بلا day بسقوطه لـcreated_at');
  r = await call('/api/store');
  ok(r.status === 200 && r.data.stats?.ordersToday === 1
    && (r.data.dailyOrders || []).some((x) => x.day === today && x.n === 1),
    `طلب متجر 00:30 جزائريًا يُحسب اليوم لا أمس UTC (ordersToday=${r.data.stats?.ordersToday})`);
  // 12) اقتطاع معلن عند 10000
  db.exec('BEGIN');
  for (let i = 0; i < 10001; i++)
    ins.run(`fake450-cut-${i}`, today, 'اقتطاع450', 'وهمي', '0910000452', 1, 'مؤكدة', 'sheet', nowIso, nowIso);
  db.exec('COMMIT');
  db.close();
  r = await call('/api/export/csv', { method: 'POST', body: JSON.stringify({
    filter: { product: 'اقتطاع450' } }) });
  ok(r.status === 200 && r.headers.get('x-export-truncated') === '1'
    && r.headers.get('x-export-total-matched') === '10001'
    && r.headers.get('x-exported-count') === '10000',
    'اقتطاع التصدير عند 10000 معلن بالترويسات مع المجموع المطابق');
} finally {
  proc?.kill();
  metaMock.close();
}
console.log(`\n✅ bubbles-cards-accounts-450: ${n} فحص ناجح`);
