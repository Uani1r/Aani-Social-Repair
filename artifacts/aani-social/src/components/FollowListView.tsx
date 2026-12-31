import { useCallback, useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight } from 'lucide-react';
import { useLocation } from 'wouter';

import Avatar from '@/components/Avatar';
import UserIdentity from '@/components/UserIdentity';
import { ListSkeleton } from '@/components/Skeletons';
import EmptyState from '@/components/EmptyState';
import FollowButton from '@/components/FollowButton';
import { setFollowState } from '@/lib/followState';
import { useOverlayBack } from '@/hooks/useOverlayBack';
import { useModalBodyScrollLock } from '@/hooks/useModalBodyScrollLock';
import { releaseOverlayBackForNavigation, goBackOrPush } from '@/lib/overlayBack';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { subscribeBlockChanged } from '@/lib/blockState';
import { displayName, type Profile } from '@/lib/types';

/**
 * شاشة كاملة بتبويبين: «أتابع» (من يتابعهم صاحب الملف) و«المتابعون» (من يتابعونه)،
 * تفتح على التبويب المطلوب وتنتقل بينهما بسلاسة مع حفظ كل قائمة في الذاكرة.
 * كل الاستعلامات تمر حصراً عبر جدول public.follows.
 *
 * الخصوصية: لا تُستعاد أي قائمة محفوظة ولا تُحمّل أي صفوف قبل أن يؤكد الخادم
 * (aani_is_follow_list_hidden) أن قوائم الحساب المستهدف ظاهرة لهذا المشاهد.
 * أي فشل أو نتيجة غير Boolean = حالة مجهولة = لا عرض.
 */
export type FollowListKind = 'followers' | 'following';

type ListState = Profile[] | null | 'failed';

type SessionCache = {
  lists: Record<FollowListKind, ListState>;
  activeKind: FollowListKind;
  scrollTop: number;
};

const TAB_LABELS: Record<FollowListKind, string> = {
  following: 'أتابع',
  followers: 'المتابعون',
};

const HIDDEN_MESSAGE = 'لا يمكن الوصول إلى متابعين هذا المستخدم';

const EMPTY_LISTS: Record<FollowListKind, ListState> = { followers: null, following: null };

type Visibility =
  | { key: string; status: 'checking' }
  | { key: string; status: 'visible' }
  | { key: string; status: 'hidden' }
  | { key: string; status: 'failed' };

// جلسة القائمة لكل (مشاهد + حساب مستهدف): لا يتسرب كاش مستخدم إلى مستخدم آخر.
const sessionCacheBySession = new Map<string, SessionCache>();

function sessionKeyOf(viewerId: string, targetId: string): string {
  return `${viewerId}:${targetId}`;
}

