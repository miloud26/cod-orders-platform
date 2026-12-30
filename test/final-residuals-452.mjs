// v452 مرحلة الإصلاح النهائي: بقايا التحقق الأربع — بيانات وهمية فقط.
// 1) datetime مستحيل تقويميًا يُرفض ويسقط لبديل سليم (واجهة+خادم)
// 2) grossSpend لا يجمع عملات مختلطة/فارغة: null مع تفصيل كل حساب
// 3) اقتطاع التصدير مرئي في رسالة الواجهة (X-Export-Truncated)
// 4) حارس المحذوفة localStorage/korvexGuardKey لا sessionStorage
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSheetDate } from '../src/orders.js';
import { algiersDay } from '../src/workers.js';
import { metaGrossSpend, metaSpendCurrency } from '../src/meta-ads.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');

// 1) دوال الواجهة الحقيقية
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
const { M, Wa, korvexDayKey } = new Function('E', 'Pa', 'K',
  `${code}; return { M, Wa, korvexDayKey };`)(E, () => true, {});
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = fmt.format(new Date());
const y = today.slice(0, 4);
const impossible = `${y}-02-31T10:00:00.000Z`;
ok(korvexDayKey(impossible) === '', 'korvexDayKey يرفض 2026-02-31T…Z ولا يدوّره إلى 03-03');
ok(korvexDayKey(`${y}-29-12T10:00:00.000Z`) === '', 'korvexDayKey يرفض datetime مبدَّل الشهر/اليوم');
ok(korvexDayKey('2024-02-29T10:00:00.000Z') === '2024-02-29', 'يوم كبيس سليم يمر كما هو');
ok(Wa(impossible, 'today') === false, 'Wa لا يحسب المستحيل في اليوم ولا في يوم مدوَّر');
const enteredToday = `${today}T10:00:00.000Z`;
ok(M([{ status: 'مؤكدة', day: today, created_at: enteredToday, confirmed_at: impossible }], 'today')
  .confirmedCount === 1, 'مؤكدة بختم مستحيل تسقط لتاريخ الدخول السليم ولا تختفي من اليوم');
const incFallback = M([{ status: 'مؤكدة', day: '', created_at: impossible, confirmed_at: enteredToday }], 'today');
ok(incFallback.incomingCount === 1 && incFallback.confirmedCount === 1,
  'واردة بدخول مستحيل تسقط لختم التأكيد السليم واردةً ومؤكدةً اليوم');
ok(M([{ status: 'مؤكدة', day: `${y}-02-31`, created_at: impossible, confirmed_at: enteredToday }], 'today')
  .incomingCount === 1, 'day ودخول مستحيلان معًا يسقطان لبديل سليم');
// خادميًا نفس الحماية
ok(parseSheetDate(impossible).day === '', 'parseSheetDate يرفض المستحيل بمنطقة زمنية بلا يوم مدوَّر');
ok(parseSheetDate('2024-02-29T10:00:00.000Z').day === '2024-02-29', 'parseSheetDate يقبل الكبيس السليم');
ok(algiersDay(impossible) === '' && algiersDay(`${y}-02-31`) === '',
  'workers algiersDay يرفض المستحيل datetime ويومًا');
ok(server.includes('normalizeStoredDay(isoDay[1]) !== isoDay[1]'),
  'algiersDayOf/parseDeferredUploadAt خادميًا بنفس رفض المستحيل');

// 2) grossSpend وحدةً
const mixed = [
  { accountId: '111', spend: 10, currency: 'USD' },
  { accountId: '222', spend: 20, currency: 'EUR' },
  { accountId: '333', spend: 30, currency: '' },
];
ok(metaGrossSpend(mixed) === null && metaSpendCurrency(mixed) === null,
  '10 USD + 20 EUR + 30 فارغة = null لا 60');
ok(metaGrossSpend([{ accountId: '1', spend: 10, currency: 'USD' },
  { accountId: '2', spend: 5, currency: 'USD' }]) === 15
  && metaSpendCurrency([{ accountId: '1', spend: 10, currency: 'USD' }]) === 'USD',
  'عملة وحيدة معروفة تُجمع كما كانت');
ok(metaGrossSpend([{ accountId: '1', spend: 10, currency: '' }]) === null,
  'عملة فارغة وحدها null لا مجموع بلا عملة');
ok(metaGrossSpend([]) === 0, 'بلا حسابات المجموع صفر حقيقي');
ok(app.includes('K.metaGrossSpend = korvexGross') && app.includes('korvexMetaUsd && (!n')
  && app.includes('الإنفاق لكل حساب بعملته'),
  'الواجهة تبقي null غير متاح والربح/التكلفة USD وحيدة والتنبيه بالتفصيل');

// 3) اقتطاع التصدير مرئي
ok((app.match(/headers\.get\("X-Export-Truncated"\)/g) || []).length === 2
  && (app.match(/التصدير مقتطع/g) || []).length === 2,
  'مسارا تصدير الواجهة (فلتر/محددة) يقرآن X-Export-Truncated وينبّهان عند الاقتطاع');
