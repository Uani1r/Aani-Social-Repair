import { useCallback, useEffect, useRef, useState } from 'react';

import { supabase, supabaseConfigured } from '@/lib/supabase';
import { resetMessagesConversationMembershipCache } from '@/lib/messagesConversationMembership';
import { fetchConditionalProfileFields, fetchMyPreferences, fetchProfileVerification, PUBLIC_PROFILE_COLUMNS, type PublicProfileRow } from '@/lib/profileFields';
import { isProfileLoadResultCurrent, mergeLoadedProfile, shouldPreserveLoadedProfile, shouldReloadProfileOnOnline } from '@/lib/profileLoad';
import { STORY_VIEWER_PLACEHOLDER_NAMES } from '@/lib/appShared';
import { flushUploadLedgerQueue } from '@/lib/uploadLedgerQueue';
import { deviceSignOutDeps } from '@/lib/pushNotifications';
import {
  PUSH_SIGN_OUT_DONE_WITHOUT_DEVICE_MESSAGE,
  signOutThisDevice,
  type DeviceSignOutOutcome,
} from '@/lib/pushSignOut';
import type { ProfileLoadState } from '@/lib/authGate';
import { fetchMyOnboardingState, onboardingIsComplete, type OnboardingSnapshot } from '@/lib/onboarding';
import {
  clearOfflineProfileCache,
  readOfflineProfileCache,
  saveOfflineProfileCache,
} from '@/lib/offlineProfileCache';
import type { Profile } from '@/lib/types';

/**
 * نتيجة تحميل الملف: تُعاد للمستدعي بعد كل تحميل فعلي، فلا يعتمد أي قرار
 * توجيه (لا اكتمال التسجيل ولا فتح التطبيق) على حالة قديمة.
 */
export type ProfileLoadOutcome = {
  ok: boolean;
  profileState: ProfileLoadState;
  onboardingComplete: boolean;
};

