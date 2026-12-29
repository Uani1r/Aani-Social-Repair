import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SyntheticEvent as ReactSyntheticEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { Plus, X } from 'lucide-react';

import Avatar from '@/components/Avatar';
import { releaseOverlayBackForNavigation } from '@/lib/overlayBack';

import { ListSkeleton } from '@/components/Skeletons';
import EarnFreeAdButton from '@/components/EarnFreeAdButton';
import PopularityAdBanner from '@/components/ads/PopularityAdBanner';
import GoldCoin from '@/components/GoldCoin';
import GiftVisual, { getGiftDisplayName } from '@/components/gifts/GiftVisual';
import { useWalletBalance } from '@/hooks/useWalletBalance';
import { cn } from '@/lib/utils';
import { useBottomSheetDismiss } from '@/hooks/useBottomSheetDismiss';
import { useOverlayBack } from '@/hooks/useOverlayBack';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { displayName, formatDate } from '@/lib/types';
import {
  formatPopularity,
  fetchGiftCatalog,
  fetchPopularity,
  fetchReceivedGifts,
  fetchFeaturedReceivedGift,
  resolveSendAttempt,
  sendGift,
  type Gift,
  type ReceivedGift,
  type FeaturedReceivedGift,
  type SendAttempt,
  type SendGiftResult,
} from '@/lib/gifts';
import { refreshWalletBalance } from '@/lib/walletBalanceLive';
import { walletBalanceBreakdown, walletBalanceLabel } from '@/lib/walletBalanceStore';
import { toast } from 'sonner';
import { useTranslation } from '@/i18n';

type PopularityGiftsSheetProps = {
  open: boolean;
  /** صاحب الملف الشخصي الذي تُفتح النافذة منه (أي مستلم الهدايا المعروضة). */
  userId: string;
  /** اسم عرض المستلم لعرضه في واجهة إرسال الهدية. */
  recipientName?: string;
  currentUserId: string;
  onClose: () => void;
  /** يُستدعى عند تغيُّر شعبية المستلم بعد عملية إرسال ناجحة. */
  onPopularityChange?: (value: number) => void;
  /** استعادة: فتح سجل الهدايا تلقائياً (رجوع من ملف مُرسل). */
  initialLogOpen?: boolean;
  /** استعادة: موضع التمرير داخل سجل الهدايا. */
  initialLogScrollTop?: number;
  /** استعادة: آخر صفحة (0-based) كانت محمّلة في سجل الهدايا. */
  initialLogPage?: number;
};

/* ---------- ثوابت التصميم ---------- */

/* عدد خانات الكتالوج: سبع خانات (ثلاثة أعمدة) للهدايا السبع النشطة. */
const GIFT_SLOT_COUNT = 7;

