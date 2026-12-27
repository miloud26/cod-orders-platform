// الشريط العلوي: اللوغو بلا الأيقونة أمامه، النص والشعار الفرعي فقط.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const pub = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
for (const [label, s] of [['المصدر', css], ['المنشور', pub]]) {
  check(`${label}: قص الأيقونة من لوغو الشريط العلوي`,
    s.includes('#dorvilo-bar .drovia-brand .dorvilo-logo-topbar')
    && s.includes('aspect-ratio:598/234')
    && s.includes('background-size:144.482% 100%')
    && s.includes('background-position:100% 50%'));
  check(`${label}: عرض النص كما كان بلا فراغ الأيقونة`, s.includes('width:min(136px,30.4vw)'));
}
console.log(`${n - bad}/${n} topbar-logo-no-icon`);
process.exit(bad ? 1 : 0);
