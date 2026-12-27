// الشريط العلوي: اللوغو والاسم وحدهما، بلا أيقونة الهامبرغر أمامه نهائيًا،
// واللوغو كامل بعلامته واسمه (لا قصّ للعلامة).
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const pubApp = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const pubCss = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('المصدر: لا زر هامبرغر في الشريط العلوي', !app.includes('drovia-sidebar-btn') && !css.includes('drovia-sidebar-btn'));
check('المنشور: لا زر هامبرغر في الشريط العلوي', !pubApp.includes('drovia-sidebar-btn') && !pubCss.includes('drovia-sidebar-btn'));
check('اللوغو كامل بلا قصّ العلامة', !css.includes('aspect-ratio:598/234') && !pubCss.includes('aspect-ratio:598/234')
  && css.includes('.dorvilo-logo-topbar{width:min(196px,44vw)'));
check('اللوغو والاسم باقيان ويرجعان إلى overview',
  app.includes('class="drovia-brand" id="admin-brand-btn"')
  && app.includes("dorviloLogo('dorvilo-logo-topbar')"));
console.log(`${n - bad}/${n} topbar-logo-no-icon`);
process.exit(bad ? 1 : 0);
