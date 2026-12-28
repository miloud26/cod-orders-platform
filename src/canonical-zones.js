// سجل المناطق الموحّد v399 (ليبيا فقط منذ v404): معرف واحد داخل
// KORVEX لكل منطقة وفرعية، وخريطة كل شركة توصيل لنفس المكان
// بمعرفها/اسمها عندها. عند الرفع تُحسم الطلبية بالمعرف الموحّد أولًا
// ثم يُبحث عن مقابلها عند الشركة المختارة، فاختلاف التسمية بين
// الشركات لا يكسر الرفع. ما لم تُستخرج قائمته بعد (null) لا يُخمَّن.
import canonical from './canonical-zones.json' with { type: 'json' };

export const CANONICAL_ZONES = canonical;

// تطبيع اسم مكان للمطابقة: عربي (همزات/تاء مربوطة/تشكيل) وفرنسي
// (accents وشرطات وفواصل).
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

