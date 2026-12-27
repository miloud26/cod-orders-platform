// v369 ميلود: عناوين الصفحات لدى الأدمن والعمال في أقصى اليمين
// وليس الوسط. صف العنوان مشترك لكل الأدوار في index.html، و#main
// عمود flex مع margin-inline:auto كانا ينكمشان به ويوسّطانه.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../frontend-src/index.html', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };
ok(html.includes('id="current-page"') && html.includes('id="page-title"'), 'صف عنوان مشترك لكل الأدوار');
ok(/#current-page\{width:100%;box-sizing:border-box;justify-content:flex-start;text-align:right\}/.test(css), 'عرض كامل ومحاذاة لليمين');
ok(css.includes('#current-page #page-title{text-align:right}'), 'العنوان نفسه لليمين');
ok(!/#current-page\{[^}]*justify-content:center/.test(css), 'لا توسيط لصف العنوان');
ok(css.includes('.orders-instant-refresh{margin-inline-start:auto'), 'زر التحديث في الجانب المقابل');
ok(Number(server.match(/ok: true, version: (\d+)/)?.[1]) >= 369, 'الإصدار >= 369');
console.log(`page-title-right-369: ${n}/${n}`);
