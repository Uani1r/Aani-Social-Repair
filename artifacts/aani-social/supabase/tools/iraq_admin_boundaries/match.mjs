/**
 * مطابقة معالم OCHA/HDX بسجلات iq_governorates و iq_districts.
 *
 * قواعد صارمة (لا تخمين):
 *   - المحافظة تُطابق باسمها العربي المطبَّع، والإنجليزي احتياطي فقط.
 *   - القضاء يُطابق داخل **محافظته الأم** المطابقة وحدها.
 *   - سجل قاعدة بيانات واحد لا يُطابق أكثر من معلم مصدر، والعكس.
 *   - أي التباس (أكثر من مرشح أو أكثر من مطابقة) يُصنَّف ambiguous ويُستبعد.
 *   - لا تشابه نصي ولا مسافة تحرير: التطابق تام بعد التطبيع.
 *   - حلبجة مستثناة دائماً: لا تُطابق ولا تُحدَّث ولا تُمس (بلدية ومحافظة).
 */

import { databaseKeys, featureKeys, isHalabja } from './normalize.mjs';

export class MatchError extends Error {}

/** يجمع سجلات حلبجة (محافظة وأقضية ونواحٍ) لاستثنائها من أي تحديث. */
export function collectHalabja({ governorates, districts, subDistricts }) {
  const governorateRows = governorates ?? [];
  const districtRows = districts ?? [];
  const subDistrictRows = subDistricts ?? [];
  const governorateIds = governorateRows
    .filter((row) => row.code === 'HA' || isHalabja(row.name_ar) || isHalabja(row.name_en))
    .map((row) => row.id);
  const governorateIdSet = new Set(governorateIds);
  const districtIds = districtRows
    .filter((row) => governorateIdSet.has(row.governorate_id) || isHalabja(row.name_ar) || isHalabja(row.name_en))
    .map((row) => row.id);
  const districtIdSet = new Set(districtIds);
  const subDistrictIds = subDistrictRows
    .filter((row) => districtIdSet.has(row.district_id))
    .map((row) => row.id);
  return {
    governorateIds: [...governorateIdSet],
    districtIds: [...districtIdSet],
    subDistrictIds,
  };
}

function indexRows(rows) {
  const arabic = new Map();
  const english = new Map();
  for (const row of rows) {
    const keys = databaseKeys(row);
    if (keys.arabic) push(arabic, keys.arabic, row);
    if (keys.english) push(english, keys.english, row);
  }
  return { arabic, english };
}

function push(map, key, value) {
  const current = map.get(key);
  if (current) current.push(value);
  else map.set(key, [value]);
}

/** يطابق معلماً واحداً ضمن قائمة مرشحين محددة سلفاً (المستوى والوالد). */
function matchOne(feature, candidates, level) {
  const keys = featureKeys(feature.properties, level);
  const arabic = keys.arabic
    ? candidates.filter((row) => databaseKeys(row).arabic === keys.arabic)
    : [];
  if (arabic.length === 1) return { status: 'matched', row: arabic[0], via: 'arabic' };
  if (arabic.length > 1) return { status: 'ambiguous', reason: 'name-ambiguous', candidates: arabic };

  const english = keys.english
    ? candidates.filter((row) => databaseKeys(row).english === keys.english)
    : [];
  if (english.length === 1) return { status: 'matched', row: english[0], via: 'english' };
  if (english.length > 1) return { status: 'ambiguous', reason: 'name-ambiguous', candidates: english };

  return { status: 'unmatched', reason: 'no-name-match' };
}

function describeFeature(feature, level) {
  const keys = featureKeys(feature.properties, level);
  return {
    nameAr: String(feature.properties?.[level === 'governorate' ? 'adm1_name1' : 'adm2_name1'] ?? ''),
    nameEn: String(feature.properties?.[level === 'governorate' ? 'adm1_name' : 'adm2_name'] ?? ''),
    pcode: String(feature.properties?.[level === 'governorate' ? 'adm1_pcode' : 'adm2_pcode'] ?? ''),
    keys,
  };
}

/** يمنع تكرار مطابقة السجل نفسه بين أكثر من معلم (والعكس). */
function resolveCollisions(entries) {
  const byRow = new Map();
  for (const entry of entries) {
    if (entry.status !== 'matched') continue;
    push(byRow, entry.row.id, entry);
  }
  for (const [, matched] of byRow) {
    if (matched.length < 2) continue;
    for (const entry of matched) {
      entry.status = 'ambiguous';
      entry.reason = 'row-matched-twice';
      entry.candidates = matched.map((item) => item.row);
      delete entry.row;
      delete entry.via;
    }
  }
  const features = new Map();
  for (const entry of entries) {
    if (entry.status !== 'matched') continue;
    push(features, entry.featureIndex, entry);
  }
  for (const [, matched] of features) {
    if (matched.length < 2) continue;
    for (const entry of matched) {
      entry.status = 'ambiguous';
      entry.reason = 'feature-matched-twice';
      delete entry.row;
      delete entry.via;
    }
  }
}

