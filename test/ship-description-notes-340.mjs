// v340: اسم المتغير الذي كان يذهب إلى notes عند شركة التوصيل صار
// يُضاف إلى description، وnotes محجوزة للملاحظات الفعلية وحدها،
// في محاولة SKU وفي الرجوع الناجح معًا، وباقي الحمولة كما هي.
import { readFileSync } from 'node:fs';
import { buildShipmentInputs } from '../src/products.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};

const base = {
  serviceId: 1, recipientZoneId: 1, recipientSubzoneId: 22,
  recipientName: 'زبون', recipientMobile: '0900000000',
  recipientAddress: 'طريق المطار - طرابلس', refNumber: 'ORD-1',
  priceTypeCode: 'INCLD', paymentTypeCode: 'COLC', typeCode: 'FDP',
  openableCode: 'Y', senderAddress: '.', size: { length: 30, width: 20, height: 10 },
  description: 'طقم ليبي ملكي', notes: 'اتصل قبل الوصول',
};
const inputs = buildShipmentInputs(base,
  { sku: '103', variantName: 'عباية أسود - 3', productPrice: 320, shipmentPrice: 335, quantity: 2, weight: 1 });

for (const [label, input] of [['SKU', inputs.withSku], ['الرجوع', inputs.fallback]]) {
  check(`${label}: المتغير في الوصف لا في الملاحظات`,
    input.description === 'طقم ليبي ملكي — عباية أسود - 3 - كمية x2'
      && input.notes === 'اتصل قبل الوصول'
      && !input.notes.includes('عباية'),
    JSON.stringify({ description: input.description, notes: input.notes }));
}
check('باقي الحمولة كما هي بلا مفاتيح جديدة',
  inputs.withSku.refNumber === 'ORD-1' && inputs.withSku.recipientMobile === '0900000000'
    && inputs.withSku.shipmentProducts[0].productId === 103
    && !('typeCode' in inputs.withSku) && inputs.fallback.typeCode === 'FDP'
    && inputs.fallback.price === 335 && inputs.withSku.shipmentProducts[0].price === 335 && inputs.withSku.priceTypeCode === 'INCLD' && inputs.fallback.piecesCount === 2,
  JSON.stringify(inputs));

const noNotes = buildShipmentInputs({ ...base, notes: undefined },
  { sku: '103', variantName: 'عباية أسود - 3', productPrice: 320, shipmentPrice: 335, quantity: 2, weight: 1 });
check('بلا ملاحظة فعلية: notes فارغة لا تحمل المتغير',
  noNotes.withSku.notes === undefined && noNotes.fallback.notes === undefined
    && noNotes.withSku.description.includes('عباية أسود - 3'),
  JSON.stringify(noNotes.withSku));

const already = buildShipmentInputs(
  { ...base, description: 'طقم ليبي ملكي — عباية أسود - 3 - كمية x2' },
  { sku: '103', variantName: 'عباية أسود - 3', productPrice: 320, shipmentPrice: 335, quantity: 2, weight: 1 });
check('المتغير لا يتكرر في الوصف',
  already.withSku.description === 'طقم ليبي ملكي — عباية أسود - 3 - كمية x2',
  already.withSku.description);

const serverJs = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
check('الخادم يرسل ملاحظة الطلبية الفعلية في notes والمتغير في الوصف',
  serverJs.includes("String(order.order_notes || '').trim()")
    && serverJs.includes('notes: shipmentNotes')
    && serverJs.includes('variantName: shipmentVariantName')
    && serverJs.includes('version: 349'));

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ وصف/ملاحظات الرفع v340 ناجح');
process.exit(failures ? 1 : 0);
