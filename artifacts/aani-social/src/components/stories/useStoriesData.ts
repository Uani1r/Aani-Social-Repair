import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import { registerContentRefreshRequest } from '@/lib/contentRefresh';
import { registerRealtimeReconnect } from '@/lib/realtimeReconnect';
import { BLOCK_CHANGED_EVENT, type BlockChangedDetail } from '@/lib/blockState';
import { fetchViewerStories, STORY_COLUMNS } from './storiesData';
import {
  normalizeStoryAuthor,
  normalizeStoryRow,
  type StoriesByUser,
  type StoryAuthor,
  type StoryRow,
} from './types';

interface UseStoriesDataOptions {
  userId: string;
  pendingProfileStoryOwnerId: string | null;
  pendingStoryId: string | null;
  /** قصص محمّلة مسبقاً لكل حساب: تُفتح منها قصص الملف الشخصي فوراً بلا شبكة. */
  groupedStories: StoriesByUser;
  onProfileStoryHandled: () => void;
  setGroupedStories: Dispatch<SetStateAction<StoriesByUser>>;
  setArchiveStories: Dispatch<SetStateAction<StoryRow[]>>;
  setArchiveLoading: Dispatch<SetStateAction<boolean>>;
  setProfileStoryOwnerId: Dispatch<SetStateAction<string | null>>;
  setProfilePreviewStories: Dispatch<SetStateAction<StoryRow[]>>;
  setActiveUserGroup: Dispatch<SetStateAction<string | null>>;
  setActiveStoryIndex: Dispatch<SetStateAction<number>>;
  setProgress: Dispatch<SetStateAction<number>>;
  setCurrentTimeSec: Dispatch<SetStateAction<number>>;
}

// أعمدة محددة بدل select('*') لتقليل حجم بيانات Supabase المنقولة —
// تُغطي كل ما يستهلكه normalizeStoryRow + تضمين رابط صوت القصة.
// (مشتركة مع storiesData لاستخدامها في مسار فتح قصص الملف الشخصي)
// فشل بسبب أعمدة/تضمين غير مطبق (ترحيل مفقود) — اجلب بلا تضمين الصوت
// (أي خطأ في الاستعلام الأول يعيد المحاولة بلا تضمين في storiesData)

// قصص محمّلة مسبقاً لحساب: النشطة فقط، بنفس ترتيب العارض تماماً (الأقدم أولاً
// ثم المعرّف عند تساوي الوقت) كي يطابق فهرس القصة ما يُعرض بعد الترتيب.
function activeCachedStories(stories: StoryRow[]): StoryRow[] {
  const now = Date.now();
  return stories
    .filter(story => !story.expires_at || Date.parse(story.expires_at) > now)
    .sort((first, second) => {
      const firstTime = Date.parse(first.created_at);
      const secondTime = Date.parse(second.created_at);
      if (Number.isFinite(firstTime) && Number.isFinite(secondTime) && firstTime !== secondTime) {
        return firstTime - secondTime;
      }
      return first.id.localeCompare(second.id);
    });
}

