/**
 * تقرير التدقيق قبل الاستيراد: ما طابق، وما لم يطابق، وما التبس، وما استُثني.
 *
 * التقرير يُقرأ قبل أي تنفيذ، ويُكتب بصيغتين (JSON للآلة، Markdown للمراجعة)
 * ولا يحتوي أي إحداثيات خام.
 */

function matchedRows(entries, level) {
  return entries
    .filter((entry) => entry.status === 'matched')
    .map((entry) => ({
      level,
      id: entry.row.id,
      nameAr: entry.row.name_ar,
      nameEn: entry.row.name_en,
      governorateId: level === 'district' ? entry.row.governorate_id : null,
      governorateNameAr: level === 'district' ? entry.parent?.nameAr ?? null : null,
      sourceNameAr: entry.nameAr,
      sourceNameEn: entry.nameEn,
      pcode: entry.pcode,
      via: entry.via,
    }));
}

function rejectedRows(entries, status) {
  return entries
    .filter((entry) => entry.status === status)
    .map((entry) => ({
      nameAr: entry.nameAr,
      nameEn: entry.nameEn,
      pcode: entry.pcode,
      reason: entry.reason,
      parent: entry.parent ?? null,
      candidates: (entry.candidates ?? []).map((row) => ({
        id: row?.id ?? null,
        nameAr: row?.name_ar ?? null,
        nameEn: row?.name_en ?? null,
      })),
    }));
}

/** يبني كائن التقرير من نتيجة المطابقة وتدقيق الهندسة. */
export function buildReport({ dataset, result, geometry, database }) {
  const governorates = {
    sourceFeatures: dataset.adm1Features,
    matched: result.updates.governorates,
    rows: matchedRows(result.governorates.matched, 'governorate'),
    unmatched: rejectedRows(result.governorates.unmatched, 'unmatched'),
    ambiguous: rejectedRows(result.governorates.ambiguous, 'ambiguous'),
    excluded: rejectedRows(result.governorates.excluded, 'excluded'),
  };
  const districts = {
    sourceFeatures: dataset.adm2Features,
    matched: result.updates.districts,
    rows: matchedRows(result.districts.matched, 'district'),
    unmatched: rejectedRows(result.districts.unmatched, 'unmatched'),
    ambiguous: rejectedRows(result.districts.ambiguous, 'ambiguous'),
    excluded: rejectedRows(result.districts.excluded, 'excluded'),
  };

  const report = {
    source: {
      dataset: 'OCHA/HDX — Iraq Administrative Boundaries (irq_admin_boundaries.geojson)',
      page: 'https://data.humdata.org/dataset/iraq-admin-level-1-boundaries',
      atlas: 'https://humanitarianatlas.org/iraq/index.html',
      adm1Features: dataset.adm1Features,
      adm2Features: dataset.adm2Features,
      adm3: 'غير مستورد في هذه المهمة',
      files: dataset.files,
    },
    compliance: {
      crs: 'WGS84 / EPSG:4326',
      targetGeometryType: 'MultiPolygon',
      centrePointsUsedAsBoundaries: false,
    },
    database,
    geometry,
    governorates,
    districts,
    updates: result.updates,
    halabja: {
      excluded: true,
      governorateIds: result.halabja.governorateIds,
      districtIds: result.halabja.districtIds,
      subDistrictIds: result.halabja.subDistrictIds,
      policy: 'لا تحديث ولا حذف ولا نقل ولا إعادة تسمية لأي سجل في حلبجة',
    },
    blockers: result.blockers,
    verdict: result.blockers.length === 0 ? 'ready' : 'blocked',
  };
  return report;
}

function row(line) {
  return `| ${line.join(' | ')} |`;
}

