/**
 * طرف المكالمة (الاسم/المعرّف/الصورة/الشارة) من مصدر موثوق:
 * - المكالمات الصادرة: من ملف الطرف المقصود المقروء من قاعدة البيانات.
 * - المكالمات الواردة: تُجلب حالة التوثيق من `profiles.is_verified` باستخدام
 *   `payload.from`، ولا تُقرأ من بيانات إشارة المكالمة إطلاقاً (ولو أرسل المرسل
 *   `verified: true`). عند فشل الجلب أو غياب الحساب أو غياب الحقل تُعرض الشارة
 *   بلا توثيق (false)، مع بقاء الاسم/المعرّف/الصورة كاحتياط للعرض فقط.
 */

import { displayName } from './types';

export type CallPeer = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  verified?: boolean;
};

export type CallPeerProfile = {
  id?: string | null;
  full_name?: string | null;
  display_name?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  is_verified?: unknown;
};

export type CallPeerSignal = {
  from: string;
  name?: string;
  username?: string;
  avatarUrl?: string | null;
};

export function callPeerAvatarUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function callUsername(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 40) : '';
}

function callName(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 80) : '';
}

export function makeCallPeerFromProfile(profile: CallPeerProfile & { id: string }): CallPeer {
  return {
    id: profile.id,
    name: displayName(profile),
    username: callUsername(profile.username),
    avatarUrl: callPeerAvatarUrl(profile.avatar_url),
    // المصدر الوحيد للتوثيق: profiles.is_verified === true.
    verified: profile.is_verified === true,
  };
}

export function makeCallPeerFromSignal(signal: CallPeerSignal): CallPeer {
  const username = callUsername(signal.username);
  const name = callName(signal.name);
  return {
    id: signal.from,
    name: name || username || '',
    username,
    avatarUrl: callPeerAvatarUrl(signal.avatarUrl),
    // بيانات الإشارة للعرض فقط ولا تمنح شارة توثيق أبداً.
    verified: false,
  };
}

export function resolveIncomingCallPeer(
  signal: CallPeerSignal,
  profile: CallPeerProfile | null | undefined,
  options: { queryFailed?: boolean } = {},
): CallPeer {
  const fallback = makeCallPeerFromSignal(signal);
  if (options.queryFailed || !profile) return fallback;
  const dbName = displayName(profile).trim().slice(0, 80);
  const dbUsername = callUsername(profile.username);
  return {
    id: signal.from,
    name: dbName || fallback.name,
    username: dbUsername || fallback.username,
    avatarUrl: callPeerAvatarUrl(profile.avatar_url) ?? fallback.avatarUrl,
    // الشارة من نتيجة قاعدة البيانات وحدها؛ غياب الحقل يعني بلا شارة.
    verified: profile.is_verified === true,
  };
}
