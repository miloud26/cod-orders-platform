// ميلود 2026-12-27 (v360): في كل الأدوار يُعرض اللوغو والفوتر في
// أسفل الشاشة دومًا مهما كانت الشاشة فيها عناصر أو فارغة.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const index = readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; };
// فوتر عام واحد في هيكل اللوحة خارج #content: لا يختفي بتبديل صفحة
// ولا يعتمد على دور أو على وجود عناصر في الصفحة.
const main = index.slice(index.indexOf('<main id="main">'), index.indexOf('</main>'));
ok(main.indexOf('id="content"') < main.indexOf('id="app-footer"'), 'footer after content in shell');
ok((index.match(/id="app-footer"/g) || []).length === 1, 'exactly one global footer');
ok(main.includes('dorvilo-logo-img dorvilo-logo-footer'), 'footer logo');
ok(main.includes('id="app-footer-name"') && main.includes('© 2022 - 2026')
  && main.includes('Algeria · COMMERCIAL : <bdi dir="ltr">+213777651022</bdi>'), 'footer bottom line');
// لا فوترات مكررة داخل الصفحات (رئيسية المدير وطلبات العامل سابقًا).
ok(!app.includes('workerFooter'), 'no worker-only footer');
ok(!app.includes('<footer class="drovia-footer">'), 'no in-page footer duplicates');
ok(app.includes('function renderAppFooter()')
  && app.includes("home.href = routeFor(isAdmin() ? 'overview' : 'orders')"), 'name + home link by role');
// التثبيت أسفل الشاشة: عمود بارتفاع الشاشة، محتوى متمدد، فوتر
// margin-top:auto — أسفل الشاشة عند الفراغ وبعد المحتوى عند الطول.
ok(css.includes('#main{display:flex;flex-direction:column;min-height:100dvh'), 'main full-height column');
ok(css.includes('#content{flex:1 0 auto'), 'content stretches');
ok(/\.app-footer\{[^}]*margin-top:auto/.test(css), 'footer pushed to bottom');
ok(css.includes('body.dark .app-footer'), 'dark footer colors');
ok(server.includes('version: 391'), 'health v365');
console.log(`app-footer-bottom-360: ${n}/${n}`);
