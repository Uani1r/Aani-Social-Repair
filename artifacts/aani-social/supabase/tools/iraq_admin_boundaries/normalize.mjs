/**
 * تطبيع الأسماء العربية والإنجليزية لمطابقة حدود OCHA/HDX بالبيانات المرجعية.
 *
 * التطبيع وحده لا يكفي: كل مطابقة تمر عبر match.mjs الذي يفرض التفرد
 * والتبعية للمحافظة الأم ويرفض الالتباس. هذه الدوال تُنتج مفاتيح مقارنة فقط،
 * ولا تُستخدم وحدها لتحديث صف.
 */

const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;

/**
 * تطبيع عربي: إزالة التشكيل والتطويل، وتوحيد الألف (أإآٱ→ا) والياء
 * (ى→ي) والهمزتين (ؤ→و، ئ→ي)، وتوحيد التاء المربوطة في آخر الكلمة
 * (ة→ه) — لا في وسطها، فلا تتغيّر كلمة مثل «كربلاء» ولا «تكريت».
 */
export function normalizeArabic(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(TASHKEEL, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة(?=\s|$)/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * تطبيع إنجليزي: إزالة الحركات اللاتينية، وتوحيد الحالة والواصلات
 * والمسافات، وحذف «ال» التعريف المنقولة (Al-)، وحذف الفاصلة العليا.
 */
export function normalizeEnglish(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[’'`]/g, '')
    .replace(/[‐-‒–—−]/g, '-')
    .replace(/^al[\s-]+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** مفاتيح المقارنة لصف قاعدة بيانات: عربي (أساسي) وإنجليزي (احتياطي). */
export function databaseKeys(row) {
  return {
    arabic: normalizeArabic(row?.name_ar),
    english: normalizeEnglish(row?.name_en),
  };
}

/** مفاتيح المقارنة لمعلم المصدر: الحقول adm1_* أو adm2_*. */
export function featureKeys(properties, level) {
  const prefix = level === 'governorate' ? 'adm1' : 'adm2';
  return {
    arabic: normalizeArabic(properties?.[`${prefix}_name1`]),
    english: normalizeEnglish(properties?.[`${prefix}_name`]),
  };
}

/** هل الاسم هو حلبجة (عربي أو إنجليزي)؟ أساس استثناء حلبجة الإلزامي. */
export function isHalabja(name) {
  const arabic = normalizeArabic(name).replace(/\s+/g, '');
  if (arabic === 'حلبجه' || arabic === 'حلبجة') return true;
  const english = normalizeEnglish(name).replace(/\s+/g, '');
  return english === 'halabja';
}
