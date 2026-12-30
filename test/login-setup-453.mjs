// v453 ميلود: «إعداد أول مدير» ظهرت على منصة فيها مستخدمون لأن
// نسخة خادم محلية فارغة فشلت مزامنتها مع Turso وردّ /api/me
// setupRequired=true. الإعداد لقاعدة فارغة حقًا بعد مزامنة مثبتة
// فقط، وبطاقتا الدخول تبقيان عند أي خطأ.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const ROOT = new URL('..', import.meta.url).pathname;
let port = 33453;
async function start(dbPath, extraEnv = {}) {
  const p = port++;
  const child = spawn('node', ['server.js'], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(p),
      DB_PATH: dbPath, APP_SECRET: 'test-secret-login-453-0123456789abcdef', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const base = `http://localhost:${p}`;
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) return { child, base, log: () => log }; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill('SIGTERM');
  throw new Error(`server did not start: ${log.slice(-1000)}`);
}
const brokenTurso = { TURSO_DATABASE_URL: 'https://127.0.0.1:9', TURSO_AUTH_TOKEN: 'fake-token' };

// 1) محلي فارغ + Turso مهيأ لا يرد: لا ادعاء إعداد، 503 صريح
{
  const tmp = mkdtempSync(join(tmpdir(), 'korvex-453-broken-'));
  const { child, base } = await start(join(tmp, 'app.db'), brokenTurso);
  try {
    const me = await fetch(`${base}/api/me`);
    const body = await me.json();
    assert.equal(me.status, 503, `me with unverified empty local must 503, got ${me.status} ${JSON.stringify(body)}`);
    assert.notEqual(body.setupRequired, true);
    const setup = await fetch(`${base}/api/signup`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Fake Admin', username: 'fakeadmin', password: 'FakePass123' }) });
    assert.equal(setup.status, 503);
  } finally { child.kill('SIGTERM'); }
}

// 2) فارغة حقًا بلا Turso: الإعداد يظهر ويعمل، ثم يختفي
const tmp2 = mkdtempSync(join(tmpdir(), 'korvex-453-empty-'));
const db2 = join(tmp2, 'app.db');
{
  const { child, base } = await start(db2);
  try {
    const me = await (await fetch(`${base}/api/me`)).json();
    assert.equal(me.setupRequired, true, 'truly empty db must require setup');
    const setup = await fetch(`${base}/api/signup`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Fake Admin', username: 'fakeadmin', password: 'FakePass123' }) });
    assert.equal(setup.status, 201, await setup.text().catch(() => ''));
    const me2 = await (await fetch(`${base}/api/me`)).json();
    assert.equal(me2.setupRequired, false, 'after setup, cards not setup');
    const again = await fetch(`${base}/api/signup`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Other Admin', username: 'otheradmin', password: 'FakePass123' }) });
    assert.equal(again.status, 400, 'second no-phone signup is not a first manager');
  } finally { child.kill('SIGTERM'); }
}

// 3) فيها مستخدمون + Turso لا يرد: setupRequired=false دائمًا
{
  const { child, base } = await start(db2, brokenTurso);
  try {
    const meRes = await fetch(`${base}/api/me`);
    const me = await meRes.json();
    assert.equal(meRes.status, 200, JSON.stringify(me));
    assert.equal(me.setupRequired, false);
  } finally { child.kill('SIGTERM'); }
}

// الواجهة: بطاقتان في HTML، والإعداد بقيمة صريحة فقط
const html = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
assert.ok(html.includes('الدخول كعامل') && html.includes('الدخول كصاحب بزنس'));
const src = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
assert.ok(src.includes('K.setupRequired = !0 === e.setupRequired'));
assert.ok(src.includes('K.setupRequired = !1, St()'));
assert.ok(!src.includes('إعداد أول مدير') && !src.includes('/api/setup'), 'no setup interface or route');
assert.ok(src.includes('firstManager ? "/api/signup"'), 'first manager via owner card signup');
assert.ok(src.includes('e("#auth-roles").hidden = !1'), 'login cards always visible');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
assert.ok(Number(server.match(/version: (\d+)/)?.[1]) >= 453);
console.log('login-setup-453: ok');