/** يُصيّر التقرير Markdown للمراجعة البشرية (بلا إحداثيات). */
export function renderMarkdown(report) {
  const lines = [];
  lines.push('# تقرير استيراد حدود OCHA/HDX — آني');
  lines.push('');
  lines.push(`المصدر: ${report.source.dataset}`);
  lines.push('');
  lines.push(`صفحة المجموعة: ${report.source.page}`);
  lines.push('');
  lines.push(`أطلس OCHA: ${report.source.atlas}`);
  lines.push('');
  lines.push(`نظام الإحداثيات: ${report.compliance.crs} — النوع الهدف: ${report.compliance.targetGeometryType}.`);
  lines.push('');
  lines.push('## الملخص');
  lines.push('');
  lines.push(`- معالم ADM1 في المصدر: ${report.source.adm1Features} — مطابقة: ${report.governorates.matched}.`);
  lines.push(`- معالم ADM2 في المصدر: ${report.source.adm2Features} — مطابقة: ${report.districts.matched}.`);
  lines.push(`- غير مطابقة: ${report.governorates.unmatched.length + report.districts.unmatched.length}.`);
  lines.push(`- ملتبسة: ${report.governorates.ambiguous.length + report.districts.ambiguous.length}.`);
  lines.push(`- مستثناة (حلبجة): ${report.governorates.excluded.length + report.districts.excluded.length}.`);
  lines.push(`- حدود ستُحدَّث فعلاً: ${report.updates.governorates} محافظة و ${report.updates.districts} قضاءً.`);
  lines.push(`- ADM3: ${report.source.adm3}.`);
  lines.push(`- الحكم: ${report.verdict === 'ready' ? 'جاهز للاستيراد' : 'موقوف حتى حل الالتباس'}.`);
  lines.push('');
  lines.push('## حالة قاعدة البيانات وقت التدقيق');
  lines.push('');
  lines.push(`- iq_governorates: ${report.database.governorates}، iq_districts: ${report.database.districts}، iq_sub_districts: ${report.database.subDistricts}.`);
  lines.push('');
  lines.push('## المحافظات المطابقة');
  lines.push('');
  lines.push(row(['الاسم (المصدر)', 'pcode', 'المعرف', 'name_ar في القاعدة', 'المفتاح']));
  lines.push(row(['---', '---', '---', '---', '---']));
  for (const entry of report.governorates.rows) {
    lines.push(row([entry.sourceNameAr, entry.pcode, entry.id, entry.nameAr, entry.via]));
  }
  lines.push('');
  lines.push('## الأقضية المطابقة');
  lines.push('');
  lines.push(row(['الاسم (المصدر)', 'pcode', 'المعرف', 'المحافظة الأم', 'name_ar في القاعدة', 'المفتاح']));
  lines.push(row(['---', '---', '---', '---', '---', '---']));
  for (const entry of report.districts.rows) {
    lines.push(row([entry.sourceNameAr, entry.pcode, entry.id, entry.governorateNameAr, entry.nameAr, entry.via]));
  }

  const sections = [
    ['السجلات غير المطابقة — محافظات', report.governorates.unmatched],
    ['السجلات غير المطابقة — أقضية', report.districts.unmatched],
    ['السجلات الملتبسة — محافظات', report.governorates.ambiguous],
    ['السجلات الملتبسة — أقضية', report.districts.ambiguous],
    ['السجلات المستثناة (حلبجة)', [...report.governorates.excluded, ...report.districts.excluded]],
  ];
  for (const [title, entries] of sections) {
    lines.push('');
    lines.push(`## ${title}`);
    lines.push('');
    if (entries.length === 0) {
      lines.push('لا شيء.');
      continue;
    }
    lines.push(row(['الاسم', 'pcode', 'السبب', 'المحافظة الأم']));
    lines.push(row(['---', '---', '---', '---']));
    for (const entry of entries) {
      const parent = entry.parent?.nameAr ?? entry.parent?.nameEn ?? '—';
      lines.push(row([entry.nameAr || entry.nameEn, entry.pcode || '—', entry.reason ?? '—', parent]));
    }
  }

  lines.push('');
  lines.push('## استثناء حلبجة');
  lines.push('');
  lines.push(`- محافظة: ${report.halabja.governorateIds.join(', ') || 'لا شيء'}.`);
  lines.push(`- أقضية: ${report.halabja.districtIds.join(', ') || 'لا شيء'}.`);
  lines.push(`- نواحٍ: ${report.halabja.subDistrictIds.join(', ') || 'لا شيء'}.`);
  lines.push(`- السياسة: ${report.halabja.policy}.`);
  lines.push('');
  lines.push('## تدقيق الهندسة');
  lines.push('');
  lines.push(`- هندسات مفحوصة: ${report.geometry.checked}، مقبولة: ${report.geometry.accepted}.`);
  lines.push('- كل هندسة Polygon تُحوَّل إلى MultiPolygon دون تغيير إحداثياتها، وSRID 4326، والحلقات مغلقة ومساحاتها غير صفر.');
  if (report.geometry.rejected.length > 0) {
    lines.push('');
    lines.push(row(['الاسم', 'المستوى', 'السبب']));
    lines.push(row(['---', '---', '---']));
    for (const entry of report.geometry.rejected) {
      lines.push(row([entry.name, entry.level, entry.reason]));
    }
  }
  lines.push('');
  lines.push('## ما يحتاج إجراءً يدوياً');
  lines.push('');
  lines.push('- تطبيق ملف import.sql في SQL Editor على Supabase بعد تطبيق 20280106000000 وتثبيت PostGIS.');
  lines.push('- تشغيل الاختبارات على القاعدة الحقيقية بعد التطبيق (انظر README_AR.md).');
  lines.push('');
  return lines.join('\n');
}
