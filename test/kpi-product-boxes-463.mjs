// v463: خانات KPI وخانات كل منتج — مجموع المنتجات يساوي الخانات،
// والشحنة المرتبطة تُنسب لمنتج طلبيتها لا لاسم/وصف مخمّن.
// بيانات وهمية فقط، دوال الواجهة الحقيقية مستخرجة من المصدر.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(ROOT, 'frontend-src/app.js'), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const grab = (start, end) => {
  const i = app.indexOf(start); const j = app.indexOf(end, i);
  if (i < 0 || j < 0) throw new Error(`لم أجد ${start}`);
  return app.slice(i, j);
};

// Y وL الحقيقيتان
const yCode = grab('Y = e =>', ', F = e =>');
const lCode = grab('L = {', '}, Y = e =>');
const { Y, L } = new Function(`${yCode.replace('Y =', 'const Y =')}; const L = ${lCode.slice(4)}}; return { Y, L };`)();

// pt الحقيقية من Dn
const ptCode = grab('Vt = b, qt = new Map, pt = e => {', '\n  };\n  g.forEach');
const { qt, pt } = new Function('b', 'L', 'Y',
  `const ${ptCode}\n  }; return { qt, pt };`)([], L, Y);

// سيناريو لقطة ميلود: واردة اليوم 8 بأسماء مختلطة الصيغ
const incoming = ['طقم ليبي ملكي', 'عباية', 'طقم ليبي ملكي ',
  'حامل تجفيف الملابس', 'منشر ملابس', 'حامل تجفيف الملابس ×2',
  'كرسي الصلاة المريح لكبار السن', 'كرسي الصلاة المريح لكبار السن'];
incoming.forEach(p => pt(p).incoming++);
const confirmed = ['طقم ليبي ملكي', 'عباية', 'طقم ليبي ملكي',
  'حامل تجفيف الملابس', 'منشر'];
confirmed.forEach(p => pt(p).confirmed++);
// مرفوعة/مسلمة/مرتجعة من الشحنات بأسماء وصف مختلفة
[['طقم ليبي ملكي', 'uploaded', 3], ['عباية', 'delivered', 1],
 ['طقم ليبي ملكي', 'returned', 2], ['منشر', 'uploaded', 3],
 ['حامل تجفيف الملابس', 'delivered', 2], ['منشر ملابس', 'returned', 1],
 ['كرسي الصلاة المريح لكبار السن', 'delivered', 1],
 ['كرسي الصلاة المريح لكبار السن', 'returned', 3],
].forEach(([p, k, c]) => { pt(p)[k] += c; });

const rows = [...qt.values()];
ok(rows.length === 3, `ثلاث خانات منتج لا منقسمة (${rows.length})`);
const sum = k => rows.reduce((a, r) => a + r[k], 0);
ok(sum('incoming') === 8 && sum('confirmed') === 5,
  'مجموع واردة/مؤكدة المنتجات = خانتي KPI (8/5)');
ok(sum('uploaded') === 6 && sum('delivered') === 4 && sum('returned') === 6,
  'مجموع مرفوعة/مسلمة/مرتجعة المنتجات = خانات KPI (6/4/6)');
const suit = rows.find(r => r.name === 'طقم ليبي ملكي');
ok(suit.incoming === 3 && suit.confirmed === 3 && suit.delivered === 1,
  'الطقم: واردة 3 مؤكدة 3 مسلمة 1 رغم اسم «عباية» في الشحنة');
ok(Math.round(suit.confirmed / suit.incoming * 1000) / 10 === 100
  && Math.round(suit.delivered / suit.uploaded * 1000) / 10 === 33.3,
  'نسبتا الطقم 100% و33.3% من أعداد خانته نفسها');

// hn الحقيقية: المرتبطة أولًا
const hnCode = grab('function hn(e) {', '\n}\n');
const orders = new Map([[11, { id: 11, product: 'كرسي الصلاة المريح لكبار السن' }]]);
const K = { catalog: [{ sheet_name: 'طقم ليبي ملكي', variants: [{ sku: '9' }] }] };
const korvexShipMaps = () => ({ orderById: orders });
const { hn } = new Function('K', 'korvexShipMaps', `${hnCode}\n}; return { hn };`)(K, korvexShipMaps);
ok(hn({ ref_number: 'ORD-11', sheet_product_name: 'طقم ليبي ملكي', sku: '9', description: 'عباية' })
  === 'كرسي الصلاة المريح لكبار السن',
  'شحنة مرتبطة بطلبية كرسي لا تُنسب للطقم باسم الشيت/SKU/الوصف');
ok(hn({ ref_number: 'ORD-99', sheet_product_name: 'طقم ليبي ملكي' }) === 'طقم ليبي ملكي',
  'غير المرتبطة تبقى باسم الشيت كما كانت');

// أعداد ظاهرة في خانة المنتج + إعلان الجزئية في النظرة العامة
ok(app.includes('best-product-counts">${A("واردة"')
  && app.includes('${A("مرتجعة", "Returned")} <b>${e.returned}</b>'),
  'خانة كل منتج تعرض واردة/مؤكدة/مرفوعة/مسلمة/مرتجعة');
ok(app.includes('أعداد الخانات جزئية حتى يكتمل الجلب'),
  'النظرة العامة تعلن الأعداد الجزئية أثناء إكمال الصفحات');
ok(app.includes('korvexLinked.product === K.product'),
  'صفحة المنتج: المرتبطة بمنتج آخر لا تدخل بتطابق وصف');

console.log(`\nkpi-product-boxes-463: ${n} ناجح`);

// v464: بقايا تدقيق الوكلاء الثلاثة
ok(app.includes('"ref:" + e.ref_number') && app.includes('korvexByKey'),
  'شحنتان لنفس الطلبية تُحسبان مرة واحدة في الخانات');
ok(app.includes('vt.get(Y(e.name)) > 0'),
  'تكلفة نهائية للمنتج: إنفاق صفر أو اسم مختلف الصيغة لا يعطي $0.00 كاذبة');
ok(app.includes('!K.ordersPartial && !K.companyShipmentsPartial')
  && app.includes('!K.metaError && korvexMetaUsd'),
  'الفايدة والتكاليف «—» عند جلب جزئي أو إنفاق قديم بعد فشل تحديث');
ok(app.includes('korvexCanon(e.product) === korvexWant'),
  'صفحة المنتج تشمل صيغ اسم المنتج نفسه');
ok((app.match(/rows: \[ \.\.\.j, \.\.\.J \]\.map\(e => At\(e, korvexDueVal/g) || []).length === 2,
  'صفوف تفصيل المستحق والصافي تشمل المرتجعات فتساوي الإجمالي');
console.log(`kpi-product-boxes-464: ${n} ناجح`);
