// v423: تخصيص — تاب بلا قالب، اسم/وصف في الميتا، أيقون كروم،
// شريط أنحف، حذف عنوان الواجهة وواتساب، مسافات موحدة
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const sf = readFileSync(join(ROOT, 'frontend-src/storefront.js'), 'utf8');
const sfHtml = readFileSync(join(ROOT, 'frontend-src/storefront.html'), 'utf8');
ok(app.includes('["customize","تخصيص","🎨"]') && !app.includes('القالب والتخصيص'),
  'اسم التاب تخصيص فقط بلا كلمة قالب');
ok(!app.includes('عنوان الواجهة الرئيسي') && !sf.includes('storeHeroTitle'),
  'عنوان الواجهة الرئيسي محذوف من اللوحة والمتجر');
ok(!app.includes('واتساب المتجر') && !sf.includes('storeWhatsapp'),
  'واتساب المتجر محذوف من اللوحة والمتجر');
ok(app.includes('اسم المتجر — يُخزن في الميتا داتا')
  && app.includes('وصف المتجر — يُخزن في الميتا داتا'),
  'الاسم والوصف في الميتا داتا');
ok(app.includes('store-favicon-file') && app.includes('أيقون المتجر — تظهر في تاب كروم'),
  'خاصية رفع أيقون المتجر');
ok(sf.includes("icon.rel = 'icon'") && sf.includes('st.storeFavicon'),
  'الأيقون تُركّب في تاب كروم بالمتجر');
ok(app.includes('اللون الرئيسي') && app.includes('storePrimaryColor'),
  'اللون الرئيسي باقٍ كما هو');
ok(sfHtml.includes('.topbar{min-height:28px') && sfHtml.includes('border-bottom:2px solid #FE5905'),
  'الشريط الإعلاني أنحف وأجمل');
ok(css.includes('--sp-4:16px') && css.includes('.store-admin{gap:var(--sp-4)}')
  && css.includes('.sp-section{padding:var(--sp-4)'),
  'مسافات موحدة في لوحة المتجر والبوب أب');
ok(sfHtml.includes('--sp-4:16px') && sfHtml.includes('.grid{gap:var(--sp-4)}')
  && sfHtml.includes('.order-card{padding:var(--sp-5)}'),
  'مسافات موحدة في المتجر');

const PORT = 3623, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-423-'));
let jar = '';
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: {
  PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
  DB_PATH: join(tmp, 'test.db'), APP_SECRET: 'test-secret-423-long-enough',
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
const icon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
try {
  for (let i = 0; i < 160; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  let r = await call('/api/health');
  ok(r.data.version === 423, 'النسخة 423');
  r = await call('/api/signup', { method: 'POST', body: JSON.stringify({
    username: 'owner423', password: 'Owner-pass-423', fullName: 'مالك وهمي' }) });
  ok(r.status === 200 || r.status === 201, 'مساحة وهمية جاهزة');
  r = await call('/api/store/settings', { method: 'PUT', body: JSON.stringify({
    storeName: 'متجر الاختبار', storeDescription: 'وصف المتجر للميتا',
    storeTagline: 'سطر تعريفي', storeLogo: '', storeFavicon: icon,
    storeAnnouncement: 'الدفع عند الاستلام', storeHeroText: 'نص الواجهة',
    storePrimaryColor: '#FE5905', storeMetaImage: '',
    storeHeroTitle: 'يجب أن يُتجاهل', storeWhatsapp: '0912345678' }) });
  ok(r.status === 200, 'حُفظ التخصيص');
  const st = r.data.settings;
  ok(st.storeName === 'متجر الاختبار' && st.storeMetaTitle === 'متجر الاختبار',
    'اسم المتجر مخزن في الميتا داتا');
  ok(st.storeDescription === 'وصف المتجر للميتا'
    && st.storeMetaDescription === 'وصف المتجر للميتا',
    'وصف المتجر مخزن في الميتا داتا');
  ok(st.storeFavicon === icon, 'الأيقون محفوظة في قاعدة بيانات اليوزر');
  ok(st.storePrimaryColor === '#FE5905' && st.storeAnnouncement === 'الدفع عند الاستلام'
    && st.storeHeroText === 'نص الواجهة' && st.storeTagline === 'سطر تعريفي',
    'اللون الرئيسي والباقي محفوظة بلا نسيان');
  ok(!('storeHeroTitle' in st) && !('storeWhatsapp' in st),
    'لا عنوان واجهة ولا واتساب في الإعدادات');
  r = await call('/api/store/settings', { method: 'PUT',
    body: JSON.stringify({ storeFavicon: 'javascript:alert(1)' }) });
  ok(r.status === 400, 'أيقون غير صالحة مرفوضة');
  r = await call('/api/storefront/owner423');
  ok(r.data.settings.storeFavicon === icon
    && r.data.settings.storeMetaTitle === 'متجر الاختبار'
    && r.data.settings.storeMetaDescription === 'وصف المتجر للميتا',
    'المتجر يستلم الأيقون والميتا من قاعدة البيانات');
  console.log(`\n${n}/${n} ناجح`);
} finally { proc.kill(); }
