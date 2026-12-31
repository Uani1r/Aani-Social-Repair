import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useTheme } from 'next-themes';
import { Toaster, toast } from 'sonner';
import { Route, Router as WouterRouter, Switch } from 'wouter';

import GlobalErrorToast from '@/components/GlobalErrorToast';
import DefaultAvatar from '@/components/DefaultAvatar';
import AaniBrandLogo from '@/components/AaniBrandLogo';
import { SkeletonBlock, SkeletonCircle, SkeletonLine } from '@/components/Skeletons';
import type { Profile } from '@/lib/types';
import AaniWelcomeAnimation from '@/components/branding/AaniWelcomeAnimation';
import {
  aaniWelcomeAlreadyShown,
  markAaniWelcomeShown,
} from '@/components/branding/aaniWelcomeTimeline';
import PublishErrorPanel, { PublishErrorBadge } from '@/components/PublishErrorPanel';
import { TooltipProvider } from '@/components/ui/tooltip';
import CommentsDrawer from '@/components/CommentsDrawer';
import PasswordRecoverySheet from '@/components/PasswordRecoverySheet';
import NotificationsModal from '@/components/NotificationsModal';
import NotificationBanner from '@/components/NotificationBanner';
import Shell from '@/components/Shell';
import StoriesBar from '@/components/StoriesBar';
import { AuthPage } from '@/pages/AuthPage';
import FeedPage from '@/pages/FeedPage';
import MessagesPage from '@/pages/MessagesPage';
import RouteNotFound from '@/components/RouteNotFound';
import NotFound from '@/pages/not-found';
import OnboardingPage from '@/pages/OnboardingPage';
import LegalPage, { readLegalDocumentFromPath } from '@/pages/legal';
import PostDetailPage from '@/pages/PostDetailPage';
import ProfilePage from '@/pages/ProfilePage';
import ProfileVisitorsScreen from '@/features/profile-visitors/ProfileVisitorsScreen';
import SupportChatPage from '@/features/support/SupportChatPage';
import AccountSettingsPage from '@/pages/AccountSettingsPage';
import QiPurchasesPage from '@/pages/QiPurchasesPage';
import ReelsPage from '@/pages/ReelsPage';
import SearchPage from '@/pages/SearchPage';
import AdminSandbox from '@/pages/AdminSandbox';
import AdminPanel from '@/features/admin-panel/components/AdminPanel';
import ReportTargetOpener from '@/features/admin-panel/components/console/ReportTargetOpener';
import SuspensionScreen from '@/features/admin-panel/components/SuspensionScreen';
import { useMySuspension } from '@/features/admin-panel/hooks/useMySuspension';
import { resolveSuspensionGate } from '@/features/admin-panel/services/suspensionGate';
import FounderPanel from '@/features/core-accounts/components/FounderPanel';
import { FinancialInventoryPage } from '@/features/core-accounts/treasury-inventory';
import AdminDashboard from '@/features/core-accounts/components/AdminDashboard';
import OfficialComposer from '@/features/core-accounts/components/OfficialComposer';
import useAppSession from '@/hooks/useAppSession';
import useMfaGate from '@/hooks/useMfaGate';
import MfaChallengePage from '@/pages/MfaChallengePage';
import {
  attachForegroundNotificationsOnStartup,
  registerPushNotificationsForNative,
} from '@/lib/pushNotifications';
import { createNativePushManager } from '@/lib/pushNative';
import { createCapacitorNativePushBridge } from '@/lib/capacitorPushBridge';
import { resetNotificationBanners } from '@/lib/notificationBanner';
import { useModalBodyScrollLock } from '@/hooks/useModalBodyScrollLock';
import { useInteractionRealtime } from '@/lib/interactions';
import type { StoryRow as StoryDmCardStory } from '@/components/StoryDmCard';
import { readLocalUserPreferences, saveLocalUserPreferences, userPreferencesFromProfile } from '@/lib/userPreferences';
import {
  applyFontSettings,
  readLocalFontPreference,
  readLocalFontSize,
  readStoredLocalFontPreference,
  resolveFontPreference,
} from '@/lib/fontPreferences';
import { AUTH_GATE_MESSAGES, resolveAuthGate } from '@/lib/authGate';
import { fullNameFromProvider, onboardingIsComplete, suggestedUsernameFromProvider } from '@/lib/onboarding';
import { PROFILE_COMPLETION_MESSAGES } from '@/lib/profileCompletion';
import '@/index.css';

/**
 * شاشة انتظار واحدة بشعار آني الرسمي (المكوّن المشترك AaniBrandLogo) — تُستخدم
 * في شاشات التحميل بدل نص «آني Aani».
 */
function BrandLoadingScreen() {
  return (
    <div className="loading-screen">
      <AaniBrandLogo className="loading-brand-logo" background />
    </div>
  );
}

