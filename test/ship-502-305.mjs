// v305: رفع 899 بقي «حدث خطأ داخلي» بعد v304 لأن معالج الأخطاء العام
// كان يُخفي كل status>=500، فابتلع رسائل 502 الواضحة من شركة التوصيل.
// وأيضًا typeCode العلوي محظور مع shipmentProducts حيًا وكان يُرسل.
process.env.ALLOW_PRIVATE_INTEGRATION_URLS = '1';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Accuratess } from '../src/accuratess.js';
import { buildShipmentInputs, isShipmentProductRejection } from '../src/products.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};

const inputs = buildShipmentInputs(
  { refNumber: 'ORD-899', typeCode: 'FDP', priceTypeCode: 'EXCLD', weight: 1, piecesCount: 1, price: 299 },
  { sku: '555', variantName: 'منشر ملابس', productPrice: 299, quantity: 1, weight: 1 });
check('رفع SKU بلا typeCode/weight/piecesCount/price في الأعلى',
  !('typeCode' in inputs.withSku) && !('weight' in inputs.withSku)
  && !('piecesCount' in inputs.withSku) && !('price' in inputs.withSku)
  && inputs.withSku.shipmentProducts[0].productId === 555,
  JSON.stringify(inputs.withSku));
check('الرجوع الناجح يحتفظ بـtypeCode والسعر والوزن',
  inputs.fallback.typeCode === 'FDP' && inputs.fallback.price === 299
  && !('shipmentProducts' in inputs.fallback), JSON.stringify(inputs.fallback));
check('رفض input.typeCode المحظور يرجع للشكل الناجح',
  isShipmentProductRejection({ graphqlErrors: [{ extensions: { validation: {
    'input.typeCode': ['حقل input.type code محظور.'],
  } } }] }) === true);

const serverJs = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
check('معالج الأخطاء يُخفي 500 وحده ولا يبتلع رسائل 502/503',
  serverJs.includes('} else if (status === 500) {')
  && !serverJs.includes('} else if (status >= 500) {')
  && serverJs.includes('version: 357'));

// Unauthenticated قبل التنفيذ: إعادة دخول وإعادة mutation مرة واحدة
let saveCalls = 0; let loginCalls = 0;
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '' } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) {
      loginCalls++;
      return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    }
    saveCalls++;
    if (saveCalls === 1) {
      return res.end(JSON.stringify({ errors: [{ message: 'Unauthenticated.' }], data: { saveShipment: null } }));
    }
    return res.end(JSON.stringify({ data: { saveShipment: {
      id: 1, code: 'N704TEST305', trackingUrl: '', status: { code: 'PKR', name: 'طلب شحن' } } } }));
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const client = new Accuratess({
  endpoint: `http://127.0.0.1:${mock.address().port}/graphql`, username: 'u', password: 'p' });
const created = await client.createShipment({ refNumber: 'ORD-899' });
check('Unauthenticated: إعادة دخول ونجاح بلا شحنة مكررة',
  created?.code === 'N704TEST305' && saveCalls === 2 && loginCalls === 2,
  `${created?.code} save=${saveCalls} login=${loginCalls}`);
mock.close();

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ رفع 502 v305 ناجح');
process.exit(failures ? 1 : 0);
