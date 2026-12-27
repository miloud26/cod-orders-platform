// v304: رفع الطلب 899 ظهر «حدث خطأ داخلي في الخادم» ثلاث مرات وبقي
// بانتظار الرفع. أي رد شاذ من شركة التوصيل يجب أن يصير خطأ بوابة واضحًا
// (502 غامض تبقى محاولته مانعة، أو 400 رفض تحقق صريح) لا TypeError
// بلا status يتحول 500 مجهولًا في الواجهة.
process.env.ALLOW_PRIVATE_INTEGRATION_URLS = '1';
import { createServer } from 'node:http';
import { Accuratess } from '../src/accuratess.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};

let mode = 'null';
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const { query = '' } = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (query.includes('login')) {
      return res.end(JSON.stringify({ data: { login: { token: 'fake' } } }));
    }
    if (mode === 'null') return res.end('null');
    if (mode === 'array') return res.end('[]');
    if (mode === 'errors-object') {
      return res.end(JSON.stringify({ errors: { message: 'boom' }, data: null }));
    }
    if (mode === 'validation-object') {
      return res.end(JSON.stringify({ data: { saveShipment: null }, errors: [{
        message: 'Validation failed',
        extensions: { validation: {
          'input.shipmentProducts.0.quantity': { message: 'لا يوجد كمية كافية في المخزون' },
          'input.recipientMobile': 'رقم هاتف غير صالح',
        } },
      }] }));
    }
    if (mode === 'partial') {
      return res.end(JSON.stringify({
        data: { saveShipment: { id: 1, code: 'N704TEST', trackingUrl: '', status: { code: 'PKR', name: 'طلب شحن' } } },
        errors: [{ message: 'تحذير مصاحب' }],
      }));
    }
    return res.end(JSON.stringify({ data: { saveShipment: null } }));
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const endpoint = `http://127.0.0.1:${mock.address().port}/graphql`;
const client = () => new Accuratess({ endpoint, username: 'u', password: 'p' });

for (const [m, wantStatus] of [['null', 502], ['array', 502], ['errors-object', 502]]) {
  mode = m;
  let err = null;
  try { await client().createShipment({ refNumber: 'ORD-899' }); } catch (e) { err = e; }
  check(`رد شركة ${m}: خطأ بوابة ${wantStatus} لا خطأ داخلي بلا status`,
    err?.status === wantStatus && !/Cannot read/.test(err.message),
    `${err?.status} ${err?.message}`);
}

mode = 'validation-object';
let err = null;
try { await client().createShipment({ refNumber: 'ORD-899' }); } catch (e) { err = e; }
check('رفض تحقق بأشكال قيم مختلفة: 400 ورسالة الشركة ظاهرة',
  err?.status === 400 && err.message.includes('لا يوجد كمية كافية')
    && err.message.includes('رقم هاتف غير صالح'),
  `${err?.status} ${err?.message}`);

mode = 'partial';
const created = await client().createShipment({ refNumber: 'ORD-899' });
check('نجاح جزئي بكود شحنة يبقى نجاحًا ولا يرجع لرفع ثانٍ',
  created?.code === 'N704TEST', JSON.stringify(created));

mock.close();
console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ خطأ رفع داخلي v304 ناجح');
process.exit(failures ? 1 : 0);
