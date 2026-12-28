// v414: فورم المتجر بمنطق libya-store/Form.jsx حرفيًا
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const sf = readFileSync(join(ROOT, 'frontend-src/storefront.js'), 'utf8');
for (const [needle, msg] of [
  ['إضغط هنا للطلب', 'زر الطلب بنص الأصلية'],
  ['أدخل رقم هاتف صحيح', 'رسالة الهاتف الأصلية'],
  ['lastOrderTime', 'فترة 24 ساعة كما الأصلية'],
  ['اطلب قطعتين واحصل على', 'بانر قطعتين توصيل مجاني'],
  ['نعم، أرني المنتج الثاني', 'بوب أب cross-sell كما الأصلية'],
  ['بياناتك جاهزة، لا تعيد إدخالها', 'صفحة المنتج الثاني ببيانات جاهزة'],
  ['تم تسجيل طلبك بنجاح', 'صفحة شكر الأصلية'],
  ['تعذر إرسال الطلب. يرجى المحاولة مرة أخرى.', 'رسالة فشل الأصلية'],
  ["p.code === 'l-10'", 'رسم l-10 الثابت في الفورم'],
]) ok(sf.includes(needle), msg);
ok(!sf.includes('f-notes') && !sf.includes('f-cross') && !sf.includes('f-qty'),
  'لا ملاحظة ولا checkbox ولا قائمة كمية: حقول الأصلية فقط');
const PORT = 3614, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-414-'));
let proc = null, jar = '';
const start = () => { proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-414-long-enough',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); };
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
  start();
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/setup', { method: 'POST', body: JSON.stringify({
    username: 'owner414', password: 'Owner-pass-414', fullName: 'مالك' }) });
  ok(r.status === 200 || r.status === 201, 'مساحة وهمية جاهزة');
  r = await call('/api/storefront/owner414');
  const tripoli = r.data.zones.find((z) => z.name === 'طرابلس');
  const benghazi = r.data.zones.find((z) => z.name !== 'طرابلس' && z.subzones.length);
  const subT = tripoli.subzones[0], subB = benghazi.subzones[0];
  const order = (body) => call('/api/storefront/owner414/order',
    { method: 'POST', body: JSON.stringify(body) });
  const base = { customerName: 'زبون', phone: '0912345678',
    zoneId: tripoli.id, subzoneId: subT.id, quantity: 1 };
  r = await order({ ...base, productCode: 'l-10', phone: '0812345678' });
  ok(r.status === 400, 'هاتف لا يبدأ 09 مرفوض كما الأصلية');
  r = await order({ ...base, productCode: 'l-10' });
  ok(r.status === 201 && r.data.success === true && r.data.delevery === 50
    && r.data.total === 849, `l-10 داخل طرابلس رسم 50 مجموع ${r.data.total}`);
  r = await order({ ...base, productCode: 'l-10', phone: '0922345678',
    zoneId: benghazi.id, subzoneId: subB.id });
  ok(r.data.delevery === 80, 'l-10 خارج طرابلس رسم 80');
  r = await order({ ...base, productCode: 'l-10', phone: '0932345678', quantity: 2 });
  ok(r.data.delevery === 0 && r.data.total === 1598, 'قطعتان توصيل مجاني');
  const p11 = (await call('/api/storefront/owner414')).data.products
    .find((p) => p.code === 'l-11');
  r = await order({ ...base, productCode: 'l-11', phone: '0942345678' });
  ok(r.data.delevery === subT.fee && r.data.total === p11.price + subT.fee,
    `غير l-10 رسم الفرعية الموحدة ${subT.fee}`);
  const crossP = (await call('/api/storefront/owner414')).data.products
    .find((p) => p.crossSell);
  if (crossP) {
    const crossT = (await call('/api/storefront/owner414')).data.products
      .find((p) => p.code === crossP.crossSellCode);
    r = await order({ ...base, productCode: crossP.code,
      phone: '0952345678', crossSell: true });
    ok(r.data.delevery === 0 && r.data.total === crossP.price + crossT.price,
      'cross-sell صف واحد مجموع المنتجين وتوصيل مجاني');
  }
} finally { if (proc) proc.kill('SIGKILL'); }
console.log(`store-form-414: ${n}/${n}`);
// تاب المتجر داخل نفس الصفحة، والعرض المباشر وحده لواجهة الزبائن
const appJs = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
assert.ok(appJs.includes("navItem({ view: 'store'"), 'تاب المتجر تنقل داخلي');
assert.ok(appJs.includes('data-view="${view}"'), 'روابط التابات بلا target');
assert.equal((appJs.match(/href="\$\{shopUrl\}" target="_blank"/g) || []).length, 1,
  'العرض المباشر وحده يفتح واجهة الزبائن');
console.log('✓ تاب المتجر داخلي والعرض المباشر وحده خارجي');
