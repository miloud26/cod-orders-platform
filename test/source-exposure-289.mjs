// v289: unauthenticated public-exposure audit. Usage: BASE=https://... node test/source-exposure-289.mjs [--json out.json]
// A compiled/minified bundle being public is expected; original readable source, maps, config, secrets are failures.
import { writeFileSync } from 'node:fs';
const BASE = (process.env.BASE || 'https://cod-orders-platform.vercel.app').replace(/\/$/, '');
const paths = [
  '/', '/api/health', '/login', '/pricing', '/signup',
  '/app.js', '/app.js?v=286', '/app.js?v=287', '/app.js?v=288', '/app.js?v=289',
  '/app.js.map', '/styles.css', '/styles.css.map', '/brand.css', '/brand-dark.css',
  '/boot-route.js', '/boot-skeleton.js', '/bootstrap-early.js', '/login-early.js',
  '/signup.js', '/pricing.js', '/sw.js', '/zones.json', '/manifest.webmanifest',
  '/frontend-src/app.js', '/frontend-src/', '/server.js', '/package.json', '/vercel.json',
  '/.env', '/.env.example', '/.git/config', '/.git/HEAD', '/src/auth.js', '/src/db.js',
  '/api/me', '/api/bootstrap', '/api/delivery/zones?full=1',
  '/docs/dorvilo-complete-audit/00_INDEX.md', '/test/smoke.mjs', '/scripts/build-frontend.mjs',
];
const secretPatterns = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private-key'],
  [/\bghp_[A-Za-z0-9]{20,}/, 'github-token'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/, 'github-pat'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'aws-key'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'api-key'],
  [/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}/, 'apps-script-url'],
  [/Bearer\s+[A-Za-z0-9._-]{30,}/, 'bearer-literal'],
  [/sourceMappingURL\s*=/, 'sourceMappingURL'],
];
// Markers that only exist in the original readable frontend source, not the minified bundle.
const originalMarkers = ['isAdmin', 'function renderOverview', 'async function api(', '// عامل'];
const results = [];
let failures = 0;
for (const p of paths) {
  let row = { path: p };
  try {
    const r = await fetch(BASE + p, { redirect: 'manual', headers: { 'user-agent': 'korvex-v289-audit' } });
    const buf = Buffer.from(await r.arrayBuffer());
    const text = buf.toString('utf8');
    row = { ...row, status: r.status, type: r.headers.get('content-type') || '', bytes: buf.length,
      cache: r.headers.get('cache-control') || '', vercelCache: r.headers.get('x-vercel-cache') || '' };
    row.secrets = secretPatterns.filter(([re]) => re.test(text)).map(([, n]) => n);
    row.originalMarkers = p.includes('app.js') && !p.endsWith('.map')
      ? originalMarkers.filter((m) => text.includes(m)) : [];
    row.lines = text.split('\n').length;
    // Failure rules
    const must404 = ['.map', '/frontend-src', '/server.js', '/package.json', '/vercel.json', '/.env', '/.git/', '/src/', '/docs/', '/test/', '/scripts/'];
    if (must404.some((s) => p.includes(s)) && r.status === 200 && buf.length > 200 && !text.includes('غير موجود')) row.fail = 'exposed-200';
    if (row.secrets.length) row.fail = 'secret-pattern:' + row.secrets.join(',');
    if (row.originalMarkers.length) row.fail = 'original-source-markers:' + row.originalMarkers.join(',');
    if (p === '/zones.json' && buf.length > 100) row.fail = 'zones-data-public';
    if (['/api/bootstrap', '/api/delivery/zones?full=1'].includes(p) && r.status === 200) row.fail = 'unauth-api-200';
    if (p === '/api/me' && r.status === 200 && !/"user":null/.test(text)) row.fail = 'unauth-me-user';
  } catch (e) { row.error = String(e.cause?.code || e.message); }
  if (row.fail) failures++;
  results.push(row);
  console.log(`${row.status ?? 'ERR'} ${String(row.bytes ?? 0).padStart(8)} ${row.type?.split(';')[0].padEnd(28)} lines=${row.lines ?? '-'} cache=${row.vercelCache || '-'} ${p}${row.fail ? '  FAIL ' + row.fail : ''}${row.error ? '  ' + row.error : ''}`);
}
console.log(`\nBASE=${BASE} checks=${results.length} failures=${failures}`);
const outIdx = process.argv.indexOf('--json');
if (outIdx > -1) writeFileSync(process.argv[outIdx + 1], JSON.stringify({ base: BASE, at: new Date().toISOString(), failures, results }, null, 2));
process.exit(failures ? 1 : 0);
