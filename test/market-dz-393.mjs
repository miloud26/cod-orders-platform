// v393 ميلود: نسخة السوق الجزائري بنفس اليوزر — toggle في الناف بار
// يبدّل بين الجزائر (قاعدة مستقلة فارغة تمامًا) وليبيا (البيانات كما هي).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const serverJs = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(serverJs.includes('version: 401'), 'health v393');
ok(app.includes('data-market="DZ"') && app.includes('data-market="LY"')
  && app.includes('🇩🇿') && app.includes('🇱🇾'), 'toggle السوق في الناف بار');

const PORT = 3241; const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-market-'));
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-market-393-0123456789abcdef',
}, stdio: ['ignore', 'pipe', 'pipe'] });
let jar = '';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}), ...(opts.headers || {}) } });
  const set = r.headers.getSetCookie?.() || [];
  for (const c of set) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* إقلاع */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const signup = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'صاحب السوق', phone: '0912345678', username: 'marketowner', password: 'Market393pass' }) });
  ok(signup.status === 201, 'تسجيل صاحب البزنس عادي كما هو');
  const ly = await call('/api/bootstrap');
  ok(ly.data.user?.market === 'LY' && ly.data.user?.username === 'marketowner', 'البداية سوق ليبيا بنفس اليوزر');
  const sw = await call('/api/market', { method: 'POST', body: JSON.stringify({ market: 'DZ' }) });
  ok(sw.status === 200 && sw.data.market === 'DZ', 'التبديل للجزائر');
  const dz = await call('/api/bootstrap');
  ok(dz.data.user?.market === 'DZ' && dz.data.user?.username === 'marketowner',
    'نفس اليوزر ونفس الجلسة في السوق الجزائري');
  const orders = dz.data.orders || dz.data.data?.orders || [];
  const products = dz.data.products || dz.data.data?.products || [];
  ok(Array.isArray(orders) && orders.length === 0, 'الجزائر: لا طلبيات أبدًا');
  ok(Array.isArray(products) && products.length === 0, 'الجزائر: لا منتجات أبدًا');
  ok(dz.data.user?.workspaceId !== ly.data.user?.workspaceId, 'قاعدة جزائرية مستقلة عن الليبية');
  const back = await call('/api/market', { method: 'POST', body: JSON.stringify({ market: 'LY' }) });
  const ly2 = await call('/api/bootstrap');
  ok(back.status === 200 && ly2.data.user?.market === 'LY'
    && ly2.data.user?.workspaceId === ly.data.user?.workspaceId, 'العودة لليبيا نفس القاعدة الأصلية');
  const dzAgain = await call('/api/market', { method: 'POST', body: JSON.stringify({ market: 'DZ' }) });
  const dz2 = await call('/api/bootstrap');
  ok(dzAgain.status === 200 && dz2.data.user?.workspaceId === dz.data.user?.workspaceId,
    'الجزائر نفس القاعدة المجهزة لا تُنشأ من جديد كل مرة');
  console.log(`market-dz-393: ${n}/${n}`);
} finally { proc.kill('SIGKILL'); }
