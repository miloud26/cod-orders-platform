// بناء الواجهة للإنتاج: المصدر القابل للقراءة في frontend-src/ (لا يُخدَم
// ولا يُدفَع)، والمخدوم في public/ نسخ مصغّرة مشوّشة بلا تعليقات ولا
// source maps. شغّل: npm run build:frontend بعد أي تعديل واجهة.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minify } from 'terser';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'frontend-src');
const OUT = join(ROOT, 'public');

const JS = ['app.js', 'boot-route.js', 'boot-skeleton.js', 'bootstrap-early.js',
  'login-early.js', 'pricing.js', 'signup.js', 'cache-hourly.js', 'sw.js', 'storefront.js', 'winning-products.js'];
const CSS = ['styles.css', 'brand.css', 'brand-dark.css'];
const HTML = ['index.html', 'landing.html', 'pricing.html', 'privacy.html', 'signup.html', 'storefront.html'];
// v494: المنتجات المربحة للمشترك صاحب الجلسة فقط؛ ملفها في private/
// لا public/ حتى لا يخدمه Vercel كرابط ثابت عام.
// v312: إصدار الأصول يتبع إصدار الخادم دائمًا؛ بقاء ?v= قديم مع
// immutable cache كان يخفي أزرارًا جديدة رغم دفعها (زر حذف الشركة).
const VERSION = readFileSync(join(ROOT, 'server.js'), 'utf8')
  .match(/ok: true, version: (\d+)/)?.[1];
if (!VERSION) throw new Error('server version not found');
const stampAssets = (s) => s
  .replaceAll('__KORVEX_VERSION__', VERSION)
  .replace(/((?:app|boot-route|boot-skeleton|login-early|bootstrap-early|pricing|signup|cache-hourly|storefront|winning-products)\.js\?v=)\d+/g, `$1${VERSION}`)
  .replace(/((?:styles|brand|brand-dark|fonts)\.css\?v=)\d+/g, `$1${VERSION}`)
  .replace(/korvex-shell-v\d+/g, `korvex-shell-v${VERSION}`);

// إزالة تعليقات CSS مع احترام السلاسل النصية
function stripCssComments(css) {
  let out = '', i = 0, quote = '';
  while (i < css.length) {
    const c = css[i], n = css[i + 1] || '';
    if (quote) {
      out += c;
      if (c === '\\') { out += n; i += 2; continue; }
      if (c === quote) quote = '';
      i++; continue;
    }
    if (c === '"' || c === "'") { quote = c; out += c; i++; continue; }
    if (c === '/' && n === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 2;
      continue;
    }
    out += c; i++;
  }
  return out.replace(/\n{3,}/g, '\n\n');
}

for (const file of JS) {
  const code = stampAssets(readFileSync(join(SRC, file), 'utf8'));
  const result = await minify(code, {
    compress: { passes: 2 },
    mangle: { toplevel: true },
    format: { comments: false },
    sourceMap: false,
  });
  if (!result.code) throw new Error(`terser failed: ${file}`);
  if (result.code.includes('sourceMappingURL')) throw new Error(`source map leaked: ${file}`);
  // v289 guard: production bundle must never carry original-source markers or secrets.
  for (const marker of ['isAdmin', 'function renderOverview', 'frontend-src']) {
    if (result.code.includes(marker)) throw new Error(`original source marker leaked: ${file} ${marker}`);
  }
  for (const re of [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bghp_[A-Za-z0-9]{20,}/, /\bAKIA[0-9A-Z]{16}\b/,
    /script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}/, /Bearer\s+[A-Za-z0-9._-]{30,}/]) {
    if (re.test(result.code)) throw new Error(`secret pattern in bundle: ${file}`);
  }
  writeFileSync(join(OUT, file), result.code + '\n');
  console.log(`${file}: ${code.length} -> ${result.code.length}`);
}
for (const file of CSS) {
  const css = readFileSync(join(SRC, file), 'utf8');
  const out = stripCssComments(css);
  writeFileSync(join(OUT, file), out);
  console.log(`${file}: ${css.length} -> ${out.length}`);
}
for (const file of HTML) {
  const html = readFileSync(join(SRC, file), 'utf8');
  const out = stampAssets(html.replace(/<!--[\s\S]*?-->/g, ''));
  writeFileSync(join(OUT, file), out);
  console.log(`${file}: ${html.length} -> ${out.length}`);
}
{
  const html = readFileSync(join(SRC, 'winning-products.html'), 'utf8');
  const out = stampAssets(html.replace(/<!--[\s\S]*?-->/g, ''));
  writeFileSync(join(ROOT, 'private', 'winning-products.html'), out);
  console.log(`private/winning-products.html: ${html.length} -> ${out.length}`);
}
// مناطق التوصيل خلف مصادقة الآن (/api/delivery/zones?full=1)؛
// الملف العام القديم يبقى فارغًا لأن snapshot push لا يحذف ملفات.
writeFileSync(join(OUT, 'zones.json'), '{"zones":[]}\n');
console.log('zones.json: emptied (auth-only via API)');

// v409: خط IBM Plex Sans Arabic مضمّن data URI في fonts.css —
// دفع GitHub snapshot نصي فقط، فلا ملفات woff2 ثنائية في الريبو.
{
  const faces = [];
  for (const subset of ['arabic', 'latin']) {
    for (const weight of [400, 600, 700]) {
      const file = join(SRC, 'fonts', `ibm-plex-sans-arabic-${subset}-${weight}.woff2`);
      const b64 = readFileSync(file).toString('base64');
      const range = subset === 'arabic'
        ? 'U+0600-06FF,U+0750-077F,U+08A0-08FF,U+FB50-FDFF,U+FE70-FEFF'
        : 'U+0000-00FF,U+0131,U+0152-0153,U+2000-206F,U+20AC';
      faces.push(`@font-face{font-family:'IBM Plex Sans Arabic';font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${range}}`);
    }
  }
  writeFileSync(join(OUT, 'fonts.css'), faces.join('\n'));
  console.log('fonts.css:', faces.length, 'faces embedded');
}
