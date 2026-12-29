/**
 * تعيين كلمة مرور Supabase Auth لحساب Google أثناء إكمال الملف.
 *
 * كلمة المرور هنا هي كلمة مرور الحساب نفسه في Auth، لا نظام موازٍ: بعد
 * `auth.updateUser({ password })` تصبح صالحة للدخول الاحتياطي باسم المستخدم
 * عبر `login-with-username` (الذي يقرأ بريد الحساب ثم يتحقق بكلمة المرور).
 *
 * الضمانات:
 * - لا تحديث لكلمة المرور قبل تأكيد الجلسة الفعلية ومطابقة هوية المستخدم.
 * - التحقق من الجلسة والهوية إلزامي في كل محاولة، حتى في إعادة المحاولة التي
 *   تتخطى تحديث كلمة المرور (`skipPassword`): لا يتخطى إلا التحديث نفسه.
 * - لا إكمال للملف إذا فشل تعيين كلمة المرور.
 * - لا signOut ولا إنشاء حساب جديد ولا ربط هوية.
 * - كلمة المرور لا تُخزَّن ولا تُطبع، ولا تدخل في رسائل الخطأ.
 */

import { MIN_PASSWORD_LENGTH, accountAuthErrorMessage } from '@/lib/accountAuth';
import {
  PROFILE_COMPLETION_MESSAGES,
  type CompleteOnboardingResult,
  type ProfileDraft,
} from '@/lib/profileCompletion';

export const ONBOARDING_PASSWORD_MESSAGES = {
  tooShort: `اختر كلمة مرور من ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`,
  sessionInvalid: 'تعذر تأكيد جلستك الحالية. لم تتغير كلمة المرور ولم تُحفظ بياناتك. أعد المحاولة.',
  updateFailed: 'تعذر تعيين كلمة المرور. أعد المحاولة.',
} as const;

export type OnboardingAuthUser = { id?: string | null } | null | undefined;

export type OnboardingPasswordFlowDeps = {
  getUser: () => PromiseLike<{
    data: { user: OnboardingAuthUser };
    error?: unknown;
  }>;
  updateUser: (password: string) => PromiseLike<{ error?: unknown }>;
  completeOnboarding: (draft: ProfileDraft) => Promise<CompleteOnboardingResult>;
  verify: () => Promise<{ ok: boolean; message?: string }>;
};

export type OnboardingPasswordFlowInput = {
  draft: ProfileDraft;
  password: string;
  userId: string;
  /** عند إعادة المحاولة بعد نجاح تعيين كلمة المرور وفشل حفظ الملف. */
  skipPassword?: boolean;
};

export type OnboardingPasswordFlowOutcome =
  | { ok: true; passwordUpdated: boolean }
  | {
    ok: false;
    stage: 'password' | 'profile' | 'verify';
    message: string;
    passwordUpdated: boolean;
  };

/** أقل طول مقبول لكلمة مرور الإكمال — نفس MIN_PASSWORD_LENGTH في كل التطبيق. */
export function isOnboardingPasswordLongEnough(password: string): boolean {
  return typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH;
}

/**
 * يتحقق من الجلسة الفعلية، يعيّن كلمة المرور على الحساب الحالي، ثم يكمل
 * الملف ويتحقق من اكتماله. الترتيب مقصود: لا حفظ للملف إذا فشل التعيين.
 *
 * `skipPassword` يتخطى تحديث كلمة المرور فقط، لا التحقق من الجلسة والهوية.
 */
export async function completeOnboardingWithPassword(
  input: OnboardingPasswordFlowInput,
  deps: OnboardingPasswordFlowDeps,
): Promise<OnboardingPasswordFlowOutcome> {
  const { draft, password, userId, skipPassword = false } = input;
  let passwordUpdated = false;

  let sessionUser: OnboardingAuthUser;
  try {
    const { data, error } = await deps.getUser();
    if (error) {
      return {
        ok: false,
        stage: 'password',
        message: ONBOARDING_PASSWORD_MESSAGES.sessionInvalid,
        passwordUpdated: false,
      };
    }
    sessionUser = data?.user;
  } catch {
    return {
      ok: false,
      stage: 'password',
      message: ONBOARDING_PASSWORD_MESSAGES.sessionInvalid,
      passwordUpdated: false,
    };
  }

  if (!sessionUser || !sessionUser.id || sessionUser.id !== userId) {
    return {
      ok: false,
      stage: 'password',
      message: ONBOARDING_PASSWORD_MESSAGES.sessionInvalid,
      passwordUpdated: false,
    };
  }

  if (!skipPassword) {
    if (!isOnboardingPasswordLongEnough(password)) {
      return {
        ok: false,
        stage: 'password',
        message: ONBOARDING_PASSWORD_MESSAGES.tooShort,
        passwordUpdated: false,
      };
    }

    try {
      const { error } = await deps.updateUser(password);
      if (error) {
        return {
          ok: false,
          stage: 'password',
          message: accountAuthErrorMessage(error, ONBOARDING_PASSWORD_MESSAGES.updateFailed),
          passwordUpdated: false,
        };
      }
    } catch (error) {
      return {
        ok: false,
        stage: 'password',
        message: accountAuthErrorMessage(error, ONBOARDING_PASSWORD_MESSAGES.updateFailed),
        passwordUpdated: false,
      };
    }
    passwordUpdated = true;
  }

  let completed: CompleteOnboardingResult;
  try {
    completed = await deps.completeOnboarding(draft);
  } catch {
    completed = {
      ok: false,
      field: 'save',
      code: 'failed',
      message: PROFILE_COMPLETION_MESSAGES.saveFailed,
    };
  }
  if (!completed.ok) {
    return {
      ok: false,
      stage: 'profile',
      message: completed.message,
      passwordUpdated,
    };
  }

  let verification: { ok: boolean; message?: string };
  try {
    verification = await deps.verify();
  } catch {
    verification = { ok: false };
  }
  if (!verification.ok) {
    return {
      ok: false,
      stage: 'verify',
      message: verification.message || PROFILE_COMPLETION_MESSAGES.verifyFailed,
      passwordUpdated,
    };
  }

  return { ok: true, passwordUpdated };
}
