import { Link } from 'wouter';
import { Bell, Plus, Settings } from 'lucide-react';

import AaniWordmark from '@/components/AaniWordmark';
import { usePullRefresh } from '@/hooks/usePullRefresh';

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
  // السحب للتحديث من الهيدر (ومنطقة شريط القصص) يستعمل خطاف السحب المشترك نفسه
  // (العتبة والمحور والسير وشرط بداية الصفحة) بجانب إيماءة كامل مساحة محتوى
  // الرئيسية في FeedPage: لا تكرار للطلب ولا منع للتمرير، والعرض لمؤشر Ani
  // الموحّد في Shell وحده.
  const pullRefreshHandlers = usePullRefresh({
    onRefresh: () => {
      // يبدأ التحديث الفعلي وحده (requestContentRefresh في Shell): مؤشر Ani يظهر
      // معه ويختفي بانتهاء الجلب — بلا مؤقّت شكلي ولا دائرة انتظار هنا.
      void onRefresh();
    },
    enabled: Boolean(showStories) && !hidden,
  });

  return (
    <>
      <div
        className={`unified-top-bar${naturalFlow ? ' natural-flow' : ''}${!naturalFlow && hidden ? ' is-hidden' : ''}`}
        dir="rtl"
        onTouchStart={pullRefreshHandlers.onTouchStart}
        onTouchMove={pullRefreshHandlers.onTouchMove}
        onTouchEnd={pullRefreshHandlers.onTouchEnd}
        onTouchCancel={pullRefreshHandlers.onTouchCancel}
      >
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
            {/* الشعار الكامل Ani في منتصف الهيدر الرئيسي وحده (A ثم n ثم i)؛
                ومؤشر التحديث المتحرك شعار Ani صغير مستقل في Shell تحت الهيدر. */}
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
