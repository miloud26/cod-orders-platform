// الإسناد بلا لودينغ عند الضغط، والمعرف والاسم تحت بعضهما مباشرة
// على نفس المحور في خلية التحديد.
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
let n = 0, bad = 0;
const check = (name, ok) => { n++; if (!ok) { bad++; console.error('FAIL', name); } else console.log('ok', name); };
check('زر الاسم بلا لودينغ', app.includes('<button type="button" data-no-loading="1" class="assign-name'));
check('خيارات العمال بلا لودينغ', app.includes('<button type="button" data-no-loading="1" class="assign-opt'));
check('لا حالة busy عند الحفظ', !app.includes("box.classList.add('is-busy')") && !css.includes('.assign-box.is-busy'));
check('الاسم يتبدل فورًا والحفظ في الخلفية', app.includes('if (nameText) nameText.textContent = name;') && app.includes('nameText.textContent = prevName'));
check('المعرف والاسم تحت بعضهما مباشرة', css.includes('.dorvilo-sel-wrap{display:flex;flex-direction:column;align-items:center;gap:2px}') && css.includes('.assign-box{width:auto;min-width:0;text-align:center}'));
check('قائمة الاختيار تبقى واسعة', css.includes('.assign-list{min-width:168px;text-align:start;'));
console.log(`${n - bad}/${n} assign-no-loading-stacked`);
process.exit(bad ? 1 : 0);
