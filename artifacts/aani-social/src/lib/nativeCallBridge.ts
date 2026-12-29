/**
 * جسر المكالمات الأصلية (Capacitor): إجراء جاء من واجهة النظام (إشعار Android
 * بملء الشاشة أو CallKit على iOS)، ورمز PushKit للـVoIP، ومزامنة جلسة المصادقة
 * مع الأصلية كي تستطيع رفض/إنهاء المكالمة على الخادم بلا فتح React.
 *
 * على الويب يعود null ولا يُستدعى شيء.
 */

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type NativeCallAction = {
  callId?: string;
  callerId?: string;
  action?: 'open' | 'accept' | 'decline' | 'end';
  url?: string;
};

type NativeCallPlugin = {
  consumePendingAction: () => Promise<{ action?: NativeCallAction | null }>;
  setAuthSession: (options: { accessToken?: string | null; supabaseUrl?: string; supabaseKey?: string }) => Promise<void>;
  getVoipToken: () => Promise<{ token?: string | null }>;
  endCall: (options: { callId?: string }) => Promise<void>;
  resolveCallAnswer: (options: { callId: string; accepted: boolean }) => Promise<void>;
  addListener: (
    eventName: 'callAction' | 'voipToken' | 'incomingCallPresented',
    listener: (value: Record<string, unknown>) => void,
  ) => Promise<PluginListenerHandle>;
};

const NativeCall = registerPlugin<NativeCallPlugin>('NativeCall');

export function isNativeCallPlatform(): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  const platform = Capacitor.getPlatform();
  return platform === 'android' || platform === 'ios';
}

export function getNativePlatform(): 'android' | 'ios' | null {
  if (!isNativeCallPlatform()) return null;
  return Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
}

export async function consumeNativeCallAction(): Promise<NativeCallAction | null> {
  if (!isNativeCallPlatform()) return null;
  try {
    const result = await NativeCall.consumePendingAction();
    const action = result?.action;
    if (!action || typeof action !== 'object') return null;
    return {
      callId: typeof action.callId === 'string' ? action.callId : undefined,
      callerId: typeof action.callerId === 'string' ? action.callerId : undefined,
      action: action.action,
      url: typeof action.url === 'string' ? action.url : undefined,
    };
  } catch {
    return null;
  }
}

export async function syncNativeAuthSession(
  accessToken: string | null,
  supabaseUrl: string,
  supabaseKey: string,
): Promise<void> {
  if (!isNativeCallPlatform()) return;
  try {
    await NativeCall.setAuthSession({ accessToken, supabaseUrl, supabaseKey });
  } catch {
    /* الجسر غير متاح: لا يمنع التطبيق */
  }
}

export async function readNativeVoipToken(): Promise<string | null> {
  if (!isNativeCallPlatform()) return null;
  try {
    const result = await NativeCall.getVoipToken();
    return typeof result?.token === 'string' && result.token.trim() ? result.token.trim() : null;
  } catch {
    return null;
  }
}

export async function endNativeCall(callId: string): Promise<void> {
  if (!isNativeCallPlatform() || !callId) return;
  try {
    await NativeCall.endCall({ callId });
  } catch {
    /* الجسر غير متاح: لا يمنع الإنهاء */
  }
}

/** إبلاغ CallKit نتيجة قبول الجلسة على الخادم والاتصال (نجاح/فشل). */
export async function resolveNativeCallAnswer(callId: string, accepted: boolean): Promise<void> {
  if (getNativePlatform() !== 'ios' || !callId) return;
  try {
    await NativeCall.resolveCallAnswer({ callId, accepted });
  } catch {
    /* الجسر غير متاح */
  }
}

export async function addNativeCallListener(
  eventName: 'callAction' | 'voipToken' | 'incomingCallPresented',
  listener: (value: Record<string, unknown>) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeCallPlatform()) return null;
  try {
    return await NativeCall.addListener(eventName, listener);
  } catch {
    return null;
  }
}
