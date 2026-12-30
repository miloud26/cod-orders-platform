// v439 إنفاق Meta: مجموع مستوى الحساب كما في Ads Manager، لا جمع
// صفوف الحملات المكررة، وكل حساب مرة واحدة مع تفصيله وعملته وفترته.
// بيانات وهمية فقط: حساب 688 + حساب ثانٍ 32 = 720 مفصّلة لا مكررة.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dedupeMetaCampaigns, dedupeMetaAccountTotals,
  metaAccountTotalsFromCampaigns } from '../src/meta-ads.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

// وحدات: تكرار حملة/حساب لا يُحسب مرتين
ok(dedupeMetaCampaigns([
  { accountId: '111', campaignId: 'c1', name: 'A', spend: 656 },
  { accountId: '111', campaignId: 'c2', name: 'B', spend: 32 },
  { accountId: '111', campaignId: 'c2', name: 'B', spend: 32 },
]).reduce((a, c) => a + c.spend, 0) === 688, 'حملة مكررة: 656+32=688 لا 720');
ok(dedupeMetaAccountTotals([
  { accountId: '111', spend: 688 }, { accountId: '111', spend: 688 },
  { accountId: '222', spend: 32 },
]).reduce((a, t) => a + t.spend, 0) === 720, 'حساب مربوط مرتين: 688+32=720');
ok(metaAccountTotalsFromCampaigns([
  { accountId: '111', campaignId: 'c1', spend: 688, currency: 'USD' },
  { accountId: '111', campaignId: 'c1', spend: 688, currency: 'USD' },
])[0].spend === 688, 'مجاميع مشتقة من لقطة قديمة بلا تكرار');

const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(serverJs.includes('level=account&fields=spend,account_currency'),
  'الخادم يسحب مجموع مستوى الحساب وعملته من Meta');
ok(app.includes('K.metaGrossSpend') && app.includes('korvexMetaBreakdown'),
  'الواجهة تعرض مجموع الخادم الرسمي مع تفصيل الحسابات');

const PORT = 3397, MPORT = 3398, BASE = `http://localhost:${PORT}`;
let metaRequests = [];
const metaMock = createServer((req, res) => {
  metaRequests.push(req.url);
  const account = req.url.match(/act_(\d+)\//)?.[1];
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (req.url.includes('level=account')) {
    return res.end(JSON.stringify({ data: [{
      spend: account === '111' ? '688' : '32', account_currency: 'USD' }] }));
  }
  const rows = account === '111'
    ? [{ campaign_id: 'c1', campaign_name: 'A', spend: '656', impressions: '10', clicks: '1', actions: [], account_currency: 'USD' },
       { campaign_id: 'c2', campaign_name: 'B', spend: '32', impressions: '10', clicks: '1', actions: [], account_currency: 'USD' },
       { campaign_id: 'c2', campaign_name: 'B', spend: '32', impressions: '10', clicks: '1', actions: [], account_currency: 'USD' }]
    : [{ campaign_id: 'c3', campaign_name: 'C', spend: '32', impressions: '10', clicks: '1', actions: [], account_currency: 'USD' }];
  res.end(JSON.stringify({ data: rows }));
});
await new Promise((r) => metaMock.listen(MPORT, r));
const tmp = mkdtempSync(join(tmpdir(), 'korvex-meta439-'));
let proc = null, jar = '';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
    PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 't.db'), APP_SECRET: 'meta439-test-secret-0123456789',
    META_GRAPH_BASE_URL: `http://localhost:${MPORT}`,
    ALLOW_PRIVATE_INTEGRATION_URLS: '1', META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'وهمي', username: 'meta439', password: 'MetaPass123' }) });
  ok(r.status === 201, 'إعداد مدير وهمي');
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'رئيسي', token: 'fake-token', adAccounts: ['111', '222'], active: true }) });
  ok(r.status === 201, 'ربط حسابين وهميين');
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'مكرر', token: 'fake-token-2', adAccounts: ['222'], active: true }) });
  const dupApp = r.data.app;
  ok(r.status === 201, 'ربط ثانٍ لنفس الحساب 222');
  metaRequests = [];
  r = await call('/api/meta/spend?preset=last_30d&force=1');
  ok(r.status === 200 && r.data.grossSpend === 720,
    `المجموع الرسمي 688+32=720 (${r.data.grossSpend})`);
  ok(JSON.stringify((r.data.accountTotals || []).map((t) => [t.accountId, t.spend]))
      === JSON.stringify([['111', 688], ['222', 32]]),
    'تفصيل الحسابات: 111=688 و222=32 مرة واحدة');
  ok((r.data.campaigns || []).length === 3,
    'الحملة المكررة محذوفة من القائمة (3 لا 4)');
  ok((r.data.currencies || []).join(',') === 'USD', 'العملة USD معروفة');
  const days = (Date.parse(r.data.range.until) - Date.parse(r.data.range.since)) / 86400000;
  ok(days === 29, `فترة آخر شهر معلنة بالتواريخ (${r.data.range.since} ← ${r.data.range.until})`);
  ok(metaRequests.filter((u) => u.includes('act_222/') && u.includes('level=campaign')).length === 1,
    'الحساب المكرر الربط سُحب مرة واحدة');
  r = await call(`/api/apps/meta-ads/${dupApp.id}/sync`, { method: 'POST',
    body: JSON.stringify({ preset: 'last_30d' }) });
  ok(r.status === 200 && r.data.appSpend === 32,
    `سحب التطبيق المكرر وحده: 32 لا مضاعفة (${r.data.appSpend})`);
  r = await call('/api/meta/spend?preset=last_30d');
  ok(r.data.grossSpend === 720 && r.data.cached === true,
    'القراءة من اللقطة المحفوظة نفس 720 بلا تكرار');
} finally {
  proc?.kill();
  metaMock.close();
}
console.log(`\n✅ meta-spend-439: ${n} فحص ناجح`);