export default function useAppSession() {
  const [session, setSession] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);
  // الحسم الحقيقي لحالة الجلسة: لا تظهر شاشة تسجيل الدخول إلا بعد حسمها
  // (نجاح getSession/فشله الصريح/حدث onAuthStateChange) — مهلة العرض
  // لا تُحوّل حالة المصادقة غير المحسومة إلى "مستخدم غير مسجل".
  const [authResolved, setAuthResolved] = useState(false);
  // فشل استعادة الجلسة من آلية Supabase نفسها: حالة غير محسومة (لا تسجيل خروج).
  const [sessionRestoreError, setSessionRestoreError] = useState<string | null>(null);
  const sessionRestoreRef = useRef<(() => Promise<void>) | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  // آخر ملف محمّل: يُميّز «ملف موجود» من «ملف لم يُحمَّل بعد» عند أحداث
  // المصادقة، فلا يُفرَّغ ملف صالح عند تجديد الرمز أو العودة إلى التطبيق.
  const profileRef = useRef<Profile | null>(null);
  profileRef.current = profile;
  // إعادة تحميل الملف عند الحاجة (ملف مفقود بعد حدث مصادقة لنفس المستخدم).
  const [profileReloadToken, setProfileReloadToken] = useState(0);
  // جلسة استعادة كلمة المرور: تصل من رابط التحقق في البريد (PASSWORD_RECOVERY)،
  // وتُستخدم لتعيين كلمة مرور بعد إثبات ملكية البريد — بلا signOut ولا ربط
  // هوية جديد. تُطفأ بعد الحفظ أو الإغلاق.
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const user = session?.user;
  // حالة تحميل الملف الشخصي: 'failed' و'missing' ليستا اكتمالاً، وليستا
  // مدعاةً لفتح التطبيق أو صفحاته الداخلية.
  const [profileState, setProfileState] = useState<ProfileLoadState>('idle');
  // عرض محلي للقراءة فقط عند تعذر تحميل الملف من الخادم (لا يُعدّ تصريحاً).
  const [offlinePreview, setOfflinePreview] = useState(false);
  // حالة إكمال التسجيل من قاعدة البيانات وحدها (onboarding_completed_at).
  const [onboarding, setOnboarding] = useState<OnboardingSnapshot | null>(null);
  const profileStateRef = useRef<ProfileLoadState>('idle');
  // تحديث الحالة والمرجع معاً بشكل متزامن: مستمع online يقرأ المرجع فوراً
  // ولا ينتظر إعادة الرسم React.
  const setProfileStateSynced = useCallback((next: ProfileLoadState) => {
    profileStateRef.current = next;
    setProfileState(next);
  }, []);
  // مرجع موثوق لمعاينة Offline يقرأه مستمع online بدل إغلاق React قديم.
  const offlinePreviewRef = useRef(false);
  offlinePreviewRef.current = offlinePreview;
  const onboardingRef = useRef<OnboardingSnapshot | null>(null);
  onboardingRef.current = onboarding;
  // جلسة المصادقة هي مالك ذاكرة عضوية المحادثات: الخروج أو تبديل الحساب يفرّغها
  // ويقطع أي طلب عضوية جارٍ، فلا تتسرّب نتيجة جلسة سابقة إلى الجلسة الجديدة.
  const authOwnerRef = useRef<string | null>(null);
  const syncMembershipOwner = (nextUserId: string | null) => {
    if (authOwnerRef.current === nextUserId) return;
    authOwnerRef.current = nextUserId;
    resetMessagesConversationMembershipCache(nextUserId);
  };

  // الهوية الحالية كما قرأتها المصادقة: تُقرأ داخل محمّل الملف بدل الاعتماد
  // على إغلاق قديم، فيبقى إعادة التحميل صالحاً بعد أي تغيير في الجلسة.
  const sessionUserRef = useRef<any>(null);
  // رقم الطلب: نتيجة تحميل قديمة لا تُطبَّق على جلسة أحدث.
  const profileRequestRef = useRef(0);

  useEffect(() => {
    if (!supabaseConfigured) {
      setAuthLoading(false);
      setAuthResolved(true);
      setSessionRestoreError(null);
      return;
    }

    let mounted = true;
    let sessionFailed = false;
    // رقم جيل لأحداث المصادقة ورقم لكل محاولة استعادة: نتيجة getSession
    // المتأخرة (نجاحاً أو فشلاً) لا تعود لتستبدل حدث مصادقة أحدث وقع أثناءها.
    let authEventEpoch = 0;
    let sessionLoadSeq = 0;

    const loadSession = async () => {
      if (!mounted) return;
      const loadSeq = ++sessionLoadSeq;
      const epochAtStart = authEventEpoch;
      const isCurrent = () => mounted && loadSeq === sessionLoadSeq && epochAtStart === authEventEpoch;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!isCurrent()) return;
        sessionFailed = false;
        setSessionRestoreError(null);
        syncMembershipOwner(data.session?.user?.id ?? null);
        setSession(data.session);
        setAuthResolved(true);
        setAuthLoading(false);
        // سجل الرفع: أي روابط فشل تسجيلها سابقاً تُعاد محاولة تسجيلها الآن
        // (فشلها لا يؤثر على الإقلاع أبداً)
        void flushUploadLedgerQueue().catch(() => undefined);
      } catch (error) {
        if (!isCurrent()) return;
        console.error('تعذر استعادة جلسة المستخدم:', error);
        // فشل الاستعادة ليس «لا جلسة» ولا تسجيل خروج: تبقى الحالة غير محسومة
        // ولا يُستبدل session بـnull، ولا تُستخدم بيانات الملف وحدها للدخول.
        sessionFailed = true;
        setSessionRestoreError(error instanceof Error ? error.message : 'تعذر استعادة الجلسة');
        setAuthLoading(false);
      }
    };

    sessionRestoreRef.current = loadSession;
    void loadSession();

    const retrySessionOnOnline = () => {
      if (sessionFailed) void loadSession();
    };
    window.addEventListener('online', retrySessionOnOnline);

    // مهلة عرض شاشة الانتظار فقط: تحرّر حالة التحميل بعد 2500ms كي لا
    // يعلق الإقلاع على استعادة الجلسة، لكنها لا تحسم حالة المصادقة —
    // جلسة تصل لاحقاً (من loadSession أو onAuthStateChange) تُطبَّق
    // طبيعياً والواجهة تنتقل إلى الحالة الصحيحة دون فقدانها.
    const authLoadingGuard = window.setTimeout(() => {
      if (mounted) setAuthLoading(false);
    }, 2500);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      // حدث مصادقة أحدث يُبطل أي getSession جارٍ: نتيجته المتأخرة لا تمسّ الجلسة.
      authEventEpoch += 1;
      sessionLoadSeq += 1;
      sessionFailed = false;
      setSessionRestoreError(null);
      setAuthLoading(false);
      setAuthResolved(true);
      // رابط استعادة كلمة المرور: يُفتح نموذج التعيين بلا تسجيل خروج.
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      // قبل تطبيق الجلسة الجديدة: أي طلب عضوية تابع للجلسة السابقة يُلغى.
      const nextUserId = nextSession?.user?.id ?? null;
      const previousUserId = sessionUserRef.current?.id ?? null;
      // تبديل الحساب أو الخروج يُبطل أي طلب ملف جارٍ للحساب السابق فوراً،
      // فلا تستبدل نتيجته المتأخرة ملف الحساب الجديد.
      if (nextUserId !== previousUserId) {
        profileRequestRef.current += 1;
        sessionUserRef.current = nextSession?.user ?? null;
      }
      syncMembershipOwner(nextUserId);
      setSession(nextSession);

      // تجديد الرمز أو العودة إلى التطبيق لا يُفرّغ ملفاً محمّلاً لنفس المستخدم:
      // إفراغه يُعيد مفتاح الظهور إلى «مطفأ» بلا طلب المستخدم. الخروج أو
      // تبديل الحساب وحدهما يُفرّغان الملف، والملف الغائب يُعاد جلبه فعلياً.
      const preserveProfile = shouldPreserveLoadedProfile({
        event,
        previousUserId,
        nextUserId,
        profileLoaded: profileRef.current !== null,
      });
      if (!preserveProfile) {
        setProfile(null);
        profileRef.current = null;
        setProfileStateSynced('idle');
        setOnboarding(null);
        offlinePreviewRef.current = false;
        setOfflinePreview(false);
        if (nextUserId && event !== 'SIGNED_OUT') setProfileReloadToken(token => token + 1);
      }

      if (event === 'SIGNED_IN' && nextSession?.user?.id) {
        // سجل الرفع: إعادة محاولة تسجيل الروابط المعلقة فور توفر جلسة جديدة
        void flushUploadLedgerQueue().catch(() => undefined);
        // إعادة التفعيل عبر الدالة المعتمدة وحدها (لا كتابة مباشرة على
        // is_deactivated). هذه الخطوة لا تفتح أي بوابة: التحقق بخطوتين يُفرض
        // في App قبل عرض المحتوى، ولا يُتجاوز بحدث SIGNED_IN.
        window.setTimeout(() => {
          void supabase.rpc('aani_reactivate_account').then(({ error }) => {
            if (error) console.error('تعذر إعادة تفعيل الحساب عند تسجيل الدخول.');
          });
        }, 0);
      }
    });

    return () => {
      mounted = false;
      sessionRestoreRef.current = null;
      window.clearTimeout(authLoadingGuard);
      window.removeEventListener('online', retrySessionOnOnline);
      subscription.unsubscribe();
    };
  }, []);

  const retrySessionRestore = useCallback(() => {
    void sessionRestoreRef.current?.();
  }, []);

  /**
   * تحميل الملف الشخصي وحالة إكمال التسجيل من قاعدة البيانات.
   *   * يُعيد النتيجة الفعلية، فلا يعتمد التوجيه على حالة محفوظة سابقاً.
   *   * فشل القراءة → 'failed' (لا فتح للتطبيق)، وغياب الصف → 'missing'.
   *   * لا يُعتبر الاسم الذي أنشأه مشغّل الحساب اكتمالاً: الفيصل
   *     onboarding_completed_at وحده.
   */
  const loadProfileData = useCallback(async (): Promise<ProfileLoadOutcome> => {
    const sessionUser = sessionUserRef.current;

    if (!supabaseConfigured || !sessionUser?.id) {
      profileRequestRef.current += 1;
      profileRef.current = null;
      setProfile(null);
      setProfileStateSynced('idle');
      setOnboarding(null);
      offlinePreviewRef.current = false;
      setOfflinePreview(false);
      return { ok: false, profileState: 'idle', onboardingComplete: false };
    }

    const requestUserId = sessionUser.id;
    const requestId = profileRequestRef.current + 1;
    profileRequestRef.current = requestId;
    // النتيجة صالحة فقط إن بقي هذا الطلب هو الأحدث وبقيت هوية الحساب نفسها.
    const isCurrent = () => isProfileLoadResultCurrent({
      requestId,
      currentRequestId: profileRequestRef.current,
      requestUserId,
      currentUserId: sessionUserRef.current?.id,
    });
    // إعادة تحميل لنفس الهوية لا تُخفي بياناتها المعروضة أثناء الطلب: تبقى
    // الواجهة قائمة، وفي الفشل العابر تُحفظ بيانات الجلسة نفسها بدل تصفيرها.
    const sameIdentityProfile = profileRef.current && profileRef.current.id === sessionUser.id
      ? profileRef.current
      : null;
    if (!sameIdentityProfile) {
      profileRef.current = null;
      setProfile(null);
      setOnboarding(null);
      offlinePreviewRef.current = false;
      setOfflinePreview(false);
    }
    // الطلب جارٍ الآن للحساب الحالي: يُحدَّث المرجع فوراً قبل أي عملية غير
    // متزامنة حتى لا يبدأ حدث online طلباً ثانياً لحساب طلبه ما زال جارياً.
    // عند وجود ملف صالح للحساب نفسه تبقى حالة العرض visible (ready) والمعاينة
    // المحلية ظاهرة أثناء إعادة التحقق، فلا تختفي OfflinePreviewScreen.
    if (sameIdentityProfile) {
      profileStateRef.current = 'loading';
    } else {
      setProfileStateSynced('loading');
    }

    const validName = (value: unknown): string | null => {
      if (typeof value !== 'string') return null;
      const name = value.trim();
      return name && !STORY_VIEWER_PLACEHOLDER_NAMES.has(name.toLowerCase()) ? name : null;
    };
    const metadataName = validName(sessionUser.user_metadata?.full_name) || validName(sessionUser.user_metadata?.name);

    const applyProfile = (row: Profile | null) => {
      const username = validName(row?.username) || validName(sessionUser.user_metadata?.username) || sessionUser.email?.split('@')[0] || 'user';
      const storedDisplayName = validName(row?.display_name);
      const nextProfile: Profile = {
        ...(row || {}),
        id: sessionUser.id,
        username,
        full_name: validName(row?.full_name) || metadataName || username,
        display_name: storedDisplayName || (row?.display_name ? metadataName : row?.display_name ?? null),
        avatar_url: row?.avatar_url || null,
        bio: row?.bio || '',
      };
      profileRef.current = nextProfile;
      setProfile(nextProfile);
      return nextProfile;
    };

    try {
      // الأعمدة العامة فقط: أعمدة التفضيلات الشخصية و city/location/birth_date
      // لم تعد ممنوحة للقراءة عبر REST (ترحيل 20270206000000)، وتُقرأ لصاحب
      // الحساب عبر الدالتين المصرّح بهما أدناه.
      const { data, error } = await supabase.from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq('id', sessionUser.id)
        .returns<PublicProfileRow>()
        .maybeSingle();
      if (error) throw error;

      // عمود الشارة يُضاف بترحيل 20271201000005 وقد لا يكون مطبَّقاً على القاعدة
      // بعد. يُقرأ منفصلاً بمسار متسامح: غياب العمود ⇒ الشارة false (القيمة
      // الافتراضية)، وأي خطأ آخر لا يُحوَّل إلى نجاح ولا يمنع فتح التطبيق.
      const verifiedFlag = await fetchProfileVerification(sessionUser.id);
      // النوع صراحةً: صف الملف يُبقى كما هو وتُضاف إليه الشارة فقط.
      const profileRow = data as PublicProfileRow | null;
      if (profileRow) {
        if (verifiedFlag === null) {
          // خطأ حقيقي (RLS/جلسة/شبكة/قاعدة): لا يُعامل «غير موثّق» بصمت.
          // تبقى القيمة غير معروفة فلا تُعرض شارة، ويُسجَّل الخطأ.
          console.warn('[session] تعذّر التحقق من حالة توثيق الحساب؛ لم تُعرض الشارة.');
        } else {
          profileRow.is_verified = verifiedFlag;
        }
      }

      const [preferences, conditionalFields, onboardingSnapshot] = await Promise.all([
        fetchMyPreferences(),
        fetchConditionalProfileFields(sessionUser.id),
        fetchMyOnboardingState(),
      ]);
      if (!isCurrent()) {
        return { ok: false, profileState: 'loading', onboardingComplete: false };
      }

      // التطبيق يبدأ من `profileRow` (الصف بعد إضافة الشارة)، لا من `data`
      // الأصلية: تمرير `data` يُسقط is_verified فتُختفي الشارة بعد التحميل.
      const appliedProfile = applyProfile(mergeLoadedProfile(profileRow, conditionalFields, preferences));

      const nextProfileState: ProfileLoadState = profileRow ? 'ready' : 'missing';
      setProfileStateSynced(nextProfileState);
      setOnboarding(onboardingSnapshot);
      offlinePreviewRef.current = false;
      setOfflinePreview(false);
      if (profileRow && appliedProfile && onboardingSnapshot !== null) {
        // نسخة عرض محلية محدودة بعد تأكيد الخادم فقط (بلا شارة ولا صلاحيات).
        saveOfflineProfileCache({
          userId: sessionUser.id,
          profile: appliedProfile,
          onboarding: onboardingSnapshot,
        });
      } else if (!profileRow) {
        clearOfflineProfileCache(sessionUser.id);
      }

      const onboardingComplete = onboardingIsComplete(onboardingSnapshot);
      return {
        ok: nextProfileState === 'ready' && onboardingSnapshot !== null && onboardingComplete,
        profileState: nextProfileState,
        onboardingComplete,
      };
    } catch (profileError) {
      // فشل تحميل الملف (شبكة/RLS/انقطاع):
      //   - لمستخدم سبق تحميل ملفه في الجلسة نفسها: تبقى بياناته المعروضة
      //     (الهوية نفسها فقط، لا بيانات حساب سابق) معاينةً محلية للقراءة فقط.
      //   - بلا بيانات في الذاكرة: تُقرأ النسخة المحلية الصالحة لنفس الحساب
      //     (بعد إعادة تشغيل باردة أو انقطاع) وتُعرض معاينة Offline آمنة.
      //   - بلا أي بيانات: 'failed' تفتح شاشة التحميل الآمنة (هيكل)، وتُعاد
      //     المحاولة تلقائياً عند عودة الاتصال.
      console.warn('[app] تعذر تحميل الملف الشخصي — لا يُفتح التطبيق قبل تحميله:', profileError);
      if (!isCurrent()) {
        return { ok: false, profileState: 'loading', onboardingComplete: false };
      }
      const preservedProfile = profileRef.current && profileRef.current.id === sessionUser.id
        ? profileRef.current
        : null;
      if (preservedProfile) {
        const preservedOnboarding = onboardingRef.current;
        const preservedComplete = onboardingIsComplete(preservedOnboarding);
        setProfileStateSynced('ready');
        offlinePreviewRef.current = true;
        setOfflinePreview(true);
        return {
          ok: false,
          profileState: 'ready',
          onboardingComplete: preservedComplete,
        };
      }
      const cached = readOfflineProfileCache(sessionUser.id);
      if (cached) {
        profileRef.current = cached.profile;
        setProfile(cached.profile);
        setOnboarding(cached.onboarding);
        setProfileStateSynced('ready');
        offlinePreviewRef.current = true;
        setOfflinePreview(true);
        return {
          ok: false,
          profileState: 'ready',
          onboardingComplete: onboardingIsComplete(cached.onboarding),
        };
      }
      profileRef.current = null;
      setProfile(null);
      offlinePreviewRef.current = false;
      setOfflinePreview(false);
      setProfileStateSynced('failed');
      setOnboarding(null);
      return { ok: false, profileState: 'failed', onboardingComplete: false };
    }
  }, []);

  useEffect(() => {
    sessionUserRef.current = user ?? null;
    void loadProfileData();
  }, [user?.id, user?.email, user?.user_metadata?.full_name, user?.user_metadata?.name, user?.user_metadata?.username, profileReloadToken, loadProfileData]);

  // عند عودة الاتصال: تُعاد محاولة تحميل الملف إذا كانت المحاولة السابقة قد
  // فشلت، أو يُحدَّث الملف المعروض لهوية المستخدم نفسها في الخلفية.
  // وعند انقطاع الاتصال: يتحول التطبيق إلى معاينة محلية للقراءة فقط.
  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return undefined;
    const retryOnOnline = () => {
      const shouldReload = shouldReloadProfileOnOnline({
        profileState: profileStateRef.current,
        profileLoaded: profileRef.current?.id === user.id,
        offlinePreview: offlinePreviewRef.current,
      });
      if (shouldReload) void loadProfileData();
    };
    const enterOfflinePreview = () => {
      if (profileRef.current?.id === user.id) {
        offlinePreviewRef.current = true;
        setOfflinePreview(true);
      }
    };
    window.addEventListener('online', retryOnOnline);
    window.addEventListener('offline', enterOfflinePreview);
    return () => {
      window.removeEventListener('online', retryOnOnline);
      window.removeEventListener('offline', enterOfflinePreview);
    };
  }, [user?.id, loadProfileData]);

  /**
   * إعادة تحميل الملف من قاعدة البيانات (بعد إكمال التسجيل أو إعادة المحاولة).
   * تُعيد النتيجة الفعلية لا الحالة المحفوظة، فلا يُنقل المستخدم قبل تحققها.
   */
  const reloadProfile = loadProfileData;

  /**
   * تسجيل الخروج: إلغاء رمز جهاز هذا المتصفح أولاً (revoked_at على الخادم)،
   * ثم إنهاء الجلسة — بعد إنهاء الجلسة لا auth.uid() للدالة المحمية، فيبقى
   * الرمز نشطاً ويستمر وصول إشعارات الحساب السابق إلى هذا الجهاز.
   * لا تُمسح الحالة المحلية ولا يُدَّعى الخروج إذا فشل الإلغاء أو إنهاء الجلسة.
   * لا يمسّ رموز أجهزة أخرى: الإلغاء بمعرّف تثبيت هذا المتصفح وحده.
   */
  const signOut = async (): Promise<DeviceSignOutOutcome> => {
    if (!supabaseConfigured) {
      syncMembershipOwner(null);
      setSession(null);
      profileRequestRef.current += 1;
      sessionUserRef.current = null;
      profileRef.current = null;
      setProfile(null);
      setProfileStateSynced('idle');
      offlinePreviewRef.current = false;
      setOfflinePreview(false);
      return { ok: true, revoked: false, message: PUSH_SIGN_OUT_DONE_WITHOUT_DEVICE_MESSAGE };
    }

    const outcome = await signOutThisDevice(deviceSignOutDeps(() => supabase.auth.signOut()));

    if (outcome.ok) {
      syncMembershipOwner(null);
      setSession(null);
      profileRequestRef.current += 1;
      sessionUserRef.current = null;
      profileRef.current = null;
      setProfile(null);
      setProfileStateSynced('idle');
      offlinePreviewRef.current = false;
      setOfflinePreview(false);
    }
    return outcome;
  };

  const clearPasswordRecovery = () => setPasswordRecovery(false);

  return {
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
  };
}
