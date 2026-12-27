// إشعار الحدث أعلى الجانب الأيسر بشكل بطاقة عائمة + صوت عند الظهور.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const appJs = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src', 'styles.css'), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.log('FAIL', name); } else console.log('ok', name); };
check('البانر أعلى اليسار لا في الوسط', /#event-banner-root\{[^}]*left:max\(16px/.test(css) && !/#event-banner-root\{[^}]*translateX\(-50%\)/.test(css));
check('بطاقة زجاجية متدرجة', css.includes('backdrop-filter:blur(14px)') && css.includes('linear-gradient(135deg,rgba(10,44,88'));
check('دخول منزلق من اليسار', css.includes('@keyframes event-banner-in{from{opacity:0;transform:translateX(-56px)'));
check('أيقونة SVG لا إيموجي', appJs.includes('event-banner-icon') && appJs.includes('<svg viewBox="0 0 24 24"') && !appJs.includes("icon.textContent = n.type"));
check('شارة نوع الحدث وشريط تقدم', appJs.includes('event-banner-kicker') && appJs.includes('event-banner-progress') && css.includes('@keyframes event-banner-progress'));
check('علامة إخفاء موجودة', appJs.includes('event-banner-close') && appJs.includes("setAttribute('aria-label', 'إخفاء')"));
check('صوت عند الظهور مع استئناف السياق', appJs.includes("playEventSound(fresh.some") && appJs.includes("notifAudioCtx.state === 'suspended') notifAudioCtx.resume()"));
console.log(`${n - bad}/${n} event-banner-left`);
process.exit(bad ? 1 : 0);
