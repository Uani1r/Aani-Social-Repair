// ربط أحداث تحديث قوائم المنشورات (الرئيسية/الريلز/الملف الشخصي) — منطق خالص
// قابل للاختبار: الحدث الوحيد الذي يخصّ الملف الشخصي هو aani:repost-changed
// (إعادة نشر من المستخدم نفسه أو حدث Realtime من جدول reposts). الرئيسية
// والريلز لا تستمعان له إطلاقاً، فلا تُعاد جلب قوائمهما ولا يتغيّر ترتيبها.

import { isExplicitRefreshEvent, registerContentRefreshRequest } from './contentRefresh';

export type PostsListQuery = 'feed' | 'reel' | 'profile';

/** نافذة تجميع أحداث aani:repost-changed المتقاربة في الملف الشخصي (المحلي + Realtime). */
export const PROFILE_REPOST_REFRESH_DEBOUNCE_MS = 120;

export interface PostsListEventTarget {
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
}

export interface RegisterPostsListEventsOptions {
  query: PostsListQuery;
  refresh: (silent?: boolean, applyMode?: 'initial' | 'background') => Promise<unknown>;
  target?: PostsListEventTarget;
  setTimer?: (handler: () => void, timeout: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export function registerPostsListEvents({
  query,
  refresh,
  target,
  setTimer: setTimerOption,
  clearTimer: clearTimerOption,
}: RegisterPostsListEventsOptions): () => void {
  const eventTarget: PostsListEventTarget | undefined =
    target ??
    (typeof window !== 'undefined'
      ? (window as unknown as PostsListEventTarget)
      : undefined);
  if (!eventTarget) return () => {};

  const setTimer =
    setTimerOption ??
    ((handler: () => void, timeout: number) =>
      typeof window !== 'undefined'
        ? window.setTimeout(handler, timeout)
        : setTimeout(handler, timeout));
  const clearTimer =
    clearTimerOption ??
    ((handle: unknown) => {
      if (typeof window !== 'undefined') window.clearTimeout(handle as number);
      else clearTimeout(handle as ReturnType<typeof setTimeout>);
    });

  // aani:post-created: تحديث فوري صامت بعد نجاح النشر.
  const onPostCreated = () => {
    void refresh(true);
  };

  // aani:content-refresh: الصريح الذي detail.explicit === true (زر التحديث/السحب/
  // إعادة المحاولة) جلب غير صامت وتطبيق فوري للدفعة الجديدة (applyMode =
  // 'initial'). التحديث غير الصريح أو الخلفي صامت ويحفظ دفعة الريلز معلّقة أثناء
  // المشاهدة (applyMode = 'background') فلا يستبدل ما يراه المستخدم.
  const onContentRefresh = (event: Event) => {
    if (query !== 'feed' && query !== 'reel') return;
    const explicit = isExplicitRefreshEvent(event);
    registerContentRefreshRequest(
      event,
      refresh(!explicit, explicit ? 'initial' : 'background'),
    );
  };

  // aani:repost-changed: الملف الشخصي وحده يعيد الجلب الصامت. لا يُضاف
  // المستمع إطلاقاً في الرئيسية أو الريلز (لا يتغير ترتيبهما ولا موضعهما).
  // إعادة نشر المستخدم نفسه تُطلق الحدث محلياً ثم يصل حدث Realtime للعملية
  // نفسها؛ النافذة تجمّع الحدثين المتقاربين في تحديث واحد، وأول حدث يجدول
  // التحديث فوراً بعد نافذة قصيرة (لا تأخير غير مبرر).
  let repostTimer: unknown = null;
  const onRepostChanged = () => {
    if (query !== 'profile') return;
    if (repostTimer !== null) return;
    repostTimer = setTimer(() => {
      repostTimer = null;
      void refresh(true);
    }, PROFILE_REPOST_REFRESH_DEBOUNCE_MS);
  };

  eventTarget.addEventListener('aani:post-created', onPostCreated);
  eventTarget.addEventListener('aani:content-refresh', onContentRefresh);
  if (query === 'profile') {
    eventTarget.addEventListener('aani:repost-changed', onRepostChanged);
  }

  return () => {
    eventTarget.removeEventListener('aani:post-created', onPostCreated);
    eventTarget.removeEventListener('aani:content-refresh', onContentRefresh);
    if (query === 'profile') {
      eventTarget.removeEventListener('aani:repost-changed', onRepostChanged);
      if (repostTimer !== null) {
        clearTimer(repostTimer);
        repostTimer = null;
      }
    }
  };
}
