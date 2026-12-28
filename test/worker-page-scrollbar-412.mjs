// v412 ميلود: سكرول بار واضح في كل الصفحة لعامل التأكيد وحده،
// لا داخل الجدول فقط؛ المدير يبقى بلا سكرول بار.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('❌', name); } else console.log('✅', name); };

check('health v412', /version: 412/.test(server));
check('كلاس العامل لدور التأكيد وحده', app.includes("classList.toggle('korvex-worker', isConfirmation())"));
check('سكرول الصفحة كلها عند العامل', css.includes('html:has(body.korvex-worker){')
  && css.includes('html:has(body.korvex-worker)::-webkit-scrollbar{')
  && css.includes('width:14px!important'));
check('سكرول واضح برتقالي نهاري وليلي', css.includes('scrollbar-color:#FE5905 #E8EEF5!important')
  && css.includes('html:has(body.dark.korvex-worker){scrollbar-color:#FE5905 #22344E!important}'));
check('لا تمرير عمودي داخل الجداول عند العامل', css.includes('max-height:none;overflow-x:auto;overflow-y:hidden')
  && !css.includes('max-height:70vh'));
check('قاعدة إخفاء السكرول العامة باقية للمدير', css.includes('scrollbar-width:none!important')
  && css.includes('*::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}'));
check('لا قاعدة سكرول صفحة بلا شرط العامل', !/^html::-webkit-scrollbar/m.test(css)
  && !/^html\{[^}]*scrollbar-width:auto/m.test(css));

console.log(`worker-page-scrollbar-412: ${n - bad}/${n}`);
if (bad) process.exit(1);