/**
 * فشل استعادة الجلسة من آلية Supabase نفسها: حالة غير محسومة، لا تسجيل خروج
 * ولا دخول بلا جلسة. هيكل انتظار مع إعادة محاولة (تُعاد تلقائياً عند عودة الاتصال).
 */
function SessionRestoreScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      dir="rtl"
      className="loading-screen"
      role="status"
      aria-label="جارٍ استعادة الجلسة…"
      data-testid="session-restore-screen"
      style={{ padding: '24px', textAlign: 'center', lineHeight: 1.9 }}
    >
      <AaniBrandLogo className="loading-brand-logo" background />
      <div
        aria-hidden="true"
        style={{ marginTop: '16px', width: '100%', maxWidth: '360px', display: 'flex', flexDirection: 'column', gap: '12px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <SkeletonCircle className="h-12 w-12" />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <SkeletonLine width="w-1/2" />
            <SkeletonLine width="w-1/3" />
          </div>
        </div>
        <SkeletonBlock className="h-28 w-full rounded-2xl" />
        <SkeletonLine width="w-full" />
        <SkeletonLine width="w-5/6" />
      </div>
      <button
        type="button"
        data-testid="session-restore-retry"
        style={{ marginTop: '16px', padding: '12px 20px' }}
        onClick={onRetry}
      >
        إعادة المحاولة
      </button>
    </div>
  );
}

/**
 * معاينة Offline آمنة للقراءة فقط: تعرض الهوية المحفوظة من الخادم سابقاً
 * وبياناتها العامة الدنيا، وهياكل Skeleton لبقية المحتوى. لا تُركَّب القشرة
 * ولا الصفحات المحمية ولا أدوات الإدارة/المالية، ولا تعرض أي عملية كتابة.
 */
