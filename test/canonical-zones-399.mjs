// v399 ميلود: سجل مناطق موحّد ليبيا والجزائر بمعرف واحد لكل مكان،
// وخريطة كل شركة توصيل لنفس المكان، ومتوسط سعر الشحن = الحالي.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANONICAL_ZONES, resolveLyCanonical, lyCanonicalFromCompanyPair,
  lyCompanyMapping, lyAverageFee, resolveDzCanonical, dzCompanyCommuneName,
  matchLyCompanyZones, matchDzCompanyCommunes } from '../src/canonical-zones.js';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log('✓', m); n++; };
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
ok(server.includes('version: 399'), 'health v399');

const ly = CANONICAL_ZONES.libya;
ok(ly.zones.length === 133
  && ly.zones.reduce((a, z) => a + z.subzones.length, 0) === 481,
  'ليبيا: تقاطع القوائم المتاحة 133 منطقة / 481 فرعية');
ok(ly.companies.length === 10
  && ly.companies.every((c) => c.api && c.mappingStatus),
  'ليبيا: 10 شركات لكل واحدة حالة API وحالة مطابقة موثقة');
const tripoli = ly.zones[0];
ok(tripoli.canonicalId === 1 && tripoli.name === 'طرابلس'
  && tripoli.companies.forsan.zoneId === 1, 'طرابلس معرف موحّد 1 ومعرف الفرسان 1');
const janzour = tripoli.subzones.find((x) => x.name === 'جنزور');
ok(janzour && janzour.companies.forsan.subzoneId === 11
  && janzour.averageFee === 15 && janzour.currentFee === 15,
  'جنزور تحت طرابلس بمعرف موحّد ومتوسط = الحالي 15');
ok(ly.zones.every((z) => z.subzones.every((x) =>
  x.averageFee === x.currentFee
  && x.feeSamples.length === 1 && x.feeSamples[0].company === 'forsan'
  && x.companies.almayar === null)),
  'كل فرعية: متوسط من عينة موثقة واحدة وبقية الشركات null بلا اختراع');
const byPair = lyCanonicalFromCompanyPair('forsan', 1, 22);
ok(byPair?.zone.name === 'طرابلس' && byPair?.subzone.name === 'طريق المطار',
  'زوج الفرسان 1/22 يرجع للمعرف الموحّد طرابلس/طريق المطار');
ok(resolveLyCanonical({ zoneName: 'طرابلس', subzoneName: 'جنزور' })
  ?.subzone.canonicalId === janzour.canonicalId, 'حسم ليبي بالأسماء');
ok(resolveLyCanonical({ subzoneName: 'طريق المطار' }) === null,
  'فرعية مكررة الاسم بلا منطقة لا تُخمَّن');
ok(lyCompanyMapping('forsan', janzour.canonicalId)?.subzoneId === 11
  && lyCompanyMapping('almayar', janzour.canonicalId) === null
  && lyAverageFee(janzour.canonicalId) === 15,
  'مقابل المعرف الموحّد عند الفرسان موجود وعند غير المستخرجة null');
const matched = matchLyCompanyZones([{ id: 900, name: 'طرابلس', subzones: [
  { id: 901, name: 'جنزور', fee: 20 }, { id: 902, name: 'مكان مخترع', fee: 1 }] }]);
ok(matched.matched.length === 1
  && matched.matched[0].canonicalSubzoneId === janzour.canonicalId
  && matched.unmatched.length === 1,
  'قائمة شركة جديدة تُطابَق بالمعرف الموحّد والمجهول للمراجعة');

const dz = CANONICAL_ZONES.algeria;
ok(dz.wilayas.length === 58
  && dz.wilayas.reduce((a, w) => a + w.communes.length, 0) === 1541,
  'الجزائر: 58 ولاية شحن / 1541 بلدية');
ok(dz.companies.length === 11
  && dz.companies.every((c) => c.api && c.locationKey && c.mappingStatus),
  'الجزائر: 11 شركة لكل واحدة API ومفتاح تعريف المكان حرفيًا');
const khemis = resolveDzCanonical({ wilaya: 'عين الدفلى', commune: 'خميس مليانة' });
ok(khemis?.wilaya.canonicalId === 44 && khemis?.commune.nameFr === 'Khemis-Miliana',
  'خميس مليانة عربيًا تُحسم لمعرف موحّد واسم فرنسي');
ok(resolveDzCanonical({ wilaya: 'Ain Defla', commune: 'Khemis Miliana' })
  ?.commune.canonicalId === khemis.commune.canonicalId,
  'نفس البلدية فرنسيًا بمسافة لا شرطة = نفس المعرف الموحّد');
ok(dzCompanyCommuneName(khemis.commune.canonicalId,
  [{ commune: 'Khemis Miliana' }, { commune: 'Miliana' }]) === 'Khemis Miliana',
  'اسم البلدية الحرفي في قائمة الشركة يُرسل كما هو عندها');
const bab = resolveDzCanonical({ wilaya: 16, commune: 'باب الزوار' });
ok(bab && dzCompanyCommuneName(bab.commune.canonicalId,
  [{ commune: 'Bab Azzouar' }, { commune: 'Bab Ezzouar' }]) === 'Bab Ezzouar',
  'الإملاء المطابق حرفيًا في قائمة الشركة يفوز على القريب');
ok(bab && dzCompanyCommuneName(bab.commune.canonicalId,
  [{ commune: 'Bab Azzouar' }]) === 'Bab Azzouar',
  'إملاء NOEST المختلف وحيدًا في القائمة يُطابَق بالمعرف الموحّد');
const dzMatched = matchDzCompanyCommunes(44,
  [{ id: 777, commune: 'Khemis Miliana' }, { id: 778, commune: 'Nowhere' }]);
ok(dzMatched.matched.length === 1
  && dzMatched.matched[0].canonicalCommuneId === khemis.commune.canonicalId
  && dzMatched.unmatched.length === 1,
  'بلديات شركة جزائرية جديدة تُطابَق بالمعرف الموحّد');
ok(server.includes('canonical_zone_id') && server.includes('backfillCanonicalOrderIds')
  && server.includes('/api/delivery/canonical-zones')
  && server.includes('dzCompanyCommuneName(dzCanonical.commune.canonicalId'),
  'الخادم يخزن المعرف الموحّد ويعبّئ القديم ويحسم رفع الجزائر به');
console.log(`canonical-zones-399: ${n}/${n}`);
