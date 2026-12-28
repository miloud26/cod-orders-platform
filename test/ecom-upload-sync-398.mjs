// v398 ميلود: رفع الجزائر إلى E-com Delivery حسب API v2 + سحب طرودها.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EcomDelivery, normalizeDzPhone, resolveDzWilayaId,
  resolveDzCommuneName, buildEcomColis, ecomStatusCode } from '../src/ecom.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
ok(server.includes('version: 401'), 'health v398');
ok(normalizeDzPhone('+213 550 12 34 56') === '0550123456', 'هاتف +213 يصبح محليًا');
ok(normalizeDzPhone('0930711726') === '', 'هاتف ليبي 09 مرفوض جزائريًا');
ok(resolveDzWilayaId('عين الدفلى') === 44 && resolveDzWilayaId('44') === 44
  && resolveDzWilayaId('الجزائر') === 16, 'الولاية بالاسم العربي أو الرقم');
ok(resolveDzCommuneName('خميس مليانة', [{ commune: 'Khemis Miliana' }]) === ''
  && resolveDzCommuneName('khemis miliana', [{ commune: 'Khemis Miliana' }]) === 'Khemis Miliana',
  'البلدية باسمها الحرفي عند الشركة');
const colis = buildEcomColis({ order: { id: 7, customer_name: 'أحمد', product: 'حذاء' },
  wilayaId: 44, communeName: 'Khemis Miliana', phone: '0550123456',
  article: 'حذاء — 42', quantity: 2, refArticle: 'SKU-42', total: 4500.4,
  address: 'Khemis Miliana - عين الدفلى', note: '' });
ok(colis.id_wilaya === 44 && colis.commune === 'Khemis Miliana'
  && colis.total === 4500 && colis.confirmee === 1 && colis.stopdesk === 0
  && colis.id_externe === 'ORD-7' && colis.quantite === 2,
  'جسم الطرد بحقول API v2 حرفيًا');
ok(ecomStatusCode('Livrée', '') === 'DTR' && ecomStatusCode('', 'En Traitement') === 'PRP'
  && ecomStatusCode('Annuler', '') === 'RTRN', 'حالات E-com مربوطة برموز المنصة');
// محاكاة API: إنشاء + قائمة مرقّمة
const calls = [];
const mockFetch = async (url, opts = {}) => {
  calls.push({ url, opts });
  const json = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
  if (url.includes('/colis?')) return json({ items: [{ tracking: 'EC1' }], total: 201, total_pages: 3 });
  if (opts.method === 'POST') {
    const body = JSON.parse(opts.body);
    assert.ok(Array.isArray(body) && body.length === 1, 'POST /colis مصفوفة بعنصر واحد');
    assert.equal(opts.headers['X-API-Key'], 'K'); assert.equal(opts.headers['X-API-Token'], 'T');
    return json({ resultats: [{ ok: true, tracking: 'EC123' }] });
  }
  return json([]);
};
const client = new EcomDelivery({ apiKey: 'K', apiToken: 'T', fetchImpl: mockFetch });
const created = await client.createParcel(colis);
ok(created.tracking === 'EC123', 'إنشاء الطرد يرجع كود التتبع');
const list = await client.listParcels(2, 100);
ok(list.total === 201 && list.total_pages === 3, 'قائمة الطرود مرقّمة للسحب الكامل');
ok(server.includes('shipOrderEcom') && server.includes('syncEcomShipments')
  && server.includes("marketOfWorkspace(activeWorkspaceId) === 'DZ'"),
  'الخادم يفرّع الرفع والسحب للسوق الجزائري');
ok(app.includes("const isDZ = state.user?.market === 'DZ'"), 'بوب أب الرفع يعرف السوق الجزائري');
console.log(`ecom-upload-sync-398: ${n}/${n}`);
