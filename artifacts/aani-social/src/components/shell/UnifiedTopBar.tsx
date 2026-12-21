import { useEffect, useRef, useState, type CSSProperties, type TouchEvent as ReactTouchEvent } from 'react';
import { Link } from 'wouter';
import { Bell, Plus, Settings } from 'lucide-react';

import AaniBrandLogo from '@/components/AaniBrandLogo';
import AaniWordmark from '@/components/AaniWordmark';

type UnifiedTopBarProps = {
  hidden: boolean;
  /**
   * الرئيسية: الشريط (ومعه شريط القصص) جزء من تدفق الصفحة الطبيعية —
   * يتحرك مع التمرير ولا يُخفى بحركة أو حالة is-hidden ولا يُنشئ مساحة تعويضية.
   */
  naturalFlow?: boolean;
  unreadCount: number;
  /** إظهار زر «الأشخاص القريبون» — الشاشة الرئيسية فقط */
  showNearbyButton: boolean;
  onOpenNearby: () => void;
  /**
   * هل يُعرض شريط القصص داخل هذا الشريط؟ الشريط يُحجز هنا كموضع عرض فقط:
   * StoriesBar يبقى مُركَّباً دائماً في مستضيفه داخل Shell ويُرسل شريطه هنا
   * عبر بوابة، فلا تتوقف دورة حياة عارض القصص على ظهور هذا الشريط.
   */
  showStories?: boolean;
  showSettingsButton: boolean;
  onOpenSettings: () => void;
  onOpenNotifications: () => void;
  onOpenCreatePost: () => void;
  onRefresh: () => Promise<void>;
};

type RefreshPhase = 'idle' | 'pulling' | 'ready' | 'loading';