ok(server.includes("'X-Export-Truncated': '0'") && server.includes("'X-Export-Truncated': truncated ? '1' : '0'"),
  'الخادم يعلن الاقتطاع في مسارات التصدير كلها');

// 4) الحارس الدائم
ok(app.includes('localStorage.setItem(korvexGuardKey("Gone")')
  && !app.includes('sessionStorage.setItem(korvexGoneKey')
  && app.includes('حارس localStorage الدائم (v451)'),
  'حارس المحذوفة localStorage/korvexGuardKey والتعليق القديم مصحح');
ok(Number((server.match(/version: (\d+)/) || [])[1]) >= 452, 'النسخة');

// وظيفي: خادم وهمي + Meta وهمي (111 USD ‏10، 222 EUR ‏20، 333 فارغة 30)
const PORT = 3452, MPORT = 3453, BASE = `http://localhost:${PORT}`;
const metaMock = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  const account = req.url.match(/act_(\d+)\//)?.[1];
  const spend = { 111: '10', 222: '20', 333: '30' }[account] || '0';
  const currency = { 111: 'USD', 222: 'EUR' }[account];
  if (req.url.includes('level=account'))
    return res.end(JSON.stringify({ data: [{ spend, ...(currency ? { account_currency: currency } : {}) }] }));
  return res.end(JSON.stringify({ data: [{ campaign_id: `c${account}`, campaign_name: 'وهمية452',
    spend, impressions: '1', clicks: '0', actions: [],
    ...(currency ? { account_currency: currency } : {}) }] }));
});
await new Promise((r) => metaMock.listen(MPORT, r));
const tmp = mkdtempSync(join(tmpdir(), 'korvex-452-'));
let proc = null, jar = '';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  const text = await r.text();
  return { status: r.status, headers: r.headers, text,
    data: (() => { try { return JSON.parse(text); } catch { return {}; } })() };
};
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 't.db'), APP_SECRET: 'korvex452-test-secret-0123456789',
    META_GRAPH_BASE_URL: `http://localhost:${MPORT}`,
    ALLOW_PRIVATE_INTEGRATION_URLS: '1', META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  ok(r.data.version >= 440, 'health حي محليًا 452');
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'وهمي452', username: 'korvex452', password: 'FakePass123' }) });
  ok(r.status === 201, 'إعداد مدير وهمي');
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'مختلط452', token: 'good-token', adAccounts: ['111', '222', '333'], active: true }) });
  ok(r.status === 201, 'ربط Meta وهمي بثلاثة حسابات مختلطة العملات');
  const mixedConnId = r.data.app?.id || r.data.id;
  r = await call('/api/meta/spend?preset=last_30d&force=1');
  const totals = Object.fromEntries((r.data.accountTotals || []).map((t) => [t.accountId, t]));
  ok(r.data.grossSpend === null && r.data.grossSpendCurrency === null,
    `grossSpend مختلط null لا 60 (${r.data.grossSpend})`);
  ok(totals['111']?.spend === 10 && totals['111']?.currency === 'USD'
    && totals['222']?.spend === 20 && totals['222']?.currency === 'EUR'
    && totals['333']?.spend === 30 && !totals['333'].currency,
    'تفصيل كل حساب بعملته كما هي والفارغة فارغة');
  ok(r.data.totalSpend === null && r.data.unassignedSpend === null,
    'totalSpend/unassignedSpend المختلطان null أيضًا');
  ok((r.data.currencies || []).sort().join(',') === 'EUR,USD', 'currencies المعلنة EUR,USD');
  // سحب التطبيق المختلط وحده: appSpend null مع تفصيله
  r = await call(`/api/apps/meta-ads/${mixedConnId}/sync`, { method: 'POST',
    body: JSON.stringify({ preset: 'last_30d' }) });
  ok(r.data.appSpend === null && (r.data.appAccountTotals || []).length === 3,
    'appSpend المختلط null مع تفصيل حسابات التطبيق');
  // تصدير المحددة: ترويسات إعلان الاقتطاع موجودة وغير مقتطع
  r = await call('/api/import/csv', { method: 'POST', body: JSON.stringify({
    csv: 'Date,Product,full name,Phone,Wilaya,Commune,Quantity,Variant,price,delevery,total,حالة الطلب\n'
      + `${today},وهمي452,زبون وهمي,0910000452,طرابلس,طريق المطار,1,,100,15,115,مؤكدة` }) });
  ok(r.data.inserted === 1, 'استيراد طلبية وهمية واحدة للتصدير');
  r = await call('/api/bootstrap');
  const orderId = r.data.orders?.[0]?.id;
  r = await call('/api/export/csv', { method: 'POST', body: JSON.stringify({ ids: [orderId] }) });
  ok(r.status === 200 && r.headers.get('x-export-truncated') === '0'
    && r.headers.get('x-export-total-matched') === '1'
    && r.headers.get('x-exported-count') === '1',
    'تصدير المحددة يعلن X-Export-Truncated والمجموع المطابق');
} finally {
  proc?.kill();
  metaMock.close();
}
console.log(`\n✅ final-residuals-452: ${n} فحص ناجح`);
