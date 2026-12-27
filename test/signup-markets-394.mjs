// v394 ميلود: عند تسجيل حساب جديد يُعرض عليه السوق الجزائري
// أو الليبي أو معًا، والاختيار يُحترم (toggle لمعًا فقط).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
ok(readFileSync(join(ROOT, 'server.js'), 'utf8').includes('version: 399'), 'health v394');
const signupHtml = readFileSync(join(ROOT, 'frontend-src/signup.html'), 'utf8');
ok(signupHtml.includes('value="DZ"') && signupHtml.includes('value="LY"')
  && signupHtml.includes('value="BOTH"') && signupHtml.includes('السوق الجزائري')
  && signupHtml.includes('السوق الليبي') && signupHtml.includes('معًا'),
  'خيارات السوق الثلاثة في صفحة التسجيل');

const PORT = 3242; const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-signup-markets-'));
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-signup-markets-394-0123456789',
}, stdio: ['ignore', 'pipe', 'pipe'] });
async function signup(username, markets) {
  let jar = '';
  const call = async (path, opts = {}) => {
    const r = await fetch(BASE + path, { ...opts, headers: {
      'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';'); const [k] = pair.split('=');
      jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
    }
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const s = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    fullName: 'صاحب ' + username, phone: '0912345678', username,
    password: 'Market394pass', markets }) });
  const boot = await call('/api/bootstrap');
  return { s, boot, call };
}
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch { /* إقلاع */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const dz = await signup('dzonly', 'DZ');
  ok(dz.s.status === 201 && dz.boot.data.user?.market === 'DZ'
    && dz.boot.data.user?.markets === 'DZ', 'جزائري فقط: يدخل السوق الجزائري مباشرة');
  ok((await dz.call('/api/market', { method: 'POST', body: JSON.stringify({ market: 'LY' }) })).status === 403,
    'جزائري فقط: لا تبديل لليبيا');
  const ly = await signup('lyonly', 'LY');
  ok(ly.s.status === 201 && ly.boot.data.user?.market === 'LY'
    && ly.boot.data.user?.markets === 'LY', 'ليبي فقط: يدخل السوق الليبي');
  ok((await ly.call('/api/market', { method: 'POST', body: JSON.stringify({ market: 'DZ' }) })).status === 403,
    'ليبي فقط: لا تبديل للجزائر');
  const both = await signup('bothmarkets', 'BOTH');
  ok(both.s.status === 201 && both.boot.data.user?.markets === 'BOTH'
    && both.boot.data.user?.market === 'LY', 'معًا: يبدأ بليبيا والتبديل متاح');
  ok((await both.call('/api/market', { method: 'POST', body: JSON.stringify({ market: 'DZ' }) })).status === 200,
    'معًا: التبديل للجزائر يعمل');
  const bothDz = await both.call('/api/bootstrap');
  ok(bothDz.data.user?.market === 'DZ'
    && (bothDz.data.orders || []).length === 0, 'معًا: الجزائر فارغة تمامًا');
  console.log(`signup-markets-394: ${n}/${n}`);
} finally { proc.kill('SIGKILL'); }
