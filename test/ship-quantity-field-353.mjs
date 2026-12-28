// v353: الكمية لا تُدرج في وصف الشحنة «- كمية X»؛ تُدرج في خانة
// الكمية لدى شركة التوصيل مباشرة في الحقل الخاص بها في API:
// shipmentProducts[].quantity في محاولة SKU، وpiecesCount في الرجوع.
import { readFileSync } from 'node:fs';
import { buildShipmentInputs } from '../src/products.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};

const base = {
  serviceId: 1, recipientZoneId: 1, recipientSubzoneId: 22,
  recipientName: 'زبون', recipientAddress: 'طريق المطار - طرابلس',
  refNumber: 'ORD-1', priceTypeCode: 'EXCLD', paymentTypeCode: 'COLC',
  typeCode: 'PDP', openableCode: 'N', description: 'طقم ليبي ملكي', notes: 'اتصل قبل الوصول',
};
const inputs = buildShipmentInputs(base,
  { sku: '103', variantName: 'عباية أسود - 3', productPrice: 320, shipmentPrice: 335, quantity: 4, weight: 1 });

check('محاولة SKU: الكمية في shipmentProducts.quantity والوصف بلا كمية',
  inputs.withSku.shipmentProducts[0].quantity === 4
    && inputs.withSku.description === 'طقم ليبي ملكي — عباية أسود - 3'
    && !inputs.withSku.description.includes('كمية')
    && !('piecesCount' in inputs.withSku),
  JSON.stringify(inputs.withSku));
check('محاولة الرجوع: الكمية في piecesCount والوصف بلا كمية',
  inputs.fallback.piecesCount === 4
    && inputs.fallback.description === 'طقم ليبي ملكي — عباية أسود - 3'
    && !inputs.fallback.description.includes('كمية'),
  JSON.stringify(inputs.fallback));

const legacy = buildShipmentInputs(
  { ...base, description: 'طقم ليبي ملكي — عباية أسود - 3 - كمية x4' },
  { sku: '103', variantName: 'عباية أسود - 3', productPrice: 320, shipmentPrice: 335, quantity: 4, weight: 1 });
check('لاحقة كمية قديمة في الوصف الوارد تُنزع',
  legacy.withSku.description === 'طقم ليبي ملكي — عباية أسود - 3'
    && legacy.fallback.description === 'طقم ليبي ملكي — عباية أسود - 3',
  JSON.stringify({ a: legacy.withSku.description, b: legacy.fallback.description }));

check('ثوابت كل رفع: FDP تسليم الطرد، فتح مسموح Y، سعر شامل INCLD، والنهائي مرة واحدة',
  inputs.fallback.typeCode === 'FDP'
    && inputs.withSku.openableCode === 'Y' && inputs.fallback.openableCode === 'Y'
    && inputs.withSku.priceTypeCode === 'INCLD' && inputs.fallback.priceTypeCode === 'INCLD'
    && inputs.withSku.shipmentProducts[0].price === 335 && inputs.fallback.price === 335
    && inputs.withSku.notes === 'اتصل قبل الوصول' && inputs.fallback.notes === 'اتصل قبل الوصول',
  JSON.stringify({ a: inputs.withSku, b: inputs.fallback }));

const serverJs = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const productsJs = readFileSync(new URL('../src/products.js', import.meta.url), 'utf8');
check('لا بناء للاحقة كمية في الخادم أو الحمولة، وhealth v365',
  !serverJs.includes('- كمية x${') && !productsJs.includes('quantitySuffix')
    && serverJs.includes('quantity: order.quantity')
    && serverJs.includes('version: 406'));

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ كمية الشحنة في حقل API v353 ناجح');
process.exit(failures ? 1 : 0);
