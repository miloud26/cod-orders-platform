// v396 ميلود: أول شركة جزائرية E-com Delivery من صفحة Développement.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(server.includes('version: 401'), 'health v396');
ok(app.includes("id: 'ecom'") && app.includes('E-COM DELIVERY') && app.includes('active: true'),
  'E-com Delivery أول شركة جزائرية نشطة');
ok(app.includes('https://www.ecom-dz.com/developpement') && app.includes('ecomApiKey') && app.includes('ecomApiToken'),
  'خانتا KEY وToken من صفحة Développement');
ok(server.includes('https://www.ecom-dz.com/api_v2/colis')
  && server.includes("'X-API-Key'") && server.includes("'X-API-Token'"),
  'اختبار الاتصال بـ API v2 قبل الحفظ');
ok(server.includes('ecomApiKeyEnc') && server.includes('ecomApiTokenEnc')
  && !server.includes("setSetting(db, 'ecomApiKey',"), 'الحفظ مشفر فقط');
ok(existsSync(join(ROOT, 'public/companies/dz-ecom.svg')), 'لوغو E-com');
console.log(`ecom-delivery-396: ${n}/${n}`);