function OfflinePreviewScreen({ profile, onRetry }: { profile: Profile | null; onRetry: () => void }) {
  const name = profile?.full_name || profile?.display_name || profile?.username || '';
  const username = profile?.username ? `@${profile.username.replace(/^@+/, '')}` : '';
  return (
    <div
      dir="rtl"
      className="loading-screen"
      role="status"
      data-testid="offline-preview"
      data-readonly="true"
      style={{ padding: '24px', lineHeight: 1.9, textAlign: 'right' }}
    >
      <div style={{ width: '100%', maxWidth: '520px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <AaniBrandLogo className="loading-brand-logo" background />
        </div>
        <div
          data-testid="offline-preview-profile"
          style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px', borderRadius: '16px', border: '1px solid rgba(255,255,255,.12)', background: 'rgba(255,255,255,.04)' }}
        >
          <div
            aria-hidden="true"
            style={{ width: '48px', height: '48px', flexShrink: 0 }}
          >
            <DefaultAvatar className="h-full w-full" />
          </div>
          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span data-testid="offline-preview-name" style={{ fontWeight: 700, fontSize: '15px', color: '#fafafa', overflowWrap: 'anywhere' }}>
              {name}
            </span>
            {username && (
              <span data-testid="offline-preview-username" dir="ltr" style={{ fontSize: '12px', color: '#a8a8a8' }}>
                {username}
              </span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <span
            data-testid="offline-preview-badge"
            style={{ padding: '4px 10px', borderRadius: '999px', border: '1px solid rgba(255,255,255,.18)', fontSize: '12px', color: '#fafafa' }}
          >
            معاينة دون اتصال
          </span>
          <button
            type="button"
            data-testid="offline-preview-retry"
            onClick={onRetry}
            style={{ padding: '8px 14px', borderRadius: '10px', border: '1px solid rgba(255,255,255,.18)', background: 'transparent', color: '#fafafa', cursor: 'pointer' }}
          >
            إعادة المحاولة
          </button>
        </div>
        <p data-testid="offline-preview-note" style={{ margin: 0, fontSize: '12px', color: '#a8a8a8' }}>
          البيانات المعروضة محفوظة من آخر تحميل ناجح لهذا الحساب. الوضع للقراءة فقط ولا يتيح النشر أو الرسائل أو التعديل حتى تعود الاتصال ويُتحقق من الحساب من الخادم.
        </p>
        <div aria-hidden="true" data-testid="offline-preview-skeleton" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <SkeletonBlock className="h-40 w-full rounded-2xl" />
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <SkeletonCircle className="h-10 w-10" />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <SkeletonLine width="w-1/2" />
              <SkeletonLine width="w-1/3" />
            </div>
          </div>
          <SkeletonBlock className="h-44 w-full rounded-2xl" />
          <SkeletonLine width="w-full" />
          <SkeletonLine width="w-2/3" />
        </div>
      </div>
    </div>
  );
}

/**
 * شاشة فشل تحميل الملف الشخصي: هيكل تحميل آمن بدل شاشة منع الدخول، فلا يبقى
 * المستخدم محجوباً عند انقطاع الشبكة. لا تُختلق حالة حساب ولا اكتمال تسجيل،
 * والمحاولة تُعاد تلقائياً عند عودة الاتصال، مع زرّي إعادة المحاولة والخروج.
 */
function ProfileLoadErrorScreen({ onRetry, onSignOut }: { onRetry: () => void; onSignOut: () => void }) {
  return (
    <div
      dir="rtl"
      className="loading-screen"
      role="status"
      aria-label={AUTH_GATE_MESSAGES.loading}
      data-testid="profile-loading-skeleton"
      style={{ padding: '24px', textAlign: 'center', lineHeight: 1.9 }}
    >
      <AaniBrandLogo className="loading-brand-logo" background />
      <div
        aria-hidden="true"
        style={{ marginTop: '16px', width: '100%', maxWidth: '360px', display: 'flex', flexDirection: 'column', gap: '12px' }}
      >
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <SkeletonCircle className="h-14 w-14" />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <SkeletonLine width="w-2/3" />
            <SkeletonLine width="w-1/2" />
          </div>
        </div>
        <SkeletonLine width="w-full" />
        <SkeletonLine width="w-5/6" />
      </div>
      <div style={{ marginTop: '16px', display: 'flex', gap: '12px', justifyContent: 'center' }}>
        <button type="button" style={{ padding: '12px 20px' }} onClick={onRetry}>
          {AUTH_GATE_MESSAGES.retry}
        </button>
        <button type="button" style={{ padding: '12px 20px' }} onClick={onSignOut}>
          {AUTH_GATE_MESSAGES.signOut}
        </button>
      </div>
    </div>
  );
}

/**
 * أداة «فحص نظام الإشعارات»: وحدة اختيارية (Standalone Module).
 *
 * `import.meta.glob` مقصود: إن حُذف مجلد الوحدة تصبح المجموعة فارغة، فلا
 * يكسر البناء ولا يتوقف التطبيق. العلم VITE_AANI_NOTIFICATION_DIAGNOSTICS
 * يُعطّلها كاملة، والصلاحية تُحسم في الخادم داخل الصفحة نفسها.
 */
const NOTIFICATION_DIAGNOSTICS_PAGE = '/src/modules/notification-diagnostics/NotificationDiagnosticsPage.tsx';
const notificationDiagnosticsPages = import.meta.glob('/src/modules/notification-diagnostics/NotificationDiagnosticsPage.tsx');

/** العلم يُقرأ هنا قبل أي تحميل: تعطيل الأداة لا يُحمّل وحدتها ولا يبدأ فحصاً. */
function isNotificationDiagnosticsRouteEnabled(): boolean {
  const raw: unknown = import.meta.env.VITE_AANI_NOTIFICATION_DIAGNOSTICS;
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes';
}

function NotificationDiagnosticsRoute() {
  const enabled = isNotificationDiagnosticsRouteEnabled();
  const [Page, setPage] = useState<ComponentType | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    const load = notificationDiagnosticsPages[NOTIFICATION_DIAGNOSTICS_PAGE];
    if (!load) {
      setMissing(true);
      return undefined;
    }
    let cancelled = false;
    void load()
      .then(module => {
        if (cancelled) return;
        const loaded = (module as { default?: ComponentType }).default;
        if (loaded) setPage(() => loaded);
        else setMissing(true);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  if (!enabled) return null;
  if (missing) return null;
  if (!Page) {
    return <BrandLoadingScreen />;
  }
  return <Page />;
}

function App() {
  useModalBodyScrollLock();
  const {
    authLoading,
    authResolved,
    sessionRestoreError,
    retrySessionRestore,
    user,
    profile,
    setProfile,
    signOut,
    passwordRecovery,
    clearPasswordRecovery,
    profileState,
    offlinePreview,
    onboarding,
    reloadProfile,
  } = useAppSession();

  // تسجيل الخروج يُلغي رمز هذا الجهاز أولاً ثم ينهي الجلسة. فشل الإلغاء لا
  // يُعرض كنجاح: تُبقى الجلسة قائمة وتظهر رسالة الفشل كي يُعاد المحاولة.
  const handleSignOut = useCallback(async () => {
    const outcome = await signOut();
    if (!outcome.ok) {
      toast.error(outcome.message);
      return;
    }
  }, [signOut]);
  const { setTheme, resolvedTheme } = useTheme();
  useInteractionRealtime(user?.id);

  // إذن الإشعارات من نظام الهاتف نفسه (Android/iOS) عند أول دخول ناجح
  // للحساب: بعد اجتياز كل بوابات App وظهور القشرة الرئيسية، لا قبلها.
  // موافقة النظام واحدة على مستوى الجهاز، وقرار الرفض يُحترم فلا يُعاد الطلب
  // عند كل تصيير أو إعادة فتح. وبلا إذن ممنوح أو نجاح تسجيل لا يُعرض نجاح؛
  // وعلى الويب لا يُطلب شيء هنا (مسار الويب الحالي يبقى كما هو).
  const nativePush = useMemo(() => createNativePushManager(
    createCapacitorNativePushBridge,
    async (userId, registration) => {
      const result = await registerPushNotificationsForNative(userId, registration);
      if (!result.ok) throw new Error(result.message);
    },
  ), []);

  // تبديل الحساب أو تسجيل الخروج: تُمسح بطاقات الإشعار ومؤقتاتها ومؤشرات
  // الضغط، فلا تظهر بطاقة حساب سابق لحساب جديد. المتجر عالمي (خارج مكوّن)،
  // فالمسح مطلوب صراحةً عند تغيّر المعرّف.
  useEffect(() => {
    resetNotificationBanners();
  }, [user?.id]);
  // تبديل الحساب أو الخروج يُبطل نتائج التسجيل السابقة ويسمح بتسجيل جديد.
  useEffect(() => {
    nativePush.setAccount(user?.id ?? null);
  }, [user?.id, nativePush]);
  // فرض التحقق بخطوتين: لا يُعرض التطبيق ولا محتواه قبل aal2 لمن فعّلها،
  // أياً كانت طريقة الدخول (بريد، اسم مستخدم، هاتف، Google أو Apple).
  const mfaGate = useMfaGate(user?.id);
  // حالة تعطيل المستخدم تُحلّ خادمياً؛ تُعرض شاشة التعطيل+الطعن فور تأكيد
  // التعطيل من الخادم (حتى داخل التطبيق). البوابة تُطبَّق على كل مستخدم مصادق
  // (بما فيهم الحساب الإداري): القرار لا يقرأ الدور ولا الصلاحية، والقرار الأمني
  // يبقى في الخادم. تمرير الهوية نفسها (لا Boolean) يضمن إعادة التحقق عند
  // الانتقال من حساب مصادق إلى آخر. انتظار الفحص أو فشل اتصال التحقق لا يحجب
  // واجهات التطبيق، ولا يُفسَّر الفشل كـ«غير معطّل» (الحالة تبقى error).
  const mySuspension = useMySuspension(user?.id ?? null);
  const suspensionGate = resolveSuspensionGate({
    enabled: Boolean(user?.id),
    state: mySuspension.state,
    hasData: Boolean(mySuspension.data),
  });
  const mfaFactorId = mfaGate.state.factors
    .find(factor => factor.factorType === 'totp' && factor.status === 'verified')?.id ?? '';

  // إشعارات الصفحة المفتوحة عند فتح التطبيق من جديد: رمز FCM قد يكون محفوظاً
  // من جلسة سابقة، فلا يُربط onMessage بعد إعادة الفتح إلا إذا أُعيد التسجيل من
  // زر التفعيل. هذا الربط لا يطلب إذناً ولا يسجّل رمزاً، ويحدث مرة واحدة في
  // عمر الصفحة (ولا يرمي: الفشل هنا لا يمسّ التطبيق ولا إشعارات الخلفية).
  useEffect(() => {
    void attachForegroundNotificationsOnStartup();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (!user?.id) {
      // بلا حساب: المحفوظ محلياً (الخط والحجم) يُطبّق كما هو، بلا كتابة جديدة.
      applyFontSettings(readLocalFontPreference(), readLocalFontSize());
      setTheme('dark');
      root.lang = 'ar';
      root.dir = 'rtl';
      return;
    }
    const preferences = userPreferencesFromProfile(profile, readLocalUserPreferences(user.id));
    saveLocalUserPreferences(user.id, preferences);
    // الاختيار المحلي الحديث (app_font_id) يسبق قيمة الحساب؛ ولو لم يوجد اختيار
    // محلي تُقرأ قيمة الحساب، و`alexandria` فيها هي الافتراضي القديم فتُقرأ
    // geeza-pro (بقية قيم الحساب مثل Cairo وTajawal تبقى كما هي).
    applyFontSettings(
      resolveFontPreference(profile?.font_preference, readStoredLocalFontPreference()),
      readLocalFontSize(),
    );
    setTheme(preferences.appearance);
    root.lang = preferences.language;
    root.dir = preferences.language === 'ar' ? 'rtl' : 'ltr';
  }, [user?.id, profile?.notification_settings, profile?.appearance_preference, profile?.language_preference, profile?.hd_uploads, profile?.data_saver, profile?.font_preference, setTheme]);
  const [selectedPostForComments, setSelectedPostForComments] = useState<string | null>(null);
  const [selectedCommentIdForComments, setSelectedCommentIdForComments] = useState<string | null>(null);
  const openComments = useCallback((postId: string, commentId?: string) => {
    setSelectedPostForComments(postId);
    setSelectedCommentIdForComments(commentId || null);
  }, []);
  const [pendingStoryReshare, setPendingStoryReshare] = useState<StoryDmCardStory | null>(null);
  const clearPendingStoryReshare = useCallback(() => setPendingStoryReshare(null), []);
  const [pendingProfileStoryOwnerId, setPendingProfileStoryOwnerId] = useState<string | null>(null);
  const [pendingStoryId, setPendingStoryId] = useState<string | null>(null);
  const clearPendingProfileStory = useCallback(() => {
    setPendingProfileStoryOwnerId(null);
    setPendingStoryId(null);
  }, []);
  const openNotificationStory = useCallback((storyId: string, ownerId: string) => {
    setPendingStoryId(storyId);
    setPendingProfileStoryOwnerId(ownerId);
  }, []);
  const openProfileStories = useCallback((ownerId: string) => {
    setPendingStoryId(null);
    setPendingProfileStoryOwnerId(ownerId);
  }, []);

  // فتح قصص الملف الشخصي من حلقته داخل ProfilePage عبر نفس مسار pending
  // الذي يستخدمه شريط القصص — لا حالة عارض مستقلة.
  useEffect(() => {
    const handleOpenProfileStories = (event: Event) => {
      const ownerId = (event as CustomEvent<{ ownerId?: unknown }>).detail?.ownerId;
      if (typeof ownerId === 'string' && ownerId) openProfileStories(ownerId);
    };
    window.addEventListener('aani:open-profile-stories', handleOpenProfileStories);
    return () => window.removeEventListener('aani:open-profile-stories', handleOpenProfileStories);
  }, [openProfileStories]);

  useEffect(() => {
    const preventNativeTextSelection = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
      event.preventDefault();
    };
    document.addEventListener('selectstart', preventNativeTextSelection, true);
    return () => document.removeEventListener('selectstart', preventNativeTextSelection, true);
  }, []);

  /**
   * بعد حفظ إكمال التسجيل: يُعاد تحميل الملف من Supabase، ولا يُنقل المستخدم
   * إلى /feed إلا بعد نجاح التحقق (ملف محمّل وحالة إكمال مؤكدة).
   */
  const handleOnboardingCompleted = useCallback(async () => {
    const outcome = await reloadProfile();
    if (outcome.ok && outcome.profileState === 'ready' && outcome.onboardingComplete) return { ok: true };
    return {
      ok: false,
      message: outcome.profileState === 'failed'
        ? AUTH_GATE_MESSAGES.profileLoadFailed
        : PROFILE_COMPLETION_MESSAGES.verifyFailed,
    };
  }, [reloadProfile]);

  // إكمال التسجيل يُقاس من قاعدة البيانات وحدها.
  const onboardingComplete = onboardingIsComplete(onboarding);

  // شاشات الشروط والخصوصية عامة: تُخدم قبل بوابة الجلسة وقبل الإكمال،
  // والرابط في نموذج الموافقة يفتح صفحة موجودة فعلاً.
  const legalDocument = readLegalDocumentFromPath(typeof window === 'undefined' ? '' : window.location.pathname);

  // بوابة واحدة: انتظار، تسجيل دخول، فشل ملف، إكمال تسجيل، ثم التطبيق.
  const gate = resolveAuthGate({
    authLoading,
    authResolved,
    hasUser: Boolean(user),
    profileState,
    onboardingComplete,
  });

  // شاشة الانتظار تُعرض حتى تُحسم حالة الجلسة فعلياً — مهلة 2500ms تحرر
  // حالة التحميل فقط، ولا تُحوّل الحالة غير المحسومة إلى "غير مسجل" ولا
  // تعرض تسجيل الدخول قبل تأكيد غياب الجلسة (الجلسة المتأخرة تُطبَّق فور
  // وصولها والواجهة تنتقل إليها مباشرة).
  const authPending = authLoading || !authResolved
    || (user && mfaGate.state.status === 'resolving');

  // شاشة الترحيب المتحركة (cold start): طبقة فوق التطبيق بعد Native Splash.
  // لا تختار الوجهة ولا تتجاوز أي بوابة — لا تُرفع إلا بعد اكتمال الحركة
  // الدنيا وجاهزية البوابة معاً (welcomeReady)، وتبقى BrandLoadingScreen
  // مكانها في الانتظار والأخطاء تحتها. مرة واحدة لكل تشغيل بارد: إعادة تصيير
  // React أو تحديث حالة الجلسة لا يعيدانها.
  const welcomeReady = !authPending && gate !== 'loading';
  const welcomeOverlayReady = welcomeReady || Boolean(sessionRestoreError);
  const [welcomeVisible, setWelcomeVisible] = useState(() => !aaniWelcomeAlreadyShown());
  useEffect(() => {
    markAaniWelcomeShown();
  }, []);
  const handleWelcomeFinished = useCallback(() => setWelcomeVisible(false), []);
  // جاهزية حقيقية للتطبيق: بعد اجتياز الجلسة والملف وMFA وعدم التعطيل
  // وانتهاء شاشة الترحيب، وظهور القشرة الرئيسية فعلاً.
  const appReady = gate === 'app'
    && !authPending
    && !legalDocument
    && Boolean(user)
    && mfaGate.state.status === 'allowed'
    && suspensionGate.screen !== 'suspended'
    && !offlinePreview
    && welcomeReady
    && !welcomeVisible;
  useEffect(() => {
    if (!appReady || !user) return;
    void nativePush.onFirstEntry(user.id).catch(() => undefined);
  }, [appReady, user?.id, nativePush]);
  // عند عودة الاتصال: إعادة تقييم MFA (صامتة إن كانت الحالة السابقة معروضة،
  // أو إعادة محاولة إن كانت unavailable) قبل الاعتماد على استعادة التطبيق.
  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return undefined;
    const retryMfa = () => {
      void mfaGate.refresh();
    };
    window.addEventListener('online', retryMfa);
    return () => window.removeEventListener('online', retryMfa);
  }, [user?.id, mfaGate.refresh]);
  const welcomeOverlay = welcomeVisible ? (
    <AaniWelcomeAnimation ready={welcomeOverlayReady} onFinished={handleWelcomeFinished} />
  ) : null;

  // أثناء ظهور شاشة الترحيب: المحتوى تحتها لا يُستقبل بلوحة المفاتيح ولا بقارئات
  // الشاشة (inert + aria-hidden على حاوية display: contents فلا صندوق لها ولا
  // إزاحة في التخطيط)، ويُقفل تمرير الصفحة خلفها (overscroll-behavior + overflow)،
  // ثم يعود كل شيء إلى حالته الأصلية بعد إزالة الشاشة. لا مصيدة تركيز: التركيز
  // يبقى كما هو ولا يُنقل قسراً إلى داخل شاشة الترحيب.
  useEffect(() => {
    if (!welcomeVisible) return undefined;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousOverscrollBehavior = body.style.overscrollBehavior;
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    return () => {
      body.style.overflow = previousOverflow;
      body.style.overscrollBehavior = previousOverscrollBehavior;
    };
  }, [welcomeVisible]);

  // المحتوى كما هو: شاشة انتظار، صفحة الشروط، أو بوابة التطبيق (دخول/خطأ/إكمال/قشرة).
  // شاشة الترحيب تُعرض فوقه في الموضع نفسه دائماً (آخر عنصر في الشظية الجذرية)،
  // فلا تُعاد تركيبها ولا تُعاد حركتها عند انتقال البوابة من الانتظار إلى الوجهة.
  // مسار الدعم المباشر مستقل تماماً ويُخدم قبل أي حاجز مصادقة (للزائر أيضاً).
  const directSupportPath = typeof window !== 'undefined'
    && /(^|\/)support\/?$/.test(window.location.pathname);
  let content: ReactNode;
  if (directSupportPath) {
    content = (
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL ? import.meta.env.BASE_URL.replace(/\/$/, '') : ''}>
          <Route path="/support"><SupportChatPage /></Route>
        </WouterRouter>
        <GlobalErrorToast />
        <Toaster position="top-center" duration={10000} theme={resolvedTheme === 'light' ? 'light' : 'dark'} />
      </TooltipProvider>
    );
  } else if (authPending) {
    content = sessionRestoreError ? (
      <>
        <SessionRestoreScreen onRetry={retrySessionRestore} />
        <GlobalErrorToast />
        <Toaster position="top-center" duration={10000} theme={resolvedTheme === 'light' ? 'light' : 'dark'} />
      </>
    ) : (
      <>
        <BrandLoadingScreen />
        <GlobalErrorToast />
        <Toaster position="top-center" duration={10000} theme={resolvedTheme === 'light' ? 'light' : 'dark'} />
      </>
    );
  } else if (legalDocument) {
    content = (
      <>
        <LegalPage kind={legalDocument} onBack={() => window.location.assign('/')} />
        <Toaster position="top-center" duration={10000} theme={resolvedTheme === 'light' ? 'light' : 'dark'} />
      </>
    );
  } else {
    content = (
      <TooltipProvider>
      <WouterRouter base={import.meta.env.BASE_URL ? import.meta.env.BASE_URL.replace(/\/$/, '') : ''}>
        {gate === 'loading' ? (
          <BrandLoadingScreen />
        ) : gate === 'signin' ? (
          <Switch>
            {/* شاشة الدعم متاحة للزائر قبل حواجز المصادقة (مسار مباشر). */}
            <Route path="/support"><SupportChatPage /></Route>
            <Route path="/signup"><AuthPage mode="signup" afterAuth={() => undefined} /></Route>
            <Route path="/login"><AuthPage mode="login" afterAuth={() => undefined} /></Route>
            <Route path="/"><AuthPage mode="login" afterAuth={() => undefined} /></Route>
            <Route component={NotFound} />
          </Switch>
        ) : !user ? (
          <BrandLoadingScreen />
        ) : mfaGate.state.status === 'blocked' && mfaFactorId ? (
          <MfaChallengePage
            factorId={mfaFactorId}
            onVerified={() => void mfaGate.refresh()}
            onSignOut={() => void handleSignOut()}
          />
        ) : mfaGate.state.status === 'blocked' || mfaGate.state.status === 'unavailable' ? (
          <div className="loading-screen" role="alert" style={{ direction: 'rtl', padding: '24px', textAlign: 'center' }}>
            <AaniBrandLogo className="loading-brand-logo" background />
            <p style={{ marginTop: '16px', lineHeight: 1.8 }}>{mfaGate.state.message}</p>
            <button type="button" style={{ marginTop: '12px', padding: '12px 20px' }} onClick={() => void handleSignOut()}>
              تسجيل الخروج
            </button>
          </div>
        ) : suspensionGate.screen === 'suspended' ? (
          // شاشة التعطيل تظهر فوراً عند تأكيد الخادم وجود تعطيل فعّال — حتى لو
          // كان المستخدم داخل التطبيق — وتقرأ اسم/صورة الحساب من ملف الجلسة،
          // وتتحقق من الخادم بعد الطعن أو القرار. بلا بيانات بعد شاشة انتظار.
          mySuspension.data ? (
            <SuspensionScreen
              data={mySuspension.data}
              profile={profile}
              userId={user.id}
              onRefresh={() => void mySuspension.refetch()}
              onSignOut={() => void handleSignOut()}
            />
          ) : (
            <BrandLoadingScreen />
          )
        ) : gate === 'profile_error' ? (
          <ProfileLoadErrorScreen
            onRetry={() => void reloadProfile()}
            onSignOut={() => void handleSignOut()}
          />
        ) : offlinePreview && gate === 'app' ? (
          <OfflinePreviewScreen
            profile={profile}
            onRetry={() => void reloadProfile()}
          />
        ) : gate === 'onboarding' ? (
          // مستخدم غير مكتمل (Google جديد أو ملف غائب): واجهة الإكمال وحدها،
          // بلا Shell وبلا أي صفحة داخلية، ولو كان العنوان /feed.
          <OnboardingPage
            profile={profile}
            userId={user.id}
            providerFullName={fullNameFromProvider(user)}
            suggestedUsername={suggestedUsernameFromProvider(user)}
            onCompleted={handleOnboardingCompleted}
            onSignOut={() => void handleSignOut()}
          />
        ) : (
          <Shell
            // تبديل الحساب يُعيد تركيب القشرة وكل صفحاتها: لا تبقى حالة أو
            // اشتراكات حساب سابق معروضة لحساب جديد.
            key={user.id}
            userId={user.id}
            profile={profile}
            onProfileUpdate={setProfile}
            onSignOut={() => void handleSignOut()}
            onOpenComments={openComments}
            onOpenStory={openNotificationStory}
            NotificationsModalComponent={NotificationsModal}
            headerStories={
              <StoriesBar
                key={user.id}
                userId={user.id}
                currentProfile={profile}
                pendingReshare={pendingStoryReshare}
                onReshareHandled={clearPendingStoryReshare}
                pendingProfileStoryOwnerId={pendingProfileStoryOwnerId}
                pendingStoryId={pendingStoryId}
                onProfileStoryHandled={clearPendingProfileStory}
              />
            }
          >
            {/* فتح العنصر المبلّغ عنه من لوحة الإدارة: مستمع واحد يُوجّه الأنواع
                إلى المسارات القائمة (منشور/ريل/قصة/حساب/تعليق)، ولا يمنح صلاحية. */}
            <ReportTargetOpener onOpenComments={openComments} onOpenStory={openNotificationStory} />
            <Switch>
              {/* تركيب عادي لكل مسار: الصفحة تُفك عند مغادرتها وتُركّب عند العودة.
                  أُعيد هذا السلوك بعد أن كان Keep-Alive يُخفي الصفحات ويُوقف
                  وسائطها، فكانت المنشورات والصور والفيديو والريلز تختفي بعد
                  التنقل بين التبويبات. */}
              <Route path="/feed">
                <FeedPage
                  userId={user.id}
                  onOpenComments={openComments}
                />
              </Route>
              <Route path="/support"><SupportChatPage /></Route>
              <Route path="/post/:postId">
                {params => (
                  <PostDetailPage
                    postId={params.postId}
                    currentUserId={user.id}
                    onOpenComments={openComments}
                  />
                )}
              </Route>
              <Route path="/">
                <FeedPage
                  userId={user.id}
                  onOpenComments={openComments}
                />
              </Route>
              <Route path="/reels"><ReelsPage userId={user.id} onOpenComments={openComments} /></Route>
              <Route path="/search"><SearchPage userId={user.id} /></Route>
              <Route path="/messages">
                <MessagesPage currentUserId={user.id} onReshareStory={setPendingStoryReshare} onOpenStories={openProfileStories} onOpenStory={openNotificationStory} />
              </Route>
              <Route path="/messages/:userId">
                {params => (
                  <MessagesPage
                    currentUserId={user.id}
                    selectedId={params.userId}
                    onReshareStory={setPendingStoryReshare}
                    onOpenStories={openProfileStories}
                    onOpenStory={openNotificationStory}
                  />
                )}
              </Route>
              <Route path="/admin/sandbox"><AdminSandbox key={user.id} /></Route>
              <Route path="/admin/panel"><AdminPanel key={user.id} /></Route>
              <Route path="/admin/notification-diagnostics"><NotificationDiagnosticsRoute /></Route>
              <Route path="/core/founder/financial-inventory">
                <FinancialInventoryPage key={user.id} />
              </Route>
              <Route path="/core/founder"><FounderPanel key={user.id} /></Route>
              <Route path="/core/admin"><AdminDashboard key={user.id} /></Route>
              <Route path="/core/official"><OfficialComposer key={user.id} /></Route>
              <Route path="/settings/account"><AccountSettingsPage /></Route>
              <Route path="/settings/qi-purchases"><QiPurchasesPage /></Route>
              {/* شاشة زوار الملف الكاملة: قبل /profile/:userId حتى لا تُطابق «visitors» كمعرّف حساب. */}
              <Route path="/profile/visitors">
                <ProfileVisitorsScreen key={user.id} currentUserId={user.id} />
              </Route>
              <Route path="/profile">
                {() => (
                  <ProfilePage
                    targetUserId={user.id}
                    currentUserId={user.id}
                    profile={profile}
                    onProfileUpdate={setProfile}
                    onOpenComments={openComments}
                  />
                )}
              </Route>
              <Route path="/profile/:userId">
                {params => (
                  <ProfilePage
                    key={params.userId}
                    targetUserId={params.userId}
                    currentUserId={user.id}
                    profile={profile}
                    onProfileUpdate={setProfile}
                    onOpenComments={openComments}
                  />
                )}
              </Route>
              {/* بلا path: يُطابق كل شيء، فلا يُعرض إلا إذا لم يطابق أي مسار أعلاه. */}
              <RouteNotFound />
            </Switch>

            {selectedPostForComments && (
              <CommentsDrawer
                postId={selectedPostForComments}
                currentUserId={user.id}
                isOpen={Boolean(selectedPostForComments)}
                initialCommentId={selectedCommentIdForComments}
                onClose={() => {
                  setSelectedPostForComments(null);
                  setSelectedCommentIdForComments(null);
                }}
              />
            )}

            {/* رابط استعادة كلمة المرور من البريد: تعيين الكلمة بلا تسجيل خروج. */}
            {passwordRecovery && (
              <PasswordRecoverySheet
                open
                onClose={clearPasswordRecovery}
                onSaved={clearPasswordRecovery}
              />
            )}
          </Shell>
        )}
      </WouterRouter>
      <GlobalErrorToast />
      {/* بطاقة الإشعار الزجاجية: مسار العرض الوحيد للإشعارات داخل التطبيق. */}
      <NotificationBanner />
      {/* تشخيص فشل النشر في الإنتاج: زر يظهر بعد أول فشل، ولوحة تفاصيل مع نسخ. */}
      <PublishErrorBadge />
      <PublishErrorPanel />
      <Toaster position="top-center" duration={10000} theme={resolvedTheme === 'light' ? 'light' : 'dark'} />
      </TooltipProvider>
    );
  }

  return (
    <>
      <div
        className="aani-app-underlay"
        data-aani-underlay="true"
        aria-hidden={welcomeVisible ? true : undefined}
        inert={welcomeVisible}
      >
        {content}
      </div>
      {welcomeOverlay}
    </>
  );
}

export default App;
