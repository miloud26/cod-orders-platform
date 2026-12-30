// v424: القوالب الأربعة، حماية تُفعّل/تُعطّل، بطاقات التطبيقات
// (شيت/ميتا/تيك توك)، توجيه الشيت فقط أو المنصة، إعدادات حساب فقط
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const sf = readFileSync(join(ROOT, 'frontend-src/storefront.js'), 'utf8');
const sfHtml = readFileSync(join(ROOT, 'frontend-src/storefront.html'), 'utf8');
ok(app.includes('["templates","القوالب"') && app.includes('قالب رياضي')
  && app.includes('قالب ملابس') && app.includes('قالب مكملات غذائية')
  && app.includes('تطبيق القالب') && app.includes('مطبق الآن'),
  'تاب القوالب بأربعة قوالب وزر تطبيق وخصائص المطبق');
ok(sfHtml.includes('body.tpl-sport') && sfHtml.includes('body.tpl-clothing')
  && sfHtml.includes('body.tpl-supplements') && sf.includes("'tpl-'"),
  'ألوان القوالب القوية في واجهة الزبائن');
ok(app.includes('store-save-protection') && app.includes('مصيدة البوتات'),
  'حماية بخصائص تُفعّل وتُعطّل');
ok(app.includes('["apps","التطبيقات"') && app.includes('Meta Pixel')
  && app.includes('TikTok Pixel')
  && app.includes('لا تمر إلى KORVEX مباشرة بل إلى الشيت فقط')
  && app.includes('افتراضيًا تمر الطلبيات للمنصة مباشرة'),
  'بطاقات التطبيقات وملاحظة توجيه الشيت');
ok(sf.includes('connect.facebook.net') && sf.includes('analytics.tiktok.com')
  && sf.includes("pixelEvent('Purchase'"),
  'كود البكسل مجهّز في HTML المتجر');
ok(app.includes('store-account-card') && app.includes('data-logout')
  && !app.includes('رابط المتجر للزبائن:'),
  'الإعدادات حساب وصورة واسم ويوزر وخروج فقط');

// مستقبِل شيت وهمي محلي
const sheetRows = [];
const mock = createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; });
  req.on('end', () => { sheetRows.push(b);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true })); });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const mockUrl = `http://127.0.0.1:${mock.address().port}/exec`;

const PORT = 3624, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-424-'));
let jar = '';
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-424-long-enough',
  ALLOW_PRIVATE_INTEGRATION_URLS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/health');
  ok(r.data.version >= 424, 'النسخة 424 فأحدث');
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner424', password: 'Owner-pass-424', fullName: 'مالك وهمي' }) });
  ok(r.status === 200 || r.status === 201, 'مساحة وهمية جاهزة');
  r = await call('/api/store/products', { method: 'POST', body: JSON.stringify({
    name: 'منتج اختبار', code: 't-1', price: 100 }) });
  ok(r.status === 201, 'منتج وهمي');
  // قالب + حماية + بكسل
  r = await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeTemplate: 'sport', storePrimaryColor: '#0B7A3E',
    storeProtectDuplicate: '1', storeProtectHoneypot: '1',
    storeMetaPixelId: '123456789012345', storeTiktokPixelId: 'C1234567890ABCDEF' }) });
  ok(r.status === 200 && r.data.settings.storeTemplate === 'sport'
    && r.data.settings.storeMetaPixelId === '123456789012345'
    && r.data.settings.storeTiktokPixelId === 'C1234567890ABCDEF'
    && r.data.settings.storeProtectDuplicate === '1',
    'القالب والحماية والبكسل محفوظة في قاعدة البيانات');
  r = await call('/api/store/settings', { method: 'PUT',
    body: JSON.stringify({ storeTemplate: 'nope' }) });
  ok(r.status === 400, 'قالب غير معروف مرفوض');
  // بلا شيت: الطلب للمنصة مباشرة
  const order = (phone, extra = {}) => call('/api/storefront/owner424/order', {
    method: 'POST', body: JSON.stringify({ productCode: 't-1',
      customerName: 'زبون وهمي', phone, zoneId: 1, subzoneId: 20,
      quantity: 1, ...extra }) });
  r = await order('0912345678');
  ok(r.status === 201 && r.data.orderId, 'بلا شيت: الطلب دخل المنصة مباشرة');
  r = await order('0912345678');
  ok(r.status === 409, 'حماية المكرر مفعّلة: الثاني بنفس الرقم والمنتج مرفوض');
  r = await order('0922345678', { website: 'http://bot.example' });
  ok(r.status === 201 && !r.data.orderId, 'مصيدة البوتات: طلب البوت لم يدخل');
  // ربط الشيت: الطلب للشيت فقط
  r = await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeSheetUrl: 'https://docs.google.com/spreadsheets/d/fake',
    storeSheetReceiverUrl: mockUrl }) });
  ok(r.status === 200, 'رُبط الشيت من البطاقة');
  r = await call('/api/store');
  const before = r.data.stats.storeOrders;
  ok(r.data.sheetLinked === true, 'الشيت مربوط');
  r = await order('0932345678');
  ok(r.status === 201 && r.data.routed === 'sheet' && sheetRows.length === 1
    && decodeURIComponent(sheetRows[0]).includes('0932345678'),
    'شيت مربوط: الطلب وصل الشيت');
  r = await call('/api/store');
  ok(r.data.stats.storeOrders === before,
    'شيت مربوط: الطلب لم يمر إلى KORVEX');
  // فصل الشيت: عودة للمنصة
  r = await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeSheetReceiverUrl: '', storeSheetReceiverToken: '' }) });
  r = await order('0942345678');
  ok(r.status === 201 && r.data.orderId, 'بعد فصل الشيت: الطلب للمنصة مباشرة');
  console.log(`\n${n} اختبارًا ناجحًا`);
} finally { proc.kill(); mock.close(); }
