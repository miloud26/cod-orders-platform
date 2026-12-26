// v303: طلب 899 — كمية مدخلة 15 والباقي المشتق 0 والمخزون اليدوي في
// المنصة وشركة التوصيل موجود. API الشركة لا يعيد مخزونًا للقراءة
// (hasProducts فقط)، فإعادة التزويد عندها لا تظهر في حساب المنصة.
// الحكم لحظة الرفع للشركة عبر SKU في shipmentProducts، ورفضها لنفاد
// مخزونها لا يرجع لرفع بلا SKU ينشئ شحنة رغم الصفر.
import {
  assertShipmentStockAvailable, isShipmentProductRejection, buildShipmentInputs,
} from '../src/products.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};
const past = '2026-01-01T00:00:00.000Z';
const after = '2026-01-02T00:00:00.000Z';
const ship = (sku, qty) => ({
  code: `N${Math.random()}`, status_code: 'DTR', sku: String(sku),
  description: `حامل تجفيف الملابس × ${qty}`, company_created_at: after,
});

// حالة 899 حرفيًا: مدخلة 15، مرفوع بعد الضبط 15، الباقي المشتق 0
const catalog = [{ id: 1, sheet_name: 'حامل تجفيف الملابس', stock_initial: null, stock_baseline_at: null,
  variants: [{ id: 11, variant_name: 'منشر ملابس', sku: '555', stock_initial: 15, stock_baseline_at: past }] }];
let gate = null;
try {
  gate = assertShipmentStockAvailable(catalog, [ship('555', 15)], [],
    { id: 899, product: 'حامل تجفيف الملابس', quantity: 1 },
    { product: catalog[0], variant: catalog[0].variants[0] });
} catch (e) { gate = { error: e.message }; }
check('899: مدخلة 15 وباقي مشتق 0 لا يمنع الرفع، الشركة تحكم بـSKU',
  gate?.carrierAuthoritative === true && gate?.remaining === 0 && gate?.entered === 15,
  JSON.stringify(gate));

// صفر مدخل صراحة ما زال يمنع قبل أي إرسال
const zero = [{ id: 2, sheet_name: 'منتج', stock_initial: null, stock_baseline_at: null,
  variants: [{ id: 21, variant_name: 'نافد', sku: '901', stock_initial: 0, stock_baseline_at: past }] }];
let zeroErr = '';
try {
  assertShipmentStockAvailable(zero, [], [], { id: 9, product: 'منتج', quantity: 1 },
    { product: zero[0], variant: zero[0].variants[0] });
} catch (e) { zeroErr = e.message; }
check('صفر مدخل صراحة يمنع الرفع', zeroErr.includes('الباقي 0 قطعة'), zeroErr);

// شكل الإرسال: SKU وكمية وسعر داخل shipmentProducts وحده
const inputs = buildShipmentInputs(
  { refNumber: 'ORD-899', priceTypeCode: 'EXCLD', weight: 1, piecesCount: 1, price: 299 },
  { sku: '555', variantName: 'منشر ملابس', productPrice: 299, quantity: 1, weight: 1 });
check('الإرسال للشركة: shipmentProducts فيه productId=SKU والكمية والسعر',
  JSON.stringify(inputs.withSku.shipmentProducts)
    === JSON.stringify([{ productId: 555, price: 299, quantity: 1 }])
  && inputs.withSku.refNumber === 'ORD-899'
  && !('price' in inputs.withSku) && !('piecesCount' in inputs.withSku),
  JSON.stringify(inputs.withSku));

// رفض الشركة لنفاد مخزونها: لا رجوع لرفع بلا SKU
const stockRejection = { graphqlErrors: [{ extensions: { validation: {
  'input.shipmentProducts.0.quantity': ['لا يوجد كمية كافية في المخزون'],
} } }] };
check('نفاد مخزون الشركة لا يرجع لرفع بلا SKU',
  isShipmentProductRejection(stockRejection) === false);
const unregistered = { graphqlErrors: [{ extensions: { validation: {
  'input.shipmentProducts.0.productId': ['PRODUCT_NOT_IN_CUSTOMER_PRODUCTS'],
} } }] };
check('معرف غير مسجل عند الشركة ما زال يرجع للشكل الناجح',
  isShipmentProductRejection(unregistered) === true);

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ مخزون الشركة v303 ناجح');
process.exit(failures ? 1 : 0);