function publicRow(row) {
  return row
    ? { id: row.id, name_ar: row.name_ar, name_en: row.name_en, governorate_id: row.governorate_id ?? null }
    : null;
}

function publicEntry(entry) {
  return {
    ...describeFeature(entry.feature, entry.level),
    featureIndex: entry.featureIndex,
    status: entry.status,
    reason: entry.reason ?? null,
    via: entry.via ?? null,
    row: publicRow(entry.row),
    candidates: entry.candidates ? entry.candidates.map(publicRow) : [],
    parent: entry.parent ?? null,
  };
}

/**
 * يطابق المحافظات ثم الأقضية. يعيد قوائم matched/unmatched/ambiguous/excluded
 * مع أعداد التحديثات الفعلية، ويؤكد عدم لمس حلبجة.
 */
export function matchBoundaries(input) {
  const halabja = collectHalabja(input);
  const halabjaGovernorates = new Set(halabja.governorateIds);
  const halabjaDistricts = new Set(halabja.districtIds);

  const governorates = (input.governorates ?? []).filter((row) => !halabjaGovernorates.has(row.id));
  const districts = (input.districts ?? []).filter(
    (row) => !halabjaDistricts.has(row.id) && !halabjaGovernorates.has(row.governorate_id),
  );

  const governorateEntries = (input.governorateFeatures ?? []).map((feature, index) => {
    const base = { feature, featureIndex: index, level: 'governorate', parent: null };
    if (isHalabja(feature.properties?.adm1_name1) || isHalabja(feature.properties?.adm1_name)) {
      return { ...base, status: 'excluded', reason: 'halabja-excluded' };
    }
    return { ...base, ...matchOne(feature, governorates, 'governorate') };
  });
  resolveCollisions(governorateEntries);

  const matchedGovernorates = governorateEntries
    .filter((entry) => entry.status === 'matched')
    .map((entry) => ({ entry, row: entry.row }));

  const districtEntries = (input.districtFeatures ?? []).map((feature, index) => {
    const base = { feature, featureIndex: index, level: 'district', parent: null };
    if (isHalabja(feature.properties?.adm2_name1) || isHalabja(feature.properties?.adm2_name)) {
      return { ...base, status: 'excluded', reason: 'halabja-excluded' };
    }
    const parentName = {
      arabic: feature.properties?.adm1_name1,
      english: feature.properties?.adm1_name,
    };
    const parent = matchedGovernorates.find(({ entry }) => {
      const sourceKeys = featureKeys({ adm1_name1: parentName.arabic, adm1_name: parentName.english }, 'governorate');
      const rowKeys = databaseKeys(entry.row);
      return (sourceKeys.arabic && sourceKeys.arabic === rowKeys.arabic)
        || (sourceKeys.english && sourceKeys.english === rowKeys.english);
    });
    if (!parent) {
      return {
        ...base,
        status: 'unmatched',
        reason: 'parent-unmatched',
        parent: { nameAr: parentName.arabic ?? '', nameEn: parentName.english ?? '', pcode: feature.properties?.adm1_pcode ?? '' },
      };
    }
    const candidates = districts.filter((row) => row.governorate_id === parent.row.id);
    return {
      ...base,
      parent: { id: parent.row.id, nameAr: parent.row.name_ar, nameEn: parent.row.name_en },
      ...matchOne(feature, candidates, 'district'),
    };
  });
  resolveCollisions(districtEntries);

  const summarize = (entries) => ({
    matched: entries.filter((entry) => entry.status === 'matched').map(publicEntry),
    unmatched: entries.filter((entry) => entry.status === 'unmatched').map(publicEntry),
    ambiguous: entries.filter((entry) => entry.status === 'ambiguous').map(publicEntry),
    excluded: entries.filter((entry) => entry.status === 'excluded').map(publicEntry),
  });

  const governorateResult = summarize(governorateEntries);
  const districtResult = summarize(districtEntries);

  return {
    governorates: governorateResult,
    districts: districtResult,
    updates: {
      governorates: governorateResult.matched.length,
      districts: districtResult.matched.length,
    },
    halabja,
    blockers: buildBlockers(governorateResult, districtResult),
  };
}

function buildBlockers(governorates, districts) {
  const blockers = [];
  for (const entry of [...governorates.ambiguous, ...districts.ambiguous]) {
    blockers.push({
      level: entry.level,
      nameAr: entry.nameAr,
      reason: entry.reason,
      rows: (entry.candidates ?? []).map((row) => row?.id).filter(Boolean),
    });
  }
  return blockers;
}
