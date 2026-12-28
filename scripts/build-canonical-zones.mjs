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
// الجزائر: 58 ولاية يقبلها الشحن اليوم و1541 بلدية (مجموعة DZBuild
// CC0، أسماء فرنسية بإملاء الشركات + عربية). الولاية بمعرفها الرسمي
// 1-58 عند كل الشركات المعروفة، والبلدية بمعرف موحّد تسلسلي واسم
// عربي/فرنسي، واسمها عند كل شركة يُحسم من قائمتها عند الربط/الرفع.
//
// التشغيل:
//   node scripts/build-canonical-zones.mjs <dz-communes.json> <dz-wilayas.json>
// ملفا الجزائر من:
//   https://raw.githubusercontent.com/DZBuild-com/dzship/main/data/communes.json
//   https://raw.githubusercontent.com/DZBuild-com/dzship/main/data/wilayas.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [dzCommunesPath, dzWilayasPath] = process.argv.slice(2);
if (!dzCommunesPath || !dzWilayasPath) {
  throw new Error('usage: build-canonical-zones.mjs <dz-communes.json> <dz-wilayas.json>');
}
const ly = JSON.parse(readFileSync(join(ROOT, 'src/deliveryZones.json'), 'utf8'));
const dzCommunes = JSON.parse(readFileSync(dzCommunesPath, 'utf8'));
const dzWilayas = JSON.parse(readFileSync(dzWilayasPath, 'utf8'));
if (dzCommunes.length !== 1541 || dzWilayas.length !== 58) {
  throw new Error(`DZ dataset mismatch: ${dzWilayas.length} wilayas / ${dzCommunes.length} communes`);
}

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

