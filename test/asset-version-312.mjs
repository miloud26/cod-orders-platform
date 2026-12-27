// v312: إصدار الأصول في HTML/SW يجب أن يساوي إصدار الخادم،
// وإلا حمّل المتصفح bundle قديمًا immutable فاختفت أزرار جديدة.
import { readFileSync } from 'node:fs';
import assert from 'node:assert';

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const version = server.match(/ok: true, version: (\d+)/)[1];
for (const f of ['public/index.html', 'public/pricing.html', 'public/signup.html', 'public/sw.js']) {
  const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  for (const m of s.matchAll(/(?:app|boot-route|boot-skeleton|login-early|bootstrap-early|pricing|signup)\.js\?v=(\d+)|styles\.css\?v=(\d+)/g)) {
    assert.equal(m[1] || m[2], version, `${f} asset version`);
  }
}
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
assert.ok(sw.includes(`korvex-shell-v${version}`), 'sw cache version');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.ok(app.includes('حذف من الشركة'), 'delete-ship button in bundle');
console.log('asset-version-312 ok');
