// ميلود 2026-12-27: لا سبينر في كل زر عند الضغط/التعديل، ولا أشكال
// هيكلية غير منسجمة عند تحميل الصفحة — تعطيل هادئ وشريط رفيع موحّد.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const index = readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8');
const boot = readFileSync(join(ROOT, 'frontend-src/boot-skeleton.js'), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; };
ok(!app.includes("classList.add('loading')"), 'no global button spinner');
ok(!css.includes('button.loading::after'), 'no spinner css');
ok(app.includes("classList.add('is-busy')"), 'calm busy state');
ok(!index.includes('boot-spin') && !index.includes('boot-block'), 'no boot spinner/blocks');
ok(!boot.includes('boot-filters') && !boot.includes('boot-cards'), 'no boot skeleton shapes');
ok(app.includes('korvex-loading') && css.includes('.korvex-loading{'), 'premium logo loading only');
ok(!app.includes('skl-filters') && !app.includes('skl-cards'), 'no route skeleton shapes');
console.log(`calm-loading-344: ${n}/${n}`);
