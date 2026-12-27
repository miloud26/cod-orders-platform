// v395 ميلود: النسخة الجزائرية شركاتها جزائرية مكان الليبية.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
ok(readFileSync(join(ROOT, 'server.js'), 'utf8').includes('version: 396'), 'health v395');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
for (const name of ['YALIDINE','ZR EXPRESS','NOEST EXPRESS','MAYSTRO','DHD','GUEPEX','ANDERSON','CONEXLOG','EMS CHAMPION POST','LEOPARD EXPRESS'])
  ok(app.includes(name), `شركة جزائرية ${name}`);
ok(app.includes("state.user?.market === 'DZ' ? DELIVERY_COMPANIES_DZ : DELIVERY_COMPANIES_LY"),
  'القائمة حسب السوق: جزائرية في DZ وليبية في LY');
for (const id of ['yalidine','zrexpress','noest','maystro','dhd','guepex','anderson','conexlog','ems','leopard'])
  ok(existsSync(join(ROOT, 'public/companies', `dz-${id}.svg`)), `لوغو dz-${id}`);
console.log(`delivery-companies-dz-395: ${n}/${n}`);
