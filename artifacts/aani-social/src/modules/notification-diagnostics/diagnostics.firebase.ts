import { safeErrorMessage, truncateText } from './diagnostics.security';
import type { FirebaseSnapshot } from './diagnostics.types';

/**
 * فحص Firebase على العميل: وجود الإعدادات العامة، مفتاح VAPID، تهيئة
 * Messaging، والحصول على رمز FCM.
 *
 * لا يُعرض أي مفتاح ولا رمز في أي لحظة: التقرير يحمل الأطوال والحالة فقط.
 * ولا يعني قبول Firebase هنا أن الإشعار ظهر: هذا يثبت إصدار الرمز وحده.
 */

/** مشروع Firebase القديم ممنوع — نفس قاعدة مسار الإشعارات الأساسي. */
const FORBIDDEN_FIREBASE_PROJECT = 'ani1-20bed';

export type FirebaseClientConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
};

function readEnv(): Record<string, string | undefined> {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return env && typeof env === 'object' ? env : {};
  } catch {
    return {};
  }
}

const trim = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function readFirebaseClientConfig(): FirebaseClientConfig {
  const env = readEnv();
  return {
    apiKey: trim(env.VITE_FIREBASE_API_KEY),
    authDomain: trim(env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId: trim(env.VITE_FIREBASE_PROJECT_ID),
    messagingSenderId: trim(env.VITE_FIREBASE_MESSAGING_SENDER_ID),
    appId: trim(env.VITE_FIREBASE_APP_ID),
    vapidKey: trim(env.VITE_FIREBASE_VAPID_KEY),
  };
}

/** الحقول الناقصة بأسماء متغيراتها — لا قيمها. */
export function validateFirebaseClientConfig(config: FirebaseClientConfig): {
  configured: boolean;
  missingKeys: string[];
  forbiddenProject: boolean;
} {
  const missingKeys: string[] = [];
  if (!config.apiKey) missingKeys.push('VITE_FIREBASE_API_KEY');
  if (!config.authDomain) missingKeys.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!config.projectId) missingKeys.push('VITE_FIREBASE_PROJECT_ID');
  if (!config.messagingSenderId) missingKeys.push('VITE_FIREBASE_MESSAGING_SENDER_ID');
  if (!config.appId) missingKeys.push('VITE_FIREBASE_APP_ID');
  const forbiddenProject = config.projectId === FORBIDDEN_FIREBASE_PROJECT;
  return { configured: missingKeys.length === 0 && !forbiddenProject, missingKeys, forbiddenProject };
}

/** هل شكل رمز FCM معقول؟ الطول والمحارف فقط، بلا إظهار الرمز. */
export function isPlausibleFcmToken(token: unknown): boolean {
  const value = trim(token);
  if (value.length < 60 || value.length > 4096) return false;
  return /^[A-Za-z0-9_\-:.]+$/.test(value);
}

export function emptyFirebaseSnapshot(config: FirebaseClientConfig): FirebaseSnapshot {
  const validation = validateFirebaseClientConfig(config);
  return {
    configured: validation.configured,
    missingKeys: validation.missingKeys,
    projectId: config.projectId,
    hasVapidKey: Boolean(config.vapidKey),
    sdkLoaded: false,
    supported: null,
    token: { ok: false, length: 0, plausible: false, error: 'لم يُجرَّب الحصول على الرمز.' },
  };
}

/**
 * يهيّئ Messaging ويطلب رمزاً فعلياً. أي فشل يُعاد كرسالة منقّاة،
 * ويُترك الرمز نفسه داخل المتصفح ولا يدخل التقرير.
 */
export async function probeFirebaseMessaging(input: {
  config: FirebaseClientConfig;
  registration: ServiceWorkerRegistration | null;
}): Promise<FirebaseSnapshot> {
  const snapshot = emptyFirebaseSnapshot(input.config);
  if (!snapshot.configured) return snapshot;

  try {
    const appSdk = await import(/* @vite-ignore */ 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js');
    const messagingSdk = await import(/* @vite-ignore */ 'https://www.gstatic.com/firebasejs/13.0.0/firebase-messaging.js');
    snapshot.sdkLoaded = true;

    snapshot.supported = await messagingSdk.isSupported();
    if (!snapshot.supported) {
      snapshot.token = { ok: false, length: 0, plausible: false, error: 'Firebase Messaging غير مدعوم في هذا المتصفح.' };
      return snapshot;
    }
    if (!input.config.vapidKey) {
      snapshot.token = { ok: false, length: 0, plausible: false, error: 'مفتاح VAPID العام غير مضبوط.' };
      return snapshot;
    }
    if (!input.registration) {
      snapshot.token = { ok: false, length: 0, plausible: false, error: 'لا تسجيل لعامل الخدمة لطلب الرمز.' };
      return snapshot;
    }

    const app = appSdk.getApps().some(candidate => candidate.name === '[DEFAULT]')
      ? appSdk.getApp()
      : appSdk.initializeApp({
        apiKey: input.config.apiKey,
        authDomain: input.config.authDomain,
        projectId: input.config.projectId,
        messagingSenderId: input.config.messagingSenderId,
        appId: input.config.appId,
      });
    const messaging = messagingSdk.getMessaging(app);
    const token = await messagingSdk.getToken(messaging, {
      vapidKey: input.config.vapidKey,
      serviceWorkerRegistration: input.registration,
    });
    const plausible = isPlausibleFcmToken(token);
    snapshot.token = {
      ok: plausible,
      length: typeof token === 'string' ? token.length : 0,
      plausible,
      error: plausible ? '' : 'الرمز العائد لا يطابق الشكل المتوقع لرمز FCM.',
    };
    return snapshot;
  } catch (error) {
    snapshot.token = { ok: false, length: 0, plausible: false, error: truncateText(safeErrorMessage(error), 200) };
    return snapshot;
  }
}
