// v296: حماية مصدر الواجهة — public/ مصغّر مشوّش بلا تعليقات ولا
// source maps، والمناطق خلف مصادقة. المصدر في frontend-src/ محليًا فقط.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

const JS = ['app.js', 'boot-route.js', 'boot-skeleton.js', 'bootstrap-early.js',
  'login-early.js', 'pricing.js', 'signup.js', 'sw.js'];
for (const f of JS) {
  const out = readFileSync(join(ROOT, 'public', f), 'utf8');
  const src = readFileSync(join(ROOT, 'frontend-src', f), 'utf8');
  check(`${f}: مصغّر أصغر من المصدر`, out.length < src.length, `${src.length} -> ${out.length}`);
  check(`${f}: بلا sourceMappingURL`, !out.includes('sourceMappingURL'));
  check(`${f}: سطر واحد تقريبًا (مشوّش)`, out.trim().split('\n').length <= 2);
}
const app = readFileSync(join(ROOT, 'public', 'app.js'), 'utf8');
check('app.js: أسماء داخلية مشوّشة (isAdmin غائب)', !/\bisAdmin\b/.test(app));
check('app.js: تعليقات عربية داخلية غائبة', !app.includes('المناطق تُجلب') && !app.includes('عملة مبالغ'));
check('app.js: المناطق من API مصادق لا zones.json عام',
  app.includes('/api/delivery/zones?full=1') && !app.includes("fetch('/zones.json')"));
check('zones.json العام فارغ', readFileSync(join(ROOT, 'public', 'zones.json'), 'utf8').trim() === '{"zones":[]}');
check('لا ملفات .map في public', !readdirSync(join(ROOT, 'public')).some((f) => f.endsWith('.map')));
for (const f of ['styles.css', 'brand.css', 'brand-dark.css']) {
  const css = readFileSync(join(ROOT, 'public', f), 'utf8');
  check(`${f}: بلا تعليقات CSS`, !css.includes('/*'));
}
for (const f of ['index.html', 'landing.html', 'pricing.html', 'signup.html']) {
  const html = readFileSync(join(ROOT, 'public', f), 'utf8');
  check(`${f}: بلا تعليقات HTML`, !html.includes('<!--'));
}
check('index.html يشير v299', readFileSync(join(ROOT, 'public', 'index.html'), 'utf8').includes('/app.js?v=299'));
check('sw.js كاش v299', readFileSync(join(ROOT, 'public', 'sw.js'), 'utf8').includes('korvex-shell-v299'));
check('frontend-src موجود محليًا', existsSync(join(ROOT, 'frontend-src', 'app.js')));

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ حماية الواجهة v299 ناجحة');
process.exit(failures ? 1 : 0);