export default function FollowListView({ kind, targetUserId, currentUserId, onClose, onDismiss, restoreSession = false }: {
  kind: FollowListKind;
  targetUserId: string;
  currentUserId: string;
  onClose: () => void;
  /** يُستدعى قبل الانتقال لملف من القائمة: يغلق الشاشة نظيفة مع الإبقاء على مدخل السجل */
  onDismiss: () => void;
  /** افتح من سياق محفوظ (رجوع من ملف مزار): نفس التبويب والقوائم وموضع التمرير */
  restoreSession?: boolean;
}) {
  const sessionKey = sessionKeyOf(currentUserId, targetUserId);
  const isOwner = Boolean(targetUserId) && targetUserId === currentUserId;
  const cachedForSession = sessionCacheBySession.get(sessionKey);

  const [activeKind, setActiveKind] = useState<FollowListKind>(
    restoreSession ? cachedForSession?.activeKind ?? kind : kind,
  );
  // القوائم مرتبطة بمفتاح الجلسة الذي حُمّلت له: قوائم جلسة أخرى لا تُعرض أبداً.
  const [listsState, setListsState] = useState<{ key: string; lists: Record<FollowListKind, ListState> }>(() => ({
    key: sessionKey,
    lists: restoreSession && cachedForSession ? cachedForSession.lists : EMPTY_LISTS,
  }));
  // حالة إخفاء قوائم الحساب المستهدف مرتبطة بمفتاح (المشاهد + الهدف).
  // لا تُعرض القائمة إلا عندما تكون الحالة 'visible' لنفس المفتاح.
  const [visibility, setVisibility] = useState<Visibility>({ key: sessionKey, status: 'checking' });
  const [verifyNonce, setVerifyNonce] = useState(0);
  // رقم آخر تحقق صادر من هذا المكوّن: استجابة قديمة لا تستبدل نتيجة أحدث.
  const verifySeqRef = useRef(0);
  const [viewerFollowingIds, setViewerFollowingIds] = useState<Set<string>>(new Set());
  const [, navigate] = useLocation();
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const backGestureRef = useRef<{ x: number; y: number } | null>(null);
  const restoredScrollForRef = useRef<string | null>(null);

  const lists = listsState.key === sessionKey ? listsState.lists : EMPTY_LISTS;
  const updateLists = useCallback((updater: (current: Record<FollowListKind, ListState>) => Record<FollowListKind, ListState>) => {
    setListsState(prev => {
      const base = prev.key === sessionKey ? prev.lists : EMPTY_LISTS;
      return { key: sessionKey, lists: updater(base) };
    });
  }, [sessionKey]);

  const visible = visibility.key === sessionKey && visibility.status === 'visible';

  // إعادة ضبط التبويب عند تغيير الجلسة/الحساب المستهدف دون إعادة إنشاء المكوّن.
  useEffect(() => {
    const cached = sessionCacheBySession.get(sessionKey);
    setActiveKind(restoreSession && cached ? cached.activeKind : kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  // التحقق الصارم من الخادم قبل أي تحميل. true = مخفية، false = ظاهرة،
  // أي شيء آخر (null، خطأ، انقطاع، Supabase غير مهيأ) = مجهول (لا عرض).
  // لكل تحقق رقم طلب متزايد: استجابة تحقق قديم لا تغيّر نتيجة جلسة أحدث.
  useEffect(() => {
    let active = true;
    const key = sessionKey;
    const requestId = ++verifySeqRef.current;
    const isCurrent = () => active && verifySeqRef.current === requestId;
    setVisibility({ key, status: 'checking' });
    setListsState(prev => (prev.key === key ? prev : { key, lists: EMPTY_LISTS }));

    // صاحب الحساب يرى قائمتيه دائماً (يطابق سياسة RLS: هو طرف في العلاقة).
    if (isOwner) {
      setVisibility({ key, status: 'visible' });
      return () => { active = false; };
    }
    if (!supabaseConfigured || !targetUserId || !currentUserId) {
      setVisibility({ key, status: 'failed' });
      return () => { active = false; };
    }
    // Promise.resolve يحوّل الاستدعاء إلى Promise حقيقي دائماً، فيبقى .catch
    // متاحاً ومضموناً لتحويل الرفض أو استثناء الشبكة إلى failed.
    void Promise.resolve(supabase.rpc('aani_is_follow_list_hidden', { p_user_id: targetUserId }))
      .then(({ data, error }) => {
        if (!isCurrent()) return;
        if (error || (data !== true && data !== false)) {
          setVisibility({ key, status: 'failed' });
          return;
        }
        if (data === true) {
          setVisibility({ key, status: 'hidden' });
          setListsState({ key, lists: EMPTY_LISTS });
          sessionCacheBySession.delete(key);
          return;
        }
        setVisibility({ key, status: 'visible' });
      })
      .catch(() => {
        // استجابة مرفوضة أو استثناء شبكة: failed قابلة لإعادة المحاولة، ولا
        // تبقى الشاشة عالقة في checking ولا يظهر رفض promise غير مُلتقط.
        if (!isCurrent()) return;
        setVisibility({ key, status: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [sessionKey, isOwner, targetUserId, currentUserId, verifyNonce]);

  // إعادة التحقق عند عودة التطبيق إلى الواجهة والقائمة مفتوحة.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setVerifyNonce(value => value + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // إيماءة السحب للرجوع داخل القائمة: من الحافة اليمنى نحو اليسار →
  // تستهدف سجل الصفحات حصراً فيغلق السجل الكامل الأعلى (هذه الشاشة) ويعود للخلف
  const handleBackTouchStart = (event: ReactTouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    backGestureRef.current = touch.clientX >= window.innerWidth - 56
      ? { x: touch.clientX, y: touch.clientY }
      : null;
  };

  const handleBackTouchEnd = (event: ReactTouchEvent) => {
    const start = backGestureRef.current;
    backGestureRef.current = null;
    if (!start) return;
    const last = event.changedTouches[0];
    if (!last) return;
    const deltaX = last.clientX - start.x;
    const deltaY = last.clientY - start.y;
    if (deltaX <= -70 && Math.abs(deltaX) > Math.abs(deltaY)) goBackOrPush('/profile');
  };

  useOverlayBack(true, onClose, {
    restoreData: { type: 'follow-list', kind, targetUserId },
    replaceHistory: restoreSession,
  });
  useModalBodyScrollLock();

  // استعادة موضع التمرير المحفوظ فقط بعد تأكيد أن القائمة ظاهرة (لا قبل التحقق).
  useEffect(() => {
    if (!restoreSession || !visible) return undefined;
    if (restoredScrollForRef.current === sessionKey) return undefined;
    restoredScrollForRef.current = sessionKey;
    const savedScrollTop = sessionCacheBySession.get(sessionKey)?.scrollTop ?? 0;
    const frame = window.requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedScrollTop;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [restoreSession, visible, sessionKey]);

  // جلب كسول لكل تبويب مع تخزين القائمة في الذاكرة للتنقل السريع بينهما.
  // لا يبدأ الجلب إلا بحالة 'visible' مؤكدة من الخادم لهذه الجلسة.
  useEffect(() => {
    if (!visible) return undefined;
    if (lists[activeKind] !== null) return undefined;
    let active = true;
    void (async () => {
      try {
        if (!supabaseConfigured || !targetUserId) throw new Error('unconfigured');
        const relationColumn = activeKind === 'followers' ? 'follower_id' : 'following_id';
        const ownerColumn = activeKind === 'followers' ? 'following_id' : 'follower_id';

        const { data: relationRows, error: relationError } = await supabase
          .from('follows')
          .select(`${relationColumn}, created_at`)
          .eq(ownerColumn, targetUserId)
          .order('created_at', { ascending: true, nullsFirst: false })
          .limit(1000);
        if (relationError) throw relationError;

        const ids = (relationRows || [])
          .map((row: Record<string, unknown>) => row[relationColumn])
          .filter((id): id is string => typeof id === 'string' && Boolean(id));
        if (ids.length === 0) {
          if (active) updateLists(current => ({ ...current, [activeKind]: [] }));
          return;
        }

        const { data: profileRows, error: profileError } = await supabase
          .from('profiles')
          .select('id, username, full_name, display_name, avatar_url, gender, is_private, is_deactivated, is_verified')
          .in('id', ids)
          .returns<Profile[]>();
        if (profileError) throw profileError;

        const byId = new Map<string, Profile>((profileRows || []).map(profile => [profile.id, profile]));
        if (active) {
          updateLists(current => ({
            ...current,
            [activeKind]: ids.map(id => byId.get(id)).filter((person): person is Profile => Boolean(person)),
          }));
        }
      } catch {
        if (active) updateLists(current => ({ ...current, [activeKind]: 'failed' }));
      }
    })();
    return () => { active = false; };
  }, [activeKind, lists, targetUserId, visible, updateLists]);

  // حالات متابعة المستخدم الحالي (لزر المتابعة/إلغاء المتابعة)
  useEffect(() => {
    setViewerFollowingIds(new Set());
    if (!currentUserId || !supabaseConfigured) return undefined;
    let active = true;
    void supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', currentUserId)
      .limit(2000)
      .then(({ data }) => {
        if (!active) return;
        const followedIds = (data || []).map((row: { following_id: string }) => row.following_id);
        setViewerFollowingIds(new Set(followedIds));
        // زرع حالة المتابعة في المخزن الموحد ليتزامن الزر عبر كل الشاشات
        followedIds.forEach(id => setFollowState(id, { following: true }));
      });
    return () => { active = false; };
  }, [currentUserId]);

  // الحظر يلغي المتابعة في الاتجاهين فوراً: نزيل الحساب من القوائم المفتوحة.
  useEffect(() => subscribeBlockChanged(detail => {
    if (detail.actorId && detail.actorId !== currentUserId) return;
    const isTarget = (person: Profile) => person.id !== detail.targetId;
    const filterList = (items: ListState): ListState => (Array.isArray(items) ? items.filter(isTarget) : items);
    setListsState(current => ({
      ...current,
      lists: {
        followers: filterList(current.lists.followers),
        following: filterList(current.lists.following),
      },
    }));
    sessionCacheBySession.forEach(cache => {
      cache.lists = {
        followers: filterList(cache.lists.followers),
        following: filterList(cache.lists.following),
      };
    });
    setViewerFollowingIds(current => {
      if (!current.has(detail.targetId)) return current;
      const next = new Set(current);
      next.delete(detail.targetId);
      return next;
    });
  }), [currentUserId]);

  const activeList = lists[activeKind];

  // النقر على بطاقة: احفظ سياق القائمة في مدخل السجل الخاص بها، أغلق الشاشة
  // نظيفة (بدون قفل تمرير أو خلفية)، ثم انتقل للملف الشخصي.
  // لا حفظ لأي سياق قبل تأكيد صلاحية عرض القائمة.
  const openProfileFromCard = (personId: string) => {
    if (!visible) return;
    const scrollTop = listScrollRef.current?.scrollTop ?? 0;
    sessionCacheBySession.set(sessionKey, { lists, activeKind, scrollTop });
    try {
      window.history.replaceState(
        { ...window.history.state, aaniOverlayRestore: { type: 'follow-list', kind: activeKind, targetUserId } },
        '',
      );
    } catch {
      /* تجاهل فشل التاريخ */
    }
    releaseOverlayBackForNavigation();
    onDismiss();
    navigate(`/profile/${encodeURIComponent(personId)}`);
  };

  // حفظ موضع التمرير باستمرار في جلسة القائمة، بعد تأكيد الصلاحية فقط.
  const handleListScroll = () => {
    if (!visible) return;
    const cached = sessionCacheBySession.get(sessionKey)
      ?? sessionCacheBySession.set(sessionKey, { lists, activeKind, scrollTop: 0 }).get(sessionKey);
    if (cached) cached.scrollTop = listScrollRef.current?.scrollTop ?? 0;
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1100] flex flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      dir="rtl"
      onTouchStart={handleBackTouchStart}
      onTouchEnd={handleBackTouchEnd}
    >
      <header className="shrink-0 border-b border-white/10 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3 py-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="رجوع"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/10"
          >
            <ArrowRight size={24} />
          </button>
          <h1 className="text-base font-bold">{TAB_LABELS[activeKind]}</h1>
        </div>
        <div className="grid grid-cols-2" role="tablist" aria-label="قوائم المتابعة">
          {(Object.keys(TAB_LABELS) as FollowListKind[]).map(tabKind => {
            const selected = tabKind === activeKind;
            return (
              <button
                key={tabKind}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveKind(tabKind)}
                className={`relative pb-2.5 pt-1 text-center text-sm font-semibold transition ${
                  selected ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {TAB_LABELS[tabKind]}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-6 bottom-0 h-0.5 rounded-full bg-white transition-opacity ${
                    selected ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </header>

      <div ref={listScrollRef} onScroll={handleListScroll} className="min-h-0 flex-1 overflow-y-auto">
        {visibility.key === sessionKey && visibility.status === 'checking' && (
          <ListSkeleton count={6} avatarClass="h-12 w-12" className="px-4 py-2" />
        )}
        {visibility.key === sessionKey && visibility.status === 'hidden' && (
          <div className="flex min-h-64 items-center justify-center px-4 text-center text-zinc-400">
            {HIDDEN_MESSAGE}
          </div>
        )}
        {visibility.key === sessionKey && visibility.status === 'failed' && (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 px-4 text-center text-zinc-400">
            <span>تعذّر التحقق من حالة القوائم.</span>
            <button
              type="button"
              onClick={() => setVerifyNonce(value => value + 1)}
              className="rounded-full border border-white/20 px-4 py-1.5 text-sm text-white transition hover:bg-white/10"
            >
              إعادة المحاولة
            </button>
          </div>
        )}
        {visible && activeList === null && <ListSkeleton count={6} avatarClass="h-12 w-12" className="px-4 py-2" />}
        {visible && activeList === 'failed' && <EmptyState className="min-h-64" />}
        {visible && Array.isArray(activeList) && activeList.length === 0 && <EmptyState className="min-h-64" />}
        {visible && Array.isArray(activeList) && activeList.length > 0 && (
          <ul>
            {activeList.map(person => {
              return (
                // البطاقة كاملة قابلة للنقر: الصورة والاسم واليوزر وأي فراغ ينقل لملف الشخص
                // — النقل يتم دون إغلاق الشاشة حتى يعود المستخدم إليها بالضغط على الرجوع.
                <li
                  key={person.id}
                  onClick={() => openProfileFromCard(person.id)}
                  className="relative flex cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-white/[0.03]"
                >
                  <button
                    type="button"
                    aria-label={`فتح ملف ${displayName(person)}`}
                    className="absolute inset-0 z-0 cursor-pointer"
                  />
                  <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3">
                    <Avatar profile={person} large />
                    <UserIdentity
                      userId={person.id}
                      name={displayName(person)}
                      username={person.username}
                      verified={(person as { is_verified?: boolean }).is_verified === true}
                      className="min-w-0 flex-1"
                      nameClassName="text-sm font-semibold text-white"
                      usernameClassName="text-xs text-zinc-400"
                    />
                  </div>
                  {person.id !== currentUserId && (
                    <FollowButton
                      targetUserId={person.id}
                      currentUserId={currentUserId}
                      isPrivate={person.is_private}
                      initialFollowing={viewerFollowingIds.has(person.id)}
                      className="relative z-10"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}