export function useStoriesData({
  userId,
  pendingProfileStoryOwnerId,
  pendingStoryId,
  groupedStories,
  onProfileStoryHandled,
  setGroupedStories,
  setArchiveStories,
  setArchiveLoading,
  setProfileStoryOwnerId,
  setProfilePreviewStories,
  setActiveUserGroup,
  setActiveStoryIndex,
  setProgress,
  setCurrentTimeSec,
}: UseStoriesDataOptions) {
  const archiveRequestRef = useRef(0);
  const storyRequestSeqRef = useRef(0);
  const fetchInFlightRef = useRef<Promise<void> | null>(null);
  const queuedFetchRef = useRef<Promise<void> | null>(null);
  const fetchStoriesRef = useRef<() => Promise<void>>(async () => undefined);
  // أحدث قصص محمّلة لكل حساب: تُقرأ لحظة وصول طلب فتح دون إضافتها إلى تبعيات
  // التأثير، فلا يُعاد تشغيله ولا يُعاد فتح العارض عند كل تحديث للشريط.
  const groupedStoriesRef = useRef(groupedStories);
  groupedStoriesRef.current = groupedStories;

  const runFetchStories = useCallback(async () => {
    if (!supabaseConfigured || !userId) return;
    const requestSeq = ++storyRequestSeqRef.current;
    const result = await fetchViewerStories(supabase, userId);
    // نتيجة طلب أقدم لا تستبدل بيانات أحدث (تبديل حساب أو نشر/تحديث متداخل).
    if (requestSeq !== storyRequestSeqRef.current) return;

    if (!result.ok) {
      if (result.stage === 'follows') {
        console.error('[stories] تعذر تحميل قائمة المتابَعين:', result.error);
        // لا نستبدل المجموعات بقصص الحساب الحالي وحدها عند فشل follows.
        toast.error(`تعذر تحميل قائمة المتابَعين: ${result.error}`);
      } else {
        console.error('[stories] تعذر جلب القصص:', result.error);
        toast.error(`تعذر تحميل القصص من قاعدة البيانات: ${result.error}`);
      }
      return;
    }
    if (result.authorsError) console.warn('[stories] تعذر تحميل ملفات أصحاب القصص:', result.authorsError);
    setGroupedStories(result.groups);
  }, [setGroupedStories, userId]);

  const fetchStories = useCallback(async () => {
    // طلب واحد متزامن + طلب تالٍ واحد مدمج: لا تحديثات متداخلة ولا طلبات
    // متكررة، ومن ينتظر بعد النشر يحصل على جلب يبدأ بعد نجاح النشر فعلاً.
    if (fetchInFlightRef.current) {
      if (!queuedFetchRef.current) {
        queuedFetchRef.current = fetchInFlightRef.current
          .catch(() => undefined)
          .then(() => {
            queuedFetchRef.current = null;
            return fetchStoriesRef.current();
          });
      }
      return queuedFetchRef.current ?? Promise.resolve();
    }
    const run = runFetchStories().finally(() => {
      if (fetchInFlightRef.current === run) fetchInFlightRef.current = null;
    });
    fetchInFlightRef.current = run;
    return run;
  }, [runFetchStories]);
  fetchStoriesRef.current = fetchStories;

  const fetchStoryArchive = useCallback(async () => {
    const requestId = ++archiveRequestRef.current;
    if (!supabaseConfigured || !userId) {
      setArchiveStories([]);
      setArchiveLoading(false);
      return;
    }

    setArchiveLoading(true);
    setArchiveStories([]);
    try {
      const stories: StoryRow[] = [];
      let offset = 0;
      const pageSize = 100;
      while (true) {
        const { data, error } = await supabase.rpc('aani_get_my_story_archive', {
          p_limit: pageSize,
          p_offset: offset,
        });
        if (requestId !== archiveRequestRef.current) return;
        if (error) throw error;

        const page = (data ?? []) as unknown[];
        stories.push(...page
          .map(normalizeStoryRow)
          .filter((story): story is StoryRow => story !== null));
        if (page.length < pageSize) break;
        offset += page.length;
      }

      const { data: author, error: authorError } = await supabase
        .from('profiles')
        .select('id, username, full_name, display_name, avatar_url, gender, is_verified')
        .eq('id', userId)
        .maybeSingle();
      if (requestId !== archiveRequestRef.current) return;
      if (authorError) console.warn('[stories] تعذر تحميل ملف صاحب الأرشيف:', authorError);
      const storyAuthor = normalizeStoryAuthor(author);
      setArchiveStories(stories.map(story => ({ ...story, author: storyAuthor })));
    } catch (error) {
      if (requestId !== archiveRequestRef.current) return;
      console.error('[stories] تعذر تحميل الأرشيف:', error);
      setArchiveStories([]);
      const message = error instanceof Error ? error.message : 'تعذر تحميل أرشيف القصص';
      toast.error(`تعذر تحميل الأرشيف: ${message}`);
    } finally {
      if (requestId === archiveRequestRef.current) setArchiveLoading(false);
    }
  }, [setArchiveLoading, setArchiveStories, userId]);

  // تبديل الحساب: الطلبات الجارية للحساب السابق لا تُطبَّق على الحساب الجديد.
  // يُعلَن قبل تأثير الجلب كي لا يُبطل أول جلب عند التركيب.
  useEffect(() => {
    storyRequestSeqRef.current += 1;
    fetchInFlightRef.current = null;
    queuedFetchRef.current = null;
    return () => {
      storyRequestSeqRef.current += 1;
      fetchInFlightRef.current = null;
      queuedFetchRef.current = null;
    };
  }, [userId]);
  useEffect(() => { void fetchStories(); }, [fetchStories]);
  useEffect(() => {
    const onContentRefresh = (event: Event) => {
      registerContentRefreshRequest(event, fetchStories());
    };
    const onBlockChanged = (event: Event) => {
      const detail = (event as CustomEvent<BlockChangedDetail>).detail;
      if (!detail || typeof detail.targetId !== 'string' || !detail.targetId) return;
      const targetId = detail.targetId;
      if (detail.blocked) {
        setGroupedStories(current => {
          if (!current[targetId]) return current;
          const next = { ...current };
          delete next[targetId];
          return next;
        });
      }
      void fetchStories();
    };
    window.addEventListener('aani:content-refresh', onContentRefresh);
    window.addEventListener(BLOCK_CHANGED_EVENT, onBlockChanged);
    return () => {
      window.removeEventListener('aani:content-refresh', onContentRefresh);
      window.removeEventListener(BLOCK_CHANGED_EVENT, onBlockChanged);
    };
  }, [fetchStories, setGroupedStories]);

  // بث القصص: بدون اشتراك Realtime لا يعرف شريط المشاهد أن حساباً متابَعاً
  // نشر قصة جديدة أثناء بقائه في التطبيق. RLS في Supabase يقرر الأحداث
  // المسموحة للمشاهد؛ عند أي حدث نعيد الجلب (بمهلة قصيرة تمنع التكرار).
  // وعند العودة للتطبيق أو استعادة الاتصال تحديث احتياطي كامل.
  useEffect(() => {
    if (!userId || !supabaseConfigured) return undefined;

    let disposed = false;
    // رقم جيل دورة حياة هذا التأثير: يزداد عند التنظيف أو تبديل الحساب
    // فتُهمل أي callbacks أو مهام تابعة لجيل سابق.
    let lifecycleGeneration = 0;
    // رقم جيل القناة الحالية: يزداد عند كل إنشاء قناة.
    let channelGeneration = 0;
    let channel: RealtimeChannel | null = null;
    let debounceTimer: number | null = null;
    let rebuildTimer: number | null = null;
    let rebuilding = false;
    let removalRetryPending = false;
    let failedAttempts = 0;
    const REALTIME_DEBOUNCE_MS = 250;
    const REBUILD_BASE_DELAY_MS = 1000;
    const REBUILD_MAX_DELAY_MS = 30000;
    const REBUILD_JITTER_RATIO = 0.2;
    // إزالة واحدة لكل قناة حتى لا يُرسل طلب إزالة مكرر أثناء انتظاره.
    const pendingRemovals = new Map<RealtimeChannel, Promise<unknown>>();

    const removeChannelOnce = (target: RealtimeChannel): Promise<unknown> => {
      const existing = pendingRemovals.get(target);
      if (existing) return existing;
      const removal = Promise.resolve()
        .then(() => supabase.removeChannel(target))
        .finally(() => {
          pendingRemovals.delete(target);
        });
      pendingRemovals.set(target, removal);
      return removal;
    };

    const clearRebuildTimer = () => {
      if (rebuildTimer !== null) {
        window.clearTimeout(rebuildTimer);
        rebuildTimer = null;
      }
    };

    const scheduleStoriesFetch = () => {
      if (disposed) return;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      const generation = lifecycleGeneration;
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        if (disposed || generation !== lifecycleGeneration) return;
        void fetchStoriesRef.current();
      }, REALTIME_DEBOUNCE_MS);
    };

    const scheduleRebuildRetry = () => {
      if (disposed) return;
      // مؤقت إعادة بناء واحد فقط: ادمج الأحداث المتكررة ولا تُنشئ مؤقتاً جديداً
      // ولا تُلغِ/تُعيد تشغيل المؤقت الموجود، ولا ترفع العداد لنفس العطل.
      if (rebuildTimer !== null) return;
      failedAttempts += 1;
      const exponentialDelay = Math.min(
        REBUILD_BASE_DELAY_MS * 2 ** (failedAttempts - 1),
        REBUILD_MAX_DELAY_MS,
      );
      const jitter = 1 + (Math.random() * 2 - 1) * REBUILD_JITTER_RATIO;
      // Jitter ±20% must not push the delay beyond REBUILD_MAX_DELAY_MS.
      const delay = Math.min(
        REBUILD_MAX_DELAY_MS,
        Math.round(exponentialDelay * jitter),
      );
      const generation = lifecycleGeneration;
      rebuildTimer = window.setTimeout(() => {
        rebuildTimer = null;
        if (disposed || generation !== lifecycleGeneration) return;
        void rebuildChannel();
      }, delay);
    };

    const buildChannel = () => {
      if (disposed) return;
      const myChannelGeneration = ++channelGeneration;
      const myLifecycleGeneration = lifecycleGeneration;
      const nextChannel = supabase.channel(`aani-stories-${userId}`);
      channel = nextChannel;
      removalRetryPending = false;
      const isCurrent = () =>
        !disposed
        && myLifecycleGeneration === lifecycleGeneration
        && myChannelGeneration === channelGeneration
        && channel === nextChannel;
      nextChannel
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'stories' },
          () => {
            if (!isCurrent()) return;
            scheduleStoriesFetch();
          },
        )
        .subscribe((status) => {
          if (!isCurrent()) return;
          if (status === 'SUBSCRIBED') {
            // نجاح الاشتراك يعيد عداد المحاولات الفاشلة إلى الصفر.
            failedAttempts = 0;
            clearRebuildTimer();
            return;
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            // لا إعادة بناء فورية: جدول retry مؤجل مع Backoff + Jitter.
            scheduleRebuildRetry();
          }
        });
    };

    const rebuildChannel = async (): Promise<void> => {
      if (disposed || rebuilding) return;
      // لا نعيد بناء قناة ما زالت متصلة أو في طور الاتصال، إلا إذا كان
      // انتظار إزالة فاشلة سابقة جارياً فيجب إعادة المحاولة.
      if (channel && !removalRetryPending) {
        const state: string = channel.state;
        if (state === 'joined' || state === 'joining') return;
      }
      rebuilding = true;
      // أبطل جيل القناة القديمة فوراً وقبل انتظار الإزالة، حتى تفشل جميع
      // callbacks القناة القديمة في isCurrent() أثناء الانتظار.
      channelGeneration += 1;
      const generationAtStart = lifecycleGeneration;
      try {
        const previous = channel;
        if (previous) {
          let removalResult: unknown;
          try {
            // يجب انتظار انتهاء إزالة القناة القديمة قبل إنشاء بديل لها.
            removalResult = await removeChannelOnce(previous);
          } catch {
            removalResult = 'error';
          }
          // ربما غادر المكون أو تبدّل الحساب أثناء انتظار الإزالة.
          if (disposed || generationAtStart !== lifecycleGeneration) return;
          if (removalResult !== 'ok') {
            // لا قناة بديلة عند فشل الإزالة؛ نبقي مرجع القناة القديمة
            // لمحاولة إزالتها لاحقاً وفق Backoff.
            removalRetryPending = true;
            scheduleRebuildRetry();
            return;
          }
          if (channel === previous) channel = null;
        }
        // ربما غادر المكون أو تبدّل الحساب أثناء انتظار الإزالة.
        if (disposed || generationAtStart !== lifecycleGeneration) return;
        buildChannel();
      } finally {
        rebuilding = false;
      }
    };

    buildChannel();

    const offReconnect = registerRealtimeReconnect(() => {
      if (disposed) return;
      void rebuildChannel();
      scheduleStoriesFetch();
    });
    const onVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        scheduleStoriesFetch();
      }
    };
    const onOnline = () => scheduleStoriesFetch();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    window.addEventListener('online', onOnline);

    return () => {
      // 1) أبطل الجيل أولاً حتى لا يستطيع أي callback أو مهمة قديمة التصرف.
      disposed = true;
      lifecycleGeneration += 1;
      channelGeneration += 1;
      // 2) ألغِ جميع المؤقتات.
      clearRebuildTimer();
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      // 3) أزل المستمعين وألغِ اشتراك reconnect.
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      window.removeEventListener('online', onOnline);
      offReconnect();
      // 4) اطلب إزالة القناة الحالية بأمان دون إنشاء بديل بعد التنظيف.
      const activeChannel = channel;
      channel = null;
      if (activeChannel) {
        try {
          void removeChannelOnce(activeChannel).catch(() => undefined);
        } catch {
          // فشل الإزالة لا يجب أن يسبب خطأ غير معالج.
        }
      }
    };
  }, [userId]);
  useEffect(() => {
    archiveRequestRef.current += 1;
    setArchiveStories([]);
    setArchiveLoading(false);
    return () => { archiveRequestRef.current += 1; };
  }, [setArchiveLoading, setArchiveStories, userId]);

  useEffect(() => {
    if (!pendingProfileStoryOwnerId) return;

    // فتح فوري من الذاكرة: قصص هذا الحساب محمّلة مسبقاً مع مؤلفيها (مسجّلة في
    // groupedStories)، فتُفتح الآن بلا أي طلب شبكة ولا انتظار — بنفس الترتيب
    // (الأقدم إلى الأحدث) ونفس اختيار pendingStoryId.
    const cachedStories = activeCachedStories(groupedStoriesRef.current[pendingProfileStoryOwnerId] ?? []);
    const cachedIndex = pendingStoryId
      ? cachedStories.findIndex(story => story.id === pendingStoryId)
      : (cachedStories.length ? 0 : -1);
    if (cachedIndex >= 0) {
      setProfileStoryOwnerId(pendingProfileStoryOwnerId);
      setProfilePreviewStories(cachedStories);
      setActiveUserGroup(pendingProfileStoryOwnerId);
      setActiveStoryIndex(cachedIndex);
      setProgress(0);
      setCurrentTimeSec(0);
      onProfileStoryHandled();
      return;
    }

    // لا بيانات محمّلة (أو القصة المطلوبة ليست فيها): مسار Supabase الحالي.
    // المؤلف المحمّل مسبقاً — إن وُجد — يمنع طلب profiles إضافياً.
    const cachedAuthor = cachedStories.find(story => story.author)?.author ?? null;

    if (!supabaseConfigured) {
      toast.error('تعذر تحميل قصص هذا الحساب');
      onProfileStoryHandled();
      return;
    }

    let active = true;
    void (async () => {
      try {
        let { data, error } = await supabase
          .from('stories')
          .select(STORY_COLUMNS)
          .eq('user_id', pendingProfileStoryOwnerId)
          // نفس الفلتر عند فتح عارض قصص الملف الشخصي (بما في ذلك صاحب الحساب)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: true });
        if (error) {
          // الصوت تضمين اختياري: أعِد المحاولة بلا تضمين قبل إعلان الفشل.
          const fallback = await supabase
            .from('stories')
            .select('*')
            .eq('user_id', pendingProfileStoryOwnerId)
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: true });
          data = fallback.data;
          error = fallback.error;
        }
        if (!active) return;
        if (error) {
          console.error('[stories] تعذر تحميل قصص الملف الشخصي:', error);
          toast.error(`تعذر تحميل القصص من قاعدة البيانات: ${error.message}`);
          onProfileStoryHandled();
          return;
        }
        const storyRows = ((data ?? []) as unknown[])
          .map(normalizeStoryRow)
          .filter((story): story is StoryRow => story !== null);
        if (storyRows.length === 0) {
          toast.info('لا توجد قصص متاحة لهذا الحساب');
          onProfileStoryHandled();
          return;
        }
        const storyIndex = pendingStoryId ? storyRows.findIndex(story => story.id === pendingStoryId) : 0;
        if (pendingStoryId && storyIndex < 0) {
          toast.info('هذه القصة لم تعد متاحة');
          onProfileStoryHandled();
          return;
        }

        // بيانات المؤلف موجودة مسبقاً؟ لا طلب إضافي لها في هذه الحالة.
        let storyAuthor: StoryAuthor | null = cachedAuthor;
        if (!storyAuthor) {
          const { data: author, error: authorError } = await supabase
            .from('profiles')
            .select('id, username, full_name, display_name, avatar_url, gender, is_verified')
            .eq('id', pendingProfileStoryOwnerId)
            .maybeSingle();
          if (!active) return;
          if (authorError) console.warn('[stories] تعذر تحميل ملف صاحب القصة:', authorError);
          storyAuthor = normalizeStoryAuthor(author);
        }
        const storiesWithAuthor = storyRows.map(story => ({ ...story, author: storyAuthor }));

        setProfileStoryOwnerId(pendingProfileStoryOwnerId);
        setProfilePreviewStories(storiesWithAuthor);
        setActiveUserGroup(pendingProfileStoryOwnerId);
        setActiveStoryIndex(storyIndex);
        setProgress(0);
        setCurrentTimeSec(0);
        onProfileStoryHandled();
      } catch (error) {
        if (!active) return;
        console.error('[stories] فشل طلب قصص الملف الشخصي:', error);
        toast.error('تعذر تحميل القصص. تحقق من الاتصال ثم أعد المحاولة.');
        onProfileStoryHandled();
      }
    })();

    return () => {
      active = false;
    };
  }, [
    onProfileStoryHandled,
    pendingProfileStoryOwnerId,
    pendingStoryId,
    setActiveStoryIndex,
    setActiveUserGroup,
    setCurrentTimeSec,
    setProgress,
    setProfilePreviewStories,
    setProfileStoryOwnerId,
  ]);

  return { fetchStories, fetchStoryArchive };
}
