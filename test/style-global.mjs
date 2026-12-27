// توحيد عام للستايل والألوان: رموز --dorvilo-* على الجذر للنهاري
// والليلي، وملفات brand تُرقّم بإصدار الخادم حتى لا يبقى كاش قديم.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const build = readFileSync(join(ROOT, 'scripts/build-frontend.mjs'), 'utf8');
const pubIndex = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
const pubCss = readFileSync(join(ROOT, 'public/styles.css'), 'utf8');
const version = readFileSync(join(ROOT, 'server.js'), 'utf8').match(/ok: true, version: (\d+)/)[1];
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? '✅' : '❌'} ${name}`); };
const layer = css.slice(css.indexOf('توحيد عام للستايل والألوان'));
check('طبقة التوحيد موجودة في آخر الستايل', layer.length > 1000 && css.trimEnd().endsWith('}'));
check('رموز dorvilo على الجذر نهاريًا', /:root\{[^}]*--dorvilo-primary:#D9480F/.test(layer));
check('رموز dorvilo ليلية كحلية لا رمادية', /body\.dark\{[^}]*--bg:#0E1B2C/.test(layer) && /body\.dark\{[^}]*--card:#16283F/.test(layer));
check('الرموز القديمة مربوطة بالهوية', layer.includes('--sidebar:#10243E') && layer.includes('--ink:#10243E') && layer.includes('--muted:#5B6B7F'));
check('متغيرات كانت غير معرّفة صارت معرّفة', ['--text:', '--soft:', '--surface:', '--pill:'].every(v => layer.includes(v)));
check('الشريط الجانبي كحلي في كل الصفحات', layer.includes('#sidebar{background:var(--sidebar)'));
check('الزر الأساسي برتقالي لا أحمر', layer.includes('.btn.primary{background:var(--dorvilo-primary-dark)'));
check('البناء يرقّم brand وbrand-dark بإصدار الخادم', build.includes('(?:styles|brand|brand-dark)'));
check(`brand.css الحي بإصدار الخادم ${version}`, pubIndex.includes(`/brand.css?v=${version}`));
check(`styles.css الحي بإصدار الخادم ${version}`, pubIndex.includes(`/styles.css?v=${version}`));
check('الطبقة وصلت الحزمة المنشورة', pubCss.includes('--dorvilo-primary:#D9480F') && pubCss.includes('--sidebar:#10243E'));
console.log(`style-global: ${pass} ✅ ${fail} ❌`);
process.exit(fail ? 1 : 0);
