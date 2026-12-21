// ربط أحداث تحديث قوائم المنشورات (الرئيسية/الريلز/الملف الشخصي) — منطق خالص
// قابل للاختبار: الحدث الوحيد الذي يخصّ الملف الشخصي هو aani:repost-changed
// (إعادة نشر من المستخدم نفسه أو حدث Realtime من جدول reposts). الرئيسية
// والريلز لا تستمعان له إطلاقاً، فلا تُعاد جلب قوائمهما ولا يتغيّر ترتيبها.

import { isExplicitRefreshEvent, registerContentRefreshRequest } from './contentRefresh';

export type PostsListQuery = 'feed' | 'reel' | 'profile';

export interface PostsListEventTarget {
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
}

export interface RegisterPostsListEventsOptions {
  query: PostsListQuery;
  refresh: (silent?: boolean, applyMode?: 'initial' | 'background') => Promise<unknown>;
  target?: PostsListEventTarget;
}

export function registerPostsListEvents({
  query,
  refresh,
  target,
}: RegisterPostsListEventsOptions): () => void {
  const eventTarget: PostsListEventTarget | undefined =
    target ??
    (typeof window !== 'undefined'
      ? (window as unknown as PostsListEventTarget)
      : undefined);
  if (!eventTarget) return () => {};

  // aani:post-created: تحديث فوري صامت بعد نجاح النشر.
  const onPostCreated = () => {
    void refresh(true);
  };

  // aani:content-refresh: طلب تحديث صريح من المستخدم (زر التحديث/السحب/إعادة
  // المحاولة). الصريح الذي detail.explicit === true جلب غير صامت وتطبيق فوري
  // للدفعة الجديدة (applyMode = 'initial')؛ وغياب explicit مسار صامت.
  const onContentRefresh = (event: Event) => {
    if (query !== 'feed' && query !== 'reel') return;
    registerContentRefreshRequest(event, refresh(!isExplicitRefreshEvent(event), 'initial'));
  };

  // aani:repost-changed: الملف الشخصي وحده يعيد الجلب الصامت. لا يُضاف
  // المستمع إطلاقاً في الرئيسية أو الريلز (لا يتغير ترتيبهما ولا موضعهما).
  const onRepostChanged = () => {
    if (query !== 'profile') return;
    void refresh(true);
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
    }
  };
}
