// سجل المناطق الموحّد v399: معرف واحد داخل KORVEX لكل منطقة وفرعية
// (ليبيا) وولاية وبلدية (الجزائر)، وخريطة كل شركة توصيل لنفس المكان
// بمعرفها/اسمها عندها. عند الرفع تُحسم الطلبية بالمعرف الموحّد أولًا
// ثم يُبحث عن مقابلها عند الشركة المختارة، فاختلاف التسمية بين
// الشركات لا يكسر الرفع. ما لم تُستخرج قائمته بعد (null) لا يُخمَّن.
import canonical from './canonical-zones.json' with { type: 'json' };

export const CANONICAL_ZONES = canonical;

// تطبيع اسم مكان للمطابقة: عربي (همزات/تاء مربوطة/تشكيل) وفرنسي
// (accents وشرطات وفواصل)، فـ«خميس مليانة» = Khemis-Miliana بعد
// المرور بالسجل، و«Bab Ezzouar» = «Bab Azzouar» لا تُطابَق إلا إن
// كانت وحيدة داخل الولاية (انظر resolveDzCommune).
export function normalizePlaceName(value) {
  return String(value || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[ً-ٰٟ]/g, '').replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim()
    .replace(/^ال(?=[؀-ۿ]{2,})/, '').replace(/\s+/g, ' ');
}

const lyZoneByCanonical = new Map();
const lySubByCanonical = new Map();
const lyByCompanyPair = new Map();
for (const zone of canonical.libya.zones) {
  lyZoneByCanonical.set(zone.canonicalId, zone);
  for (const sub of zone.subzones) {
    lySubByCanonical.set(sub.canonicalId, { zone, subzone: sub });
    for (const [company, m] of Object.entries(sub.companies)) {
      if (m?.zoneId && m?.subzoneId) {
        lyByCompanyPair.set(`${company}:${m.zoneId}/${m.subzoneId}`, { zone, subzone: sub });
      }
    }
  }
}

export function lyCanonicalById(canonicalZoneId, canonicalSubzoneId) {
  const hit = lySubByCanonical.get(Number(canonicalSubzoneId));
  if (!hit) return null;
  if (canonicalZoneId && hit.zone.canonicalId !== Number(canonicalZoneId)) return null;
  return hit;
}

// من معرفات شركة (اليوم الفرسان zone_id/subzone_id على الطلبية) إلى
// المعرف الموحّد، حتى تُعرّف الطلبية القديمة بلا أي نقل بيانات.
export function lyCanonicalFromCompanyPair(company, zoneId, subzoneId) {
  return lyByCompanyPair.get(`${company}:${Number(zoneId)}/${Number(subzoneId)}`) || null;
}

// حسم ليبي بالأسماء المعروضة/المختارة مع الأسماء البديلة في السجل:
// منطقة وفرعية معًا أولًا، وفرعية وحيدة الاسم في السجل كله أخيرًا
// (لا تخمين عند التكرار مثل طريق المطار في طرابلس وضواحيها).
export function resolveLyCanonical({ zoneName, subzoneName } = {}) {
  const zKey = normalizePlaceName(zoneName);
  const sKey = normalizePlaceName(subzoneName);
  if (sKey && zKey) {
    for (const zone of canonical.libya.zones) {
      const zoneKeys = [zone.name, ...(zone.aliases || [])].map(normalizePlaceName);
      if (zKey && !zoneKeys.includes(zKey)) continue;
      const sub = zone.subzones.find((x) =>
        [x.name, ...(x.aliases || [])].map(normalizePlaceName).includes(sKey));
      if (sub) return { zone, subzone: sub };
    }
  }
  if (sKey && !zKey) {
      const matches = [];
      for (const zone of canonical.libya.zones) {
        for (const sub of zone.subzones) {
          if ([sub.name, ...(sub.aliases || [])].map(normalizePlaceName).includes(sKey)) {
            matches.push({ zone, subzone: sub });
          }
        }
      }
      if (matches.length === 1) return matches[0];
  }
  return null;
}

// مقابل المعرف الموحّد عند شركة ليبية: {zoneId, subzoneId, name, fee}
// أو null إن لم تُستخرج قائمة الشركة بعد — عندها الرفع إليها مرفوض
// صراحة حتى ربط حسابها ومطابقة قائمتها، لا إرسال معرف شركة أخرى.
export function lyCompanyMapping(company, canonicalSubzoneId) {
  const hit = lySubByCanonical.get(Number(canonicalSubzoneId));
  if (!hit) return null;
  return hit.subzone.companies?.[company] || null;
}

export function lyAverageFee(canonicalSubzoneId) {
  const hit = lySubByCanonical.get(Number(canonicalSubzoneId));
  return hit ? Number(hit.subzone.averageFee) : null;
}

const dzWilayaByCanonical = new Map();
const dzCommuneByCanonical = new Map();
for (const wilaya of canonical.algeria.wilayas) {
  dzWilayaByCanonical.set(wilaya.canonicalId, wilaya);
  for (const commune of wilaya.communes) {
    dzCommuneByCanonical.set(commune.canonicalId, { wilaya, commune });
  }
}

export function dzCanonicalById(canonicalWilayaId, canonicalCommuneId) {
  const hit = dzCommuneByCanonical.get(Number(canonicalCommuneId));
  if (!hit) return null;
  if (canonicalWilayaId && hit.wilaya.canonicalId !== Number(canonicalWilayaId)) return null;
  return hit;
}

