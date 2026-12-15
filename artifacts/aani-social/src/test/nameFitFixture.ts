/**
 * حالات اختبار عرض الاسم الكامل (Playwright) — لا شبكة ولا Supabase.
 *
 * تُستورد في الـharness (المتصفح) وفي الاختبار (Node) معاً، فيُقارَن ما يُعرض
 * فعلاً في الصفحة بهذه الحالات نفسها: عربية وإنجليزية ومختلطة وطويلة جداً،
 * وحالة بأقصى طول مسموح للاسم (120 محرفاً) بلا أي مسافة.
 *
 * الاسم يبقى **سطراً واحداً** في كل الحالات: بلا التفاف ولا سطرين ولا قصّ ولا
 * نقاط حذف؛ يأخذ عرض السطر كاملاً عند الحاجة، ثم يصغر خطه إلى أن يتسع كاملاً.
 */

export interface NameFitCase {
  id: string;
  /** الاسم الكامل كما يُعرض (وآخر حالة بلا مسافات: أطول ما يمكن). */
  name: string;
  username: string;
  verified: boolean;
}

/** أقصى طول مسموح للاسم في التطبيق (120 محرفاً) بلا مسافات — أشدّ حالة. */
const MAX_LENGTH_NAME = 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً'
  + 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً';

export const NAME_FIT_CASES: NameFitCase[] = [
  { id: 'short-arabic', name: 'علي', username: 'ali', verified: true },
  {
    id: 'long-arabic',
    name: 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر',
    username: 'abdulrahman_aljabouri',
    verified: true,
  },
  {
    id: 'long-english',
    name: 'Maximilian Alexander Montgomery',
    username: 'maximilian_montgomery',
    verified: false,
  },
  { id: 'mixed', name: 'علي Ali محمد 2000', username: 'ali_2000', verified: true },
  {
    id: 'extreme',
    name: 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً',
    username: 'extreme_long_account_name_2000',
    verified: false,
  },
  {
    id: 'max-length',
    name: MAX_LENGTH_NAME,
    username: 'extreme_long_account_name_2000',
    verified: true,
  },
];

/** المشار إليه في رأس المنشور (اسم ثانٍ طويل بجوار اسم الناشر). */
export const TAGGED_MENTION_NAME = 'مريم عبد الحسين محمد الصالحي الطويلة';
export const TAGGED_MENTION_USERNAME = 'maryam_long_tagged';
