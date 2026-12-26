/**
 * الجزء النقي من اقتراحات المستخدمين: الأنواع والدوال بلا أي استيراد للشبكة.
 * يستهلكه userSuggestions.ts في التطبيق، وتختبره userSuggestions.test.ts
 * مباشرة بلا عميل Supabase.
 */

export type UserSuggestion = {
  id: string;
  username: string;
  full_name: string;
  display_name: string;
  avatar_url: string | null;
  is_verified: boolean;
  is_private: boolean;
  follows_me: boolean;
  mutual_count: number;
  reason:
    | 'mutual'
    | 'follower_connection'
    | 'discovery';
  reason_name: string | null;
};

export type SuggestionReason = UserSuggestion['reason'];

/** حجم صفحة الاقتراحات المستقل عن صفحات الإشعارات. */
export const SUGGESTIONS_PAGE_SIZE = 20;

/** اسم دالة القاعدة الواحدة المستخدمة للاقتراحات. */
export const USER_SUGGESTIONS_RPC = 'aani_get_user_suggestions';

const REASON_LABELS: Record<SuggestionReason, string> = {
  mutual: 'لديكم أصدقاء مشتركون',
  follower_connection: 'يتابعه شخص من دائرتك',
  discovery: 'حساب مقترح لك',
};

/** نص سبب الاقتراح: نص القاعدة إن ورد، وإلا التسمية الثابتة المحلية. */
export function suggestionReasonLabel(suggestion: Pick<UserSuggestion, 'reason' | 'reason_name'>): string {
  const fromServer = typeof suggestion.reason_name === 'string' ? suggestion.reason_name.trim() : '';
  if (fromServer) return fromServer;
  return REASON_LABELS[suggestion.reason] ?? REASON_LABELS.discovery;
}

/**
 * بذرة جلسة اقتراحات جديدة: عشوائية زمنية قصيرة، تُثبَّت لكل صفحات الجلسة
 * (ثبات الصفحات وخلط Discovery مبنيان عليها في القاعدة).
 */
export function createSuggestionSeed(now: number = Date.now()): string {
  const time = Math.max(0, Math.trunc(now)).toString(36);
  const random = Math.random().toString(36).slice(2, 10);
  return `${time}-${random}`;
}

/** دمج صفحات الاقتراحات بلا تكرار للمعرّف نفسه (يحافظ على ترتيب الخادم). */
export function mergeSuggestionPages(
  current: UserSuggestion[],
  incoming: UserSuggestion[],
): UserSuggestion[] {
  const seen = new Set(current.map(item => item.id));
  const merged = [...current];
  for (const item of incoming) {
    if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

/** إخفاء المتخطّى والمتابَع في هذه الجلسة من القائمة المعروضة. */
export function filterDismissedSuggestions(
  suggestions: UserSuggestion[],
  dismissedIds: ReadonlySet<string>,
): UserSuggestion[] {
  if (dismissedIds.size === 0) return suggestions;
  return suggestions.filter(suggestion => !dismissedIds.has(suggestion.id));
}

/**
 * هل صار هذا الحساب «مُنجَزاً» لجلسة الاقتراحات؟
 * المتابعة المؤكدة تُزيله، وطلب المتابعة المرسل لحساب خاص يُزيله أيضاً
 * (الطلب ليس متابعة مؤكدة، لكن البطاقة لم تعد مفيدة بعد إرساله).
 */
export function isSuggestionResolved(follow: { following: boolean; requestSent: boolean }): boolean {
  return follow.following || follow.requestSent;
}

/**
 * بطاقة طلب اقتراحات: رقم الجلسة ورقم الطلب اللذان بدأ بهما الجلب.
 * الجلسة تتغير عند فتح الشاشة من جديد، والطلب يتغير مع كل جلب.
 */
export type SuggestionsRequestTicket = {
  session: number;
  request: number;
};

/**
 * هل ما زال هذا الطلب صاحب الحق في تعديل الحالة؟
 * لا: طلب قديم انتهى بعد فتح جلسة جديدة أو بعد بدء طلب أحدث.
 */
export function isSuggestionsRequestCurrent(
  ticket: SuggestionsRequestTicket,
  current: SuggestionsRequestTicket,
): boolean {
  return ticket.session === current.session && ticket.request === current.request;
}
