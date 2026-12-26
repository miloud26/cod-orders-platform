// الوكيل 16 — فحص عقد واجهة ثابت بلا متصفح وبلا خادم وبلا شبكة.
// يقرأ ملفات public/ فقط: بنية HTML، إمكانية وصول أساسية، سلامة
// ترجمة app.js نحويًا، وتطابق معرفات DOM المستعملة مع المعرفة.
// التشغيل: node test/agent16-ui-contract.mjs
// ملاحظة: هذا لا يثبت أن الواجهة تُرسم أو تُضغط فعليًا؛ ذلك يحتاج
// متصفحًا حيًا (انظر docs/dorvilo-execution/agent-16-browser-automation.md).
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public');
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};
const read = (f) => readFileSync(join(PUB, f), 'utf8');

const pages = ['index.html', 'landing.html', 'pricing.html', 'signup.html'];
const html = {};
for (const page of pages) {
  check(`وجود ${page}`, existsSync(join(PUB, page)));
  html[page] = read(page);
  check(`${page}: عربي RTL + viewport + عنوان`,
    /<html lang="ar" dir="rtl">/.test(html[page])
      && html[page].includes('name="viewport"')
      && /<title>[^<]{3,}<\/title>/.test(html[page]));
  // لا موارد تُحمَّل من الخارج (روابط <a> الخارجية لا تُحمَّل، فلا تُحسب)
  const loadedExternal = [...html[page].matchAll(
    /<(?:script|link|img|iframe|source)[^>]+(?:src|href)="https?:\/\/[^"]+"/g)];
  check(`${page}: لا موارد محمّلة من نطاق خارجي`, loadedExternal.length === 0,
    loadedExternal.length ? loadedExternal[0][0] : '');
  const imgsNoAlt = [...html[page].matchAll(/<img\b(?![^>]*\balt=)[^>]*>/g)];
  check(`${page}: كل <img> لها alt`, imgsNoAlt.length === 0, `imgs=${(html[page].match(/<img\b/g) || []).length}`);
}

// عقد هيكل المنصة ودخولها (المعرفات التي يعتمد عليها app.js عند الإقلاع)
const index = html['index.html'];
const requiredIds = ['boot', 'boot-title', 'boot-skeleton', 'auth', 'auth-title',
  'auth-subtitle', 'auth-roles', 'auth-form', 'auth-full-name', 'auth-username',
  'auth-password', 'auth-error', 'auth-submit', 'app', 'sidebar', 'nav',
  'user-box', 'logout', 'scrim', 'main', 'dorvilo-bar', 'current-page',
  'page-title', 'content', 'modal-root', 'toast-root'];
const missingIds = requiredIds.filter((id) => !index.includes(`id="${id}"`));
check('index.html: كل معرفات الإقلاع والدخول موجودة', missingIds.length === 0,
  missingIds.join(',') || `${requiredIds.length} id`);
check('index.html: بطاقتا دخول بأزرار وaria-pressed',
  (index.match(/data-auth-role="(?:worker|owner)"/g) || []).length === 2
    && (index.match(/aria-pressed="false"/g) || []).length >= 2);
check('index.html: حقول الدخول داخل <label> وكلمة المرور type=password',
  /<label>اسم المستخدم للدخول<input id="auth-username"/.test(index)
    && /<label>كلمة المرور<input id="auth-password"[^>]*type="password"/.test(index)
    && index.includes('autocomplete="username"')
    && index.includes('autocomplete="current-password"'));
check('index.html: خطأ الدخول role=alert والتوست aria-live ورابط تخطٍّ',
  index.includes('id="auth-error" class="error" role="alert"')
    && index.includes('id="toast-root" aria-live="polite"')
    && index.includes('class="skip-link" href="#content"'));
check('signup.html: نموذج التسجيل بحقوله وحالة اسم المستخدم',
  ['signup-form', 'full-name', 'phone', 'username', 'username-status',
    'password', 'signup-error', 'signup-submit']
    .every((id) => html['signup.html'].includes(`id="${id}"`)));

// app.js: ترجمة نحوية فقط (لا تنفيذ) + تطابق معرفات DOM
const appJs = readFileSync(join(ROOT, 'frontend-src', 'app.js'), 'utf8'); // المصدر القابل للقراءة محليًا؛ public/ مصغّر مشوّش
let compiles = true;
try { new Script(appJs, { filename: 'app.js' }); } catch (e) { compiles = false; console.log(e.message); }
check('app.js: يُترجم نحويًا بلا خطأ (vm.Script، بلا تنفيذ)', compiles,
  `${Buffer.byteLength(appJs)} bytes`);
const refs = new Set([
  ...[...appJs.matchAll(/\$\('#([A-Za-z0-9_-]+)'\)/g)].map((m) => m[1]),
  ...[...appJs.matchAll(/getElementById\('([A-Za-z0-9_-]+)'\)/g)].map((m) => m[1]),
]);
// المعرفة: id="..." في index أو قوالب app.js، أو تمريرها لدالة بانية
// مثل pwaBtn('pwa-install', ...) التي تضعها في القالب داخليًا.
const defined = new Set([
  ...[...(index + appJs).matchAll(/id=["']([A-Za-z0-9_-]+)["']/g)].map((m) => m[1]),
  ...[...appJs.matchAll(/\bpwaBtn\('([A-Za-z0-9_-]+)'/g)].map((m) => m[1]),
]);
const dangling = [...refs].filter((id) => !defined.has(id));
check('app.js: لا معرف DOM مستعملًا بلا تعريف ثابت', dangling.length === 0,
  dangling.join(',') || `${refs.size} referenced / ${defined.size} defined`);
console.log(`ℹ️ app.js: ${(appJs.match(/addEventListener/g) || []).length} addEventListener، `
  + `${(appJs.match(/\bapi\(/g) || []).length} استدعاء api() — عدّ ثابت فقط، لا إثبات تنفيذ`);

console.log(failures ? `\n❌ فشل ${failures} فحص` : '\n✅ كل فحوص عقد الواجهة الثابتة ناجحة');
process.exit(failures ? 1 : 0);