export default function UnifiedTopBar({
  hidden,
  naturalFlow = false,
  unreadCount,
  showNearbyButton,
  onOpenNearby,
  showStories,
  showSettingsButton,
  onOpenSettings,
  onOpenNotifications,
  onOpenCreatePost,
  onRefresh,
}: UnifiedTopBarProps) {
  const [refreshPhase, setRefreshPhase] = useState<RefreshPhase>('idle');
  const [pullDistance, setPullDistance] = useState(0);
  const refreshTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const refreshBusyRef = useRef(false);
  const refreshTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
  }, []);

  const resetRefreshPull = () => {
    refreshTouchStartRef.current = null;
    setRefreshPhase('idle');
    setPullDistance(0);
  };

  const handleRefreshTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (!showStories || hidden || refreshBusyRef.current || event.touches.length !== 1) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('button, a, input, textarea, select, [role="dialog"], [contenteditable="true"], .unified-story-item')) return;

    const header = event.currentTarget.querySelector('.unified-top-header');
    const touch = event.touches[0];
    if (!header || !touch) return;
    const headerBounds = header.getBoundingClientRect();
    const barBounds = event.currentTarget.getBoundingClientRect();
    const scrollTop = Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0, document.body.scrollTop || 0);
    if (
      scrollTop > 2
      || touch.clientY < headerBounds.bottom - 16
      || touch.clientY > headerBounds.bottom + 16
      || Math.abs(touch.clientX - (barBounds.left + barBounds.width / 2)) > 76
    ) return;

    refreshTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
    setPullDistance(0);
    setRefreshPhase('pulling');
  };

  const handleRefreshTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = refreshTouchStartRef.current;
    const touch = event.touches[0];
    if (!start || !touch || event.touches.length !== 1 || refreshBusyRef.current) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (deltaY <= 0 || deltaY < Math.abs(deltaX) * 0.6) {
      setPullDistance(0);
      setRefreshPhase('pulling');
      return;
    }

    if (event.cancelable) event.preventDefault();
    const distance = Math.min(96, deltaY);
    setPullDistance(distance);
    setRefreshPhase(distance >= 60 ? 'ready' : 'pulling');
  };

  const handleRefreshTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = refreshTouchStartRef.current;
    refreshTouchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || refreshBusyRef.current) {
      resetRefreshPull();
      return;
    }

    const deltaY = touch.clientY - start.y;
    const deltaX = touch.clientX - start.x;
    if (deltaY < 60 || deltaY < Math.abs(deltaX) * 0.6) {
      resetRefreshPull();
      return;
    }

    refreshBusyRef.current = true;
    setPullDistance(60);
    setRefreshPhase('loading');
    const startedAt = Date.now();
    void Promise.resolve().then(onRefresh).finally(() => {
      const delay = Math.max(0, 650 - (Date.now() - startedAt));
      refreshTimerRef.current = window.setTimeout(() => {
        refreshBusyRef.current = false;
        refreshTimerRef.current = null;
        setRefreshPhase('idle');
        setPullDistance(0);
      }, delay);
    });
  };

  const handleRefreshTouchCancel = () => resetRefreshPull();

  return (
    <>
      <div
        className={`unified-top-bar${naturalFlow ? ' natural-flow' : ''}${!naturalFlow && hidden ? ' is-hidden' : ''}`}
        dir="rtl"
        onTouchStartCapture={handleRefreshTouchStart}
        onTouchMoveCapture={handleRefreshTouchMove}
        onTouchEndCapture={handleRefreshTouchEnd}
        onTouchCancelCapture={handleRefreshTouchCancel}
      >
        {showStories && (
          <div
            className={`refresh-zone${refreshPhase === 'idle' ? '' : ` ${refreshPhase}`}`}
            role={refreshPhase === 'loading' ? 'status' : undefined}
            aria-label={refreshPhase === 'loading' ? 'جارٍ تحديث المحتوى' : undefined}
          >
            <div
              className="refresh-icon-wrapper"
              style={{ '--refresh-translate-y': `${Math.min(10, pullDistance / 6)}px` } as CSSProperties}
            >
              <AaniBrandLogo className="refresh-logo" background />
              <span className="spinner-circle" aria-hidden="true" />
            </div>
          </div>
        )}
        <header className="unified-top-header">
          {/* زر الأشخاص القريبون: أول عنصر في الصف = أقصى اليمين في RTL،
              مصفوف على نفس خط الوسط مع الشعار وأزرار (+ وجرس) — أيقونة شفافة بلا خلفية */}
          {showNearbyButton && (
            <button
              type="button"
              aria-label="الأشخاص القريبون"
              aria-haspopup="dialog"
              className="unified-nearby-button"
              onClick={onOpenNearby}
            >
              <svg
                width="30"
                height="30"
                viewBox="0 0 100 100"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                {/* دبوس الموقع الأبيض */}
                <path
                  d="M50 10 C30 10 15 25 15 45 C15 68 50 90 50 90 C50 90 85 68 85 45 C85 25 70 10 50 10 Z"
                  fill="#FFFFFF"
                />
                {/* مجموعة الأشخاص السوداء داخل الدبوس */}
                <circle cx="50" cy="36" r="6" fill="#000000" />
                <path
                  d="M40 50 C40 44 44 42 50 42 C56 42 60 44 60 50 L60 53 L40 53 Z"
                  fill="#000000"
                />
                <circle cx="36" cy="40" r="4.5" fill="#000000" />
                <path
                  d="M29 51 C29 46 32 45 36 45 C38 45 40 46 41 47 L38 52 L29 52 Z"
                  fill="#000000"
                />
                <circle cx="64" cy="40" r="4.5" fill="#000000" />
                <path
                  d="M71 51 C71 46 68 45 64 45 C62 45 60 46 59 47 L62 52 L71 52 Z"
                  fill="#000000"
                />
              </svg>
            </button>
          )}
          <Link href="/feed" className="unified-profile-section" aria-label="Ani آني">
            {/* الشعار الكامل Ani في منتصف الهيدر الرئيسي وحده (A ثم n ثم i) — أما
                شعار التحديث ومؤشر السحب فيبقيان الرمز المفرد AaniBrandLogo. */}
            <AaniWordmark className="unified-wordmark-logo" />
          </Link>

          <div className="unified-actions-section">
            {showSettingsButton && (
              <button
                type="button"
                aria-label="الإعدادات"
                aria-haspopup="dialog"
                className="unified-settings-button"
                onClick={onOpenSettings}
              >
                <Settings size={19} strokeWidth={1.8} />
              </button>
            )}
            <button
              type="button"
              aria-label="الإشعارات"
              aria-haspopup="dialog"
              className="unified-icon-button"
              onClick={onOpenNotifications}
            >
              <Bell size={24} strokeWidth={1.75} />
              {unreadCount > 0 && (
                <span className="unified-unread-count">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label="إضافة"
              className="unified-add-button"
              onClick={onOpenCreatePost}
            >
              <Plus size={22} strokeWidth={2.5} />
            </button>
          </div>
        </header>
        {/* موضع شريط القصص: StoriesBar يُرسل شريطه هنا عبر بوابة، فيبقى هو
            نفسه مُركَّباً في كل الصفحات مع عارضه بدل أن يختفي مع هذا الشريط. */}
        {showStories && <div id="unified-stories-slot" className="unified-stories-slot" />}
      </div>
      {!naturalFlow && (
        <div
          className={`unified-top-bar-spacer${showStories ? ' has-stories' : ''}`}
          aria-hidden="true"
        />
      )}
    </>
  );
}