export default function PopularityGiftsSheet({
  open,
  userId,
  recipientName,
  currentUserId,
  onClose,
  onPopularityChange,
  initialLogOpen,
  initialLogScrollTop,
  initialLogPage,
}: PopularityGiftsSheetProps) {
  const { t, language } = useTranslation();
  const direction = language === 'en' ? 'ltr' : 'rtl';
  useOverlayBack(open, onClose);
  const isOwner = userId === currentUserId;
  // إعلان Native Banner داخل النافذة أسفل العنوان: مكوّنه يحجز مساحته بنفسه
  // فلا يغطي أزرار الإرسال ولا المحتوى، ولا مساحة فارغة بلا إعلان.
  const [showLog, setShowLog] = useState(false);
  const [hideHistory, setHideHistory] = useState(false);
  const [hideSaving, setHideSaving] = useState(false);
  const [hideError, setHideError] = useState<string | null>(null);
  const [canReadHistory, setCanReadHistory] = useState(true);
  const logScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRestoredRef = useRef(false);
  const pendingLogScrollTopRef = useRef(0);
  const [restoreReady, setRestoreReady] = useState(false);
  const [freeGiftAccess, setFreeGiftAccess] = useState(false);
  const [freeGiftAccessLoading, setFreeGiftAccessLoading] = useState(false);
  // حالات دخول/خروج للحركة السلسة (صعود وهبوط خلال 0.4s)
  const [entering, setEntering] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [enteringLog, setEnteringLog] = useState(false);
  const [exitingLog, setExitingLog] = useState(false);

  const [items, setItems] = useState<ReceivedGift[]>([]);
  const [totalReceived, setTotalReceived] = useState(0);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [catalog, setCatalog] = useState<Gift[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [popularity, setPopularity] = useState(0);
  const [selectedGift, setSelectedGift] = useState<Gift | null>(null);
  const [featuredGift, setFeaturedGift] = useState<FeaturedReceivedGift | null>(null);
  const [featuredVisible, setFeaturedVisible] = useState(false);
  const featuredShownRef = useRef(false);
  // العملية المعلّقة (إن وُجدة) تقفل اختيار الهدية وتحمل مفتاح عملية الإرسال.
  const [attempt, setAttempt] = useState<SendAttempt | null>(null);
  const sending = attempt?.status === 'sending';
  const onPopularityChangeRef = useRef(onPopularityChange);
  useEffect(() => {
    onPopularityChangeRef.current = onPopularityChange;
  }, [onPopularityChange]);

  // عملية شحن الرصيد معطلة إلى حين تكامل مزود دفع فعّال من جهة الخادم.
  // لا يُسمح بإدخال مبلغ أو مرجع دفع أو مزود من واجهة المستخدم؛ لا يُضاف أي رصيد.

  const {
    dragOffset,
    dragging,
    onClickCapture,
    onPointerDown,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  } = useBottomSheetDismiss(open, onClose);

  const closeLog = () => {
    setSelectedGift(null);
    setShowLog(false);
  };

  const toggleHideHistory = async () => {
    if (!isOwner) return;
    setHideSaving(true);
    setHideError(null);
    const next = !hideHistory;
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ hide_received_gift_history: next })
        .eq('id', userId);
      if (error) throw error;
      setHideHistory(next);
    } catch {
      setHideError(t('gifts.hideSettingFailed'));
    } finally {
      setHideSaving(false);
    }
  };

  const {
    dragOffset: logDragOffset,
    dragging: logDragging,
    onClickCapture: logOnClickCapture,
    onPointerDown: logOnPointerDown,
    onTouchStart: logOnTouchStart,
    onTouchMove: logOnTouchMove,
    onTouchEnd: logOnTouchEnd,
    onTouchCancel: logOnTouchCancel,
  } = useBottomSheetDismiss(showLog, closeLog);

  const stop = (event: ReactSyntheticEvent) => {
    event.stopPropagation();
  };

  // تشغيل/إيقاف حركة مروررة الصفحة خلف النافذة (حركة صعود وهبوط سلسة خلال 0.4s).
  useEffect(() => {
    if (open) {
      setExiting(false);
      setEntering(true);
      return undefined;
    }
    setEntering(false);
    setExiting(true);
    const timer = window.setTimeout(() => setExiting(false), 400);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (showLog) {
      setExitingLog(false);
      setEnteringLog(true);
      return undefined;
    }
    setEnteringLog(false);
    setExitingLog(true);
    const timer = window.setTimeout(() => setExitingLog(false), 400);
    return () => window.clearTimeout(timer);
  }, [showLog]);

  // استعادة موضع التمرير داخل سجل الهدايا (رجوع من ملف مُرسل).
  // لا تُستعاد عند ظهور الصفحة الأولى: انتظر اكتمال تحميل جميع الصفحات
  // المطلوبة (initialLogPage) وثبات العناصر، ثم مرة واحدة.
  useEffect(() => {
    if (!showLog || initialLogScrollTop === undefined || scrollRestoredRef.current || !restoreReady) return undefined;
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (logScrollRef.current && !scrollRestoredRef.current) {
          logScrollRef.current.scrollTop = initialLogScrollTop;
          scrollRestoredRef.current = true;
        }
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showLog, restoreReady, items.length, initialLogScrollTop]);

  // عند إغلاق النافذة الرئيسية، أغلق نافذة السجل تلقائياً ومنع بقائها يتيمة أو
  // محافظة على ظهورها بعد مغادرة الملف الشخصي. تحرك الإغلاق التدريجي يُحفظ
  // لكلا الزجاجتين عبر حالات exiting/exitingLog المنفصلة.
  useEffect(() => {
    if (!open) {
      setShowLog(false);
      setSelectedGift(null);
    }
  }, [open]);

  /**
   * رصيد المحفظة من المخزن المشترك وحده: قراءة واحدة عند الفتح وعند تبديل
   * الحساب، وتحديث بعد تأكيد المكافأة من أي موضع يُستخدم فيه الزر — فلا
   * قراءة لكل نافذة ولا قيمة محلية. فشل القراءة لا يعرض صفراً.
   */
  const wallet = useWalletBalance(currentUserId);
  const balance = wallet?.balance ?? 0;

  // تحميل إعداد الإخفاء وحالة السماح بالقراءة من الخادم (لا من localStorage).
  useEffect(() => {
    if (!open || !supabaseConfigured) return;
    let active = true;
    void (async () => {
      try {
        const { data: profileRow } = await supabase
          .from('profiles')
          .select('hide_received_gift_history')
          .eq('id', userId)
          .maybeSingle();
        if (active && profileRow) {
          setHideHistory(profileRow.hide_received_gift_history === true);
        }
        if (isOwner) {
          if (active) setCanReadHistory(true);
          return;
        }
        const { data: canRead } = await supabase.rpc('aani_can_read_received_gifts', {
          p_recipient_id: userId,
          p_viewer_id: currentUserId,
        });
        if (active) setCanReadHistory(canRead === true);
      } catch {
        if (active) setCanReadHistory(isOwner);
      }
    })();
    return () => { active = false; };
  }, [open, userId, currentUserId, isOwner]);

  // جلب الهدية المميزة (الأعلى قيمة) مرة واحدة عند الفتح.
  useEffect(() => {
    if (!open) {
      setFeaturedVisible(false);
      setFeaturedGift(null);
      featuredShownRef.current = false;
      return undefined;
    }
    if (!supabaseConfigured) return undefined;
    let active = true;
    featuredShownRef.current = false;
    void (async () => {
      try {
        const fg = await fetchFeaturedReceivedGift(userId);
        if (!active || !fg || featuredShownRef.current) return;
        setFeaturedGift(fg);
        setFeaturedVisible(true);
        featuredShownRef.current = true;
        window.setTimeout(() => {
          if (active) setFeaturedVisible(false);
        }, 2200);
      } catch {
        /* تجاهل */
      }
    })();
    return () => { active = false; };
  }, [open, userId]);

  const refresh = useCallback(async (options?: { silent?: boolean }) => {
    if (!open || !supabaseConfigured) return;
    const silent = options?.silent === true;
    let active = true;
    try {
      if (!silent) setLoading(true);
      // الرصيد يُقرأ من جديد عند كل فتح (المصدر الحقيقي `user_wallets`)،
      // والهوية تُمرَّر مع القراءة فلا تُقرأ بلا مستخدم.
      void refreshWalletBalance(currentUserId);
      const [popResult, countResult, giftsResult] =
        await Promise.all([
          fetchPopularity(userId),
          supabase
            .from('gift_transactions')
            .select('*', { head: true, count: 'exact' })
            .eq('recipient_id', userId),
          fetchReceivedGifts({ userId, page: 0 }),
        ]);
      if (!active) return;
      if (typeof popResult === 'number') {
        setPopularity(popResult);
        // مزامنة كبسولة الوسام أعلى الملف الشخصي بالقيمة الحقيقية من الخادم.
        onPopularityChangeRef.current?.(popResult);
      }
      setTotalReceived(typeof countResult.count === 'number' ? countResult.count : 0);
      setItems(giftsResult.items);
      setHasMore(giftsResult.hasMore);
      setPage(0);
    } catch (error) {
      console.error('[popularity sheet] تعذر تحديث البيانات:', error);
    } finally {
      if (active && !silent) setLoading(false);
    }
  }, [open, userId, currentUserId]);

  // اشتراك Realtime: هدية جديدة للمستلم تُحدّث الشعبية والسجل بهدوء (بدون
  // إغلاق السجل أو تفريغ القائمة أو شاشة تحميل).
  useEffect(() => {
    if (!open || !supabaseConfigured || !userId) return;
    const channel = supabase
      .channel(`gift-transactions-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'gift_transactions', filter: `recipient_id=eq.${userId}` },
        () => {
          void refresh({ silent: true });
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [open, userId, refresh]);

  useEffect(() => {
    if (!open) {
      setSelectedGift(null);
      setAttempt(null);
      return;
    }
    // عند الفتح: إعادة ضبط الحالة وجلب البيانات من المصدر الحقيقي.
    setSelectedGift(null);
    setAttempt(null);
    scrollRestoredRef.current = false;
    setRestoreReady(false);
    if (initialLogOpen) {
      setShowLog(true);
    } else {
      setShowLog(false);
    }
    setLoading(true);
    setItems([]);
    setHasMore(false);
    setFreeGiftAccess(false);
    setFreeGiftAccessLoading(true);
    if (isOwner) setCatalog([]);
    void (async () => {
      try {
        if (supabaseConfigured) {
          const { data, error } = await supabase.rpc('aani_can_send_gifts_free');
          if (error) throw error;
          setFreeGiftAccess(data === true);
        } else {
          setFreeGiftAccess(false);
        }
      } catch {
        setFreeGiftAccess(false);
      } finally {
        setFreeGiftAccessLoading(false);
      }
    })();
    void (async () => {
      try {
        await refresh();
        const targetPage = initialLogOpen ? (initialLogPage ?? 0) : 0;
        if (initialLogOpen && targetPage > 0) {
          let currentPage = 0;
          while (currentPage < targetPage) {
            const next = await fetchReceivedGifts({ userId, page: currentPage + 1 });
            setItems(prev => {
              const seen = new Set(prev.map(item => item.id));
              const additions = next.items.filter(item => !seen.has(item.id));
              return [...prev, ...additions];
            });
            setHasMore(next.hasMore);
            currentPage += 1;
            setPage(currentPage);
          }
        }
        if (!isOwner) await fetchCatalog();
        if (initialLogOpen) setRestoreReady(true);
      } catch (error) {
        console.error('[popularity sheet] تعذر استعادة سجل الهدايا:', error);
      }
    })();
    return () => {
      /* تُلغى آثار الطلبات السابقة عند الإغلاق عبر علم `active` داخل `refresh` */
    };
  }, [open, userId, currentUserId, refresh, initialLogOpen, initialLogPage, initialLogScrollTop]);

  const fetchCatalog = async () => {
    if (isOwner) return;
    if (!supabaseConfigured) return;
    setCatalogLoading(true);
    try {
      const rows = await fetchGiftCatalog();
      setCatalog(rows);
    } catch (error) {
      console.error('[popularity sheet] تعذر جلب كتالوج الهدايا:', error);
    } finally {
      setCatalogLoading(false);
    }
  };

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchReceivedGifts({ userId, page: page + 1 });
      setItems(prev => [...prev, ...next.items]);
      setHasMore(next.hasMore);
      setPage(prev => prev + 1);
    } catch (error) {
      console.error('[popularity sheet] تعذر تحميل صفحة إضافية:', error);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, userId, page]);

  const toggleGift = (gift: Gift) => {
    // منع إهداء النفس: المالك لا يختار هدية.
    if (isOwner) return;
    // لا يُسمح بتغيير الهدية قبل حسم نتيجة العملية المعلقة.
    if (attempt) return;
    if (!freeGiftAccess && gift.price > balance) return;
    setSelectedGift(prev => (prev?.id === gift.id ? null : gift));
  };

  const onRecharge = () => {
    // عملية الشحن معطلة إلى حين تكامل مزود دفع فعّال من جهة الخادم.
    // لا يُضف أي رصيد، ولا يُستدعى أي مسار شحن من واجهة المستخدم.
    toast.info(t('gifts.rechargeUnavailable'));
  };

  const handleSend = async () => {
    if (isOwner) return;
    if (!selectedGift || sending) return;
    if (!freeGiftAccess && selectedGift.price > balance) return;

    const activeAttempt: SendAttempt = resolveSendAttempt(attempt, {
      recipientId: userId,
      giftId: selectedGift.id,
      generateKey: () =>
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${currentUserId}-${userId}-${selectedGift.id}-${Date.now()}`,
    });
    if (
      attempt &&
      attempt.status === 'inconclusive' &&
      (attempt.recipientId !== activeAttempt.recipientId ||
        attempt.giftId !== activeAttempt.giftId)
    ) {
      // درع: لا نعيد استخدام مفتاح قديم مع مستلم/هدية مختلفين.
      toast.error(t('gifts.pendingAttemptLocked'));
      return;
    }

    setAttempt(activeAttempt);
    try {
      const result: SendGiftResult = await sendGift(
        currentUserId,
        userId,
        selectedGift.id,
        activeAttempt.key
      );
      if (!result.ok) {
        if (result.inconclusive) {
          // نتيجة غير محسومة (نقل/اتصال/مهلة/انقطاع): نُبقي نفس المحاولة والمفتاح
          // ونعرض إعادة المحاولة، دون اعتبارها رفضاً نهائياً.
          setAttempt({ ...activeAttempt, status: 'inconclusive' });
          toast.error(result.error || t('gifts.confirmFailed'));
          return;
        }
        // رفض مؤكد من الخادم (رصيد/هدية/صلاحية): العملية محسومة كفشل.
        toast.error(result.error || t('gifts.sendFailed'));
        setAttempt(null);
        return;
      }
      // نجاح مؤكد من الخادم: تصفير المحاولة والاختيار وتحديث البيانات من المصدر الحقيقي.
      setSelectedGift(null);
      setAttempt(null);
      // الرصيد بعد الإرسال يُقرأ من الخادم عبر المخزن المشترك (لا قيمة محلية).
      await refresh();
      toast.success(
        result.duplicate
          ? t('gifts.duplicateRequest')
          : t('gifts.sentSuccessfully')
      );
    } catch (error) {
      // خطأ غير متوقع (نقل/شبكة): نتيجة غير محسومة، نُبقي المفتاح ونقفل الاختيار
      // لإعادة المحاولة بنفس العملية دون خصم مزدوج.
      console.error('[popularity sheet] تعذر الإرسال:', error);
      setAttempt({ ...activeAttempt, status: 'inconclusive' });
      toast.error(error instanceof Error ? error.message : t('gifts.sendRetry'));
    }
  };

  // فتحات الشبكة السبع (ثلاثة أعمدة). تُملأ من كتالوج قاعدة البيانات
  // حسب الترتيب (السعر تصاعدياً ثم الأقدم إنشاءً)، وتُترك خانات فارغة إن كانت أقل.
  const giftSlots = Array.from({ length: GIFT_SLOT_COUNT }, (_, index) => catalog[index] ?? null);

  const panelEnterStyle = {
    transform: open
      ? dragging
        ? `translate3d(0, ${dragOffset}px, 0)`
        : 'translate3d(0, 0, 0)'
      : 'translate3d(0, 100%, 0)',
    transition: dragging ? 'none' : `transform 0.4s cubic-bezier(0.24, 1, 0.32, 1), opacity 0.4s ease`,
    opacity: open ? 1 : 0,
  } as React.CSSProperties;

  const backdropStyle = {
    opacity: open ? (entering ? 1 : 0) : 0,
    transition: `opacity 0.4s ease`,
  } as React.CSSProperties;

  const logPanelEnterStyle = {
    transform: showLog
      ? logDragging
        ? `translate3d(0, ${logDragOffset}px, 0)`
        : 'translate3d(0, 0, 0)'
      : 'translate3d(0, 100%, 0)',
    transition: logDragging ? 'none' : `transform 0.4s cubic-bezier(0.24, 1, 0.32, 1), opacity 0.4s ease`,
    opacity: showLog ? 1 : 0,
  } as React.CSSProperties;

  const logBackdropStyle = {
    opacity: showLog ? (enteringLog ? 1 : 0) : 0,
    transition: `opacity 0.4s ease`,
  } as React.CSSProperties;

  // نافذة تحمل إعلانها داخلها: تُستثنى من الإيقاف العام لإعلانها هي وحدها
  // (فتح نافذة السجل فوقها يبقى مُوقفاً) — العلامة في العنصر أدناه.
  // النافذة المغلقة تبقى في الشجرة بقصد (انتقال السحب)، فلا تُعلن مفتوحة:
  // aria-hidden يمنع أن تُحسب نافذة مفتوحة فتُقفل تمرير الصفحة بلا سبب.
  const sheetRoot = (
    <div
      className={cn('popularity-sheet-overlay fixed inset-0 z-[2000]', !open ? 'pointer-events-none' : undefined)}
      dir={direction}
      role="dialog"
      aria-modal="true"
      aria-hidden={!open ? 'true' : undefined}
      aria-label={t('gifts.popularityTitle')}
      data-ad-owner="popularity-sheet"
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onPointerCancel={stop}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
      onTouchCancel={stop}
      style={backdropStyle}
    >
      {/* طبقة خلفية معتمة عند فتح النافذة */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
      />

      <section
        className="popularity-sheet-panel fixed left-0 right-0 bottom-0 z-[2010] h-[90dvh] max-h-[90dvh] rounded-t-[24px] bg-[#121214] overflow-hidden flex flex-col shadow-2xl"
        style={panelEnterStyle}
        onClick={stop}
        onPointerDown={stop}
        onPointerMove={stop}
        onPointerUp={stop}
        onPointerCancel={stop}
        onTouchStart={stop}
        onTouchMove={stop}
        onTouchEnd={stop}
        onTouchCancel={stop}
      >
        {/* مقبض السحب في المنتصف */}
        <div
          className="popularity-sheet-handle-area flex justify-center pt-[clamp(2px,0.5dvh,6px)] pb-[clamp(2px,0.5dvh,6px)]"
          onClickCapture={onClickCapture}
          onPointerDown={event => {
            event.stopPropagation();
            onPointerDown(event);
          }}
          onTouchStart={event => {
            event.stopPropagation();
            onTouchStart(event);
          }}
          onTouchMove={event => {
            event.stopPropagation();
            onTouchMove(event);
          }}
          onTouchEnd={event => {
            event.stopPropagation();
            onTouchEnd(event);
          }}
          onTouchCancel={event => {
            event.stopPropagation();
            onTouchCancel();
          }}
        >
          <span className="popularity-sheet-handle-bar w-12 h-1.5 rounded-full bg-zinc-600" aria-hidden="true" />
        </div>

        {/* رأس النافذة: زر إغلاق في أقصى اليسار وعنوان مركزي */}
        <header className="relative flex shrink-0 items-center px-4 py-[clamp(4px,0.8dvh,12px)]">
          <button
            type="button"
            onClick={onClose}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 rounded-full p-1.5 text-zinc-400 transition hover:bg-[#2A2A2E] hover:text-white"
            aria-label={t('gifts.closePopularity')}
          >
            <X size={20} />
          </button>
          <h2 className="flex-1 text-center text-lg font-bold text-white">{t('gifts.popularityTitle')}</h2>
        </header>

        {/* إعلان Native Banner داخل النافذة أسفل العنوان: مساحة محجوزة بحجمه،
            ولا يغطي شبكة الهدايا ولا زر الإرسال. */}
        <PopularityAdBanner open={open} />

        {/* المحتوى: مسافة رأسية مرنة حسب ارتفاع الشاشة، وكل العناصر الرئيسية
            تظهر عند الفتح على الهواتف المستهدفة بلا تمرير. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 space-y-[clamp(6px,1.1dvh,12px)] pb-[clamp(6px,1dvh,12px)] pt-[clamp(2px,0.6dvh,6px)]">
          {/* ===== بطاقة وسم الشعبية ===== */}
          <div className="rounded-xl border border-[#333] bg-[#101012] p-[clamp(8px,1.3dvh,12px)]">
            <div className="flex flex-row justify-between gap-2">
              <h3 className="text-right text-xs font-semibold text-zinc-400">
                {t('gifts.totalPopularity')}
              </h3>
              {(isOwner || canReadHistory) && (
                <button
                  type="button"
                  disabled={sending || showLog}
                  onClick={() => setShowLog(true)}
                  className="rounded-lg border border-[#3A3A3E] bg-[#1A1A1E] px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 hover:bg-[#2A2A2E]"
                  aria-label={t('gifts.openHistoryAria')}
                >
                  {t('gifts.history')}
                </button>
              )}
            </div>
            <div className="mt-1 text-right">
              <span className="text-[clamp(22px,3.4dvh,30px)] font-black leading-tight text-white tabular-nums">
                {formatPopularity(popularity)}
              </span>
              {(isOwner || canReadHistory) && (
                <p className="text-xs text-zinc-500">
                  {t('gifts.receivedCount', { count: totalReceived })}
                </p>
              )}
              {!isOwner && !canReadHistory && (
                <p className="text-xs text-zinc-500">{t('gifts.historyPrivate')}</p>
              )}
            </div>
          </div>

          {/* ===== الرصيد والشحن: رصيد + زرا شحن/اكسب مجاناً موحّدان ===== */}
          <div className="flex flex-col gap-2">
            <div
              dir={direction}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#3A3A3E] bg-[#1A1A1E] px-2.5 py-[clamp(4px,0.8dvh,6px)] text-white"
              aria-label={t('gifts.coinBalance')}
            >
              <span
                className="flex items-center gap-1 text-sm font-bold leading-none tabular-nums"
                title={walletBalanceBreakdown(wallet) || t('gifts.readingBalance')}
              >
                <GoldCoin size={14} />
                <span data-wallet-balance>{walletBalanceLabel(wallet)}</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled
                onClick={onRecharge}
                title={t('gifts.rechargeUnavailableShort')}
                className="popularity-action-button flex flex-1 min-w-0 items-center justify-center gap-1.5 h-11 rounded-xl border border-[#3A3A3E] bg-[#1A1A1E] px-3 text-sm font-bold text-white/70 transition disabled:opacity-70 hover:bg-[#222226]"
              >
                <Plus size={14} className="opacity-80" />
                <span className="leading-none">{t('gifts.recharge')}</span>
              </button>

              {/* زر الربح المجاني: نفس مكوّن الإعدادات (إعلان مكافأة + SSV). */}
              {!freeGiftAccess && (
                <div className={cn('min-w-0', sending ? 'pointer-events-none opacity-50' : undefined)}>
                  <EarnFreeAdButton
                    currentUserId={currentUserId}
                    className="popularity-action-button flex w-full items-center justify-center gap-1.5 h-11 whitespace-nowrap rounded-xl border border-[#3A3A3E] bg-[#1A1A1E] px-3 text-sm font-bold text-[#22C55E] transition hover:bg-[#222226] disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>
              )}
              {freeGiftAccess && (
                <div className="flex-1 text-xs text-emerald-400 text-center self-center">
                  {t('gifts.freeWithAdminAccess')}
                </div>
              )}
            </div>
          </div>

          {/* ===== شبكة الهدايا (مخفية عن المالك لمنع إهداء النفس) ===== */}
          {!isOwner && (
            <>
          <p className="text-xs text-zinc-500 text-right">
            {t('gifts.chooseGiftHint')}
          </p>
          <div className="grid grid-cols-3 gap-[clamp(6px,1dvh,8px)]">
            {catalogLoading ? (
              <ListSkeleton count={6} compact className="px-1" />
            ) : (
              giftSlots.map((gift, index) => {
                if (!gift) {
                  return (
                    <div
                      key={index}
                      className="rounded-xl border border-[#222]/40 bg-[#0B0C0E]/60 p-[clamp(4px,0.9dvh,6px)]"
                    />
                  );
                }
                const unaffordable = freeGiftAccess ? false : gift.price > balance;
                const selected = selectedGift?.id === gift.id;
                return (
                  <button
                    key={gift.id}
                    type="button"
                    disabled={unaffordable || attempt !== null}
                    onClick={() => toggleGift(gift)}
                    aria-pressed={selected ? 'true' : 'false'}
                    className={cn(
                      'flex flex-col items-center justify-start gap-[clamp(3px,0.6dvh,6px)] p-[12px_8px] rounded-xl border transition duration-200',
                      selected
                        ? `bg-[#F472B6]/10 border-[#F472B6]/60`
                        : unaffordable
                          ? 'border-transparent opacity-50 bg-[#0B0C0E]/40'
                          : 'border-transparent hover:border-[#3A3A3E]/60 hover:bg-[#151517]/60'
                    )}
                  >
                    <div className="shrink-0 flex h-[84px] w-full items-center justify-center overflow-hidden bg-transparent">
                      <GiftVisual
                        name={gift.name}
                        imageUrl={gift.image_url}
                        variant="catalog"
                        active={open}
                        replayKey={selected ? 'selected' : 'idle'}
                      />
                    </div>
                    <span className="text-xs font-semibold text-white line-clamp-1 text-center leading-snug">
                      {getGiftDisplayName(gift.name)}
                    </span>
                    <span className="flex items-center justify-center gap-0.5 text-xs font-semibold text-[#FBBF24]">
                      {freeGiftAccess ? t('gifts.free') : (<><GoldCoin size={12} /><span>{gift.price}</span></>)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
            </>
          )}

          {/* ملخص الهدية المختارة: خارج منطقة التمرير، ظاهر دائماً فوق زر الإرسال */}

        </div>

        {/* ===== زر إرسال الهدية: ثابت داخل النافذة، ظاهر فور الفتح بلا تمرير (مخفى عن المالك) ===== */}
        {!isOwner && (
        <div className="shrink-0 border-t border-white/10 bg-[#121214] px-4 pt-[clamp(4px,0.9dvh,8px)] pb-[max(10px,env(safe-area-inset-bottom))]">
          {/* ملخص الهدية المختارة: خارج منطقة التمرير — الاسم والسعر بالعملة
              الذهبية ونقاط الشعبية ظاهرة دائماً فوق زر الإرسال. */}
          {selectedGift && !sending && (
            <div className="mb-[clamp(4px,0.8dvh,8px)] flex items-center justify-between gap-2 rounded-xl border border-[#3A3A3E] bg-[#121214]/80 p-[clamp(6px,1dvh,8px)] text-right">
              <span className="flex min-w-0 flex-col gap-0.5 text-right">
                <span className="text-sm font-semibold text-white">
                  {getGiftDisplayName(selectedGift.name)}
                </span>
                <span className="text-xs text-zinc-500">
                  {t('gifts.pointsForRecipient', { count: selectedGift.popularity_points })}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[#FBBF24] font-semibold">
                {freeGiftAccess ? t('gifts.free') : (<>{t('gifts.price')} {selectedGift.price}<GoldCoin size={13} /></>)}
              </span>
            </div>
          )}
          <button
            type="button"
            disabled={!selectedGift || sending || (!freeGiftAccess && selectedGift.price > balance)}
            onClick={handleSend}
            style={{ background: 'linear-gradient(135deg, #E11D48, #BE123C)' }}
            className="w-full rounded-xl py-[clamp(8px,1.5dvh,12px)] text-sm font-bold text-white shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {!selectedGift ? (
              t('gifts.chooseGiftToSend')
            ) : sending ? (
              <>
                <svg
                  className="w-4 h-4 mr-1.5 animate-spin"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                {t('gifts.sending')}
              </>
            ) : attempt?.status === 'inconclusive' ? (
              t('gifts.retrySend')
            ) : (
              <span className="inline-flex items-center justify-center gap-1">
                {freeGiftAccess ? t('gifts.sendGiftFree') : (<>{t('gifts.sendGiftWithPrice', { price: selectedGift.price })}<GoldCoin size={14} /></>)}
              </span>
            )}
          </button>
        </div>
        )}
      </section>

      {/* ===== الهدية المميزة: طبقة عرض مستقلة في منتصف النافذة ===== */}
      {featuredVisible && featuredGift && (
        <div
          data-featured-popularity-gift
          data-gift-id={featuredGift.gift?.id ?? featuredGift.gift_id}
          style={{
            position: 'fixed',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            zIndex: 2050,
            animation: 'featured-popularity-gift 2200ms ease-out forwards',
          }}
          aria-hidden="true"
        >
          <div style={{ width: 120, height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <GiftVisual
              name={featuredGift.gift?.name}
              imageUrl={featuredGift.gift?.image_url}
              variant="catalog"
              active={open}
            />
          </div>
        </div>
      )}

      <style>{`
        @keyframes featured-popularity-gift {
          0% { opacity: 0; transform: translate(-50%, -40%) scale(0.85); }
          20% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
          70% { opacity: 1; transform: translate(-50%, -65%) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -85%) scale(0.9); }
        }
      `}</style>
    </div>
  );

  // نافذة السجل الثانية (فوق النافذة الرئيسية، مستوى ظهور أعلى)
  const logRoot = (
    <div
      className={cn('popularity-sheet-overlay fixed inset-0 z-[2060]', !showLog ? 'pointer-events-none' : undefined)}
      dir={direction}
      role="dialog"
      aria-modal="true"
      aria-hidden={!showLog ? 'true' : undefined}
      aria-label={t('gifts.historyTitle')}
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onPointerCancel={stop}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
      onTouchCancel={stop}
      style={logBackdropStyle}
    >
      <div
        className="absolute inset-0 bg-black/60"
        onClick={closeLog}
      />

      <section
        className="popularity-sheet-panel fixed left-0 right-0 bottom-0 z-[2070] h-[68dvh] max-h-[68dvh] rounded-t-[24px] bg-[#121214] overflow-hidden flex flex-col shadow-2xl"
        style={logPanelEnterStyle}
        onClick={stop}
        onPointerDown={stop}
        onPointerMove={stop}
        onPointerUp={stop}
        onPointerCancel={stop}
        onTouchStart={stop}
        onTouchMove={stop}
        onTouchEnd={stop}
        onTouchCancel={stop}
      >
        <div
          className="popularity-sheet-handle-area flex justify-center pt-1 pb-1"
          onClickCapture={logOnClickCapture}
          onPointerDown={event => {
            event.stopPropagation();
            logOnPointerDown(event);
          }}
          onTouchStart={event => {
            event.stopPropagation();
            logOnTouchStart(event);
          }}
          onTouchMove={event => {
            event.stopPropagation();
            logOnTouchMove(event);
          }}
          onTouchEnd={event => {
            event.stopPropagation();
            logOnTouchEnd(event);
          }}
          onTouchCancel={event => {
            event.stopPropagation();
            logOnTouchCancel();
          }}
        >
          <span className="popularity-sheet-handle-bar w-12 h-1.5 rounded-full bg-zinc-600" aria-hidden="true" />
        </div>

        <header className="relative flex shrink-0 items-center px-4 py-3">
          <button
            type="button"
            onClick={closeLog}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 rounded-full p-1.5 text-zinc-400 transition hover:bg-[#2A2A2E] hover:text-white"
            aria-label={t('gifts.closeHistory')}
          >
            <X size={20} />
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={toggleHideHistory}
              disabled={hideSaving}
              aria-pressed={hideHistory}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-20 rounded-full border border-[#3A3A3E] bg-[#1A1A1E] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2A2A2E] disabled:opacity-50"
            >
              {hideSaving ? t('gifts.saving') : hideHistory ? t('gifts.showHistory') : t('gifts.hideHistory')}
            </button>
          )}
          {hideError && (
            <span className="absolute right-4 top-full mt-1 text-xs text-red-400">{hideError}</span>
          )}
          <h2 className="flex-1 text-center text-lg font-bold text-white">
            {t('gifts.historyTitle')}
          </h2>
        </header>

        <div ref={logScrollRef} className="flex-1 overflow-y-auto px-3 space-y-2 pb-[env(safe-area-inset-bottom)] pt-1">
          {loading ? (
            <ListSkeleton count={5} compact className="px-1" />
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <p className="text-sm text-zinc-500">
                {!isOwner && !canReadHistory
                  ? t('gifts.historyPrivateAccount')
                  : t('gifts.historyEmpty')}
              </p>
            </div>
          ) : (
            <ul className="space-y-1">
              {items.map(item => {
                const gift = item.gift;
                const sender = item.sender;
                const senderId = sender?.id;
                const handleOpenSender = () => {
                  if (!senderId) return;
                  // حفظ موضع التمرير وسياق العودة قبل المغادرة.
                  const scrollTop = pendingLogScrollTopRef.current || (logScrollRef.current?.scrollTop ?? 0);

                  const loadedPage = page;
                  try {
                    window.history.replaceState(
                      {
                        ...window.history.state,
                        aaniOverlayRestore: {
                          type: 'popularity-gifts',
                          targetUserId: userId,
                          logOpen: true,
                          scrollTop,
                          loadedPage,
                        },
                      },
                      '',
                    );
                  } catch {
                    /* تجاهل فشل التاريخ */
                  }
                  // إغلاق السجل والنوافذ without consuming history entry needed for restore.
                  releaseOverlayBackForNavigation();
                  releaseOverlayBackForNavigation();

                  closeLog();
                  onClose();
                };
                return (
                  <li
                    key={item.id}
                    className="flex items-center gap-2 rounded-lg border border-transparent p-2 hover:border-[#3A3A3E]/60 transition"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2 text-right">
                      {senderId ? (
                        <Link
                          href={`/profile/${encodeURIComponent(senderId)}`}
                          onPointerDown={() => {
                            pendingLogScrollTopRef.current = logScrollRef.current?.scrollTop ?? 0;
                          }}
                          onClick={handleOpenSender}
                          className="flex min-w-0 items-center gap-2 transition hover:opacity-90"
                          aria-label={t('gifts.openSenderProfile', { name: sender ? displayName(sender) : t('gifts.sender') })}
                        >
                          <Avatar profile={sender} />
                          <p className="text-sm font-semibold text-white text-right truncate">
                            {sender ? displayName(sender) : t('gifts.sender')}
                          </p>
                        </Link>
                      ) : (
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar profile={sender} />
                          <p className="text-sm font-semibold text-white text-right truncate">
                            {sender ? displayName(sender) : t('gifts.sender')}
                          </p>
                        </div>
                      )}
                      <p className="text-xs text-zinc-400 text-right truncate min-w-0 flex-1">
                        {gift ? `${getGiftDisplayName(gift.name)} · ${t('gifts.pointsLabel', { count: gift.popularity_points })}` : t('gifts.gift')}
                      </p>
                    </div>
                    <p className="text-xs text-zinc-500 shrink-0 text-left">
                      {formatDate(item.created_at)}
                    </p>
                    {/* الهدية مباشرة على خلفية السجل: بلا مربع أو بطاقة أو دائرة
                        أو خلفية أو إطار. GiftVisual يحدد الرسم/الصورة/الرمز. */}
                    <div className="shrink-0 bg-transparent">
                      <GiftVisual
                        name={gift?.name}
                        imageUrl={gift?.image_url}
                        variant="history"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="w-full rounded-xl border border-[#3A3A3E] bg-[#1A1A1E] px-3 py-2 text-sm text-right transition disabled:opacity-60 hover:bg-[#1A1A1E]/80"
            >
              {loadingMore ? t('common.loading') : t('gifts.loadMore')}
            </button>
          )}
        </div>
      </section>
    </div>
  );

  if (!open && !exiting && !showLog && !exitingLog) return null;

  return createPortal(
    <>
      {(!open && !exiting) ? null : sheetRoot}
      {(showLog || exitingLog) ? logRoot : null}
    </>,
    document.body
  );
}
