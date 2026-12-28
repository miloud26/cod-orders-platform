// بناء سجل المناطق الموحّد KORVEX v399.
//
// الفكرة (ميلود 2026-12-27): الطلبية تحمل معرفًا موحّدًا واحدًا
// للمنطقة والمنطقة الفرعية داخل KORVEX، وعند الرفع يبحث النظام عن
// معرف/اسم نفس المكان عند شركة الشحن المختارة، حتى لو اختلفت
// التسمية بين الشركات. لا يُخترع أي معرف شركة: ما لم يُستخرج من
// قائمة أسعار/مناطق موثقة يبقى null حتى ربط الشركة فعليًا وسحب
// قائمتها بحساب التاجر، ثم تُطابَق الأسماء بالمعرف الموحّد.
//
// ليبيا: قائمة أسعار العميل الموثقة الوحيدة المتاحة اليوم هي الفرسان
// Accuratess (133 منطقة / 481 فرعية، استخراج 2026-12-19). التقاطع
// الأصغر بين القوائم المتاحة = هذه القائمة نفسها، ومتوسط سعر الشحن
// = سعرها الحالي حرفيًا (عينة واحدة موثقة لكل فرعية). عند إضافة
// قائمة شركة أخرى تُضاف عينتها في feeSamples ويُعاد حساب المتوسط،
// ولا تخرج منطقة من السجل إلا إذا غابت عن كل القوائم.
// التشغيل: node scripts/build-canonical-zones.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ly = JSON.parse(readFileSync(join(ROOT, 'src/deliveryZones.json'), 'utf8'));

// شركات ليبيا المعروضة في المنصة. apiStatus يصف ما وُجد علنًا فقط:
// وثائق عامة، أو ربط موجود عبر منصات/حساب تاجر بلا وثائق عامة، أو
// غير موثق علنًا. mappingStatus: verified = قائمة مناطق مستخرجة
// ومربوطة بالمعرف الموحّد؛ pending-account = تُستخرج عند ربط حساب
// التاجر بالشركة لأن قائمتها ليست عامة.
const LY_COMPANIES = [
  { id: 'forsan', name: 'الفرسان', latin: 'AL FORSAN', apiStatus: 'connected', api: 'Accuratess GraphQL — login ببيانات التاجر، listZonesDropdown للمناطق والفرعيات، calculateShipmentFees للرسوم، saveShipment للإنشاء', docs: 'https://accuratess.github.io/lg-api/', mappingStatus: 'verified' },
  { id: 'almayar', name: 'المعيار', latin: 'ALMAYAR', apiStatus: 'account-only', api: 'ربط برمجي معلن في موقعها وربط منصات باسم المستخدم وكلمة المرور؛ لا وثائق API عامة، وتوجد حاسبة سعر عامة بالموقع لا قائمة API عامة', docs: 'https://almayardelivery.com/', mappingStatus: 'pending-account' },
  { id: 'darb-assabil', name: 'درب السبيل', latin: 'DARB ASSABIL', apiStatus: 'partial-public', api: 'صفحة API رسمية جزئية: POST https://v2.sabil.ly/api/shipments بـ Authorization: Bearer ومفتاح يُطلب من الشركة؛ لا قائمة مناطق/أسعار عامة', docs: 'https://sabil.ly/services/shipping-api/', mappingStatus: 'pending-account' },
  { id: 'vanex', name: 'فانكس', latin: 'VANEX', apiStatus: 'public-docs', api: 'وثائق API رسمية عامة كاملة: قاعدة https://app.vanex.ly/api/v1، POST /authenticate لتوكن Bearer، GET /city/all للمدن والمناطق وأسعارها بحساب/إقليم التاجر، POST /customer/package للإنشاء بـ city وaddress_child', docs: 'https://clients.vanex.ly/docs/endpoints', mappingStatus: 'pending-account' },
  { id: 'alnuwras', name: 'النورس', latin: 'ALNUWRAS', apiStatus: 'account-only', api: 'ربط منصات بالبريد وكلمة المرور؛ لا وثائق API عامة', docs: null, mappingStatus: 'pending-account' },
  { id: 'codex', name: 'كوديكس', latin: 'CODEX', apiStatus: 'account-only', api: 'ربط منصات بالبريد وكلمة المرور؛ لا وثائق API عامة', docs: null, mappingStatus: 'pending-account' },
  { id: 'turbo', name: 'توربو', latin: 'TURBO', apiStatus: 'account-only', api: 'ربط منصات موجود وتسويات مقروءة؛ لا وثائق API عامة', docs: null, mappingStatus: 'pending-account' },
  { id: 'fares', name: 'فارس', latin: 'FARES', apiStatus: 'account-only', api: 'ربط منصات موجود؛ لا وثائق API عامة', docs: null, mappingStatus: 'pending-account' },
  { id: 'amyal', name: 'أميال', latin: 'AMYAL', apiStatus: 'account-only', api: 'ربط منصات موجود ومخزون مزامَن؛ لا وثائق API عامة', docs: null, mappingStatus: 'pending-account' },
  { id: 'camex', name: 'كامكس', latin: 'CAMEX', apiStatus: 'account-only', api: 'ربط منصات موجود؛ لا وثائق API عامة', docs: null, mappingStatus: 'pending-account' },
];

