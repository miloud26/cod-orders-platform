// v314: جرس «اعلانات» يفتح صفحة annonces، الدعم بوب أب واتساب،
// اللوغو داخل اللوحة يرجع إلى overview، والفوتر باسم الزبون المسجل.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3246, BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'korvex-navbar314-'));
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ' — ' + extra}`);
  if (!ok) failures++;
};
async function call(path, { method = 'GET', body, cookie } = {}) {
  const r = await fetch(BASE + path, { method, redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = {}; try { data = JSON.parse(text); } catch {}
  return { status: r.status, data, text, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const server = spawn('node', ['server.js'], { cwd: ROOT,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT),
    DB_PATH: join(tmp, 'main.db'), APP_SECRET: 'navbar314-test-secret-0123456789abcdef' },
  stdio: ['ignore', 'pipe', 'pipe'] });
try {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  let r = await call('/api/health');
  check('health v364', r.data.version === 364, JSON.stringify(r.data));
  r = await call('/annonces');
  check('annonces بلا دخول يحوّل للدخول', r.status === 302, `status=${r.status}`);
  r = await call('/api/setup', { method: 'POST', body: {
    username: 'navbar-admin-314', password: 'Admin-pass-314', fullName: 'زبون مسجل' } });
  const admin = r.cookie;
  check('إعداد مدير', r.status === 201, `status=${r.status}`);
  r = await call('/annonces', { cookie: admin });
  check('annonces العام يفتح للمدير', r.status === 200 && r.text.includes('/app.js?v=364'), `status=${r.status}`);
  r = await call('/navbar-admin-314/annonces', { cookie: admin });
  check('annonces الشخصي يفتح للمدير', r.status === 200 && r.text.includes('/app.js?v=364'), `status=${r.status}`);
  r = await call('/api/app-page?view=annonces', { cookie: admin });
  check('app-page annonces', r.status === 200, `status=${r.status}`);
  r = await call('/api/tenant-page?tenant=navbar-admin-314&view=annonces', { cookie: admin });
  check('tenant-page annonces', r.status === 200, `status=${r.status}`);

  const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
  const bundle = readFileSync(join(ROOT, 'public/app.js'), 'utf8');
  const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
  const vercel = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  const landing = readFileSync(join(ROOT, 'frontend-src/landing.html'), 'utf8');
  check('الجرس معه اعلانات ويربط annonces',
    app.includes('data-annonces-link') && app.includes("routeFor('annonces')")
      && app.includes("t('اعلانات', 'Announcements')") && app.includes('function renderAnnonces()'));
  check('الدعم بوب أب واتساب والزائد يسار 213',
    app.includes('support-popup') && app.includes('https://wa.me/213777651022')
      && app.includes('<bdi dir="ltr">+213777651022</bdi>')
      && app.includes('للدعم، تواصل معنا عبر الواتساب'));
  check('اللوغو يرجع إلى overview وبلا أيقونة هامبرغر أمامه',
    app.includes('class="drovia-brand" id="admin-brand-btn" href="${state.user.role === \'admin\' ? routeFor(\'overview\') : routeFor(\'orders\')}"')
      && app.includes("home.href = routeFor(isAdmin() ? 'overview' : 'orders')")
      && !app.includes('drovia-sidebar-btn')
      && landing.includes('id="top"') && landing.includes('href="/#top"'));
  check('الفوتر Algeria والرقم التجاري واسم الزبون المسجل',
    readFileSync(join(ROOT, 'frontend-src/index.html'), 'utf8').includes('Algeria · COMMERCIAL : <bdi dir="ltr">+213777651022</bdi>')
      && app.includes('state.user.fullName')
      && !app.includes('MILOUD 26 44') && !app.includes('AÏN DEFLA')
      && !app.includes('KHEMIS MILIANA') && !app.includes('770312656'));
  const vercelJson = JSON.parse(vercel);
  const rewriteIndex = (source) => vercelJson.rewrites.findIndex((r) => r.source === source);
  const catchAllIndex = vercelJson.rewrites.findIndex((r) => r.destination === '/api/not-found');
  check('روابط Vercel العامة والشخصية annonces قبل catch-all',
    rewriteIndex('/annonces') >= 0 && rewriteIndex('/annonces') < catchAllIndex
      && rewriteIndex('/:tenant((?!api/)[A-Za-z0-9][A-Za-z0-9-]*)/annonces') >= 0
      && rewriteIndex('/:tenant((?!api/)[A-Za-z0-9][A-Za-z0-9-]*)/annonces') < catchAllIndex
      && vercel.includes('/api/app-page?view=annonces')
      && vercel.includes('/api/tenant-page?tenant=:tenant&view=annonces'));
  check('عنوان اعلانات الشركة أبيض فوق الخلفية الملونة',
    css.includes('.annonces-hero h2{margin:0 0 6px;font-size:26px;color:#fff}'));
  check('التنسيقات والحزمة المنشورة فيها الجديد',
    css.includes('.drovia-annonces-btn') && css.includes('.support-popup')
      && bundle.includes('اعلانات')
      && readFileSync(join(ROOT, 'public/index.html'), 'utf8').includes('+213777651022')
      && readFileSync(join(ROOT, 'public/index.html'), 'utf8').includes('Algeria')
      && !bundle.includes('MILOUD 26 44'));
} finally {
  server.kill('SIGTERM');
}
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ ناف بار واعلانات v314 ناجح');
process.exit(failures ? 1 : 0);
