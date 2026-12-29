import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useLocation } from 'wouter';

import { ProfileFormFields } from '@/components/auth/ProfileFormFields';
import { MIN_PASSWORD_LENGTH } from '@/lib/accountAuth';
import { looksLikePlaceholderUsername } from '@/lib/onboarding';
import {
  completeOnboardingWithPassword,
  type OnboardingPasswordFlowDeps,
} from '@/lib/onboardingPassword';
import {
  EMPTY_PROFILE_DRAFT,
  completeOnboarding,
  validateProfileDraft,
  type ProfileDraft,
} from '@/lib/profileCompletion';
import { checkUsernameAvailability, type UsernameAvailability } from '@/lib/usernameAvailability';
import { validateUsername } from '@/lib/usernameRules';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { languageDirection, useTranslation } from '@/i18n';

/**
 * إكمال التسجيل بعد Google — واجهة طبيعية لا بوابة تقنية.
 *
 * مستخدم Google الجديد لا يدخل التطبيق: يصل هنا بملف بديل من المشغّل وبلا
 * إكمال. الحقول: الاسم الكامل (معبأ من Google وقابل للتعديل)، اسم المستخدم
 * (بقواعد 1–32 مع تحقق توفر), تاريخ الميلاد، الجنس باختيار صريح، والموافقة.
 *
 * لا بريد هنا، لكن كلمة مرور الحساب تُعيَّن من هذه الشاشة عبر Supabase Auth
 * نفسها لتعمل لاحقاً في الدخول الاحتياطي باسم المستخدم، ولا تُخزَّن في أي
 * جدول ولا تدخل في بيانات الملف. الحفظ يمر بدالة ذرية واحدة تحفظ الموافقة
 * ووقتها و`onboarding_completed_at`، فلا يستطيع العميل تجاوز اسم محجوز أو
 * ممنوع.
 *
 * بعد الحفظ يُعاد تحميل الملف من Supabase (يمر به onCompleted)، ولا يُنقل
 * المستخدم إلى /feed إلا بعد نجاح التحقق.
 */

export type OnboardingPageProps = {
  profile: Profile | null;
  userId: string;
  /** الاسم الكامل من Google لتعبئة أولية قابلة للتعديل. */
  providerFullName?: string;
  /** اقتراح اسم مستخدم من Google أو البريد — اقتراح فقط. */
  suggestedUsername?: string;
  /** يعيد تحميل الملف من قاعدة البيانات ويُبلغ عن اكتماله. */
  onCompleted: () => Promise<{ ok: boolean; message?: string }>;
  onSignOut: () => void;
  /** حقن للاختبار: القيم الافتراضية تستخدم Supabase Auth والدالة الفعلية. */
  flowDeps?: Partial<Pick<OnboardingPasswordFlowDeps, 'getUser' | 'updateUser' | 'completeOnboarding'>>;
};

function buildInitialDraft(
  profile: Profile | null,
  userId: string,
  providerFullName: string | undefined,
  suggestedUsername: string | undefined,
): ProfileDraft {
  const storedUsername = profile?.username ?? '';
  const storedIsPlaceholder = looksLikePlaceholderUsername(storedUsername, userId);
  const storedFullName = (providerFullName || profile?.full_name || '').trim();
  const gender = profile?.gender === 'female' ? 'female' : profile?.gender === 'male' ? 'male' : null;

  return {
    ...EMPTY_PROFILE_DRAFT,
    fullName: storedFullName.slice(0, 120),
    // الاسم البديل الذي أنشأه المشغّل ليس اختيار المستخدم: يُستبدل بالاقتراح.
    username: storedIsPlaceholder ? (suggestedUsername || '') : storedUsername,
    birthDate: profile?.birth_date || '',
    gender,
    // الموافقة محددة افتراضياً وقابلة لإلغاء التحديد قبل الحفظ.
    termsAccepted: true,
  };
}