// حسم الولاية بالمعرف الموحّد: رقم رسمي، أو اسم عربي، أو فرنسي.
export function resolveDzWilaya(value) {
  const raw = String(value || '').trim();
  if (/^\d{1,2}$/.test(raw)) return dzWilayaByCanonical.get(Number(raw)) || null;
  const key = normalizePlaceName(raw);
  if (!key) return null;
  for (const wilaya of canonical.algeria.wilayas) {
    const keys = [wilaya.nameAr, wilaya.nameFr, ...(wilaya.aliases || [])]
      .map(normalizePlaceName);
    if (keys.includes(key)) return wilaya;
  }
  return null;
}

// حسم البلدية داخل ولايتها بالاسم العربي أو الفرنسي أو بديل مسجل.
// اختلاف إملاء حرف واحد (Bab Ezzouar عند NOEST: Bab Azzouar) يُقبل
// فقط إن كان المرشح وحيدًا داخل الولاية بمسافة تحرير 1، فلا تُرسل
// بلدية خاطئة صامتًا أبدًا.
function editDistance1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
export function resolveDzCommune(wilaya, value) {
  if (!wilaya) return null;
  const key = normalizePlaceName(value);
  if (!key) return null;
  for (const commune of wilaya.communes) {
    const keys = [commune.nameAr, commune.nameFr, ...(commune.aliases || [])]
      .map(normalizePlaceName);
    if (keys.includes(key)) return commune;
  }
  const near = wilaya.communes.filter((commune) =>
    [commune.nameAr, commune.nameFr, ...(commune.aliases || [])]
      .map(normalizePlaceName).some((k) => k.length >= 5 && editDistance1(k, key)));
  return near.length === 1 ? near[0] : null;
}

export function resolveDzCanonical({ wilaya, commune } = {}) {
  const w = resolveDzWilaya(wilaya);
  if (!w) return null;
  const c = resolveDzCommune(w, commune);
  return c ? { wilaya: w, commune: c } : null;
}

// اسم البلدية الحرفي في قائمة شركة جزائرية حية (GET communes عند
// E-com مثلًا): تُطابَق قائمة الشركة بالمعرف الموحّد عبر الاسم
// العربي/الفرنسي/البدائل، فيُرسل اسم الشركة نفسه لا اسم الزبون.
export function dzCompanyCommuneName(canonicalCommuneId, companyCommunes = []) {
  const hit = dzCommuneByCanonical.get(Number(canonicalCommuneId));
  if (!hit) return '';
  const keys = new Set([hit.commune.nameAr, hit.commune.nameFr,
    ...(hit.commune.aliases || [])].map(normalizePlaceName));
  for (const c of companyCommunes || []) {
    const name = String(c?.commune || c?.nom || c?.libelle || c?.name || '').trim();
    if (name && keys.has(normalizePlaceName(name))) return name;
  }
  // إملاء الشركة قد يختلف بحرف (Bab Azzouar): وحيد داخل القائمة فقط.
  const near = (companyCommunes || []).map((c) =>
    String(c?.commune || c?.nom || c?.libelle || c?.name || '').trim())
    .filter((name) => name && [...keys].some((k) =>
      k.length >= 5 && editDistance1(k, normalizePlaceName(name))));
  return near.length === 1 ? near[0] : '';
}

export function dzCompanyMapping(company, canonicalCommuneId) {
  const hit = dzCommuneByCanonical.get(Number(canonicalCommuneId));
  if (!hit) return null;
  return hit.commune.companies?.[company] || null;
}

// مطابقة قائمة مناطق شركة جديدة بالسجل الموحّد عند ربطها: كل منطقة/
// فرعية عندها تُحسم بالاسم (وبدائله) إلى معرف موحّد، وما لم يُحسم
// يرجع في unmatched لمراجعته يدويًا بدل ربطه خاطئًا. هذه هي خطوة
// استخراج مناطق كل شركة عند توفر حسابها وقائمتها.
export function matchLyCompanyZones(companyZones = []) {
  const matched = []; const unmatched = [];
  for (const z of companyZones || []) {
    for (const s of z.subzones || z.children || []) {
      const hit = resolveLyCanonical({ zoneName: z.name, subzoneName: s.name })
        || resolveLyCanonical({ subzoneName: s.name });
      if (hit) {
        matched.push({ canonicalZoneId: hit.zone.canonicalId,
          canonicalSubzoneId: hit.subzone.canonicalId,
          companyZoneId: z.id ?? null, companySubzoneId: s.id ?? null,
          companyZoneName: z.name || '', companySubzoneName: s.name || '',
          fee: s.fee ?? null });
      } else {
        unmatched.push({ companyZoneName: z.name || '', companySubzoneName: s.name || '' });
      }
    }
  }
  return { matched, unmatched };
}

export function matchDzCompanyCommunes(wilayaId, companyCommunes = []) {
  const wilaya = dzWilayaByCanonical.get(Number(wilayaId));
  const matched = []; const unmatched = [];
  for (const c of companyCommunes || []) {
    const name = String(c?.commune || c?.nom || c?.libelle || c?.name || '').trim();
    const commune = wilaya ? resolveDzCommune(wilaya, name) : null;
    if (commune) {
      matched.push({ canonicalWilayaId: wilaya.canonicalId,
        canonicalCommuneId: commune.canonicalId,
        companyCommuneId: c?.id ?? null, companyCommuneName: name });
    } else unmatched.push({ companyCommuneName: name });
  }
  return { matched, unmatched };
}
