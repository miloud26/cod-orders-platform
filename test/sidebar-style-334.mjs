// إصلاح ستايل الشريط الجانبي على العموم: طبقة أخيرة توحّد العلامة
// والتنقل والأقسام والعدّادات وأزرار الأسفل وحالة الطي والهاتف.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const pubCss = readFileSync(join(ROOT, 'public/styles.css'), 'utf8');
const pubIndex = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? '✅' : '❌'} ${name}`); };
const layer = css.slice(css.indexOf('إصلاح ستايل الشريط الجانبي على العموم'));
check('health v365', server.includes('version: 396'));
check('طبقة الجانب موجودة وكاملة', layer.length > 1500 && css.trimEnd().endsWith('}'));
check('عناصر التنقل بمسافات وارتفاع موحدين', layer.includes('.nav-item,.nav-dropdown summary{min-height:44px') && layer.includes('border-radius:12px'));
check('النشط بمؤشر برتقالي واضح', layer.includes('box-shadow:inset -3px 0 0 #FE5905'));
check('أزرار أسفل الجانب بتنسيق خاص وفجوة', layer.includes('.dorvilo-pwa-actions{display:flex;flex-direction:column;gap:8px}') && layer.includes('#sidebar .pwa-ic{width:18px'));
check('نص زر الأسفل لا يختفي عند المرور', layer.includes('#sidebar .btn.ghost-light:hover') && layer.includes('color:#fff}'));
check('الطي أيقونات فقط بلا تسميات مضغوطة', layer.includes('#sidebar.collapsed .dorvilo-pwa-actions .pwa-label') && layer.includes('#sidebar.collapsed .nav-item'));
check('الهاتف بعرض وارتفاع لمس مناسبين', layer.includes('@media(max-width:820px)') && layer.includes('width:min(84vw,280px)'));
check('الأسفل الفارغ مخفي تمامًا', layer.includes('.sidebar-foot[hidden]{display:none}') && layer.includes('#user-box:empty{display:none}'));
check('الطبقة وصلت الحزمة المنشورة', pubCss.includes('.dorvilo-pwa-actions') && pubCss.includes('min(84vw,280px)'));
check('styles.css المنشور بإصدار الخادم', pubIndex.includes('/styles.css?v=396'));
console.log(`sidebar-style-334: ${pass} ✅ ${fail} ❌`);
process.exit(fail ? 1 : 0);
