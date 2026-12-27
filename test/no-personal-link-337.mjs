// رابطك الشخصي محذوف نهائيًا من بطاقة حسابي في الإعدادات.
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const bundle = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
let bad = 0;
const check = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) bad++; };
check('لا سطر رابطك الشخصي في المصدر', !src.includes('رابطك الشخصي: <a'));
check('لا سطر رابطك الشخصي في الحزمة', !bundle.includes('رابطك الشخصي:'));
check('بطاقة حسابي باقية', src.includes('<h3>حسابي</h3>'));
console.log(`${3 - bad}/3 no-personal-link-337`);
process.exit(bad ? 1 : 0);