export function OnboardingPage({
  profile,
  userId,
  providerFullName,
  suggestedUsername,
  onCompleted,
  onSignOut,
  flowDeps,
}: OnboardingPageProps) {
  const { t, language } = useTranslation();
  const [, setLocation] = useLocation();
  const [draft, setDraft] = useState<ProfileDraft>(() =>
    buildInitialDraft(profile, userId, providerFullName, suggestedUsername));
  const [availability, setAvailability] = useState<UsernameAvailability | null>(null);
  const [checking, setChecking] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // نجح تعيين كلمة المرور: أُفرغت من الحالة، وإعادة المحاولة تكمل الملف فقط.
  const [passwordSet, setPasswordSet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // قفل متزامن يمنع الإرسال المكرر قبل إعادة التصيير.
  const submitInFlightRef = useRef(false);

  // مغادرة الشاشة أو تبدّل الحساب يمسح كلمة المرور من الحالة.
  useEffect(() => {
    setPassword('');
    setPasswordSet(false);
  }, [userId]);
  useEffect(() => () => {
    setPassword('');
    setPasswordSet(false);
  }, []);

  // تحقق التوفر بعد توقف الكتابة: لا طلب لكل محرف، ولا قرار إتاحة من الواجهة.
  useEffect(() => {
    const validation = validateUsername(draft.username);
    if (!validation.ok) {
      setAvailability(null);
      setChecking(false);
      return undefined;
    }

    let cancelled = false;
    setChecking(true);
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(validation.username).then(result => {
        if (cancelled) return;
        setAvailability(result);
        setChecking(false);
      });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setChecking(false);
    };
  }, [draft.username]);

  const usernameValidation = validateUsername(draft.username);
  const currentAvailability = availability && usernameValidation.ok
    && availability.username === usernameValidation.username
    ? availability
    : null;

  let usernameNotice = '';
  let usernameNoticeTone: 'neutral' | 'ok' | 'error' = 'neutral';
  if (!usernameValidation.ok) {
    usernameNotice = draft.username ? usernameValidation.message : '';
    usernameNoticeTone = draft.username ? 'error' : 'neutral';
  } else if (checking) {
    usernameNotice = t('onboarding.checkingUsername');
  } else if (currentAvailability) {
    usernameNotice = currentAvailability.message;
    usernameNoticeTone = currentAvailability.verified && currentAvailability.available ? 'ok' : 'error';
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || submitInFlightRef.current) return;
    setError('');

    const validation = validateProfileDraft(draft);
    if (!validation.ok) {
      setError(validation.message);
      return;
    }

    // اسم متحقق منه وغير متاح: لا يُرسل طلب سيعرف الخادم رفضه.
    if (currentAvailability && currentAvailability.verified && !currentAvailability.available) {
      setError(currentAvailability.message);
      return;
    }

    submitInFlightRef.current = true;
    setBusy(true);
    try {
      const outcome = await completeOnboardingWithPassword(
        { draft, password, userId, skipPassword: passwordSet },
        {
          getUser: flowDeps?.getUser ?? (() => supabase.auth.getUser()),
          updateUser: flowDeps?.updateUser
            ?? (nextPassword => supabase.auth.updateUser({ password: nextPassword })),
          completeOnboarding: flowDeps?.completeOnboarding ?? completeOnboarding,
          verify: onCompleted,
        },
      );

      if (outcome.passwordUpdated) {
        setPassword('');
        setPasswordSet(true);
      }
      if (!outcome.ok) {
        setError(outcome.message);
        return;
      }

      setPassword('');
      setLocation('/feed');
    } finally {
      submitInFlightRef.current = false;
      setBusy(false);
    }
  };

  const missingProfile = profile === null;

  return (
    <div style={{ ...styles.page, direction: languageDirection(language) }}>
      <div style={styles.card}>
        <div style={styles.hero}>
          <div style={styles.sun} aria-hidden="true" />
          <div style={styles.heroText}>
            <span style={styles.badge}>{t('onboarding.lastStep')}</span>
            <h1 style={styles.title}>{t('onboarding.completeTitle')}</h1>
          </div>
        </div>

        <main style={styles.formSection}>
          {error && <div style={styles.noticeError} role="alert">{error}</div>}

          {missingProfile && (
            <div style={styles.noticeInfo} role="status">
              {t('onboarding.noProfileYet')}
            </div>
          )}

          <form onSubmit={submit} style={styles.form}>
            <ProfileFormFields
              draft={draft}
              onChange={patch => {
                setError('');
                setDraft(previous => ({ ...previous, ...patch }));
              }}
              disabled={busy}
              usernameNotice={usernameNotice}
              usernameNoticeTone={usernameNoticeTone}
              showUsernamePrefix={false}
              showUsernameHint={false}
              afterUsername={(
                <div style={styles.formGroup}>
                  <label style={styles.label} htmlFor="auth-password">{t('auth.passwordLabel')}</label>
                  <div style={styles.passwordWrap}>
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required={!passwordSet}
                      minLength={MIN_PASSWORD_LENGTH}
                      autoComplete="new-password"
                      value={password}
                      onChange={event => {
                        setError('');
                        setPassword(event.target.value);
                      }}
                      style={styles.passwordInput}
                      disabled={busy || passwordSet}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(previous => !previous)}
                      style={styles.passwordToggle}
                      aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      disabled={busy || passwordSet}
                    >
                      {showPassword
                        ? <EyeOff size={18} aria-hidden="true" />
                        : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </div>
                </div>
              )}
            />

            <button
              type="submit"
              disabled={busy}
              style={{ ...styles.submit, ...(busy ? styles.submitDisabled : {}) }}
            >
              {busy ? t('onboarding.saving') : t('onboarding.save')}
            </button>
          </form>

          <button
            type="button"
            style={styles.signOut}
            onClick={() => {
              setPassword('');
              setPasswordSet(false);
              onSignOut();
            }}
            disabled={busy}
          >
            {t('settings.signOut')}
          </button>
        </main>
      </div>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  page: {
    width: '100%',
    minHeight: '100dvh',
    backgroundColor: '#1a2b27',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    fontFamily: "'Tajawal', sans-serif",
  },
  card: {
    width: '100%',
    maxWidth: '460px',
    minHeight: '100dvh',
    background: 'linear-gradient(180deg, #243b35 0%, #36534b 26%, #f5f6f4 52%, #f5f6f4 100%)',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
  },
  hero: {
    position: 'relative',
    padding: '64px 28px 26px',
    overflow: 'hidden',
  },
  sun: {
    position: 'absolute',
    top: '-40px',
    left: '-40px',
    width: '170px',
    height: '170px',
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #e58b66, #c26746)',
    opacity: 0.55,
    pointerEvents: 'none',
  },
  heroText: { position: 'relative', zIndex: 2 },
  badge: { display: 'block', color: '#ffffff', fontSize: '16px', fontWeight: 700, marginBottom: '14px' },
  title: { margin: 0, color: '#ffffff', fontSize: '32px', fontWeight: 800, lineHeight: 1.3 },
  formSection: {
    padding: '20px 28px 40px',
    marginTop: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  form: { display: 'flex', flexDirection: 'column', gap: '4px' },
  formGroup: { marginBottom: '18px' },
  label: {
    display: 'block',
    fontSize: '14px',
    fontWeight: 700,
    color: '#243b35',
    marginBottom: '8px',
  },
  passwordWrap: { position: 'relative', width: '100%' },
  passwordInput: {
    width: '100%',
    padding: '16px',
    paddingInlineEnd: '48px',
    border: '1px solid #d8dfdb',
    borderRadius: '12px',
    backgroundColor: '#ffffff',
    fontSize: '14px',
    color: '#243b35',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: "'Tajawal', sans-serif",
  },
  passwordToggle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    insetInlineEnd: 0,
    width: '46px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#65716c',
    cursor: 'pointer',
  },
  submit: {
    width: '100%',
    marginTop: '8px',
    padding: '16px',
    border: 'none',
    borderRadius: '12px',
    backgroundColor: '#243b35',
    color: '#ffffff',
    fontSize: '16px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: "'Tajawal', sans-serif",
  },
  submitDisabled: { cursor: 'wait', opacity: 0.65 },
  noticeError: {
    marginBlock: '4px',
    padding: '11px 13px',
    border: '1px solid #e8c5a5',
    borderRadius: '8px',
    backgroundColor: '#fff5eb',
    color: '#74442e',
    fontSize: '14px',
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
  },
  noticeInfo: {
    marginBlock: '4px',
    padding: '11px 13px',
    border: '1px solid #b9c9e8',
    borderRadius: '8px',
    backgroundColor: '#eef3fc',
    color: '#2c4a7c',
    fontSize: '13px',
    lineHeight: 1.7,
  },
  signOut: {
    width: '100%',
    padding: '13px 16px',
    border: '1px solid #d8dfdb',
    borderRadius: '12px',
    backgroundColor: '#ffffff',
    color: '#243b35',
    fontSize: '14px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: "'Tajawal', sans-serif",
  },
};

export default OnboardingPage;
