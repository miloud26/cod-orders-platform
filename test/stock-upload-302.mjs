// v302: الرفع يقول «المخزون 0» ومخزون المنصة والشركة ليس صفرًا.
// الأسباب المصلحة: إعادة إدخال نفس الكمية لم تكن تُجدّد لحظة الضبط،
// وكمية بلا لحظة ضبط كانت تُخصم منها كل الحركة التاريخية، وحساب
// الرفع كان يختلف عن حساب صفحة المخزون، وSKU بأصفار بادئة يضيع.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import {
  saveCatalogProduct, setVariantStock, setProductStock, listCatalog,
  computeCatalogInventory, assertShipmentStockAvailable,
} from '../src/products.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
};
const past = '2026-01-01T00:00:00.000Z';
const after = '2026-01-02T00:00:00.000Z';
const ship = (sku, qty, created = after, extra = {}) => ({
  code: `N${Math.random()}`, status_code: 'DTR', sku: String(sku),
  description: `منتج × ${qty}`, company_created_at: created, ...extra,
});

// 1) كمية مدخلة بلا لحظة ضبط: لا تُخصم حركة تاريخية مجهولة العمر
const noBaseline = [{ id: 1, sheet_name: 'منتج', stock_initial: null, stock_baseline_at: null,
  variants: [{ id: 11, variant_name: 'أسود', sku: '123', stock_initial: 50, stock_baseline_at: null }] }];
const inv1 = computeCatalogInventory(noBaseline, [ship('123', 60)], [])[0];
check('كمية 50 بلا لحظة ضبط باقيها 50 لا صفر',
  inv1.variants[0].inventory.remaining === 50, JSON.stringify(inv1.variants[0].inventory));
let gate1 = null;
try {
  gate1 = assertShipmentStockAvailable(noBaseline, [ship('123', 60)], [],
    { id: 1, product: 'منتج', quantity: 1 }, { product: noBaseline[0], variant: noBaseline[0].variants[0] });
} catch (e) { gate1 = { error: e.message }; }
check('الرفع لا يُمنع بكمية مدخلة 50 بلا لحظة ضبط', gate1?.remaining === 50, JSON.stringify(gate1));

// 2) إعادة إدخال نفس الكمية تُجدّد لحظة الضبط فيرجع الباقي كما أُدخل
const db = openDb(join(mkdtempSync(join(tmpdir(), 'korvex-stock-')), 'test.db'));
const product = saveCatalogProduct(db, { sheetName: 'منتج الرفع',
  variants: [{ variant_name: 'أسود', sku: '777' }] });
const variant = product.variants[0];
setVariantStock(db, variant.id, 5);
db.prepare('UPDATE product_variants SET stock_baseline_at=? WHERE id=?').run(past, variant.id);
let catalog = listCatalog(db);
let inv2 = computeCatalogInventory(catalog, [ship('777', 5)], [])[0];
check('قبل إعادة التثبيت: 5 − 5 مرفوعة = باقي 0',
  inv2.variants[0].inventory.remaining === 0, JSON.stringify(inv2.variants[0].inventory));
setVariantStock(db, variant.id, 5); // نفس الرقم
catalog = listCatalog(db);
inv2 = computeCatalogInventory(catalog, [ship('777', 5)], [])[0];
check('إعادة إدخال نفس الكمية 5 تثبّتها حاليًا: الباقي 5',
  inv2.variants[0].inventory.remaining === 5
    && Date.parse(catalog[0].variants[0].stock_baseline_at) > Date.parse(after),
  JSON.stringify(inv2.variants[0].inventory));
setProductStock(db, product.id, 9);
db.prepare('UPDATE products SET stock_baseline_at=? WHERE id=?').run(past, product.id);
setProductStock(db, product.id, 9);
check('مخزون المنتج: إعادة نفس الكمية تُجدّد لحظة الضبط',
  Date.parse(listCatalog(db)[0].stock_baseline_at) > Date.parse(after));

// 3) SKU بأصفار بادئة على الشحنة يُنسب لمتغيره
const leading = [{ id: 2, sheet_name: 'منتج', stock_initial: null, stock_baseline_at: null,
  variants: [{ id: 21, variant_name: 'أبيض', sku: '123', stock_initial: 10, stock_baseline_at: past }] }];
const inv3 = computeCatalogInventory(leading, [ship('00123', 3)], [])[0];
check('شحنة SKU 00123 تُخصم من متغير 123: الباقي 7',
  inv3.variants[0].inventory.remaining === 7, JSON.stringify(inv3.variants[0].inventory));

// 4) صفر حقيقي ما زال يمنع، وبلا كمية ما زال يرفع
const zero = [{ id: 3, sheet_name: 'منتج', stock_initial: null, stock_baseline_at: null,
  variants: [{ id: 31, variant_name: 'نافد', sku: '901', stock_initial: 0, stock_baseline_at: past },
    { id: 32, variant_name: 'مجهول', sku: '902', stock_initial: null, stock_baseline_at: null }] }];
let zeroErr = '';
try {
  assertShipmentStockAvailable(zero, [], [], { id: 9, product: 'منتج', quantity: 1 },
    { product: zero[0], variant: zero[0].variants[0] });
} catch (e) { zeroErr = e.message; }
check('مخزون صفر حقيقي يمنع برسالة فيها الكمية المدخلة وطريق التصحيح',
  zeroErr.includes('الباقي 0 قطعة') && zeroErr.includes('كمية مدخلة 0')
    && zeroErr.includes('حدّث كمية المتغير'), zeroErr);
const unknown = assertShipmentStockAvailable(zero, [], [],
  { id: 10, product: 'منتج', quantity: 3 }, { product: zero[0], variant: zero[0].variants[1] });
check('بلا كمية مدخلة لا منع', unknown.known === false && unknown.remaining === null);

// 5) إقلاع القاعدة يثبّت لحظة ضبط للكمية القديمة بلا لحظة
db.prepare(`UPDATE product_variants SET stock_initial=33, stock_baseline_at=NULL WHERE id=?`)
  .run(variant.id);
const dbPath = db.prepare('PRAGMA database_list').all()[0].file;
db.close();
const reopened = openDb(dbPath);
const row = reopened.prepare('SELECT stock_initial, stock_baseline_at FROM product_variants WHERE id=?')
  .get(variant.id);
check('عند الإقلاع: كمية 33 بلا لحظة تُثبَّت لحظتها الآن ولا تُمسح',
  row.stock_initial === 33 && !!row.stock_baseline_at, JSON.stringify(row));
reopened.close();

console.log(failures ? `\n❌ فشل ${failures}` : '\n✅ مخزون الرفع v302 ناجح');
process.exit(failures ? 1 : 0);