const clean = (s) => String(s || '').trim();
let lySubSeq = 0;
const lyZones = (ly.zones || [])
  .filter((z) => ![151, 153].includes(Number(z.id)) && !/^دخل الشرك/.test(clean(z.name)))
  .map((z, zi) => {
    const canonicalId = zi + 1;
    return {
      canonicalId,
      code: `LY-Z${String(canonicalId).padStart(3, '0')}`,
      name: clean(z.name),
      aliases: [],
      companies: Object.fromEntries(LY_COMPANIES.map((c) => [c.id,
        c.id === 'forsan' ? { zoneId: Number(z.id), name: clean(z.name) } : null])),
      subzones: (z.subzones || []).map((s) => {
        lySubSeq += 1;
        const fee = Number(s.fee);
        return {
          canonicalId: lySubSeq,
          code: `LY-S${String(lySubSeq).padStart(4, '0')}`,
          canonicalZoneId: canonicalId,
          name: clean(s.name),
          aliases: [],
          // متوسط أسعار الشحن من العينات الموثقة؛ اليوم عينة الفرسان
          // وحدها فيساوي السعر الحالي حرفيًا كما أمر ميلود.
          averageFee: fee,
          currentFee: fee,
          feeSamples: [{ company: 'forsan', fee }],
          companies: Object.fromEntries(LY_COMPANIES.map((c) => [c.id,
            c.id === 'forsan'
              ? { zoneId: Number(z.id), subzoneId: Number(s.id), name: clean(s.name), fee }
              : null])),
        };
      }),
    };
  });

const out = {
  version: 404,
  generatedAt: new Date().toISOString(),
  methodology: {
    canonicalId: 'معرف KORVEX موحّد ثابت للمنطقة والفرعية الليبية؛ الطلبية تُعرّف به، وعند الرفع يُبحث عن معرف/اسم نفس المكان عند شركة الشحن المختارة ولو اختلفت التسمية.',
    intersection: 'التقاطع الأصغر بين قوائم أسعار العميل المتاحة موثقةً: ليبيا اليوم قائمة الفرسان وحدها (133/481) فهي التقاطع؛ قوائم بقية الشركات ليست عامة وتُستخرج عند ربط حساب التاجر، فلا تُخترع مناطقها ولا أسعارها.',
    averageFee: 'متوسط أسعار الشحن لكل فرعية من عينات الشركات الموثقة في feeSamples؛ بعينة واحدة اليوم يساوي السعر الحالي حرفيًا.',
    unknownCompanyMapping: 'null يعني لم تُستخرج قائمة الشركة بعد (تحتاج حسابها)، والرفع إليها يبقى مرفوضًا صراحة حتى الربط والمطابقة، لا تخمين صامت.',
  },
  sources: [
    { market: 'LY', what: ly.source, extractedAt: ly.extractedAt, zones: lyZones.length, subzones: lySubSeq },
  ],
  libya: { currency: 'LYD', companies: LY_COMPANIES, zones: lyZones },
};

writeFileSync(join(ROOT, 'src/canonical-zones.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`canonical-zones.json: LY ${lyZones.length} zones/${lySubSeq} subzones`);
