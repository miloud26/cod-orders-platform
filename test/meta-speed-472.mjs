// v472 سرعة Meta Ads: حسابات بالتوازي (حتى 3) ومجموع الحساب
// بالتوازي مع حملاته ورد أخف بلا تكرار الحملات، بنفس الأرقام
// حرفيًا واحتياط اتصال ثانٍ لنفس الحساب عند فشل الأول.
// بيانات وهمية فقط: كل طلب Meta ينتظر 400ms، فالتسلسلي القديم
// لثلاثة حسابات × طلبين = 2.4 ثانية على الأقل.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };

const PORT = 3399, MPORT = 3400, BASE = `http://localhost:${PORT}`;
let inFlight = 0, maxInFlight = 0;
const metaMock = createServer((req, res) => {
  inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
  const account = req.url.match(/act_(\d+)\//)?.[1];
  const badToken = (req.headers.authorization || '').includes('bad-token');
  setTimeout(() => {
    inFlight--;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (badToken) return res.end(JSON.stringify({ error: { code: 190, message: 'expired' } }));
    if (req.url.includes('level=account')) {
      return res.end(JSON.stringify({ data: [{ spend: '100', account_currency: 'USD' }] }));
    }
    res.end(JSON.stringify({ data: [{
      campaign_id: `c${account}`, campaign_name: `حملة ${account}`, spend: '100',
      impressions: '10', clicks: '1', actions: [], account_currency: 'USD' }] }));
  }, 600);
});
await new Promise((r) => metaMock.listen(MPORT, r));
const tmp = mkdtempSync(join(tmpdir(), 'korvex-meta472-'));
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
    DB_PATH: join(tmp, 't.db'), APP_SECRET: 'meta472-test-secret-0123456789',
    META_GRAPH_BASE_URL: `http://localhost:${MPORT}`,
    ALLOW_PRIVATE_INTEGRATION_URLS: '1', META_ADS_AUTO_SYNC_INTERVAL_MS: '3600000',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'وهمي', username: 'meta472', password: 'MetaPass123' }) });
  ok(r.status === 201, 'إعداد مدير وهمي');
  // حساب 111 بتوكن فاشل أولًا ثم اتصال احتياطي ناجح، و222 و333 عاديان
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'فاشل', token: 'bad-token', adAccounts: ['111'], active: true }) });
  ok(r.status === 201, 'ربط اتصال بتوكن فاشل لحساب 111');
  r = await call('/api/apps/meta-ads', { method: 'POST', body: JSON.stringify({
    name: 'رئيسي', token: 'fake-token', adAccounts: ['111', '222', '333'], active: true }) });
  ok(r.status === 201, 'ربط ثلاثة حسابات باتصال ناجح');
  const t0 = Date.now();
  r = await call('/api/meta/spend?preset=last_30d&force=1');
  const elapsed = Date.now() - t0;
  ok(r.status === 200 && r.data.grossSpend === 300,
    `المجموع نفسه 100×3=300 رغم التوازي (${r.data.grossSpend})`);
  ok(JSON.stringify((r.data.accountTotals || []).map((t) => [t.accountId, t.spend]))
      === JSON.stringify([['111', 100], ['222', 100], ['333', 100]]),
    'تفصيل الحسابات بترتيبها الأول مرة واحدة لكل حساب');
  ok((r.data.campaigns || []).length === 3, 'ثلاث حملات لا تكرار');
  ok(!(r.data.errors || []).length,
    'نجاح الاحتياطي محا خطأ التوكن الفاشل فلا سحب جزئي كاذب');
  ok(maxInFlight >= 3, `طلبات Meta بالتوازي فعلًا (ذروة ${maxInFlight} معًا)`);
  ok(elapsed < 3400,
    `السحب أسرع من التسلسلي القديم 3.6s+ (${elapsed}ms)`);
  ok((r.data.byProduct || []).every((p) => !('campaigns' in p)),
    'byProduct بلا تكرار حملات داخل الرد');
  r = await call('/api/meta/spend?preset=last_30d');
  ok(r.data.grossSpend === 300 && r.data.cached === true,
    'القراءة من اللقطة نفس 300');
} finally {
  proc?.kill();
  metaMock.close();
}
console.log(`\n✅ meta-speed-472: ${n} فحص ناجح`);
