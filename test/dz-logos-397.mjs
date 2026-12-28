// v397 ميلود: كل شركة جزائرية بلوغوها الرسمي الحقيقي.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
const css = readFileSync(join(ROOT, 'frontend-src/styles.css'), 'utf8');
ok(server.includes('version: 401'), 'health v397');
const logos = ['dz-ecom.svg','dz-yalidine.svg','dz-zrexpress.svg','dz-noest.svg','dz-maystro.svg','dz-dhd.svg','dz-guepex.svg','dz-anderson.svg','dz-conexlog.svg','dz-ems.svg','dz-leopard.svg'];
for (const f of logos) {
  ok(app.includes(`/companies/${f}`), `الكود يستعمل ${f}`);
  const p = join(ROOT, 'public/companies', f);
  ok(existsSync(p) && statSync(p).size > 1000, `ملف لوغو حقيقي ${f}`);
}
ok((app.match(/dark: true/g) || []).length === 3, 'ZR/Guepex/Conexlog لوحة داكنة');
ok(css.includes('.delivery-company-logo.logo-dark'), 'CSS اللوحة الداكنة');
ok(readFileSync(join(ROOT,'public/companies/dz-yalidine.svg'),'utf8').includes('data:image/png;base64'), 'لوغو ياليدين صورة رسمية مضمّنة لا حروف');
console.log(`dz-logos-397: ${n}/${n}`);
