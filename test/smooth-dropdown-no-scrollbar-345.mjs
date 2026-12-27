// v345: قوائم المنتجات المنسدلة سلسة فتحًا وإغلاقًا، وبلا أي scrollbar.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v364', /version: 3[5-9]\d|version: [4-9]\d\d/.test(server));
check('إخفاء كل scrollbar أفقي وعمودي', css.includes('scrollbar-width:none!important')
  && css.includes('*::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}'));
check('لا فراغ محجوز لشريط التمرير', css.includes('html{scrollbar-gutter:auto}'));
check('حركة ظهور قائمة منتجات العامل', css.includes('@keyframes prodDropIn'));
check('معالج موحد لقائمتي المنتجات', app.includes("'.nav-dropdown > summary, .prod-dropdown > summary'"));
check('فتح بحركة ارتفاع وشفافية', app.includes("height: '0px', opacity: 0"));
check('إغلاق بحركة لا فوري', app.includes('function closeDetailsSmooth')
  && app.includes('closeDetailsSmooth(other)'));
check('احترام تقليل الحركة', app.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
check('لا حركة مزدوجة just-opened', !app.includes("classList.add('just-opened')"));

console.log(`smooth-dropdown-no-scrollbar-345: ${n - bad}/${n}`);
if (bad) process.exit(1);
