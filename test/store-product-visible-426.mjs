// v426: منتج جديد يظهر فورًا في اللوحة والمتجر بلا تحديث،
// والوصف صورة طويلة فقط بلا مساحة كتابة مثل الوورد.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const sf = readFileSync(join(ROOT, 'frontend-src/storefront.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
ok(!app.includes('sp-editor') && !app.includes('id="sp-description"'),
  'لا مساحة كتابة مثل الوورد في بوب المنتج');
ok(app.includes('رفع صورة الوصف الطويلة') && app.includes('sp-desc-file'),
  'مساحة رفع صورة وصف طويلة فقط');
ok(!sf.includes('desc-html'), 'المتجر يعرض صورة الوصف لا نصًا مكتوبًا');
ok(server.includes("path.startsWith('/api/storefront/')")
  && server.includes("path === '/api/store'"),
  'قراءات المتجر ولوحته مزامنة فورية لا نسخة 30 ثانية');
ok(app.includes('K.storeDataAt'), 'جلب أقدم لا يمحو منتجًا ظهر للتو من القائمة');

const PORT = 3626, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-426-'));
let jar = '';
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-426-long-enough',
} , stdio: ['ignore', 'pipe', 'pipe'] });
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: {
    'Content-Type': 'application/json', ...(jar ? { Cookie: jar } : {}) } });
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const [k] = pair.split('=');
    jar = jar.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(pair).join('; ');
  }
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const img = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner426', password: 'Owner-pass-426', fullName: 'مالك وهمي' }) });
  ok(r.status === 200 || r.status === 201, 'مساحة وهمية جاهزة');
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج جديد فوري', code: 'new-426', price: 120, active: true,
    images: [img], descriptionImages: [img], description: '' }) });
  ok(r.status === 201 && r.data.products.some((x) => x.code === 'new-426'),
    'رد الحفظ نفسه يحمل المنتج في القائمة');
  r = await call('/api/store');
  ok(r.data.products.some((x) => x.code === 'new-426'),
    'يظهر فورًا في قائمة منتجات اللوحة بلا تحديث');
  r = await call('/api/storefront/owner426');
  const shown = r.data.products.find((x) => x.code === 'new-426');
  ok(shown && shown.descriptionImages.length === 1 && !shown.description,
    'يظهر فورًا في متجر الزبائن بصورة الوصف الطويلة فقط');
  console.log(`\n${n}/${n} ناجح`);
} finally { proc.kill(); }