// شركات الجزائر المعروضة. locationKey يصف كيف تعرّف الشركة المكان
// حرفيًا عند الإنشاء، وهو ما يبحث عنه النظام بالمعرف الموحّد.
const DZ_COMPANIES = [
  { id: 'ecom', name: 'إيكوم ديليفري', latin: 'E-COM DELIVERY', apiStatus: 'connected', api: 'API v2: X-API-Key + X-API-Token، POST /colis، GET /wilayas و/communes و/tarifs', docs: 'https://www.ecom-dz.com/developpement', locationKey: 'id_wilaya رسمي 1-58 + commune باسمها الحرفي في قائمة الشركة', mappingStatus: 'verified-live-list' },
  { id: 'yalidine', name: 'ياليدين', latin: 'YALIDINE', apiStatus: 'account-docs', api: 'REST api.yalidine.app/v1: X-API-ID + X-API-TOKEN من لوحة التاجر، parcels/histories/centers', docs: null, locationKey: 'to_wilaya_name + to_commune_name بإملاء الشركة الفرنسي؛ معرف الولاية رسمي 1-58 في قوائم المرجع', mappingStatus: 'pending-account' },
  { id: 'zrexpress', name: 'زد آر إكسبرس', latin: 'ZR EXPRESS', apiStatus: 'public-docs', api: 'وثائق رسمية docs.zrexpress.app؛ قاعدة https://api.zrexpress.app/api/v1 وX-Api-Key + X-Tenant؛ POST /parcels وPOST /territories/search وأسعار /delivery-pricing/rates', docs: 'https://docs.zrexpress.app', locationKey: 'UUID خاص بـZR للولاية cityTerritoryId وللبلدية districtTerritoryId يُجلب من territories/search؛ الكود الرسمي والاسم للبحث والمطابقة فقط لا للإنشاء مباشرة', mappingStatus: 'pending-account' },
  { id: 'noest', name: 'نوست إكسبرس', latin: 'NOEST EXPRESS', apiStatus: 'account-docs', api: 'Authorization: Bearer API Token + user_guid؛ الإنشاء مسودة حتى valid/order', docs: null, locationKey: 'wilaya رسمية + commune باسم NOEST (مثل Bab Azzouar) وcommune_id إن عُرف؛ محطات stop-desk بأكواد مثل 16A', mappingStatus: 'pending-account' },
  { id: 'maystro', name: 'مايسترو', latin: 'MAYSTRO', apiStatus: 'account-docs', api: 'Authorization: Token من إعدادات المتجر؛ إنشاء/تتبع/إلغاء/webhook', docs: null, locationKey: 'wilaya id رسمي + commune بمعرفها الرقمي الداخلي عند Maystro لا بالاسم', mappingStatus: 'pending-account' },
  { id: 'dhd', name: 'دي إتش دي', latin: 'DHD', apiStatus: 'ecotrack', api: 'منصة Ecotrack: Bearer token على platform.dhd-dz.com، إنشاء يبقى pending حتى التفعيل', docs: null, locationKey: 'wilaya/commune من قوائم Ecotrack عند الشركة؛ الأسعار لكل ولاية', mappingStatus: 'pending-account' },
  { id: 'guepex', name: 'غيبكس', latin: 'GUEPEX', apiStatus: 'account-docs', api: 'نفس منصة Yalidine: X-API-ID + X-API-TOKEN بقاعدة Guepex', docs: null, locationKey: 'مثل Yalidine: اسم ولاية وبلدية بإملاء الشركة، كود رسمي 1-58 مرجعًا', mappingStatus: 'pending-account' },
  { id: 'anderson', name: 'أندرسون', latin: 'ANDERSON', apiStatus: 'ecotrack', api: 'منصة Ecotrack: Bearer token على anderson-ecommerce.ecotrack.dz', docs: null, locationKey: 'wilaya/commune من قوائم Ecotrack عند الشركة', mappingStatus: 'pending-account' },
  { id: 'conexlog', name: 'كونكسلوغ', latin: 'CONEXLOG', apiStatus: 'ecotrack', api: 'منصة Ecotrack: Bearer token على app.conexlog-dz.com', docs: null, locationKey: 'wilaya/commune من قوائم Ecotrack عند الشركة', mappingStatus: 'pending-account' },
  { id: 'ems', name: 'إي إم إس', latin: 'EMS CHAMPION POST', apiStatus: 'unverified-public', api: 'لا وثائق API عامة موثقة وُجدت للربط التجاري؛ تُراجع عند فتح حساب', docs: null, locationKey: 'غير موثق علنًا — لا يُخترع', mappingStatus: 'pending-account' },
  { id: 'leopard', name: 'ليوبارد إكسبرس', latin: 'LEOPARD EXPRESS', apiStatus: 'account-docs', api: 'منصتان بحساب التاجر: Procolis القديمة token + key، والجديدة Clawdya TMS بـ API Key/Secret Key + Tenant ID؛ endpoints الأصلية غير منشورة علنًا', docs: null, locationKey: 'غير موثق علنًا هل الولاية/البلدية UUID كما في ZR على نفس المنصة؛ تُستخرج قوائمها عند ربط الحساب ولا تُخترع', mappingStatus: 'pending-account' },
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

let dzCommuneSeq = 0;
const dzWilayaRows = dzWilayas.map((w) => {
  const communes = dzCommunes.filter((c) => Number(c.wilayaCode) === Number(w.code));
  return {
    canonicalId: Number(w.code),
    code: `DZ-W${String(w.code).padStart(2, '0')}`,
    nameAr: clean(w.nameAr),
    nameFr: clean(w.name),
    aliases: [clean(w.nameAscii)].filter((a) => a && a !== clean(w.name)),
    // كود الولاية الرسمي 1-58 هو نفسه عند كل شركة معروفة تقبل
    // الشحن اليوم؛ ما عدا EMS/Leopard غير الموثقين علنًا فيبقى null.
    companies: Object.fromEntries(DZ_COMPANIES.map((c) => [c.id,
      ['ems', 'leopard'].includes(c.id) ? null : { wilayaId: Number(w.code) }])),
    communes: communes.map((c) => {
      dzCommuneSeq += 1;
      return {
        canonicalId: dzCommuneSeq,
        code: `DZ-C${String(dzCommuneSeq).padStart(4, '0')}`,
        canonicalWilayaId: Number(w.code),
        nameAr: clean(c.nameAr),
        nameFr: clean(c.name),
        aliases: [],
        // اسم البلدية الفرنسي بإملاء شركات التوصيل هو مفتاح المطابقة
        // عند الشركات التي تأخذ الاسم؛ Maystro تأخذ معرفًا رقميًا
        // داخليًا فيبقى communeId null حتى سحب قائمتها بالحساب.
        companies: Object.fromEntries(DZ_COMPANIES.map((co) => [co.id,
          ['ems', 'leopard'].includes(co.id) ? null
            : co.id === 'maystro' ? { communeId: null, communeName: clean(c.name) }
            : { communeName: clean(c.name) }])),
      };
    }),
  };
});
if (dzCommuneSeq !== 1541) throw new Error(`DZ communes sequenced ${dzCommuneSeq}`);

const out = {
  version: 400,
  generatedAt: new Date().toISOString(),
  methodology: {
    canonicalId: 'معرف KORVEX موحّد ثابت للمنطقة والفرعية/الولاية والبلدية؛ الطلبية تُعرّف به، وعند الرفع يُبحث عن معرف/اسم نفس المكان عند شركة الشحن المختارة ولو اختلفت التسمية.',
    intersection: 'التقاطع الأصغر بين قوائم أسعار العميل المتاحة موثقةً: ليبيا اليوم قائمة الفرسان وحدها (133/481) فهي التقاطع؛ قوائم بقية الشركات ليست عامة وتُستخرج عند ربط حساب التاجر، فلا تُخترع مناطقها ولا أسعارها.',
    averageFee: 'متوسط أسعار الشحن لكل فرعية من عينات الشركات الموثقة في feeSamples؛ بعينة واحدة اليوم يساوي السعر الحالي حرفيًا.',
    unknownCompanyMapping: 'null يعني لم تُستخرج قائمة الشركة بعد (تحتاج حسابها)، والرفع إليها يبقى مرفوضًا صراحة حتى الربط والمطابقة، لا تخمين صامت.',
    algeriaWilayas: '58 ولاية يقبلها الشحن اليوم؛ قانون 26-06 جعل التقسيم الرسمي 69 ولاية و1541 بلدية، والشركات لم تقبل أكواد 59-69 بعد (يُعاد التحقق جانفي 2027).',
  },
  sources: [
    { market: 'LY', what: ly.source, extractedAt: ly.extractedAt, zones: lyZones.length, subzones: lySubSeq },
    { market: 'DZ', what: 'DZBuild dzship dataset (CC0): 58 wilayas / 1541 communes، اسم فرنسي بإملاء الشركات + عربي', urls: [
      'https://raw.githubusercontent.com/DZBuild-com/dzship/main/data/communes.json',
      'https://raw.githubusercontent.com/DZBuild-com/dzship/main/data/wilayas.json'] },
  ],
  libya: { currency: 'LYD', companies: LY_COMPANIES, zones: lyZones },
  algeria: { currency: 'DZD', companies: DZ_COMPANIES, wilayas: dzWilayaRows },
};

writeFileSync(join(ROOT, 'src/canonical-zones.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`canonical-zones.json: LY ${lyZones.length} zones/${lySubSeq} subzones, DZ ${dzWilayaRows.length} wilayas/${dzCommuneSeq} communes`);
